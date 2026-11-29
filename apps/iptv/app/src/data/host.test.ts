/// <reference types="node" />
// End-to-end data path against the local mock (DESIGN §2.3, §2.7, §3, §7.3): the in-thread DataClient (the no-worker
// fallback wiring: local port pair, blocking first sync, streaming JSON from the first byte) over the real data host,
// real source plugins, real catalog store (./memory), real fetch.
// - fallback identity: favorite in Xtream mode → bulk live list empty → degraded (M3U, same SourceId) → favorite
//   resolves → re-probe after 24 h → primary again → favorite still resolves;
// - an expired account makes no list request; onboarding sends one user_info (the first sync reuses the probe's);
// - secrets never reach a snapshot chunk, the kv store or the diagnostics log;
// - an M3U of Xtream entries (controllable backend and fetch): playCfg and admit always match the committed rows.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMemoryBackend, type MemoryBackend } from '@tuo/catalog-store/memory';
import { ingestXmltv } from '@tuo/epg-xmltv';
import { pickGunzip } from '@tuo/epg-xmltv/gunzip';
// Test wiring of the worker-side registry: tests are never bundled, so they may import source root entries directly
// (the app itself only reaches them through '#app-plugins/worker').
// eslint-disable-next-line no-restricted-imports
import { m3uSource } from '@tuo/source-m3u';
// eslint-disable-next-line no-restricted-imports
import { xtreamSource } from '@tuo/source-xtream';
import { stalkerDescriptor } from '@tuo/source-stalker/descriptor';
import type { AppPluginsWorker, BuildTarget, CatalogSinks, FetchLike, ItemKey, RowView, SourceDescriptor, SourcePlugin, SyncSession } from '@tuo/source-core';
// @ts-ignore untyped .mjs test helper (tests/iptv-mock)
import { startMock } from '../../../../../tests/iptv-mock/server.mjs';
import { createDataClient, type AppDataClient } from './client';
import { MessageChannel, type MessagePort } from 'node:worker_threads';
import { createRpcClient, localPortPair, type PortLike, type RpcClient } from './rpc';
import { createDataHost } from './worker-main';
import type { SyncStatus } from '../contracts';

interface Mock { url: string; stats(): { requests: { cls: string; action?: string }[] }; reset(): void; close(): Promise<void> }
let m: Mock;
beforeAll(async () => { m = await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: false }) as Mock; });
afterAll(async () => { await m.close(); });

const TARGET: BuildTarget = { id: 'web', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'desktop' };
const USER = 'u1', PASS = 'p@ss/1';
/** The UI build's own descriptors (with their functions, which never cross the port). */
const UI_DESCRIPTORS = [m3uSource, xtreamSource, stalkerDescriptor] as unknown as readonly SourceDescriptor[];

function harness(o: { fault: () => string | undefined; failLive?: () => boolean; backend?: MemoryBackend; fetch?: FetchLike; beforeLoad?: (id: string) => Promise<void>;
  /** Runs at the start of every Xtream sync(); it may throw. */ onSync?: (sinks: CatalogSinks) => void;
  /** Replaces members of the Xtream session. */ session?: Partial<SyncSession>;
  /** A local port pair (values by reference) instead of a MessageChannel. */ local?: boolean;
  /** Calls sent before init. */ before?: (rpc: RpcClient) => Promise<unknown> }) {
  // failLive: the Xtream session's live sync rejects (injected failure, e.g. the network dropped mid-list).
  const xt = xtreamSource as SourcePlugin;
  const xtream: SourcePlugin = !o.failLive && !o.onSync && !o.session ? xt : Object.assign(Object.create(xt) as SourcePlugin, {
    open(cfg: object, ctx: Parameters<SourcePlugin['open']>[1]) {
      const real = xt.open(cfg, ctx);
      const sess = Object.create(real) as typeof real;
      sess.sync = (kinds, sinks, opts) => {
        if (o.onSync) o.onSync(sinks);
        return o.failLive && o.failLive() && kinds.indexOf('live') >= 0
          ? Promise.reject(Object.assign(new Error('injected live sync failure'), { kind: 'network' }))
          : real.sync(kinds, sinks, opts);
      };
      return Object.assign(sess, o.session);
    },
  });
  const roots: Record<string, SourcePlugin> = { m3u: m3uSource as SourcePlugin, xtream };
  const plugins: AppPluginsWorker = { target: TARGET, loadSource: async (id) => {
    if (o.beforeLoad) await o.beforeLoad(id);
    if (!roots[id]) throw new Error('not in build');
    return roots[id]!;
  } };
  const backend = o.backend ?? createMemoryBackend();
  let clock = Date.now();
  const urls: string[] = [];
  // Fault injection at the transport: player_api.php requests get a mock toggle prefix while `fault()` returns one.
  const fetchLike: FetchLike = (url, init) => {
    urls.push(url);
    const f = o.fault();
    const u = f && url.indexOf('/player_api.php') >= 0 ? url.replace(m.url, `${m.url}/x/${f}`) : url;
    return fetch(u, init as RequestInit) as unknown as ReturnType<FetchLike>;
  };
  const host = createDataHost({
    plugins, descriptors: [roots.m3u!, roots.xtream!, stalkerDescriptor as SourceDescriptor], inBuild: new Set(['m3u', 'xtream']),
    openBackend: () => Promise.resolve(backend), memoryBackend: () => createMemoryBackend(), fetch: o.fetch ?? fetchLike,
    loadEpgAddon: () => Promise.resolve({ ingestXmltv, pickGunzip }), thread: 'ui', now: () => clock,
    routerPolicy: { minSpacingMs: 0 },
  });
  // A real MessageChannel: every message is structured-cloned exactly as across a Worker boundary.
  const [ui, side] = o.local ? localPortPair() : channelPair();
  host.serve(side);
  const rpc = createRpcClient(ui);
  const boot = Promise.resolve(o.before && o.before(rpc)).then(() => ({ rpc, thread: 'ui' as const }));
  const data = Object.assign(createDataClient({ boot, prefs: memPrefs(), descriptors: UI_DESCRIPTORS }), { rpc: () => Promise.resolve(rpc) });
  return { data, backend, host, urls, advance(ms: number) { clock += ms; } };
}

const channels: MessageChannel[] = [];
function channelPair(): [PortLike, PortLike] {
  const ch = new MessageChannel();
  channels.push(ch);
  return [nodePort(ch.port1), nodePort(ch.port2)];
}
afterAll(() => { for (const c of channels) { c.port1.close(); c.port2.close(); } });
function nodePort(p: MessagePort): PortLike {
  const port: PortLike = { onmessage: null, postMessage: (msg, tr) => p.postMessage(msg, tr as never) };
  p.on('message', (data: unknown) => port.onmessage?.({ data }));
  return port;
}

function memPrefs() { const mm = new Map<string, string>(); return { get: (k: string) => mm.get(k), set: (k: string, v: string) => { mm.set(k, v); } }; }

/** Resolves once the active source's status is idle/error after having left idle. */
function settled(data: AppDataClient, timeoutMs = 20_000): Promise<SyncStatus> {
  return new Promise((resolve, reject) => {
    let seenBusy = false;
    const t = setTimeout(() => { off(); reject(new Error(`sync did not settle: ${JSON.stringify(data.sync.status())}`)); }, timeoutMs);
    const off = data.sync.on((s) => {
      if (s.phase !== 'idle' && s.phase !== 'error') seenBusy = true;
      else if (seenBusy && s.source === data.activeSource()) { clearTimeout(t); off(); resolve(s); }
    });
  });
}

async function findRow(data: AppDataClient, source: string, rid: string | number): Promise<number> {
  const sec = data.section(source, 'live');
  for (let i = 0; sec && i < sec.count; i++) if ((await data.row(source, 'live', i)).ref.rid === rid) return i;
  return -1;
}

const getPhp = () => `${m.url}/get.php?username=${USER}&password=${encodeURIComponent(PASS)}&type=m3u_plus&output=ts`;

describe('data host + in-thread DataClient against the mock', () => {
  it('fallback identity: favorite → empty bulk live list → degraded → favorite resolves → recover', async () => {
    let fault: string | undefined;
    const h = harness({ fault: () => fault });
    await h.data.ready;
    const first = settled(h.data);
    const res = await h.data.addSource({ text: getPhp() });
    expect(res.status).toBe('added');
    if (res.status !== 'added') return;
    expect(h.data.activeSource()).toBe(res.record.id);    // the host activated it before it answered
    expect(h.data.sources().map((r) => r.id)).toEqual([res.record.id]);
    expect(res.upgraded).toBe(true);
    const src = res.record.id;
    const st1 = await first;
    expect(st1.phase).toBe('idle');
    expect(st1.mode).toBe('primary');
    expect(h.data.section(src, 'live')!.count).toBeGreaterThan(0);
    expect(h.data.section(src, 'movie')!.count).toBeGreaterThan(0);

    const fav = await h.data.row(src, 'live', 3);
    const favKey = `${src}|live|${String(fav.ref.rid)}` as ItemKey;
    await h.data.user.setFavorite(favKey, true);
    expect(h.data.user.isFavorite(favKey)).toBe(true);

    // Bulk live list empty while the account check passes → degraded on the first such sync (§3 runtime fallback).
    fault = 'empty=live';
    const deg = settled(h.data);
    await h.data.sync.refresh(src);
    const st2 = await deg;
    expect(h.data.sources().find((r) => r.id === src)!.mode).toBe('degraded');
    expect(st2.mode).toBe('degraded');
    expect(h.data.sources().length).toBe(1);             // same SourceId, no new record
    const i2 = await findRow(h.data, src, fav.ref.rid);
    expect(i2).toBeGreaterThanOrEqual(0);                 // same rid in M3U mode
    expect(h.data.user.isFavorite(favKey)).toBe(true);

    // Recover: the primary is re-probed at most once per 24 h.
    fault = undefined;
    h.advance(25 * 3600_000);
    const rec = settled(h.data);
    await h.data.sync.refresh(src);
    await rec;
    expect(h.data.sources().find((r) => r.id === src)!.mode).toBe('primary');
    expect(await findRow(h.data, src, fav.ref.rid)).toBeGreaterThanOrEqual(0);
    expect(h.data.user.isFavorite(favKey)).toBe(true);

    // Secrets never reach a chunk, the kv store or the redacted log.
    const back = h.backend as MemoryBackend;
    const needles = [PASS, encodeURIComponent(PASS), 'p%40ss'];
    const dec = new TextDecoder();
    back.chunks.forEach((buf, k) => {
      const text = dec.decode(new Uint8Array(buf));
      for (const n of needles) expect(text.indexOf(n), `chunk ${k}`).toBe(-1);
      expect(k.indexOf(PASS)).toBe(-1);
    });
    const kvDump = JSON.stringify(Array.from(back.kvMap.entries()));
    for (const n of needles) expect(kvDump.indexOf(n)).toBe(-1);
    const log = await h.data.diagnostics();
    expect(log.length).toBeGreaterThan(0);
    for (const n of needles) expect(log.join('\n').indexOf(n)).toBe(-1);
    // Credentials live only in the credential record.
    expect(Array.from(back.secretMap.values()).some((v) => v.indexOf(PASS) >= 0)).toBe(true);
  }, 60_000);

  it('two failing Xtream live syncs → degraded without deadlocking the scheduler; later runs still happen', async () => {
    let failLive = false;
    const h = harness({ fault: () => undefined, failLive: () => failLive });
    await h.data.ready;
    const first = settled(h.data);
    const res = await h.data.addSource({ text: getPhp() });
    expect(res.status).toBe('added');
    if (res.status !== 'added') return;
    const src = res.record.id;
    await first;
    const fav = await h.data.row(src, 'live', 2);
    const favKey = `${src}|live|${String(fav.ref.rid)}` as ItemKey;
    await h.data.user.setFavorite(favKey, true);

    failLive = true;
    await h.data.sync.refresh(src);                       // 1st failure: still primary, typed error
    expect(h.data.sources().find((r) => r.id === src)!.mode).toBe('primary');
    expect(h.data.sync.status().phase).toBe('error');
    // 2nd failure switches to degraded and queues the M3U run; refresh resolves only once that run finished.
    await h.data.sync.refresh(src);
    expect(h.data.sources().find((r) => r.id === src)!.mode).toBe('degraded');
    await new Promise((r) => setTimeout(r, 50));
    expect(h.data.sync.status().phase).toBe('idle');
    expect(h.data.sync.status().mode).toBe('degraded');
    expect(await findRow(h.data, src, fav.ref.rid)).toBeGreaterThanOrEqual(0);
    expect(h.data.user.isFavorite(favKey)).toBe(true);
    // The scheduler is not stuck: another run starts and completes.
    await h.data.sync.refresh(src);
    expect(h.data.sync.status().phase).toBe('idle');
  }, 60_000);

  it('phases and errors: a failed run, then a good one; an EPG run keeps an inactive account on its screen', async () => {
    let failLive = false, fault: string | undefined;
    const h = harness({ fault: () => fault, failLive: () => failLive });
    await h.data.ready;
    const first = settled(h.data);
    const res = await h.data.addSource({ text: getPhp() });
    if (res.status !== 'added') throw new Error(res.status);
    const src = res.record.id;
    await first;
    const seen: string[] = [];
    (await h.data.rpc()).on('status', (s) => { seen.push([s.phase, s.error?.code, s.blocking ? 'blocking' : undefined].filter((x) => x).join(' ')); });
    const run = async (p: Promise<void>): Promise<string[]> => { await p; await new Promise((r) => setTimeout(r, 20)); return seen.splice(0); };

    failLive = true;
    expect(await run(h.data.sync.refresh(src))).toEqual(['account', 'live', 'live blocking', 'error NETWORK_NETWORK']);
    failLive = false;
    expect(await run(h.data.sync.refresh(src))).toEqual([
      'account', 'live', 'live blocking', 'live blocking', 'derive blocking', 'vod blocking', 'vod blocking', 'derive blocking', 'idle',
    ]);
    fault = 'status=Expired';
    expect(await run(h.data.sync.refresh(src))).toEqual(['account', 'error ACCOUNT_INACTIVE', 'error ACCOUNT_INACTIVE']);
    fault = undefined;
    const prefs = { source: src, urls: [], offsetMin: 0, channels: {} };
    h.data.setEpgPrefs([prefs]);
    h.data.setEpgPrefs([{ ...prefs, offsetMin: 30 }]);       // a change starts an EPG-only run
    const epg = settled(h.data);
    expect(await run(epg.then(() => undefined))).toEqual(['epg ACCOUNT_INACTIVE', 'error ACCOUNT_INACTIVE']);
    expect(await run(h.data.sync.refresh(src))).toEqual([
      'account', 'live', 'live blocking', 'live blocking', 'derive blocking', 'vod blocking', 'vod blocking', 'derive blocking', 'idle',
    ]);
  }, 60_000);

  it('a status event never changes after it was sent (the no-worker fallback passes the same object)', async () => {
    let failLive = true;
    const h = harness({ fault: () => undefined, failLive: () => failLive, local: true });
    await h.data.ready;
    const events: SyncStatus[] = [], copies: string[] = [];
    (await h.data.rpc()).on('status', (s) => { events.push(s); copies.push(JSON.stringify(s)); });
    const first = settled(h.data);
    const res = await h.data.addSource({ text: getPhp() });
    if (res.status !== 'added') throw new Error(res.status);
    await first;
    expect(events[events.length - 1]!.error?.code).toBe('NETWORK_NETWORK');
    failLive = false;
    await h.data.sync.refresh(res.record.id);
    expect(h.data.sync.status()).toMatchObject({ phase: 'idle', mode: 'primary' });
    expect(events.map((s) => JSON.stringify(s))).toEqual(copies);
  }, 60_000);

  it('an unchanged list keeps the source primary; a sync() that throws at once aborts its writer', async () => {
    let boom = false;
    let sinks: CatalogSinks | undefined;
    const h = harness({ fault: () => undefined, onSync: (s) => {
      sinks = s;
      if (boom) throw Object.assign(new Error('threw at once'), { kind: 'parse' });
    } });
    await h.data.ready;
    const first = settled(h.data);
    const res = await h.data.addSource({ text: getPhp() });
    if (res.status !== 'added') throw new Error(res.status);
    await first;
    const src = res.record.id;
    const record = () => h.data.sources().find((r) => r.id === src)!;
    const writes = h.backend.stats.putGeneration;
    await h.data.sync.refresh(src);
    expect([record().mode, record().health, h.data.sync.status().phase]).toEqual(['primary', undefined, 'idle']);
    expect(h.backend.stats.putGeneration).toBe(writes);       // really unchanged
    const rows = h.data.section(src, 'live')!.count;
    expect(rows).toBeGreaterThan(0);

    boom = true;
    await h.data.sync.refresh(src);
    expect(h.data.sync.status()).toMatchObject({ phase: 'error', error: { code: 'NETWORK_PARSE' } });
    expect(record()).toMatchObject({ mode: 'primary', health: { liveFailures: 1 } });
    expect(() => sinks!.live!.rows([])).toThrow('aborted');
    boom = false;
    await h.data.sync.refresh(src);
    expect([record().mode, h.data.sync.status().phase, h.data.section(src, 'live')!.count]).toEqual(['primary', 'idle', rows]);
  }, 60_000);

  it('row lookups by rid; detail and archive of a row that is not in the list get an empty row', async () => {
    const asked: RowView[] = [];
    const h = harness({ fault: () => undefined, session: {
      detail: async (ref, row) => { asked.push(row); return { ref }; },
      epg: { xmltvUrls: () => [], archive: async (_ref, row) => { asked.push(row); return []; } },
    } });
    await h.data.ready;
    const first = settled(h.data);
    const res = await h.data.addSource({ text: getPhp() });
    if (res.status !== 'added') throw new Error(res.status);
    await first;
    const source = res.record.id;
    const row = await h.data.row(source, 'live', 1);
    const rid = row.ref.rid as number;
    expect(typeof rid).toBe('number');
    const rpc = await h.data.rpc();
    expect(await rpc.call('indexOf', source, 'live', [rid, String(rid), 'gone', -5])).toEqual([1, 1, -1, -1]);
    expect(await rpc.call('indexOf', 'src_none', 'live', [rid, 'x'])).toEqual([-1, -1]);
    expect([await h.data.indexOf(row.ref), await h.data.indexOf({ ...row.ref, rid: 'gone' })]).toEqual([1, -1]);
    const film = await h.data.row(source, 'movie', 0);
    const noFilm = { ...film.ref, rid: 'gone' }, noChannel = { ...row.ref, rid: 'gone' };
    await h.data.detail(film.ref);
    await h.data.detail(noFilm);
    await h.data.epg.archive(row.ref);
    await h.data.epg.archive(noChannel);
    expect(asked).toEqual([film, { ref: noFilm, name: '', ext: 0 }, row, { ref: noChannel, name: '', ext: 0 }]);
  }, 60_000);

  it('onboarding asks the account once: the first sync reuses the add-time probe answer (R6)', async () => {
    const h = harness({ fault: () => undefined });
    await h.data.ready;
    m.reset();
    const first = settled(h.data);
    const res = await h.data.addSource({ text: getPhp() });
    expect(res.status).toBe('added');
    await first;
    const actions = m.stats().requests.map((r) => r.action ?? r.cls);
    expect(actions.filter((a) => a === 'auth')).toEqual(['auth']);
    expect(actions.filter((a) => a === 'xmltv.php').length).toBeLessThanOrEqual(1);
    // A later refresh asks again (the reuse is for the first sync only).
    m.reset();
    if (res.status !== 'added') return;
    const again = settled(h.data);
    await h.data.sync.refresh(res.record.id);
    await again;
    expect(m.stats().requests.filter((r) => (r.action ?? r.cls) === 'auth').length).toBe(1);
  }, 60_000);

  it('an M3U of Xtream entries: playCfg can admit and admit answers from that panel\'s user_info (A-mock-round2 N1)', async () => {
    const h = harness({ fault: () => undefined });
    await h.data.ready;
    const first = settled(h.data);
    // A plain M3U (no get.php to upgrade from) whose entries are /x/<toggles>/live/U/P/ID URLs on the mock panel.
    const res = await h.data.addSource({ text: `${m.url}/x/maxcons=1;maxconn=1/lists/catalog.m3u?output=ts` });
    expect(res.status).toBe('added');
    if (res.status !== 'added') return;
    expect(res.record.plugin).toBe('m3u');
    await first;
    m.reset();
    const pc = await h.data.playCfg(res.record.id);
    expect(pc.plugin).toBe('m3u');
    expect(pc.canAdmit).toBe(true);
    expect(pc.account).toMatch(/^xtream:/);
    const a = await h.data.admit(res.record.id);
    expect(a).toEqual({ active: 0, max: 1 });
    expect(m.stats().requests.filter((r) => r.cls === 'player_api').map((r) => r.action)).toEqual(['auth']);
    // The answer reaches playCfg as the allowance (the controller's budget).
    expect((await h.data.playCfg(res.record.id)).maxConnections).toBe(1);
  }, 60_000);

  it('setActivity before init is kept (the first run waits); other calls before init are refused', async () => {
    const h = harness({ fault: () => undefined, before: async (rpc) => {
      await rpc.call('setActivity', { hidden: true });
      for (const p of [rpc.call('hot', 'src_x', 'live'), rpc.call('search', 'x', { kinds: ['live'], limit: 5 }), rpc.call('addSource', { text: getPhp() })]) {
        await expect(p).rejects.toMatchObject({ code: 'NOT_READY' });
      }
    } });
    await h.data.ready;
    m.reset();
    const res = await h.data.addSource({ text: getPhp() });
    expect(res.status).toBe('added');
    await new Promise((r) => setTimeout(r, 50));
    expect(h.data.sync.status().phase).toBe('paused');
    expect(m.stats().requests.map((r) => r.action ?? r.cls)).toEqual(['auth']);
    const done = settled(h.data);
    h.data.setActivity({ hidden: false });
    expect((await done).phase).toBe('idle');
    expect(h.data.section(h.data.activeSource()!, 'live')!.count).toBeGreaterThan(0);
  }, 60_000);

  it('two admits at once on an open Xtream source send one user_info', async () => {
    const h = harness({ fault: () => undefined });
    await h.data.ready;
    const first = settled(h.data);
    const res = await h.data.addSource({ text: getPhp() });
    if (res.status !== 'added') throw new Error(res.status);
    await first;
    m.reset();
    const [a, b] = await Promise.all([h.data.admit(res.record.id), h.data.admit(res.record.id)]);
    expect(a).toMatchObject({ active: 0 });
    expect(b).toEqual(a);
    expect(m.stats().requests.map((r) => r.action ?? r.cls)).toEqual(['auth']);
  }, 60_000);

  it.each(['kept-m3u', 'degraded'] as const)('two admits at once while the re-probe of a %s source is due: one probe, then one user_info', async (kind) => {
    const asks: string[] = [];
    let down = kind === 'kept-m3u';
    const fetchLike: FetchLike = async (url) => {
      const u = new URL(url);
      if (u.pathname !== '/player_api.php') return new Response('#EXTM3U\n#EXTINF:-1,One\nhttp://panel.example/live/U/P/1.ts\n', { status: 200 }) as never;
      if (down) throw new TypeError('failed to fetch');
      if (u.searchParams.get('action')) return new Response('[]', { status: 200 }) as never;
      asks.push(u.hostname);
      await new Promise((r) => setTimeout(r, 20));        // both admits are waiting by then
      return new Response(JSON.stringify({ user_info: { auth: 1, status: 'Active', max_connections: '2', active_cons: '1' }, server_info: {} }), { status: 200 }) as never;
    };
    const h = harness({ fault: () => undefined, fetch: fetchLike });
    await h.data.ready;
    const first = settled(h.data);
    const res = await h.data.addSource({ text: 'http://panel.example/get.php?username=U&password=P&type=m3u_plus&output=ts' });
    expect(res.status).toBe(kind === 'kept-m3u' ? kind : 'added');   // added: its empty live list degrades it
    await first;
    const id = h.data.activeSource()!;
    await h.data.sync.refresh(id);
    down = false;
    // A day later, on a new host over the same storage: nothing is open yet.
    const next = harness({ fault: () => undefined, fetch: fetchLike, backend: h.backend });
    next.advance(25 * 3600_000);
    await next.data.ready;
    expect((await h.data.playCfg(id)).plugin).toBe('m3u');
    asks.length = 0;
    const [a, b] = await Promise.all([next.data.admit(id), next.data.admit(id)]);
    expect(a).toEqual({ active: 1, max: 2 });
    expect(b).toEqual(a);
    expect(asks.length).toBe(2);
    expect((await next.data.playCfg(id)).plugin).toBe('xtream');
  }, 20_000);

  it('the expired account makes no list request', async () => {
    let fault: string | undefined;
    const h = harness({ fault: () => fault });
    await h.data.ready;
    const first = settled(h.data);
    const res = await h.data.addSource({ text: getPhp() });
    expect(res.status).toBe('added');
    if (res.status !== 'added') return;
    await first;
    fault = 'status=Expired';
    m.reset();
    const after = settled(h.data);
    await h.data.sync.refresh(res.record.id);
    const st = await after;
    expect(st.phase).toBe('error');
    expect(st.error?.code).toBe('ACCOUNT_INACTIVE');
    const actions = m.stats().requests.map((r) => r.action ?? r.cls);
    expect(actions).toEqual(['auth']);                     // player_api.php account check only
    expect(actions.some((a) => /get_|get\.php|xmltv/.test(a))).toBe(false);
    expect(h.data.sources().find((r) => r.id === res.record.id)!.mode).toBe('primary'); // never triggers the fallback
  }, 60_000);

  it('an expired account at add time keeps the record and downloads nothing', async () => {
    const h = harness({ fault: () => 'status=Expired' });
    await h.data.ready;
    m.reset();
    const res = await h.data.addSource({ text: getPhp() });
    expect(res.status).toBe('account-inactive');
    await new Promise((r) => setTimeout(r, 300));
    const actions = m.stats().requests.map((r) => r.action ?? r.cls);
    expect(actions).toEqual(['auth']);
    expect(h.data.sync.status().error?.code).toBe('ACCOUNT_INACTIVE');
  }, 30_000);

  it('a Stalker link on web is unavailable without any request', async () => {
    const h = harness({ fault: () => undefined });
    await h.data.ready;
    const MAC = '00:1A:79:AA:BB:CC';
    const res = await h.data.addSource({ text: `${m.url}/get.php?username=${MAC}&password=live.php?mac=${MAC}&stream=1&extension=ts&type=m3u_plus` });
    expect(res.status).toBe('unavailable');
    expect(h.urls).toEqual([]);
  });

  it.each([false, true])('addSource answers every field, with the UI descriptor object itself (local port: %s)', async (local) => {
    let fault: string | undefined;
    const h = harness({ fault: () => fault, local });
    await h.data.ready;
    const text = getPhp();
    expect(await h.data.addSource({ text: 'nothing' })).toEqual({ status: 'no-match' });

    const mac = '00:1A:79:AA:BB:CC';
    const stalker = await h.data.addSource({ text: `${m.url}/get.php?username=${mac}&password=live.php?mac=${mac}&stream=1&extension=ts&type=m3u_plus` });
    if (stalker.status !== 'unavailable') throw new Error(stalker.status);
    expect(stalker.detection.available).toBe(false);
    expect(stalker.detection.descriptor).toBe(stalkerDescriptor);
    expect(typeof stalker.detection.descriptor.detect).toBe('function');

    fault = 'auth=0';
    const rejected = await h.data.addSource({ text });
    if (rejected.status !== 'auth-rejected') throw new Error(rejected.status);
    expect(rejected.keepAsM3u).toEqual({ text });
    expect(rejected.detection.detection.cfg).toMatchObject({ user: USER, pass: PASS });
    expect(rejected.detection.descriptor).toBe(xtreamSource);

    fault = undefined;
    const first = settled(h.data);
    const added = await h.data.addSource({ text });
    if (added.status !== 'added') throw new Error(added.status);
    expect(Object.keys(added).sort()).toEqual(['account', 'detection', 'record', 'status', 'upgraded']);
    expect(added.account!.status).toBe('active');
    expect(added.record).toMatchObject({ id: h.data.activeSource(), plugin: 'xtream', mode: 'primary', fallback: { plugin: 'm3u' } });
    expect(Object.keys(added.detection).sort()).toEqual(Object.keys(rejected.detection).sort());
    expect(added.detection.descriptor).toBe(xtreamSource);
    await first;
  }, 60_000);

  it('sync.status() keeps its identity between changes (useSyncExternalStore snapshot)', async () => {
    const h = harness({ fault: () => undefined });
    await h.data.ready;
    expect(h.data.sync.status()).toBe(h.data.sync.status());
    await h.data.addSource({ text: getPhp() });
    await settled(h.data);
    const a = h.data.sync.status();
    expect(a.source).toBe(h.data.activeSource());
    expect(h.data.sync.status()).toBe(a);
  });
});

// ── connection round 4: playCfg and admit match the committed rows (C5) ───────────────────────────────────────────
describe('an M3U of Xtream entries whose list changes', () => {
  const tv = (host: string, user = 'U', id = 10) => `#EXTINF:-1 group-title="TV",News ${id}\nhttp://${host}/live/${user}/P/${id}.ts\n`;
  const film = (host: string, user = 'U') => `#EXTINF:-1 group-title="VOD",Film (2020)\nhttp://${host}/movie/${user}/P/10.mkv\n`;
  interface Gate { wait: Promise<void>; open(): void }
  const gate = (): Gate => { let open!: () => void; const wait = new Promise<void>((r) => { open = r; }); return { wait, open }; };
  const until = async (ok: () => boolean): Promise<void> => {
    for (let n = 0; n < 400 && !ok(); n++) await new Promise((r) => setTimeout(r, 5));
    expect(ok()).toBe(true);
  };

  /** A host on a fake list and fake panels: `x` holds the list text, the gates and what was asked. */
  async function open(first: string) {
    const x = {
      list: first, lists: 0, listGate: undefined as Gate | undefined, putGate: undefined as Gate | undefined, syncGate: undefined as Gate | undefined,
      puts: 0, syncWrites: 0,
      asks: [] as string[],
      /** Panel answer (max_connections) per host, with an optional gate per request. */
      max: {} as Record<string, number>, panelGate: undefined as Gate | undefined,
      /** Holds the load of the Xtream plugin (an account session being opened). */
      loadGate: undefined as Gate | undefined, loads: 0,
    };
    const backend = createMemoryBackend();
    const put = backend.putGeneration.bind(backend);
    backend.putGeneration = async (...a) => { x.puts++; if (x.putGate) await x.putGate.wait; return put(...a); };
    const kvSet = backend.kv.set.bind(backend.kv);
    backend.kv.set = async (k, v) => { if (k === 'app:sync') { x.syncWrites++; if (x.syncGate) await x.syncGate.wait; } return kvSet(k, v); };
    const fetchLike: FetchLike = async (url) => {
      const u = new URL(url);
      if (u.pathname !== '/player_api.php') {
        x.lists++;
        const text = x.list;
        if (x.listGate) await x.listGate.wait;
        return new Response(text, { status: 200 }) as never;
      }
      x.asks.push(`${u.hostname}|${u.searchParams.get('username')}`);
      const g = x.panelGate;
      if (g) await g.wait;
      const max = x.max[u.hostname] ?? 1;
      return new Response(JSON.stringify({ user_info: { auth: 1, status: 'Active', max_connections: String(max), active_cons: '0' }, server_info: {} }), { status: 200 }) as never;
    };
    const h = harness({
      fault: () => undefined, backend, fetch: fetchLike,
      beforeLoad: async (plugin) => { if (plugin === 'xtream' && x.loadGate) { x.loads++; await x.loadGate.wait; } },
    });
    await h.data.ready;
    const done = settled(h.data);
    const res = await h.data.addSource({ text: 'http://lists.example/tv.m3u' });
    if (res.status !== 'added') throw new Error(res.status);
    await done;
    const id = res.record.id;
    /** The live URL shape of the playCfg of now: `host|user` and the template ids in order, as the resolver reads them. */
    const cfg = async () => {
      const pc = await h.data.playCfg(id);
      const t = pc.cfg.templates as { id: number; base?: string; pattern: string; pair?: { u: string } }[];
      return { patterns: t.map((y) => `${y.id}:${y.pattern}`).join(' '), user: t.find((y) => y.pair)?.pair?.u, account: pc.account, max: pc.maxConnections };
    };
    return { x, h, id, cfg, backend };
  }

  it('a slow commit: playCfg keeps the old templates until the rows are swapped, then answers the new ones', async () => {
    const { x, h, id, cfg } = await open(`#EXTM3U\n${tv('p1.example')}${film('p1.example')}`);
    const before = await cfg();
    x.list = `#EXTM3U\n${film('p1.example')}${tv('p1.example')}`;
    x.putGate = gate();
    const puts = x.puts;
    const run = h.data.sync.refresh(id);
    await until(() => x.puts > puts);                     // the new templates are saved, their rows are not
    expect(await cfg()).toEqual(before);
    x.putGate.open();
    x.putGate = undefined;
    await run;
    const after = await cfg();
    expect(after.patterns).not.toBe(before.patterns);
    expect(after.patterns.split(' ').length).toBe(2);
  }, 20_000);

  it('a failed commit keeps the old templates; the next good one brings the new ones', async () => {
    const { x, h, id, cfg, backend } = await open(`#EXTM3U\n${tv('p1.example')}${film('p1.example')}`);
    const before = await cfg();
    x.list = `#EXTM3U\n${film('p1.example')}${tv('p1.example')}`;
    backend.inject('putGeneration', new Error('disk full'));
    await h.data.sync.refresh(id);
    expect(h.data.sync.status().phase).toBe('error');
    expect(await cfg()).toEqual(before);
    await h.data.sync.refresh(id);
    expect((await cfg()).patterns).not.toBe(before.patterns);
  }, 20_000);

  it('a failed read of the saved templates is retried by the next call', async () => {
    const { h, id, backend } = await open(`#EXTM3U\n${tv('p1.example')}`);
    const again = harness({ fault: () => undefined, backend });  // a new host on the same storage: nothing in memory
    await again.data.ready;
    const get = backend.secrets.get.bind(backend.secrets);
    let fail = true;
    backend.secrets.get = async (k) => { if (fail && k.endsWith(':templates')) { fail = false; throw new Error('read'); } return get(k); };
    await expect(again.data.playCfg(id)).rejects.toBeTruthy();
    expect((await again.data.playCfg(id)).cfg.templates).toEqual((await h.data.playCfg(id)).cfg.templates);
  }, 20_000);

  it('new credentials: admit asks the new panel; a late answer of the old one changes nothing', async () => {
    const { x, h, id, cfg } = await open(`#EXTM3U\n${tv('p1.example', 'OLD')}`);
    x.max = { 'p1.example': 5, 'p2.example': 2 };
    x.panelGate = gate();
    const old = x.panelGate;
    const late = h.data.admit(id);
    await until(() => x.asks.length === 1);
    x.panelGate = undefined;
    x.list = `#EXTM3U\n${tv('p2.example', 'NEW')}`;
    await h.data.sync.refresh(id);
    expect(await h.data.admit(id)).toEqual({ active: 0, max: 2 });
    expect(x.asks).toEqual(['p1.example|OLD', 'p2.example|NEW']);
    const now = await cfg();
    expect(now).toMatchObject({ user: 'NEW', max: 2 });
    old.open();
    expect(await late).toBeUndefined();
    expect(await cfg()).toEqual(now);
    expect(await h.data.admit(id)).toEqual({ active: 0, max: 2 });
    expect(x.asks.length).toBe(3);
  }, 20_000);

  it('new credentials drop the old allowance, and a late check never ends the sharing of a newer one', async () => {
    const { x, h, id, cfg } = await open(`#EXTM3U\n${tv('p1.example', 'OLD')}`);
    x.max = { 'p1.example': 5, 'p2.example': 2 };
    expect(await h.data.admit(id)).toEqual({ active: 0, max: 5 });
    expect((await cfg()).max).toBe(5);
    const old = gate();
    x.panelGate = old;
    const late = h.data.admit(id);
    await until(() => x.asks.length === 2);
    x.panelGate = undefined;
    x.list = `#EXTM3U\n${tv('p2.example', 'NEW')}`;
    await h.data.sync.refresh(id);
    expect((await cfg()).max).toBeUndefined();
    const fresh = gate();
    x.panelGate = fresh;
    const a = h.data.admit(id);
    await until(() => x.asks.length === 3);
    old.open();
    expect(await late).toBeUndefined();
    const b = h.data.admit(id);                           // still shares the newer check
    await new Promise((r) => setTimeout(r, 20));
    fresh.open();
    expect(await a).toEqual({ active: 0, max: 2 });
    expect(await b).toEqual({ active: 0, max: 2 });
    expect(x.asks.length).toBe(3);
  }, 20_000);

  it('new credentials while the old panel session is still being opened: only the new panel is asked', async () => {
    const { x, h, id } = await open(`#EXTM3U\n${tv('p1.example', 'OLD')}`);
    x.max = { 'p1.example': 5, 'p2.example': 2 };
    x.loadGate = gate();
    const late = h.data.admit(id);
    await until(() => x.loads === 1);
    x.list = `#EXTM3U\n${tv('p2.example', 'NEW')}`;
    await h.data.sync.refresh(id);
    const now = h.data.admit(id);
    await new Promise((r) => setTimeout(r, 20));
    x.loadGate.open();
    expect(await now).toEqual({ active: 0, max: 2 });
    expect(await late).toBeUndefined();
    expect(x.asks).toEqual(['p2.example|NEW']);
  }, 20_000);

  it('an unchanged refresh, or one with other channels of the same account, keeps the panel session', async () => {
    const { x, h, id, cfg } = await open(`#EXTM3U\n${tv('p1.example')}`);
    x.max = { 'p1.example': 3 };
    const g = gate();
    x.panelGate = g;
    const a = h.data.admit(id);
    await until(() => x.asks.length === 1);
    await h.data.sync.refresh(id);
    x.list = `#EXTM3U\n${tv('p1.example')}${tv('p1.example', 'U', 11)}`;
    await h.data.sync.refresh(id);
    g.open();
    expect(await a).toEqual({ active: 0, max: 3 });        // the answer is still this account's
    expect((await cfg()).max).toBe(3);
    expect(x.asks).toEqual(['p1.example|U']);
  }, 20_000);

  it('the host has no limit of its own: an answer after 2.5 s still comes, with the allowance', async () => {
    const { x, h, id, cfg } = await open(`#EXTM3U\n${tv('p1.example')}`);
    x.max = { 'p1.example': 3 };
    x.panelGate = gate();
    const late = h.data.admit(id);
    const answered = await Promise.race([late.then(() => true), new Promise((r) => setTimeout(() => r(false), 2_600))]);
    expect(answered).toBe(false);
    x.panelGate.open();
    expect(await late).toEqual({ active: 0, max: 3 });
    expect((await cfg()).max).toBe(3);
    expect(x.asks).toEqual(['p1.example|U']);
  }, 20_000);

  it('two admits at once send one user_info', async () => {
    const { x, h, id } = await open(`#EXTM3U\n${tv('p1.example')}`);
    x.panelGate = gate();
    const both = Promise.all([h.data.admit(id), h.data.admit(id)]);
    await until(() => x.asks.length === 1);
    await new Promise((r) => setTimeout(r, 20));
    x.panelGate.open();
    expect(await both).toEqual([{ active: 0, max: 1 }, { active: 0, max: 1 }]);
    expect(x.asks).toEqual(['p1.example|U']);
  }, 20_000);

  it('a list without templates keeps the saved ones', async () => {
    const { x, h, id, cfg } = await open(`#EXTM3U\n${tv('p1.example')}`);
    const before = await cfg();
    x.list = '#EXTM3U\n#EXTINF:-1 group-title="TV",Plain\nhttp://cdn.example/a/index.m3u8\n';
    await h.data.sync.refresh(id);
    expect(await cfg()).toEqual(before);
  }, 20_000);

  it('a session that a concurrent playCfg opened during the sync gets the new templates too', async () => {
    const first = await open(`#EXTM3U\n${tv('p1.example')}${film('p1.example')}`);
    const { x, id, backend } = first;
    const before = await first.cfg();
    x.list = `#EXTM3U\n${film('p1.example')}${tv('p1.example')}`;
    const list = gate();
    const again = harness({ fault: () => undefined, backend, fetch: async () => { const t = x.list; await list.wait; return new Response(t, { status: 200 }) as never; } });
    await again.data.ready;
    // playCfg and the sync both open a session: playCfg's arrives later and replaces the one the sync works with.
    const slow = gate();
    let held = false;
    const get = backend.secrets.get.bind(backend.secrets);
    backend.secrets.get = async (k) => { if (!held) { held = true; await slow.wait; } return get(k); };
    const p = again.data.playCfg(id);
    await until(() => held);
    const run = again.data.sync.refresh(id);
    await until(() => again.data.sync.status().phase === 'live');
    await new Promise((r) => setTimeout(r, 20));
    slow.open();
    const patterns = (pc: { cfg: Record<string, unknown> }) => (pc.cfg.templates as { id: number; pattern: string }[]).map((y) => `${y.id}:${y.pattern}`).join(' ');
    expect(patterns(await p)).toBe(before.patterns);
    list.open();
    await run;
    expect(patterns(await again.data.playCfg(id))).not.toBe(before.patterns);
  }, 20_000);

  it('the new rows reach the UI before the sync record is written, once per kind', async () => {
    const { x, h, id } = await open(`#EXTM3U\n${tv('p1.example')}`);
    const hot: string[] = [];
    (await h.data.rpc()).on('hot', (e) => { hot.push(`${e.kind}:${e.rev}`); });
    x.list = `#EXTM3U\n${tv('p1.example')}${tv('p1.example', 'U', 11)}`;
    x.syncGate = gate();
    const writes = x.syncWrites;
    const run = h.data.sync.refresh(id);
    await until(() => x.syncWrites > writes);
    await until(() => hot.length > 0);
    expect(hot.filter((e) => e === 'live:0').length).toBe(1);
    expect(h.data.section(id, 'live')!.count).toBe(2);
    x.syncGate.open();
    x.syncGate = undefined;
    await run;
    expect(hot.filter((e) => e === 'live:0').length).toBe(1);
  }, 20_000);

  it('no hot event after a live sync that switched the source to degraded mode', async () => {
    let fault: string | undefined;
    const h = harness({ fault: () => fault });
    await h.data.ready;
    const first = settled(h.data);
    const res = await h.data.addSource({ text: getPhp() });
    if (res.status !== 'added') throw new Error(res.status);
    await first;
    const liveRows: number[] = [];
    (await h.data.rpc()).on('hot', (e) => { if (e.kind === 'live') liveRows.push(e.meta.count); });
    fault = 'empty=live';                                  // committed with 0 rows, then the mode switches
    const deg = settled(h.data);
    await h.data.sync.refresh(res.record.id);
    expect((await deg).mode).toBe('degraded');
    expect(liveRows.length).toBeGreaterThan(0);            // the M3U run's rows
    expect(liveRows.every((n) => n > 0)).toBe(true);
  }, 60_000);
});
