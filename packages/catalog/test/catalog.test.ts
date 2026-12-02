import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-ignore -- plain ESM module without types
import { startMock } from '../../../tests/iptv-mock/server.mjs';
import { createCatalog, type Catalog, type CatalogStore } from '../src/index';

// platform.fetch goes to the mock; `local` answers the routes the mock does not have, `patch` edits a mock answer.
const h = vi.hoisted(() => ({
  lowEnd: false,
  fetch: (_u: string, _i?: RequestInit): Promise<Response> => Promise.reject(new Error('unset')),
}));
vi.mock('@monktv/platform', () => ({
  platform: {
    get lowEnd() {
      return h.lowEnd;
    },
    fetch: (u: RequestInfo | URL, i?: RequestInit) => h.fetch(String(u), i),
  },
}));

const KEY = 'tmdb-test-key';
const TMDB = 'https://api.themoviedb.org/3/';
const CINE = 'https://v3-cinemeta.strem.io/';
let m: { url: string; close(): Promise<void>; reset(): void };
let urls: string[];
let prefix: string;
let local: Record<string, unknown>;
let patch: ((path: string, json: any) => any) | undefined;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const pathOf = (u: string): string => u.replace(TMDB, '').replace(CINE, '').split('?')[0] as string;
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
  h.fetch = async (u, i) => {
    urls.push(u);
    const p = pathOf(u);
    if (p in local) return json(local[p]);
    const res = await fetch(
      u.replace(TMDB, `${m.url}${prefix}/tmdb/3/`).replace(CINE, `${m.url}${prefix}/cinemeta/`),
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
    expect(c.attribution).toBe("Questo prodotto usa l'API di TMDB ma non è approvato né certificato da TMDB.");
    expect(createCatalog({ tmdbKey: KEY, language: 'en-GB' }).attribution).toBe(
      'This product uses the TMDB API but is not endorsed or certified by TMDB.',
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
    expect(d.cast!.length).toBe(6);
    expect(d.cast![0]!.photo).toMatch(/\/w185\//);
    expect(d.similar!.map((t) => t.id)).toEqual(['tmdb:movie:10006']);
    expect(d.seasons).toBeUndefined();
    const u = new URL(urls[urls.length - 1]!);
    expect(u.searchParams.get('append_to_response')).toBe(
      'external_ids,credits,similar,images,translations,release_dates',
    );
    expect(u.searchParams.get('include_image_language')).toBe('it,en,null');
    urls = [];
    expect(await c.title('imdb:tt1000001', signal())).toEqual(d);
    expect(urls.map(pathOf)).toEqual(['find/tt1000001']); // details came from the cache
  });

  it('series: seasons without Specials, episodes, content rating', async () => {
    patch = (p, j) =>
      p === 'tv/200003'
        ? {
            ...j,
            seasons: [{ season_number: 0, name: 'Speciali', episode_count: 2 }, ...j.seasons],
            content_ratings: { results: [{ iso_3166_1: 'US', rating: 'TV-14' }] },
          }
        : j;
    const c = tmdb();
    const d = await c.title('tmdb:tv:200003', signal());
    expect(d.type).toBe('series');
    expect(d.certification).toBe('TV-14');
    expect(d.seasons!.length).toBe(20);
    expect(d.seasons![0]).toMatchObject({ number: 1, name: 'Season 1', episodeCount: 85 });
    const eps = await c.episodes('tmdb:tv:200003', 1, signal());
    expect(eps.length).toBe(85);
    expect(eps[0]).toMatchObject({ season: 1, episode: 1, name: 'Episode 1', runtime: 45 });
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
    expect(d.seasons![0]).toMatchObject({ number: 1, name: 'Season 1' });
    expect(d.cast![0]).toEqual({ name: 'Clara Azzurri' });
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
