import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-ignore -- plain ESM module without types
import { startMock } from '../../../tests/iptv-mock/server.mjs';
import { cleanTitle, isFailedResult, linkMeta, MATCH_NEGATIVE_TTL_MS, MATCH_TTL_MS } from '@monktv/meta-core';
import type { MatchCacheLike, MetaMatch, MetaQuery } from '@monktv/meta-core';
import type { HttpResult, HttpRouter } from '@monktv/source-core';
import { createTmdb, languageChain, TMDB_ATTRIBUTION, tmdbEntry } from '../src/index';
import { metaCtx, recordingRouter } from '../../meta-core/test/helpers';

const KEY = 'tmdb-test-key';
let m: any;
let base: string;
const stats = async () => (await fetch(`${m.url}/__stats`)).json();
const q = (raw: string, ids: MetaQuery['ids'] = {}, kind: 'movie' | 'series' = 'movie'): MetaQuery => {
  const t = cleanTitle(raw);
  const out: MetaQuery = { kind, ids, title: t, lang: 'it' };
  if (t.year) out.year = t.year;
  return out;
};
// Synthetic catalog (fixtures/iptv/lib): work w has TMDB id 10000 + 3w and IMDb tt(1000000 + w); TMDB knows w % 10 != 9,
// its year is +1 for w % 17 == 0, its Italian overview is empty for w % 6 == 0.
const W1 = { title: 'La Ponte Infinito Ombra', year: 2010, tmdb: 10003, imdb: 'tt1000001' };
const W17 = { title: 'Il Promessa Eco', year: 2002, tmdb: 10051 };
const W6 = { tmdb: 10018 };

beforeAll(async () => { m = await startMock({ port: 0, port2: 0, httpsPort: 0 }); base = `${m.url}/tmdb/3`; });
afterAll(async () => { await m.close(); });
beforeEach(() => { m.reset(); });

describe('createTmdb lookup', () => {
  it('order: provider TMDB id (no request) → /find for an IMDb id → title search', async () => {
    const { http, requests } = recordingRouter();
    const t = createTmdb({ apiKey: KEY });
    const ctx = metaCtx(http, base);
    expect(await t.lookup(q(`${W1.title} (${W1.year})`, { tmdb: W1.tmdb, imdb: W1.imdb }), ctx)).toEqual([{ id: `tmdb:movie:${W1.tmdb}`, score: 100, via: 'provider-id' }]);
    expect(requests.length).toBe(0);
    expect(await t.lookup(q(`${W1.title} (${W1.year})`, { imdb: W1.imdb }), ctx)).toEqual([{ id: `tmdb:movie:${W1.tmdb}`, score: 100, via: 'external-id' }]);
    expect(requests.map((r) => new URL(r.url).pathname)).toEqual(['/tmdb/3/find/tt1000001']);
    expect(new URL(requests[0]!.url).searchParams.get('external_source')).toBe('imdb_id');
    const s = await t.lookup(q(`${W1.title} (${W1.year}) FHD`), ctx);
    expect(s[0]).toEqual({ id: `tmdb:movie:${W1.tmdb}`, score: 120, via: 'title-year' });
    const u = new URL(requests[1]!.url);
    expect(u.pathname).toBe('/tmdb/3/search/movie');
    expect(Object.fromEntries(u.searchParams)).toEqual({ api_key: KEY, query: 'la ponte infinito ombra', include_adult: 'false', language: 'it', year: '2010' });
    // IMDb id unknown to TMDB → /find empty → title search
    requests.length = 0;
    await t.lookup(q('A Harbor Lettera (1972)', { imdb: 'tt1000009' }), ctx);
    expect(requests.map((r) => new URL(r.url).pathname)).toEqual(['/tmdb/3/find/tt1000009', '/tmdb/3/search/movie', '/tmdb/3/search/movie']);
  });

  it('the year check: exact year scores +20; a ±1 year is found by one retry without the year and scores +8', async () => {
    const { http, requests } = recordingRouter();
    const t = createTmdb({ apiKey: KEY });
    const r = await t.lookup(q(`${W17.title} (${W17.year})`), metaCtx(http, base));
    expect(r[0]).toEqual({ id: `tmdb:movie:${W17.tmdb}`, score: 108, via: 'title-year' });
    expect(requests.map((x) => new URL(x.url).searchParams.get('year'))).toEqual(['2002', null]);
    // series use first_air_date_year
    requests.length = 0;
    const tv = await t.lookup(q('Le Ombra Proibito Castello (1991)', {}, 'series'), metaCtx(http, base));
    expect(tv[0]).toEqual({ id: 'tmdb:tv:200003', score: 120, via: 'title-year' });
    expect(new URL(requests[0]!.url).pathname).toBe('/tmdb/3/search/tv');
    expect(new URL(requests[0]!.url).searchParams.get('first_air_date_year')).toBe('1991');
  });

  it('sends simple GETs only: api_key in the query, no Content-Type, no custom header, no preflight', async () => {
    const { http, requests } = recordingRouter();
    const t = createTmdb({ apiKey: KEY });
    const ctx = metaCtx(http, base);
    await t.lookup(q(`${W1.title} (${W1.year})`), ctx);
    await t.fetch(`tmdb:movie:${W1.tmdb}`, [], ctx);
    expect(requests.length).toBeGreaterThan(1);
    for (const r of requests) {
      expect(r.method).toBe('GET');
      expect(r.headers).toBeUndefined();
      expect(new URL(r.url).searchParams.get('api_key')).toBe(KEY);
    }
    const st = await stats();
    expect(st.preflights).toBe(0);
    expect(st.nonSimple).toBe(0);
  });

  it('429: waits Retry-After, retries once, then gives up non-fatally (marked failed)', async () => {
    const { http, requests } = recordingRouter();
    const t = createTmdb({ apiKey: KEY });
    const t0 = Date.now();
    const r = await t.lookup(q(`${W1.title} (${W1.year})`), metaCtx(http, `${m.url}/x/rate=429;retry=1/tmdb/3`));
    expect(r).toEqual([]);
    expect(isFailedResult(r)).toBe(true);
    expect(requests.length).toBe(2);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(950);
  });

  it('failures are non-fatal: wrong key, dead host, no key', async () => {
    const { http } = recordingRouter();
    const bad = createTmdb({ apiKey: 'wrong' });
    const r1 = await bad.lookup(q(`${W1.title} (${W1.year})`), metaCtx(http, base));
    expect(r1).toEqual([]);
    expect(isFailedResult(r1)).toBe(true);
    const f1 = await bad.fetch(`tmdb:movie:${W1.tmdb}`, [], metaCtx(recordingRouter().http, base));
    expect(f1).toEqual({});
    expect(isFailedResult(f1)).toBe(true);
    const dead = createTmdb({ apiKey: KEY, timeoutMs: 2000 });
    const r2 = await dead.lookup(q('Film (2001)'), metaCtx(recordingRouter().http, 'http://127.0.0.1:9/3'));
    expect(isFailedResult(r2)).toBe(true);
    const none = createTmdb();
    expect(isFailedResult(await none.lookup(q('Film (2001)'), metaCtx(recordingRouter().http, base)))).toBe(true);
  });
});

describe('createTmdb failures against a scripted router', () => {
  const answer = (json: unknown, status = 200): HttpResult => ({ status, finalUrl: '', redirected: false, headers: () => null, json });
  /** Answers each request in turn (an Error rejects) and records the URLs. */
  function scripted(...answers: (HttpResult | Error)[]): { http: HttpRouter; urls: URL[] } {
    const urls: URL[] = [];
    const get = async (url: string): Promise<HttpResult> => {
      urls.push(new URL(url));
      const a = answers[urls.length - 1];
      if (!a || a instanceof Error) throw a || new Error('unexpected request');
      return a;
    };
    return { http: { for: () => ({ get }) }, urls };
  }
  const failures: [string, HttpResult | Error][] = [
    ['HTTP 500', answer({ results: [] }, 500)], ['a null answer', answer(null)], ['a text answer', answer('html')], ['a network error', new Error('network')],
  ];
  it.each(failures)('a failed search with a year makes one request, not two: %s', async (_n, failure) => {
    const { http, urls } = scripted(failure, answer({ results: [] }));
    const r = await createTmdb({ apiKey: KEY }).lookup(q('Film (2001)'), metaCtx(http, base));
    expect([r, isFailedResult(r), urls.map((u) => u.searchParams.get('year'))]).toEqual([[], true, ['2001']]);
  });
  it.each(failures)('a failed retry, /find, detail or language request: %s', async (_n, failure) => {
    const retry = scripted(answer({ results: [] }), failure);
    const r = await createTmdb({ apiKey: KEY }).lookup(q('Film (2001)'), metaCtx(retry.http, base));
    expect([r, isFailedResult(r), retry.urls.length]).toEqual([[], true, 2]);
    const find = scripted(failure, failure);
    const f = await createTmdb({ apiKey: KEY }).lookup(q('Film (2001)', { imdb: 'tt1' }), metaCtx(find.http, base));
    const i = await createTmdb({ apiKey: KEY }).fetch('imdb:tt1', [], metaCtx(find.http, base));
    expect([f, isFailedResult(f), i, isFailedResult(i), find.urls.length]).toEqual([[], true, {}, true, 2]);
    // A failed fallback language keeps the first answer and asks no further language.
    const lang = scripted(answer({ id: 5, title: 'T' }), failure, answer({ overview: 'EN' }));
    const rec = await createTmdb({ apiKey: KEY }).fetch('tmdb:movie:5', ['plot'], metaCtx(lang.http, base));
    expect([rec, isFailedResult(rec), lang.urls.length]).toEqual([{ id: 'tmdb:movie:5', tmdb: 5, title: 'T', titles: ['T'], lang: 'it' }, false, 2]);
  });
  it('a first search without a results list is retried; an empty answer is no failure', async () => {
    const { http, urls } = scripted(answer({}), answer({}));
    const r = await createTmdb({ apiKey: KEY }).lookup(q('Film (2001)'), metaCtx(http, base));
    expect([r, isFailedResult(r), urls.map((u) => u.searchParams.get('year'))]).toEqual([[], false, ['2001', null]]);
    const noKey = scripted();
    const n = await createTmdb().lookup(q('Film (2001)'), metaCtx(noKey.http, base));
    expect([n, isFailedResult(n), noKey.urls.length]).toEqual([[], true, 0]);
  });
});

describe('createTmdb fetch', () => {
  it('maps /movie/{id} with credits, images, external_ids and videos to a MetaRecord', async () => {
    const { http, requests } = recordingRouter();
    const t = createTmdb({ apiKey: KEY });
    const r = await t.fetch(`tmdb:movie:${W1.tmdb}`, [], metaCtx(http, base));
    expect(requests.length).toBe(1);
    const u = new URL(requests[0]!.url);
    expect(u.pathname).toBe(`/tmdb/3/movie/${W1.tmdb}`);
    expect(u.searchParams.get('append_to_response')).toBe('credits,images,external_ids,videos,translations,alternative_titles');
    expect(u.searchParams.get('language')).toBe('it');
    expect(r).toMatchObject({ id: `tmdb:movie:${W1.tmdb}`, tmdb: W1.tmdb, imdb: W1.imdb, title: W1.title, year: W1.year, lang: 'it',
      titles: [W1.title, `English ${W1.title}`, `Otra ${W1.title}`] });
    expect(r.overview && r.overview.length).toBeGreaterThan(10);
    expect(r.poster?.host).toBe('tmdb');
    expect(r.poster?.path).toMatch(/^\/.+\.jpg$/);
    expect(r.logo?.path).toMatch(/\.png$/);
    expect(r.cast?.length).toBe(6);
    expect(r.cast?.[0]).toMatchObject({ role: 'Ruolo 1', photo: { host: 'tmdb' } });
    expect(r.director?.length).toBe(1);
    expect(typeof r.runtimeMin).toBe('number');
    expect(r.genres?.length).toBe(1);
  });

  it('language chain lang → lang-REGION → en when the Italian overview is empty', async () => {
    expect(languageChain('it-IT')).toEqual(['it', 'it-IT', 'en']);
    expect(languageChain('it')).toEqual(['it', 'en']);
    expect(languageChain('en-US')).toEqual(['en', 'en-US']);
    const { http, requests } = recordingRouter();
    const t = createTmdb({ apiKey: KEY });
    const r = await t.fetch(`tmdb:movie:${W6.tmdb}`, ['plot'], metaCtx(http, base));
    expect(requests.map((x) => new URL(x.url).searchParams.get('language'))).toEqual(['it', 'it-IT', 'en']);
    expect(r.overview).toMatch(/^EN /);
    expect(r.lang).toBe('en');
    // `want` without cast/images/trailer appends only external_ids
    expect(new URL(requests[0]!.url).searchParams.get('append_to_response')).toBe('external_ids');
  });

  it('imdb: ids go through /find; TV details map name and first_air_date', async () => {
    const { http, requests } = recordingRouter();
    const t = createTmdb({ apiKey: KEY });
    const r = await t.fetch(`imdb:${W1.imdb}`, ['title'], metaCtx(http, base));
    expect(requests.map((x) => new URL(x.url).pathname)).toEqual(['/tmdb/3/find/tt1000001', `/tmdb/3/movie/${W1.tmdb}`]);
    expect(r.title).toBe(W1.title);
    const tv = await t.fetch('tmdb:tv:200003', [], metaCtx(http, base));
    expect(tv).toMatchObject({ id: 'tmdb:tv:200003', title: 'Le Ombra Proibito Castello', year: 1991, imdb: 'tt5000001' });
  });
});

describe('TMDB with linkMeta: match cache TTLs', () => {
  function memCache(): MatchCacheLike & { sets: [string, MetaMatch | null, number | undefined][] } {
    const data = new Map<string, MetaMatch | null>();
    const sets: [string, MetaMatch | null, number | undefined][] = [];
    return { sets, get: async (k) => data.get(k), set: async (k, v, ttl) => { sets.push([k, v, ttl]); data.set(k, v); } };
  }
  it('positive 30 d, negative 24 h, errors (429, wrong key) never cached', async () => {
    const cache = memCache();
    const t = createTmdb({ apiKey: KEY });
    const { http, requests } = recordingRouter();
    const ctx = metaCtx(http, base);
    expect((await linkMeta(q(`${W1.title} (${W1.year})`), [t], { match: cache, key: 'src|movie|1' }, ctx))?.id).toBe(`tmdb:movie:${W1.tmdb}`);
    expect(cache.sets[0]![2]).toBe(MATCH_TTL_MS);
    const n = requests.length;
    await linkMeta(q(`${W1.title} (${W1.year})`), [t], { match: cache, key: 'src|movie|1' }, ctx);
    expect(requests.length).toBe(n);
    expect(await linkMeta(q('Zzzq Nonexistent (1999)'), [t], { match: cache, key: 'src|movie|2' }, ctx)).toBeNull();
    expect(cache.sets[1]).toEqual(['src|movie|2', null, MATCH_NEGATIVE_TTL_MS]);
    const before = cache.sets.length;
    expect(await linkMeta(q('Zzzq Other (1999)'), [createTmdb({ apiKey: 'wrong' })], { match: cache, key: 'src|movie|3' }, metaCtx(recordingRouter().http, base))).toBeNull();
    expect(await linkMeta(q('Zzzq Other (1999)'), [t], { match: cache, key: 'src|movie|4' }, metaCtx(recordingRouter().http, `${m.url}/x/rate=429;retry=1/tmdb/3`))).toBeNull();
    expect(cache.sets.length).toBe(before);
  });
});

describe('tmdbEntry', () => {
  it('descriptor: key setting, secrets, attribution; load() reads the key from ctx.secrets', async () => {
    expect(tmdbEntry.descriptor).toMatchObject({ label: 'TMDB', needsKey: true, secrets: ['apiKey'], attribution: TMDB_ATTRIBUTION });
    expect(tmdbEntry.descriptor.settings).toEqual([{ key: 'apiKey', kind: 'secret', label: 'TMDB API key (v3)', required: true }]);
    const p = await tmdbEntry.load();
    expect(p).toMatchObject({ id: 'tmdb', needsKey: true, languages: 'any', apiVersion: 1 });
    const { http } = recordingRouter();
    const r = await p.lookup(q(`${W1.title} (${W1.year})`), metaCtx(http, base, { secrets: { apiKey: KEY } }));
    expect(r[0]?.id).toBe(`tmdb:movie:${W1.tmdb}`);
  });
});

describe('createTmdb content', () => {
  const paths = (rs: { url: string }[]) => rs.map((r) => new URL(r.url).pathname.replace('/tmdb/3/', ''));

  it('lists: the documented endpoints, the language, pages; adult rows are dropped; one request per list', async () => {
    const { http, requests } = recordingRouter();
    const c = createTmdb({ apiKey: KEY }).content!;
    const ctx = metaCtx(http, base);
    expect(c.lists).toEqual({ movie: ['trending', 'today', 'now', 'popular', 'top', 'digital', 'upcoming'], series: ['trending', 'today', 'now', 'popular', 'top', 'anime', 'kdrama'] });
    const first = await c.list('movie', 'trending', 1, ctx);
    for (const id of ['now', 'popular', 'top'] as const) expect((await c.list('movie', id, 1, ctx)).length).toBe(20);
    expect(paths(requests)).toEqual(['trending/movie/week', 'movie/now_playing', 'movie/popular', 'movie/top_rated']);
    expect(Object.fromEntries(new URL(requests[0]!.url).searchParams)).toEqual({ api_key: KEY, language: 'it' });
    expect(first.length).toBe(20);
    expect(first.some((x) => x.title === 'Adult Row')).toBe(false);
    const out = first.find((x) => x.tmdb === 900001)!;
    expect(out).toMatchObject({ id: 'tmdb:movie:900001', kind: 'movie', title: 'Quartz Meridian', originalTitle: 'Quartz Meridian', year: 2020, rating: 6.5, poster: { host: 'tmdb' }, backdrop: { host: 'tmdb' } });
    const page2 = await c.list('movie', 'popular', 2, ctx);
    expect([page2.length, new URL(requests[4]!.url).searchParams.get('page')]).toEqual([20, '2']);
    expect(await c.list('movie', 'featured', 1, ctx)).toEqual([]);
    expect(requests.length).toBe(5);
  });

  it('TV lists and row mapping; search sends include_adult=false; rows without a title are dropped', async () => {
    const urls: URL[] = [];
    const rows = { results: [{ id: 1, name: 'Uno', original_name: 'One', first_air_date: '2001-02-03', vote_average: 7, vote_count: 0 }, { id: 2, name: '' },
      { id: 3, name: 'X', adult: true }, { name: 'no id' }] };
    const http = { for: () => ({ get: async (u: string): Promise<HttpResult> => { urls.push(new URL(u)); return { status: 200, finalUrl: '', redirected: false, headers: () => null, json: rows }; } }) } as HttpRouter;
    const c = createTmdb({ apiKey: KEY }).content!;
    for (const id of ['trending', 'today', 'now', 'popular', 'top'] as const) expect(await c.list('series', id, 1, metaCtx(http, base))).toEqual([{ id: 'tmdb:tv:1', kind: 'series', title: 'Uno', originalTitle: 'One', year: 2001, tmdb: 1 }]);
    await c.search('series', ' uno ', metaCtx(http, base));
    expect(urls.map((u) => u.pathname.replace('/tmdb/3/', ''))).toEqual(['trending/tv/week', 'trending/tv/day', 'tv/on_the_air', 'tv/popular', 'tv/top_rated', 'search/tv']);
    expect(Object.fromEntries(urls[5]!.searchParams)).toEqual({ api_key: KEY, query: 'uno', include_adult: 'false', language: 'it' });
  });

  it('discover lists: the query of each, the dates and the region of the language; one card by id', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 10, 30) });
    try {
      const urls: URL[] = [];
      let json: unknown = { results: [{ id: 1, title: 'Uno', name: 'Uno' }] };
      const http = { for: () => ({ get: async (u: string): Promise<HttpResult> => { urls.push(new URL(u)); return { status: 200, finalUrl: '', redirected: false, headers: () => null, json }; } }) } as unknown as HttpRouter;
      const c = createTmdb({ apiKey: KEY }).content!;
      const ask = async (kind: 'movie' | 'series', id: 'digital' | 'upcoming' | 'anime' | 'kdrama') => {
        expect(await c.list(kind, id, 1, metaCtx(http, base))).toHaveLength(1);
        const u = urls[urls.length - 1]!, { api_key: _k, language, include_adult, sort_by, ...rest } = Object.fromEntries(u.searchParams);
        expect([language, include_adult, sort_by]).toEqual(['it', 'false', 'popularity.desc']);
        return [u.pathname.replace('/tmdb/3/', ''), rest];
      };
      expect(await ask('movie', 'digital')).toEqual(['discover/movie', { region: 'IT', with_release_type: '4', 'release_date.gte': '2026-10-01', 'release_date.lte': '2026-11-30' }]);
      expect(await ask('movie', 'upcoming')).toEqual(['discover/movie', { region: 'IT', with_release_type: '2|3', 'release_date.gte': '2026-12-01', 'release_date.lte': '2027-03-30' }]);
      expect(await ask('series', 'anime')).toEqual(['discover/tv', { with_genres: '16', with_keywords: '210024', 'air_date.gte': '2025-06-08', 'vote_count.gte': '10' }]);
      expect(await ask('series', 'kdrama')).toEqual(['discover/tv', { with_genres: '18', with_origin_country: 'KR', 'first_air_date.gte': '2025-11-30' }]);
      expect([await c.list('movie', 'anime', 1, metaCtx(http, base)), await c.list('series', 'digital', 1, metaCtx(http, base)), urls.length]).toEqual([[], [], 4]);
      json = { id: 5, name: 'Cinque' };
      expect(await c.byTmdb!('series', 5, metaCtx(http, base))).toEqual([{ id: 'tmdb:tv:5', kind: 'series', title: 'Cinque', tmdb: 5 }]);
      expect(urls[4]!.pathname).toContain('/tv/5');
      json = { id: 6, title: 'Adult', adult: true };
      expect(await c.byTmdb!('movie', 6, metaCtx(http, base))).toEqual([]);
    } finally { vi.useRealTimers(); }
  });

  it('search by a part of the title; an empty query makes no request; failures are marked', async () => {
    const { http, requests } = recordingRouter();
    const c = createTmdb({ apiKey: KEY }).content!;
    expect((await c.search('movie', 'quartz', metaCtx(http, base))).map((x) => x.id)).toEqual(['tmdb:movie:900001']);
    expect(await c.search('movie', '  ', metaCtx(http, base))).toEqual([]);
    expect(requests.length).toBe(1);
    const bad = await createTmdb({ apiKey: 'wrong' }).content!.list('movie', 'top', 1, metaCtx(recordingRouter().http, base));
    expect([bad, isFailedResult(bad)]).toEqual([[], true]);
  });

  it('seasons and titles of a TV record: localized, original, translated, alternative; no duplicates', async () => {
    const json = { id: 7, name: 'Uno', number_of_seasons: 3, original_name: 'One', translations: { translations: [{ data: { name: 'Uno' } }, { data: { name: 'Eins' } }, { data: {} }, {}] },
      alternative_titles: { results: [{ title: 'One ' }, { title: 'Unus' }] } };
    const http = { for: () => ({ get: async (): Promise<HttpResult> => ({ status: 200, finalUrl: '', redirected: false, headers: () => null, json }) }) } as HttpRouter;
    const rec = await createTmdb({ apiKey: KEY }).fetch('tmdb:tv:7', ['title'], metaCtx(http, base));
    expect([rec.titles, rec.seasons]).toEqual([['Uno', 'One', 'Eins', 'Unus'], 3]);
  });
});
