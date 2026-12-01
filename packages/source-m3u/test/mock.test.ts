// Integration against the local mock (tests/iptv-mock, synthetic data only): single pass, credential scan, identity
// with the Xtream ids, conformance kit, user-scale timing and the huge TV-stress stream with tv-low caps.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAccountMeter, createHttpRouter, INGEST_LIMITS } from '@monktv/source-core';
import type { ByteChunk, FetchLike } from '@monktv/source-core';
import { runSourceConformance } from '@monktv/source-core/testing';
// @ts-ignore -- plain ESM module without types
import { startMock } from '../../../tests/iptv-mock/server.mjs';
import { m3uSource } from '../src/index';
import { m3uResolver } from '../src/resolver';
import { ctxFor, enc, runSync } from './helpers';

const U = 'u1', P = 'p@ss/1', PE = encodeURIComponent(P);
const fetchLike: FetchLike = (url, init) => fetch(url, init as RequestInit) as unknown as ReturnType<FetchLike>;
let m: any;
const getPhp = (x = '') => `${m.url}${x ? `/x/${x}` : ''}/get.php?username=${U}&password=${PE}&type=m3u_plus&output=ts`;
const api = async (q: string) => (await fetch(`${m.url}/player_api.php?username=${U}&password=${PE}&${q}`)).json();
const stats = async () => (await fetch(`${m.url}/__stats`)).json();
const report = (line: string) => { console.log(`[report] ${line}`); };

beforeAll(async () => { m = await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: 0 }); });
afterAll(async () => { await m?.close(); });

describe('mock get.php (small)', () => {
  it('probe: one request, confirms #EXTM3U; wrong credentials → auth-rejected; not a playlist → not-this-protocol', async () => {
    m.reset();
    // A fresh router per probe: a 401 puts the host into the router's auth cooldown.
    expect(await m3uSource.probe({ url: getPhp() }, ctxFor(fetchLike, [U, P]))).toEqual({ ok: true, cfg: { url: getPhp() } });
    expect((await stats()).apiByAction['get.php']).toBe(1);
    expect(await m3uSource.probe({ url: `${m.url}/get.php?username=${U}&password=bad&type=m3u_plus` }, ctxFor(fetchLike))).toEqual({ ok: false, reason: 'auth-rejected' });
    expect(await m3uSource.probe({ url: `${m.url}/player_api.php?username=${U}&password=${PE}` }, ctxFor(fetchLike))).toEqual({ ok: false, reason: 'not-this-protocol' });
  });

  it('single pass: exactly 1 get.php request feeds live, movie, series and episodes (/__stats)', async () => {
    m.reset();
    const r = await runSync({ url: getPhp() }, fetchLike, { episodes: true });
    const s = await stats();
    expect(s.apiByAction['get.php']).toBe(1);
    expect(s.requests.filter((x: any) => x.cls === 'get.php')).toHaveLength(1);
    expect(r.rows.live.length).toBeGreaterThan(300);
    expect(r.rows.movie.length).toBeGreaterThan(900);
    expect(r.rows.series.length).toBeGreaterThan(150);
    expect(r.episodes.length).toBeGreaterThan(4000);
    expect(Math.max(...r.batches.live, ...r.batches.movie, ...r.batches.series, ...r.episodeCalls.map((e) => e.n))).toBeLessThanOrEqual(1000);
  });

  it('credential scan: no row, locator, extras, episode, category or log carries u1 / p@ss/1; templates carry the pair only in the report', async () => {
    const ctx = ctxFor(fetchLike, [U, P]);
    const r = await runSync({ url: getPhp() }, fetchLike, { episodes: true, ctx });
    const body = JSON.stringify([r.rows, r.episodes, Array.from(r.extras.entries()), r.cats, ctx.logged,
      r.reports.map((x) => ({ ...x, templates: x.templates?.map((t) => ({ ...t, pair: undefined })) }))]);
    for (const secret of [P, PE, JSON.stringify(P).slice(1, -1)]) expect(body.indexOf(secret), secret).toBe(-1);
    // 'u1' as a bare substring also occurs inside the fixture's random logo/poster ids (e.g. '.../cf6h585wu1.png'), so the
    // username is matched as a delimited token: a path segment or a query value.
    expect(body.match(/(^|[/=%"])u1($|[/&%"])/g)).toBeNull();
    const tpls = r.reports[0]!.templates!;
    expect(tpls.length).toBeGreaterThan(2);
    expect(tpls.every((t) => t.pair!.u === U && t.pair!.p === P && t.base === m.url)).toBe(true);
    expect(r.rows.live.filter((x) => x.loc.k === 'tpl').length).toBeGreaterThan(290);
  });

  it('identity: M3U rids equal the Xtream stream_ids / episode ids of the same synthetic catalog', async () => {
    const r = await runSync({ url: getPhp() }, fetchLike, { episodes: true });
    const live = await api('action=get_live_streams');
    const vod = await api('action=get_vod_streams');
    const xLive = new Set(live.map((x: any) => x.stream_id));
    const xVod = new Set(vod.map((x: any) => x.stream_id));
    const mLive = r.rows.live.filter((x) => typeof x.rid === 'number' && x.loc.k === 'tpl').map((x) => x.rid);
    expect(new Set(mLive)).toEqual(xLive);
    expect(r.rows.live.filter((x) => typeof x.rid === 'string' && x.rid.indexOf('#') >= 0)).toEqual([]);
    expect(new Set(r.rows.movie.map((x) => x.rid))).toEqual(xVod);
    // Episodes of two series (2 and 1,700 episodes) against get_series_info.
    const list = await api('action=get_series');
    for (const id of [1, 2]) {
      const info = await api(`action=get_series_info&series_id=${id}`);
      const want = new Set(Object.values(info.episodes).flat().map((e: any) => Number(e.id)));
      const name = list.find((s: any) => s.series_id === id).name.replace(/\s+/g, ' ').trim().toLowerCase();
      const row = r.rows.series.find((s) => s.name.replace(/\s+/g, ' ').trim().toLowerCase() === name);
      expect(row, `series ${id}`).toBeDefined();
      const got = new Set(r.episodes.filter((e) => e.series === row.rid).map((e) => e.rid));
      expect(got).toEqual(want);
    }
  });

  it('runSourceConformance: 0 failures (a mock with a distinctive username, so the raw substring scan is exact)', async () => {
    const user = 'zqM3uUser', pass = 'p@ss/1';
    const m2 = await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: 0, user, pass });
    try {
      const url = `${m2.url}/get.php?username=${user}&password=${encodeURIComponent(pass)}&type=m3u_plus`;
      const failures = await runSourceConformance({
        plugin: m3uSource, resolver: m3uResolver, cfg: { url }, secrets: [user, pass], fetch: fetchLike,
        mockStats: async () => (await fetch(`${m2.url}/__stats`)).json(),
        detectInputs: [{ text: url }, { text: '#EXTM3U\n' }, { text: 'nonsense' }, { fields: { url: 'http://a.example.test/x.m3u' } }],
      });
      expect(failures).toEqual([]);
    } finally { await m2.close(); }
  }, 60_000);
});

describe('playback starts during the download (real router, meter max 1)', () => {
  const LIST = 'http://mem.test/get.php', OTHER = 'http://mem.test/other', BACK = 'http://mem.test/background';
  const wait = (ms: number) => new Promise((res) => setTimeout(res, ms));
  /** The first playlist chunk pauses background work; the second read waits for `gate`. */
  function setup(gate: Promise<void>) {
    const s = { paused: false, started: [] as string[], cancelled: 0 };
    const f = (async (url: string) => {
      s.started.push(url);
      let i = 0;
      const read = async (): Promise<ByteChunk> => {
        if (url !== LIST) return i++ ? { done: true, value: undefined } : { done: false, value: enc('{}') };
        if (++i === 1) s.paused = true;
        if (i === 2) await gate;
        return i > 4 ? { done: true, value: undefined } : { done: false, value: enc(`#EXTINF:-1,C${i}\nhttp://mem.test/live/a/b/${i}.ts\n`) };
      };
      return { status: 200, ok: true, url, redirected: false, headers: { get: () => null },
        body: { getReader: () => ({ read, cancel: async () => { s.cancelled++; } }) } };
    }) as unknown as FetchLike;
    const meter = createAccountMeter(1);
    const http = createHttpRouter({ fetch: f, canSetForbiddenHeaders: false, corsApplies: false },
      { policy: { minSpacingMs: 0 }, paused: () => s.paused, pausePollMs: 20, meterFor: () => meter });
    return { s, f, meter, http, ctx: { ...ctxFor(f), http } };
  }
  const within = <T>(p: Promise<T>): Promise<T | 'stuck'> => Promise.race([p, new Promise<'stuck'>((r) => setTimeout(() => r('stuck'), 1000))]);

  it('the download finishes and frees its slot: a queued foreground request runs, no new background request starts', async () => {
    let open!: () => void;
    const { s, f, meter, http, ctx } = setup(new Promise((r) => { open = r; }));
    const sync = runSync({ url: LIST }, f, { ctx, kinds: ['live'], paused: () => s.paused });
    await wait(20);
    expect([s.paused, s.started, meter.api]).toEqual([true, [LIST], 1]);
    const foreground = http.for(OTHER).get(OTHER, { lane: 'foreground' });
    let backgroundDone = false;
    const background = http.for(BACK).get(BACK, { lane: 'background' }).then(() => { backgroundDone = true; });
    await wait(20);
    expect(s.started).toEqual([LIST]);   // the download holds the only slot
    open();
    const r = await within(sync);
    expect(r === 'stuck' ? r : r.rows.live.length).toBe(4);
    expect(await within(foreground)).toMatchObject({ status: 200 });
    expect([s.paused, meter.api]).toEqual([true, 0]);
    // A second sync and a queued background request wait for the end of the pause.
    const second = runSync({ url: LIST }, f, { ctx, kinds: ['live'], paused: () => s.paused });
    await wait(150);
    expect([s.started, backgroundDone]).toEqual([[LIST, OTHER], false]);
    s.paused = false;
    expect(await within(background)).not.toBe('stuck');
    expect(await within(second)).not.toBe('stuck');
    expect([s.started, meter.api]).toEqual([[LIST, OTHER, BACK, LIST], 0]);
  });

  it('abort during the paused download cancels the body and frees the slot', async () => {
    const { s, f, meter, http, ctx } = setup(new Promise(() => undefined));
    const ac = new AbortController();
    const sync = runSync({ url: LIST }, f, { ctx, kinds: ['live'], paused: () => s.paused, signal: ac.signal });
    const outcome = within(sync.then(() => 'done', (e: { kind?: string }) => e.kind));
    await wait(50);
    expect([s.paused, meter.api]).toEqual([true, 1]);
    ac.abort();
    expect(await outcome).toBe('aborted');
    expect([s.cancelled > 0, meter.api]).toEqual([true, 0]);
    expect(await within(http.for(OTHER).get(OTHER, { lane: 'foreground' }))).toMatchObject({ status: 200 });
  });

  it('a local text still waits between its slices while paused', async () => {
    const { f } = setup(Promise.resolve());
    let text = '#EXTM3U\n', n = 0;
    while (text.length < 200_000) text += `#EXTINF:-1,C${++n}\nhttp://mem.test/live/a/b/${n}.ts\n`;
    let checks = 0, hold = true, done = false;
    const sync = runSync({ text }, f, { kinds: ['live'], paused: () => ++checks > 1 && hold }).then((r) => { done = true; return r; });
    await wait(150);
    expect([done, checks > 2]).toEqual([false, true]);
    hold = false;
    expect((await sync).rows.live.length).toBe(n);
  });
});

describe('abort during the download (real router, meter max 1)', () => {
  const LIST = 'http://mem.test/get.php', NEXT = 'http://mem.test/next';
  const rows = (n: number, from = 0): ByteChunk => {
    let text = '';
    for (let i = from; i < from + n; i++) text += `#EXTINF:-1,C${i}\nhttp://mem.test/live/a/b/${i}.ts\n`;
    return { done: false, value: enc(text) };
  };
  const END: ByteChunk = { done: true, value: undefined };
  /** `read(n)` answers the n-th read of the playlist (arrayBuffer() when `stream` is false); one row per batch. */
  async function abortedSync(read: (n: number, abort: () => void) => Promise<ByteChunk>, onRow: (abort: () => void) => void = () => undefined, stream = true) {
    const ac = new AbortController();
    const abort = (): void => ac.abort();
    const s = { outcome: undefined as unknown, rows: 0, reads: 0, cancelled: false };
    const f = (async (url: string) => {
      let n = 0;
      const reader = url === LIST ? { read: () => read(++s.reads, abort), cancel: async () => { s.cancelled = true; } }
        : { read: async () => (n++ ? END : { done: false, value: enc('{}') }), cancel: async () => undefined };
      return { status: 200, ok: true, url, redirected: false, headers: { get: () => null },
        body: stream || url !== LIST ? { getReader: () => reader } : null, arrayBuffer: () => reader.read() };
    }) as unknown as FetchLike;
    const meter = createAccountMeter(1);
    const http = createHttpRouter({ fetch: f, canSetForbiddenHeaders: false, corsApplies: false }, { policy: { minSpacingMs: 0 }, meterFor: () => meter });
    const within = <T>(p: Promise<T>): Promise<T | 'stuck'> => Promise.race([p, new Promise<'stuck'>((r) => setTimeout(() => r('stuck'), 1000))]);
    const live = { categories: () => undefined, rows: () => { s.rows++; onRow(abort); }, checkpoint: async () => undefined };
    const session = m3uSource.open({ url: LIST }, { ...ctxFor(f), http });
    s.outcome = await within(session.sync(['live'], { live }, { signal: ac.signal, paused: () => false, limits: { ...INGEST_LIMITS.desktop, batchRows: 1 } })
      .then((reports) => reports, (e: { name?: string; kind?: string }) => `${e.name} ${e.kind}`));
    expect(meter.api).toBe(0);
    // The lane is free again for the next sync.
    expect(await within(http.for(NEXT).get(NEXT, { lane: 'background' }))).toMatchObject({ status: 200 });
    return s;
  }

  it('during a read: rejects as aborted, cancels the body and frees the lane and the slot', async () => {
    const s = await abortedSync((n, abort) => {
      if (n === 1) return Promise.resolve(rows(2));
      setTimeout(abort, 20);
      return new Promise(() => undefined);
    });
    expect(s).toEqual({ outcome: 'HttpError aborted', rows: 2, reads: 2, cancelled: true });
  });

  it('during arrayBuffer() of a response without a body stream, on a transport that ignores the signal: rejects all the same', async () => {
    const s = await abortedSync((_n, abort) => { setTimeout(abort, 20); return new Promise(() => undefined); }, undefined, false);
    expect(s).toEqual({ outcome: 'HttpError aborted', rows: 0, reads: 1, cancelled: false });
  });

  it('between reads, from a row callback: rejects, no further row and no further read', async () => {
    const s = await abortedSync((n) => Promise.resolve(n > 3 ? END : rows(3, n * 3)), (abort) => abort());
    expect(s).toEqual({ outcome: 'HttpError aborted', rows: 1, reads: 1, cancelled: true });
  });

  it('just before the body ends, also while its end is on the way: rejects, the cut list never becomes reports', async () => {
    const inMicrotasks = (n: number, f: () => void): void => { if (n) void Promise.resolve().then(() => inMicrotasks(n - 1, f)); else f(); };
    for (let delay = 0; delay <= 4; delay++) {
      const s = await abortedSync((n, abort) => {
        if (n < 3) return Promise.resolve(rows(1, n));
        inMicrotasks(delay, abort);
        return Promise.resolve(END);
      });
      expect([delay, s.outcome, s.rows, s.reads]).toEqual([delay, 'HttpError aborted', 2, 3]);
    }
  });
});

describe('scale', () => {
  it('user-scale get.php: parse time and RSS (report; budget ≤ 1.5 s for ≈ 40k kept rows)', async () => {
    const url = getPhp('scale=user');
    await (await fetch(url)).arrayBuffer();         // warm the mock's render cache: measure the parser, not the generator
    const rss0 = process.memoryUsage().rss;
    let peak = rss0;
    const tick = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 20);
    const t0 = performance.now();
    const r = await runSync({ url }, fetchLike, { countOnly: true });
    const ms = performance.now() - t0;
    clearInterval(tick);
    const kept = r.reports.reduce((a, x) => a + x.rows, 0);
    report(`m3u user-scale: ${kept} kept rows (${r.reports.map((x) => `${x.kind} ${x.rows}`).join(', ')}) in ${ms.toFixed(0)} ms, RSS peak delta ${((peak - rss0) / 1e6).toFixed(1)} MB`);
    expect(kept).toBeGreaterThan(38_000);
    expect(ms).toBeLessThan(1500);
  }, 60_000);

  const huge = async (episodes: boolean) => {
    const rss0 = process.memoryUsage().rss;
    let peak = rss0;
    const tick = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 50);
    const t0 = performance.now();
    const r = await runSync({ url: getPhp('scale=huge') }, fetchLike, { countOnly: true, episodes, limits: INGEST_LIMITS['tv-low'] });
    const ms = performance.now() - t0;
    clearInterval(tick);
    const eps = r.episodeCalls.reduce((a, x) => a + x.n, 0);
    report(`m3u huge (${episodes ? 'm3u-only' : 'xtream mode'}, tv-low caps): ${r.reports.map((x) => `${x.kind} ${x.rows}${x.capped ? ` capped ${x.capped.cap}/${x.capped.seen}` : ''}`).join(', ')}, episodes ${eps}, ${ms.toFixed(0)} ms, RSS peak delta ${((peak - rss0) / 1e6).toFixed(1)} MB`);
    return { r, eps, rssDelta: peak - rss0 };
  };

  it('huge 68 MB stream, tv-low caps, Xtream mode: completes, caps applied, episodes skipped, RSS delta < 150 MB', async () => {
    const { r, eps, rssDelta } = await huge(false);
    const series = r.reports.find((x) => x.kind === 'series')!;
    expect(series.rows).toBe(INGEST_LIMITS['tv-low'].maxRows.series);
    expect(series.capped).toEqual({ cap: 20_000, seen: series.capped!.seen });
    expect(series.capped!.seen).toBeGreaterThan(20_000);
    expect(series.partial).toBe(true);
    expect(r.reports.find((x) => x.kind === 'live')!.rows).toBeGreaterThan(9_000);
    expect(r.reports.find((x) => x.kind === 'movie')!.rows).toBeGreaterThan(29_000);
    expect(eps).toBe(0);
    expect(rssDelta).toBeLessThan(150e6);
  }, 300_000);

  it('huge stream, m3u-only mode: episodes go to the episode sink (only for admitted series)', async () => {
    const { r, eps, rssDelta } = await huge(true);
    expect(r.reports.find((x) => x.kind === 'series')!.capped).toBeDefined();
    expect(eps).toBeGreaterThan(100_000);
    expect(Math.max(...r.episodeCalls.map((e) => e.n))).toBeLessThanOrEqual(1000);
    expect(rssDelta).toBeLessThan(150e6);
  }, 300_000);
});
