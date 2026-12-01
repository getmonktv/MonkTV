// Normalizers against the user-scale synthetic fixture (fixtures/iptv), and the Node ingest budget
// (parse + normalize + emit of the user-scale catalog ≤ 1.5 s, DESIGN §6) over an in-memory transport.
import { beforeAll, describe, expect, it } from 'vitest';
import { createHttpRouter, createRedactingLogger, Ext, RowFlag } from '@monktv/source-core';
import type { FetchLike, LiveRow, MovieRow, ResponseLike, SeriesRow, SourceContext } from '@monktv/source-core';
// @ts-ignore -- plain ESM module without types
import { generate } from '../../../fixtures/iptv/gen.mjs';
import { xtreamSource } from '../src/index';
import { accountOf, categoriesOf, liveRow, movieDetail, movieRow, programmesOf, seriesDetail, seriesRow } from '../src/normalize';
import { limits, NEVER, PASS, recordingSinks, USER, WEB } from './helpers';

let fx: any;
const api = (action: string, q: Record<string, string> = {}): any => {
  const r = fx.playerApi(new URLSearchParams({ action, ...q }), { now: fx.anchor + 3600 });
  return r.json !== undefined ? r.json : JSON.parse([...r.chunks].join(''));
};

beforeAll(() => { fx = generate({ seed: 1, scale: 'user' }); });

describe('normalizers (user-scale fixture)', () => {
  it('live: 9,086 rows, 161 separators, archive days, string/number chaos', () => {
    const { index, cats } = categoriesOf(api('get_live_categories'));
    expect(cats).toHaveLength(90);
    const raw = api('get_live_streams');
    const rows = raw.map((o: any) => liveRow(o, index)).filter(Boolean) as LiveRow[];
    expect(rows).toHaveLength(9086);
    expect(rows.filter((r) => (r.flags ?? 0) & RowFlag.separator)).toHaveLength(161);
    const arch = rows.filter((r) => (r.flags ?? 0) & RowFlag.archive);
    expect(arch).toHaveLength(76);
    expect(arch.every((r) => (r.archiveDays ?? 0) > 0)).toBe(true);
    expect(rows.filter((r) => r.cats.length === 0)).toHaveLength(24);             // null categories
    expect(rows.filter((r) => r.epgId).length).toBe(2019);                         // "" and null → undefined
    expect(rows.some((r) => r.epgId === '' || (r as any).logo === '')).toBe(false);
    expect(rows.every((r) => typeof r.rid === 'number')).toBe(true);
    // Raw names and provider order.
    expect(rows.map((r) => r.name)).toEqual(raw.map((o: any) => o.name));
    expect(rows.filter((r) => (r.flags ?? 0) & RowFlag.radio).length).toBeGreaterThan(0);
  });

  it('movies: one row per (stream, category) merged, ext mapping, tmdb "0"/"" → undefined', () => {
    const { index, cats } = categoriesOf(api('get_vod_categories'));
    expect(cats).toHaveLength(328);
    const raw = api('get_vod_streams');
    expect(raw).toHaveLength(30_809);
    const byRid = new Map<number, MovieRow>();
    for (const o of raw) {
      const r = movieRow(o, index)!;
      const prev = byRid.get(r.rid as number);
      if (prev) { for (const c of r.cats) if (!prev.cats.includes(c)) (prev.cats as number[]).push(c); } else byRid.set(r.rid as number, r);
    }
    const rows = [...byRid.values()];
    expect(rows).toHaveLength(24_985);
    expect(rows.reduce((a, r) => a + r.cats.length, 0)).toBe(30_809);
    expect(rows.filter((r) => r.ext === Ext.other)).toHaveLength(5);              // container_extension 'jpg'
    expect(rows.every((r) => [Ext.mp4, Ext.mkv, Ext.avi, Ext.other].includes(r.ext as never))).toBe(true);
    expect(rows.filter((r) => r.tmdb).length / rows.length).toBeGreaterThan(0.8);
    expect(rows.every((r) => r.tmdb === undefined || (Number.isInteger(r.tmdb) && r.tmdb > 0))).toBe(true);
    expect(rows.every((r) => r.rating10 === undefined || (r.rating10 > 0 && r.rating10 <= 100))).toBe(true);
    expect(rows.every((r) => r.year === undefined || (r.year >= 1950 && r.year < 2030))).toBe(true);
  });

  it('series: 7,463 rows', () => {
    const { index } = categoriesOf(api('get_series_categories'));
    const rows = api('get_series').map((o: any) => seriesRow(o, index)).filter(Boolean) as SeriesRow[];
    expect(rows).toHaveLength(7463);
    expect(rows.filter((r) => r.tmdb === undefined).length).toBeGreaterThan(0);  // "0"
    expect(rows.every((r) => typeof r.updated === 'number')).toBe(true);
  });

  it('detail: get_vod_info and get_series_info (empty seasons[] → derived from episode keys)', () => {
    const vid = fx.samples.vod[0];
    const md = movieDetail({ source: 's', kind: 'movie', rid: vid }, api('get_vod_info', { vod_id: String(vid) }));
    expect(md.containerExt).toBeGreaterThan(0);
    expect(md.plot).toBeTruthy();
    expect(md.runtimeSec).toBeGreaterThan(0);
    // Series 2 (index 1) has 1,700 episodes over 20 seasons and an empty seasons[] (s % 3 != 0).
    const sd = seriesDetail({ source: 's', kind: 'series', rid: 2 }, api('get_series_info', { series_id: '2' }));
    expect(sd.episodes).toHaveLength(1700);
    expect(sd.seasons).toHaveLength(20);
    expect(sd.seasons.reduce((a, s) => a + s.count, 0)).toBe(1700);
    expect(sd.episodes[0]).toMatchObject({ season: 1, ep: 1 });
    // Series 3 (index 2) has junk episode extensions.
    const junk = seriesDetail({ source: 's', kind: 'series', rid: 3 }, api('get_series_info', { series_id: '3' }));
    expect(junk.episodes.slice(0, 5).some((e) => e.ext === Ext.other)).toBe(true);
    // Series 1 (index 0) keeps the provider seasons[].
    const s1 = seriesDetail({ source: 's', kind: 'series', rid: 1 }, api('get_series_info', { series_id: '1' }));
    expect(s1.seasons[0]).toMatchObject({ n: 1, count: 2, name: 'Stagione 1' });
    // Unknown ids answer with empty arrays.
    expect(seriesDetail({ source: 's', kind: 'series', rid: 999999 }, api('get_series_info', { series_id: '999999' }))).toMatchObject({ seasons: [], episodes: [] });
  });

  it('episode groups as an object or an array; single and array backdrops', () => {
    const ref = { source: 's', kind: 'series' as const, rid: 1 };
    const ep = (id: unknown, season: number, n: number) => ({ id, season, episode_num: n });
    const groups = [[ep(1, 1, 1), ep('2', 1, 2)], 'junk', null, { 0: ep(9, 9, 9) }, [ep(3, 2, 1), null, ep(null, 2, 2)], [ep(4, 1, 1)]];
    const byArray = seriesDetail(ref, { episodes: groups });
    expect(byArray.episodes.map((e) => [e.rid, e.season, e.ep])).toEqual([[1, 1, 1], [4, 1, 1], [2, 1, 2], [3, 2, 1]]);
    expect(byArray.seasons).toEqual([{ n: 1, count: 3 }, { n: 2, count: 1 }]);
    expect(seriesDetail(ref, { episodes: Object.assign({}, groups) })).toEqual(byArray);
    // Object keys in the order of Object.keys: integer keys first, ascending. Equal season and episode keep that order.
    expect(seriesDetail(ref, { episodes: { b: [ep(7, 1, 1)], 2: [ep(8, 1, 1)], 1: [ep(9, 1, 1)] } }).episodes.map((e) => e.rid)).toEqual([9, 8, 7]);
    for (const episodes of [null, undefined, 'text', 5, [], {}]) expect(seriesDetail(ref, { episodes })).toEqual({ ref, seasons: [], episodes: [] });
    const backdrops = (backdrop_path: unknown) => [seriesDetail(ref, { info: { backdrop_path } }).backdrops, movieDetail(ref, { info: { backdrop_path } }).backdrops];
    for (const [v, want] of [['a.jpg', ['a.jpg']], [['a.jpg', '', null, ' b.jpg ', 0, 7, ['c']], ['a.jpg', 'b.jpg', '7']], [12, ['12']],
      ['', undefined], [[], undefined], [['', null], undefined], [null, undefined], [undefined, undefined], [{ a: 1 }, undefined]] as const) {
      expect(backdrops(v)).toEqual([want, want]);
    }
  });

  it('short EPG / archive table: base64 titles, timestamps only, archived entries only', () => {
    const sid = fx.samples.epg[0];
    const p = programmesOf(api('get_short_epg', { stream_id: String(sid) }), ' Ch.IT ', false);
    expect(p.length).toBeGreaterThan(0);
    expect(p[0]!.ch).toBe('ch.it');
    expect(p[0]!.title).not.toMatch(/=$/);
    expect(p.every((x) => x.stop > x.start)).toBe(true);
    const aid = fx.samples.archive[0];
    const all = api('get_simple_data_table', { stream_id: String(aid) }).epg_listings;
    const arch = programmesOf({ epg_listings: all }, 'x', true);
    expect(arch.length).toBe(all.filter((e: any) => e.has_archive === 1).length);
    expect(arch.length).toBeGreaterThan(0);
  });

  it('account: auth/status/outputs/server time', () => {
    const a = accountOf(fx.playerApi(new URLSearchParams(), { now: 1_790_000_000 }).json);
    expect(a).toMatchObject({ status: 'active', maxConnections: 3, activeConnections: 0, outputs: ['m3u8', 'ts'], serverTz: 'Europe/Rome', serverNow: 1_790_000_000 });
    expect([60, 120]).toContain((a as any).serverOffsetMin);
    expect(accountOf({ user_info: { auth: 0 } })).toBe('rejected');
    expect(accountOf({ user_info: { auth: '1', status: 'Expired' } })).toMatchObject({ status: 'expired' });
    expect(accountOf('<html>')).toBeUndefined();
  });
});

describe('Node ingest budget (in-memory transport)', () => {
  it('user-scale sync of live + movie + series (parse + normalize + emit) ≤ 1.5 s', async () => {
    const enc = new TextEncoder();
    const bodies = new Map<string, Uint8Array>();
    for (const a of ['get_live_categories', 'get_vod_categories', 'get_series_categories', 'get_live_streams', 'get_vod_streams', 'get_series']) {
      bodies.set(a, enc.encode(JSON.stringify(api(a))));
    }
    const fetchMem: FetchLike = async (url) => {
      const body = bodies.get(new URL(url).searchParams.get('action') ?? '') ?? enc.encode('[]');
      let sent = false;
      const res: ResponseLike = {
        status: 200, ok: true, url, redirected: false, headers: { get: (n) => (n.toLowerCase() === 'content-length' ? String(body.length) : null) },
        body: { getReader: () => ({ read: async () => (sent ? { done: true, value: undefined } : (sent = true, { done: false, value: body })), cancel: async () => {} }) },
        text: async () => new TextDecoder().decode(body), json: async () => JSON.parse(new TextDecoder().decode(body)), arrayBuffer: async () => body.buffer as ArrayBuffer,
      };
      return res;
    };
    const ctx: SourceContext = {
      http: createHttpRouter({ fetch: fetchMem, canSetForbiddenHeaders: true, corsApplies: false }, { policy: { minSpacingMs: 0 } }),
      signal: NEVER, log: createRedactingLogger({ debug() {}, info() {}, warn() {}, error() {} }, () => [USER, PASS]), target: WEB, now: () => Date.now(),
    };
    const cfg = { base: 'http://mem.test', user: USER, pass: PASS };
    const runOnce = async () => {
      const { sinks, rec } = recordingSinks();
      const t0 = performance.now();
      const reports = await xtreamSource.open(cfg, ctx).sync(['live', 'movie', 'series'], sinks, { signal: NEVER, paused: () => false, limits: limits() });
      return { ms: performance.now() - t0, reports, rec };
    };
    await runOnce();                                   // warm-up (JIT)
    const { ms, reports, rec } = await runOnce();
    console.log(`[report] xtream user-scale sync in Node: ${ms.toFixed(0)} ms (${reports.map((r) => `${r.kind} ${r.rows}`).join(', ')})`);
    expect(reports.map((r) => r.rows)).toEqual([9086, 24_985, 7463]);
    expect(rec.batches.every((n) => n <= 1000)).toBe(true);
    expect(ms).toBeLessThanOrEqual(1500);
  });
});
