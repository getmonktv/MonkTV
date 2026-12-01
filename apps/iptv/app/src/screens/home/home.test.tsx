// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent } from '@testing-library/react';
import { RowFlag, type ItemRef, type RowView, type SeriesDetail } from '../../contracts';
import { lockNow, unlock } from '../../data/access';
import { episodeKeyOf, itemKeyOf } from '../../data/item-key';
import { FAKE_SOURCE_ID } from '../../testing/fake-data';
import { harness, renderScreen, settle } from '../movies/testkit';
import { ALL, gridView } from '../../features/catalog/model';
import { continueWatching, ROW_LIMIT } from './model';
import { Screen } from './index';
import { strings } from './strings';

afterEach(() => { cleanup(); lockNow(); });

const movie = (idx: number): ItemRef => ({ source: FAKE_SOURCE_ID, kind: 'movie', rid: 50_000 + idx });
const series = (idx: number): ItemRef => ({ source: FAKE_SOURCE_ID, kind: 'series', rid: 90_000 + idx });

async function seed(h: ReturnType<typeof harness>) {
  const u = h.data.user;
  await u.setProgress(itemKeyOf(movie(3)), { pos: 600, dur: 6000, at: 100 });
  await u.setProgress(itemKeyOf(movie(5)), { pos: 900, dur: 6000, at: 300 });
  await u.setProgress(itemKeyOf(movie(7)), { pos: 5950, dur: 6000, at: 400 });   // watched → not shown
  const s0 = (await h.data.detail(series(0))) as SeriesDetail;
  const s1 = (await h.data.detail(series(1))) as SeriesDetail;
  await u.setProgress(episodeKeyOf(series(0), s0.episodes[0]!.rid), { pos: 1500, dur: 1500, at: 200 }); // finished → next ep
  await u.setProgress(episodeKeyOf(series(1), s1.episodes[2]!.rid), { pos: 400, dur: 1500, at: 500 });  // in progress → itself
  for (const r of [movie(3), series(0), movie(7), series(1), movie(5)]) await u.pushHistory(itemKeyOf(r));
  return { s0, s1 };
}

describe('Continue watching', () => {
  it('orders movies and next-up episodes by the most recent progress', async () => {
    const h = harness();
    const { s0, s1 } = await seed(h);
    const items = await continueWatching(h.data, FAKE_SOURCE_ID);
    expect(items.map((c) => `${c.kind}:${c.idx}`)).toEqual(['series:1', 'movie:5', 'series:0', 'movie:3']);
    expect(items[0]!.episode!.rid).toBe(s1.episodes[2]!.rid);
    expect(items[2]!.episode!.rid).toBe(s0.episodes[1]!.rid);
    expect(items.find((c) => c.idx === 7 && c.kind === 'movie')).toBeUndefined();
  });

  it('renders the row in that order and opens the detail', async () => {
    const h = harness();
    await seed(h);
    const { getByTestId } = renderScreen(Screen, h);
    await settle();
    const row = getByTestId('home-continue');
    const ids = Array.from(row.querySelectorAll('[data-testid^="continue-"]')).map((e) => e.getAttribute('data-testid')!)
      .filter((id) => !id.startsWith('continue-open'));
    expect(ids).toEqual(['continue-series-1', 'continue-movie-5', 'continue-series-0', 'continue-movie-3']);
    expect(getByTestId('continue-open-series-0').textContent).toContain('S1 E2');
    fireEvent.click(getByTestId('continue-open-movie-5'));
    expect(h.pushes).toEqual([{ screen: 'detail', params: { kind: 'movie', idx: 5 } }]);
  });
});

describe('Home rows', () => {
  it('shows favorite channels with now/next and recently added movies and series', async () => {
    const h = harness();
    const live = h.data.section(FAKE_SOURCE_ID, 'live')!;
    const withEpg = Array.from({ length: live.count }, (_, i) => i).filter((i) => h.data.hasEpg(i)).slice(0, 2);
    const without = Array.from({ length: live.count }, (_, i) => i).find((i) => !h.data.hasEpg(i) && !(live.flags[i]! & RowFlag.separator))!;
    for (const i of [...withEpg, without]) await h.data.user.setFavorite(`${FAKE_SOURCE_ID}|live|${1000 + i}`, true);
    const { getByTestId } = renderScreen(Screen, h);
    await settle();
    for (const i of withEpg) expect(getByTestId(`fav-${i}`).textContent).toMatch(/Now: .+Next: .+/);
    expect(getByTestId(`fav-${without}`).textContent).toBe(`${live.name(without)}${strings.en.noInfo}`);
    fireEvent.click(getByTestId(`fav-open-${withEpg[0]}`));
    await settle();
    expect(h.playback.callsOf('play')[0]!.args[0].ref.rid).toBe(1000 + withEpg[0]!);
    const recent = gridView(h.data.section(FAKE_SOURCE_ID, 'movie')!, ALL, 'added');
    const cells = Array.from(getByTestId('home-recent-movie').querySelectorAll('[data-pos]')).map((e) => e.getAttribute('data-testid'));
    expect(cells).toEqual(Array.from(recent.subarray(0, ROW_LIMIT), (i) => `poster-${i}`));
    expect(getByTestId('home-recent-series')).toBeTruthy();
  });

  it('verdicts that land later update the badges', async () => {
    const h = harness({ playback: { canPlay: () => 'unknown' } });
    const { container } = renderScreen(Screen, h);
    await settle();
    const badges = () => new Set(Array.from(container.querySelectorAll('[data-testid^="badge-"]'), (e) => e.textContent));
    expect(badges()).toEqual(new Set()); // an unknown verdict has no badge
    expect(container.querySelectorAll('[data-testid^="poster-"][data-pos]').length).toBeGreaterThan(0);
    act(() => { h.playback.setVerdicts(() => 'no'); });
    expect(badges()).toEqual(new Set([strings.en.notPlayable]));
    act(() => { h.playback.setVerdicts(() => 'yes'); });
    expect(badges()).toEqual(new Set());
  });
});

describe('Home: a refresh of the catalogue moves the rows', () => {
  /** Row i is now the old row i - 1; index lookups answer when the test opens them. */
  function refresh(h: ReturnType<typeof harness>) {
    const section = h.data.section.bind(h.data), indexOf = h.data.indexOf.bind(h.data);
    const g = gate();
    const next = new Map((['live', 'movie', 'series'] as const).map((kind) => {
      const s = section(FAKE_SOURCE_ID, kind)!, old = (i: number) => (i - 1 + s.count) % s.count;
      return [kind, { ...s, name: (i: number) => s.name(old(i)), icon: (i: number) => s.icon(old(i)) }] as const;
    }));
    h.data.section = (_s, kind) => next.get(kind);
    h.data.indexOf = async (ref) => { await g.wait; return (await indexOf(ref)) + 1; };
    return { found: g.open, go: () => act(async () => { h.data.emitSync({ source: FAKE_SOURCE_ID, phase: 'idle' }); }) };
  }

  it('a badge, a progress bar and a channel stay with their title; until it is found again its card opens nothing', async () => {
    const h = harness();
    await seed(h);
    await h.data.user.setFavorite(`${FAKE_SOURCE_ID}|live|1003`, true);
    const r = renderScreen(Screen, h);
    await settle();
    const film = r.getByTestId('continue-open-movie-5').textContent!, channel = r.getByTestId('fav-open-3').textContent!;
    const details = h.data.calls.filter((c) => c.method === 'detail').length;
    const x = refresh(h);
    await x.go();
    expect([r.getByTestId('continue-open-movie-5').textContent, r.getByTestId('fav-open-3').textContent]).toEqual([film, channel]);
    fireEvent.click(r.getByTestId('continue-open-movie-5'));
    fireEvent.click(r.getByTestId('fav-open-3'));
    await settle();
    expect([h.pushes, h.playback.callsOf('play')]).toEqual([[], []]);
    x.found();
    await settle();
    expect([r.queryByTestId('continue-open-movie-5'), r.queryByTestId('fav-open-3')]).toEqual([null, null]);
    expect([r.getByTestId('continue-open-movie-6').textContent, r.getByTestId('fav-open-4').textContent]).toEqual([film, channel]);
    expect(h.data.calls.filter((c) => c.method === 'detail').length).toBe(details); // nothing asked to the provider
    fireEvent.click(r.getByTestId('continue-open-movie-6'));
    expect(h.pushes).toEqual([{ screen: 'detail', params: { kind: 'movie', idx: 6 } }]);
  });
});

describe('Home: hidden items', () => {
  const lock = (h: ReturnType<typeof harness>, rows: readonly (readonly ['live' | 'movie' | 'series', number])[]) => {
    const locked = rows.flatMap(([kind, idx]) => {
      const sec = h.data.section(FAKE_SOURCE_ID, kind)!;
      return sec.categories.filter((_, c) => sec.members(c).indexOf(idx) >= 0).map((c) => c.rid);
    });
    return h.data.user.setGroups(FAKE_SOURCE_ID, { hidden: [], renamed: {}, locked });
  };

  it('are in no row or hero, and ask for no detail, until the PIN; locked again they go at once', async () => {
    const h = harness();
    await seed(h);
    await h.data.user.setFavorite(`${FAKE_SOURCE_ID}|live|1001`, true);
    await h.data.user.setFavorite(`${FAKE_SOURCE_ID}|live|1030`, true);
    await lock(h, [['series', 1], ['movie', 5], ['live', 1]]);
    h.data.calls.length = 0;
    const movies = h.data.section(FAKE_SOURCE_ID, 'movie')!, shows = h.data.section(FAKE_SOURCE_ID, 'series')!;
    const locked = new Set(h.data.user.groups(FAKE_SOURCE_ID).locked);
    const isLocked = (sec: typeof movies, i: number) => sec.categories.some((c, k) => locked.has(c.rid) && sec.members(k).indexOf(i) >= 0);
    const { container, getByTestId, queryByTestId } = renderScreen(Screen, h);
    await settle();
    const hidden = () => ['continue-series-1', 'continue-movie-5', 'fav-1'].map((id) => !!queryByTestId(id));
    expect([hidden(), !!getByTestId('fav-30')]).toEqual([[false, false, false], true]);
    const asked = () => h.data.calls.filter((c) => c.method === 'detail').map((c) => (c.args[0] as ItemRef).rid);
    expect(asked()).not.toContain(90_001);
    const ids = (row: string) => Array.from(getByTestId(row).querySelectorAll('[data-pos]'), (e) => Number(e.getAttribute('data-testid')!.slice(7)));
    expect(ids('home-recent-movie').length).toBe(ROW_LIMIT);
    expect(ids('home-recent-movie').some((i) => isLocked(movies, i))).toBe(false);
    expect(ids('home-recent-series').some((i) => isLocked(shows, i))).toBe(false);
    act(() => unlock());
    await settle();
    expect([hidden(), asked().includes(90_001)]).toEqual([[true, true, true], true]);
    expect(getByTestId('home-hero-title').textContent).toBe(shows.name(1).replace(/ \(\d+\)$/, '')); // the newest one
    act(() => lockNow());
    expect(hidden()).toEqual([false, false, false]);
    expect(getByTestId('home-hero-title').textContent).not.toBe(shows.name(1).replace(/ \(\d+\)$/, ''));
    expect(ids('home-recent-movie').some((i) => isLocked(movies, i))).toBe(false);
    expect(container.textContent).not.toContain('S1 E3');
  });

  it('a relock while a detail is read asks for no hidden series after it', async () => {
    const h = harness();
    await seed(h);
    await lock(h, [['series', 0]]);
    unlock();
    const detail = h.data.detail.bind(h.data);
    const asked: unknown[] = [];
    h.data.detail = async (ref) => { asked.push(ref.rid); lockNow(); return detail(ref); };
    await continueWatching(h.data, FAKE_SOURCE_ID);
    // Newest first: series 1 (shown unless it shares the locked category), then series 0 must not be asked.
    expect(asked).toEqual([90_001]);
  });

  it('a favorite channel pressed, then locked while its row is read, is not played', async () => {
    const h = harness();
    await h.data.user.setFavorite(`${FAKE_SOURCE_ID}|live|1001`, true);
    await lock(h, [['live', 1]]);
    unlock();
    const { getByTestId } = renderScreen(Screen, h);
    await settle();
    const rows = holdRows(h);
    fireEvent.click(getByTestId('fav-open-1'));
    await settle(5);
    act(() => lockNow());
    rows[0]!.open();
    await settle();
    expect([h.playback.callsOf('play'), h.pushes]).toEqual([[], []]);
  });
});

/** A promise the test resolves. */
function gate() {
  let open!: () => void;
  const wait = new Promise<void>((r) => { open = r; });
  return { wait, open };
}
/** Rows answer (per request, in order) only when the test opens them. */
function holdRows(h: ReturnType<typeof harness>) {
  const real = h.data.row.bind(h.data);
  const rows: { i: number; open(): void }[] = [];
  h.data.row = (source, kind, i) => new Promise<RowView>((resolve) => { rows.push({ i, open: () => resolve(real(source, kind, i)) }); });
  return rows;
}

describe('Home: a favorite channel that is still starting', () => {
  async function mount() {
    const h = harness();
    const favs = [1, 2];
    for (const i of favs) await h.data.user.setFavorite(`${FAKE_SOURCE_ID}|live|${1000 + i}`, true);
    const r = renderScreen(Screen, h);
    await settle();
    return { h, r, favs, press: async (i: number) => { fireEvent.click(r.getByTestId(`fav-open-${i}`)); await settle(5); } };
  }

  it('leaving while the row is read plays nothing', async () => {
    const { h, r, favs, press } = await mount();
    const rows = holdRows(h);
    await press(favs[0]!);
    expect(rows.map((x) => x.i)).toEqual([favs[0]]);
    r.unmount();
    rows[0]!.open();
    await settle();
    expect(h.playback.callsOf('play')).toHaveLength(0);
    expect(h.playback.callsOf('stop')).toHaveLength(0);
    expect(h.pushes).toEqual([]);
  });

  it('leaving during play() stops it once and opens no Player', async () => {
    const { h, r, favs, press } = await mount();
    const g = gate();
    h.playback.holdPlay = g.wait;
    await press(favs[0]!);
    expect(h.playback.callsOf('play')).toHaveLength(1);
    r.unmount();
    g.open();
    await settle();
    expect(h.playback.callsOf('stop')).toHaveLength(1);
    expect(h.pushes).toEqual([]);
  });

  it.each([['in order', [0, 1]], ['the newest first', [1, 0]]])('two presses, rows answering %s: only the newest plays; leaving after it stops nothing', async (_n, order) => {
    const { h, r, favs, press } = await mount();
    const rows = holdRows(h);
    await press(favs[0]!);
    await press(favs[1]!);
    for (const k of order as number[]) { rows[k]!.open(); await settle(5); }
    expect(h.playback.callsOf('play').map((c) => c.args[0].ref.rid)).toEqual([1000 + favs[1]!]);
    expect(h.pushes).toEqual([{ screen: 'player' }]);
    r.unmount();
    expect(h.playback.callsOf('stop')).toHaveLength(0);
  });
});

describe('strings', () => {
  it('both locales have the same non-empty keys', () => {
    expect(Object.keys(strings.it).sort()).toEqual(Object.keys(strings.en).sort());
    for (const v of [...Object.values(strings.it), ...Object.values(strings.en)]) expect(v.length).toBeGreaterThan(0);
  });
});
