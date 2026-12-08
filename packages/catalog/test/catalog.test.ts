import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startMock } from '../../../tests/iptv-mock/server.ts';
import {
  createCatalog,
  listLink,
  parseListLink,
  type Catalog,
  type CatalogStore,
  type MediaType,
  type RowDef,
  type TmdbPage,
} from '../src/index';
import { discoverQuery, pickTrailers } from '../src/tmdb';

// platform.fetch goes to the mock; `local` answers the routes the mock does not have, `patch` edits a mock answer.
const h = vi.hoisted(() => ({
  lowEnd: false,
  webSecurity: false,
  fetch: (_u: string, _i?: RequestInit): Promise<Response> => Promise.reject(new Error('unset')),
}));
vi.mock('@monktv/platform', async () => ({
  lru: (await import('../../platform/src/lru')).lru,
  platform: {
    get lowEnd() {
      return h.lowEnd;
    },
    get webSecurity() {
      return h.webSecurity;
    },
    fetch: (u: RequestInfo | URL, i?: RequestInit) => h.fetch(String(u), i),
  },
}));

const KEY = 'tmdb-test-key';
const TMDB = 'https://api.themoviedb.org/3/';
const CINE = 'https://v3-cinemeta.strem.io/';
const MDB = 'https://mdblist.com/';
let m: { url: string; close(): Promise<void>; reset(): void };
let urls: string[];
let prefix: string;
let local: Record<string, unknown>;
let patch: ((path: string, json: any) => any) | undefined;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const pathOf = (u: string): string => u.replace(TMDB, '').replace(CINE, '').replace(MDB, '').split('?')[0] as string;
const signal = (): AbortSignal => new AbortController().signal;

beforeAll(async () => {
  m = await startMock({ port: 0, port2: 0, httpsPort: 0 });
});
afterAll(async () => {
  await m.close();
});
beforeEach(() => {
  m.reset();
  urls = [];
  prefix = '';
  local = {};
  patch = undefined;
  h.lowEnd = false;
  h.webSecurity = false;
  h.fetch = async (u, i) => {
    urls.push(u);
    const p = pathOf(u);
    if (p in local) return json(local[p]);
    const res = await fetch(
      u
        .replace(TMDB, `${m.url}${prefix}/tmdb/3/`)
        .replace(CINE, `${m.url}${prefix}/cinemeta/`)
        .replace(MDB, `${m.url}${prefix}/mdblist/`),
      i,
    );
    return patch && res.ok ? json(patch(p, await res.json())) : res;
  };
});
afterEach(() => {
  vi.useRealTimers();
});

const tmdb = () => createCatalog({ tmdbKey: KEY, language: 'it-IT' });
const cinemeta = () => createCatalog({ language: 'it-IT' });

describe('TMDB', () => {
  it('Home, Movies and Series rows', () => {
    const c = tmdb();
    // The terms' notice, in the catalog's language.
    expect(c.attribution).toBe(
      "Questo prodotto usa l'API di TMDB ma non è approvato né certificato da TMDB. Dove si guardano i titoli: dati di JustWatch.",
    );
    expect(createCatalog({ tmdbKey: KEY, language: 'en-GB' }).attribution).toBe(
      'This product uses the TMDB API but is not endorsed or certified by TMDB. Where titles stream: data from JustWatch.',
    );
    expect(c.rows().map((r) => `${r.id}${r.style === 'top10' ? '*' : ''}`)).toEqual([
      'trending',
      'top10-movie*',
      'top10-series*',
      'popular-movie',
      'popular-series',
      'top-rated',
      'now-playing',
      'on-the-air',
      'upcoming',
    ]);
    expect(c.rows('movie').map((r) => r.id)).toEqual([
      'trending-movie',
      'top10-movie',
      'popular-movie',
      'top-rated-movie',
      'now-playing',
      'upcoming',
    ]);
    expect(c.rows('series').map((r) => r.id)).toEqual([
      'trending-series',
      'top10-series',
      'popular-series',
      'top-rated-series',
      'on-the-air',
      'airing-today',
    ]);
  });

  it('a row page: language, region, image URLs, no adult rows, empty past the last page', async () => {
    local['genre/movie/list'] = { genres: [{ id: 18, name: 'Dramma' }] };
    const row = tmdb()
      .rows('movie')
      .find((r) => r.id === 'popular-movie')!;
    const page = await row.load(1, signal());
    expect(page.length).toBe(20);
    expect(page.some((t) => t.tmdb === 900099)).toBe(false);
    expect(page[0]).toMatchObject({ id: `tmdb:movie:${page[0]!.tmdb}`, type: 'movie', year: 2010 });
    expect(page[0]!.poster).toMatch(/^https:\/\/image\.tmdb\.org\/t\/p\/w342\/\w+\.jpg$/);
    expect(page[0]!.backdrop).toMatch(/\/w1280\//);
    const u = new URL(urls.find((x) => x.includes('movie/popular'))!);
    expect([u.searchParams.get('language'), u.searchParams.get('region'), u.searchParams.get('api_key')]).toEqual([
      'it-IT',
      'IT',
      KEY,
    ]);
    expect(await row.load(6, signal())).toEqual([]);
  });

  it('BCP 47 tags with a script or a numeric region give a valid TMDB language and region', async () => {
    local['movie/popular'] = { results: [], total_pages: 1 };
    const params = async (language: string) => {
      urls = [];
      await createCatalog({ tmdbKey: KEY, language }).rows('movie')[2]!.load(1, signal());
      const u = new URL(urls.find((x) => x.includes('movie/popular'))!);
      return [u.searchParams.get('language'), u.searchParams.get('region')];
    };
    expect(await params('es-419')).toEqual(['es', null]);
    expect(await params('zh-Hant-TW')).toEqual(['zh-TW', 'TW']);
    expect(await params('zh-Hant')).toEqual(['zh-TW', 'TW']);
    expect(await params('sr-Latn-RS')).toEqual(['sr-RS', 'RS']);
    expect(await params('pt_BR')).toEqual(['pt-BR', 'BR']);
  });

  it('genres on rows, top 10 and the mixed trending row', async () => {
    h.lowEnd = true;
    local['genre/movie/list'] = { genres: [{ id: 28, name: 'Azione' }] };
    local['genre/tv/list'] = { genres: [{ id: 18, name: 'Dramma' }] };
    const rows = Array.from({ length: 12 }, (_, k) => ({
      id: k + 1,
      title: `M${k}`,
      genre_ids: [28, 18],
      poster_path: '/p.jpg',
    }));
    local['trending/movie/day'] = { results: rows, total_pages: 1 };
    local['trending/all/day'] = {
      results: [
        { id: 1, media_type: 'movie', title: 'A' },
        { id: 2, media_type: 'person', name: 'P' },
        { id: 3, media_type: 'tv', name: 'S' },
      ],
    };
    const c = tmdb();
    // The first page asks for the genre lists beside its own request.
    expect((await c.rows()[0]!.load(1, signal())).map((t) => t.id)).toEqual(['tmdb:movie:1', 'tmdb:tv:3']);
    const top = await c
      .rows()
      .find((r) => r.id === 'top10-movie')!
      .load(1, signal());
    expect(top.length).toBe(10);
    expect(top[0]).toMatchObject({ genres: ['Azione', 'Dramma'], poster: 'https://image.tmdb.org/t/p/w185/p.jpg' });
    expect(await c.rows()[1]!.load(2, signal())).toEqual([]);
  });

  it('genreRows: one discover row per genre', async () => {
    local['genre/tv/list'] = {
      genres: [
        { id: 18, name: 'Dramma' },
        { id: 35, name: 'Commedia' },
      ],
    };
    local['discover/tv'] = { results: [{ id: 7, name: 'X' }], total_pages: 1 };
    const rows = await tmdb().genreRows('series', signal());
    expect(rows.map((r) => [r.id, r.title])).toEqual([
      ['genre-tv-18', 'Dramma'],
      ['genre-tv-35', 'Commedia'],
    ]);
    expect((await rows[0]!.load(1, signal())).map((t) => t.id)).toEqual(['tmdb:tv:7']);
    expect(new URL(urls.find((u) => u.includes('discover/tv'))!).searchParams.get('with_genres')).toBe('18');
  });

  it('title: both ids, logo, aka, cast, certification; IMDb ids go through /find', async () => {
    patch = (p, j) =>
      p === 'movie/10003'
        ? {
            ...j,
            release_dates: {
              results: [
                { iso_3166_1: 'US', release_dates: [{ certification: 'R' }] },
                { iso_3166_1: 'IT', release_dates: [{ certification: '' }, { certification: 'VM14' }] },
              ],
            },
            recommendations: { results: [] },
            similar: {
              results: [
                { id: 10006, title: 'Simile' },
                { id: 1, title: 'Adult', adult: true },
              ],
            },
          }
        : j;
    const c = tmdb();
    const d = await c.title('tmdb:movie:10003', signal());
    expect(d).toMatchObject({
      id: 'tmdb:movie:10003',
      tmdb: 10003,
      imdb: 'tt1000001',
      name: 'La Ponte Infinito Ombra',
      year: 2010,
      aka: ['English La Ponte Infinito Ombra'],
      certification: 'VM14',
    });
    expect(d.logo).toMatch(/^https:\/\/image\.tmdb\.org\/t\/p\/w500\/\w+\.png$/);
    // The director first, named by the app; then the cast.
    expect(d.cast!.length).toBe(7);
    expect(d.cast![0]).toMatchObject({ director: true });
    expect(d.cast![0]!.role).toBeUndefined();
    expect(d.cast![1]!.photo).toMatch(/\/w185\//);
    expect(d.cast![1]!.director).toBeUndefined();
    // No recommendations: the similar titles.
    expect(d.similar!.map((t) => t.id)).toEqual(['tmdb:movie:10006']);
    expect(d.seasons).toBeUndefined();
    const u = new URL(urls[urls.length - 1]!);
    expect(u.searchParams.get('append_to_response')).toBe(
      'external_ids,credits,recommendations,similar,images,translations,videos,watch/providers,release_dates',
    );
    expect(u.searchParams.get('include_image_language')).toBe('it,en,null');
    expect(u.searchParams.get('include_video_language')).toBe('it,en,null');
    urls = [];
    // Kept mapped under each id it answers to, the raw answer not at all.
    expect(await c.title('imdb:tt1000001', signal())).toBe(d);
    expect(c.knownTitle('tmdb:movie:10003')).toBe(d);
    expect(urls).toEqual([]);
    expect(await tmdb().title('imdb:tt1000001', signal())).toEqual(d);
    expect(urls.map(pathOf)).toEqual(['find/tt1000001', 'movie/10003']);
  });

  it("logo: the detail's pick from the light images answer, kept; a known detail asks nothing", async () => {
    const c = tmdb();
    expect(c.knownLogo('tmdb:movie:10003')).toBeUndefined();
    const logo = await c.logo('tmdb:movie:10003', signal());
    expect(urls.map(pathOf)).toEqual(['movie/10003/images']);
    expect(new URL(urls[0]!).searchParams.get('include_image_language')).toBe('it,en,null');
    expect(c.knownLogo('tmdb:movie:10003')).toBe(logo);
    expect(await c.logo('tmdb:movie:10003', signal())).toBe(logo);
    expect(urls.length).toBe(1);
    // The same URL the detail gives the page.
    expect((await c.title('tmdb:movie:10003', signal())).logo).toBe(logo);
    // No logo: known as none, not asked again.
    local['movie/10006/images'] = { id: 10006, logos: [] };
    expect(await c.logo('tmdb:movie:10006', signal())).toBeUndefined();
    urls = [];
    expect(await c.logo('tmdb:movie:10006', signal())).toBeUndefined();
    expect(urls).toEqual([]);
    // A title already detailed answers from its detail.
    const other = tmdb();
    const d = await other.title('tmdb:movie:10003', signal());
    urls = [];
    expect(await other.logo('tmdb:movie:10003', signal())).toBe(d.logo);
    expect(urls).toEqual([]);
  });

  it('more like this: recommendations first, else similar; the director once, first; each actor once', async () => {
    patch = (p, j) =>
      p === 'movie/10006'
        ? {
            ...j,
            credits: {
              cast: [
                { id: 1, name: 'A', character: 'Uno' },
                { id: 1, name: 'A', character: 'Uno' },
                { id: 2, name: 'B' },
              ],
              crew: [
                { id: 3, name: 'W', job: 'Writer' },
                { id: 4, name: 'D', job: 'Director', profile_path: '/d.jpg' },
                { id: 5, name: 'E', job: 'Director' },
              ],
            },
            recommendations: { results: [{ id: 10009, title: 'Raccomandato' }] },
            similar: { results: [{ id: 10012, title: 'Simile' }] },
          }
        : j;
    const d = await tmdb().title('tmdb:movie:10006', signal());
    expect(d.similar!.map((t) => t.id)).toEqual(['tmdb:movie:10009']);
    expect(d.cast!.map((p) => [p.name, p.role, !!p.director])).toEqual([
      ['D', undefined, true],
      ['A', 'Uno', false],
      ['B', undefined, false],
    ]);
    expect(d.cast![0]!.photo).toMatch(/\/w185\/d\.jpg$/);
  });

  it('where it streams: the region, subscriptions then free then ads, by priority, 4 at most; none: absent', async () => {
    const offer = (id: number, name: string, prio: number) => ({
      provider_id: id,
      provider_name: name,
      logo_path: `/${id}.jpg`,
      display_priority: prio,
    });
    const answer = {
      IT: {
        ads: [offer(1796, 'Ads', 1)],
        free: [offer(222, 'Free', 1)],
        flatrate: [offer(337, 'C', 3), offer(8, 'A', 1), offer(119, 'B', 2)],
        rent: [offer(2, 'Store', 1)],
      },
      US: { flatrate: [offer(15, 'US only', 1)] },
    };
    patch = (p, j) =>
      p === 'movie/10006'
        ? { ...j, 'watch/providers': { results: answer } }
        : p === 'movie/10009'
          ? { ...j, 'watch/providers': { results: { IT: { rent: [offer(2, 'Store', 1)] } } } }
          : j;
    const c = tmdb();
    const d = await c.title('tmdb:movie:10006', signal());
    expect(d.streams!.map((x) => x.name)).toEqual(['A', 'B', 'C', 'Free']);
    expect(d.streams![0]!.logo).toMatch(/\/w154\/8\.jpg$/);
    expect((await c.title('tmdb:movie:10009', signal())).streams).toBeUndefined();
    expect(c.attribution).toMatch(/JustWatch/);
    expect(createCatalog({ tmdbKey: KEY, language: 'en-US' }).attribution).toMatch(/JustWatch/);
  });

  it("a film's saga: named in its details, its films (in release order) from the collection page", async () => {
    const c = tmdb();
    const d = await c.title('tmdb:movie:10030', signal());
    expect(d.collection).toEqual({ id: 7101, name: 'Mock saga' });
    const saga = await c.preview({ kind: 'tmdb', of: 'collection', id: 7101 }, signal());
    expect(saga.titles.map((t) => t.id)).toContain('tmdb:movie:10030');
    expect((await c.title('tmdb:movie:10003', signal())).collection).toBeUndefined();
  });

  it('cast and director carry their TMDB id: their page in one request', async () => {
    const c = tmdb();
    const d = await c.title('tmdb:movie:10003', signal());
    expect(d.cast!.every((p) => typeof p.id === 'number')).toBe(true);
    const actor = d.cast![1]!;
    urls = [];
    const p = await c.person(actor.id!, signal());
    const asked = urls.filter((u) => pathOf(u).startsWith('person/'));
    expect(asked.map(pathOf)).toEqual([`person/${actor.id}`]);
    expect(new URL(asked[0]!).searchParams.get('append_to_response')).toBe('combined_credits,translations');
    expect(p).toMatchObject({ id: actor.id, name: actor.name, placeOfBirth: 'Roma, Lazio, Italia' });
    expect(p.photo).toMatch(/\/w342\//);
    expect(p.birthday).toMatch(/^\d{4}-\d\d-\d\d$/);
    // Known for: acting, most voted first, each title once, 20 at most; the talk show left out.
    expect(p.knownFor.length).toBeGreaterThan(5);
    expect(p.knownFor.length).toBeLessThanOrEqual(20);
    expect(new Set(p.knownFor.map((t) => t.id)).size).toBe(p.knownFor.length);
    expect(p.knownFor.some((t) => t.name === 'Late Night Mock')).toBe(false);
    expect(p.knownFor.some((t) => t.role)).toBe(true);
    // Every title once, newest first; a film they acted in and directed keeps the role.
    const years = p.credits.map((t) => t.year ?? 0);
    expect(years).toEqual(years.slice().sort((a, b) => b - a));
    expect(new Set(p.credits.map((t) => t.id)).size).toBe(p.credits.length);
    expect(p.credits.filter((t) => t.director).length).toBe(6);
    expect(p.credits.length).toBe(24);
  });

  it('a person: the English biography when TMDB has none in the language; known for directing; Cinemeta has none', async () => {
    const c = tmdb();
    const director = (await c.title('tmdb:movie:10003', signal())).cast![0]!;
    expect(director.director).toBe(true);
    // Mock people with an even id have no Italian biography.
    const even = director.id! % 2 ? director.id! + 1 : director.id!;
    const p = await c.person(even, signal());
    expect(p.biography).toMatch(/^EN /);
    expect(p.knownFor[0]!.director).toBe(true);
    const odd = await c.person(even + 1, signal());
    expect(odd.biography).not.toMatch(/^EN /);
    expect((await c.person(1, signal()).catch((e) => e)).status).toBe(404);
    expect(
      (
        await cinemeta()
          .person(1, signal())
          .catch((e) => e)
      ).status,
    ).toBe(404);
  });

  it('series: seasons without Specials, episodes, content rating', async () => {
    patch = (p, j) =>
      p === 'tv/200003'
        ? {
            ...j,
            seasons: [
              { season_number: 0, name: 'Speciali', episode_count: 2 },
              ...j.seasons.map((x: any) => (x.season_number === 2 ? { ...x, name: undefined } : x)),
            ],
            content_ratings: { results: [{ iso_3166_1: 'US', rating: 'TV-14' }] },
          }
        : j;
    const c = tmdb();
    const d = await c.title('tmdb:tv:200003', signal());
    expect(d.type).toBe('series');
    expect(d.certification).toBe('TV-14');
    expect(d.seasons!.length).toBe(20);
    expect(d.seasons![0]).toMatchObject({ number: 1, name: 'Season 1', episodeCount: 85 });
    // The app names a season the provider did not name.
    expect(d.seasons![1]).toMatchObject({ number: 2, name: '' });
    const eps = await c.episodes('tmdb:tv:200003', 1, signal());
    expect(eps.length).toBe(85);
    expect(eps[0]).toMatchObject({ season: 1, episode: 1, name: expect.stringMatching(/^Puntata 1 di /), runtime: 45 });
    expect(eps[0]!.still).toMatch(/^https:\/\/image\.tmdb\.org\/t\/p\/w300\//);
  });

  it('search uses search/multi and drops people', async () => {
    local['search/multi'] = {
      results: [
        { id: 5, media_type: 'tv', name: 'Q' },
        { id: 6, media_type: 'person', name: 'P' },
      ],
    };
    expect((await tmdb().search(' q ', signal())).map((t) => t.id)).toEqual(['tmdb:tv:5']);
    expect(await tmdb().search('  ', signal())).toEqual([]);
  });

  it('people: from the same search request, best known first, 3 at most, with what they are known for (if TMDB says)', async () => {
    const c = tmdb();
    expect(await c.search('grigiotti', signal())).toEqual([]);
    const people = await c.searchPeople('grigiotti', signal());
    expect(urls.map(pathOf).filter((p) => p.indexOf('search/') === 0)).toEqual(['search/multi']);
    expect(people.length).toBeGreaterThan(0);
    expect(people.length).toBeLessThanOrEqual(3);
    for (const p of people) {
      expect(p.name).toMatch(/Grigiotti/);
      // The mock knows nothing for every 5th person, as TMDB for some: the app asks `person` for them.
      expect(p.knownFor.length).toBe(p.id % 5 ? 3 : 0);
      if (p.knownFor[0]) expect(p.knownFor[0].id).toMatch(/^tmdb:movie:/);
    }
    expect(await cinemeta().searchPeople('grigiotti', signal())).toEqual([]);
  });

  it('errors carry the status, never the key', async () => {
    const c = createCatalog({ tmdbKey: 'wrong-secret-key', language: 'en' });
    const e = await c.title('tmdb:movie:10003', signal()).catch((x) => x);
    expect(e.status).toBe(401);
    expect(`${e.message} ${e.stack}`).not.toContain('wrong-secret-key');
    expect(
      (
        await tmdb()
          .title('tmdb:movie:10029', signal())
          .catch((x) => x)
      ).status,
    ).toBe(404);
  });

  it('a 429 is retried once after Retry-After, then fails', async () => {
    prefix = `/x/${encodeURIComponent('rate=429;retry=0;after=0')}`;
    const e = await tmdb()
      .rows('movie')[2]!
      .load(1, signal())
      .catch((x) => x);
    expect(e.status).toBe(429);
    expect(urls.filter((u) => u.includes('movie/popular')).length).toBe(2);
  });

  it('waits for Retry-After before the retry', async () => {
    vi.useFakeTimers();
    let n = 0;
    h.fetch = async (u) =>
      u.includes('genre/')
        ? json({}, 404)
        : ++n === 1
          ? json({}, 429, { 'Retry-After': '2' })
          : json({ results: [{ id: 1, title: 'A' }] });
    const p = tmdb().rows('movie')[2]!.load(1, signal());
    await vi.advanceTimersByTimeAsync(1999);
    expect(n).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect((await p).length).toBe(1);
    expect(n).toBe(2);
  });

  it('many rows at once (Home, Movies, Series and genre rows) never wait for a time window', async () => {
    vi.useFakeTimers();
    h.fetch = async (u) =>
      json(u.includes('genre/') ? { genres: [] } : { results: [{ id: 1, title: 'A' }], total_pages: 1 });
    const c = tmdb();
    const rows = c.rows().concat(c.rows('movie'), c.rows('series'));
    for (let g = 1; g <= 40; g++)
      rows.push({
        id: `g${g}`,
        title: '',
        load: (p, s) => c.rows('movie')[2]!.load(p + g, s),
        cached: () => undefined,
      });
    let done = 0;
    for (const r of rows) r.load(1, signal()).then(() => done++);
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(rows.length);
  });

  it('shares requests in flight and caches them; one caller can give up alone', async () => {
    const seen: AbortSignal[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    h.fetch = async (u, i) => {
      urls.push(u);
      if (u.includes('genre/')) return json({});
      const s = i!.signal!;
      seen.push(s);
      await (u.includes('page=2')
        ? new Promise((_, no) => s.addEventListener('abort', () => no(new Error('aborted'))))
        : gate);
      return json({ results: [{ id: 1, title: 'A' }] });
    };
    const row = tmdb().rows('movie')[2]!;
    const a = new AbortController(),
      b = new AbortController();
    const pa = row.load(1, a.signal),
      pb = row.load(1, b.signal);
    await new Promise((r) => setTimeout(r, 0));
    a.abort();
    await expect(pa).rejects.toMatchObject({ name: 'AbortError' });
    expect(seen[0]!.aborted).toBe(false);
    release();
    expect((await pb).length).toBe(1);
    expect(await row.load(1, signal())).toEqual(await pb);
    expect(seen.length).toBe(1);

    const c = new AbortController();
    const pc = row.load(2, c.signal);
    await new Promise((r) => setTimeout(r, 0));
    c.abort();
    await expect(pc).rejects.toMatchObject({ name: 'AbortError' });
    expect(seen[1]!.aborted).toBe(true);
  });
});

describe('Cinemeta', () => {
  it('rows: IMDb ids, TMDB ids from moviedb_id, medium posters, skip paging; follows redirects', async () => {
    prefix = `/x/${encodeURIComponent('redirect=cross-host')}`;
    const c = cinemeta();
    expect(c.attribution).toMatch(/^Dati da Cinemeta/);
    expect(createCatalog({ language: 'en' }).attribution).toMatch(/^Data from Cinemeta/);
    expect(c.rows().map((r) => r.id)).toEqual([
      'top10-movie',
      'top10-series',
      'popular-movie',
      'popular-series',
      'featured-movie',
      'featured-series',
      'new-movie',
      'new-series',
    ]);
    const page = await c.rows('movie')[0]!.load(1, signal());
    expect(page.length).toBe(50);
    expect(page[0]).toMatchObject({
      id: 'imdb:tt1000000',
      imdb: 'tt1000000',
      tmdb: 10000,
      type: 'movie',
      year: 1974,
      rating: 5.6,
      poster: 'https://images.metahub.space/poster/medium/tt1000000/img',
    });
    const p2 = await c.rows('movie')[0]!.load(2, signal());
    expect(p2[0]!.id).not.toBe(page[0]!.id);
    expect(urls.map(pathOf)).toEqual(['catalog/movie/top.json', 'catalog/movie/top/skip=50.json']);
    expect((await c.rows('series')[1]!.load(1, signal())).length).toBe(10);
  });

  it('series title, seasons and episodes from one meta request', async () => {
    // Real Cinemeta answers meta/movie/<series id> with a bare movie meta; it must never be asked first.
    local['meta/movie/tt5000000.json'] = {
      meta: { id: 'tt5000000', type: 'movie', name: 'Lo Eco Harbor', runtime: '57 min' },
    };
    const c = cinemeta();
    const d = await c.title('imdb:tt5000000', signal());
    expect(d).toMatchObject({
      id: 'imdb:tt5000000',
      type: 'series',
      tmdb: 200000,
      imdb: 'tt5000000',
      name: 'Lo Eco Harbor',
      year: 1989,
    });
    expect(d.seasons![0]).toMatchObject({ number: 1, name: '' });
    expect(d.cast![0]).toEqual({ name: 'Clara Azzurri' });
    expect(d.cast!.some((p) => p.director)).toBe(false); // Cinemeta names no director of a series
    const eps = await c.episodes('imdb:tt5000000', 1, signal());
    expect(eps[0]).toMatchObject({ season: 1, episode: 1, name: 'Episode 1', airDate: '1989-09-02' });
    expect(eps.length).toBe(d.seasons![0]!.episodeCount);
    expect(urls.map(pathOf)).toEqual(['meta/series/tt5000000.json']);
  });

  it('movie title, runtime, search and genre rows; TMDB and unknown ids reject with 404', async () => {
    const c = cinemeta();
    const d = await c.title('imdb:tt1000001', signal());
    expect(d).toMatchObject({ type: 'movie', tmdb: 10003, runtime: expect.any(Number) });
    expect(d.seasons).toBeUndefined();
    // The director first, as on TMDB.
    expect(d.cast![0]!.director).toBe(true);
    expect(d.cast!.slice(1).every((p) => !p.director)).toBe(true);
    expect(urls.map(pathOf)).toEqual(['meta/series/tt1000001.json', 'meta/movie/tt1000001.json']);
    for (const id of ['tmdb:tv:200003', 'imdb:tt0000009'])
      expect((await c.episodes(id, 1, signal()).catch((e) => e)).status).toBe(404);
    const found = await c.search('quartz', signal());
    expect(found.map((t) => t.id).slice(0, 2)).toEqual(['imdb:tt9000001', 'imdb:tt9100002']);
    expect(found[0]!.tmdb).toBeUndefined();
    local['manifest.json'] = {
      catalogs: [
        { type: 'movie', id: 'top', extra: [{ name: 'genre', options: ['Action', 'Sci-Fi'] }, { name: 'skip' }] },
      ],
    };
    const rows = await c.genreRows('movie', signal());
    expect(rows.map((r) => r.title)).toEqual(['Action', 'Sci-Fi']);
    local['catalog/movie/top/genre=Sci-Fi&skip=50.json'] = { metas: [{ id: 'tt1', name: 'S' }] };
    expect((await rows[1]!.load(2, signal())).map((t) => t.id)).toEqual(['imdb:tt1']);
    expect((await c.title('tmdb:movie:603', signal()).catch((e) => e)).status).toBe(404);
  });

  it('errors never carry the search text', async () => {
    h.fetch = async () => json({}, 500);
    const e = await cinemeta()
      .search('my private query', signal())
      .catch((x) => x);
    expect(e.message).toBe('Cinemeta catalog/movie/top: HTTP 500');
  });
});

describe('language (items 10, 11)', () => {
  it('detail name and overview: the app language, else the original of a film in it, else English', async () => {
    const noIt = (j: any) => ({
      ...j,
      overview: '',
      translations: { translations: j.translations.translations.filter((x: any) => x.iso_639_1 !== 'it') },
    });
    patch = (p, j) => (p === 'movie/10003' ? { ...noIt(j), original_language: 'en' } : j);
    let d = await tmdb().title('tmdb:movie:10003', signal());
    expect(d.name).toBe('English La Ponte Infinito Ombra');
    expect(d.overview).toMatch(/^EN /);
    // TMDB's own answer stays as a name to match sources by.
    expect(d.aka).toContain('La Ponte Infinito Ombra');
    patch = (p, j) =>
      p === 'movie/10003' ? { ...noIt(j), original_language: 'it', original_title: 'Il Ponte Originale' } : j;
    d = await createCatalog({ tmdbKey: KEY, language: 'it-IT' }).title('tmdb:movie:10003', signal());
    expect(d.name).toBe('Il Ponte Originale');
    // An Italian overview wins over English.
    patch = undefined;
    d = await createCatalog({ tmdbKey: KEY, language: 'it-IT' }).title('tmdb:movie:10003', signal());
    expect(d.overview).not.toMatch(/^EN /);
  });

  it('aka: every title TMDB sent, so sources named in another language match (item 15)', async () => {
    patch = (p, j) =>
      p === 'movie/10003'
        ? {
            ...j,
            translations: {
              translations: j.translations.translations.concat([
                { iso_639_1: 'de', iso_3166_1: 'DE', data: { title: 'Die Brücke' } },
                { iso_639_1: 'it', iso_3166_1: 'CH', data: { title: 'La Ponte Infinito Ombra' } },
              ]),
            },
          }
        : j;
    const en = await createCatalog({ tmdbKey: KEY, language: 'en-US' }).title('tmdb:movie:10003', signal());
    expect(en.name).toBe('English La Ponte Infinito Ombra');
    expect(en.aka).toContain('La Ponte Infinito Ombra');
    expect(en.aka).toContain('Die Brücke');
    expect(en.aka).not.toContain(en.name);
    expect(new Set(en.aka).size).toBe(en.aka!.length);
    expect(en.aka!.every((x) => !!x)).toBe(true);
  });

  it('episodes: English fills only empty fields, with one more request per season at most', async () => {
    const seasons = (): string[] => urls.filter((u) => /tv\/\d+\/season\//.test(u));
    // Series 2 of the mock (tmdb 200006) has no Italian episodes: "Episodio N" and no overview.
    const eps = await tmdb().episodes('tmdb:tv:200006', 1, signal());
    expect(eps[0]!.name).toMatch(/^Episode 1 of /);
    expect(eps[0]!.overview).toMatch(/^EN /);
    expect(seasons().map((u) => new URL(u).searchParams.get('language'))).toEqual(['it-IT', 'en-US']);
    // Translated: no second request. English: never one.
    urls = [];
    const it = await tmdb().episodes('tmdb:tv:200003', 1, signal());
    expect(it[0]!.name).toMatch(/^Puntata 1 di /);
    expect(seasons().length).toBe(1);
    urls = [];
    await createCatalog({ tmdbKey: KEY, language: 'en-US' }).episodes('tmdb:tv:200006', 1, signal());
    expect(seasons().length).toBe(1);
    // A failed fallback keeps the Italian season.
    const via = h.fetch;
    h.fetch = (u, i) => (u.indexOf('language=en-US') >= 0 ? Promise.resolve(json({}, 500)) : via(u, i));
    const kept = await tmdb().episodes('tmdb:tv:200006', 1, signal());
    expect(kept[0]!.name).toBe('Episodio 1');
  });
});

describe('trailers (item 14)', () => {
  it('pickTrailers: the app language, then English; Trailer before Teaser; official; newest; YouTube only; 3 at most', () => {
    const v = (key: string, o: object) => ({ key, site: 'YouTube', type: 'Trailer', ...o });
    const ids = pickTrailers(
      [
        v('enTeaser000', { type: 'Teaser', iso_639_1: 'en', official: true }),
        v('vimeo000000', { site: 'Vimeo', iso_639_1: 'it' }),
        v('bad', { iso_639_1: 'it' }),
        v('clip0000000', { type: 'Clip', iso_639_1: 'it' }),
        v('enOfficial0', { iso_639_1: 'en', official: true, published_at: '2024-01-01' }),
        v('itTrailer00', { iso_639_1: 'it', official: false }),
        v('enOld000000', { iso_639_1: 'en', official: true, published_at: '2000-01-01' }),
        v('frTrailer00', { iso_639_1: 'fr', official: true }),
      ],
      'it',
    );
    expect(ids).toEqual(['itTrailer00', 'enOfficial0', 'enOld000000']);
  });

  it('TMDB: one detail request with videos; Cinemeta: trailerStreams; none without videos', async () => {
    const d = await tmdb().title('tmdb:movie:10003', signal());
    expect(d.trailers!.length).toBe(3);
    expect(d.trailers!.every((k) => /^mk[\w-]{9}$/.test(k))).toBe(true);
    const en = await createCatalog({ tmdbKey: KEY, language: 'en-US' }).title('tmdb:movie:10003', signal());
    expect(new URL(urls[urls.length - 1]!).searchParams.get('include_video_language')).toBe('en,null');
    expect(en.trailers![0]).toBe(d.trailers![1]); // the official English trailer first in English
    patch = (p, j) => (p === 'movie/10006' ? { ...j, videos: { results: [] } } : j);
    expect((await tmdb().title('tmdb:movie:10006', signal())).trailers).toBeUndefined();
    const c = await cinemeta().title('imdb:tt1000001', signal());
    expect(c.trailers!.length).toBe(2);
  });
});

describe('custom rows and typed search (items 6, 8)', () => {
  const disc = (o: Partial<Extract<RowDef, { kind: 'discover' }>>): Extract<RowDef, { kind: 'discover' }> => ({
    kind: 'discover',
    type: 'movie',
    sort: 'popular',
    ...o,
  });
  const notGenres = (p: string): boolean => p.indexOf('genre/') !== 0;
  const page = (of: TmdbPage, id: number, type?: MediaType): Extract<RowDef, { kind: 'tmdb' }> => ({
    kind: 'tmdb',
    of,
    id,
    ...(type ? { type } : {}),
  });
  it('discoverQuery', () => {
    const T = '2026-12-02';
    expect(discoverQuery(disc({ genre: 35 }), T)).toBe('with_genres=35&sort_by=popularity.desc&vote_count.gte=20');
    expect(discoverQuery(disc({ type: 'series', years: { from: 2020, to: 2029 } }), T)).toBe(
      'first_air_date.gte=2020-01-01&first_air_date.lte=2029-12-31&sort_by=popularity.desc&vote_count.gte=20',
    );
    expect(discoverQuery(disc({ years: { to: 1979 }, language: 'ja' }), T)).toBe(
      'with_original_language=ja&primary_release_date.lte=1979-12-31&sort_by=popularity.desc&vote_count.gte=20',
    );
    expect(discoverQuery(disc({ provider: { id: 8, region: 'IT' }, sort: 'rated' }), T)).toBe(
      'with_watch_providers=8&watch_region=IT&sort_by=vote_average.desc&vote_count.gte=300',
    );
    expect(discoverQuery(disc({ type: 'series', sort: 'rated' }), T)).toBe(
      'sort_by=vote_average.desc&vote_count.gte=150',
    );
    expect(discoverQuery(disc({ sort: 'newest' }), T)).toBe(
      'primary_release_date.lte=2026-12-02&sort_by=primary_release_date.desc&vote_count.gte=5',
    );
    expect(discoverQuery(disc({ type: 'series', sort: 'newest' }), T)).toBe(
      'first_air_date.lte=2026-12-02&sort_by=first_air_date.desc&vote_count.gte=5',
    );
    expect(discoverQuery(disc({ genre: 28, sort: 'oldest', rating: 7 }), T)).toBe(
      'with_genres=28&vote_average.gte=7&sort_by=primary_release_date.asc&vote_count.gte=50',
    );
    // Search's Discover (as ARVIO): several genres, AND or OR, a rating range and a vote floor, one year, an age
    // rating, anime, a window of the last days.
    expect(
      discoverQuery(
        disc({
          genres: [28, 12],
          anyGenre: true,
          rating: 6,
          maxRating: 8,
          votes: 100,
          cert: { country: 'IT', max: '14+' },
        }),
        T,
      ),
    ).toBe(
      'with_genres=28%7C12&certification_country=IT&certification.lte=14%2B&vote_average.gte=6&vote_average.lte=8&sort_by=popularity.desc&vote_count.gte=100',
    );
    expect(discoverQuery(disc({ genres: [35, 18], year: 2014, released: true }), T)).toBe(
      'with_genres=35%2C18&primary_release_year=2014&sort_by=popularity.desc&vote_count.gte=20',
    );
    expect(
      discoverQuery(disc({ type: 'series', anime: true, genres: [10759], cert: { country: 'US', max: 'R' } }), T),
    ).toBe('with_genres=16%2C10759&with_keywords=210024&sort_by=popularity.desc&vote_count.gte=20');
    expect(discoverQuery(disc({ days: 90, votes: 10 }), T)).toBe(
      'primary_release_date.gte=2026-09-03&primary_release_date.lte=2026-12-02&sort_by=popularity.desc&vote_count.gte=10',
    );
    expect(discoverQuery(disc({ type: 'series', years: { from: 2020, to: 2029 }, released: true }), T)).toBe(
      'first_air_date.gte=2020-01-01&first_air_date.lte=2026-12-02&sort_by=popularity.desc&vote_count.gte=20',
    );
  });

  it('a discover row pages; a TMDB list maps both types and ends; its preview has its name; 404 rejects', async () => {
    const c = tmdb();
    const row = c.customRow('c-1', disc({ type: 'series', genre: 18, sort: 'rated' }))!;
    await row.load(2, signal());
    const u = new URL(urls.find((x) => x.includes('discover/tv'))!);
    expect([u.searchParams.get('page'), u.searchParams.get('with_genres'), u.searchParams.get('sort_by')]).toEqual([
      '2',
      '18',
      'vote_average.desc',
    ]);
    const list = c.customRow('c-2', page('list', 7001))!;
    const p1 = await list.load(1, signal());
    expect(p1.length).toBe(20);
    expect(new Set(p1.map((t) => t.type))).toEqual(new Set(['movie', 'series']));
    expect((await list.load(2, signal())).length).toBe(10);
    expect(await list.load(3, signal())).toEqual([]);
    urls = [];
    const pv = await createCatalog({ tmdbKey: KEY, language: 'it-IT' }).preview(page('list', 7001), signal());
    expect(pv.name).toBe('Mock list');
    // The name comes with the first page: one request (beside the genre names), with the app's key.
    expect(urls.map(pathOf).filter(notGenres)).toEqual(['list/7001']);
    expect(new URL(urls[0]!).searchParams.get('api_key')).toBe(KEY);
    expect((await c.preview(page('list', 9999), signal()).catch((e) => e)).status).toBe(404);
    expect((await c.preview(disc({}), signal())).titles.length).toBeGreaterThan(0);
  });

  it('TMDB pages: a collection in release order, a person by popularity, the others as discover; named by TMDB', async () => {
    const c = tmdb();
    const saga = c.customRow('c-1', page('collection', 7101))!;
    const films = await saga.load(1, signal());
    expect(films.map((t) => [t.type, t.year])).toEqual([2000, 2010, 2020, 2030, 2040].map((y) => ['movie', y]));
    expect(await saga.load(2, signal())).toEqual([]);
    urls = [];
    expect((await tmdb().preview(page('collection', 7101), signal())).name).toBe('Mock saga');
    expect(urls.map(pathOf).filter(notGenres)).toEqual(['collection/7101']);

    // A person: cast and crew once each, without the talk show they appear in; 20 a page, from one request.
    urls = [];
    const person = c.customRow('c-2', page('person', 7201))!;
    const w1 = await person.load(1, signal());
    const w2 = await person.load(2, signal());
    const all = w1.concat(w2);
    expect([w1.length, w2.length]).toEqual([20, 4]);
    expect(new Set(all.map((t) => t.id)).size).toBe(24);
    expect(all.some((t) => t.name === 'Late Night Mock')).toBe(false);
    expect(await person.load(3, signal())).toEqual([]);
    expect(urls.map(pathOf).filter((x) => x === 'person/7201').length).toBe(1);
    expect(new URL(urls.find((x) => pathOf(x) === 'person/7201')!).searchParams.get('append_to_response')).toBe(
      'combined_credits',
    );
    const series = await c.customRow('c-3', page('person', 7201, 'series'))!.load(1, signal());
    expect([series.length, [...new Set(series.map((t) => t.type))]]).toEqual([6, ['series']]);
    expect((await c.preview(page('person', 7201), signal())).name).toBe('Mock Person');

    // A company: films and series interleaved, most popular first; one type when the link names it.
    urls = [];
    const studio = await c.preview(page('company', 7301), signal());
    expect(studio.name).toBe('Mock Studios');
    expect(studio.titles.slice(0, 2).map((t) => t.type)).toEqual(['movie', 'series']);
    const asked = urls.filter((x) => pathOf(x).indexOf('discover/') === 0).map((x) => new URL(x));
    expect(
      asked.map((x) => [pathOf(x.href), x.searchParams.get('with_companies'), x.searchParams.get('sort_by')]),
    ).toEqual([
      ['discover/movie', '7301', 'popularity.desc'],
      ['discover/tv', '7301', 'popularity.desc'],
    ]);
    urls = [];
    await c.customRow('c-4', page('company', 7301, 'movie'))!.load(2, signal());
    expect(urls.map(pathOf)).toEqual(['discover/movie']);

    // A network airs series; a keyword; a genre named from the genre list, in the catalog's language.
    urls = [];
    const net = await c.preview(page('network', 7401), signal());
    expect([net.name, [...new Set(net.titles.map((t) => t.type))]]).toEqual(['Mock Network', ['series']]);
    const discovered = urls.filter((x) => pathOf(x).indexOf('discover/') === 0);
    expect(discovered.map((x) => [pathOf(x), new URL(x).searchParams.get('with_networks')])).toEqual([
      ['discover/tv', '7401'],
    ]);
    expect((await c.preview(page('keyword', 7501, 'movie'), signal())).name).toBe('mock keyword');
    const comedy = (await c.genres('movie', signal())).find((g) => g.id === 35)!;
    urls = [];
    const genre = await c.preview(page('genre', 35, 'movie'), signal());
    expect([genre.name, genre.titles.length > 0]).toEqual([comedy.name, true]);
    expect(new URL(urls.find((x) => pathOf(x) === 'discover/movie')!).searchParams.get('with_genres')).toBe('35');

    // No such page.
    for (const missing of [page('company', 1), page('person', 2), page('collection', 3), page('genre', 999999)])
      expect((await c.preview(missing, signal()).catch((e) => e)).status).toBe(404);
  });

  it('MDBList: keyless public JSON, paged, filled from TMDB (failed ones dropped); a short page ends it; not where browser rules apply', async () => {
    const c = tmdb();
    expect(c.supports('mdblist')).toBe(true);
    const row = c.customRow('c-3', { kind: 'mdblist', path: 'mock/top-mock-titles' })!;
    const p1 = await row.load(1, signal());
    expect(p1.length).toBe(18);
    expect(p1.slice(0, 2).map((t) => t.type)).toEqual(['movie', 'series']);
    expect((await row.load(2, signal())).length).toBe(4);
    expect(await row.load(3, signal())).toEqual([]);
    expect(urls.filter((x) => x.indexOf(MDB) === 0).map((x) => x.slice(MDB.length))).toEqual([
      'lists/mock/top-mock-titles/json?limit=20&offset=0',
      'lists/mock/top-mock-titles/json?limit=20&offset=20',
    ]);
    expect((await c.preview({ kind: 'mdblist', path: 'mock/top-mock-titles' }, signal())).titles.length).toBe(18);
    expect((await c.preview({ kind: 'mdblist', path: 'mock/nope' }, signal()).catch((e) => e)).status).toBe(404);
    h.webSecurity = true;
    const web = tmdb();
    expect(web.supports('mdblist')).toBe(false);
    expect(web.supports('tmdb')).toBe(true);
    expect(web.customRow('c-3', { kind: 'mdblist', path: 'mock/top-mock-titles' })).toBeUndefined();
    const refused = await web.preview({ kind: 'mdblist', path: 'mock/top-mock-titles' }, signal()).catch((e) => e);
    expect(refused.status).toBe(501);
  });

  it('parseListLink: every TMDB page, a language, a slug, a type; MDBList; the sites it cannot read; the rest', () => {
    const at = (of: TmdbPage, id: number, type?: MediaType) => ({ def: page(of, id, type) });
    const cases: [string, unknown][] = [
      ['https://www.themoviedb.org/list/1-the-marvel-universe', at('list', 1)],
      ['https://www.themoviedb.org/it/list/1', at('list', 1)],
      ['themoviedb.org/en-US/list/8236?language=it', at('list', 8236)],
      ['https://www.themoviedb.org/list/8236/movie', at('list', 8236)],
      [' 1 ', at('list', 1)],
      ['https://www.themoviedb.org/collection/10-star-wars-collection', at('collection', 10)],
      ['https://www.themoviedb.org/collection/10-star-wars-collection/tv', at('collection', 10)],
      ['https://www.themoviedb.org/company/420-marvel-studios/movie', at('company', 420, 'movie')],
      ['https://www.themoviedb.org/company/420', at('company', 420)],
      ['https://www.themoviedb.org/network/213-netflix/tv', at('network', 213)],
      ['https://www.themoviedb.org/it-IT/person/287-brad-pitt', at('person', 287)],
      ['http://themoviedb.org/person/287-brad-pitt/tv/', at('person', 287, 'series')],
      ['https://www.themoviedb.org/keyword/9715-superhero/movie#top', at('keyword', 9715, 'movie')],
      ['https://WWW.TheMovieDB.org/genre/35-comedy/tv', at('genre', 35, 'series')],
      ['https://mdblist.com/lists/u/s', { def: { kind: 'mdblist', path: 'u/s' } }],
      ['mdblist.com/lists/u/s/json?x=1', { def: { kind: 'mdblist', path: 'u/s' } }],
      ['https://www.themoviedb.org/movie/603-the-matrix', { site: 'TMDB' }],
      ['https://www.themoviedb.org/list/abc', { site: 'TMDB' }],
      ['https://www.themoviedb.org/list/0', { site: 'TMDB' }],
      ['https://mdblist.com/', { site: 'MDBList' }],
      ['https://m.imdb.com/list/ls000000001/', { site: 'IMDb' }],
      ['https://letterboxd.com/u/list/l/', { site: 'Letterboxd' }],
      ['https://boxd.it/abc', { site: 'Letterboxd' }],
      ['abc', undefined],
      ['0', undefined],
      ['', undefined],
      ['https://notthemoviedb.org/list/1', undefined],
      ['http://panel.example:8080/get.php?username=a&password=b', undefined],
    ];
    for (const [text, want] of cases) expect([text, parseListLink(text)]).toEqual([text, want]);
  });

  it('listLink: the link parseListLink reads back as the same row', () => {
    for (const def of [
      page('list', 1),
      page('collection', 10),
      page('company', 420, 'movie'),
      page('genre', 35, 'series'),
    ])
      expect(parseListLink(listLink(def))).toEqual({ def });
    expect(parseListLink(listLink({ kind: 'mdblist', path: 'u/s' }))).toEqual({
      def: { kind: 'mdblist', path: 'u/s' },
    });
  });

  it('choices: genres, streaming services of the region (best known first), the region', async () => {
    const c = tmdb();
    expect(c.region).toBe('IT');
    expect((await c.genres('movie', signal())).length).toBeGreaterThan(0);
    const p = await c.providers('series', signal());
    expect(p.map((x) => x.name)).toEqual(['Amazon Prime Video', 'Netflix', 'Disney Plus', 'Apple TV', 'Apple TV Plus']);
    expect(p[0]!.logo).toMatch(/\/w92\/prime\.jpg$/);
    expect(new URL(urls[urls.length - 1]!).searchParams.get('watch_region')).toBe('IT');
    // No country in the language, none on the device (tests): the US.
    const bare = createCatalog({ tmdbKey: KEY, language: 'it' });
    expect(bare.region).toBe('US');
    expect((await bare.providers('movie', signal())).map((x) => x.name)).toContain('Hulu');
  });

  it("services: ARVIO's services the region lists, by its priority, under their short names, with large logos", async () => {
    const svc = await tmdb().services(signal());
    expect(svc.map((x) => [x.id, x.name])).toEqual([
      [119, 'Prime Video'],
      [8, 'Netflix'],
      [337, 'Disney+'],
      [350, 'Apple TV+'],
    ]);
    expect(svc[0]!.logo).toMatch(/\/w300\/prime\.jpg$/);
    const us = await createCatalog({ tmdbKey: KEY, language: 'en-US' }).services(signal());
    expect(us.map((x) => x.name)).toEqual(['Netflix', 'Disney+', 'Prime Video', 'Apple TV+', 'Hulu']);
    expect(await cinemeta().services(signal())).toEqual([]);
  });

  it('typed search asks one type only; Cinemeta has no custom rows', async () => {
    await tmdb().search('eco', signal(), 'movie');
    expect(urls.map(pathOf).filter((p) => p.indexOf('search/') === 0)).toEqual(['search/movie']);
    urls = [];
    const c = cinemeta();
    await c.search('eco', signal(), 'series');
    expect(urls.map(pathOf)).toEqual(['catalog/series/top/search=eco.json']);
    expect(c.customRow('c-1', disc({}))).toBeUndefined();
    expect(c.supports('discover')).toBe(false);
    expect(c.region).toBeUndefined();
    expect(await c.providers('movie', signal())).toEqual([]);
    expect((await c.preview(disc({}), signal()).catch((e) => e)).status).toBe(501);
  });
});

describe('store', () => {
  interface Saved {
    v: number;
    id: string;
    rows: Record<string, { at: number; titles: { name: string }[] }>;
  }
  const memory = (value?: unknown) => {
    const s = {
      value: value as Saved | undefined,
      saves: 0,
      load: async () => s.value,
      // The kv encodes it once.
      save(v: unknown) {
        s.value = JSON.parse(JSON.stringify(v));
        s.saves++;
      },
    };
    return s;
  };
  const page = (p: string, n = 3) => ({
    results: Array.from({ length: n }, (_, k) => ({
      id: k + 1,
      media_type: 'movie',
      title: `${p} ${k}`,
      genre_ids: [18],
    })),
    total_pages: 5,
  });
  const normal = (p: string): unknown =>
    p.indexOf('genre/') === 0 ? { genres: [{ id: 18, name: 'Dramma' }] } : page(p);
  let answer: (path: string) => unknown;
  let viaMock: typeof h.fetch;
  const answering = async (u: string): Promise<Response> => {
    urls.push(u);
    const a = await answer(pathOf(u));
    return a instanceof Response ? a : json(a);
  };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    answer = normal;
    viaMock = h.fetch;
    h.fetch = answering;
  });
  const kept = (store: CatalogStore, language = 'it-IT') => createCatalog({ tmdbKey: KEY, language, store });
  const home = (c: Catalog) => c.rows().slice(0, 4);
  const asked = (path: string): number => urls.filter((u) => pathOf(u) === path).length;
  const genreAsks = (): number => urls.filter((u) => pathOf(u).indexOf('genre/') === 0).length;
  /** A first run: Home's first rows loaded and saved. */
  async function seed(store: CatalogStore): Promise<void> {
    const c = kept(store);
    await Promise.all(home(c).map((r) => r.load(1, signal())));
    await vi.advanceTimersByTimeAsync(1000);
    urls = [];
  }
  const names = ['trending/all/day 0', 'trending/all/day 1', 'trending/all/day 2'];

  it('first run: the first pages are kept, a burst of rows in one save after 1 s', async () => {
    const store = memory();
    const c = kept(store);
    await c.ready();
    expect(c.rows()[0]!.cached()).toBeUndefined();
    await Promise.all(home(c).map((r) => r.load(1, signal())));
    await vi.advanceTimersByTimeAsync(999);
    expect(store.saves).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(store.saves).toBe(1);
    expect(store.value).toMatchObject({ v: 1, id: 'tmdb|it-IT' });
    expect(Object.keys(store.value!.rows).sort()).toEqual(['popular-movie', 'top10-movie', 'top10-series', 'trending']);
    expect(store.value!.rows.trending!.titles.map((t) => t.name)).toEqual(names);
  });

  it('younger than 6 h: answered from the store once it was read, with no request', async () => {
    const store = memory();
    await seed(store);
    vi.setSystemTime(Date.now() + 5 * 3600_000);
    const c = kept(store);
    const row = c.rows()[0]!;
    expect(row.cached()).toBeUndefined(); // not read yet
    await c.ready();
    const titles = row.cached()!;
    expect(titles.map((t) => t.name)).toEqual(names);
    expect(await row.load(1, signal())).toEqual(titles);
    await vi.advanceTimersByTimeAsync(2000);
    expect(urls).toEqual([]);
  });

  it('6 h to 3 days: shown at once, refreshed once in the background for the next start', async () => {
    const store = memory();
    await seed(store);
    vi.setSystemTime(Date.now() + 7 * 3600_000);
    let release!: (v: unknown) => void;
    answer = (p) => (p === 'trending/all/day' ? new Promise((r) => (release = r)) : normal(p));
    const c = kept(store);
    const row = c.rows()[0]!;
    // Resolves although the network holds its answer.
    expect((await row.load(1, signal())).map((t) => t.name)).toEqual(names);
    await vi.advanceTimersByTimeAsync(0);
    expect(asked('trending/all/day')).toBe(1);
    expect(row.cached()![0]!.name).toBe('trending/all/day 0');
    await vi.advanceTimersByTimeAsync(0);
    expect(asked('trending/all/day')).toBe(1);
    release(page('fresh'));
    await vi.advanceTimersByTimeAsync(1000);
    const next = kept(store);
    await next.ready();
    expect(next.rows()[0]!.cached()![0]!.name).toBe('fresh 0');
    expect(asked('trending/all/day')).toBe(1);
  });

  it('3 to 30 days: asked again, shown only when the network fails (not when cancelled); older: dropped', async () => {
    const store = memory();
    await seed(store);
    const t0 = Date.now();
    vi.setSystemTime(t0 + 4 * 86400_000);
    h.fetch = () => Promise.reject(new TypeError('offline'));
    const off = kept(store);
    await off.ready();
    expect(off.rows()[0]!.cached()).toBeUndefined();
    expect((await off.rows()[0]!.load(1, signal())).map((t) => t.name)).toEqual(names);
    const ctl = new AbortController();
    ctl.abort();
    await expect(off.rows()[0]!.load(1, ctl.signal)).rejects.toMatchObject({ name: 'AbortError' });
    h.fetch = answering;
    answer = (p) => (p === 'trending/all/day' ? page('new') : normal(p));
    expect((await kept(store).rows()[0]!.load(1, signal()))[0]!.name).toBe('new 0');
    expect(asked('trending/all/day')).toBe(1);
    vi.setSystemTime(t0 + 31 * 86400_000);
    h.fetch = () => Promise.reject(new TypeError('offline'));
    await expect(kept(store).rows()[0]!.load(1, signal())).rejects.toMatchObject({ name: 'CatalogError' });
  });

  it('pages after the first, search, details, episodes and genre rows are never kept', async () => {
    const store = memory();
    answer = (p) => (p === 'movie/1' ? { id: 1, title: 'A' } : p === 'tv/2/season/1' ? { episodes: [] } : normal(p));
    const c = kept(store);
    await c.rows()[0]!.load(2, signal());
    await c.search('quartz', signal());
    await c.title('tmdb:movie:1', signal());
    await c.episodes('tmdb:tv:2', 1, signal());
    const genres = await c.genreRows('movie', signal());
    await genres[0]!.load(1, signal());
    expect(genres[0]!.cached()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2000);
    expect(store.saves).toBe(0);
  });

  it('a custom row keeps its first page under its own id, titles only, served after a restart', async () => {
    const store = memory();
    const def: RowDef = { kind: 'discover', type: 'movie', genre: 18, sort: 'popular' };
    const row = kept(store).customRow('c-1', def)!;
    expect(row.id).toBe('custom:c-1');
    await row.load(1, signal());
    await vi.advanceTimersByTimeAsync(1000);
    expect(Object.keys(store.value!.rows)).toEqual(['custom:c-1']);
    const text = JSON.stringify(store.value);
    expect(text).not.toContain(KEY);
    expect(text).not.toContain('with_genres');
    urls = [];
    const again = kept(store);
    await again.ready();
    expect(
      again
        .customRow('c-1', def)!
        .cached()!
        .map((t) => t.name),
    ).toEqual(['discover/movie 0', 'discover/movie 1', 'discover/movie 2']);
    expect(urls).toEqual([]);
  });

  it('keeps titles only: never the key, a request or what the user typed', async () => {
    vi.useRealTimers();
    h.fetch = viaMock;
    const tmdbStore = memory();
    const c = kept(tmdbStore);
    await Promise.all(c.rows().map((r) => r.load(1, signal())));
    const found = await c.search('quartz', signal());
    await c.title(found[0]!.id, signal());
    const cine = memory();
    const m = createCatalog({ language: 'it-IT', store: cine });
    await Promise.allSettled(m.rows().map((r) => r.load(1, signal())));
    await m.search('quartz', signal());
    await new Promise((r) => setTimeout(r, 1100));
    const text = JSON.stringify(tmdbStore.value);
    expect(Object.keys(tmdbStore.value!.rows).length).toBe(c.rows().length);
    for (const bad of [KEY, 'api_key', 'search', '?', 'quartz']) expect(text).not.toContain(bad);
    const ctext = JSON.stringify(cine.value);
    expect(Object.keys(cine.value!.rows).length).toBeGreaterThan(4);
    for (const bad of ['search=', 'quartz']) expect(ctext).not.toContain(bad);
  });

  it('the saved value stays under 512 KB: the least recently used rows go first', async () => {
    const store = memory();
    answer = (p) =>
      p.indexOf('genre/') === 0
        ? { genres: [] }
        : {
            results: Array.from({ length: 20 }, (_, k) => ({
              id: k + 1,
              title: `${p} ${k}`,
              overview: 'x'.repeat(8000),
            })),
          };
    const c = kept(store);
    for (const r of c.rows().slice(0, 5)) await r.load(1, signal());
    await vi.advanceTimersByTimeAsync(1000);
    expect(JSON.stringify(store.value).length).toBeLessThanOrEqual(512 * 1024);
    expect(Object.keys(store.value!.rows)).toEqual(['top10-movie', 'top10-series', 'popular-movie', 'popular-series']);
  });

  it('a value of another language, provider or format is ignored and overwritten', async () => {
    const titles = [{ id: 'tmdb:movie:9', type: 'movie', name: 'Old' }];
    for (const old of [
      { v: 1, id: 'tmdb|en-US', rows: { trending: { at: Date.now(), titles } } },
      { v: 2, id: 'tmdb|it-IT', rows: { trending: { at: Date.now(), titles } } },
    ]) {
      const store = memory(old);
      const c = kept(store);
      await c.ready();
      expect(c.rows()[0]!.cached()).toBeUndefined();
      expect((await c.rows()[0]!.load(1, signal()))[0]!.name).toBe('trending/all/day 0');
      await vi.advanceTimersByTimeAsync(1000);
      expect(store.value).toMatchObject({ v: 1, id: 'tmdb|it-IT' });
      expect(Object.keys(store.value!.rows)).toEqual(['trending']);
    }
  });

  it('a store that cannot be read means no cache; empty answers and errors are never kept', async () => {
    let saves = 0;
    const c = kept({
      load: () => Promise.reject(new Error('disk')),
      save: () => {
        saves++;
      },
    });
    await expect(c.ready()).resolves.toBeUndefined();
    answer = (p) => (p === 'trending/all/day' ? { results: [] } : p === 'movie/popular' ? json({}, 500) : normal(p));
    expect(await c.rows()[0]!.load(1, signal())).toEqual([]);
    await expect(c.rows()[3]!.load(1, signal())).rejects.toMatchObject({ status: 500 });
    await vi.advanceTimersByTimeAsync(2000);
    expect(saves).toBe(0);
    expect(c.rows()[0]!.cached()).toBeUndefined();
  });

  it('genre names never hold a page; a failed list is asked again by the next page', async () => {
    let release!: (v: unknown) => void;
    const held = new Promise((r) => (release = r));
    answer = (p) => (p.indexOf('genre/') === 0 ? held : normal(p));
    const c = createCatalog({ tmdbKey: KEY, language: 'it-IT' });
    expect((await c.rows('movie')[2]!.load(1, signal()))[0]!.genres).toEqual([]);
    release({ genres: [{ id: 18, name: 'Dramma' }] });
    await vi.advanceTimersByTimeAsync(0);
    expect((await c.rows('movie')[2]!.load(2, signal()))[0]!.genres).toEqual(['Dramma']);
    expect(genreAsks()).toBe(2);

    urls = [];
    answer = (p) => (p.indexOf('genre/') === 0 ? json({}, 500) : normal(p));
    const d = createCatalog({ tmdbKey: KEY, language: 'it-IT' });
    expect((await d.rows('movie')[2]!.load(1, signal()))[0]!.genres).toEqual([]);
    await vi.advanceTimersByTimeAsync(0);
    expect(genreAsks()).toBe(2);
    answer = normal;
    await d.rows('movie')[2]!.load(2, signal());
    await vi.advanceTimersByTimeAsync(0);
    expect(genreAsks()).toBe(4);
    expect((await d.rows('movie')[2]!.load(3, signal()))[0]!.genres).toEqual(['Dramma']);
  });
});
