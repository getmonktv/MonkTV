import { afterEach, describe, expect, it } from 'vitest';
import { Ext, HttpError, RowFlag, addSource, redactForLog } from '@monktv/source-core';
import type { FetchLike, MovieDetail, SeriesDetail, SourceDescriptor, SourcePlugin } from '@monktv/source-core';
import { runSourceConformance } from '@monktv/source-core/testing';
// @ts-ignore -- plain ESM module without types
import { PASSWORD, USER, episodeId, movieId, seriesId, start } from '../../../tests/jellyfin-mock/server.mjs';
import { jellyfinSource } from '../src/index';
import { jellyfinResolver } from '../src/resolver';
import { ANDROID, NEVER, WEB, limits, makeCtx, signIn, sync } from './helpers';

type Mock = Awaited<ReturnType<typeof start>>;
let mocks: Mock[] = [];
const mock = async (o: object = {}): Promise<Mock> => { const m = await start(o); mocks.push(m); return m; };
afterEach(async () => {
  const done = mocks;
  mocks = [];
  for (const m of done) await m.close();
  for (const m of done) {
    expect(m.transcodeUrls).toEqual([]);          // no test ever asks for a transcoded stream
    expect(m.stats.legacyToken).toBe(0);
  }
});
const detail = (cfg: object, kind: 'movie' | 'series', rid: string, ctx = makeCtx()) => {
  const ref = { source: 'src_a', kind, rid };
  return jellyfinSource.open(cfg as never, ctx).detail!(ref, { ref, name: '', ext: 0 }, NEVER);
};
const tokenIn = (v: unknown, ...secrets: (string | undefined)[]): boolean => secrets.some((s) => !!s && JSON.stringify(v).includes(s));

describe('conformance', () => {
  it.each([['web', WEB], ['android', ANDROID]] as const)('kit on %s: no failure', async (_n, target) => {
    const jf = await mock({ movies: 1200, base: '/jelly' });
    const cfg = await signIn(jf.url);
    const failures = await runSourceConformance({
      plugin: jellyfinSource, resolver: jellyfinResolver, cfg, target, fetch: fetch as never,
      secrets: [cfg.token!, cfg.userId!, PASSWORD], mockStats: () => Promise.resolve(jf.stats),
      detectInputs: [{ text: '' }, { fields: { jellyfinUrl: jf.url, jellyfinUser: 'a' } }],
    });
    expect(failures).toEqual([]);
  });
});

describe('sign-in', () => {
  it('one POST with the documented header; saves the token and drops the user name and the password', async () => {
    const jf = await mock({ base: '/sub' });
    const ctx = makeCtx();
    const cfg = await signIn(jf.url, ctx);
    expect(ctx.calls).toHaveLength(1);
    expect(ctx.calls[0]).toMatchObject({ method: 'POST', url: `${jf.url}/Users/AuthenticateByName` });
    expect(ctx.calls[0]!.headers.Authorization).toMatch(/^MediaBrowser Client="MonkTV", Device="web", DeviceId="tuo-[0-9a-z]{12}", Version="0\.1\.0"$/);
    expect(JSON.parse(ctx.calls[0]!.body!)).toEqual({ Username: USER, Pw: PASSWORD });
    expect(Object.keys(cfg).sort()).toEqual(['base', 'deviceId', 'token', 'userId']);
    expect(tokenIn(ctx.logged, cfg.token, cfg.userId, PASSWORD, USER)).toBe(false);
  });
  it('what addSource stores: base and deviceId in the record, token and userId with the secrets, no password anywhere', async () => {
    const jf = await mock();
    const kv = new Map<string, string>();
    const ctx = makeCtx();
    const r = await addSource({ fields: { jellyfinUrl: jf.url, jellyfinUser: USER, jellyfinPassword: PASSWORD } }, {
      descriptors: [jellyfinSource as unknown as SourceDescriptor], loadPlugin: () => Promise.resolve(jellyfinSource as SourcePlugin), target: WEB, http: ctx.http,
      secrets: { get: (k) => Promise.resolve(kv.get(k)), set: async (k, v) => { kv.set(k, v); }, del: async (k) => { kv.delete(k); } },
      log: ctx.log, now: () => 1,
    });
    if (r.status !== 'added') throw new Error(r.status);
    expect(Object.keys(r.record.cfg).sort()).toEqual(['base', 'deviceId']);
    expect(Object.keys(JSON.parse(kv.get(r.record.secretsKey)!) as object).sort()).toEqual(['token', 'userId']);
    expect(tokenIn([r.record, ...Array.from(kv.values())], JSON.stringify(PASSWORD).slice(1, -1), USER)).toBe(false);
  });
  it('an empty password works; two sources get two device ids, so neither sign-in ends the other', async () => {
    const jf = await mock({ emptyPassword: true });
    const a = await signIn(jf.url, makeCtx(), { pass: '' });
    const b = await signIn(jf.url, makeCtx(), { pass: '' });
    expect(a.deviceId).not.toBe(b.deviceId);
    for (const cfg of [a, b]) expect(await jellyfinSource.probe(cfg, makeCtx())).toEqual({ ok: true, cfg });
    // A new sign-in of the same source keeps its device id, and the server ends the old token.
    const again = await signIn(jf.url, makeCtx(), { pass: '', deviceId: a.deviceId });
    expect(again.deviceId).toBe(a.deviceId);
    expect(await jellyfinSource.probe(a, makeCtx())).toEqual({ ok: false, reason: 'auth-rejected' });
  });
  it('maps every failure to a reason, with at most one request', async () => {
    const jf = await mock();
    const probe = (fetchImpl?: FetchLike, more: object = {}, o: object = {}) => {
      const ctx = makeCtx({ ...(fetchImpl ? { fetch: fetchImpl } : {}), ...o });
      return jellyfinSource.probe({ base: jf.url, user: USER, pass: 'wrong', ...more }, ctx).then((r) => { expect(ctx.calls.length).toBeLessThanOrEqual(1); return r; });
    };
    const answer = (status: number, body: string): FetchLike => () => Promise.resolve(new Response(body, { status }) as never);
    expect(await probe()).toEqual({ ok: false, reason: 'auth-rejected' });
    expect(await probe(answer(403, ''))).toEqual({ ok: false, reason: 'auth-rejected' });
    for (const s of [400, 404, 405]) expect(await probe(answer(s, ''))).toEqual({ ok: false, reason: 'not-this-protocol' });
    expect(await probe(answer(200, '<html>'))).toEqual({ ok: false, reason: 'not-this-protocol' });
    expect(await probe(answer(200, '{}'))).toEqual({ ok: false, reason: 'not-this-protocol' });
    expect(await probe(answer(200, 'null'))).toEqual({ ok: false, reason: 'not-this-protocol' });
    expect(await probe(answer(500, ''))).toEqual({ ok: false, reason: 'network' });
    expect(await probe(answer(503, ''))).toEqual({ ok: false, reason: 'network' });
    const down: FetchLike = () => Promise.reject(new TypeError('failed'));
    expect(await probe(down)).toEqual({ ok: false, reason: 'cors' });
    expect(await probe(down, {}, { target: ANDROID })).toEqual({ ok: false, reason: 'network' });
    expect(await probe(down, {}, { pageProtocol: 'https:' })).toEqual({ ok: false, reason: 'mixed-content' });
    expect(await probe(() => new Promise(() => undefined), {}, { timeScale: 0.001 })).toEqual({ ok: false, reason: 'timeout' });
    expect(await probe(undefined, { user: undefined, pass: undefined })).toEqual({ ok: false, reason: 'auth-rejected' }); // a web link: no request
    expect(await probe(undefined, { user: undefined, token: 'revoked' })).toEqual({ ok: false, reason: 'auth-rejected' });
  });
  it('a mistyped password can be corrected at once', async () => {
    const jf = await mock();
    const ctx = makeCtx();
    expect(await jellyfinSource.probe({ base: jf.url, user: USER, pass: 'x' }, ctx)).toEqual({ ok: false, reason: 'auth-rejected' });
    expect(await jellyfinSource.probe({ base: jf.url, user: USER, pass: PASSWORD }, ctx)).toMatchObject({ ok: true });
  });
  it('a cooldown is not an outcome (source-core turns it into retry-later)', async () => {
    const jf = await mock();
    const ctx = makeCtx();
    await ctx.http.for(jf.url).get(`${jf.url}/Items?ApiKey=revoked`); // a refused GET blocks the host
    await expect(jellyfinSource.probe({ base: jf.url, user: USER, pass: PASSWORD }, ctx)).rejects.toMatchObject({ kind: 'cooldown' });
  });
});

describe('requests', () => {
  it('where CORS applies: GETs have ApiKey and no header; native: the header and no token in the URL', async () => {
    const jf = await mock();
    const cfg = await signIn(jf.url);
    const web = makeCtx(), native = makeCtx({ target: ANDROID });
    await sync(cfg, web); await detail(cfg, 'series', seriesId(2), web);
    await sync(cfg, native); await detail(cfg, 'series', seriesId(2), native);
    for (const c of web.calls) { expect(c.url).toContain(`ApiKey=${cfg.token}`); expect(c.headers).toEqual({}); }
    for (const c of native.calls) { expect(c.url).not.toContain(cfg.token); expect(c.headers.Authorization).toContain(`Token="${cfg.token}"`); }
    expect(JSON.stringify(web.calls)).not.toContain(cfg.userId);
    // The logger's URL redaction knows the parameter.
    expect(redactForLog(web.calls[0]!.url, [])).not.toContain(cfg.token);
  });
  it('CORS on answers the sign-in preflight, CORS off does not', async () => {
    const preflight = (url: string) => fetch(`${url}/Users/AuthenticateByName`, { method: 'OPTIONS', headers: {
      Origin: 'https://app.example.invalid', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' } });
    const on = await mock(), off = await mock({ cors: false });
    const a = await preflight(on.url), b = await preflight(off.url);
    expect([a.status, a.headers.get('access-control-allow-origin'), a.headers.get('access-control-allow-headers')]).toEqual([204, '*', 'authorization,content-type']);
    expect([b.status, b.headers.get('access-control-allow-origin')]).toEqual([405, null]);
    expect([on.stats.preflight, off.stats.preflight]).toEqual([1, 1]);
  });
  it('a revoked token: SIGN_IN_REQUIRED, no rows, and no secret in the error', async () => {
    const jf = await mock();
    const cfg = await signIn(jf.url);
    jf.revokeAll();
    for (const run of [() => sync(cfg, makeCtx()), () => detail(cfg, 'movie', movieId(1))]) {
      const e = await run().then(() => undefined, (x: unknown) => x as HttpError & { code?: string });
      expect(e).toMatchObject({ name: 'HttpError', status: 401, code: 'SIGN_IN_REQUIRED' });
      expect(`${e!.message} ${JSON.stringify(e)}`).not.toContain(cfg.token);
    }
  });
});

describe('sync', () => {
  it('thousands of rows: pages of 500, one request at a time, libraries as categories, the same result twice', async () => {
    const jf = await mock({ movies: 2300 });
    const cfg = await signIn(jf.url);
    const a = await sync(cfg, makeCtx());
    expect(jf.stats).toMatchObject({ views: 1, maxApiConcurrent: 1, unknown: 0 });
    expect(jf.stats.items).toBe(5 + 1 + 1 + 1); // films (the last page is short), mixed films, series, mixed series
    expect(a.reports).toMatchObject([{ kind: 'movie', rows: 2297, partial: false }, { kind: 'series', rows: 6, partial: false }]);
    expect(a.reports.every((r) => !r.capped)).toBe(true);
    expect(a.rec.cats.movie!.map((c) => [c.name, c.order])).toEqual([['Films', 0], ['Mixed', 1]]);
    expect(a.rec.cats.series!.map((c) => c.name)).toEqual(['Shows', 'Mixed']);
    expect(new Set(a.rec.movie.map((r) => r.rid)).size).toBe(2297);
    const b = await sync(cfg, makeCtx());
    expect(b.rec).toEqual(a.rec);
    expect(tokenIn([a.rec, a.reports], cfg.token, cfg.userId, PASSWORD, USER)).toBe(false);
  });
  it('rows: facts, images without a token, containers, the XXX rating; no DVD, Blu-ray or virtual item', async () => {
    const jf = await mock({ base: '/jelly' });
    const cfg = await signIn(jf.url);
    const { rec } = await sync(cfg, makeCtx());
    const film = (n: number) => rec.movie.find((r) => r.rid === movieId(n));
    expect(film(1)).toEqual({ rid: movieId(1), name: 'Mock Film 1', cats: [0], ext: Ext.mkv, year: 1951, rating10: 60, tmdb: 100001, imdb: 'tt1000001',
      added: Date.UTC(2024, 0, 1, 0, 1) / 1000, poster: `${jf.url}/Items/${movieId(1)}/Images/Primary?maxWidth=400&quality=90&tag=tag1` });
    expect([film(3)!.tmdb, film(3)!.imdb]).toEqual([undefined, undefined]);
    expect([4, 5, 6].map((n) => film(n)!.ext)).toEqual([Ext.other, Ext.other, Ext.none]);
    expect([7, 8, 11].map(film)).toEqual([undefined, undefined, undefined]);
    expect(rec.movie.filter((r) => r.flags).map((r) => [r.rid, r.flags])).toEqual([[movieId(9), RowFlag.adult]]);
    expect(film(10)!.poster).toBeUndefined();
    expect(rec.series[0]).toMatchObject({ rid: seriesId(1), rating10: 83, tmdb: 5001, updated: Date.UTC(2024, 0, 1, 16, 41) / 1000 });
    expect((await fetch(film(1)!.poster!)).status).toBe(200); // no token needed
    expect(jf.stats.image).toBe(1);
  });
  it('caps: rows stop at the limit, and it stops asking', async () => {
    const jf = await mock({ movies: 1600 });
    const cfg = await signIn(jf.url);
    const { reports, rec } = await sync(cfg, makeCtx(), { kinds: ['movie'], limits: limits({ maxRows: { live: 0, movie: 600, series: 0 }, batchRows: 100 }) });
    expect(rec.movie).toHaveLength(600);
    expect(Math.max(...rec.batches)).toBe(100);
    expect(reports[0]).toMatchObject({ rows: 600, partial: true, capped: { cap: 600 } });
    expect(reports[0]!.capped!.seen).toBeGreaterThan(600);
    expect(jf.stats.items).toBe(2);
    const t = await sync(cfg, makeCtx(), { limits: limits({ maxTotalRows: 10 }) });
    expect([t.rec.movie.length, t.rec.series.length]).toEqual([10, 0]);
  });

  it('where nothing may be parsed at once (no worker: jsonParseMaxBytes 0) a page still has its own limit', async () => {
    const jf = await mock({ movies: 60 });
    const cfg = await signIn(jf.url);
    const { reports } = await sync(cfg, makeCtx(), { kinds: ['movie'], limits: limits({ jsonParseMaxBytes: 0, maxRows: { live: 0, movie: 50, series: 0 } }) });
    expect(reports.map((r) => r.rows)).toEqual([50]);
  });

  it('backpressure and pause: no request while a batch is being stored or while paused', async () => {
    const jf = await mock({ movies: 1100 });
    const cfg = await signIn(jf.url);
    let during = 0, paused = false, first = true;
    await sync(cfg, makeCtx(), {
      kinds: ['movie'], paused: () => paused,
      onRows: async () => {
        const before = jf.stats.items;
        await new Promise((r) => { setTimeout(r, 15); });
        during += jf.stats.items - before;
        if (first) { first = false; paused = true; const n = jf.stats.items; setTimeout(() => { during += jf.stats.items - n; paused = false; }, 120); }
      },
    });
    expect(during).toBe(0);
  });
  it('abort during a slow page settles at once', async () => {
    const jf = await mock({ movies: 1100 });
    const cfg = await signIn(jf.url);
    jf.options.delayMs = 400;
    const ac = new AbortController();
    const p = sync(cfg, makeCtx(), { signal: ac.signal }).then(() => 'done', (e: HttpError) => e.kind);
    await new Promise((r) => { setTimeout(r, 30); });
    const t0 = Date.now();
    ac.abort();
    expect(await p).toBe('aborted');
    expect(Date.now() - t0).toBeLessThan(100);
  });
  it('a failed page rejects: the app would commit a list with holes', async () => {
    const jf = await mock({ movies: 1100, failPage: (s: number, kind: string) => (kind === 'movies' && s === 500 ? 500 : 0) });
    await expect(sync(await signIn(jf.url), makeCtx())).rejects.toMatchObject({ status: 500 });
  });
  it('an item removed between pages: the library is read again and nothing is lost or doubled', async () => {
    const jf = await mock({ movies: 1200 });
    const cfg = await signIn(jf.url);
    let done = false;
    jf.options.onPage = (s: number, kind: string, state: Mock['state']) => {
      if (!done && kind === 'movies' && s === 500) { done = true; state.movies.splice(20, 1); state.movies.push({ ...state.movies[0]!, Id: movieId(9001) }, { ...state.movies[0]!, Id: movieId(9002) }); }
    };
    const { reports, rec } = await sync(cfg, makeCtx(), { kinds: ['movie'] });
    const ids = rec.movie.map((r) => r.rid);
    expect(new Set(ids).size).toBe(ids.length);
    for (const m of jf.state.movies) if (m.VideoType === 'VideoFile' && m.LocationType !== 'Virtual') expect(ids).toContain(m.Id);
    expect(reports[0]!.partial).toBe(false);
  });
  it('totals that cannot be trusted: too low, too high, always changing, and pages shorter than asked', async () => {
    const jf = await mock({ movies: 1200 });
    const cfg = await signIn(jf.url);
    const run = async (o: object) => {
      Object.assign(jf.options, { total: undefined, maxPage: 0, ignoreStart: false }, o);
      const n = jf.stats.items;
      const r = await sync(cfg, makeCtx(), { kinds: ['movie'] });
      return [r.rec.movie.length, r.reports[0]!.partial, jf.stats.items - n];
    };
    expect(await run({ total: () => 0 })).toEqual([1197, false, 4]);
    expect(await run({ total: () => 5000 })).toEqual([1197, true, 6]);
    expect((await run({ total: (s: number) => 1200 + s })).slice(0, 2)).toEqual([1197, true]);
    expect((await run({ maxPage: 100 })).slice(0, 2)).toEqual([1197, false]);
    // StartIndex ignored: the first page only, reported as partial, no endless loop.
    expect(await run({ ignoreStart: true })).toEqual([497, true, 3]);
  });
  it('empty libraries; the live step asks nothing', async () => {
    const jf = await mock({ empty: true });
    const cfg = await signIn(jf.url);
    const { reports, rec } = await sync(cfg, makeCtx());
    expect(reports).toMatchObject([{ kind: 'movie', rows: 0, partial: false }, { kind: 'series', rows: 0, partial: false }]);
    expect(rec.cats.movie).toHaveLength(2);
    const ctx = makeCtx();
    expect((await sync(cfg, ctx, { kinds: ['live'] })).reports).toEqual([]);
    expect(ctx.calls).toEqual([]);
  });
});

describe('detail', () => {
  it('a film, with the container of its own version', async () => {
    const jf = await mock();
    const cfg = await signIn(jf.url);
    const d = await detail(cfg, 'movie', movieId(4)) as MovieDetail;
    expect(d).toMatchObject({ plot: 'Plot of Mock Film 4', cast: ['Actor One', 'Actor Two'], director: 'Director One', genres: ['Drama', 'Comedy'],
      runtimeSec: 7200, released: '1999-05-06', tmdb: 100004, containerExt: Ext.mp4, bitrateKbps: 8000 });
    expect(d.backdrops).toEqual([0, 1].map((i) => `${jf.url}/Items/${movieId(4)}/Images/Backdrop/${i}?maxWidth=1280&quality=90&tag=bd${i}`));
    expect(tokenIn(d, cfg.token)).toBe(false);
  });
  it('a series: specials are season 0; missing episodes and DVD folders are left out', async () => {
    const jf = await mock();
    const cfg = await signIn(jf.url);
    const d = await detail(cfg, 'series', seriesId(2)) as SeriesDetail;
    expect(d.seasons.map((s) => [s.n, s.name, s.count])).toEqual([[0, 'Specials', 2], [1, 'Season 1', 2], [2, 'Season 2', 1]]);
    expect(d.episodes.map((e) => [e.season, e.ep, e.ext])).toEqual([[0, 1, Ext.mkv], [0, 2, Ext.mp4], [1, 1, Ext.mkv], [1, 2, Ext.mp4], [2, 2, Ext.avi]]);
    expect(d.episodes[2]).toMatchObject({ rid: episodeId(2, 1), title: 'S1E1', durationSec: 2520, airDate: '2020-02-03', plot: 'Plot 1.1' });
    expect(d.tmdb).toBeUndefined();
    expect(tokenIn(d, cfg.token)).toBe(false);
  });
  it('long series are paged; an unknown id rejects', async () => {
    const jf = await mock();
    const cfg = await signIn(jf.url);
    const d = await detail(cfg, 'series', seriesId(1)) as SeriesDetail;
    expect(d.episodes).toHaveLength(450 + 1 + 2);
    expect(jf.stats.episodes).toBe(3);
    await expect(detail(cfg, 'movie', 'ffff')).rejects.toMatchObject({ status: 404 });
  });
});

describe('playback', () => {
  it.each([['web', WEB], ['android', ANDROID]] as const)('%s: the resolved URL streams the original bytes, with ranges', async (_n, target) => {
    const jf = await mock({ base: '/jelly' });
    const cfg = await signIn(jf.url);
    const ref = { source: 'src_a', kind: 'movie' as const, rid: movieId(1) };
    const s = await jellyfinResolver.resolve({ ref, row: { ref, name: 'x', ext: Ext.mkv } }, { cfg, target, lessons: { get: () => undefined, set: () => undefined }, signal: NEVER });
    const r = await fetch(s.url, { headers: { ...s.headers, Range: 'bytes=4-11' } });
    expect([r.status, r.headers.get('content-range'), await r.text()]).toEqual([206, 'bytes 4-11/65536', 'mockmock']);
    expect(jf.stats).toMatchObject({ stream: 1, unauthorized: 0, transcode: 0 });
  });
  it('the mock notices a transcode URL', async () => {
    const jf = await start({});
    for (const p of ['/Videos/a1/stream', '/Videos/a1/stream?static=true&videoCodec=h264', '/Videos/a1/master.m3u8', '/Videos/a1/stream.mp4?static=true', '/Items/a1/PlaybackInfo']) {
      expect((await fetch(jf.url + p)).status).toBe(400);
    }
    expect(jf.stats.transcode).toBe(5);
    await jf.close();
  });
});
