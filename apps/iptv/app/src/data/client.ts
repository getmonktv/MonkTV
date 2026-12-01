// DataClient over the RPC port (DESIGN §2.7, §5.8, §5.18). UI thread only: hot columns arrive as transferable copies
// (or are read straight from IDB at start while the worker boots), everything else is a typed RPC call. The client
// never imports the data host: in the no-worker fallback the host is the same data-worker.js bundle loaded as a
// classic script on this thread (see platform/worker.ts), so the UI bundle carries no sync client.
import {
  isWatchedProgress, migrateUser, sectionFromExport, type GroupPrefs, type HotExport, type ProgressEntry, type SectionImpl, type UserRecord,
  type UserState,
} from '@monktv/catalog-store';
import type { EpisodeKey, EpisodeRow, ItemKey, ItemRef, MediaKind, RemoteId, SourceId, SourceRecord } from '@monktv/source-core';
import type { AccountStatus, DataClient, SectionView, SyncStatus } from '../contracts';
import { createRpcClient, type AdmitAnswer, type EpgPrefs, type InitResult, type PlayCfg, type PortLike, type RpcClient, type SourceAccounts, type UserOp, type UserSnapshot } from './rpc';

export const PING_TIMEOUT_MS = 3000;

/** Tiny synchronous preference store (localStorage on web/TV, kv-store on native). */
export interface PrefStore { get(k: string): string | undefined; set(k: string, v: string): void }

export interface BootOptions {
  /** Creates the classic worker (`new Worker('./data-worker.js')`); may throw (file:// without access, CSP). */
  makeWorker(): PortLike & { terminate(): void };
  /** Starts the host on this thread and returns its port (the no-worker fallback). */
  inThread(): Promise<PortLike>;
}

export interface BootedPort { rpc: RpcClient; thread: 'worker' | 'ui' }

/** Worker first; no answer to `ping` within 3 s (or a throwing constructor) → the in-thread fallback (§2.7). */
export async function bootDataPort(o: BootOptions): Promise<BootedPort> {
  let w: ReturnType<BootOptions['makeWorker']> | undefined;
  try {
    w = o.makeWorker();
    const rpc = createRpcClient(w);
    const ok = await Promise.race([
      rpc.call('ping').then((p) => p.pong === true, () => false),
      new Promise<boolean>((r) => { setTimeout(() => r(false), PING_TIMEOUT_MS); }),
    ]);
    if (ok) return { rpc, thread: 'worker' };
  } catch (_e) { /* no worker here */ }
  try { w?.terminate(); } catch (_e) { /* already gone */ }
  return { rpc: createRpcClient(await o.inThread()), thread: 'ui' };
}

export interface DataClientOptions {
  boot: Promise<BootedPort>;
  prefs: PrefStore;
  /** UI-thread hot read straight from IDB at start (§5.8 step 2a); omitted on platforms without it. */
  readHot?(source: SourceId, kind: MediaKind): Promise<SectionImpl | undefined>;
  pageProtocol?: string;
  /** UI-side descriptors: re-attached to AddSourceResult.detection (functions do not cross postMessage). */
  descriptors?: readonly import('@monktv/source-core').SourceDescriptor[];
  /** The UI thread's DeviceClass, sent with init (the worker cannot read the TV platform version). */
  deviceClass?: import('@monktv/source-core').DeviceClass;
}

export interface AppDataClient extends DataClient {
  /** Resolves when the host answered init (sources, warnings). */
  readonly ready: Promise<InitResult>;
  thread(): 'worker' | 'ui' | undefined;
  /** Playing / hidden: background sync and EPG pause (§2.7). */
  setActivity(a: { playing?: boolean; hidden?: boolean }): void;
  playCfg(source: SourceId): Promise<PlayCfg>;
  /** The accounts of the configured sources, from local data only (worker `accountIds`). */
  accountIds(): Promise<SourceAccounts[]>;
  /** Best-effort account availability before a cold tune (worker `admit`). */
  admit(source: SourceId): Promise<AdmitAnswer | undefined>;
  /** Episodes of a series in m3u-only / degraded mode (no provider detail). */
  episodes(ref: ItemRef): Promise<readonly EpisodeRow[]>;
  /** EPG URLs and offsets from Settings, forwarded to the data host. */
  setEpgPrefs(list: EpgPrefs[]): void;
  /** The app's own secrets in the worker's secrets store: the saved values of `keys`, and one write (no value = delete). */
  uiSecrets(keys: readonly string[]): Promise<Record<string, string>>;
  setUiSecret(key: string, value?: string): Promise<void>;
  epgAddonLoaded(): boolean;
  warnings(): readonly string[];
  diagnostics(): Promise<string[]>;
}

const KINDS: readonly MediaKind[] = ['live', 'movie', 'series'];
const PREF_SOURCES = 'tuo.sources';
const PREF_ACTIVE = 'tuo.active';
const PREF_GROUPS = 'tuo.groups';

/** Mirror of the worker's user record: synchronous reads. A write is shown at once and forwarded; until its answer comes it
 *  is made again on every record the worker sends, so a record from before it never takes it back. */
class RemoteUserState implements UserState {
  rec: UserRecord = migrateUser({});
  private fav = new Set<string>();
  private subs = new Set<() => void>();
  /** The number of the worker's record shown, and the own changes that still wait for their answer, in order. */
  private n = -1;
  private pending: ((r: UserRecord) => void)[] = [];
  // The hot columns are read before the host sends the user record: the last groups are known from the start, so a
  // locked category is not shown meanwhile.
  constructor(private readonly rpc: Promise<RpcClient>, private readonly prefs: PrefStore) {
    const groups = readJson<UserRecord['groups']>(prefs, PREF_GROUPS);
    if (groups) this.rec = migrateUser({ groups });
  }
  private saveGroups(): void {
    const v = JSON.stringify(this.rec.groups);
    if (v !== this.prefs.get(PREF_GROUPS)) this.prefs.set(PREF_GROUPS, v);
  }
  private show(): void {
    this.fav = new Set(this.rec.favorites);
    this.subs.forEach((cb) => { try { cb(); } catch (_e) { /* listener */ } });
  }
  /** A record from the worker (an event or an answer); one that is not newer than the record shown changes nothing. */
  receive(s: UserSnapshot): void {
    if (s.n <= this.n) return;
    this.n = s.n;
    this.rec = s.rec;
    for (const change of this.pending) change(this.rec);
    this.saveGroups();
    this.show();
  }
  /** `change` must give the same result when the record already has it. A change that could not be saved stays shown: the
   *  worker keeps it in memory too, and saves it with the next one. */
  private send(op: UserOp, change: (r: UserRecord) => void = () => undefined): Promise<void> {
    change(this.rec);
    this.pending.push(change);
    this.show();
    const answered = (): void => { this.pending = this.pending.filter((c) => c !== change); };
    return this.rpc.then((c) => c.call('user', op)).then((r) => { answered(); this.receive(r); }, (e: unknown) => { answered(); throw e; });
  }
  favorites(): readonly ItemKey[] { return this.rec.favorites as ItemKey[]; }
  isFavorite(k: ItemKey): boolean { return this.fav.has(k); }
  setFavorite(k: ItemKey, on: boolean): Promise<void> {
    return this.send({ op: 'setFavorite', a: [k, on] }, (r) => {
      if (!on) r.favorites = r.favorites.filter((x) => x !== k);
      else if (r.favorites.indexOf(k) < 0) r.favorites = r.favorites.concat([k]);
    });
  }
  history(): readonly ItemKey[] { return this.rec.history as ItemKey[]; }
  pushHistory(k: ItemKey): Promise<void> {
    return this.send({ op: 'pushHistory', a: [k] }, (r) => { r.history = [k as string].concat(r.history.filter((x) => x !== k)).slice(0, 200); });
  }
  progress(k: ItemKey | EpisodeKey): ProgressEntry | undefined { return this.rec.progress[k]; }
  setProgress(k: ItemKey | EpisodeKey, p: ProgressEntry): Promise<void> {
    const copy = { pos: p.pos, dur: p.dur, at: p.at };
    return this.send({ op: 'setProgress', a: [k, copy] }, (r) => { r.progress[k] = copy; });
  }
  isWatched(k: ItemKey | EpisodeKey): boolean {
    const m = this.rec.watched[k];
    return m !== undefined ? m === 1 : isWatchedProgress(this.rec.progress[k]);
  }
  setWatched(keys: readonly (ItemKey | EpisodeKey)[], watched: boolean): Promise<void> {
    const copy = keys.slice();
    return this.send({ op: 'setWatched', a: [copy, watched] }, (r) => { for (const k of copy) r.watched[k] = watched ? 1 : 0; });
  }
  groups(source: SourceId): GroupPrefs { return this.rec.groups[source] ?? { hidden: [], renamed: {}, locked: [] }; }
  setGroups(source: SourceId, prefs: GroupPrefs): Promise<void> {
    const p = { hidden: prefs.hidden.slice(), renamed: Object.assign({}, prefs.renamed), locked: prefs.locked.slice(), ...(prefs.order ? { order: prefs.order.slice() } : {}) };
    return this.send({ op: 'setGroups', a: [source, p] }, (r) => { r.groups[source] = p; });
  }
  epgMatch(source: SourceId, rid: RemoteId): string | undefined { return this.rec.epg[source]?.[String(rid)]; }
  setEpgMatch(source: SourceId, rid: RemoteId, epgId: string | undefined): Promise<void> {
    return this.send({ op: 'setEpgMatch', a: [source, rid, epgId] });
  }
  readonly pin = {
    isSet: (): boolean => !!this.rec.pin,
    set: (pin: string): Promise<void> => this.send({ op: 'pinSet', pin }),
    verify: (pin: string): Promise<boolean> => this.rpc.then((c) => c.call('pinVerify', pin)),
    clear: (): Promise<void> => this.send({ op: 'pinClear' }),
  };
  on(cb: () => void): () => void { this.subs.add(cb); return () => { this.subs.delete(cb); }; }
}

function readJson<T>(prefs: PrefStore, k: string): T | undefined {
  const raw = prefs.get(k);
  if (raw === undefined) return undefined;
  try { return JSON.parse(raw) as T; } catch (_e) { return undefined; }
}

export function createDataClient(o: DataClientOptions): AppDataClient {
  const rpcP = o.boot.then((b) => b.rpc);
  let thread: 'worker' | 'ui' | undefined;
  // Records carry only the public cfg part (secrets live in the credential record), so they may be cached in prefs
  // for a synchronous first render.
  let records: SourceRecord[] = readJson<SourceRecord[]>(o.prefs, PREF_SOURCES) ?? [];
  let active: SourceId | undefined = o.prefs.get(PREF_ACTIVE) ?? records[0]?.id;
  const sections = new Map<string, SectionImpl>();
  const statusBy = new Map<SourceId, SyncStatus>();
  const accounts = new Map<SourceId, AccountStatus>();
  /** Sources removed in this session (an id is never used again): nothing that is still on its way for them is kept. */
  const gone = new Set<SourceId>();
  const subs = new Set<(s: SyncStatus) => void>();
  let addonLoaded = false;
  let warnings: string[] = [];
  const user = new RemoteUserState(rpcP, o.prefs);

  const key = (s: SourceId, k: MediaKind): string => `${s}|${k}`;
  const notify = (s: SyncStatus): void => { subs.forEach((cb) => { try { cb(s); } catch (_e) { /* listener */ } }); };
  // `sync.status()` feeds useSyncExternalStore, so it must return the same object until something changes (a fresh
  // object per call loops React, error #185). `changed()` swaps in a copy, so subscribers that key on identity re-read
  // sections and records after a hot-column load or a source change that is not a worker status event.
  const idleNone: SyncStatus = { phase: 'idle' };
  const statusOf = (s: SourceId | undefined): SyncStatus => {
    if (!s) return idleNone;
    let st = statusBy.get(s);
    if (!st) { st = { source: s, phase: 'idle' }; statusBy.set(s, st); }
    return st;
  };
  const changed = (s: SourceId | undefined): SyncStatus => {
    if (!s) return idleNone;
    const st: SyncStatus = { ...statusOf(s) };
    statusBy.set(s, st);
    return st;
  };
  const forget = (id: SourceId): void => {
    gone.add(id);
    statusBy.delete(id);
    accounts.delete(id);
    for (const k of KINDS) sections.delete(key(id, k));
  };
  const setRecords = (list: SourceRecord[]): void => {
    for (const r of records) if (!list.some((x) => x.id === r.id)) forget(r.id);
    records = list;
  };
  const saveRecords = (): void => {
    o.prefs.set(PREF_SOURCES, JSON.stringify(records));
    if (active !== undefined) o.prefs.set(PREF_ACTIVE, active);
  };

  // §5.8 step 2a: hot columns of the active source straight from IDB, in parallel with the worker boot.
  if (o.readHot && active) {
    const src = active;
    const rh = o.readHot;
    void Promise.all(KINDS.map((k) => rh(src, k).then((s) => {
      if (s && !gone.has(src) && !sections.has(key(src, k))) { sections.set(key(src, k), s); notify(changed(src)); }
    }, () => undefined)));
  }

  const call: RpcClient['call'] = (m, ...a) => rpcP.then((c) => c.call(m, ...a));
  const loadMissing = async (source: SourceId): Promise<void> => {
    for (const k of KINDS) {
      if (sections.has(key(source, k))) continue;
      const x = await call('hot', source, k);
      // A hot event may have come first: it is newer.
      if (x && !gone.has(source) && !sections.has(key(source, k))) sections.set(key(source, k), sectionFromExport(x));
    }
  };

  const ready: Promise<InitResult> = o.boot.then(async (b) => {
    thread = b.thread;
    const rpc = b.rpc;
    rpc.on('status', (s) => {
      if (s.source && gone.has(s.source)) return;
      if (s.source) statusBy.set(s.source, s);
      notify(s);
    });
    rpc.on('sources', (x) => {
      setRecords(x.list); active = x.active; // the host sends an active id whenever the list is not empty
      saveRecords(); notify(changed(active));
    });
    rpc.on('hot', (x: HotExport) => {
      if (gone.has(x.source)) return;
      // Always a new object: the controller reads playCfg again when it changes.
      sections.set(key(x.source, x.kind), sectionFromExport(x));
      notify(changed(x.source));
    });
    rpc.on('user', (s) => user.receive(s));
    rpc.on('account', (x) => {
      if (gone.has(x.source)) return;
      if (x.account) accounts.set(x.source, x.account); else accounts.delete(x.source);
      notify(statusOf(x.source)); // the same status object: only who shows accounts draws again
    });
    rpc.on('epgAddon', () => { addonLoaded = true; });
    const initOpts: import('./rpc').InitOptions = {};
    if (o.pageProtocol) initOpts.pageProtocol = o.pageProtocol;
    if (o.deviceClass) initOpts.deviceClass = o.deviceClass;
    const init = await rpc.call('init', initOpts);
    setRecords(init.sources);
    if (init.active !== undefined) active = init.active;
    warnings = init.warnings.slice();
    saveRecords();
    user.receive(await rpc.call('user', { op: 'get' }));
    // Sections not read from IDB at start (memory backend, first run after a worker restart) come from the worker.
    if (active) await loadMissing(active);
    notify(changed(active));
    return init;
  });

  return {
    ready,
    thread: () => thread,
    sources: () => records,
    activeSource: () => active,
    setActiveSource(id) {
      active = id; saveRecords(); notify(changed(id));
      void call('setActive', id).then(() => loadMissing(id)).then(() => { notify(changed(id)); });
    },
    async addSource(input) {
      await ready;
      const res = await call('addSource', input);
      const det = 'detection' in res ? res.detection as { descriptor: { id: string } } : undefined;
      const d = det && o.descriptors ? o.descriptors.find((x) => x.id === det.descriptor.id) : undefined;
      if (det && d) det.descriptor = d;
      return res;
    },
    async removeSource(id) {
      await call('removeSource', id);
      forget(id);
    },
    section: (source, kind): SectionView | undefined => sections.get(key(source, kind)),
    row: (source, kind, i) => call('row', source, kind, i),
    detail: (ref) => call('detail', ref),
    groupOf: (source, kind, idx) => call('groupOf', source, kind, idx),
    account: (source) => accounts.get(source),
    search: (q, opts) => call('search', q, opts),
    matchTitles: (qs, opts) => call('matchTitles', qs.slice(), opts ?? {}),
    epg: {
      nowNext: (source, idx) => call('epgNowNext', source, idx.slice()),
      window: (source, idx, from, to) => call('epgWindow', source, idx.slice(), from, to),
      archive: (ref) => call('epgArchive', ref),
    },
    user,
    sync: {
      status: () => statusOf(active),
      refresh: (source) => call('refresh', source),
      on(cb) { subs.add(cb); return () => { subs.delete(cb); }; },
    },
    setActivity(a) { void call('setActivity', a).catch(() => undefined); },
    playCfg: (source) => call('playCfg', source),
    accountIds: () => call('accountIds'),
    admit: (source) => call('admit', source),
    indexOf: (ref) => call('indexOf', ref.source, ref.kind, [ref.rid]).then((r) => r[0] ?? -1),
    episodes: (ref) => call('episodes', ref.source, ref.rid),
    setEpgPrefs(list) { void call('setEpgPrefs', list).catch(() => undefined); },
    uiSecrets: (keys) => ready.then(() => call('uiSecrets', keys.slice())),
    setUiSecret: (key, value) => ready.then(() => call('setUiSecret', key, value)),
    epgAddonLoaded: () => addonLoaded,
    warnings: () => warnings,
    diagnostics: () => call('diagnostics'),
  };
}
