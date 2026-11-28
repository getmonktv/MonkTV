// PlaybackController (DESIGN §2.4, §2.6, §5.11, §5.12, §5.18): owns the single player layer, the stream lease, the zap
// debounce, the alternate-format swap, the stream-limit retry, live recovery after a drop and progress writes. The player
// itself comes from @tuo/player-web with the build's preset ('#tuo-preset'), created lazily on the first play so neither
// the engines nor the preset sit in the initial UI chunk.
// Provider connections (ARVIO #849 / #866 / #867): one stream lease per account identity (host + user + pass, from the
// saved cfg), never more than the per-source "Connection limit on this device"; the previous stream is aborted, stopped
// and released before the next one is acquired (zap, version switch, reconnect, alternate format); a cold tune on a
// limited Xtream account asks the panel once (active_cons, ≤ 2.5 s, skipped while this device holds a stream on the
// account or released one in the last RELEASE_LAG_MS); a stream released in the last RELEASE_LAG_MS (any kind) and the
// other viewers of the panel's last answer count against the account's allowance, so an open that would push the panel
// past it asks the panel and waits for our released streams to drop out instead; a zap burst costs one open; a live drop
// gets a bounded recovery (3 per channel in 5 min at 2/5/10 s) that waits for the network or, after a reset on a healthy
// network, for a free slot, instead of evicting another viewer.
import { emptyTracks, makeError, type Player, type PlayerError, type PlayerSource } from '@tuo/player-core';
import {
  RowFlag, createAccountMeter, createConnectionGuard, type BuildTarget, type ConnectionGuard, type ItemKey, type ItemRef, type LessonStore, type MediaKind,
  type PlayResolver, type RemoteId, type RowView, type SourceId, type StreamLease,
} from '@tuo/source-core';
import type { UserState } from '@tuo/catalog-store';
import type { PerfMark, PlaybackController, PlaybackState, Rect, SectionView } from '../contracts';

/** The subset of the player the controller drives (FakePlayer in tests implements it). */
export type PlayerLike = Pick<Player, 'attach' | 'load' | 'stop' | 'play' | 'pause' | 'seek' | 'getState' | 'on' | 'canPlay' | 'selectAudioTrack' | 'selectTextTrack'>;

export interface ControllerDeps {
  /** Lazily creates the player with the build's preset (muted in tests). */
  createPlayer(): Promise<PlayerLike>;
  resolvers: Readonly<Record<string, () => Promise<PlayResolver>>>;
  target: BuildTarget;
  data: {
    section(source: SourceId, kind: MediaKind): SectionView | undefined;
    row(source: SourceId, kind: MediaKind, i: number): Promise<RowView>;
    playCfg(source: SourceId): Promise<{ plugin: string; cfg: Record<string, unknown>; account?: string; maxConnections?: number; canAdmit?: boolean }>;
    /** Best-effort account availability (Xtream user_info, worker-capped at 2.5 s); undefined = no answer. */
    admit?(source: SourceId): Promise<{ active?: number; max?: number } | undefined>;
    /** Section index of a row by its ref (worker lookup over the rid column); -1 when absent. */
    indexOf?(ref: ItemRef): Promise<number>;
    user: UserState;
    setActivity(a: { playing?: boolean }): void;
  };
  /** Per-source user settings from the descriptor's `settings` (format preference, User-Agent): merged into the resolver cfg. */
  sourceSettings?(source: SourceId): Readonly<Record<string, unknown>> | undefined;
  /** Default audio / subtitle language (BCP 47 primary subtag, 'auto' / 'off' = none), applied once per session on tracksChange. */
  languages?(): { audio?: string; text?: string };
  lessons: LessonStore;
  marks(m: PerfMark): void;
  keepAwake: { on(): void; off(): void };
  /** Stream leases per account (default: a guard over per-account meters with the effective connection limit). */
  guard?: ConnectionGuard;
  /** Network state for live recovery (default: navigator.onLine and the window 'online' event). */
  network?: { online(): boolean; waitOnline(ms: number): Promise<boolean> };
  /** How long a released stream may still count on the panel (default RELEASE_LAG_MS). */
  releaseLagMs?: number;
  now?(): number;
  setTimeout?(fn: () => void, ms: number): unknown;
  clearTimeout?(h: unknown): void;
}

/** A CH± within this long of the previous press is part of a burst (it waits for the key to rest). */
export const ZAP_WINDOW_MS = 1500;
/** A CH± within this long of the last tune that opened a stream is part of the same burst too, so a run of presses with a
 *  pause in it (A-real-after R1: three slow zaps, then three fast ones 3.5 s later) still costs one open per burst. */
export const ZAP_BURST_WINDOW_MS = 4000;
/** A burst tunes once the key rested this long (OwnTV ZapTuneDelay). */
export const ZAP_DELAY_MS = 500;
export const STREAM_LIMIT_RETRY_MS = 4000;
export const PROGRESS_EVERY_MS = 10_000;
/** UI-side cap of the account check (the worker caps its request at the same 2.5 s). */
export const ADMIT_CAP_MS = 2500;
/**
 * How long the panel may still count a stream this device already closed. Measured on the real panel (A-real-after,
 * 2026-11-28): every /live request registers a connection at the 302 to the edge and a cancelled one is released
 * seconds later (active_cons 3 while the browser held 1 stream after a zap burst; a version switch's previous stream
 * counted for ~10 s; Back 2.2 s); ARVIO #866 saw 1-3 s after a channel change and 5-7 s per failed version. Released
 * streams (TS, HLS, VOD) this recent count against the account's allowance, and no cold-tune check runs inside it.
 */
export const RELEASE_LAG_MS = 10_000;
/** While our released streams may still be counted and the account has no spare slot: ask the panel this often. */
export const ROOM_POLL_MS = 1000;
/** Auto reads only panel answers this fresh (ARVIO MAX_IPTV_USAGE_AGE_MS). */
export const USAGE_FRESH_MS = 60_000;
/** Live recovery budget: 3 reconnects per channel in 5 minutes, after 2 s, 5 s and 10 s (ARVIO #867). */
export const RECONNECT_DELAYS_MS: readonly number[] = [2000, 5000, 10_000];
export const RECONNECT_WINDOW_MS = 300_000;
/** Network gone: wait this long for it to come back, then reconnect without asking the panel (ARVIO #866). */
export const OFFLINE_WAIT_MS = 30_000;
/** Reset/EOF on a healthy network (looks like an eviction): ask the panel every 3 s for up to 15 s for a free slot. */
export const EVICTION_POLL_MS = 3000;
export const EVICTION_WAIT_MS = 15_000;
const ALTERNATE_CODES = /^(UNSUPPORTED_|MANIFEST_PARSE|NETWORK_GONE)/;
/** HTTP answers that mean "this account may not open another stream now" (XC panels: 458/509; 403; 429). */
const LIMIT_STATUS = [458, 403, 509, 429];
/** A live stream that already played and fails with one of these has dropped (the same URL worked a moment ago, so a
 *  status-0 failure reported as NETWORK_CORS is a connection failure, not CORS). */
const DROP_CODES = /^(NETWORK_UNREACHABLE|NETWORK_TIMEOUT|NETWORK_OFFLINE|NETWORK_CORS|STALL_TIMEOUT|STARTUP_TIMEOUT|MANIFEST_PARSE)$/;

/** Per-source setting "Connection limit on this device" (Settings → Sources). */
export type ConnectionLimitSetting = 'auto' | '1' | '2' | '3' | 'unlimited';
export const CONNECTION_LIMIT_OPTIONS: readonly ConnectionLimitSetting[] = ['auto', '1', '2', '3', 'unlimited'];

/**
 * Stream connections this device may hold on the account (ARVIO #866 `iptvStreamPolicy`, as merged): Auto = 2 when the
 * allowance is known and the panel's last fresh answer (`latest`, under a minute old) showed 2+ free, otherwise 1 (the
 * allowance alone cannot tell whether someone else is watching right now); 1/2/3 = the choice, capped at the allowance
 * when known; unlimited = Infinity.
 */
export function effectiveLimit(setting: unknown, allowance: number | undefined, latest?: { active: number; max: number }): number {
  const a = typeof allowance === 'number' && allowance >= 1 && Number.isFinite(allowance) ? Math.floor(allowance) : undefined;
  if (setting === 'unlimited') return Infinity;
  const n = Number(setting);
  if (setting !== undefined && setting !== null && setting !== '' && Number.isInteger(n) && n >= 1) return a !== undefined ? Math.min(n, a) : n;
  // `active` counts this device's own streams too; they are never credited back, so a count that still holds one errs towards 1.
  return a !== undefined && latest && latest.max - latest.active >= 2 ? 2 : 1;
}

/** HTTP status of an engine error (`params.httpStatus` from the engine mappers; `status` kept as a fallback). */
export function httpStatusOf(e: PlayerError): number | undefined {
  const p = e.params as { httpStatus?: unknown; status?: unknown } | undefined;
  const v = p ? (typeof p.httpStatus === 'number' ? p.httpStatus : p.status) : undefined;
  return typeof v === 'number' && v > 0 ? v : undefined;
}

interface AdmitAnswer { active?: number; max?: number }
const isFull = (a: AdmitAnswer | undefined): boolean =>
  !!a && typeof a.max === 'number' && a.max > 0 && typeof a.active === 'number' && a.active >= a.max;

const defaultNetwork = (setT: (fn: () => void, ms: number) => unknown): NonNullable<ControllerDeps['network']> => ({
  online: () => typeof navigator === 'undefined' || (navigator as { onLine?: boolean }).onLine !== false,
  waitOnline: (ms) => new Promise<boolean>((resolve) => {
    const w = typeof window !== 'undefined' ? window : undefined;
    let done = false;
    const on = (): void => { if (done) return; done = true; if (w) w.removeEventListener('online', on); resolve(true); };
    if (w) w.addEventListener('online', on);
    setT(() => { if (done) return; done = true; if (w) w.removeEventListener('online', on); resolve(false); }, ms);
  }),
});

type PlayArg = Parameters<PlaybackController['play']>[0] & {
  /** row index in the section (zap context) */ idx?: number;
  /** "Play anyway" (after the explicit warning): this one attempt skips the account check and the released-session
   *  rule, and a refusal ends it with no automatic retry. Never carried into reconnects or retries. */ force?: boolean;
};

interface Session {
  token: number;
  ref: PlayArg['ref'];
  row: RowView;
  idx?: number;
  /** Pending index lookup when the caller gave none (zap waits for it). */
  idxP?: Promise<void>;
  langApplied?: boolean;
  req: PlayArg;
  alternateTried: boolean;
  limitRetried: boolean;
  /** Started by Play anyway: no automatic limit retry. */
  forced?: boolean;
  /** One-shot flags for the next start(): skip the checks (Play anyway), or the panel just answered "room". */
  skipChecks?: boolean;
  /** One-shot: the next start() asks the panel even inside the release window (limit retry, R4). */
  askFirst?: boolean;
  key: string;
  /** Account identity, effective limit and whether the panel can be asked (set by start()). */
  account?: string;
  limit?: number;
  canAdmit?: boolean;
  /** Slots the resolver saw on the first attempt (connectionLimit), reused by the alternate-format attempt. */
  free?: number;
  /** Reached 'playing' at least once (a later live failure is a drop, not a startup failure). */
  played: boolean;
  /** Inside a live recovery (between the drop and the reconnected stream playing). */
  recovering: boolean;
  /** Resolver hook for lessons that may only be stored once the attempt played (format swap). */
  onPlayed?: () => void;
}

export interface AppPlaybackController extends PlaybackController {
  /** Attaches the persistent <video> of the root player layer (§5.12: mounted once, never re-parented). */
  attachSurface(video: HTMLVideoElement | unknown): void;
  /** Channel order CH± walks (the list on screen); default: provider order of the live section. */
  setZapList(source: SourceId, order: ArrayLike<number>): void;
  /** Layout rectangle for preview/mini modes. */
  rect(): Rect | undefined;
  /** App hidden/shown (§5.12): hide saves progress, stops, releases the lease; show re-resolves. */
  setHidden(hidden: boolean): Promise<void>;
  /** Saves progress now (pause, stop, hide, zap). */
  saveProgress(): Promise<void>;
  /** Error screen actions: Retry (fresh recovery budget) and, with `force`, Play anyway (the screen shows the warning
   *  first; one attempt that skips the account check, with no automatic retry after it). */
  retry(o?: { force?: boolean }): Promise<void>;
  /** Track selection from the Player's audio/subtitle pickers. */
  selectAudio(id: string): void;
  selectText(id: string | null): void;
  /** VOD / catch-up transport: pause ⇄ resume, relative seek in seconds. */
  togglePause(): void;
  seekBy(seconds: number): void;
  /** Increments whenever new canPlay verdicts landed (cells re-read canPlay). */
  verdictRev(): number;
}

/** Containers canPlay answers for (Ext enum order); 'none' and 'other' stay 'unknown'. */
const EXT_NAMES = ['', 'ts', 'm3u8', 'mp4', 'mkv', 'avi'];
const VERDICT_KINDS: readonly MediaKind[] = ['live', 'movie', 'series'];
const sameLang = (a: string | undefined, want: string): boolean => !!a && a.toLowerCase().split(/[-_]/)[0] === want.toLowerCase().split(/[-_]/)[0];

const keyOf = (ref: { source: SourceId; kind: MediaKind; rid: RemoteId }, episode?: { rid: RemoteId }): string =>
  `${ref.source}|${ref.kind}|${String(ref.rid)}${episode ? `|e|${String(episode.rid)}` : ''}`;

export function createPlaybackController(deps: ControllerDeps): AppPlaybackController {
  const now = deps.now ?? (() => Date.now());
  const setT = deps.setTimeout ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearT = deps.clearTimeout ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const meters = new Map<string, ReturnType<typeof createAccountMeter>>();
  const guard: ConnectionGuard = deps.guard ?? createConnectionGuard((account) => {
    let m = meters.get(account);
    if (!m) { m = createAccountMeter(1); meters.set(account, m); }
    return m;
  });
  const network = deps.network ?? defaultNetwork(setT);
  const releaseLag = deps.releaseLagMs ?? RELEASE_LAG_MS;
  /** The one stream lease this controller holds (one player surface, §5.12). */
  let holder: { s: Session; lease: StreamLease; account: string } | undefined;
  /** Release times of this device's streams per account (any kind): the panel may still count them for releaseLag. */
  const released = new Map<string, number[]>();
  /** When this device last released a stream per account (the no-check window after a release). */
  const lastHeld = new Map<string, number>();
  /** The panel's last answer per account, and the other viewers in it (active − the stream we held then). */
  const usage = new Map<string, { active: number; max: number; at: number }>();
  const others = new Map<string, number>();
  /** Effective limit per account identity and source (duplicate playlists: the strictest wins). */
  const accountLimits = new Map<string, Map<SourceId, number>>();
  /** Live reconnect times per channel key (budget window). */
  const reconnects = new Map<string, number[]>();
  /** Pending cancellable waits (account check, backoff, offline wait): stop and a new play end them at once. */
  const cancels = new Set<() => void>();
  let loadAbort: AbortController | undefined;
  let lastActivity: boolean | undefined;
  const cfgCache = new Map<SourceId, Promise<Awaited<ReturnType<ControllerDeps['data']['playCfg']>>>>();
  const verdicts = new Map<string, 'yes' | 'no' | 'unknown'>();
  const subs = new Set<(s: PlaybackState) => void>();
  const zapLists = new Map<SourceId, ArrayLike<number>>();

  let player: PlayerLike | undefined;
  let playerP: Promise<PlayerLike> | undefined;
  let surface: unknown;
  let sess: Session | undefined;
  let token = 0;
  let lastZapAt = -Infinity;
  /** When the last tune opened a stream (load called): the zap burst window is measured from it. */
  let lastOpenAt = -Infinity;
  let zapTimer: unknown;
  let zapTarget: number | undefined;
  let progressTimer: unknown;
  let hiddenResume: PlayArg | undefined;
  let layoutRect: Rect | undefined;
  let hiddenLayout: PlaybackState['layout'] | undefined;
  let verdictsRev = 0;
  let warming: Promise<void> | undefined;
  const defaultOrders = new WeakMap<SectionView, { rev: number; list: Uint32Array }>();
  let st: PlaybackState = {
    status: 'idle', layout: 'hidden', live: false, currentTime: 0, duration: NaN, tracks: emptyTracks(),
    selection: { video: 'auto', audio: null, text: null }, error: null,
  };

  function set(patch: Partial<PlaybackState>): void {
    const prev = st.status;
    st = Object.assign({}, st, patch);
    if (patch.status !== undefined && patch.status !== prev) onStatus(patch.status);
    subs.forEach((cb) => { try { cb(st); } catch (_e) { /* listener */ } });
  }

  /** Background sync/EPG pause (§2.7) whenever a session may hold a stream, ready and paused included; keep-awake. */
  function onStatus(status: PlaybackState['status']): void {
    const active = !!sess && status !== 'idle' && status !== 'error' && status !== 'ended';
    if (active !== lastActivity) { lastActivity = active; deps.data.setActivity({ playing: active }); }
    if (status === 'playing') deps.keepAwake.on();
    if (status === 'paused' || status === 'ended' || status === 'idle' || status === 'error') deps.keepAwake.off();
  }

  function ensurePlayer(): Promise<PlayerLike> {
    if (!playerP) {
      playerP = deps.createPlayer().then((p) => {
        player = p;
        if (surface) p.attach(surface as never);
        p.on('statusChange', ({ status }) => {
          const s = sess;
          // With a session, 'idle' is the controller's own stop before a (re)load and 'error' is always followed by the
          // error event, which decides (recovery, retry or the error screen): neither is shown as is.
          if (s && (status === 'idle' || status === 'error')) return;
          let shown = status;
          if (s && s.recovering && (status === 'loading' || status === 'ready')) shown = 'buffering';
          const patch: Partial<PlaybackState> = { status: shown };
          if (s && status === 'playing') {
            s.recovering = false;
            if (st.error) patch.error = null;
            if (!s.played) { s.played = true; const h = s.onPlayed; s.onPlayed = undefined; if (h) { try { h(); } catch (_e) { /* lesson store */ } } }
          }
          set(patch);
          if (status === 'paused' || status === 'ended') void saveProgress();
        });
        p.on('timeUpdate', ({ currentTime, duration }) => set({ currentTime, duration }));
        p.on('tracksChange', (tracks) => { set({ tracks }); applyLanguages(p, tracks); });
        p.on('selectionChange', (selection) => set({ selection }));
        p.on('error', (e) => { void onError(e); });
        return p;
      }, (e: unknown) => { playerP = undefined; throw e; });
    }
    return playerP;
  }

  /** Default audio/subtitle language from the settings, once per session so a manual pick is never overridden. */
  function applyLanguages(p: PlayerLike, tracks: PlaybackState['tracks']): void {
    const s = sess;
    if (!s || s.langApplied || !deps.languages) return;
    const want = deps.languages();
    if (want.audio && want.audio !== 'auto' && tracks.audio.length) {
      const a = tracks.audio.find((t) => sameLang(t.language, want.audio!));
      if (a && st.selection.audio !== a.id) p.selectAudioTrack(a.id);
    }
    if (want.text && want.text !== 'off' && want.text !== 'auto' && tracks.text.length) {
      const t = tracks.text.find((x) => sameLang(x.language, want.text!));
      if (t && st.selection.text !== t.id) p.selectTextTrack(t.id);
    }
    if (tracks.audio.length || tracks.text.length) s.langApplied = true;
  }

  /** The source cfg the resolver gets: the plugin cfg (with secrets and templates) plus the user's per-source settings. */
  function resolverCfg(source: SourceId, base: Record<string, unknown>): Record<string, unknown> {
    const user = deps.sourceSettings ? deps.sourceSettings(source) : undefined;
    if (!user) return base;
    const out: Record<string, unknown> = Object.assign({}, base);
    for (const k of Object.keys(user)) {
      const v = user[k];
      if (k === 'connectionLimit' || v === undefined || v === null || v === '' || v === 'auto') continue;
      out[k] = v;
    }
    return out;
  }

  function cfgOf(source: SourceId): ReturnType<ControllerDeps['data']['playCfg']> {
    let p = cfgCache.get(source);
    if (!p) { p = deps.data.playCfg(source); cfgCache.set(source, p); p.catch(() => cfgCache.delete(source)); }
    return p;
  }

  async function saveProgress(): Promise<void> {
    const s = sess;
    if (!s || st.live || !player) return;
    const { currentTime, duration } = player.getState();
    if (!(duration > 0) || !Number.isFinite(duration) || !(currentTime > 0)) return;
    await deps.data.user.setProgress(s.key as ItemKey, { pos: currentTime, dur: duration, at: now() });
  }

  function startProgressTimer(): void {
    stopProgressTimer();
    const tick = (): void => { progressTimer = setT(() => { void saveProgress(); tick(); }, PROGRESS_EVERY_MS); };
    tick();
  }
  function stopProgressTimer(): void { if (progressTimer !== undefined) clearT(progressTimer); progressTimer = undefined; }

  /** Notes a released stream of `account` (the panel may still count it for releaseLag). */
  function noteReleased(account: string): void {
    const t = now();
    lastHeld.set(account, t);
    const l = released.get(account) ?? [];
    l.push(t);
    released.set(account, l);
  }
  /** Releases the controller's lease (only `only`'s, when given) and notes the release. */
  function releaseLease(only?: Session): void {
    const h = holder;
    if (!h || (only && h.s !== only)) return;
    holder = undefined;
    noteReleased(h.account);
    h.lease.release();
  }
  /** Release times (oldest first) of this account's streams the panel may still count (TS, HLS and VOD alike). */
  function releasedOf(account: string): number[] {
    const t = now();
    const l = (released.get(account) ?? []).filter((x) => t - x < releaseLag);
    if (l.length) released.set(account, l); else released.delete(account);
    return l;
  }
  /** True while this device holds a stream on the account or released one within releaseLag: no cold-tune check then. */
  function recentlyHeld(account: string): boolean {
    if (holder && holder.account === account) return true;
    const t = lastHeld.get(account);
    return t !== undefined && now() - t < releaseLag;
  }
  /** The panel's last answer, when it is fresh enough for Auto. */
  function freshUsage(account: string): { active: number; max: number } | undefined {
    const u = usage.get(account);
    return u && now() - u.at < USAGE_FRESH_MS ? u : undefined;
  }
  /** The account's allowance: the panel's last answer, else the stored max_connections; undefined = unknown. */
  function allowanceOf(account: string, stored: number | undefined): number | undefined {
    const u = usage.get(account);
    if (u && u.max >= 1) return u.max;
    return typeof stored === 'number' && stored >= 1 && Number.isFinite(stored) ? Math.floor(stored) : undefined;
  }
  /** Slots of the allowance left for a new stream: minus the other viewers of the last answer and our released streams. */
  function roomOf(account: string, allowance: number | undefined): number {
    return allowance === undefined ? Infinity : allowance - (others.get(account) ?? 0) - releasedOf(account).length;
  }
  /** Aborts the signal of the load in flight (a load still in preflight never opens its stream). */
  function abortLoad(): void {
    const a = loadAbort;
    loadAbort = undefined;
    if (a) { try { a.abort(); } catch (_e) { /* already aborted */ } }
  }
  function cancelWaits(): void { for (const c of Array.from(cancels)) c(); }
  /** Resolves `p`'s value, or `fallback` after `ms` or when cancelled (stop, a new play). */
  function bounded<T>(p: Promise<T> | undefined, ms: number, fallback: T): Promise<T> {
    return new Promise<T>((resolve) => {
      let done = false;
      const finish = (v: T): void => { if (done) return; done = true; cancels.delete(cancel); clearT(h); resolve(v); };
      const cancel = (): void => finish(fallback);
      const h = setT(() => finish(fallback), ms);
      cancels.add(cancel);
      if (p) p.then(finish, () => finish(fallback));
    });
  }
  /** Sleeps `ms`; false when the session was superseded or stopped meanwhile. */
  async function sleep(ms: number, s: Session): Promise<boolean> {
    await bounded<void>(undefined, ms, undefined);
    return s.token === token && sess === s;
  }
  /** The account check: active_cons / max_connections from the panel, ≤ 2.5 s, undefined when unanswered. A complete
   *  answer is kept per account: Auto reads it, and the other viewers in it (active − the stream this device holds at
   *  that moment; our released streams are not credited back, so the estimate errs high) count against the allowance. */
  async function askPanel(source: SourceId, account: string): Promise<AdmitAnswer | undefined> {
    const admit = deps.data.admit;
    let p: Promise<AdmitAnswer | undefined> | undefined;
    try { p = admit ? admit(source) : undefined; } catch (_e) { p = undefined; }
    const a = await bounded<AdmitAnswer | undefined>(p, ADMIT_CAP_MS, undefined);
    if (a && typeof a.active === 'number' && typeof a.max === 'number' && a.max > 0 && a.active >= 0) {
      usage.set(account, { active: a.active, max: a.max, at: now() });
      others.set(account, Math.max(0, a.active - (holder && holder.account === account ? 1 : 0)));
    }
    return a;
  }
  /**
   * The released-session rule (§2.4): our streams released in the last releaseLag and the other viewers of the last
   * answer count against the allowance. With no slot left, ask the panel (its answer wins: room = go), else wait until our
   * oldest released stream drops out (polling the panel every ROOM_POLL_MS when it answers), bounded by releaseLag. 'go',
   * 'stale' (superseded or stopped meanwhile) or the panel's full answer once none of ours can still be counted.
   */
  async function waitForRoom(s: Session, account: string, allowance: number | undefined): Promise<'go' | 'stale' | AdmitAnswer> {
    if (allowance === undefined) return 'go';
    for (;;) {
      if (roomOf(account, allowance) >= 1) return 'go';
      let full: AdmitAnswer | undefined;
      if (s.canAdmit) {
        const a = await askPanel(s.ref.source, account);
        if (s.token !== token || sess !== s) return 'stale';
        if (a && typeof a.active === 'number' && typeof a.max === 'number' && a.max > 0) {
          if (!isFull(a)) return 'go';
          full = a;
        }
      }
      const l = releasedOf(account);
      // Nothing of ours can still be counted: the others fill the account (or, unanswered, go ahead: best effort).
      if (!l.length) return full ?? 'go';
      const untilOldest = l[0]! + releaseLag - now();
      const wait = full ? Math.min(ROOM_POLL_MS, untilOldest) : untilOldest;
      if (!(await sleep(Math.max(1, wait), s))) return 'stale';
    }
  }
  /** Effective limit of this source, and the meter limit of its account (strictest of the sources sharing it). */
  function limitFor(source: SourceId, account: string, allowance: number | undefined): number {
    const settings = deps.sourceSettings ? deps.sourceSettings(source) : undefined;
    const l = effectiveLimit(settings ? settings.connectionLimit : undefined, allowance, freshUsage(account));
    let per = accountLimits.get(account);
    if (!per) { per = new Map(); accountLimits.set(account, per); }
    per.set(source, l);
    let min = Infinity;
    per.forEach((v) => { if (v < min) min = v; });
    return min;
  }
  function accountFullError(a: AdmitAnswer | undefined): PlayerError {
    return makeError('NETWORK_RATE_LIMITED', {
      fatal: true, phase: 'preflight', message: 'The account is full (active_cons >= max_connections): no stream was opened',
      params: { reason: 'account-full', ...(a && a.active !== undefined ? { active: a.active } : {}), ...(a && a.max !== undefined ? { max: a.max } : {}) },
    });
  }
  /** Ends the session's attempts with an error screen (Retry / Play anyway); the stream and lease are released. */
  function giveUp(s: Session, e: PlayerError): void {
    s.recovering = false;
    releaseLease(s);
    if (sess === s) set({ error: e, status: 'error' });
  }

  async function start(req: PlayArg, s: Session): Promise<void> {
    // playCfg answers { plugin, cfg, account, maxConnections, canAdmit, secrets }: only `cfg` goes to the resolver.
    const pc = await cfgOf(req.ref.source);
    if (s.token !== token) return;
    const resolverLoad = deps.resolvers[pc.plugin];
    if (!resolverLoad) throw makeError('UNSUPPORTED_FEATURE', { message: `no resolver for ${pc.plugin} in this build` });
    const resolver = await resolverLoad();
    if (s.token !== token) return;
    const account = pc.account ?? req.ref.source;
    let limit = limitFor(req.ref.source, account, allowanceOf(account, pc.maxConnections));
    s.account = account;
    s.limit = limit;
    s.canAdmit = !!pc.canAdmit && !!deps.data.admit && limit !== Infinity;
    const m = meters.get(account) ?? createAccountMeter(limit);
    m.setMaxConnections(limit);
    meters.set(account, m);
    const skip = !!s.skipChecks;
    const askFirst = !!s.askFirst;
    s.skipChecks = false;
    s.askFirst = false;
    // Close before open (§5.11): the load in flight is aborted, the player stopped (engine destroyed: fetch aborted,
    // media element unloaded) and the previous lease released before the next stream is acquired.
    abortLoad();
    if (player) await player.stop();
    if (s.token !== token) return;
    releaseLease();
    if (limit !== Infinity && !skip) {
      // Cold tune on a limited Xtream account (and the limit retry): ask the panel first, so a full line shows "account
      // full" instead of evicting another viewer (ARVIO #849/#867). Skipped while this device holds a stream on the
      // account or released one within releaseLag (zaps, version switches, reconnects): the released-session rule
      // below covers that window.
      // A reconnect inside a live recovery is not a cold tune (the eviction check already asked, or the network was gone).
      let answered = false;
      if (s.canAdmit && (askFirst || (!recentlyHeld(account) && !s.recovering))) {
        const a = await askPanel(req.ref.source, account);
        if (s.token !== token) return;
        if (isFull(a)) { giveUp(s, accountFullError(a)); return; }
        answered = !!a && typeof a.active === 'number';
        // Auto follows the answer just received (2 with 2+ free, else 1).
        if (answered) { limit = limitFor(req.ref.source, account, allowanceOf(account, pc.maxConnections)); s.limit = limit; m.setMaxConnections(limit); }
      }
      if (!answered) {
        const r = await waitForRoom(s, account, allowanceOf(account, pc.maxConnections));
        if (r === 'stale' || s.token !== token) return;
        if (r !== 'go') { giveUp(s, accountFullError(r)); return; }
      }
    }
    const lease = await guard.acquire(account, 'main');
    if (s.token !== token) { lease.release(); return; }
    holder = { s, lease, account };
    lease.onRevoke(() => {
      if (holder && holder.lease === lease) { holder = undefined; noteReleased(account); }
      if (sess === s) void stopInternal();
    });
    const ac = { aborted: false, addEventListener() { /* resolvers are pure */ }, removeEventListener() { /* noop */ } };
    const preq: import('@tuo/source-core').PlayRequest = { ref: req.ref, row: s.row };
    if (req.episode) preq.episode = req.episode;
    if (req.catchup) preq.catchup = req.catchup;
    if (req.alternate) preq.alternate = true;
    // The resolver sees the slots left once our released streams (any kind) and the other viewers are counted: at ≤ 1 it
    // picks ts, so a run of zaps never stacks HLS sessions (they outlive stop on the panel) past the account's room.
    // The alternate attempt keeps the first attempt's value: `alternate` means "the other format" of the same choice.
    const room = roomOf(account, allowanceOf(account, pc.maxConnections));
    const free = req.alternate && s.free !== undefined ? s.free
      : limit === Infinity ? Infinity : Math.max(1, Math.min(limit - releasedOf(account).length, room));
    s.free = free;
    const rctx: import('@tuo/source-core').ResolveContext<Record<string, unknown>> = {
      cfg: resolverCfg(req.ref.source, pc.cfg), target: deps.target, lessons: deps.lessons, signal: ac, connectionLimit: free,
    };
    const src: PlayerSource = await resolver.resolve(preq, rctx);
    if (s.token !== token) { releaseLease(s); return; }
    const p = await ensurePlayer();
    if (s.token !== token) { releaseLease(s); return; }
    s.onPlayed = resolver.played ? () => resolver.played!(preq, rctx) : undefined;
    const resume = !src.live ? deps.data.user.progress(s.key as ItemKey) : undefined;
    if (resume && resume.pos > 60 && !deps.data.user.isWatched(s.key as ItemKey) && src.startPosition === undefined) src.startPosition = resume.pos;
    deps.marks('zap:load-called');
    lastOpenAt = now();
    set({ live: !!src.live });
    const abort = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
    loadAbort = abort;
    try {
      await p.load(src, abort ? { signal: abort.signal } : {});
    } catch (_e) {
      // A fatal load error also arrives as the player's 'error' event, which handles it (once); aborts need nothing.
      return;
    }
    if (s.token === token) startProgressTimer();
  }

  /** Bounded live recovery after a drop (ARVIO #866 point 1, #867): stop + release first, then wait, then reacquire. */
  async function recoverLive(s: Session, e: PlayerError): Promise<void> {
    const t = now();
    const log = (reconnects.get(s.key) ?? []).filter((x) => t - x < RECONNECT_WINDOW_MS);
    if (log.length >= RECONNECT_DELAYS_MS.length) { reconnects.set(s.key, log); giveUp(s, e); return; }
    log.push(t);
    reconnects.set(s.key, log);
    s.recovering = true;
    set({ status: 'buffering', error: null });
    abortLoad();
    if (player) await player.stop();
    releaseLease(s);
    if (!(await sleep(RECONNECT_DELAYS_MS[log.length - 1]!, s))) return;
    if (!network.online()) {
      // The network is gone: wait for it (bounded), then reconnect without asking the panel.
      const back = await bounded<boolean>(network.waitOnline(OFFLINE_WAIT_MS), OFFLINE_WAIT_MS + 1000, false);
      if (s.token !== token || sess !== s) return;
      if (!back) { giveUp(s, makeError('NETWORK_OFFLINE', { fatal: true, phase: 'playback', message: 'The network did not come back' })); return; }
    } else if (s.canAdmit && e.code === 'NETWORK_UNREACHABLE') {
      // A reset or EOF on a healthy network looks like an eviction by another device: reconnect only once the panel
      // shows a free slot (our own lost connection can linger in its count), else "account full".
      const end = now() + EVICTION_WAIT_MS;
      for (;;) {
        const a = await askPanel(s.ref.source, s.account ?? s.ref.source);
        if (s.token !== token || sess !== s) return;
        // The panel just showed a free slot: the reconnect needs no second check.
        if (!isFull(a)) { if (a && typeof a.active === 'number') s.skipChecks = true; break; }
        if (now() + EVICTION_POLL_MS > end) { giveUp(s, accountFullError(a)); return; }
        if (!(await sleep(EVICTION_POLL_MS, s))) return;
      }
    }
    await run(s.req, s);
  }

  async function onError(e: PlayerError): Promise<void> {
    const s = sess;
    if (!s || !e.fatal) { set({ error: e, status: 'error' }); return; }
    const status = httpStatusOf(e);
    const refusal = e.code === 'NETWORK_FORBIDDEN' || e.code === 'NETWORK_RATE_LIMITED' || (status !== undefined && LIMIT_STATUS.indexOf(status) >= 0);
    const liveStream = s.ref.kind === 'live' && !s.req.catchup;
    const limited = (): PlayerError => makeError(e.code, Object.assign({}, e, { params: Object.assign({}, e.params, { reason: 'stream-limit' }) }));
    // 1. A live channel that already played and dropped: bounded recovery here (the player itself never reconnects).
    if (s.played && liveStream) {
      if (!refusal && (DROP_CODES.test(e.code) || (e.code === 'NETWORK_HTTP_STATUS' && status !== undefined && status >= 500))) { await recoverLive(s, e); return; }
      // A refusal on a reconnect ends it at once (ARVIO #867): no retry against a panel that says no.
      giveUp(s, refusal ? limited() : e);
      return;
    }
    set({ error: e, status: 'error' });
    // 2. Startup: one alternate-format attempt (live, catch-up URL shapes).
    if (!s.played && ALTERNATE_CODES.test(e.code) && !s.alternateTried && s.ref.kind === 'live') {
      s.alternateTried = true;
      await run(Object.assign({}, s.req, { alternate: true }), s);
      return;
    }
    // 3. Stream limit at startup: release, wait 4 s, retry once, then surface `stream-limit` (§2.4). The retry asks the
    // panel first when it can: still full → account full, with no stream request. Never after Play anyway.
    if (refusal && !s.limitRetried && !s.played && !s.forced) {
      s.limitRetried = true;
      releaseLease(s);
      if (await sleep(STREAM_LIMIT_RETRY_MS, s)) { s.askFirst = true; await run(s.req, s); }
      return;
    }
    if (refusal) set({ error: limited() });
    s.recovering = false;
    releaseLease(s);
  }

  async function run(req: PlayArg, reuse?: Session): Promise<void> {
    const t = reuse ? reuse.token : ++token;
    if (!reuse) cancelWaits();
    const row = req.row ?? (req.idx !== undefined ? await deps.data.row(req.ref.source, req.ref.kind, req.idx) : undefined);
    if (!row) throw makeError('UNSUPPORTED_FEATURE', { message: 'play() needs a row or a row index' });
    let s: Session;
    if (reuse) s = reuse;
    else {
      // Play anyway is one attempt: the session keeps the request without `force`, so reconnects and retries check again.
      const { force, ...base } = req;
      s = { token: t, ref: req.ref, row, req: base, alternateTried: false, limitRetried: false, key: keyOf(req.ref, req.episode), played: false, recovering: false };
      if (force) { s.forced = true; s.skipChecks = true; }
    }
    if (req.idx !== undefined) s.idx = req.idx;
    else if (!reuse && req.ref.kind === 'live' && deps.data.indexOf) {
      // Screens play with { ref, row } only (§5.18): the zap position comes from the worker's rid lookup, off the load path.
      s.idxP = deps.data.indexOf(req.ref).then((i) => { if (i >= 0) s.idx = i; }, () => undefined).then(() => { s.idxP = undefined; });
    }
    if (!reuse) {
      if (sess && sess !== s) await saveProgress();
      if (t !== token) return;
      sess = s;
      set({ status: 'loading', ref: req.ref, row, key: s.key as ItemKey, error: null, currentTime: 0, live: req.ref.kind === 'live' && !req.catchup,
        ...(req.catchup ? { catchup: req.catchup } : {}) });
      if (req.ref.kind === 'live') void deps.data.user.pushHistory(keyOf(req.ref) as ItemKey).catch(() => undefined);
    }
    try {
      await start(req, s);
    } catch (e) {
      if (s.token !== token) return;
      const err = e && typeof e === 'object' && 'code' in e && 'category' in e ? e as PlayerError : makeError('UNKNOWN', { message: String((e as Error)?.message ?? e) });
      await onError(err);
    }
  }

  async function stopInternal(): Promise<void> {
    token++;
    cancelWaits();
    stopProgressTimer();
    if (zapTimer !== undefined) { clearT(zapTimer); zapTimer = undefined; }
    await saveProgress();
    abortLoad();
    if (player) await player.stop();
    releaseLease();
    sess = undefined;
    deps.keepAwake.off();
    // Nothing plays any more: the layer goes back to its hidden box, so no black full-screen video stays over the screens.
    set({ status: 'idle', error: null, currentTime: 0, layout: 'hidden' });
    if (lastActivity !== false) { lastActivity = false; deps.data.setActivity({ playing: false }); }
  }

  /** Provider order of the live section without separator rows (cached per section revision). */
  function defaultOrder(source: SourceId): ArrayLike<number> | undefined {
    const sec = deps.data.section(source, 'live');
    if (!sec) return undefined;
    const hit = defaultOrders.get(sec);
    if (hit && hit.rev === sec.rev) return hit.list;
    const order = sec.order('provider');
    const out = new Uint32Array(order.length);
    let n = 0;
    for (let k = 0; k < order.length; k++) { const i = order[k]!; if (!((sec.flags[i] ?? 0) & RowFlag.separator)) out[n++] = i; }
    const list = out.subarray(0, n);
    defaultOrders.set(sec, { rev: sec.rev, list });
    return list;
  }

  const posIn = (list: ArrayLike<number>, idx: number | undefined): number => {
    if (idx === undefined) return -1;
    for (let i = 0; i < list.length; i++) if (list[i] === idx) return i;
    return -1;
  };

  /** CH± walks the list on screen (setZapList) when it contains the current channel, else the provider order. */
  function zapList(s: Session): ArrayLike<number> | undefined {
    const l = zapLists.get(s.ref.source);
    if (l && l.length && posIn(l, s.idx) >= 0) return l;
    return defaultOrder(s.ref.source);
  }

  function tuneTo(list: ArrayLike<number>, pos: number, delta: 1 | -1): void {
    const s = sess;
    if (!s || !list.length) return;
    const sec = deps.data.section(s.ref.source, 'live');
    // Separator rows never play (a list handed in by a screen may still carry one).
    let p = pos;
    for (let n = 0; sec && n < list.length && ((sec.flags[list[p]!] ?? 0) & RowFlag.separator); n++) p = (p + delta + list.length) % list.length;
    const idx = list[p]!;
    void deps.data.row(s.ref.source, 'live', idx).then((row) => run({ ref: row.ref, row, idx }));
    if (sec) set({ row: { ref: s.ref, name: sec.name(idx), ext: sec.ext[idx] ?? 0 } });
  }

  /** Verdicts for every container × kind in one pass, then one change notification (cells re-read canPlay). */
  function warmVerdicts(): void {
    if (warming) return;
    warming = ensurePlayer().then((p) => Promise.all(VERDICT_KINDS.map((kind) => Promise.all(EXT_NAMES.map((ext, code) => {
      if (!ext) return undefined;
      return p.canPlay({ url: `https://invalid.example/x.${ext}`, live: kind === 'live', hints: { filename: `x.${ext}` } })
        .then((r) => { verdicts.set(`${kind}:${code}`, r.verdict === 'no' ? 'no' : r.verdict === 'yes' ? 'yes' : 'unknown'); }, () => undefined);
    }))))).then(() => { verdictsRev++; set({}); }, () => { warming = undefined; });
  }

  const api: AppPlaybackController = {
    play: (req) => run(req as PlayArg),
    retry(o) {
      const s = sess;
      if (!s) return Promise.resolve();
      reconnects.delete(s.key); // Retry starts a fresh recovery budget
      const req: PlayArg = Object.assign({}, s.req, s.idx !== undefined ? { idx: s.idx } : {}, { force: !!(o && o.force) });
      return run(req);
    },
    zap(delta) {
      const s = sess;
      if (!s || s.ref.kind !== 'live') return;
      // The current position is still being looked up: zap once it is known.
      if (s.idx === undefined && s.idxP && zapTarget === undefined) { const w = s.idxP; void w.then(() => { if (sess === s) api.zap(delta); }); return; }
      const list = zapList(s);
      if (!list || !list.length) return;
      let pos = zapTarget;
      if (pos === undefined) {
        pos = posIn(list, s.idx);
        if (pos < 0) pos = delta > 0 ? -1 : 0;
      }
      pos = (pos + delta + list.length) % list.length;
      zapTarget = pos;
      const t = now();
      // Part of a burst: within 1.5 s of the previous press, within 4 s of the last tune that opened a stream, or a tune
      // still pending. A burst opens one stream, 500 ms after its last press; an isolated CH± tunes at once.
      const burst = t - lastZapAt < ZAP_WINDOW_MS || t - lastOpenAt < ZAP_BURST_WINDOW_MS || zapTimer !== undefined;
      lastZapAt = t;
      if (zapTimer !== undefined) { clearT(zapTimer); zapTimer = undefined; }
      if (!burst) { zapTarget = undefined; tuneTo(list, pos, delta); return; }
      const target = pos;
      zapTimer = setT(() => { zapTimer = undefined; zapTarget = undefined; tuneTo(list, target, delta); }, ZAP_DELAY_MS);
    },
    stop: () => stopInternal(),
    // Without a rect the previous preview/mini box is kept (Back from full screen to the preview pane).
    layout(mode, rect) { if (rect) layoutRect = rect; set({ layout: mode }); },
    rect: () => layoutRect,
    state: () => st,
    on(cb) { subs.add(cb); return () => { subs.delete(cb); }; },
    canPlay(row) {
      // The player's own canPlay with the build's caps table, on a synthetic source per container: all containers are
      // answered in one pass on the first call; until then 'unknown', and verdictRev() + a state notification announce them.
      const hit = verdicts.get(`${row.ref.kind}:${row.containerExt ?? row.ext}`);
      if (hit) return hit;
      warmVerdicts();
      return 'unknown';
    },
    verdictRev: () => verdictsRev,
    selectAudio(id) { if (player) player.selectAudioTrack(id); },
    selectText(id) { if (player) player.selectTextTrack(id); },
    togglePause() {
      if (!player || !sess) return;
      if (st.status === 'playing' || st.status === 'buffering') player.pause();
      else if (st.status === 'paused' || st.status === 'ready' || st.status === 'ended') void player.play().catch(() => undefined);
    },
    seekBy(seconds) {
      if (!player || !sess || st.live) return;
      const { currentTime, duration } = player.getState();
      const max = Number.isFinite(duration) && duration > 0 ? duration - 1 : Infinity;
      void player.seek(Math.max(0, Math.min(max, currentTime + seconds))).catch(() => undefined);
    },
    attachSurface(video) { surface = video; if (player) player.attach(video as never); },
    setZapList(source, order) { zapLists.set(source, order); },
    async setHidden(hidden) {
      if (hidden) {
        if (sess) { hiddenResume = Object.assign({}, sess.req, sess.idx !== undefined ? { idx: sess.idx } : {}); hiddenLayout = st.layout; await stopInternal(); }
      } else if (hiddenResume) {
        const r = hiddenResume; hiddenResume = undefined;
        const l = hiddenLayout; hiddenLayout = undefined;
        cfgCache.clear(); // re-resolve (Stalker/tmp links need it)
        if (l) set({ layout: l });
        await run(r);
      }
    },
    saveProgress,
  };
  return api;
}
