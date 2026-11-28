/// <reference types="node" />
// End-to-end data path against the local mock (DESIGN §2.3, §2.7, §3, §7.3): the in-thread DataClient (the no-worker
// fallback wiring: local port pair, blocking first sync, streaming JSON from the first byte) over the real data host,
// real source plugins, real catalog store (./memory), real fetch.
// - fallback identity: favorite in Xtream mode → bulk live list empty → degraded (M3U, same SourceId) → favorite
//   resolves → re-probe after 24 h → primary again → favorite still resolves;
// - an expired account makes no list request; onboarding sends one user_info (the first sync reuses the probe's);
// - secrets never reach a snapshot chunk, the kv store or the diagnostics log.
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
import type { AppPluginsWorker, BuildTarget, FetchLike, ItemKey, SourceDescriptor, SourcePlugin } from '@tuo/source-core';
// @ts-ignore untyped .mjs test helper (tests/iptv-mock)
import { startMock } from '../../../../../tests/iptv-mock/server.mjs';
import { createDataClient, type AppDataClient } from './client';
import { MessageChannel, type MessagePort } from 'node:worker_threads';
import { createRpcClient, type PortLike } from './rpc';
import { createDataHost } from './worker-main';
import type { SyncStatus } from '../contracts';

interface Mock { url: string; stats(): { requests: { cls: string; action?: string }[] }; reset(): void; close(): Promise<void> }
let m: Mock;
beforeAll(async () => { m = await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: false }) as Mock; });
afterAll(async () => { await m.close(); });

const TARGET: BuildTarget = { id: 'web', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'desktop' };
const USER = 'u1', PASS = 'p@ss/1';

function harness(o: { fault: () => string | undefined; failLive?: () => boolean }) {
  // failLive: the Xtream session's live sync rejects (injected failure, e.g. the network dropped mid-list).
  const xt = xtreamSource as SourcePlugin;
  const xtream: SourcePlugin = !o.failLive ? xt : Object.assign(Object.create(xt) as SourcePlugin, {
    open(cfg: object, ctx: Parameters<SourcePlugin['open']>[1]) {
      const real = xt.open(cfg, ctx);
      const sess = Object.create(real) as typeof real;
      sess.sync = (kinds, sinks, opts) => (o.failLive!() && kinds.indexOf('live') >= 0
        ? Promise.reject(Object.assign(new Error('injected live sync failure'), { kind: 'network' }))
        : real.sync(kinds, sinks, opts));
      return sess;
    },
  });
  const roots: Record<string, SourcePlugin> = { m3u: m3uSource as SourcePlugin, xtream };
  const plugins: AppPluginsWorker = { target: TARGET, loadSource: (id) => (roots[id] ? Promise.resolve(roots[id]!) : Promise.reject(new Error('not in build'))) };
  const backend = createMemoryBackend();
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
    openBackend: () => Promise.resolve(backend), memoryBackend: () => createMemoryBackend(), fetch: fetchLike,
    loadEpgAddon: () => Promise.resolve({ ingestXmltv, pickGunzip }), thread: 'ui', now: () => clock,
    routerPolicy: { minSpacingMs: 0 },
  });
  // A real MessageChannel: every message is structured-cloned exactly as across a Worker boundary.
  const ch = new MessageChannel();
  channels.push(ch);
  const ui = nodePort(ch.port1), side = nodePort(ch.port2);
  host.serve(side);
  const data = createDataClient({ boot: Promise.resolve({ port: ui, rpc: createRpcClient(ui), thread: 'ui' }), prefs: memPrefs(), now: () => clock });
  return { data, backend, host, urls, advance(ms: number) { clock += ms; } };
}

const channels: MessageChannel[] = [];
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
