// Data host: the worker side of the DataClient (DESIGN §2.7). Owns the catalog store (./idb, else ./memory), the
// SourceRecord wiring (source-core addSource/resolveSourceRecord with backend.secrets), the sync scheduler, the
// HttpRouter over fetch per BuildTarget and the lazily loaded EPG addon. UI-agnostic and Metro-safe: every host API
// (fetch, IDB, importScripts) comes in through `HostDeps`, so the same module runs in the data worker, on the
// UI thread in the no-worker fallback, and in Node tests.
import {
  addSource as coreAddSource, createAccountMeter, createHttpRouter, createRedactingLogger, hostKeyOf, ingestLimitsFor, isInactiveStatus,
  accountIdentity, loadActiveCfg, noteLiveSync, parseQuery, parseUrl, reprobeSourceRecord, resolveSourceRecord, wipeSourceSecrets,
  type AccountInfo, type AccountMeter, type AddSourceResult, type AppPluginsWorker, type EpgProgram, type FetchLike,
  type ItemRef, type Logger, type MediaKind, type RouterPolicy, type RowView, type SourceDeps, type SourceDescriptor, type SourceId,
  type SourceRecord, type SyncSession, type UrlTemplate,
} from '@monktv/source-core';
import {
  createCatalogStore, openBackendWithFallback, type Backend, type CatalogStoreExt, type EpgWindow, type PinCrypto, type SectionImpl,
} from '@monktv/catalog-store';
import type { GunzipLike, IngestXmltvOptions, IngestXmltvResult } from '@monktv/epg-xmltv';
import type { AccountStatus, SyncStatus } from '../contracts';
import type { HostImpl, PlayCfg, PortLike, SourceAccounts, UserOp, UserSnapshot } from './rpc';
import { serveRpc } from './rpc';
import { ShortEpgThrottle, SyncScheduler, type RunKind, type StepResult } from './scheduler';

/** What epg-addon.js exposes (global `MonkTVEpgAddon`): epg-xmltv + its ./gunzip, loaded on the first EPG ingest. */
export interface EpgAddon {
  ingestXmltv(body: import('@monktv/source-core').ByteReaderLike, sink: Parameters<typeof import('@monktv/epg-xmltv').ingestXmltv>[1],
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
  /** Pauses for long work, on a host without a worker (React Native): asked between batches and inside the store. It also
   *  means no blocking screen, and automatic refreshes as in a worker. */
  breathe?(): Promise<void> | undefined;
  /** Gets the host's router once it exists: for resolvers on the same thread (React Native). */
  shareRouter?(router: import('@monktv/source-core').HttpRouter): void;
  /** For the PIN, on a host without Web Crypto (React Native). */
  pinCrypto?: PinCrypto;
  now?(): number;
  /** Router timing policy (tests shorten the 250 ms spacing). */
  routerPolicy?: Partial<RouterPolicy>;
}

interface Live {
  active: { plugin: string; mode: 'primary' | 'degraded'; secretsKey: string };
  session: SyncSession;
  cfg: Record<string, unknown>;
  /** Host key of the cfg's base or URL: its meter, and the account key when the plugin has no identity of its own. */
  host?: string;
  account?: AccountInfo;
  /** An M3U whose entries are Xtream stream URLs: that panel's session (player_api user_info for the account check). */
  panel?: Promise<SyncSession | undefined>;
  /** The M3U entries' templates of the committed rows: read once, replaced by a sync only after its commit. */
  templates?: Promise<unknown>;
}

/** The Xtream account behind an M3U's entries: the first template with a credential pair (the same one accountIdentity
 *  keys the budget on). Its base is the entry URL before `/live/` (or before `/u/p/id`), where player_api.php answers. */
function xtreamOfTemplates(templates: unknown): { base: string; user: string; pass: string } | undefined {
  const list = Array.isArray(templates) ? (templates as { base?: unknown; pair?: { u?: unknown; p?: unknown } }[]) : [];
  const t = list.find((x) => x && typeof x.base === 'string' && x.base && x.pair && typeof x.pair.u === 'string' && typeof x.pair.p === 'string');
  return t ? { base: t.base as string, user: t.pair!.u as string, pass: t.pair!.p as string } : undefined;
}

const KINDS: readonly MediaKind[] = ['live', 'movie', 'series'];
const SOURCES_KEY = 'app:sources';
const SYNC_KEY = 'app:sync';
/** The app's own secrets in the secrets store (apart from the credential records and prefix tables). */
export const UI_SECRET_PREFIX = 'ui:';
const LOG_MAX = 300;
/** The first sync after an add reuses the add-time account answer (the probe's user_info) when it is this fresh. */
export const PROBE_ACCOUNT_REUSE_MS = 30_000;

export interface DataHost {
  /** Attaches the host to a port. */
  serve(port: PortLike): void;
}

/** Builds the host. Nothing touches the network or storage until `init()` is called over RPC. */
export function createDataHost(deps: HostDeps): DataHost {
  const now = deps.now ?? (() => Date.now());
  let target = deps.plugins.target;
  const inThread = deps.thread === 'ui' && !deps.breathe;
  // No-worker fallback (§2.7 a): never JSON.parse a list on the UI thread; the streaming parser runs from the first byte.
  const limitsFor = (t: typeof target) => { const b = ingestLimitsFor(t); return deps.thread === 'ui' ? Object.assign({}, b, { jsonParseMaxBytes: 0 }) : b; };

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
  /** Removals in progress: from the first step the source counts as gone (`has`, `rec`). */
  const removing = new Map<SourceId, Promise<void>>();
  /** Aborted when the source is removed: ends every request of its plugins. */
  const aborts = new Map<SourceId, AbortController>();
  /** Sessions being opened, and re-probes in progress: one of each per source, shared by its callers. */
  const opening = new Map<SourceId, Promise<Live>>();
  const probing = new Map<SourceId, Promise<void>>();
  /** The last work on each source's login (its secrets): one at a time (`locked`). */
  const locks = new Map<SourceId, Promise<unknown>>();
  /** The last account answer of this session, public facts only. */
  const accounts = new Map<SourceId, AccountStatus>();
  /** The sections the UI has: sent as a hot event, or loaded at the start. */
  const posted = new WeakSet<object>();
  /** Changes so far to what playCfg answers for a source, and that number when the UI first asked since its last hot
   *  event: when they differ, the UI may hold an old cfg (C4). */
  const cfgRev = new Map<SourceId, number>();
  const cfgAsked = new Map<SourceId, number>();
  /** Changes of the user record so far. */
  let userN = 0;
  const meters = new Map<string, AccountMeter>();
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

  // Created in init() (it needs the page protocol for the mixed-content classification, §2.4).
  let router: ReturnType<typeof createHttpRouter> | undefined;

  /** Without `source`: for adding one. */
  const sdeps = (source?: SourceId): SourceDeps => {
    const d: SourceDeps = {
      descriptors: deps.descriptors, loadPlugin: (id) => deps.plugins.loadSource(id), target, http: need(router),
      secrets: secretsStore(), log, now, inBuild: deps.inBuild,
    };
    return source === undefined ? d : Object.assign(d, { signal: signalOf(source) });
  };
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
  const has = (id: SourceId): boolean => !removing.has(id) && records.some((x) => x.id === id);
  /** Throws once the source is being removed: work that waited calls it (or `has`) before it writes or tells anything. */
  const rec = (id: SourceId): SourceRecord => {
    const r = removing.has(id) ? undefined : records.find((x) => x.id === id);
    if (!r) throw Object.assign(new Error('unknown source'), { code: 'UNKNOWN_SOURCE' });
    return r;
  };
  function signalOf(source: SourceId): AbortSignal {
    let a = aborts.get(source);
    if (!a) {
      a = new AbortController();
      if (has(source)) aborts.set(source, a); else a.abort();
    }
    return a.signal;
  }
  let saving: Promise<unknown> = Promise.resolve();
  /** One save at a time, with the value of its own turn: an older one never ends after a newer one. */
  function save(key: string, value: () => unknown): Promise<void> {
    const p = saving.then(() => need(backend).kv.set(key, value()));
    saving = p.catch(() => undefined);
    return p;
  }
  async function saveRecords(): Promise<void> {
    await save(SOURCES_KEY, () => ({ list: records, active }));
    emit('sources', active === undefined ? { list: records.slice() } : { list: records.slice(), active });
  }
  const saveSync = (): Promise<void> => save(SYNC_KEY, () => Object.assign({}, syncInfo));
  /** Work on a source's login, one at a time: nobody reads half of a change, and a removal comes after what has started. */
  function locked<T>(source: SourceId, work: () => Promise<T>): Promise<T> {
    const p = (locks.get(source) ?? Promise.resolve()).then(work);
    locks.set(source, p.catch(() => undefined));
    return p;
  }

  function setStatus(source: SourceId, patch: Partial<SyncStatus>): void {
    if (!has(source)) return;
    const next: SyncStatus = Object.assign({ phase: 'idle' as const }, status[source], patch, { source, mode: rec(source).mode });
    status[source] = next;
    emit('status', next);
  }
  const cfgRevOf = (source: SourceId): number => cfgRev.get(source) ?? 0;
  const cfgChanged = (source: SourceId): void => { cfgRev.set(source, cfgRevOf(source) + 1); };
  /** Tells the UI about an account answer: these four fields only. */
  function tellAccount(source: SourceId, a: AccountInfo, checkedAt = now()): void {
    const info: AccountInfo = {};
    if (a.status !== undefined) info.status = a.status;
    if (a.expiresAt !== undefined) info.expiresAt = a.expiresAt;
    if (a.maxConnections !== undefined) info.maxConnections = a.maxConnections;
    if (a.activeConnections !== undefined) info.activeConnections = a.activeConnections;
    const last = accounts.get(source);
    if (!has(source) || (last && last.checkedAt > checkedAt)) return;
    const account = { info, checkedAt };
    accounts.set(source, account);
    emit('account', { source, account });
  }
  function setAccount(source: SourceId, l: Live, info: AccountInfo | undefined): void {
    if (l.account?.maxConnections !== info?.maxConnections) cfgChanged(source);
    l.account = info;
  }
  /** Queues a run of a source that still exists. */
  const queueRun = (source: SourceId, kind: RunKind): Promise<void> => (has(source) ? scheduler.enqueue(source, kind) : Promise.resolve());

  /** The open session, when it is of the record's plugin and mode. */
  function current(source: SourceId): Live | undefined {
    const r = rec(source), l = live.get(source);
    const plugin = r.mode === 'degraded' && r.fallback ? r.fallback.plugin : r.plugin;
    return l && l.active.mode === r.mode && l.active.plugin === plugin ? l : undefined;
  }
  /** The session of the record's current mode. One that is open is used at once, also during a re-probe. `recheck` (start
   *  of a sync run) or nothing open: a due re-probe (kept-M3U upgrade, or the primary of a degraded record, ≤ 1 per 24 h)
   *  comes first. */
  async function openSession(source: SourceId, recheck = false): Promise<Live> {
    const cur = current(source);
    if (cur && !recheck) return cur;
    if (!cur) {
      const p = opening.get(source);
      if (p && !recheck) return p;
      if (recheck) await open(source); // the calls made during the re-probe have a session to use
    }
    try { await reprobe(source); } catch (e) { log.warn('re-probe failed', { code: errorCode(e) }); }
    return current(source) ?? open(source);
  }
  function open(source: SourceId): Promise<Live> {
    return shared(opening, source, async () => {
      for (;;) {
        const r = rec(source);
        const { a, cfg } = await locked(source, async () => {
          rec(source);
          const d = sdeps(source);
          const active = await resolveSourceRecord(r, d);
          return { a: active, cfg: (await loadActiveCfg(active, d)) as Record<string, unknown> };
        });
        const plugin = await deps.plugins.loadSource(a.plugin);
        if (rec(source) !== r) continue; // changed meanwhile
        const ctx = { http: need(router), signal: signalOf(source), log, target, now };
        const l: Live = { active: { plugin: a.plugin, mode: a.mode, secretsKey: a.secretsKey }, session: plugin.open(cfg, ctx), cfg };
        const base = typeof cfg.base === 'string' ? cfg.base : typeof cfg.url === 'string' ? cfg.url
          : typeof cfg.portal === 'string' ? cfg.portal : undefined;
        if (base) {
          l.host = hostKeyOf(base);
          const meter = meters.get(l.host) ?? createAccountMeter();
          meter.setMaxConnections(undefined);
          meters.set(l.host, meter);
        }
        const old = live.get(source);
        if (old) { old.session.dispose(); cfgChanged(source); }
        live.set(source, l);
        return l;
      }
    });
  }
  /** Re-probes the source when due. Its login and record change together, only when the record is still the one that was
   *  probed; the login itself only with a result that replaces it. */
  function reprobe(source: SourceId): Promise<void> {
    return shared(probing, source, async () => {
      const r = rec(source);
      const d = sdeps(source);
      const a = await locked(source, async () => { rec(source); return resolveSourceRecord(r, d); });
      if (!a.reprobeDue) return;
      const sets = new Map<string, string>();
      const dels: string[] = [];
      const secrets: SourceDeps['secrets'] = {
        get: d.secrets.get,
        set: (k, v) => { learnSecrets(v); sets.set(k, v); return Promise.resolve(); },
        del: (k) => { dels.push(k); return Promise.resolve(); },
      };
      const rp = await reprobeSourceRecord(r, Object.assign({}, d, { secrets }));
      if (rp.result && rp.result.ok && rp.result.account) tellAccount(source, rp.result.account);
      if (rp.record === r) return;
      await locked(source, async () => {
        if (!has(source) || rec(source) !== r) return; // removed or changed meanwhile: this result is about the old one
        const old = new Map<string, string | undefined>();
        for (const k of Array.from(sets.keys())) old.set(k, await d.secrets.get(k));
        let replaced = false;
        try {
          for (const [k, v] of Array.from(sets.entries())) await d.secrets.set(k, v);
          if (!has(source) || rec(source) !== r) throw new Error('the source changed');
          replaceRecord(rp.record);
          replaced = true;
          await saveRecords();
        } catch (e) {
          if (replaced && records.indexOf(rp.record) < 0) throw e; // a newer record, made from this one, needs the new login
          if (replaced) replaceRecord(r);
          for (const [k, v] of Array.from(old.entries())) await (v === undefined ? d.secrets.del(k) : d.secrets.set(k, v));
          throw e;
        }
        for (const k of dels) await d.secrets.del(k);
      });
    });
  }
  /** One run of `work` per source at a time: its callers share it. */
  function shared<T>(map: Map<SourceId, Promise<T>>, source: SourceId, work: () => Promise<T>): Promise<T> {
    let p = map.get(source);
    if (p) return p;
    p = work();
    map.set(source, p);
    const drop = (): void => { if (map.get(source) === p) map.delete(source); };
    p.then(drop, drop);
    return p;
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
  /** The session that answers user_info for the source: its own (Xtream), or for an M3U of Xtream entries the Xtream
   *  plugin opened on that panel (the documented player_api.php; ARVIO #866 resolveXtreamCredentials), else none. */
  function accountSessionOf(source: SourceId, l: Live): Promise<SyncSession | undefined> {
    if (l.session.account) return Promise.resolve(l.session);
    if (l.active.plugin !== 'm3u' || !deps.inBuild.has('xtream')) return Promise.resolve(undefined);
    if (!l.panel) {
      l.panel = (async () => {
        const x = xtreamOfTemplates(await templatesOf(l));
        if (!x) return undefined;
        const plugin = await deps.plugins.loadSource('xtream');
        const s = plugin.open(x, { http: need(router), signal: signalOf(source), log, target, now });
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
    p = session.account!(signalOf(source));
    accountReq.set(source, p);
    const drop = (): void => { if (accountReq.get(source) === p) accountReq.delete(source); };
    p.then(drop, drop);
    return p;
  }
  function replaceRecord(next: SourceRecord): void {
    records = records.map((x) => (x.id === next.id ? next : x));
  }

  /** Posts the sections of `kinds` the UI does not have yet (a commit or a derive that changed nothing keeps the object).
   *  The controller reads playCfg again when a section object is replaced (C4): when an answer it may hold is out of date,
   *  one section is posted even if nothing changed. */
  function postHot(source: SourceId, kinds: readonly MediaKind[]): void {
    const snap = has(source) ? need(store).snapshot(source) : undefined;
    if (!snap) return;
    const asked = cfgAsked.get(source);
    let send = kinds.filter((k) => snap[k] && !posted.has(snap[k]));
    if (!send.length && asked !== undefined && asked !== cfgRevOf(source)) send = KINDS.filter((k) => snap[k]).slice(0, 1);
    if (!send.length) return;
    cfgAsked.delete(source); // an answer still on its way was asked for before these events: the UI takes it as old
    for (const k of send) {
      const x = need(store).exportHot(source, k);
      if (x) { posted.add(snap[k]!); emit('hot', x); }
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
  /** Tells the UI about the committed rows of `kinds` and the caps they hit. */
  function publish(source: SourceId, kinds: readonly MediaKind[]): void {
    postHot(source, kinds);
    const partial = partialOf(source);
    setStatus(source, partial ? { partial } : {});
  }
  const liveOf = (source: SourceId): SectionImpl | undefined => need(store).snapshot(source)?.live as SectionImpl | undefined;

  /** Runs one sync of `kinds` into a store writer; credential pairs of templates go to the credential record. */
  async function syncKinds(source: SourceId, l: Live, kinds: readonly MediaKind[]): Promise<number> {
    const s = need(store);
    const signal = signalOf(source);
    const pairs: { u: string; p: string }[] = [];
    if (typeof l.cfg.user === 'string' && typeof l.cfg.pass === 'string') pairs.push({ u: l.cfg.user, p: l.cfg.pass });
    const w = s.writer(source, kinds, { pairs });
    let reports;
    try {
      reports = await l.session.sync(kinds, w, { signal, paused: () => scheduler.paused(), limits: limitsFor(target) });
      rec(source);
    } catch (e) { w.abort(); throw e; }
    const templates: UrlTemplate[] = [];
    for (const rp of reports) {
      if (rp.templates) templates.push(...rp.templates);
      // Sources apply the admission caps themselves and report them; the manifest must carry them (§2.8 typed message).
      if (rp.capped) w.capped(rp.kind, rp.capped);
    }
    let old: unknown;
    if (templates.length) {
      // The old templates stay in memory until their rows are replaced (or for good when the commit fails).
      old = await templatesOf(l);
      w.templates(templates);
      // The pair moves to the credential record; the persisted template is stripped (§2.1 UrlTemplate).
      await locked(source, async () => {
        rec(source);
        await secretsStore().set(`${l.active.secretsKey}:templates`, JSON.stringify(templates));
      });
    }
    const committed = await w.commit();
    if (templates.length) {
      const a = xtreamOfTemplates(old), b = xtreamOfTemplates(templates);
      const moved = a && b ? a.base !== b.base || a.user !== b.user || a.pass !== b.pass : a !== b;
      if (JSON.stringify(old) !== JSON.stringify(templates)) cfgChanged(source); // the rows may well be the same
      l.templates = Promise.resolve(templates);
      // Another Xtream account: the old panel's session and answers do not apply any more.
      if (moved && !l.session.account) {
        l.panel = undefined;
        setAccount(source, l, undefined);
        if (accounts.delete(source)) emit('account', { source });
      }
      if (moved) { accountReq.delete(source); admitting.delete(source); }
    }
    return committed.find((r) => r.kind === 'live')?.rows ?? 0;
  }

  const scheduler: SyncScheduler = new SyncScheduler({
    async account(source) {
      const l = await openSession(source, true);
      if (!l.session.account) return 'ok';
      // Right after an add the probe has just answered user_info: reuse it instead of asking again (R6).
      const probed = probeAccount.get(source);
      probeAccount.delete(source);
      const reuse = probed && now() - probed.at < PROBE_ACCOUNT_REUSE_MS ? probed : undefined;
      const info = reuse ? reuse.info : await accountOf(source, l);
      rec(source);
      if (!reuse) tellAccount(source, info);
      setAccount(source, l, info);
      if (l.host) meters.get(l.host)?.setMaxConnections(info.maxConnections);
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
      const caps = (await deps.plugins.loadSource(l.active.plugin)).capabilities.kinds;
      const kinds: readonly MediaKind[] = l.active.plugin === 'm3u' ? KINDS : caps.indexOf('live') >= 0 ? ['live'] : [];
      if (!kinds.length) return 'ok'; // a library without channels: vod() does the whole sync
      if (inThread) setStatus(source, { blocking: true });
      let rows = 0;
      try {
        rows = await syncKinds(source, l, kinds);
      } catch (e) {
        if (!has(source)) throw e;
        log.warn('live sync failed', { code: (e as { kind?: string }).kind ?? (e as Error).name });
        if (await noteLive(r, { kind: 'failed' })) return 'stop';
        throw e;
      }
      if (await noteLive(r, { kind: 'ok', rows, accountOk: !!l.account || l.active.plugin === 'm3u' })) return 'stop';
      rec(source);
      syncInfo[source] = Object.assign({}, syncInfo[source], { lists: now() });
      publish(source, kinds); // before any other write: the UI's rows and playCfg must change together
      await saveSync();
      return 'ok';
    },
    async derive(source) {
      rec(source);
      if (!need(store).snapshot(source)) return; // nothing committed yet (a library without channels, first sync)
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
      const lists = caps.indexOf('live') < 0;
      if (lists) syncInfo[source] = Object.assign({}, syncInfo[source], { lists: now() });
      publish(source, kinds);
      if (lists) await saveSync();
    },
    async epg(source) {
      const l = await openSession(source);
      // §5.6 priority: user XMLTV URLs, then the provider's (or the per-source override), M3U url-tvg included there.
      const pref = epgPrefs.get(source);
      const provider = pref && pref.epgUrl ? [pref.epgUrl] : l.session.epg ? l.session.epg.xmltvUrls() : [];
      const urls: string[] = [];
      for (const u of (pref ? pref.urls : []).concat(provider)) if (u && urls.indexOf(u) < 0) urls.push(u);
      const sec = liveOf(source);
      if (!urls.length || !sec) return;
      const owned = new Set(sec.epgIds);
      if (!owned.size) return;
      const a = await epgAddon();
      const t = Math.floor(now() / 1000);
      const days = target.deviceClass === 'tv' || target.deviceClass === 'tv-low' ? 3 : 7;
      const shift = epgShift(source, sec);
      const signal = signalOf(source);
      let lastErr: unknown;
      for (const url of urls) {
        rec(source);
        const w = need(store).epg.writer(source);
        try {
          const res = await need(router).for(url).get(url, { as: 'bytes', lane: 'background', timeoutMs: 120_000, signal });
          if (!res.body) throw new Error('xmltv: empty body');
          await a.ingestXmltv(res.body, w, {
            owned, window: [t - 2 * 3600, t + days * 86400], gunzip: () => a.pickGunzip(), ...(shift ? { shift } : {}),
          });
          rec(source);
          await w.commit();
          lastErr = undefined;
          break;
        } catch (e) { w.abort(); lastErr = e; log.warn('xmltv ingest failed', { code: (e as { kind?: string }).kind ?? (e as Error).name }); }
      }
      if (lastErr) throw lastErr;
      rec(source);
      syncInfo[source] = Object.assign({}, syncInfo[source], { epg: now() });
      await saveSync();
    },
    horizon: (source) => (store ? store.epg.horizon(source) : 0),
    lastSync: (source) => syncInfo[source] ?? {},
    phase(source, phase, err) {
      // An inactive account stays on the account screen until the next successful run.
      const inactive = status[source]?.error?.code === 'ACCOUNT_INACTIVE';
      if (phase === 'error') {
        // Only a bare origin (scheme, host, port) the server moved to: for the user to enter.
        const origin = (err as { origin?: unknown } | undefined)?.origin;
        setStatus(source, { phase, blocking: false, error: { code: errorCode(err), ...(typeof origin === 'string' ? { params: { origin } } : {}) } });
      }
      else if (phase === 'idle') setStatus(source, inactive ? { phase: 'error', blocking: false } : { phase, blocking: false, error: undefined });
      else setStatus(source, phase === 'account' ? { phase, error: undefined } : { phase });
    },
  }, { now, autoRefresh: !inThread });

  /** Notes a live sync on the record it ran with, unless that changed meanwhile. True when it switched the source's mode:
   *  a fresh run in the new mode is queued, and this one ends. That run is never awaited: this is called inside
   *  SyncScheduler.run(), which would wait for itself. */
  async function noteLive(r: SourceRecord, outcome: Parameters<typeof noteLiveSync>[1]): Promise<boolean> {
    if (!has(r.id) || rec(r.id) !== r) return false;
    const next = noteLiveSync(r, outcome, now());
    if (next === r) return false;
    replaceRecord(next);
    await saveRecords();
    if (next.mode === r.mode) return false;
    void queueRun(r.id, 'full');
    return true;
  }

  /** Settings offsets: minutes per guide id (the whole source's plus its channel's). Channels with one id share it. */
  function epgShift(source: SourceId, sec: SectionImpl): ((ch: string) => number) | undefined {
    const pref = epgPrefs.get(source);
    if (!pref) return undefined;
    const all = Number(pref.offsetMin) || 0;
    const by = new Map<string, number>();
    const rids = Object.keys(pref.channels).filter((r) => Number(pref.channels[r]));
    indexesOf(source, 'live', rids).forEach((i, k) => {
      const id = i >= 0 ? sec.epgId(i) : undefined;
      if (id) by.set(id.trim().toLowerCase(), Number(pref.channels[rids[k]!]));
    });
    return all || by.size ? (ch) => all + (by.get(ch) ?? 0) : undefined;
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

  const userSnapshot = (): UserSnapshot => ({ n: userN, rec: need(store).userRecord() });

  async function removeSource(r: SourceRecord): Promise<void> {
    const id = r.id;
    scheduler.cancel(id);
    aborts.get(id)?.abort();
    aborts.delete(id);
    live.get(id)?.session.dispose();
    live.delete(id);
    // The login goes first: at a start, data without one is what an interrupted removal left (cleanLeftovers).
    await locked(id, () => wipeLogin(r.secretsKey));
    await need(store).removeSource(id);
    records = records.filter((x) => x.id !== id);
    if (active === id) active = records[0]?.id;
    delete syncInfo[id];
    delete status[id];
    for (const m of [opening, probing, accounts, accountReq, admitting, probeAccount, epgPrefs, cfgRev, cfgAsked] as Map<SourceId, unknown>[]) m.delete(id);
    for (const m of [shortCache, archiveCache]) m.forEach((_v, k) => { if (k.indexOf(`${id}|`) === 0) m.delete(k); });
    await saveSync();
    await saveRecords();
  }
  async function wipeLogin(secretsKey: string): Promise<void> {
    await wipeSourceSecrets({ secretsKey } as SourceRecord, sdeps());
    for (const k of [secretsKey, `${secretsKey}:degraded`]) await need(backend).secrets.del(`${k}:templates`); // of each mode
  }
  /** Removes what earlier versions could write back after a removal. Only for a source that is not in the saved list
   *  (read again: another tab may have just added it) and whose login is gone: a removal deletes the login, while a source
   *  that only fell out of the list (two tabs saving it) still has it. */
  async function cleanLeftovers(ids: readonly SourceId[]): Promise<void> {
    const b = need(backend);
    const saved = (await b.kv.get(SOURCES_KEY)) as { list?: SourceRecord[] } | undefined;
    if (!saved || !Array.isArray(saved.list)) return; // no list to go by
    const list = saved.list;
    let n = 0;
    for (const id of ids) {
      const key = `source:${id}`; // source-core's secretsKey
      if (records.concat(list).some((r) => r.id === id) || (await b.secrets.get(key)) !== undefined) continue;
      await wipeLogin(key);
      await need(store).removeSource(id);
      delete syncInfo[id];
      n++;
    }
    if (n) await saveSync();
  }

  /** The row of `ref`, or an empty one when it is not in the list. */
  async function rowOf(ref: ItemRef): Promise<RowView> {
    const i = indexesOf(ref.source, ref.kind, [ref.rid])[0]!;
    return i >= 0 ? need(store).row(ref.source, ref.kind, i) : { ref, name: '', ext: 0 };
  }

  const impl: HostImpl = {
    ping: () => ({ pong: true, thread: deps.thread }),
    init(o) {
      if (!initDone) initDone = (async () => {
        // tv vs tv-low comes from the UI thread (platform version API), before any limit or store is used (§5.9).
        if (o.deviceClass && o.deviceClass !== target.deviceClass) target = Object.assign({}, target, { deviceClass: o.deviceClass });
        const opened = await openBackendWithFallback(() => deps.openBackend(), () => deps.memoryBackend());
        backend = opened.backend;
        router = createHttpRouter({ fetch: deps.fetch, canSetForbiddenHeaders: target.canSetForbiddenHeaders, corsApplies: target.corsApplies }, {
          paused: () => scheduler.paused(),
          meterFor: (host) => meters.get(host),
          ...(deps.routerPolicy ? { policy: deps.routerPolicy } : {}),
          ...(o.pageProtocol ? { pageProtocol: o.pageProtocol } : {}),
        });
        deps.shareRouter?.(router);
        store = createCatalogStore(backend, { deviceClass: target.deviceClass, now, ...(deps.breathe ? { breathe: deps.breathe } : {}), ...(deps.pinCrypto ? { pinCrypto: deps.pinCrypto } : {}) });
        store.user.on(() => { userN++; emit('user', userSnapshot()); });
        const [rep, rawSources, rawSync] = await Promise.all([store.open(), backend.kv.get(SOURCES_KEY), backend.kv.get(SYNC_KEY)]);
        const saved = rawSources as { list?: SourceRecord[]; active?: SourceId } | undefined;
        records = saved && Array.isArray(saved.list) ? saved.list : [];
        active = saved?.active && records.some((r) => r.id === saved.active) ? saved.active : records[0]?.id;
        syncInfo = (rawSync as typeof syncInfo | undefined) ?? {};
        const known = rep.sources.concat(rep.resync, Object.keys(syncInfo));
        const gone = Array.from(new Set(known)).filter((id) => !records.some((r) => r.id === id));
        if (gone.length) await cleanLeftovers(gone).catch((e: unknown) => { log.warn('leftovers not removed', { code: errorCode(e) }); });
        for (const r of records) {
          const snap = store.snapshot(r.id);
          for (const k of KINDS) if (snap && snap[k]) posted.add(snap[k]);
        }
        // A memory backend (IDB missing) or a discarded format has no snapshot: resync on start (§2.2).
        for (const r of records) if (!store.snapshot(r.id) || rep.resync.indexOf(r.id) >= 0) { delete syncInfo[r.id]; void queueRun(r.id, 'full'); }
        scheduler.start(() => records.map((r) => r.id));
        const out: import('./rpc').InitResult = { sources: records.slice(), warnings: (opened.fellBack ? ['memory-only'] : []).concat(store.warnings) };
        if (active !== undefined) out.active = active;
        return out;
      })();
      return initDone;
    },
    async addSource(input) {
      const res = await coreAddSource(input, sdeps());
      if ('record' in res && res.record) {
        records = records.filter((r) => r.id !== res.record.id).concat([res.record]);
        active = res.record.id;
        if (res.status === 'added' && res.account) probeAccount.set(res.record.id, { info: res.account, at: now() });
        if ('account' in res && res.account) tellAccount(res.record.id, res.account);
        await saveRecords();
        if (res.status !== 'account-inactive') void queueRun(res.record.id, 'full');
        else setStatus(res.record.id, { phase: 'error', error: { code: 'ACCOUNT_INACTIVE', params: { status: res.account.status, expiresAt: res.account.expiresAt } } });
      }
      // Descriptors have functions, which postMessage cannot clone: send only the id, and the client puts its own
      // descriptor back.
      return 'detection' in res
        ? { ...res, detection: { ...res.detection, descriptor: { id: res.detection.descriptor.id } } } as unknown as AddSourceResult : res;
    },
    removeSource(id) {
      if (!removing.has(id)) rec(id);
      const r = records.find((x) => x.id === id)!;
      // shared() marks the source as being removed before removeSource() starts.
      return shared(removing, id, () => Promise.resolve().then(() => removeSource(r)));
    },
    async setActive(id) { rec(id); active = id; await saveRecords(); },
    hot: (source, kind) => need(store).exportHot(source, kind),
    row: (source, kind, i) => need(store).row(source, kind, i),
    indexOf: (source, kind, rids) => indexesOf(source, kind, rids),
    groupOf: (source, kind, idx) => need(store).groupOf(source, kind, idx),
    episodes: async (source, series) => (await need(store).episodes(source, series)).slice(),
    setEpgPrefs(list) {
      for (const p of list) {
        const prev = epgPrefs.get(p.source);
        epgPrefs.set(p.source, p);
        // A change after the first push re-ingests the guide with the new URLs/offsets.
        if (prev && JSON.stringify(prev) !== JSON.stringify(p) && records.some((r) => r.id === p.source)) void queueRun(p.source, 'epg');
      }
    },
    async detail(ref) {
      const s = need(store);
      const key = `${ref.source}|${ref.kind}|${String(ref.rid)}` as import('@monktv/source-core').ItemKey;
      const hit = await s.details.get(key);
      if (hit) return hit;
      const l = await openSession(ref.source);
      if (!l.session.detail) throw Object.assign(new Error('no detail for this source'), { code: 'NO_DETAIL' });
      const d = await l.session.detail(ref, await rowOf(ref), signalOf(ref.source));
      rec(ref.source);
      await s.details.set(key, d);
      return d;
    },
    // Both wait for the user record: the locked categories come with it.
    async search(q, o) {
      await initDone;
      return need(store).search(q, o);
    },
    async matchTitles(qs, o) {
      await initDone;
      return need(store).matchTitles(qs, o);
    },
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
      const out = await l.session.epg.archive(ref, await rowOf(ref), signalOf(ref.source)); // foreground lane inside the plugin
      rec(ref.source);
      archiveCache.set(key, out);
      return out;
    },
    refresh: (source) => scheduler.enqueue(rec(source).id, 'full'),
    setActivity(a) {
      scheduler.setActivity(a);
      if (router && !scheduler.paused()) router.resume();
    },
    async playCfg(source) {
      rec(source);
      if (!cfgAsked.has(source)) cfgAsked.set(source, cfgRevOf(source)); // before anything is read
      const l = await openSession(source);
      const cfg = Object.assign({}, l.cfg);
      const tpls = await templatesOf(l);
      if (tpls !== undefined) cfg.templates = tpls;
      const out: PlayCfg = { plugin: l.active.plugin, cfg };
      // Account identity from the saved cfg (host + user + pass, …), never from the URL that plays (redirects, CDN
      // edges): duplicate playlists of one account share one stream budget on the UI side (§2.4, ARVIO #866 point 3).
      const id = accountIdentity(l.active.plugin, cfg) ?? l.host;
      if (id) out.account = id;
      if (l.account?.maxConnections !== undefined) out.maxConnections = l.account.maxConnections;
      if ((await deps.plugins.loadSource(l.active.plugin)).capabilities.streamLimit === 'none') out.unlimited = true;
      // A Stalker portal is never asked before a play: every request there can count as a use (DESIGN §2.4).
      if ((l.session.account && l.active.plugin !== 'stalker') || (l.active.plugin === 'm3u' && deps.inBuild.has('xtream') && xtreamOfTemplates(tpls))) out.canAdmit = true;
      return out;
    },
    accountIds: () => Promise.all(records.filter((r) => has(r.id)).map(async (r): Promise<SourceAccounts> => {
      const b = need(backend), ids: string[] = [];
      const add = (plugin: string, cfg: object): void => {
        const id = accountIdentity(plugin, cfg as Record<string, unknown>);
        if (id && ids.indexOf(id) < 0) ids.push(id);
      };
      // What is saved for the active mode and for the primary one. resolveSourceRecord makes no request.
      const logins = await locked(r.id, async () => {
        const d = sdeps(r.id), a = await resolveSourceRecord(r, d);
        const primary = { plugin: r.plugin, cfg: r.cfg, secretsKey: r.secretsKey };
        return Promise.all((a.mode === 'degraded' ? [a, primary] : [primary]).map(async (l) => (
          { plugin: l.plugin, cfg: await loadActiveCfg(l, d), templates: await b.secrets.get(`${l.secretsKey}:templates`) })));
      });
      for (const { plugin, cfg, templates } of logins) {
        const list = templates === undefined ? [] : JSON.parse(templates) as object[];
        add(plugin, Object.assign({}, cfg, { templates: list }));
        for (const t of list) add('m3u', { templates: [t] }); // an M3U can hold more than one account
        // A get.php list that has no templates yet.
        const url = parseUrl(String((cfg as { url?: unknown }).url ?? '')), q = url && parseQuery(url.query);
        if (url && q && q.username && q.password) add('xtream', { base: url.origin, user: q.username, pass: q.password });
      }
      return { source: r.id, ids };
    })),
    admit(source) {
      // Best-effort availability check before a cold tune (§2.4, ARVIO #867): an uncached player_api user_info on the
      // foreground lane (no stream connection), shared by concurrent callers; any failure answers undefined (= go ahead).
      // The UI stops waiting at its ADMIT_CAP_MS (2.5 s); that does not abort the request (a sync step may need it too).
      let p = admitting.get(source);
      if (p) return p;
      p = (async (): Promise<import('./rpc').AdmitAnswer | undefined> => {
        try {
          const l = await openSession(source);
          const asked = accountSessionOf(source, l);
          const panel = l.panel; // undefined when the source answers itself
          const session = await asked;
          if (!session || l.panel !== panel) return undefined;
          const info = await accountOf(source, l, session);
          if (l.panel !== panel) return undefined; // a refresh moved the list to another account meanwhile
          tellAccount(source, info);
          setAccount(source, l, Object.assign({}, l.account, info));
          // The host meter is the source's own host: an M3U's list host need not be its entries' panel.
          const h = session === l.session ? l.host : undefined;
          if (h) meters.get(h)?.setMaxConnections(info.maxConnections);
          const out: import('./rpc').AdmitAnswer = {};
          if (info.maxConnections !== undefined) out.max = info.maxConnections;
          if (info.activeConnections !== undefined) out.active = info.activeConnections;
          return out;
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
        case 'get': await initDone; break; // the record is loaded with it
        case 'pinSet': await u.pin.set(op.pin); break;
        case 'pinClear': await u.pin.clear(); break;
        default: await (u[op.op] as (...a: unknown[]) => Promise<void>).apply(u, op.a);
      }
      return userSnapshot();
    },
    pinVerify: (pin) => need(store).user.pin.verify(pin),
    async uiSecrets(keys) {
      const b = need(backend);
      const out: Record<string, string> = {};
      await Promise.all(keys.map(async (k) => {
        const v = await b.secrets.get(UI_SECRET_PREFIX + k);
        if (v === undefined) return;
        if (v.length >= 3) secretValues.add(v); // as is: learnSecrets would read a digits-only key as a number
        out[k] = v;
      }));
      return out;
    },
    setUiSecret(key, value) {
      const s = need(backend).secrets;
      if (value === undefined) return s.del(UI_SECRET_PREFIX + key);
      if (value.length >= 3) secretValues.add(value);
      return s.set(UI_SECRET_PREFIX + key, value);
    },
    diagnostics: () => logLines.slice(),
  };

  /** Fills channels that have an epg id but no XMLTV rows from the short EPG (≤ 6/min, negative cache 8 h, ≤ 24/screen). */
  async function withShortEpg(source: SourceId, idx: readonly number[], w: EpgWindow): Promise<EpgWindow> {
    const l = live.get(source);
    const s = store;
    if (!l || !s || !l.session.epg || !l.session.epg.shortEpg || scheduler.paused()) return w;
    const sec = liveOf(source);
    if (!sec) return w;
    const extra = new Map<number, EpgProgram[]>();
    let asked = 0;
    for (let j = 0; j < idx.length && asked < ShortEpgThrottle.PER_SCREEN; j++) {
      if (w.offsets[j + 1]! > w.offsets[j]!) continue;
      const i = idx[j]!;
      if (!sec.epgId(i)) continue;
      const key = `${source}|${String(sec.rid(i))}`;
      const cached = shortCache.get(key);
      if (cached) { extra.set(j, cached); continue; }
      asked++;
      if (!throttle.take(key)) continue;
      try {
        const row = await s.row(source, 'live', i);
        const p = await l.session.epg.shortEpg(row.ref, row, signalOf(source));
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

  return { serve(port) { emit = serveRpc(port, impl); } };
}
