// Integration against the local mock (tests/iptv-mock/server.mjs). Synthetic data only; no provider is contacted.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAccountMeter, createHttpRouter, createRedactingLogger } from '@monktv/source-core';
import type { FetchLike, LiveRow, MediaKind, MovieRow, SourceContext } from '@monktv/source-core';
import { runSourceConformance } from '@monktv/source-core/testing';
// @ts-ignore -- plain ESM module without types
import { startMock } from '../../../tests/iptv-mock/server.mjs';
import { xtreamSource } from '../src/index';
import type { XtreamCfg } from '../src/descriptor';
import { xtreamResolver } from '../src/resolver';
import { copyingSinks, limits, makeCtx, NEVER, PASS, recordingSinks, USER, WEB } from './helpers';

let m: any;
const stats = async (): Promise<any> => (await fetch(`${m.url}/__stats`)).json();
const cfgFor = (toggles = ''): XtreamCfg => ({ base: toggles ? `${m.url}/x/${toggles}` : m.url, user: USER, pass: PASS });
const ALL: MediaKind[] = ['live', 'movie', 'series'];
const sync = async (cfg: XtreamCfg, o: { lim?: Parameters<typeof limits>[0]; kinds?: MediaKind[]; firstCategory?: string } = {}) => {
  const ctx = makeCtx();
  const { sinks, rec } = recordingSinks();
  const opts = { signal: NEVER, paused: () => false, limits: limits(o.lim), ...(o.firstCategory ? { firstCategory: o.firstCategory } : {}) };
  const reports = await xtreamSource.open(cfg, ctx).sync(o.kinds ?? ALL, sinks, opts);
  return { reports, rec, ctx };
};
const byKind = (reports: { kind: string }[], k: string): any => reports.find((r) => r.kind === k);

beforeAll(async () => { m = await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: false }); });
afterAll(async () => { await m?.close(); });
beforeEach(() => m.reset());

describe('probe', () => {
  it('makes exactly one request and fills the account + public server facts', async () => {
    const ctx = makeCtx();
    const r = await xtreamSource.probe(cfgFor(), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.account).toMatchObject({ status: 'active', maxConnections: 3, outputs: ['m3u8', 'ts'], serverTz: 'Europe/Rome' });
    expect(r.cfg).toMatchObject({ base: m.url, user: USER, pass: PASS, serverTz: 'Europe/Rome', outputs: ['m3u8', 'ts'] });
    expect(typeof r.cfg.serverOffsetMin).toBe('number');
    expect(Math.abs(r.cfg.skewMs ?? 1e9)).toBeLessThan(5000);
    const s = await stats();
    expect(s.apiByAction).toEqual({ auth: 1 });
    expect(ctx.requests).toHaveLength(1);
    expect(ctx.requests[0]).toBe(`${m.url}/player_api.php?username=u1&password=p%40ss%2F1`);
  });

  it('auth=0 → auth-rejected', async () => {
    expect(await xtreamSource.probe(cfgFor('auth=0'), makeCtx())).toEqual({ ok: false, reason: 'auth-rejected' });
  });

  it('status=Expired → ok with account.status expired (addSource maps it to account-inactive)', async () => {
    const r = await xtreamSource.probe(cfgFor('status=Expired'), makeCtx());
    expect(r).toMatchObject({ ok: true, account: { status: 'expired' } });
    expect((r as any).account.expiresAt * 1000).toBeLessThan(Date.now());
  });

  it('ttfb beyond the 15 s timeout → timeout (router timers scaled 1/100)', async () => {
    const r = await xtreamSource.probe(cfgFor('ttfb=1500'), makeCtx({ timeScale: 0.01 }));
    expect(r).toEqual({ ok: false, reason: 'timeout' });
  });

  it('non-Xtream answers → not-this-protocol / network', async () => {
    expect(await xtreamSource.probe({ base: `${m.url}/lists`, user: USER, pass: PASS }, makeCtx())).toEqual({ ok: false, reason: 'network' }); // 404
    expect(await xtreamSource.probe({ base: 'http://127.0.0.1:1', user: USER, pass: PASS }, makeCtx())).toMatchObject({ ok: false });
  });

  it('account() on the session', async () => {
    const a = await xtreamSource.open(cfgFor(), makeCtx()).account!(NEVER);
    expect(a.status).toBe('active');
  });
});

describe('sync', () => {
  it('full sync at user scale: every kind, categories first, batches ≤ 1000, ≤ 1 API request per lane', async () => {
    const { reports, rec, ctx } = await sync(cfgFor('scale=user'));
    expect(reports.map((r) => [r.kind, r.rows, r.partial])).toEqual([['live', 9086, false], ['movie', 24_985, false], ['series', 7463, false]]);
    expect(rec.cats.live).toHaveLength(90);
    expect(rec.cats.movie).toHaveLength(328);
    expect(rec.batches.every((n) => n <= 1000)).toBe(true);
    expect((rec.rows.movie as MovieRow[]).reduce((a, r) => a + r.cats.length, 0)).toBe(30_809);
    expect(rec.checkpoints).toEqual(['live:done', 'movie:done', 'series:done']);
    const s = await stats();
    expect(s.maxApiConcurrent).toBeLessThanOrEqual(2);
    expect(s.maxApiConcurrent).toBe(1);   // per kind sequentially, one background lane
    expect(s.apiByAction).toMatchObject({ get_live_categories: 1, get_live_streams: 1, get_vod_streams: 1, get_series: 1 });
    expect(ctx.requests.every((u) => u.includes('password=p%40ss%2F1'))).toBe(true);
  });

  it('bulk=512 → per-category fallback, one category at a time', async () => {
    const { reports, rec } = await sync(cfgFor('bulk=512'));
    expect(byKind(reports, 'live')).toMatchObject({ rows: 297, partial: false });   // the 3 null-category rows exist only in bulk
    expect(byKind(reports, 'movie')).toMatchObject({ rows: 975, partial: false });
    expect(byKind(reports, 'series')).toMatchObject({ rows: 199, partial: false });
    expect(rec.checkpoints).toContain('live:bulk');
    expect(rec.checkpoints.filter((c) => c.startsWith('movie:') && c !== 'movie:bulk' && c !== 'movie:done')).toHaveLength(20);
    const s = await stats();
    expect(s.maxApiConcurrent).toBe(1);
    expect(s.apiByAction.get_vod_streams).toBe(21);
  });

  it('bulk=truncate → keeps the bulk rows and completes per category (dedupe by rid)', async () => {
    const { reports, rec } = await sync(cfgFor('bulk=truncate'));
    expect(byKind(reports, 'movie')).toMatchObject({ rows: 975, partial: false });
    expect(byKind(reports, 'series').rows).toBeGreaterThanOrEqual(199);
    const live = rec.rows.live as LiveRow[];
    expect(new Set(live.map((r) => r.rid)).size).toBe(live.length);
    expect(live.length).toBeGreaterThanOrEqual(297);
  });

  it('firstCategory is fetched first in the per-category fallback', async () => {
    const { rec } = await sync(cfgFor('bulk=512'), { kinds: ['movie'], firstCategory: '7' });
    expect(rec.checkpoints.slice(0, 3)).toEqual(['movie:bulk', 'movie:7', 'movie:1']);
  });

  it('ignorecat=1 → loop guard stops after one category, partial', async () => {
    for (const t of ['bulk=truncate;ignorecat=1', 'bulk=512;ignorecat=1']) {
      m.reset();
      const { reports } = await sync(cfgFor(t), { kinds: ['movie'] });
      expect(reports[0]).toMatchObject({ kind: 'movie', partial: true, rows: 975 });
      expect((await stats()).apiByAction.get_vod_streams).toBe(2);   // bulk + one category
    }
  });

  it('a forced streaming parse (tiny maxParseBytes) yields the same rows as JSON.parse', async () => {
    const a = await sync(cfgFor());
    const b = await sync(cfgFor(), { lim: { jsonParseMaxBytes: 4096 } });
    expect(JSON.stringify(b.rec.rows)).toBe(JSON.stringify(a.rec.rows));
    expect(b.reports.map((r) => r.rows)).toEqual(a.reports.map((r) => r.rows));
  });

  it('admission caps → stop packing, SyncReport.capped', async () => {
    const { reports, rec } = await sync(cfgFor(), { lim: { maxRows: { live: 100, movie: 50, series: 1000 }, maxTotalRows: 180 } });
    expect(byKind(reports, 'live')).toMatchObject({ rows: 100, capped: { cap: 100, seen: 300 } });
    expect(byKind(reports, 'movie')).toMatchObject({ rows: 50, capped: { cap: 50, seen: 975 } });
    expect(byKind(reports, 'series')).toMatchObject({ rows: 30, capped: { cap: 30, seen: 200 } });
    expect(rec.rows.live).toHaveLength(100);
  });

  it('no request while paused(), abort honoured', async () => {
    const ctx = makeCtx();
    const { sinks } = recordingSinks();
    let paused = true;
    setTimeout(() => { paused = false; }, 150);
    const t0 = Date.now();
    await xtreamSource.open(cfgFor(), ctx).sync(['live'], sinks, { signal: NEVER, paused: () => paused, limits: limits() });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(140);
    const ac = new AbortController();
    const p = xtreamSource.open(cfgFor('ttfb=2000'), ctx).sync(['live'], recordingSinks().sinks, { signal: ac.signal, paused: () => false, limits: limits() });
    setTimeout(() => ac.abort(), 30);
    const t1 = Date.now();
    await expect(p).rejects.toMatchObject({ kind: 'aborted' });
    expect(Date.now() - t1).toBeLessThan(500);
  });

  it('abort after the first of several batches, sync or async sink: rejects, sends no more rows and no done checkpoint', async () => {
    for (const wait of [false, true]) {
      for (const signal of ['sync', 'context'] as const) {
        const ac = new AbortController();
        const { sinks, rec } = recordingSinks();
        const rows = sinks.live!.rows;
        sinks.live!.rows = (b) => { void rows(b); ac.abort(); return wait ? new Promise((r) => { setTimeout(r, 5); }) : undefined; };
        const p = xtreamSource.open(cfgFor(), makeCtx(signal === 'context' ? { signal: ac.signal } : {}))
          .sync(['live', 'movie'], sinks, { signal: signal === 'sync' ? ac.signal : NEVER, paused: () => false, limits: limits({ batchRows: 100 }) });
        await expect(p).rejects.toMatchObject({ name: 'HttpError', kind: 'aborted' });
        expect([rec.batches, rec.checkpoints, rec.cats.movie]).toEqual([[100], [], undefined]);
      }
    }
  });

  it('logs are redacted', async () => {
    const { ctx } = await sync(cfgFor('bulk=512'), { kinds: ['series'] });
    const text = JSON.stringify(ctx.logged);
    expect(text).not.toContain(PASS);
    expect(text).not.toContain(encodeURIComponent(PASS));
    expect(text).not.toMatch(/username=u1/);
  });
});

describe('per-category fallback against an in-memory panel', () => {
  type Item = Record<string, unknown>;
  /** A synthetic panel: VOD categories, a bulk answer (status or truncated bytes) and per-category answers. */
  const panel = (o: { cats: string[]; byCat: (cat: string) => { items: Item[]; truncate?: number }; bulk: { status?: number; items?: Item[]; truncate?: number } }): FetchLike =>
    (url) => {
      const q = new URL(url).searchParams;
      const json = (v: unknown, status = 200, cut?: number): Promise<never> => {
        const bytes = new TextEncoder().encode(JSON.stringify(v));
        const body = cut === undefined ? bytes : bytes.subarray(0, Math.floor(bytes.length * cut));
        return Promise.resolve(new Response(body, { status, headers: { 'content-type': 'application/json' } }) as never);
      };
      const action = q.get('action');
      if (action === 'get_vod_categories') return json(o.cats.map((c) => ({ category_id: c, category_name: `Cat ${c}` })));
      if (action !== 'get_vod_streams') return json([]);
      const cat = q.get('category_id');
      if (cat === null) return o.bulk.status ? Promise.resolve(new Response('<html>500</html>', { status: o.bulk.status }) as never) : json(o.bulk.items, 200, o.bulk.truncate);
      const r = o.byCat(cat);
      return json(r.items, 200, r.truncate);
    };
  const run = async (f: FetchLike) => {
    const ctx = makeCtx({ fetch: f });
    const { sinks, rows } = copyingSinks();
    const [report] = await xtreamSource.open({ base: 'http://panel.example.invalid', user: USER, pass: PASS }, ctx)
      .sync(['movie'], sinks, { signal: NEVER, paused: () => false, limits: limits() });
    const actions = ctx.requests.map((u) => { const q = new URL(u).searchParams; return `${q.get('action')}${q.get('category_id') ? `:${q.get('category_id')}` : ''}`; });
    return { report: report!, rows: rows.movie, actions };
  };

  it('a stream listed in two categories keeps both, also when rows are emitted to a sink that copies them', async () => {
    const film = (id: number, cat?: string): Item => ({ stream_id: id, name: `Film ${id}`, ...(cat ? { category_id: cat } : {}), container_extension: 'mp4' });
    for (const named of [true, false]) {
      const lists: Record<string, Item[]> = {
        1: [film(10, named ? '1' : undefined), film(11, named ? '1' : undefined)],
        2: [film(10, named ? '2' : undefined), film(12, named ? '2' : undefined)],
      };
      const { report, rows } = await run(panel({ cats: ['1', '2'], bulk: { status: 500 }, byCat: (c) => ({ items: lists[c] ?? [] }) }));
      expect(report).toMatchObject({ rows: 3, partial: false });
      expect(rows).toEqual([{ rid: 10, cats: [0, 1] }, { rid: 11, cats: [0] }, { rid: 12, cats: [1] }]);
    }
  });

  it('categories of odd rows: a row without any usable id takes the requested category; unknown ids, duplicates and their order', async () => {
    const items: Item[] = [
      { category_id: null }, { category_id: '0', category_ids: ['null', '', 0, null, {}] }, { category_id: ' 2 ', category_ids: [2, '1', '1', 'x'] },
      { category_id: 'x' }, { category_ids: ['x'] }, { category_ids: '2' }, { category_id: ['2'], category_ids: [1] },
    ].map((x, i) => ({ stream_id: i + 1, name: `F${i}`, ...x }));
    const { report, rows, actions } = await run(panel({ cats: ['1', '2'], bulk: { status: 500 }, byCat: (c) => ({ items: c === '2' ? items : [null, 'text', 7] as never[] }) }));
    expect(rows.map((r) => r.cats)).toEqual([[1], [1], [1, 0], [], [], [1], [0]]);
    expect([report.rows, report.partial, actions.length]).toEqual([7, false, 4]);
  });

  it('the loop guard counts only rows that name categories, all of them foreign: more than half of more than 5 rows', async () => {
    const stops = async (...cats: Item[]) => {
      const items = cats.map((x, i) => ({ stream_id: i + 1, name: `F${i}`, ...x }));
      return (await run(panel({ cats: ['1', '2'], bulk: { status: 500 }, byCat: () => ({ items }) }))).actions.length === 3;
    };
    const foreign = { category_id: '9' }, both = { category_id: '9', category_ids: ['9', 1] }, none = { category_id: '0' };
    expect(await stops(foreign, foreign, foreign, foreign, none, none)).toBe(true);
    expect(await stops(foreign, foreign, foreign, none, none, none)).toBe(false);
    expect(await stops(foreign, foreign, foreign, both, both, both)).toBe(false);
    expect(await stops(foreign, foreign, foreign, foreign, foreign)).toBe(false);
  });

  it('a success between failed categories resets the failure count', async () => {
    const film = (id: number): Item => ({ stream_id: id, name: `F${id}` });
    const { report, rows, actions } = await run(panel({
      cats: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], bulk: { status: 500 },
      byCat: (c) => ({ items: [film(Number(c)), film(Number(c) + 100)], ...(c === '3' ? {} : { truncate: 0.8 }) }),
    }));
    expect(actions.slice(2)).toEqual(['1', '2', '3', '4', '5', '6'].map((c) => `get_vod_streams:${c}`));
    expect([report.partial, rows.length]).toEqual([true, 7]);
  });

  it('a truncated bulk from an honest panel completes every category (no false loop guard)', async () => {
    const all: Item[] = [];
    for (let c = 1; c <= 4; c++) for (let i = 0; i < 50; i++) all.push({ stream_id: c * 1000 + i, name: `F${c}-${i}`, category_id: String(c) });
    const { report, rows, actions } = await run(panel({
      cats: ['1', '2', '3', '4'], bulk: { items: all, truncate: 0.15 },
      byCat: (c) => ({ items: all.filter((x) => x.category_id === c) }),
    }));
    expect(actions).toEqual(['get_vod_categories', 'get_vod_streams', 'get_vod_streams:1', 'get_vod_streams:2', 'get_vod_streams:3', 'get_vod_streams:4']);
    expect(report).toMatchObject({ rows: 200, partial: false });
    expect(new Set(rows.map((r) => r.rid)).size).toBe(200);
  });

  it('a panel that answers every category with the same truncating list (no category fields) stops after one category', async () => {
    const all: Item[] = [];
    for (let i = 0; i < 200; i++) all.push({ stream_id: i + 1, name: `F${i}` });
    const { report, actions } = await run(panel({
      cats: ['1', '2', '3', '4'], bulk: { items: all, truncate: 0.5 }, byCat: () => ({ items: all, truncate: 0.5 }),
    }));
    expect(actions).toEqual(['get_vod_categories', 'get_vod_streams', 'get_vod_streams:1']);
    expect(report.partial).toBe(true);
  });
});

describe('detail and EPG', () => {
  it('detail, short EPG (never without epgId), archive table, xmltv URL', async () => {
    const fx = m.fixture('small');
    const s = xtreamSource.open(cfgFor(), makeCtx());
    const vid = fx.samples.vod[0];
    const md: any = await s.detail!({ source: 's', kind: 'movie', rid: vid }, { ref: { source: 's', kind: 'movie', rid: vid }, name: 'x', ext: 0 }, NEVER);
    expect(md.containerExt).toBeGreaterThan(0);
    const sd: any = await s.detail!({ source: 's', kind: 'series', rid: 2 }, { ref: { source: 's', kind: 'series', rid: 2 }, name: 'x', ext: 0 }, NEVER);
    expect(sd.episodes).toHaveLength(1700);
    const sid = fx.samples.epg[0];
    const row = { ref: { source: 's', kind: 'live' as const, rid: sid }, name: 'x', ext: 0, epgId: 'Some.Id' };
    m.reset();
    expect(await s.epg!.shortEpg!(row.ref, { ...row, epgId: undefined } as any, NEVER)).toEqual([]);
    expect((await stats()).apiByAction).toEqual({});
    const short = await s.epg!.shortEpg!(row.ref, row, NEVER);
    expect(short.length).toBeGreaterThan(0);
    expect(short[0]!.ch).toBe('some.id');
    const aid = fx.samples.archive[0];
    const arch = await s.epg!.archive!({ ...row.ref, rid: aid }, { ...row, ref: { ...row.ref, rid: aid } }, NEVER);
    expect(arch.length).toBeGreaterThan(0);
    expect(arch.every((p) => p.stop <= Date.now() / 1000 + 60)).toBe(true);
    expect(s.epg!.xmltvUrls()).toEqual([`${m.url}/xmltv.php?username=u1&password=p%40ss%2F1`]);
    expect(xtreamSource.open({ ...cfgFor(), epgUrl: 'http://epg.example.test/a.xml' }, makeCtx()).epg!.xmltvUrls()).toEqual(['http://epg.example.test/a.xml']);
  });
});

describe('fallback loop guard: 3 consecutive category failures', () => {
  it('stops after 3 failing categories, partial', async () => {
    const seen: string[] = [];
    const json = (v: unknown, status = 200): any => {
      const b = new TextEncoder().encode(JSON.stringify(v));
      let done = false;
      return { status, ok: status < 300, url: '', redirected: false, headers: { get: () => null },
        body: { getReader: () => ({ read: async () => (done ? { done: true } : (done = true, { done: false, value: b })), cancel: async () => {} }) },
        text: async () => '', json: async () => v, arrayBuffer: async () => b.buffer };
    };
    const f: FetchLike = async (url) => {
      const q = new URL(url).searchParams;
      seen.push(`${q.get('action')}:${q.get('category_id') ?? ''}`);
      if (q.get('action') === 'get_live_categories') return json(Array.from({ length: 8 }, (_, i) => ({ category_id: String(i + 1), category_name: `C${i}` })));
      return json('err', 500);
    };
    const ctx: SourceContext = {
      http: createHttpRouter({ fetch: f, canSetForbiddenHeaders: true, corsApplies: false }, { policy: { minSpacingMs: 0 } }),
      signal: NEVER, log: createRedactingLogger({ debug() {}, info() {}, warn() {}, error() {} }, () => []), target: WEB, now: () => Date.now(),
    };
    const { sinks } = recordingSinks();
    const r = await xtreamSource.open({ base: 'http://mem.test', user: 'a', pass: 'b' }, ctx).sync(['live'], sinks, { signal: NEVER, paused: () => false, limits: limits() });
    expect(r[0]).toMatchObject({ rows: 0, partial: true });
    expect(seen).toEqual(['get_live_categories:', 'get_live_streams:', 'get_live_streams:1', 'get_live_streams:2', 'get_live_streams:3']);
  });
});

describe('a list that is an HTML page with status 200', () => {
  it('meter max 1, streaming parser: the sync ends partial, account() is answered and no API slot stays taken', async () => {
    const enc = (s: string) => new TextEncoder().encode(s);
    const f: FetchLike = async (url) => {
      const action = new URL(url).searchParams.get('action');
      const text = !action ? '{"user_info":{"auth":1,"status":"Active","max_connections":"1","active_cons":"1"}}'
        : action === 'get_live_categories' ? '[{"category_id":"1","category_name":"A"}]' : '<html>panel error</html>';
      const chunks = [enc(text)];
      return { status: 200, ok: true, url, redirected: false, headers: { get: () => null }, arrayBuffer: async () => enc(text).buffer,
        body: { getReader: () => ({ read: async () => (chunks.length ? { done: false, value: chunks.shift() } : { done: true }), cancel: async () => {} }) } } as any;
    };
    const meter = createAccountMeter(1);
    const ctx: SourceContext = {
      http: createHttpRouter({ fetch: f, canSetForbiddenHeaders: true, corsApplies: false }, { policy: { minSpacingMs: 0 }, meterFor: () => meter }),
      signal: NEVER, log: createRedactingLogger({ debug() {}, info() {}, warn() {}, error() {} }, () => []), target: WEB, now: () => Date.now(),
    };
    const within = <T>(p: Promise<T>): Promise<T | 'stuck'> => Promise.race([p, new Promise<'stuck'>((r) => setTimeout(() => r('stuck'), 1000))]);
    const session = xtreamSource.open({ base: 'http://mem.test', user: 'a', pass: 'b' }, ctx);
    const reports = await within(session.sync(['live'], recordingSinks().sinks, { signal: NEVER, paused: () => false, limits: limits({ jsonParseMaxBytes: 0 }) }));
    const account = await within(session.account!(NEVER));
    expect([reports, account, meter.api]).toMatchObject([[{ kind: 'live', rows: 0, partial: true }], { status: 'active', activeConnections: 1 }, 0]);
  });
});

describe('conformance kit', () => {
  it('0 failures for xtream against the mock', async () => {
    const m2 = await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: false, user: 'xq_conf_user', pass: 'p@ss/1' });
    try {
      const failures = await runSourceConformance({
        plugin: xtreamSource, resolver: xtreamResolver,
        cfg: { base: m2.url, user: 'xq_conf_user', pass: 'p@ss/1' }, secrets: ['xq_conf_user', 'p@ss/1'],
        fetch: ((u: string, i: unknown) => fetch(u, i as RequestInit)) as unknown as FetchLike,
        mockStats: async () => m2.stats(),
        detectInputs: [{ text: `${m2.url}/get.php?username=xq_conf_user&password=p@ss/1&type=m3u_plus` }, { text: '' }, { text: 'a b c' }],
      });
      expect(failures).toEqual([]);
    } finally { await m2.close(); }
  }, 60_000);
});
