// Typed postMessage protocol between the UI thread and the data worker (DESIGN §2.7). Only plain data and ArrayBuffers
// cross it: no functions, no class instances, no closures (play-URL refresh closures stay UI-side, §2.3). The same
// protocol runs over a real Worker, over the in-thread fallback (a local port pair, §2.7 "No-worker fallback") and in
// tests.
import type {
  AddSourceResult, EpgProgram, EpisodeRow, ItemRef, MediaKind, MovieDetail, RemoteId, RowView, SeriesDetail, SourceId, SourceInput, SourceRecord,
} from '@monktv/source-core';
import type { EpgWindow, HotExport, SearchOptions, SearchResult, UserRecord, UserState } from '@monktv/catalog-store';
import type { AccountStatus, SyncStatus, TitleMatch, TitleQuery } from '../contracts';

/** Structural message port: Worker, DedicatedWorkerGlobalScope, MessagePort or the local pair below. */
export interface PortLike {
  postMessage(msg: unknown, transfer?: ArrayBuffer[]): void;
  onmessage: ((ev: { data: unknown }) => void) | null;
}

export interface InitOptions {
  /** Page protocol, so an https page classifies http: final URLs as mixed content (§2.4). */
  pageProtocol?: string;
  /** The UI thread's DeviceClass (tv vs tv-low is read from the platform API, which a worker does not have, §5.9). */
  deviceClass?: import('@monktv/source-core').DeviceClass;
}
export interface InitResult {
  sources: SourceRecord[];
  active?: SourceId;
  warnings: string[];
}

/** Account availability answered by `admit` (panel counts; best effort, they can lag). */
export interface AdmitAnswer { active?: number; max?: number }
/** The user record and the number of changes made before it: a record with a lower number is older. */
export interface UserSnapshot { n: number; rec: UserRecord }
/** What playing a source needs: the active mode's plugin and cfg (secrets and templates included), its account identity
 *  and allowance, and whether `admit` can ask the panel. */
export interface PlayCfg { plugin: string; cfg: Record<string, unknown>; account?: string; maxConnections?: number; canAdmit?: boolean;
  /** The source has no provider limit (SourceCapabilities.streamLimit). */
  unlimited?: boolean }

/** The accounts whose stream links a source has (its own one first): hashes, never a credential. */
export interface SourceAccounts { source: SourceId; ids: string[] }

/** Worker methods. Every argument and result is structured-cloneable. */
export interface HostApi {
  ping(): { pong: true; thread: 'worker' | 'ui' };
  init(o: InitOptions): Promise<InitResult>;
  addSource(input: SourceInput): Promise<AddSourceResult>;
  removeSource(id: SourceId): Promise<void>;
  setActive(id: SourceId): Promise<void>;
  hot(source: SourceId, kind: MediaKind): HotExport | undefined;
  row(source: SourceId, kind: MediaKind, i: number): Promise<RowView>;
  /** Section indexes of rows by rid (-1 when absent); one rid → index map per section generation in the worker. */
  indexOf(source: SourceId, kind: MediaKind, rids: RemoteId[]): Promise<number[]>;
  groupOf(source: SourceId, kind: MediaKind, idx: number): number[];
  detail(ref: ItemRef): Promise<MovieDetail | SeriesDetail>;
  /** Episodes of a series from the M3U (m3u-only / degraded mode, cold per-series chunks). */
  episodes(source: SourceId, series: RemoteId): Promise<EpisodeRow[]>;
  /** User EPG sources and offsets (Settings): XMLTV URLs first, then the provider's; offsets in minutes. */
  setEpgPrefs(list: EpgPrefs[]): void;
  search(q: string, o: SearchOptions): Promise<SearchResult>;
  /** Library movies that match public titles (local data only). */
  matchTitles(qs: TitleQuery[], o: { deep?: boolean; unlocked?: boolean }): Promise<TitleMatch[][]>;
  epgNowNext(source: SourceId, idx: number[]): Promise<EpgWindow>;
  epgWindow(source: SourceId, idx: number[], from: number, to: number): Promise<EpgWindow>;
  epgArchive(ref: ItemRef): Promise<EpgProgram[]>;
  refresh(source: SourceId): Promise<void>;
  /** Playback/visibility state from the UI: background sync and EPG pause while playing or hidden (§2.7, §5.11). */
  setActivity(a: { playing?: boolean; hidden?: boolean }): void;
  /** Public cfg + secrets of the active mode, for the UI-thread PlayResolver (secrets never enter a chunk, §2). */
  playCfg(source: SourceId): Promise<PlayCfg>;
  /** The Xtream accounts of the saved logins and M3U templates. It reads local data only: it opens no source and makes no
   *  request (playCfg can start a due re-probe). Rejects when one cannot be read. */
  accountIds(): Promise<SourceAccounts[]>;
  /** Best-effort account check before a cold tune (Xtream user_info: active_cons / max_connections; shared by concurrent
   *  callers, never cached). undefined = no answer (go ahead). The caller sets its own limit (the UI: ADMIT_CAP_MS). */
  admit(source: SourceId): Promise<AdmitAnswer | undefined>;
  /** The answer to a write comes once it is saved. */
  user(op: UserOp): Promise<UserSnapshot>;
  pinVerify(pin: string): Promise<boolean>;
  /** Saved values of the app's own secrets (e.g. a metadata key), kept in the secrets store under UI_SECRET_PREFIX. */
  uiSecrets(keys: string[]): Promise<Record<string, string>>;
  /** Saves one of them; without a value it is deleted. */
  setUiSecret(key: string, value?: string): Promise<void>;
  diagnostics(): string[];
}

export interface EpgPrefs {
  source: SourceId;
  /** User XMLTV URLs (Settings → EPG sources), tried before the provider's. */
  urls: string[];
  /** Per-source EPG URL override (descriptor setting `epgUrl`). */
  epgUrl?: string;
  /** Whole-source offset, minutes. */
  offsetMin: number;
  /** Per-channel offsets, rid → minutes. */
  channels: Record<string, number>;
}

type Writes = Pick<UserState, 'setFavorite' | 'pushHistory' | 'setProgress' | 'setWatched' | 'setGroups' | 'setEpgMatch'>;
/** A read, a PIN change, or one UserState write by name with its arguments. */
export type UserOp = { op: 'get' } | { op: 'pinSet'; pin: string } | { op: 'pinClear' }
  | { [M in keyof Writes]: { op: M; a: Parameters<Writes[M]> } }[keyof Writes];

/** Events the worker pushes. */
export interface HostEvents {
  status: SyncStatus;
  sources: { list: SourceRecord[]; active?: SourceId };
  /** Hot columns after a commit or a derive pass (transferable copies, §2.2 ownership table): the sections that changed,
   *  or one unchanged section when what playCfg answers changed (C4). */
  hot: HotExport;
  /** After every change, before it is saved. */
  user: UserSnapshot;
  /** A new account answer of a source; none = the last one is about another account. */
  account: { source: SourceId; account?: AccountStatus };
  /** The EPG addon (epg-addon.js) was loaded with importScripts on the first EPG ingest. */
  epgAddon: { loaded: true };
}

export type Method = keyof HostApi;
type Req = { t: 'req'; id: number; m: Method; a: unknown[] };
type Res = { t: 'res'; id: number; ok: true; v: unknown } | { t: 'res'; id: number; ok: false; e: RpcErrorData };
type Evt = { t: 'evt'; e: keyof HostEvents; v: unknown };
export interface RpcErrorData { name: string; message: string; code?: string; kind?: string }

/** Error rebuilt on the calling side; `code`/`kind` keep the typed taxonomy (StoreError, HttpError). */
export class RpcError extends Error {
  readonly code?: string;
  readonly kind?: string;
  constructor(d: RpcErrorData) {
    super(d.message);
    this.name = d.name || 'RpcError';
    if (d.code) this.code = d.code;
    if (d.kind) this.kind = d.kind;
  }
}

/** ArrayBuffers listed in a value's `transfer` field (HotExport) are moved, not copied. */
function transferOf(v: unknown): ArrayBuffer[] | undefined {
  const t = v && typeof v === 'object' ? (v as { transfer?: unknown }).transfer : undefined;
  return Array.isArray(t) && t.length && t.every((b) => b instanceof ArrayBuffer) ? (t as ArrayBuffer[]) : undefined;
}

function post(port: PortLike, msg: unknown, v: unknown): void {
  const tr = transferOf(v);
  if (tr) port.postMessage(msg, tr); else port.postMessage(msg);
}

function errData(e: unknown): RpcErrorData {
  const o = (e && typeof e === 'object' ? e : {}) as { name?: unknown; message?: unknown; code?: unknown; kind?: unknown };
  const d: RpcErrorData = { name: typeof o.name === 'string' ? o.name : 'Error', message: typeof o.message === 'string' ? o.message : String(e) };
  if (typeof o.code === 'string') d.code = o.code;
  if (typeof o.kind === 'string') d.kind = o.kind;
  return d;
}

export type HostImpl = { [M in Method]: (...a: Parameters<HostApi[M]>) => ReturnType<HostApi[M]> | Awaited<ReturnType<HostApi[M]>> };

/** Worker side: answers requests with `impl` and returns an emitter for events. */
export function serveRpc(port: PortLike, impl: HostImpl): <E extends keyof HostEvents>(e: E, v: HostEvents[E]) => void {
  port.onmessage = (ev) => {
    const msg = ev.data as Req;
    if (!msg || msg.t !== 'req') return;
    let p: Promise<unknown>;
    try {
      const fn = impl[msg.m] as (...a: unknown[]) => unknown;
      if (typeof fn !== 'function') throw new Error(`unknown method ${String(msg.m)}`);
      p = Promise.resolve(fn.apply(impl, msg.a));
    } catch (e) { p = Promise.reject(e); }
    p.then(
      (v) => {
        // A value that cannot be cloned (a function slipped in) must still answer, or the caller would wait forever.
        try { post(port, { t: 'res', id: msg.id, ok: true, v } satisfies Res, v); } catch (e) { port.postMessage({ t: 'res', id: msg.id, ok: false, e: errData(e) } satisfies Res); }
      },
      (e: unknown) => port.postMessage({ t: 'res', id: msg.id, ok: false, e: errData(e) } satisfies Res),
    );
  };
  return (e, v) => post(port, { t: 'evt', e, v } satisfies Evt, v);
}

export interface RpcClient {
  call<M extends Method>(m: M, ...a: Parameters<HostApi[M]>): Promise<Awaited<ReturnType<HostApi[M]>>>;
  on<E extends keyof HostEvents>(e: E, cb: (v: HostEvents[E]) => void): () => void;
}

/** UI side. */
export function createRpcClient(port: PortLike): RpcClient {
  let seq = 0;
  const pending = new Map<number, { resolve(v: unknown): void; reject(e: unknown): void }>();
  const subs = new Map<string, Set<(v: unknown) => void>>();
  port.onmessage = (ev) => {
    const msg = ev.data as Res | Evt;
    if (!msg) return;
    if (msg.t === 'res') {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.ok) p.resolve(msg.v); else p.reject(new RpcError(msg.e));
    } else if (msg.t === 'evt') {
      const set = subs.get(msg.e);
      if (set) set.forEach((cb) => { try { cb(msg.v); } catch (_e) { /* a listener's failure never breaks the port */ } });
    }
  };
  return {
    call(m, ...a) {
      const id = ++seq;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
        port.postMessage({ t: 'req', id, m, a } satisfies Req);
      });
    },
    on(e, cb) {
      const set = subs.get(e) ?? new Set();
      subs.set(e, set);
      set.add(cb as (v: unknown) => void);
      return () => { set.delete(cb as (v: unknown) => void); };
    },
  };
}

/**
 * Two connected ports on one thread (in-thread fallback and tests). Delivery is asynchronous (a microtask) so the
 * call order matches a real port; values are passed by reference, which is safe because both sides treat messages as
 * immutable and transferred buffers are never touched again by the sender.
 */
export function localPortPair(): [PortLike, PortLike] {
  const a: PortLike = { onmessage: null, postMessage: (m) => { void Promise.resolve().then(() => b.onmessage?.({ data: m })); } };
  const b: PortLike = { onmessage: null, postMessage: (m) => { void Promise.resolve().then(() => a.onmessage?.({ data: m })); } };
  return [a, b];
}
