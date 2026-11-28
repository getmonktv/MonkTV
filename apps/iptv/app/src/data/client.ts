// DataClient over the RPC port (DESIGN §2.7, §5.8, §5.18). UI thread only: hot columns arrive as transferable copies
// (or are read straight from IDB at start while the worker boots), everything else is a typed RPC call. The client
// never imports the data host: in the no-worker fallback the host is the same data-worker.js bundle loaded as a
// classic script on this thread (see platform/worker.ts), so the UI bundle carries no sync client.
import {
  isWatchedProgress, migrateUser, sectionFromExport, type GroupPrefs, type HotExport, type ProgressEntry, type SectionImpl, type UserRecord,
  type UserState,
} from '@tuo/catalog-store';
import type { EpisodeKey, EpisodeRow, ItemKey, ItemRef, MediaKind, RemoteId, SourceId, SourceRecord } from '@tuo/source-core';
import type { DataClient, SectionView, SyncStatus } from '../contracts';
import { createRpcClient, type EpgPrefs, type InitResult, type PortLike, type RpcClient } from './rpc';

export const PING_TIMEOUT_MS = 3000;

/** Tiny synchronous preference store (localStorage on web/TV, kv-store on native). */
export interface PrefStore { get(k: string): string | undefined; set(k: string, v: string): void }

export interface BootOptions {
  /** Creates the classic worker (`new Worker('./data-worker.js')`); may throw (file:// without access, CSP). */
  makeWorker?(): PortLike & { terminate?(): void };
  /** Starts the host on this thread and returns its port (the no-worker fallback). */
  inThread(): Promise<PortLike>;
  pingTimeoutMs?: number;
  setTimeout?(fn: () => void, ms: number): unknown;
}

export interface BootedPort { port: PortLike; rpc: RpcClient; thread: 'worker' | 'ui'; workerError?: string }

/** Worker first; no answer to `ping` within 3 s (or a throwing constructor) → the in-thread fallback (§2.7). */
export async function bootDataPort(o: BootOptions): Promise<BootedPort> {
  const setT = o.setTimeout ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  let workerError: string | undefined;
  if (o.makeWorker) {
    let w: (PortLike & { terminate?(): void }) | undefined;
    try {
      w = o.makeWorker();
      const rpc = createRpcClient(w);
      const ok = await Promise.race([
        rpc.call('ping').then((p) => p.pong === true, () => false),
        new Promise<boolean>((r) => { setT(() => r(false), o.pingTimeoutMs ?? PING_TIMEOUT_MS); }),
      ]);
      if (ok) return { port: w, rpc, thread: 'worker' };
      workerError = 'ping-timeout';
      rpc.close('worker did not answer ping');
    } catch (e) {
      workerError = (e as { name?: string }).name || 'worker-error';
    }
    try { w?.terminate?.(); } catch (_e) { /* already gone */ }
  }
  const port = await o.inThread();
  const out: BootedPort = { port, rpc: createRpcClient(port), thread: 'ui' };
  if (workerError) out.workerError = workerError;
  return out;
}

export interface DataClientOptions {
  boot: Promise<BootedPort>;
  prefs: PrefStore;
  /** UI-thread hot read straight from IDB at start (§5.8 step 2a); omitted on platforms without it. */
  readHot?(source: SourceId, kind: MediaKind): Promise<SectionImpl | undefined>;
  pageProtocol?: string;
  now?(): number;
  /** UI-side descriptors: re-attached to AddSourceResult.detection (functions do not cross postMessage). */
  descriptors?: readonly import('@tuo/source-core').SourceDescriptor[];
  /** The UI thread's DeviceClass, sent with init (the worker cannot read the TV platform version). */
  deviceClass?: import('@tuo/source-core').DeviceClass;
}

export interface AppDataClient extends DataClient {
  /** Resolves when the host answered init (sources, backend, thread). */
  readonly ready: Promise<InitResult>;
  thread(): 'worker' | 'ui' | undefined;
  /** Playing / hidden: background sync and EPG pause (§2.7). */
  setActivity(a: { playing?: boolean; hidden?: boolean }): void;
  playCfg(source: SourceId): Promise<{ plugin: string; cfg: Record<string, unknown>; account?: string; maxConnections?: number; canAdmit?: boolean; secrets: string[] }>;
  /** Best-effort account availability before a cold tune (worker `admit`). */
  admit(source: SourceId): Promise<{ active?: number; max?: number } | undefined>;
  /** Section index of a row by its ref, or -1 (worker lookup over the rid column; SectionView carries no rid, §5.18). */
  indexOf(ref: ItemRef): Promise<number>;
  /** Episodes of a series in m3u-only / degraded mode (no provider detail). */
  episodes(ref: ItemRef): Promise<readonly EpisodeRow[]>;
  /** EPG URLs and offsets from Settings, forwarded to the data host. */
  setEpgPrefs(list: EpgPrefs[]): void;
  epgAddonLoaded(): boolean;
  warnings(): readonly string[];
  diagnostics(): Promise<string[]>;
  rpc(): Promise<RpcClient>;
}

const PREF_SOURCES = 'tuo.sources';
const PREF_ACTIVE = 'tuo.active';

/** Mirror of the worker's user record: synchronous reads, writes forwarded (optimistic, then replaced by the answer). */
class RemoteUserState implements UserState {
  rec: UserRecord = migrateUser({});
  private fav = new Set<string>();
  private subs = new Set<() => void>();
  constructor(private readonly rpc: Promise<RpcClient>) {}
  apply(r: UserRecord): void { this.rec = r; this.fav = new Set(r.favorites); this.subs.forEach((cb) => { try { cb(); } catch (_e) { /* listener */ } }); }
  private send(op: Parameters<RpcClient['call']>[1] & object): Promise<void> {
    this.subs.forEach((cb) => { try { cb(); } catch (_e) { /* listener */ } });
    return this.rpc.then((c) => c.call('user', op as never)).then((r) => this.apply(r as UserRecord));
  }
  favorites(): readonly ItemKey[] { return this.rec.favorites as ItemKey[]; }
  isFavorite(k: ItemKey): boolean { return this.fav.has(k); }
  setFavorite(k: ItemKey, on: boolean): Promise<void> {
    if (on) { if (!this.fav.has(k)) { this.fav.add(k); this.rec.favorites = this.rec.favorites.concat([k]); } }
    else { this.fav.delete(k); this.rec.favorites = this.rec.favorites.filter((x) => x !== k); }
    return this.send({ op: 'favorite', k, on });
  }
  history(): readonly ItemKey[] { return this.rec.history as ItemKey[]; }
  pushHistory(k: ItemKey): Promise<void> {
    this.rec.history = [k as string].concat(this.rec.history.filter((x) => x !== k)).slice(0, 200);
    return this.send({ op: 'history', k });
  }
  progress(k: ItemKey | EpisodeKey): ProgressEntry | undefined { return this.rec.progress[k]; }
  setProgress(k: ItemKey | EpisodeKey, p: ProgressEntry): Promise<void> {
    this.rec.progress[k] = { pos: p.pos, dur: p.dur, at: p.at };
    return this.send({ op: 'progress', k, p: { pos: p.pos, dur: p.dur, at: p.at } });
  }
  isWatched(k: ItemKey | EpisodeKey): boolean {
    const m = this.rec.watched[k];
    return m !== undefined ? m === 1 : isWatchedProgress(this.rec.progress[k]);
  }
  setWatched(keys: readonly (ItemKey | EpisodeKey)[], watched: boolean): Promise<void> {
    for (const k of keys) this.rec.watched[k] = watched ? 1 : 0;
    return this.send({ op: 'watched', keys: keys.slice(), on: watched });
  }
  groups(source: SourceId): GroupPrefs { return this.rec.groups[source] ?? { hidden: [], renamed: {}, locked: [] }; }
  setGroups(source: SourceId, prefs: GroupPrefs): Promise<void> {
    const p = { hidden: prefs.hidden.slice(), renamed: Object.assign({}, prefs.renamed), locked: prefs.locked.slice(), ...(prefs.order ? { order: prefs.order.slice() } : {}) };
    this.rec.groups[source] = p;
    return this.send({ op: 'groups', source, prefs: p });
  }
  epgMatch(source: SourceId, rid: RemoteId): string | undefined { return this.rec.epg[source]?.[String(rid)]; }
  setEpgMatch(source: SourceId, rid: RemoteId, epgId: string | undefined): Promise<void> {
    return this.send(epgId === undefined ? { op: 'epgMatch', source, rid } : { op: 'epgMatch', source, rid, epgId });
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
  const subs = new Set<(s: SyncStatus) => void>();
  let addonLoaded = false;
  let warnings: string[] = [];
  const user = new RemoteUserState(rpcP);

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
  const saveRecords = (): void => {
    o.prefs.set(PREF_SOURCES, JSON.stringify(records));
    if (active !== undefined) o.prefs.set(PREF_ACTIVE, active);
  };

  // §5.8 step 2a: hot columns of the active source straight from IDB, in parallel with the worker boot.
  if (o.readHot && active) {
    const src = active;
    const rh = o.readHot;
    void Promise.all((['live', 'movie', 'series'] as MediaKind[]).map((k) => rh(src, k).then((s) => {
      if (s && !sections.has(key(src, k))) { sections.set(key(src, k), s); notify(changed(src)); }
    }, () => undefined)));
  }

  const ready: Promise<InitResult> = o.boot.then(async (b) => {
    thread = b.thread;
    const rpc = b.rpc;
    rpc.on('status', (s) => { if (s.source) statusBy.set(s.source, s); notify(s); });
    rpc.on('sources', (x) => {
      records = x.list; if (x.active !== undefined) active = x.active; else if (!records.some((r) => r.id === active)) active = records[0]?.id;
      saveRecords(); notify(changed(active));
    });
    rpc.on('hot', (x: HotExport) => {
      const prev = sections.get(key(x.source, x.kind));
      sections.set(key(x.source, x.kind), sectionFromExport(x, prev));
      notify(changed(x.source));
    });
    rpc.on('user', (u) => user.apply(u));
    rpc.on('epgAddon', () => { addonLoaded = true; });
    const initOpts: import('./rpc').InitOptions = { now: (o.now ?? Date.now)() };
    if (o.pageProtocol) initOpts.pageProtocol = o.pageProtocol;
    if (o.deviceClass) initOpts.deviceClass = o.deviceClass;
    const init = await rpc.call('init', initOpts);
    records = init.sources;
    if (init.active !== undefined) active = init.active;
    warnings = init.warnings.slice();
    saveRecords();
    user.apply(await rpc.call('user', { op: 'get' }));
    // Sections not read from IDB at start (memory backend, first run after a worker restart) come from the worker.
    if (active) {
      for (const k of ['live', 'movie', 'series'] as MediaKind[]) {
        if (sections.has(key(active, k))) continue;
        const x = await rpc.call('hot', active, k);
        if (x) sections.set(key(active, k), sectionFromExport(x));
      }
    }
    notify(changed(active));
    return init;
  });

  const call: RpcClient['call'] = (m, ...a) => rpcP.then((c) => c.call(m, ...a));

  return {
    ready,
    thread: () => thread,
    rpc: () => rpcP,
    sources: () => records,
    activeSource: () => active,
    setActiveSource(id) {
      active = id; saveRecords(); notify(changed(id));
      void call('setActive', id).then(async () => {
        for (const k of ['live', 'movie', 'series'] as MediaKind[]) {
          if (sections.has(key(id, k))) continue;
          const x = await call('hot', id, k);
          if (x) sections.set(key(id, k), sectionFromExport(x));
        }
        notify(changed(id));
      });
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
      for (const k of ['live', 'movie', 'series'] as MediaKind[]) sections.delete(key(id, k));
    },
    section: (source, kind): SectionView | undefined => sections.get(key(source, kind)),
    row: (source, kind, i) => call('row', source, kind, i),
    detail: (ref) => call('detail', ref),
    search: (q, opts) => call('search', q, opts),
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
    setActivity(a) { void rpcP.then((c) => c.call('setActivity', a)).catch(() => undefined); },
    playCfg: (source) => call('playCfg', source),
    admit: (source) => call('admit', source),
    indexOf: (ref) => call('indexOf', ref.source, ref.kind, [ref.rid]).then((r) => r[0] ?? -1),
    episodes: (ref) => call('episodes', ref.source, ref.rid),
    setEpgPrefs(list) { void call('setEpgPrefs', list).catch(() => undefined); },
    epgAddonLoaded: () => addonLoaded,
    warnings: () => warnings,
    diagnostics: () => call('diagnostics'),
  };
}
