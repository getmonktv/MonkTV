import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Catalog, Title, TitleDetail } from '@monktv/catalog';
import type { SecretStore } from '@monktv/platform/types';
import { createAccounts, scrobbler, type Accounts } from '../src/state/accounts';
import { simkl, trakt, type Tracker } from '../src/state/trackers';
import { MAIN } from '../src/state/profiles';
import { createUser, titleKey, type UserStore } from '../src/state/user';
import { testKv } from './kv';
// @ts-ignore untyped .mjs test helper
import { start } from '../../../tests/trackers-mock/server.mjs';

type Mock = { url: string; close(): Promise<void> };
let mock: Mock;
beforeAll(async () => {
  mock = (await start()) as Mock;
});
afterAll(() => mock.close());
beforeEach(() => fetch(`${mock.url}/__reset`));

const post = (path: string, body: unknown = {}): Promise<Response> =>
  fetch(mock.url + path, { method: 'POST', body: JSON.stringify(body) });
const state = async (svc: string): Promise<Record<string, any>> => (await fetch(`${mock.url}/${svc}/__state`)).json();
/** The requests made since `from` (an index in the mock's log), as 'METHOD /path?query' without the app's SIMKL query. */
const calls = async (svc: string, from = 0): Promise<string[]> =>
  ((await state(svc)).log as { method: string; path: string; query: string }[])
    .slice(from)
    .map((l) => `${l.method} ${l.path}${l.query.replace(/[?&]?client_id=[^&]*&app-name=[^&]*&app-version=[^&]*/, '')}`);
const trakt1 = () => trakt('cid', 'secret', { fetch, base: `${mock.url}/trakt` });
const simkl1 = () => simkl('sid', '1.0', { fetch, base: `${mock.url}/simkl` });

const movie: Title = { id: 'tmdb:movie:603', type: 'movie', name: 'The Matrix', tmdb: 603, imdb: 'tt0133093' };
const show: Title = { id: 'tmdb:tv:1399', type: 'series', name: 'Game of Thrones', tmdb: 1399 };

/** A catalog that knows every TMDB id: films of 100 min, episodes of 50. An IMDb id ttN names film N (without its IMDb
 *  id: the worst case, the two sides then share no id). */
const catalog = {
  async title(id: string): Promise<TitleDetail> {
    const i = /^imdb:tt0*(\d+)$/.exec(id);
    if (i) return { id: `tmdb:movie:${i[1]}`, type: 'movie', name: `Film ${i[1]}`, tmdb: Number(i[1]), runtime: 100 };
    const m = /^tmdb:(movie|tv):(\d+)$/.exec(id);
    if (!m) throw new Error('unknown');
    const tmdb = Number(m[2]);
    return m[1] === 'movie'
      ? { id, type: 'movie', name: `Film ${tmdb}`, tmdb, runtime: 100 }
      : { id, type: 'series', name: `Series ${tmdb}`, tmdb, runtime: 50 };
  },
  async episodes(_id: string, season: number) {
    return [1, 2, 3, 4].map((episode) => ({ season, episode, name: `E${episode}`, runtime: 50 }));
  },
} as unknown as Catalog;

function secrets(): SecretStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: async (k) => data.get(k),
    set: async (k, v) => void data.set(k, v),
    del: async (k) => void data.delete(k),
  };
}

function setup(
  t: Tracker,
  o: { playing?: () => boolean } = {},
): { accounts: Accounts; user: UserStore; sec: ReturnType<typeof secrets> } {
  const user = createUser(testKv(), { writeMs: 10 });
  void user.load();
  const sec = secrets();
  const accounts = createAccounts({
    trackers: [t],
    kv: testKv(),
    secrets: sec,
    user,
    catalog: () => catalog,
    nextOf: async (_id, ep) => ({ season: ep.season, episode: ep.episode + 1, airDate: '2020-01-01' }),
    playing: o.playing ?? (() => false),
    secondMs: 20,
  });
  return { accounts, user, sec };
}

async function signIn(a: Accounts, id: 'trakt' | 'simkl'): Promise<void> {
  a.connect(id);
  await expect.poll(() => a.getState().login?.code?.userCode, { timeout: 5000 }).toBeTruthy();
  await post(`/${id}/__approve`);
  await expect.poll(() => a.getState().accounts[id]?.syncedAt, { timeout: 8000 }).toBeTruthy();
}

describe('accounts', () => {
  it('Trakt: device code, then a first sync merges both sides', async () => {
    await post('/trakt/__seed', {
      watchlist: [{ kind: 'movie', ids: { tmdb: 11 } }],
      watched: [
        { kind: 'show', ids: { tmdb: 22 }, season: 1, episode: 2, at: Date.parse('2026-11-01T20:00:00Z') },
        { kind: 'movie', ids: { tmdb: 33 }, at: Date.parse('2026-10-01T20:00:00Z') },
      ],
      playback: [{ kind: 'movie', ids: { tmdb: 44 }, progress: 30, at: Date.parse('2026-11-02T20:00:00Z') }],
    });
    const { accounts, user, sec } = setup(trakt('cid', 'secret', { fetch, base: `${mock.url}/trakt` }));
    user.toggleFavourite(movie.id, { title: movie });
    user.setWatched(titleKey(show, 1, 1), true, { title: show, season: 1, episode: 1 });

    accounts.connect('trakt');
    await expect.poll(() => accounts.getState().login?.code?.userCode).toBe('MONK1234');
    expect(accounts.getState().login!.code!.qr).toBe('https://trakt.tv/activate/MONK1234');
    await post('/trakt/__approve');
    await expect.poll(() => accounts.getState().accounts.trakt?.syncedAt, { timeout: 8000 }).toBeTruthy();
    expect(accounts.getState().accounts.trakt!.user).toBe('monk-tester');
    expect(accounts.getState().login).toBeUndefined();
    // The token stays in the secret store, never in kv.
    expect(JSON.parse(sec.data.get('account:trakt')!).access).toMatch(/^trakt-access-/);

    // Remote → app: the watchlist film is a favourite, the watched episode and film are watched, the paused film
    // resumes at 30 % of its 100 minutes, the series offers its next episode.
    expect(user.get('tmdb:movie:11')?.fav).toBe(true);
    expect(user.get('tmdb:tv:22:1:2')?.watched).toBe(true);
    expect(user.get('tmdb:movie:33')?.watched).toBe(true);
    expect(user.get('tmdb:movie:44')).toMatchObject({ position: 1800, duration: 6000 });
    await expect.poll(() => user.get('tmdb:tv:22:1:2')?.next?.episode).toBe(3);
    expect(user.continueWatching().map((e) => e.key)).toEqual(['tmdb:movie:44', 'tmdb:tv:22:1:3']);
    // App → remote: the favourite and the watched episode.
    const s = await state('trakt');
    expect(s.watchlist).toEqual(expect.arrayContaining(['movie:11', 'movie:603']));
    expect(s.watched).toEqual(expect.arrayContaining(['show:1399:1:1', 'show:22:1:2', 'movie:33']));
    // Only ids, numbers, progress and times were sent.
    const sent = JSON.stringify(s.log.map((l: { body: unknown }) => l.body));
    expect(sent).not.toMatch(/Matrix|Thrones|http|source/i);
  });

  it('a removal on either side reaches the other; a rewatch removes nothing', async () => {
    const { accounts, user, sec } = setup(trakt('cid', 'secret', { fetch, base: `${mock.url}/trakt` }));
    user.toggleFavourite(movie.id, { title: movie });
    user.setWatched(movie.id, true, { title: movie });
    user.setWatched(titleKey(show, 1, 1), true, { title: show, season: 1, episode: 1 });
    await signIn(accounts, 'trakt');
    expect((await state('trakt')).watched).toEqual(expect.arrayContaining(['movie:603', 'show:1399:1:1']));

    // Here: off the list, an episode unwatched, the film played again (a position, not unwatched on purpose).
    user.toggleFavourite(movie.id, { title: movie });
    user.setWatched(titleKey(show, 1, 1), false);
    user.setProgress(movie.id, 600, 6000, { title: movie });
    await accounts.sync();
    let s = await state('trakt');
    expect(s.watchlist).not.toContain('movie:603');
    expect(s.watched).not.toContain('show:1399:1:1');
    expect(s.watched).toContain('movie:603');

    // Played to its end again, then taken off the history there (on the service's site).
    user.setProgress(movie.id, 5900, 6000, { title: movie });
    await accounts.sync();
    const token = JSON.parse(sec.data.get('account:trakt')!).access as string;
    await fetch(`${mock.url}/trakt/sync/history/remove`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ movies: [{ ids: { tmdb: 603 } }] }),
    });
    await accounts.sync();
    expect(user.get(movie.id)?.watched).toBe(false);
  });

  it('SIMKL: PIN login, watchlist and history both ways', async () => {
    await post('/simkl/__seed', {
      watchlist: [{ kind: 'show', ids: { tmdb: 55 } }],
      watched: [{ kind: 'movie', ids: { tmdb: 66 }, at: Date.parse('2026-11-01T20:00:00Z') }],
    });
    const { accounts, user } = setup(simkl('sid', '1.0', { fetch, base: `${mock.url}/simkl` }));
    user.toggleFavourite(movie.id, { title: movie });
    await signIn(accounts, 'simkl');
    expect(accounts.getState().accounts.simkl!.user).toBe('Monk Simkl');
    expect(user.get('tmdb:tv:55')?.fav).toBe(true);
    expect(user.get('tmdb:movie:66')?.watched).toBe(true);
    const s = await state('simkl');
    expect(s.watchlist).toContain('movie:603');
    // The client id, app name and version on every request.
    expect(s.log.every((l: { query: string }) => /client_id=sid&app-name=monktv&app-version=1\.0/.test(l.query))).toBe(
      true,
    );
  });

  it('scrobbles start, pause and stop, and stops under 95 % as a pause', async () => {
    const { accounts } = setup(trakt('cid', 'secret', { fetch, base: `${mock.url}/trakt` }));
    await signIn(accounts, 'trakt');
    const send = scrobbler((a, w, p) => accounts.scrobble(a, w, p));
    const ep = { key: 'tmdb:tv:1399:1:1', title: show, season: 1, episode: 1 };
    send(ep, 'opening', 0, 0);
    send(ep, 'playing', 60, 3000);
    send(ep, 'playing', 120, 3000);
    send(ep, 'paused', 300, 3000);
    send(ep, 'playing', 300, 3000);
    send(ep, 'playing', 1500, 3000);
    send(undefined, 'idle', 0, 0); // closed at 50 %
    const film = { key: movie.id, title: movie };
    send(film, 'playing', 10, 6000);
    send(film, 'ended', 6000, 6000);
    await expect.poll(async () => (await state('trakt')).scrobbles.length).toBe(6);
    const s = await state('trakt');
    expect(
      s.scrobbles.map((x: { action: string; progress: number }) => `${x.action} ${Math.round(x.progress)}`),
    ).toEqual(['start 2', 'pause 10', 'start 10', 'pause 50', 'start 0', 'stop 100']);
    expect(s.watched).toContain('movie:603');
    expect(s.playback.map((p: { ids: { tmdb: number } }) => p.ids.tmdb)).toEqual([1399]);
  });

  it('refreshes a Trakt token the service refused once, and asks to sign in again when the refresh is refused', async () => {
    const { accounts, sec } = setup(trakt('cid', 'secret', { fetch, base: `${mock.url}/trakt` }));
    await signIn(accounts, 'trakt');
    const first = JSON.parse(sec.data.get('account:trakt')!).access;
    await post('/trakt/__expire');
    await accounts.sync();
    expect(accounts.getState().accounts.trakt?.problem).toBeUndefined();
    expect(JSON.parse(sec.data.get('account:trakt')!).access).not.toBe(first);
    await post('/trakt/__expire', { refresh: true });
    await accounts.sync();
    expect(accounts.getState().accounts.trakt?.problem).toBe('expired');
  });

  it('asks what moved first: SIMKL pulls its library once, type after type, then only the changes', async () => {
    await post('/simkl/__seed', { watched: [{ kind: 'movie', ids: { tmdb: 66 } }] });
    const { accounts, user } = setup(simkl1());
    await signIn(accounts, 'simkl');
    const first = await calls('simkl');
    const pulls = first.filter((c) => /all-items|playback|activities/.test(c));
    expect(pulls).toEqual([
      'GET /sync/activities',
      'GET /sync/all-items/movies?extended=full&episode_watched_at=yes&include_all_episodes=yes',
      'GET /sync/all-items/shows?extended=full&episode_watched_at=yes&include_all_episodes=yes',
      'GET /sync/all-items/anime?extended=full&episode_watched_at=yes&include_all_episodes=yes',
      'GET /sync/playback',
    ]);
    // Nothing moved: one small request.
    let from = (await state('simkl')).log.length;
    await accounts.sync();
    expect(await calls('simkl', from)).toEqual(['GET /sync/activities']);
    // A film listed there: only what changed since the last activities.
    await post('/simkl/__seed', { watchlist: [{ kind: 'movie', ids: { tmdb: 77 } }] });
    from = (await state('simkl')).log.length;
    await accounts.sync();
    const delta = await calls('simkl', from);
    expect(delta[0]).toBe('GET /sync/activities');
    expect(delta[1]).toMatch(/^GET \/sync\/all-items\?date_from=2026-.*&extended=full/);
    expect(delta.filter((c) => /all-items/.test(c))).toHaveLength(1);
    expect(user.get('tmdb:movie:77')?.fav).toBe(true);
    // Removed there: the ids of the library tell which.
    const token = 'simkl-access';
    await fetch(`${mock.url}/simkl/sync/history/remove?client_id=x`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ movies: [{ ids: { tmdb: 77 } }] }),
    });
    from = (await state('simkl')).log.length;
    await accounts.sync();
    expect(await calls('simkl', from)).toContain('GET /sync/all-items?extended=ids_only');
    expect(user.get('tmdb:movie:77')?.fav).toBe(false);
  });

  it('Trakt: /sync/last_activities first, then only the lists that moved, one after the other', async () => {
    const { accounts, user } = setup(trakt1());
    await signIn(accounts, 'trakt');
    let from = (await state('trakt')).log.length;
    await accounts.sync();
    expect(await calls('trakt', from)).toEqual(['GET /sync/last_activities']);
    await post('/trakt/__seed', { watchlist: [{ kind: 'movie', ids: { tmdb: 12 } }] });
    from = (await state('trakt')).log.length;
    await accounts.sync();
    const c = await calls('trakt', from);
    expect(c[0]).toBe('GET /sync/last_activities');
    expect(c.filter((x) => x.indexOf('GET /sync/watchlist') === 0)).toHaveLength(1);
    expect(user.get('tmdb:movie:12')?.fav).toBe(true);
  });

  it('matches a title by any id: an IMDb-only favourite and a remote item without TMDB id are kept', async () => {
    const { accounts, user } = setup(trakt1());
    const imdbOnly: Title = { id: 'cinemeta:tt0111161', type: 'movie', name: 'Imdb only', imdb: 'tt0111161' };
    user.toggleFavourite(imdbOnly.id, { title: imdbOnly });
    user.setWatched(imdbOnly.id, true, { title: imdbOnly });
    // There: a film known by its IMDb id only; the catalog names it by TMDB id alone.
    await post('/trakt/__seed', { watchlist: [{ kind: 'movie', ids: { imdb: 'tt0000501' } }] });
    await signIn(accounts, 'trakt');
    expect(user.get('tmdb:movie:501')?.fav).toBe(true);
    // The service learns the TMDB id of the favourite, as Trakt answers with every id it has.
    await post('/trakt/__seed', {
      watchlist: [{ kind: 'movie', ids: { tmdb: 278, imdb: 'tt0111161' } }],
      watched: [{ kind: 'movie', ids: { tmdb: 278, imdb: 'tt0111161' } }],
    });
    for (let i = 0; i < 3; i++) await accounts.sync();
    expect(user.get(imdbOnly.id)).toMatchObject({ fav: true, watched: true });
    expect(user.get('tmdb:movie:501')?.fav).toBe(true);
    const s = await state('trakt');
    expect(s.writes.filter((w: { op: string }) => w.op === 'unwatchlist' || w.op === 'unhistory')).toEqual([]);
    expect(s.writes.filter((w: { op: string }) => w.op === 'history')).toHaveLength(1);
    expect(s.watchlist).toHaveLength(2);
  });

  it('SIMKL: a favourite already completed there is not moved; watching a listed film keeps it on My list', async () => {
    await post('/simkl/__seed', {
      library: [{ kind: 'movie', ids: { tmdb: 603 }, status: 'completed', at: Date.parse('2026-10-01T20:00:00Z') }],
      watchlist: [{ kind: 'movie', ids: { tmdb: 88 } }],
    });
    const { accounts, user } = setup(simkl1());
    user.toggleFavourite(movie.id, { title: movie });
    await signIn(accounts, 'simkl');
    await accounts.sync();
    let s = await state('simkl');
    expect(s.status['movie:603']).toBe('completed');
    expect(s.writes.filter((w: { op: string }) => w.op === 'watchlist')).toEqual([]);
    expect(user.get(movie.id)?.fav).toBe(true);
    // Film 88 (listed there) is watched here: SIMKL moves it to completed, it stays a favourite.
    expect(user.get('tmdb:movie:88')?.fav).toBe(true);
    user.setProgress('tmdb:movie:88', 5900, 6000, {});
    await accounts.sync();
    await accounts.sync();
    s = await state('simkl');
    expect(s.status['movie:88']).toBe('completed');
    expect(user.get('tmdb:movie:88')).toMatchObject({ fav: true, watched: true });
    expect(user.get(movie.id)?.fav).toBe(true);
  });

  it('a large account brings in at most 200 favourites and never pushes out progress or a source', async () => {
    const old = Date.parse('2020-01-01T00:00:00Z');
    await post('/trakt/__seed', {
      watchlist: Array.from({ length: 260 }, (_, i) => ({ kind: 'movie', ids: { tmdb: 1000 + i }, at: old + i })),
      watched: Array.from({ length: 400 }, (_, i) => ({ kind: 'movie', ids: { tmdb: 5000 + i }, at: Date.now() - i })),
    });
    const { accounts, user } = setup(trakt1());
    user.setProgress(movie.id, 600, 6000, { title: movie });
    user.setLastUsed(titleKey(show, 1, 1), { sourceId: 's', key: 'k' }, { title: show, season: 1, episode: 1 });
    // Older than everything brought in.
    const entries = { ...user.getState().entries };
    for (const k of Object.keys(entries)) entries[k] = { ...entries[k]!, at: old };
    user.setState({ entries });
    await signIn(accounts, 'trakt');
    expect(user.favouriteTitles()).toHaveLength(200);
    expect(user.get(movie.id)?.position).toBe(600);
    expect(user.get(titleKey(show, 1, 1))?.last?.sourceId).toBe('s');
    expect(Object.keys(user.getState().entries).length).toBeLessThanOrEqual(500);
    user.setProgress('tmdb:movie:9', 600, 6000, { title: { id: 'tmdb:movie:9', type: 'movie', name: 'N', tmdb: 9 } });
    expect(user.get('tmdb:movie:9')?.position).toBe(600);
    // The rest of the watchlist was not taken as removed here.
    expect((await state('trakt')).writes.filter((w: { op: string }) => w.op === 'unwatchlist')).toEqual([]);
  });

  it('stops a sync when a title starts playing, without calling it failed', async () => {
    await post('/trakt/__seed', { watchlist: [{ kind: 'movie', ids: { tmdb: 11 } }] });
    let playing = false;
    const { accounts, user } = setup(trakt1(), { playing: () => playing });
    accounts.connect('trakt');
    await expect.poll(() => accounts.getState().login?.code).toBeTruthy();
    playing = true;
    await post('/trakt/__approve');
    await expect.poll(() => accounts.getState().accounts.trakt?.user, { timeout: 8000 }).toBe('monk-tester');
    await expect.poll(() => accounts.getState().syncing).toBe(false);
    expect(user.get('tmdb:movie:11')).toBeUndefined();
    expect(accounts.getState().accounts.trakt?.problem).toBeUndefined();
    playing = false;
    await accounts.sync();
    expect(user.get('tmdb:movie:11')?.fav).toBe(true);
  });

  it("accounts belong to a profile: a switch stops the old one's sync, another profile has its own, removal forgets", async () => {
    await post('/trakt/__seed', { watchlist: [{ kind: 'movie', ids: { tmdb: 11 } }] });
    const { accounts, user, sec } = setup(trakt1());
    await signIn(accounts, 'trakt');
    expect(user.get('tmdb:movie:11')?.fav).toBe(true);
    // A sync under way when another profile opens brings nothing into it.
    await post('/trakt/__seed', { watchlist: [{ kind: 'movie', ids: { tmdb: 12 } }] });
    const old = accounts.sync();
    await Promise.all([accounts.open('p-2'), user.open('app:user:p-2')]);
    await old;
    expect(user.get('tmdb:movie:12')).toBeUndefined();
    expect(accounts.getState().accounts).toEqual({});
    // Its own accounts: none, so nothing is asked.
    const from = (await state('trakt')).log.length;
    await accounts.sync();
    expect(await calls('trakt', from)).toEqual([]);
    // Back on the main profile its account is there again.
    await Promise.all([accounts.open(MAIN), user.open('app:user')]);
    expect(accounts.getState().accounts.trakt?.user).toBe('monk-tester');
    // The profile in use is never forgotten; a removed one's token and sync state go.
    await accounts.forget(MAIN);
    expect(sec.data.has('account:trakt')).toBe(true);
    await accounts.open('p-2');
    await accounts.forget(MAIN);
    expect(sec.data.has('account:trakt')).toBe(false);
  });
});
