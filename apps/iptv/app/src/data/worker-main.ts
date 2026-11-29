// Data host: the worker side of the DataClient (DESIGN §2.7). Owns the catalog store (./idb, else ./memory), the
// SourceRecord wiring (source-core addSource/resolveSourceRecord with backend.secrets), the sync scheduler, the
// HttpRouter over fetch per BuildTarget and the lazily loaded EPG addon. UI-agnostic and Metro-safe: every host API
// (fetch, timers, IDB, importScripts) comes in through `HostDeps`, so the same module runs in the data worker, on the
// UI thread in the no-worker fallback, and in Node tests.
import {
  addSource as coreAddSource, createAccountMeter, createHttpRouter, createRedactingLogger, hostKeyOf, ingestLimitsFor, isInactiveStatus,
  accountIdentity, loadActiveCfg, noteLiveSync, reprobeSourceRecord, resolveSourceRecord, wipeSourceSecrets,
  type AccountInfo, type AccountMeter, type AppPluginsWorker, type EpgProgram, type FetchLike, type ItemRef, type Logger,
  type MediaKind, type RouterPolicy, type SourceDeps, type SourceDescriptor, type SourceId, type SourceRecord, type SyncSession, type UrlTemplate,
} from '@tuo/source-core';
import {
  createCatalogStore, migrateUser, openBackendWithFallback, type Backend, type CatalogStoreExt, type EpgWindow, type UserRecord,
} from '@tuo/catalog-store';
import type { GunzipLike, IngestXmltvOptions, IngestXmltvResult } from '@tuo/epg-xmltv';
import type { SyncStatus } from '../contracts';
import type { HostImpl, PortLike, UserOp } from './rpc';
import { plain, serveRpc } from './rpc';
import { ShortEpgThrottle, SyncScheduler, type StepResult } from './scheduler';

/** What epg-addon.js exposes (global `TuoEpgAddon`): epg-xmltv + its ./gunzip, loaded on the first EPG ingest. */
export interface EpgAddon {
  ingestXmltv(body: import('@tuo/source-core').ByteReaderLike, sink: Parameters<typeof import('@tuo/epg-xmltv').ingestXmltv>[1],
    o: IngestXmltvOptions): Promise<IngestXmltvResult>;
  pickGunzip(): Promise<GunzipLike>;
}

export interface HostDeps {
  plugins: AppPluginsWorker;
  /** Every descriptor of the build (including ones whose root entry is not in it, e.g. the Stalker descriptor on web/TV). */
  descriptors: readonly SourceDescriptor[];
  /** Root entries this thread can load (the `inBuild` set of detectInput). */
  inBuild: ReadonlySet<string>;
  /** Primary backend (IDB); failing → ./memory with a banner. */
  openBackend(): Promise<Backend>;
  memoryBackend(): Backend;
  fetch: FetchLike;
  loadEpgAddon(): Promise<EpgAddon>;
  thread: 'worker' | 'ui';
  now?(): number;
  setTimeout?(fn: () => void, ms: number): unknown;
  clearTimeout?(h: unknown): void;
  /** Router timing policy (tests shorten the 250 ms spacing). */
  routerPolicy?: Partial<RouterPolicy>;
}

interface Live {
  active: { plugin: string; mode: 'primary' | 'degraded'; secretsKey: string };
  session: SyncSession;
  cfg: Record<string, unknown>;
  account?: AccountInfo;
  /** An M3U whose entries are Xtream stream URLs: that panel's session (player_api user_info for the account check). */
  panel?: Promise<SyncSession | undefined>;
  /** The M3U entries' templates of the committed rows: read once, replaced by a sync only after its commit. */
  templates?: Promise<unknown>;
}

/** The Xtream account behind an M3U's entries: the first template with a credential pair (the same one accountIdentity
 *  keys the budget on). Its base is the entry URL before `/live/` (or before `/u/p/id`), where player_api.php answers. */
export function xtreamOfTemplates(templates: unknown): { base: string; user: string; pass: string } | undefined {
  const list = Array.isArray(templates) ? (templates as { base?: unknown; pair?: { u?: unknown; p?: unknown } }[]) : [];
  const t = list.find((x) => x && typeof x.base === 'string' && x.base && x.pair && typeof x.pair.u === 'string' && typeof x.pair.p === 'string');
  return t ? { base: t.base as string, user: t.pair!.u as string, pass: t.pair!.p as string } : undefined;
}

const KINDS: readonly MediaKind[] = ['live', 'movie', 'series'];
const SOURCES_KEY = 'app:sources';
const SYNC_KEY = 'app:sync';
const LOG_MAX = 300;
/** Cap of the best-effort account check before a cold tune (ARVIO #867: no answer in 2.5 s = go ahead). */
export const ADMIT_TIMEOUT_MS = 2500;
/** The first sync after an add reuses the add-time account answer (the probe's user_info) when it is this fresh. */
export const PROBE_ACCOUNT_REUSE_MS = 30_000;

function never(): { signal: import('@tuo/source-core').AbortSignalLike; abort(): void } {
  let aborted = false;
  const ls: (() => void)[] = [];
  const signal = {
    get aborted() { return aborted; },
    addEventListener(_t: 'abort', cb: () => void) { ls.push(cb); },
    removeEventListener(_t: 'abort', cb: () => void) { const i = ls.indexOf(cb); if (i >= 0) ls.splice(i, 1); },
  };
  return { signal, abort() { if (!aborted) { aborted = true; ls.splice(0).forEach((cb) => cb()); } } };
}

export interface DataHost {
  impl: HostImpl;
  /** Attaches the host to a port; returns the event emitter in use. */
  serve(port: PortLike): void;
  scheduler: SyncScheduler;
}

/** Builds the host. Nothing touches the network or storage until `init()` is called over RPC. */
export function createDataHost(deps: HostDeps): DataHost {
  const now = deps.now ?? (() => Date.now());
  const setT = deps.setTimeout ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearT = deps.clearTimeout ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  let target = deps.plugins.target;
  const inThread = deps.thread === 'ui';
  // No-worker fallback (§2.7 a): never JSON.parse a list on the UI thread; the streaming parser runs from the first byte.
  const limitsFor = (t: typeof target) => { const b = ingestLimitsFor(t); return inThread ? Object.assign({}, b, { jsonParseMaxBytes: 0 }) : b; };
  let limits = limitsFor(target);

  let emit: <E extends keyof import('./rpc').HostEvents>(e: E, v: import('./rpc').HostEvents[E]) => void = () => undefined;
  const logLines: string[] = [];
  const secretValues = new Set<string>();
  const sink: Logger = {
    debug: () => undefined,
    info: (...a: unknown[]) => push('info', a),
    warn: (...a: unknown[]) => push('warn', a),
    error: (...a: unknown[]) => push('error', a),
  };
  function push(level: string, a: unknown[]): void {
    let line: string;
    try { line = `${level} ${a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}`; } catch (_e) { line = `${level} (unserializable)`; }
    logLines.push(line);
    if (logLines.length > LOG_MAX) logLines.shift();
  }
  // Every log line goes through redactUrl/redactHeaders plus the secret values the host has seen (§5.7).
  const log = createRedactingLogger(sink, () => Array.from(secretValues));

  let backend: Backend | undefined;
  let store: CatalogStoreExt<object> | undefined;
  let records: SourceRecord[] = [];
  let active: SourceId | undefined;
  let syncInfo: Record<SourceId, { lists?: number; epg?: number }> = {};
  const status: Record<SourceId, SyncStatus> = {};
  const live = new Map<SourceId, Live>();
  const meters = new Map<string, AccountMeter>();
  const accountHost = new Map<SourceId, string>();
  const throttle = new ShortEpgThrottle(now);
  const shortCache = new Map<string, EpgProgram[]>();
  const archiveCache = new Map<string, EpgProgram[]>();
  const epgPrefs = new Map<SourceId, import('./rpc').EpgPrefs>();
  /** In-flight account checks (`admit`): concurrent callers share one request. */
  const admitting = new Map<SourceId, Promise<import('./rpc').AdmitAnswer | undefined>>();
  /** In-flight user_info requests per source (sync account step and `admit` share one: R6). */
  const accountReq = new Map<SourceId, Promise<AccountInfo>>();
  /** The account answer of the add-time probe, for the first sync's account step (no second user_info at onboarding). */
  const probeAccount = new Map<SourceId, { info: AccountInfo; at: number }>();
  let addon: Promise<EpgAddon> | undefined;
  let initDone: Promise<import('./rpc').InitResult> | undefined;
  const warnings: string[] = [];

  let routerImpl: ReturnType<typeof createHttpRouter> | undefined;
  const makeRouter = (pageProtocol?: string): ReturnType<typeof createHttpRouter> =>
    createHttpRouter({ fetch: deps.fetch, canSetForbiddenHeaders: target.canSetForbiddenHeaders, corsApplies: target.corsApplies }, {
      paused: () => scheduler.paused(),
      meterFor: (host) => meters.get(host),
      ...(deps.routerPolicy ? { policy: deps.routerPolicy } : {}),
      ...(pageProtocol ? { pageProtocol } : {}),
    });
  // Created in init() (it needs the page protocol for the mixed-content classification, §2.4).
  const router: import('@tuo/source-core').HttpRouterExt = {
    for: (url) => need(routerImpl).for(url),
    resume: () => { if (routerImpl) routerImpl.resume(); },
    hosts: () => (routerImpl ? routerImpl.hosts() : []),
  };

  const sdeps = (): SourceDeps => ({
    descriptors: deps.descriptors, loadPlugin: (id) => deps.plugins.loadSource(id), target, http: router,
    secrets: secretsStore(), log, now, inBuild: deps.inBuild,
  });
  function secretsStore(): SourceDeps['secrets'] {
    const b = need(backend);
    return {
      get: async (k) => { const v = await b.secrets.get(k); if (v) learnSecrets(v); return v; },
      set: async (k, v) => { learnSecrets(v); await b.secrets.set(k, v); },
      del: (k) => b.secrets.del(k),
    };
  }
  /** Collects secret string values (credential record JSON) so the logger can mask them. */
  function learnSecrets(raw: string): void {
    try {
      const walk = (v: unknown): void => {
        if (typeof v === 'string') { if (v.length >= 3) secretValues.add(v); return; }
        if (v && typeof v === 'object') for (const x of Object.values(v as Record<string, unknown>)) walk(x);
      };
      walk(JSON.parse(raw));
    } catch (_e) { if (raw.length >= 3) secretValues.add(raw); }
  }

  function need<T>(v: T | undefined): T {
    if (v === undefined) throw Object.assign(new Error('data host not initialised'), { code: 'NOT_READY' });
    return v;
  }
  const rec = (id: SourceId): SourceRecord => {
    const r = records.find((x) => x.id === id);
    if (!r) throw Object.assign(new Error('unknown source'), { code: 'UNKNOWN_SOURCE' });
    return r;
  };
  async function saveRecords(): Promise<void> {
    await need(backend).kv.set(SOURCES_KEY, { list: records, active });
    emit('sources', active === undefined ? { list: records.slice() } : { list: records.slice(), active });
  }
  async function saveSync(): Promise<void> { await need(backend).kv.set(SYNC_KEY, syncInfo); }

  function setStatus(source: SourceId, patch: Partial<SyncStatus>): void {
    const cur = status[source] ?? { source, phase: 'idle' };
    const next: SyncStatus = Object.assign({}, cur, patch, { source });
    const last = syncInfo[source];
    if (last) next.lastSync = { ...(last.lists !== undefined ? { live: last.lists, movie: last.lists, series: last.lists } : {}), ...(last.epg !== undefined ? { epg: last.epg } : {}) };
    const r = records.find((x) => x.id === source);
    if (r) next.mode = r.mode;
    status[source] = next;
    emit('status', next);
  }

  function meterOf(source: SourceId, base: string, maxConnections?: number): void {
    const host = hostKeyOf(base);
    accountHost.set(source, host);
    const m = meters.get(host) ?? createAccountMeter(maxConnections);
    m.setMaxConnections(maxConnections);
    meters.set(host, m);
  }

  /** The session of the record's current mode. `recheck` (start of a sync run): re-resolve the record, so a due re-probe
   *  (kept-M3U upgrade, or the primary of a degraded record, ≤ 1 per 24 h) runs before the account check. */
  async function openSession(source: SourceId, recheck = false): Promise<Live> {
    const cur = live.get(source);
    const r0 = rec(source);
    const d = sdeps();
    const same = (x: Live): boolean => x.active.mode === r0.mode && x.active.plugin === (r0.mode === 'degraded' && r0.fallback ? r0.fallback.plugin : r0.plugin);
    if (cur && same(cur) && !recheck) return cur;
    let r = r0;
    let a = await resolveSourceRecord(r, d);
    if (cur && same(cur) && !a.reprobeDue) return cur;
    if (cur) { cur.session.dispose(); live.delete(source); }
    if (a.reprobeDue) {
      const rp = await reprobeSourceRecord(r, d);
      if (rp.record !== r) { replaceRecord(rp.record); await saveRecords(); r = rp.record; a = await resolveSourceRecord(r, d); }
    }
    const cfg = (await loadActiveCfg(a, d)) as Record<string, unknown>;
    const plugin = await deps.plugins.loadSource(a.plugin);
    const ctx = { http: router, signal: never().signal, log, target, now };
    const l: Live = { active: { plugin: a.plugin, mode: a.mode, secretsKey: a.secretsKey }, session: plugin.open(cfg, ctx), cfg };
    const base = typeof cfg.base === 'string' ? cfg.base : typeof cfg.url === 'string' ? cfg.url : undefined;
    if (base) meterOf(source, base);
    live.set(source, l);
    return l;
  }
  /** The M3U entries' templates with their pair (credential record), as playCfg hands them to the resolver. */
  function templatesOf(l: Live): Promise<unknown> {
    if (!l.templates) {
      const p = (async (): Promise<unknown> => {
        const t = await need(backend).secrets.get(`${l.active.secretsKey}:templates`);
        if (!t) return undefined;
        try { return JSON.parse(t) as unknown; } catch (_e) { return undefined; }
      })();
      l.templates = p;
      p.catch(() => { if (l.templates === p) l.templates = undefined; }); // a failed read is retried by the next call
    }
    return l.templates;
  }
  /** The open sessions on `l`'s catalog: `l`, and one a concurrent openSession may have put in its place. */
  function sharing(source: SourceId, l: Live): Live[] {
    const cur = live.get(source);
    return cur && cur !== l && cur.active.secretsKey === l.active.secretsKey ? [l, cur] : [l];
  }
  /** The session that answers user_info for the source: its own (Xtream), or for an M3U of Xtream entries the Xtream
   *  plugin opened on that panel (the documented player_api.php; ARVIO #866 resolveXtreamCredentials), else none. */
  function accountSessionOf(l: Live): Promise<SyncSession | undefined> {
    if (l.session.account) return Promise.resolve(l.session);
    if (l.active.plugin !== 'm3u' || !deps.inBuild.has('xtream')) return Promise.resolve(undefined);
    if (!l.panel) {
      l.panel = (async () => {
        const x = xtreamOfTemplates(await templatesOf(l));
        if (!x) return undefined;
        const plugin = await deps.plugins.loadSource('xtream');
        const s = plugin.open(x, { http: router, signal: never().signal, log, target, now });
        return s.account ? s : undefined;
      })();
      // No templates yet (first sync still running): look again next time.
      const p = l.panel;
      p.then((v) => { if (!v && l.panel === p) l.panel = undefined; }, () => { if (l.panel === p) l.panel = undefined; });
    }
    return l.panel;
  }
  /** One user_info request in flight per source: concurrent callers share it. */
  function accountOf(source: SourceId, l: Live, session: SyncSession = l.session): Promise<AccountInfo> {
    let p = accountReq.get(source);
    if (p) return p;
    p = session.account!(never().signal);
    accountReq.set(source, p);
    const drop = (): void => { if (accountReq.get(source) === p) accountReq.delete(source); };
    p.then(drop, drop);
    return p;
  }
  function replaceRecord(next: SourceRecord): void {
    records = records.map((x) => (x.id === next.id ? next : x));
  }

  function postHot(source: SourceId, kinds: readonly MediaKind[]): void {
    const s = need(store);
    for (const k of kinds) {
      const x = s.exportHot(source, k);
      if (x) emit('hot', x);
    }
  }
  function partialOf(source: SourceId): SyncStatus['partial'] | undefined {
    const m = need(store).snapshot(source)?.manifest;
    if (!m) return undefined;
    const out: NonNullable<SyncStatus['partial']> = {};
    let any = false;
    for (const k of KINDS) { const p = m.sections[k]?.partial; if (p) { out[k] = p; any = true; } }
    return any ? out : undefined;
  }

  /** Runs one sync of `kinds` into a store writer; credential pairs of templates go to the credential record. */
  async function syncKinds(source: SourceId, l: Live, kinds: readonly MediaKind[]): Promise<number> {
    const s = need(store);
    const pairs: { u: string; p: string }[] = [];
    if (typeof l.cfg.user === 'string' && typeof l.cfg.pass === 'string') pairs.push({ u: l.cfg.user, p: l.cfg.pass });
    const w = s.writer(source, kinds, { pairs });
    const ac = never();
    let reports;
    try {
      reports = await l.session.sync(kinds, w, { signal: ac.signal, paused: () => scheduler.paused(), limits });
    } catch (e) { w.abort(); throw e; }
    const templates: UrlTemplate[] = [];
    for (const rp of reports) if (rp.templates) templates.push(...rp.templates);
    let old: unknown;
    if (templates.length) {
      // The old templates stay in memory until their rows are replaced (or for good when the commit fails).
      for (const x of sharing(source, l)) await templatesOf(x);
      old = await templatesOf(l);
      w.templates(templates);
      // The pair moves to the credential record; the persisted template is stripped (§2.1 UrlTemplate).
      await secretsStore().set(`${l.active.secretsKey}:templates`, JSON.stringify(templates));
    }
    // Sources apply the admission caps themselves and report them; the manifest must carry them (§2.8 typed message).
    for (const rp of reports) if (rp.capped) w.capped(rp.kind, rp.capped);
    const committed = await w.commit();
    if (templates.length) {
      const a = xtreamOfTemplates(old), b = xtreamOfTemplates(templates);
      const moved = a && b ? a.base !== b.base || a.user !== b.user || a.pass !== b.pass : a !== b;
      for (const x of sharing(source, l)) {
        x.templates = Promise.resolve(templates);
        // Another Xtream account: the old panel's session and answers do not apply any more.
        if (moved && !x.session.account) { x.panel = undefined; x.account = undefined; }
      }
      if (moved) { accountReq.delete(source); admitting.delete(source); }
    }
    let liveRows = 0;
    for (const rp of committed.length ? committed : reports) if (rp.kind === 'live') liveRows = rp.rows;
    return liveRows;
  }

  const scheduler: SyncScheduler = new SyncScheduler({
    async account(source) {
      const l = await openSession(source, true);
      if (!l.session.account) return 'ok';
      // Right after an add the probe has just answered user_info: reuse it instead of asking again (R6).
      const probed = probeAccount.get(source);
      probeAccount.delete(source);
      const info = probed && now() - probed.at < PROBE_ACCOUNT_REUSE_MS ? probed.info : await accountOf(source, l);
      l.account = info;
      const host = accountHost.get(source);
      if (host) meters.get(host)?.setMaxConnections(info.maxConnections);
      if (isInactiveStatus(info.status)) {
        // Expired/banned/disabled: account screen, no list download (§2.7).
        setStatus(source, { phase: 'error', error: { code: 'ACCOUNT_INACTIVE', params: { status: info.status, expiresAt: info.expiresAt } } });
        return 'stop';
      }
      return 'ok';
    },
    async live(source): Promise<StepResult> {
      const l = await openSession(source);
      const r = rec(source);
      const kinds: MediaKind[] = l.active.plugin === 'm3u' ? ['live', 'movie', 'series'] : ['live'];
      if (inThread) setStatus(source, { blocking: true });
      let rows = 0;
      try {
        rows = await syncKinds(source, l, kinds);
      } catch (e) {
        log.warn('live sync failed', { code: (e as { kind?: string }).kind ?? (e as Error).name });
        const next = noteLiveSync(r, { kind: 'failed' }, now());
        if (next !== r) { replaceRecord(next); await saveRecords(); }
        // Switched to degraded: queue a fresh run in the new mode and end this one. Never await it here: this step
        // runs inside SyncScheduler.run(), so awaiting the queued run would wait on ourselves (deadlock).
        if (next.mode !== r.mode) { void scheduler.enqueue(source, 'full'); return 'stop'; }
        throw e;
      }
      const next = noteLiveSync(r, { kind: 'ok', rows, accountOk: !!l.account || l.active.plugin === 'm3u' }, now());
      if (next !== r) { replaceRecord(next); await saveRecords(); }
      if (next.mode !== r.mode) { void scheduler.enqueue(source, 'full'); return 'stop'; }
      syncInfo[source] = Object.assign({}, syncInfo[source], { lists: now() });
      postHot(source, kinds); // before any other write: the UI's rows and playCfg must change together
      await saveSync();
      const partial = partialOf(source);
      setStatus(source, partial ? { partial } : {});
      return 'ok';
    },
    async derive(source) {
      await need(store).derive(source);
      postHot(source, KINDS);
    },
    async vod(source) {
      const l = await openSession(source);
      if (l.active.plugin === 'm3u') return; // one download, one pass: done in live()
      const caps = (await deps.plugins.loadSource(l.active.plugin)).capabilities.kinds;
      const kinds = (['movie', 'series'] as MediaKind[]).filter((k) => caps.indexOf(k) >= 0);
      if (!kinds.length) return;
      await syncKinds(source, l, kinds);
      postHot(source, kinds);
      const partial = partialOf(source);
      setStatus(source, partial ? { partial } : {});
    },
    async epg(source) {
      const l = await openSession(source);
      // §5.6 priority: user XMLTV URLs, then the provider's (or the per-source override), M3U url-tvg included there.
      const pref = epgPrefs.get(source);
      const provider = pref && pref.epgUrl ? [pref.epgUrl] : l.session.epg ? l.session.epg.xmltvUrls() : [];
      const urls: string[] = [];
      for (const u of (pref ? pref.urls : []).concat(provider)) if (u && urls.indexOf(u) < 0) urls.push(u);
      const sec = need(store).snapshot(source)?.live as (import('@tuo/catalog-store').Section & { epgIds?: readonly string[] }) | undefined;
      if (!urls.length || !sec) return;
      const owned = new Set<string>();
      if (sec.epgIds) for (const id of sec.epgIds) if (id) owned.add(id.trim().toLowerCase());
      if (!owned.size) return;
      const a = await epgAddon();
      const t = Math.floor(now() / 1000);
      const days = target.deviceClass === 'tv' || target.deviceClass === 'tv-low' ? 3 : 7;
      const shift = epgShift(source, sec);
      let lastErr: unknown;
      for (const url of urls) {
        const w = need(store).epg.writer(source);
        const sink = shift ? shiftedSink(w, shift) : w;
        try {
          const res = await router.for(url).get(url, { as: 'bytes', lane: 'background', timeoutMs: 120_000 });
          if (!res.body) throw new Error('xmltv: empty body');
          await a.ingestXmltv(res.body, sink, { owned, window: [t - 2 * 3600, t + days * 86400], gunzip: () => a.pickGunzip() });
          await w.commit();
          lastErr = undefined;
          break;
        } catch (e) { w.abort(); lastErr = e; log.warn('xmltv ingest failed', { code: (e as { kind?: string }).kind ?? (e as Error).name }); }
      }
      if (lastErr) throw lastErr;
      syncInfo[source] = Object.assign({}, syncInfo[source], { epg: now() });
      await saveSync();
    },
    horizon: (source) => (store ? store.epg.horizon(source) : 0),
    lastSync: (source) => syncInfo[source] ?? {},
    phase(source, phase, err) {
      const cur = status[source];
      if (phase === 'error') { setStatus(source, { phase, blocking: false, error: { code: errorCode(err) } }); return; }
      // An inactive account stays on the account screen until the next successful run.
      if (phase === 'idle' && cur && cur.error && cur.error.code === 'ACCOUNT_INACTIVE') { setStatus(source, { phase: 'error', blocking: false }); return; }
      if (cur && (phase === 'account' || phase === 'idle')) delete cur.error;
      setStatus(source, phase === 'idle' ? { phase, blocking: false } : { phase });
    },
  }, { now, setTimeout: setT, clearTimeout: clearT, autoRefresh: !inThread });

  /** Settings offsets (minutes): whole source plus per channel (rid → epg id of the row), as seconds per epg id. */
  function epgShift(source: SourceId, sec: import('@tuo/catalog-store').Section & { epgIds?: readonly string[] }): { all: number; by: Map<string, number> } | undefined {
    const pref = epgPrefs.get(source);
    if (!pref) return undefined;
    const by = new Map<string, number>();
    const rids = Object.keys(pref.channels);
    if (rids.length && sec.epgIds) {
      const want = new Map<string, number>();
      for (const r of rids) { const m = Number(pref.channels[r]); if (m) want.set(r, m * 60); }
      for (let i = 0; i < sec.count && want.size; i++) {
        const off = want.get(String(sec.rid(i)));
        const id = sec.epgIds[i];
        if (off !== undefined && id) by.set(id.trim().toLowerCase(), off);
      }
    }
    const all = (Number(pref.offsetMin) || 0) * 60;
    return all || by.size ? { all, by } : undefined;
  }
  function shiftedSink<S extends import('@tuo/epg-xmltv').EpgSink>(w: S, shift: { all: number; by: Map<string, number> }): import('@tuo/epg-xmltv').EpgSink {
    return {
      channel: (id, names, icon) => w.channel(id, names, icon),
      programmes: (batch) => w.programmes(batch.map((p) => {
        const d = shift.all + (shift.by.get(p.ch) ?? 0);
        return d ? Object.assign({}, p, { start: p.start + d, stop: p.stop + d }) : p;
      })),
    };
  }

  /** rid → section index, one map per section object (a new generation is a new object). */
  const ridIndex = new WeakMap<object, Map<string, number>>();
  function indexesOf(source: SourceId, kind: MediaKind, rids: readonly (string | number)[]): number[] {
    const sec = need(store).snapshot(source)?.[kind];
    if (!sec) return rids.map(() => -1);
    let m = ridIndex.get(sec);
    if (!m) {
      m = new Map<string, number>();
      for (let i = 0; i < sec.count; i++) { const k = String(sec.rid(i)); if (!m.has(k)) m.set(k, i); }
      ridIndex.set(sec, m);
    }
    const map = m;
    return rids.map((r) => { const i = map.get(String(r)); return i === undefined ? -1 : i; });
  }

  function errorCode(err: unknown): string {
    const e = (err ?? {}) as { code?: unknown; kind?: unknown };
    if (typeof e.code === 'string') return e.code;
    if (e.kind === 'cors') return 'NETWORK_CORS';
    if (e.kind === 'mixed-content') return 'NETWORK_MIXED_CONTENT';
    if (typeof e.kind === 'string') return `NETWORK_${e.kind.toUpperCase().replace(/-/g, '_')}`;
    return 'SYNC_FAILED';
  }

  function epgAddon(): Promise<EpgAddon> {
    if (!addon) {
      addon = deps.loadEpgAddon().then((x) => { emit('epgAddon', { loaded: true }); return x; }, (e: unknown) => { addon = undefined; throw e; });
    }
    return addon;
  }

  async function userRecord(): Promise<UserRecord> {
    const raw = await need(backend).kv.get('user');
    return migrateUser(raw);
  }

  async function rowView(source: SourceId, kind: MediaKind, i: number): Promise<import('@tuo/source-core').RowView> {
    return need(store).row(source, kind, i);
  }

  const impl: HostImpl = {
    ping: () => ({ pong: true, thread: deps.thread }),
    init(o) {
      if (!initDone) initDone = (async () => {
        // tv vs tv-low comes from the UI thread (platform version API), before any limit or store is used (§5.9).
        if (o.deviceClass && o.deviceClass !== target.deviceClass) { target = Object.assign({}, target, { deviceClass: o.deviceClass }); limits = limitsFor(target); }
        const opened = await openBackendWithFallback(() => deps.openBackend(), () => deps.memoryBackend());
        backend = opened.backend;
        if (opened.fellBack) warnings.push('memory-only');
        routerImpl = makeRouter(o.pageProtocol);
        store = createCatalogStore(backend, { deviceClass: target.deviceClass, now, onWarning: (w) => { warnings.push(w); } });
        const rep = await store.open();
        for (const w of rep.warnings) if (warnings.indexOf(w) < 0) warnings.push(w);
        const saved = (await backend.kv.get(SOURCES_KEY)) as { list?: SourceRecord[]; active?: SourceId } | undefined;
        records = saved && Array.isArray(saved.list) ? saved.list : [];
        active = saved?.active && records.some((r) => r.id === saved.active) ? saved.active : records[0]?.id;
        syncInfo = ((await backend.kv.get(SYNC_KEY)) as typeof syncInfo | undefined) ?? {};
        // A memory backend (IDB missing) or a discarded format has no snapshot: resync on start (§2.2).
        for (const r of records) if (!store.snapshot(r.id) || rep.resync.indexOf(r.id) >= 0) { delete syncInfo[r.id]; void scheduler.enqueue(r.id, 'full'); }
        store.user.on(() => { void userRecord().then((u) => emit('user', u)); });
        scheduler.start(() => records.map((r) => r.id));
        const out: import('./rpc').InitResult = { thread: deps.thread, backend: backend.kind, sources: records.slice(), warnings: warnings.slice() };
        if (active !== undefined) out.active = active;
        return out;
      })();
      return initDone;
    },
    async addSource(input) {
      // Descriptors carry functions: the result crosses postMessage as plain data (the client re-attaches its own).
      const res = plain(await coreAddSource(input, sdeps()));
      if ('record' in res && res.record) {
        records = records.filter((r) => r.id !== res.record.id).concat([res.record]);
        active = res.record.id;
        if (res.status === 'added' && res.account) probeAccount.set(res.record.id, { info: res.account, at: now() });
        await saveRecords();
        if (res.status !== 'account-inactive') void scheduler.enqueue(res.record.id, 'full');
        else setStatus(res.record.id, { phase: 'error', error: { code: 'ACCOUNT_INACTIVE', params: { status: res.account.status, expiresAt: res.account.expiresAt } } });
      }
      return res;
    },
    async removeSource(id) {
      const r = rec(id);
      live.get(id)?.session.dispose();
      live.delete(id);
      await wipeSourceSecrets(r, sdeps());
      await need(backend).secrets.del(`${r.secretsKey}:templates`);
      await need(store).removeSource(id);
      records = records.filter((x) => x.id !== id);
      if (active === id) active = records[0]?.id;
      delete syncInfo[id];
      await saveSync();
      await saveRecords();
    },
    async setActive(id) { rec(id); active = id; await saveRecords(); },
    hot: (source, kind) => need(store).exportHot(source, kind),
    row: rowView,
    indexOf: (source, kind, rids) => indexesOf(source, kind, rids),
    episodes: async (source, series) => (await need(store).episodes(source, series)).slice(),
    setEpgPrefs(list) {
      for (const p of list) {
        const prev = epgPrefs.get(p.source);
        epgPrefs.set(p.source, p);
        // A change after the first push re-ingests the guide with the new URLs/offsets.
        if (prev && JSON.stringify(prev) !== JSON.stringify(p) && records.some((r) => r.id === p.source)) void scheduler.enqueue(p.source, 'epg');
      }
    },
    async detail(ref) {
      const s = need(store);
      const key = `${ref.source}|${ref.kind}|${String(ref.rid)}` as import('@tuo/source-core').ItemKey;
      const hit = await s.details.get(key);
      if (hit) return hit;
      const l = await openSession(ref.source);
      if (!l.session.detail) throw Object.assign(new Error('no detail for this source'), { code: 'NO_DETAIL' });
      const i = indexesOf(ref.source, ref.kind, [ref.rid])[0]!;
      const row: import('@tuo/source-core').RowView = i >= 0 ? await s.row(ref.source, ref.kind, i) : { ref, name: '', ext: 0 };
      const d = await l.session.detail(ref, row, never().signal);
      await s.details.set(key, d);
      return d;
    },
    search: (q, o) => need(store).search(q, o),
    async epgNowNext(source, idx) {
      const w = await need(store).epg.nowNext(idx, source);
      return withShortEpg(source, idx, w);
    },
    epgWindow: (source, idx, from, to) => need(store).epg.window(idx, from, to, source),
    async epgArchive(ref) {
      const day = Math.floor(now() / 86_400_000);
      const key = `${ref.source}|${String(ref.rid)}|${day}`;
      const hit = archiveCache.get(key);
      if (hit) return hit;
      const l = await openSession(ref.source);
      if (!l.session.epg || !l.session.epg.archive) return [];
      const s = need(store);
      const i = indexesOf(ref.source, 'live', [ref.rid])[0]!;
      const row: import('@tuo/source-core').RowView = i >= 0 ? await s.row(ref.source, 'live', i) : { ref, name: '', ext: 0 };
      const out = await l.session.epg.archive(ref, row, never().signal); // foreground lane inside the plugin
      archiveCache.set(key, out);
      return out;
    },
    refresh: (source) => scheduler.enqueue(rec(source).id, 'full'),
    setActivity(a) {
      scheduler.setActivity(a);
      if (!scheduler.paused()) router.resume();
    },
    async playCfg(source) {
      const l = await openSession(source);
      const cfg = Object.assign({}, l.cfg);
      const tpls = await templatesOf(l);
      if (tpls !== undefined) cfg.templates = tpls;
      const plugin = await deps.plugins.loadSource(l.active.plugin);
      const secrets = plugin.secrets.map((k) => cfg[k]).filter((v): v is string => typeof v === 'string');
      const out: Awaited<ReturnType<import('./rpc').HostApi['playCfg']>> = { plugin: l.active.plugin, cfg, secrets };
      // Account identity from the saved cfg (host + user + pass, …), never from the URL that plays (redirects, CDN
      // edges): duplicate playlists of one account share one stream budget on the UI side (§2.4, ARVIO #866 point 3).
      const host = accountHost.get(source);
      const id = accountIdentity(l.active.plugin, cfg) ?? host;
      if (id) out.account = id;
      if (l.account?.maxConnections !== undefined) out.maxConnections = l.account.maxConnections;
      if (l.session.account || (l.active.plugin === 'm3u' && deps.inBuild.has('xtream') && xtreamOfTemplates(tpls))) out.canAdmit = true;
      return out;
    },
    admit(source) {
      // Best-effort availability check before a cold tune (§2.4, ARVIO #867): an uncached player_api user_info on the
      // foreground lane (no stream connection), at most ADMIT_TIMEOUT_MS; any failure answers undefined (= go ahead).
      let p = admitting.get(source);
      if (p) return p;
      p = (async (): Promise<import('./rpc').AdmitAnswer | undefined> => {
        try {
          const l = await openSession(source);
          const asked = accountSessionOf(l);
          const panel = l.panel; // undefined when the source answers itself
          const session = await asked;
          if (!session || l.panel !== panel) return undefined;
          const ac = never();
          const timer = setT(() => ac.abort(), ADMIT_TIMEOUT_MS);
          try {
            // The shared request is not aborted at the cap (a sync step may be waiting on it): only this answer gives up.
            const info = await Promise.race([
              accountOf(source, l, session),
              new Promise<never>((_r, reject) => ac.signal.addEventListener('abort', () => reject(new Error('admit timeout')))),
            ]);
            if (l.panel !== panel) return undefined; // a refresh moved the list to another account meanwhile
            l.account = Object.assign({}, l.account, info);
            // The host meter is the source's own host: an M3U's list host need not be its entries' panel.
            const h = session === l.session ? accountHost.get(source) : undefined;
            if (h) meters.get(h)?.setMaxConnections(info.maxConnections);
            const out: import('./rpc').AdmitAnswer = {};
            if (info.maxConnections !== undefined) out.max = info.maxConnections;
            if (info.activeConnections !== undefined) out.active = info.activeConnections;
            return out;
          } finally { clearT(timer); ac.abort(); }
        } catch (_e) {
          return undefined;
        } finally {
          if (admitting.get(source) === p) admitting.delete(source);
        }
      })();
      admitting.set(source, p);
      return p;
    },
    async user(op: UserOp) {
      const u = need(store).user;
      switch (op.op) {
        case 'get': break;
        case 'favorite': await u.setFavorite(op.k as never, op.on); break;
        case 'history': await u.pushHistory(op.k as never); break;
        case 'progress': await u.setProgress(op.k as never, op.p); break;
        case 'watched': await u.setWatched(op.keys as never[], op.on); break;
        case 'groups': await u.setGroups(op.source, op.prefs); break;
        case 'epgMatch': await u.setEpgMatch(op.source, op.rid, op.epgId); break;
        case 'pinSet': await u.pin.set(op.pin); break;
        case 'pinClear': await u.pin.clear(); break;
      }
      return userRecord();
    },
    pinVerify: (pin) => need(store).user.pin.verify(pin),
    diagnostics: () => logLines.slice(),
  };

  /** Fills channels that have an epg id but no XMLTV rows from the short EPG (≤ 6/min, negative cache 8 h, ≤ 24/screen). */
  async function withShortEpg(source: SourceId, idx: readonly number[], w: EpgWindow): Promise<EpgWindow> {
    const l = live.get(source);
    const s = store;
    if (!l || !s || !l.session.epg || !l.session.epg.shortEpg || scheduler.paused()) return w;
    const sec = s.snapshot(source)?.live as (import('@tuo/catalog-store').Section & { epgId?(i: number): string | undefined }) | undefined;
    if (!sec) return w;
    const extra = new Map<number, EpgProgram[]>();
    let asked = 0;
    for (let j = 0; j < idx.length && asked < ShortEpgThrottle.PER_SCREEN; j++) {
      if (w.offsets[j + 1]! > w.offsets[j]!) continue;
      const i = idx[j]!;
      const epgId = sec.epgId ? sec.epgId(i) : undefined;
      if (!epgId) continue;
      const key = `${source}|${String(sec.rid(i))}`;
      const cached = shortCache.get(key);
      if (cached) { extra.set(j, cached); continue; }
      asked++;
      if (!throttle.take(key)) continue;
      try {
        const row = await s.row(source, 'live', i);
        const p = await l.session.epg.shortEpg(row.ref, row, never().signal);
        if (!p.length) throw new Error('empty');
        shortCache.set(key, p);
        extra.set(j, p);
      } catch (_e) { throttle.empty(key); }
    }
    if (!extra.size) return w;
    const start: number[] = [], stop: number[] = [], title: string[] = [], offsets: number[] = [0];
    for (let j = 0; j < idx.length; j++) {
      const add = extra.get(j);
      if (add) {
        const t = Math.floor(now() / 1000);
        for (const p of add) if (p.stop > t) { start.push(p.start); stop.push(p.stop); title.push(p.title); if (start.length - offsets[j]! >= 2) break; }
      } else {
        for (let k = w.offsets[j]!; k < w.offsets[j + 1]!; k++) { start.push(w.start[k]!); stop.push(w.stop[k]!); title.push(w.title[k]!); }
      }
      offsets.push(start.length);
    }
    return { ch: w.ch, start: Uint32Array.from(start), stop: Uint32Array.from(stop), title, offsets: Uint32Array.from(offsets) };
  }

  return {
    impl,
    scheduler,
    serve(port) { emit = serveRpc(port, impl); },
  };
}
