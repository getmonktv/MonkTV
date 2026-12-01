import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
// @ts-ignore -- plain ESM module without types
import { startMock } from '../../../tests/iptv-mock/server.mjs';
import { cleanTitle, isFailedResult, linkMeta, MATCH_TTL_MS } from '@monktv/meta-core';
import type { HttpResult, HttpRouter } from '@monktv/source-core';
import type { MatchCacheLike, MetaMatch, MetaQuery } from '@monktv/meta-core';
import { CINEMETA_DISCLOSURE, cinemetaEntry, createCinemeta } from '../src/index';
import { metaCtx, recordingRouter } from '../../meta-core/test/helpers';

let m: any;
let base: string;
const stats = async () => (await fetch(`${m.url}/__stats`)).json();
const q = (raw: string, ids: MetaQuery['ids'] = {}, kind: 'movie' | 'series' = 'movie'): MetaQuery => {
  const t = cleanTitle(raw);
  const out: MetaQuery = { kind, ids, title: t, lang: 'it' };
  if (t.year) out.year = t.year;
  return out;
};
const paths = (rs: { url: string }[]) => rs.map((r) => decodeURIComponent(new URL(r.url).pathname));
// Synthetic catalog: work w → tt(1000000 + w), moviedb_id 10000 + 3w; Cinemeta knows w % 4 != 3. Series s → tt(5000000 + s).
const W1 = { title: 'La Ponte Infinito Ombra', year: 2010, tmdb: 10003, imdb: 'tt1000001' };

beforeAll(async () => { m = await startMock({ port: 0, port2: 0, httpsPort: 0 }); base = `${m.url}/cinemeta`; });
afterAll(async () => { await m.close(); });
beforeEach(() => { m.reset(); });

describe('createCinemeta lookup', () => {
  it('an IMDb id is used directly (no request)', async () => {
    const { http, requests } = recordingRouter();
    const c = createCinemeta();
    expect(await c.lookup(q('X (2000)', { imdb: W1.imdb }), metaCtx(http, base))).toEqual([{ id: `imdb:${W1.imdb}`, score: 100, via: 'provider-id' }]);
    expect(requests.length).toBe(0);
  });

  it('title search, then the accepted top candidate\'s meta is fetched once and reused by fetch()', async () => {
    const { http, requests } = recordingRouter();
    const c = createCinemeta();
    const ctx = metaCtx(http, base);
    const r = await c.lookup(q(`${W1.title} (${W1.year}) SUB ITA`), ctx);
    expect(r[0]).toEqual({ id: `imdb:${W1.imdb}`, score: 120, via: 'title-year' });
    expect(paths(requests)).toEqual([`/cinemeta/catalog/movie/top/search=la ponte infinito ombra.json`, `/cinemeta/meta/movie/${W1.imdb}.json`]);
    const rec = await c.fetch(`imdb:${W1.imdb}`, [], ctx);
    expect(requests.length).toBe(2);
    expect(rec).toMatchObject({ id: `imdb:${W1.imdb}`, imdb: W1.imdb, lang: 'en', title: W1.title, year: W1.year, tmdb: W1.tmdb });
    expect(rec.ratings?.imdb).toBeGreaterThanOrEqual(0);
    expect(rec.cast?.length).toBe(4);
    expect(rec.director?.length).toBe(1);
    expect(rec.logo).toEqual({ host: 'metahub', path: `https://images.metahub.space/logo/medium/${W1.imdb}/img` });
    expect(rec.overview).toMatch(/^EN /);
    expect(typeof rec.runtimeMin).toBe('number');
  });

  it('the year check: a wrong year costs 25 points', async () => {
    const { http } = recordingRouter();
    const r = await createCinemeta().lookup(q(`${W1.title} (1990)`), metaCtx(http, base));
    expect(r[0]?.score).toBe(75);
    const r1 = await createCinemeta().lookup(q(`${W1.title} (2011)`), metaCtx(recordingRouter().http, base));
    expect(r1[0]?.score).toBe(108);
  });

  it('with a provider TMDB id the top candidate must carry the same moviedb_id', async () => {
    const { http } = recordingRouter();
    const c = createCinemeta();
    expect(await c.lookup(q(`${W1.title} (${W1.year})`, { tmdb: W1.tmdb }), metaCtx(http, base))).toEqual([{ id: `imdb:${W1.imdb}`, score: 120, via: 'external-id' }]);
    const wrong = await c.lookup(q(`${W1.title} (${W1.year})`, { tmdb: 99999 }), metaCtx(http, base));
    expect(wrong).toEqual([]);
    expect(isFailedResult(wrong)).toBe(false);
  });

  it('simple GETs only, no preflight', async () => {
    const { http, requests } = recordingRouter();
    const c = createCinemeta();
    await c.lookup(q(`${W1.title} (${W1.year})`), metaCtx(http, base));
    for (const r of requests) { expect(r.method).toBe('GET'); expect(r.headers).toBeUndefined(); }
    const st = await stats();
    expect(st.preflights).toBe(0);
    expect(st.nonSimple).toBe(0);
  });
});

describe('createCinemeta fetch', () => {
  it('series: kind found by trying movie then series; episodes mapped', async () => {
    const { http, requests } = recordingRouter();
    const r = await createCinemeta().fetch('imdb:tt5000000', [], metaCtx(http, base));
    expect(paths(requests)).toEqual(['/cinemeta/meta/movie/tt5000000.json', '/cinemeta/meta/series/tt5000000.json']);
    expect(r.title).toBe('Lo Eco Harbor');
    expect(r.tmdb).toBe(200000);
    expect(r.episodes?.length).toBeGreaterThan(0);
    expect(r.episodes?.[0]).toMatchObject({ season: 1, ep: 1, title: 'Episode 1' });
    expect(r.episodes?.[0]?.airDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('respects Cache-Control max-age (10800 s on the mock)', async () => {
    let clock = 1_000_000;
    const { http, requests } = recordingRouter();
    const c = createCinemeta({ now: () => clock });
    const ctx = metaCtx(http, base);
    await c.fetch(`imdb:${W1.imdb}`, [], ctx);
    const n = requests.length;
    clock += 10_799_000;
    await c.fetch(`imdb:${W1.imdb}`, [], ctx);
    expect(requests.length).toBe(n);
    clock += 2000;
    await c.fetch(`imdb:${W1.imdb}`, [], ctx);
    expect(requests.length).toBe(n + 1);
  });

  it('tmdb: ids are not Cinemeta\'s: empty record, no request', async () => {
    const { http, requests } = recordingRouter();
    expect(await createCinemeta().fetch('tmdb:movie:1', [], metaCtx(http, base))).toEqual({});
    expect(requests.length).toBe(0);
  });
});

describe('createCinemeta limits and failures', () => {
  it('at most 2 requests in flight', async () => {
    let inFlight = 0, peak = 0;
    const fake: HttpRouter = {
      for: () => ({
        get: async (): Promise<HttpResult> => {
          inFlight++; peak = Math.max(peak, inFlight);
          await new Promise((r) => setTimeout(r, 20));
          inFlight--;
          return { status: 200, finalUrl: '', redirected: false, headers: () => null, json: { meta: { name: 'X' } } };
        },
      }),
    };
    const c = createCinemeta();
    const ctx = metaCtx(fake, base);
    await Promise.all(['tt1', 'tt2', 'tt3', 'tt4', 'tt5', 'tt6'].map((id, i) => c.fetch(`imdb:${id}`, [], i % 2 ? ctx : { ...ctx, priority: 'background' })));
    expect(peak).toBe(2);
  });

  it('identical calls at the same time share one request and its success or failure; a failure is not kept', async () => {
    const pending: { url: string; resolve(r: HttpResult): void; reject(e: unknown): void }[] = [];
    const fake: HttpRouter = { for: () => ({ get: (url) => new Promise((resolve, reject) => { pending.push({ url, resolve, reject }); }) }) };
    const answer = (json: unknown, status = 200, cacheControl: string | null = null): HttpResult =>
      ({ status, finalUrl: '', redirected: false, headers: (n) => (n === 'cache-control' ? cacheControl : null), json });
    const c = createCinemeta({ now: () => 0 });
    const ctx = metaCtx(fake, base);
    c.lookup(q('X (2000)', { imdb: 'tt1' }), ctx);   // tt1 is a movie: one request per fetch
    const tick = () => new Promise((r) => setTimeout(r, 0));
    const both = async (settle: (p: typeof pending[number]) => void) => {
      const calls = [c.fetch('imdb:tt1', [], ctx), c.fetch('imdb:tt1', [], ctx)];
      await tick();
      expect(pending.map((p) => p.url)).toEqual([`${base}/meta/movie/tt1.json`]);
      settle(pending.pop()!);
      const out = await Promise.all(calls);
      return out.map((r) => [r, isFailedResult(r)]);
    };
    for (const settle of [(p: typeof pending[number]) => p.reject(new Error('network')), (p: typeof pending[number]) => p.resolve(answer({ meta: { name: 'X' } }, 500)),
      (p: typeof pending[number]) => p.resolve(answer(null)), (p: typeof pending[number]) => p.resolve(answer('html'))]) {
      expect(await both(settle)).toEqual([[{}, true], [{}, true]]);
    }
    const ok = [{ id: 'imdb:tt1', imdb: 'tt1', lang: 'en', title: 'X', titles: ['X'] }, false];
    expect(await both((p) => p.resolve(answer({ meta: { name: 'X' } })))).toEqual([ok, ok]);   // no max-age: asked again
    expect(await both((p) => p.resolve(answer({ meta: { name: 'X' } }, 200, 'max-age=60')))).toEqual([ok, ok]);
    expect([await c.fetch('imdb:tt1', [], ctx), pending.length]).toEqual([ok[0], 0]);          // cached
  });

  it('429 and dead hosts are non-fatal and marked failed; linkMeta does not cache them', async () => {
    const { http } = recordingRouter();
    const c = createCinemeta();
    const ctx429 = metaCtx(http, `${m.url}/x/rate=429;retry=1/cinemeta`);
    const r = await c.lookup(q(`${W1.title} (${W1.year})`), ctx429);
    expect(r).toEqual([]);
    expect(isFailedResult(r)).toBe(true);
    const f = await createCinemeta().fetch(`imdb:${W1.imdb}`, [], metaCtx(recordingRouter().http, 'http://127.0.0.1:9/cinemeta'));
    expect(f).toEqual({});
    expect(isFailedResult(f)).toBe(true);
    const sets: [string, MetaMatch | null, number | undefined][] = [];
    const cache: MatchCacheLike = { get: async () => undefined, set: async (k, v, t) => { sets.push([k, v, t]); } };
    expect(await linkMeta(q('Zzzq (1999)'), [createCinemeta()], { match: cache, key: 'k' }, metaCtx(recordingRouter().http, 'http://127.0.0.1:9/cinemeta'))).toBeNull();
    expect(sets).toEqual([]);
    expect((await linkMeta(q(`${W1.title} (${W1.year})`), [createCinemeta()], { match: cache, key: 'k2' }, metaCtx(recordingRouter().http, base)))?.id).toBe(`imdb:${W1.imdb}`);
    expect(sets[0]![2]).toBe(MATCH_TTL_MS);
  });
});

describe('cinemetaEntry', () => {
  it('opt-in with the disclosure, keyless, English only', async () => {
    expect(cinemetaEntry.descriptor).toMatchObject({ label: 'Cinemeta', needsKey: false, secrets: [], settings: [], optIn: true, disclosure: CINEMETA_DISCLOSURE });
    expect(CINEMETA_DISCLOSURE).toMatch(/IMDb ids/);
    const p = await cinemetaEntry.load();
    expect(p).toMatchObject({ id: 'cinemeta', needsKey: false, languages: ['en'] });
    expect(p.provides).toEqual(expect.arrayContaining(['ratings.imdb', 'cast', 'logo', 'episodes']));
  });
});

describe('createCinemeta content', () => {
  it('popular = top, featured = imdbRating, no trending; tmdb comes from moviedb_id; pages skip 50 rows', async () => {
    const { http, requests } = recordingRouter();
    const c = createCinemeta().content!;
    const ctx = metaCtx(http, base);
    expect(c.lists).toEqual({ movie: ['popular', 'featured'], series: ['popular', 'featured'] });
    const top = await c.list('movie', 'popular', 1, ctx);
    const best = await c.list('movie', 'featured', 1, ctx);
    const more = await c.list('movie', 'popular', 2, ctx);
    expect(paths(requests)).toEqual(['/cinemeta/catalog/movie/top.json', '/cinemeta/catalog/movie/imdbRating.json', '/cinemeta/catalog/movie/top/skip=50.json']);
    expect([top.length, best.length, more.length]).toEqual([50, 50, 50]);
    const out = top.find((x) => x.tmdb === 900001)!;
    expect(out).toMatchObject({ id: 'imdb:tt9000001', imdb: 'tt9000001', kind: 'movie', title: 'Quartz Meridian', year: 2020, poster: { host: 'metahub' }, backdrop: { host: 'metahub' } });
    expect(out.rating).toBeGreaterThan(0);
    expect(await c.list('movie', 'trending', 1, ctx)).toEqual([]);
    await c.list('movie', 'popular', 1, ctx);                               // within max-age: no request
    expect(requests.length).toBe(3);
    expect((await createCinemeta().fetch('imdb:tt9000001', [], ctx)).titles).toEqual(['Quartz Meridian']);
  });

  it('search uses the search catalogue; its rows have no TMDB id; failures are marked', async () => {
    const { http, requests } = recordingRouter();
    const c = createCinemeta().content!;
    const r = await c.search('movie', ' quartz ', metaCtx(http, base));
    expect([r.map((x) => [x.id, x.tmdb]), paths(requests)]).toEqual([[['imdb:tt9000001', undefined]], ['/cinemeta/catalog/movie/top/search=quartz.json']]);
    expect(await c.search('movie', ' ', metaCtx(http, base))).toEqual([]);
    expect(requests.length).toBe(1);
    const bad = await c.list('movie', 'popular', 1, metaCtx(recordingRouter().http, `${m.url}/nowhere`));
    expect([bad, isFailedResult(bad)]).toEqual([[], true]);
  });
});
