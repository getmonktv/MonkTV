// PlaybackController (DESIGN §2.4, §2.6, §5.11, §5.12, §5.18): owns the single player layer, the stream lease, the zap
// debounce, the alternate-format swap, the stream-limit retry, live recovery after a drop and progress writes. The player
// itself comes from @tuo/player-web with the build's preset ('#tuo-preset'), created lazily on the first play so neither
// the engines nor the preset sit in the initial UI chunk.
// One Session object per play holds its request, phase and account facts for all its attempts (first, alternate format,
// limit retry, reconnect). The object is the generation: begin() and stop() replace `sess` before they await anything, and
// work for `s` goes on after an await only while sess === s. begin() starts a session, or keeps its request for show while
// the app is hidden; attempt() tries once to open its stream, admitOpen() is the one gate, closeStream() the one close
// sequence, and onStatus() alone drives background sync and keep-awake.
// Which play action is the newest is decided here alone. `pending` is the newest press or CH± whose session has not
// started: whatever is newer replaces it, so after each wait it goes on only while it is still `pending`. A stream opens
// only when nothing is pending: else it waits, and then passes the checks again. `owner` is the press whose screen still
// has to show the session (it passed a signal): an abort, or a newer press that plays nothing, stops that session.
// Provider connections (ARVIO #849 / #866 / #867): one stream lease, taken on the account identity (host + user + pass,
// from the saved cfg), never more than the per-source "Connection limit on this device"; the previous stream is aborted,
// stopped and released before the next one is acquired (zap, version switch, reconnect, alternate format). Every open on
// a limited account that can be asked (Xtream, an M3U of Xtream entries) asks the panel first (active_cons, <= 2.5 s),
// except Play anyway and a reconnect with local room: it opens only when the panel's count + 1 fits the allowance and
// this device's streams the panel may still count (released in the last RELEASE_WAIT_MAX_MS, panels release a cancelled
// /live seconds later) + 1 fit the device limit; otherwise it polls while those streams may still be counted ("freeing
// the previous channel") and shows "account full" only when the other viewers alone fill the account. Without a panel
// answer the local estimate decides: released streams (RELEASE_LAG_MS, or UNASKED_RELEASE_LAG_MS without a panel to ask)
// and the other viewers count against min(device limit, allowance). A zap burst costs one open; a live drop gets a
// bounded recovery (3 per channel in 5 min at 2/5/10 s) that waits for the network or, after a reset on a healthy
// network, for a free slot, instead of evicting another viewer. While the app is hidden nothing opens.
import { classifyError, emptyTracks, makeError, type Player, type PlayerError, type PlayerSource } from '@tuo/player-core';
import {
  RowFlag, accountIdentity, createAccountMeter, createConnectionGuard, parseXtreamStreamPath, type BuildTarget, type ConnectionGuard, type LessonStore, type MediaKind,
  type PlayResolver, type RowView, type SourceId, type StreamLease,
} from '@tuo/source-core';
import type { UserState } from '@tuo/catalog-store';
import type { EpisodeKey, ItemKey, ItemRef, PerfMark, PlaybackController, PlaybackState, PlayTarget, Rect, SectionView } from '../contracts';
import { episodeKeyOf, itemKeyOf, shouldResume } from '../data/item-key';
import type { AdmitAnswer, PlayCfg, SourceAccounts } from '../data/rpc';
import { perSection } from '../data/section-memo';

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
    /** Where the playing channel is after a refresh (no provider request), or -1. */
    indexOf(ref: ItemRef): Promise<number>;
    playCfg(source: SourceId): Promise<PlayCfg>;
    /** The accounts of the configured sources, from local data only (it starts no request). */
    accountIds(): Promise<SourceAccounts[]>;
    /** Best-effort account availability (Xtream user_info; concurrent callers share one request); undefined = no answer.
     *  The worker has no limit of its own: ADMIT_CAP_MS bounds the wait. */
    admit?(source: SourceId): Promise<AdmitAnswer | undefined>;
    user: UserState;
    setActivity(a: { playing?: boolean }): void;
  };
  /** Per-source user settings from the descriptor's `settings` (format preference, User-Agent): merged into the resolver cfg. */
  sourceSettings?(source: SourceId): Readonly<Record<string, unknown>> | undefined;
  /** Default audio / subtitle language (BCP 47 primary subtag, 'auto' / 'off' = none), applied once per session on tracksChange. */
  languages?(): { audio?: string; text?: string };
  /** The parental rule right now (data/access.ts): CH± never opens such a live row, whatever list it walks. */
  blocked?(source: SourceId, idx: number): boolean;
  lessons: LessonStore;
  marks(m: PerfMark): void;
  keepAwake: { on(): void; off(): void };
  /** The data layer's router, where both run on one thread: resolve() may ask a portal for a link (Stalker). */
  http?(): import('@tuo/source-core').HttpRouter | undefined;
  /** Stream leases per account (default: a guard with one slot). */
  guard?: ConnectionGuard;
  /** Network state for live recovery (default: navigator.onLine and the global 'online' event); the recovery bounds
   *  the wait. */
  network?: { online(): boolean; waitOnline(): Promise<boolean> };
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
/** How long an open waits for the account check. The only limit of 2.5 s: the worker's request goes on, and a later
 *  check that starts meanwhile shares it. */
export const ADMIT_CAP_MS = 2500;
/**
 * How long the panel may still count a stream this device already closed. Measured on the real panel (A-real-after,
 * 2026-11-28): every /live request registers a connection at the 302 to the edge and a cancelled one is released
 * seconds later (active_cons 3 while the browser held 1 stream after a zap burst; a version switch's previous stream
 * counted for ~10 s; Back 2.2 s); ARVIO #866 saw 1-3 s after a channel change and 5-7 s per failed version. Released
 * streams (TS, HLS, VOD) this recent count against min(device limit, allowance) in the local estimate (format choice,
 * and the open gate when the panel does not answer).
 */
export const RELEASE_LAG_MS = 10_000;
/** A panel that still counts streams this device released is polled this long after the newest of them before the
 *  wait ends ("account full" only for other viewers): the real panel took 16.8 s from Stop to active_cons 0. */
export const RELEASE_WAIT_MAX_MS = 20_000;
/** No panel to ask (plain M3U, Stalker): a stream released this recently still counts against the device limit (ARVIO
 *  #866: 1-3 s after a channel change; Back 2.2 s on the real panel). */
export const UNASKED_RELEASE_LAG_MS = 3000;
/** While our released streams may still be counted and the account has no spare slot: ask the panel this often. */
export const ROOM_POLL_MS = 1000;
/** Auto reads only panel answers this fresh (ARVIO MAX_IPTV_USAGE_AGE_MS). */
export const USAGE_FRESH_MS = 60_000;
/** Live recovery budget: 3 reconnects per channel in 5 minutes, after 2 s, 5 s and 10 s (ARVIO #867). */
export const RECONNECT_DELAYS_MS: readonly number[] = [2000, 5000, 10_000];
export const RECONNECT_WINDOW_MS = 300_000;
/** Network gone: wait this long for it to come back, then reconnect without the eviction check (ARVIO #866). */
export const OFFLINE_WAIT_MS = 30_000;
/** Reset/EOF on a healthy network (looks like an eviction): ask the panel every 3 s for up to 15 s for a free slot. */
export const EVICTION_POLL_MS = 3000;
export const EVICTION_WAIT_MS = 15_000;
const ALTERNATE_CODES = /^(UNSUPPORTED_|MANIFEST_PARSE|NETWORK_GONE)/;
/** A live stream that already played and fails with one of these has dropped (the same URL worked a moment ago, so a
 *  status-0 failure reported as NETWORK_CORS is a connection failure, not CORS). */
const DROP_CODES = /^(NETWORK_UNREACHABLE|NETWORK_TIMEOUT|NETWORK_OFFLINE|NETWORK_CORS|STALL_TIMEOUT|STARTUP_TIMEOUT|MANIFEST_PARSE)$/;

/**
 * Stream connections this device may hold on the account, from the per-source setting "Connection limit on this device"
 * (Settings → Sources: 'auto', '1', '2', '3', 'unlimited') (ARVIO #866 `iptvStreamPolicy`, as merged): Auto = 2 when the
 * allowance is known and the panel's last fresh answer (`latest`, under a minute old) showed 2+ free, otherwise 1 (the
 * allowance alone cannot tell whether someone else is watching right now); 1/2/3 = the choice, capped at the allowance
 * when known; unlimited = Infinity.
 */
export function effectiveLimit(setting: unknown, allowance: number | undefined, latest?: Counts): number {
  const a = typeof allowance === 'number' && allowance >= 1 && Number.isFinite(allowance) ? Math.floor(allowance) : undefined;
  if (setting === 'unlimited') return Infinity;
  const n = Number(setting);
  if (Number.isInteger(n) && n >= 1) return a !== undefined ? Math.min(n, a) : n;
  // `latest.active` = the other viewers: our released streams are credited back as far as the last answers allow, so a
  // count that may still hold one of ours errs towards 1.
  return a !== undefined && latest && latest.max - latest.active >= 2 ? 2 : 1;
}

/** A complete panel answer: the gate, the estimates and the eviction check only use those. */
interface Counts { active: number; max: number }
const isComplete = (a: AdmitAnswer | undefined): a is Counts =>
  !!a && typeof a.active === 'number' && typeof a.max === 'number' && a.max > 0 && a.active >= 0;

const defaultNetwork: NonNullable<ControllerDeps['network']> = {
  online: () => typeof navigator === 'undefined' || (navigator as { onLine?: boolean }).onLine !== false,
  // Without an event target (React Native) the caller's bound ends the wait.
  waitOnline: () => new Promise<boolean>((resolve) => {
    if (typeof addEventListener === 'function') addEventListener('online', () => { resolve(true); }, { once: true });
  }),
};

/** A request with the section its index belongs to: a refresh replaces the object, and its rows may have moved. */
type Req = PlayTarget & { of?: SectionView | undefined };

/** A press that reads its request, or a CH± (`steps` from the playing channel) whose key rests (timer) or that reads its
 *  row. `done` is when it stops being the pending one. */
interface Pending { steps?: number; timer?: ReturnType<typeof setTimeout>; done: Promise<void>; end(): void }

/** What the playlists on one account share (DESIGN §2.4). */
interface Account {
  id: string;
  /** When our last streams (TS, HLS and VOD alike) were released, oldest first: the panel may still count them. */
  released: number[];
  /** The panel's last complete answer. `active` = the other viewers: our released streams are credited back. */
  usage?: Counts & { at: number };
  /** Effective limit per source: the strictest wins. */
  limits: Map<SourceId, number>;
}

/** One play and all its attempts. The object is the generation: work for `s` is current while sess === s. */
interface Session {
  langApplied?: boolean;
  req: Req;
  /** Its stream was closed while the app was hidden, after an error or the end of a film: only the user starts it again. */
  closed?: boolean;
  alternateTried: boolean;
  /** The one automatic retry after a limit answer is spent (Play anyway starts without it). */
  limitRetried: boolean;
  key: ItemKey | EpisodeKey;
  /** Set by every start(): the account, its stored allowance, the effective limit (which follows each complete answer)
   *  and whether the panel can be asked. */
  account: Account;
  max?: number;
  limit: number;
  canAdmit: boolean;
  /** The sources whose account the stream uses, the one asked first: the request's own, or for a direct link those it is
   *  an Xtream URL of. Nobody's link has none: no limit, no account check, and a refusal is not about connections. */
  payers: readonly SourceId[];
  /** The source has no provider limit: only a number set by the user applies. */
  unlimited?: boolean;
  /** Slots the resolver saw on the first attempt (connectionLimit), reused by the alternate-format attempt. */
  free?: number;
  /** 'starting' until it first plays (a later live failure is a drop, not a startup failure); 'recovering' between a live
   *  drop and the reconnected stream playing. */
  phase: 'starting' | 'playing' | 'recovering';
  /** Resolver hook for lessons that may only be stored once the attempt played (format swap). */
  onPlayed?: () => void;
}

/** `skip`: Play anyway's one attempt without the open gate. `alternate`: the other format of the same choice. */
interface AttemptOptions { skip?: boolean; alternate?: boolean }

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
}

/** Containers canPlay answers for (Ext enum order); 'none' and 'other' stay 'unknown'. */
const EXT_NAMES = ['', 'ts', 'm3u8', 'mp4', 'mkv', 'avi'];
/** A source's sections: a refresh replaces their objects. */
const KINDS: readonly MediaKind[] = ['live', 'movie', 'series'];
const sameLang = (a: string | undefined, want: string): boolean => !!a && a.toLowerCase().split(/[-_]/)[0] === want.toLowerCase().split(/[-_]/)[0];

/** Provider order of a live section without separator rows. */
const defaultOrder = perSection((sec) => sec.order('provider').filter((i) => !((sec.flags[i] ?? 0) & RowFlag.separator)));

export function createPlaybackController(deps: ControllerDeps): AppPlaybackController {
  // One player surface, so one stream slot; the open gate enforces the account and device limits.
  const guard: ConnectionGuard = deps.guard ?? createConnectionGuard(createAccountMeter(1));
  const network = deps.network ?? defaultNetwork;
  /** The one stream lease this controller holds (one player surface, §5.12). Not `counted` once the panel refused its
   *  stream with the max-connections answer (458/509): no connection registered, nothing of ours lingers in its count.
   *  Without `lease` once revoked: the guard has taken it back, its stream is still to be closed and counted. */
  let holder: { s: Session; lease?: StreamLease; counted: boolean } | undefined;
  const accounts = new Map<string, Account>();
  /** Live reconnect times per channel key (budget window). */
  const reconnects = new Map<string, number[]>();
  /** Pending cancellable waits (account check, backoff, offline wait): stop and a new play end them at once. */
  const cancels = new Set<() => void>();
  let loadAbort: AbortController | undefined;
  let lastActivity = false;
  /** playCfg per source and the section objects (`of`) read when it was asked: a refresh replaces them, so a newer
   *  catalog asks again. */
  const cfgCache = new Map<SourceId, { p: Promise<PlayCfg>; of: readonly unknown[] }>();
  /** The cfg a row first opened with: every later attempt on the same row object keeps it (its locator matches it). */
  const rowCfg = new WeakMap<RowView, PlayCfg>();
  const verdicts = new Map<string, 'yes' | 'no' | 'unknown'>();
  const subs = new Set<(s: PlaybackState) => void>();
  const zapLists = new Map<SourceId, ArrayLike<number>>();

  let player: PlayerLike | undefined;
  let playerP: Promise<PlayerLike> | undefined;
  let surface: unknown;
  let sess: Session | undefined;
  let lastZapAt = -Infinity;
  /** When the last tune opened a stream (load called): the zap burst window is measured from it. */
  let lastOpenAt = -Infinity;
  let pending: Pending | undefined;
  /** Also the pending press, when the session is one that an older press opened and nobody shows yet. */
  let owner: Pending | undefined;
  let progressTimer: ReturnType<typeof setInterval> | undefined;
  /** The app is hidden: no play starts. Show runs the newest one (what hide stopped, or a play made since) and restores
   *  the layout that hide replaced with 'hidden', unless a screen chose one meanwhile. What hide found in an error, or a
   *  film that had ended, is not saved. */
  let hidden = false;
  let resume: { req: Req; layout?: PlaybackState['layout'] } | undefined;
  let layoutRect: Rect | undefined;
  let verdictsRev = 0;
  let warming = false;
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
          // 'idle' is the controller's own stop (only stopInternal publishes it) and 'error' is always followed by the
          // error event, which decides (recovery, retry or the error screen): neither is shown as is, and nothing is
          // without a session (a stop in progress) or after its stream was closed.
          if (!s || s.closed || status === 'idle' || status === 'error') return;
          const patch: Partial<PlaybackState> = { status: s.phase === 'recovering' && (status === 'loading' || status === 'ready') ? 'buffering' : status };
          if (status === 'playing') {
            if (st.error) patch.error = null;
            if (s.phase === 'starting' && s.onPlayed) { try { s.onPlayed(); } catch (_e) { /* lesson store */ } }
            s.phase = 'playing';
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

  function cfgOf(source: SourceId): Promise<PlayCfg> {
    const of = KINDS.map((k) => deps.data.section(source, k));
    const hit = cfgCache.get(source);
    if (hit && hit.of.every((x, i) => x === of[i])) return hit.p;
    const e = { p: new Promise<PlayCfg>((resolve) => { resolve(deps.data.playCfg(source)); }), of };
    cfgCache.set(source, e);
    e.p.catch(() => { if (cfgCache.get(source) === e) cfgCache.delete(source); });
    return e.p;
  }

  /**
   * The configured sources whose account a direct link uses: it is an Xtream URL of their host, user and password. Only
   * local data answers. A failure is not "nobody's": it fails the play, or the link could pass that account's limit. A
   * redirect to an account cannot be seen here.
   */
  async function payersOf(url: string): Promise<SourceId[]> {
    const x = parseXtreamStreamPath(url);
    const id = x ? accountIdentity('xtream', { base: x.base, user: x.u, pass: x.p }) : undefined;
    if (!id) return [];
    const mine = (await deps.data.accountIds()).filter((a) => a.ids.indexOf(id) >= 0);
    const first = mine.find((a) => a.ids[0] === id);     // an M3U can hold other accounts than its own
    return (first ? [first].concat(mine.filter((a) => a !== first)) : mine).map((a) => a.source);
  }

  async function saveProgress(): Promise<void> {
    const s = sess;
    if (!s || st.live || !player) return;
    const { currentTime, duration } = player.getState();
    if (!(duration > 0) || !Number.isFinite(duration) || !(currentTime > 0)) return;
    try { await deps.data.user.setProgress(s.key, { pos: currentTime, dur: duration, at: Date.now() }); } catch (_e) { /* storage: playback goes on */ }
  }

  /** Releases the lease and, when its stream counts, notes the release (the panel may still count it for a while). */
  function releaseLease(): void {
    const h = holder;
    if (!h) return;
    holder = undefined;
    if (h.counted) h.s.account.released = releasedWithin(h.s.account, RELEASE_WAIT_MAX_MS).concat(Date.now());
    if (h.lease) h.lease.release();
  }
  /** The close of close-before-open (§5.11): aborts the load (one still in preflight never opens its stream), stops the
   *  player (engine destroyed: fetch aborted, media element unloaded), then releases the lease held when the close began,
   *  never a newer one. */
  async function closeStream(): Promise<void> {
    const h = holder;
    if (loadAbort) loadAbort.abort();
    loadAbort = undefined;
    if (player) await player.stop();
    if (holder === h) releaseLease();
  }
  function accountOf(id: string): Account {
    let a = accounts.get(id);
    if (!a) { a = { id, released: [], limits: new Map() }; accounts.set(id, a); }
    return a;
  }
  /** Release times (oldest first) of this account's streams released less than `ms` ago. */
  function releasedWithin(a: Account, ms: number): number[] {
    const t = Date.now();
    return a.released.filter((x) => t - x < ms);
  }
  /** The account's allowance: the panel's last answer, else the stored max_connections; undefined = unknown. */
  function allowanceOf(s: Session): number | undefined {
    const u = s.account.usage;
    if (u && u.max >= 1) return u.max;
    return typeof s.max === 'number' && s.max >= 1 && Number.isFinite(s.max) ? Math.floor(s.max) : undefined;
  }
  /** Local estimate of the slots left for a new stream: min(device limit, allowance − the other viewers of the last
   *  answer, however old) − our streams released within `lag` (no stream is held when it is read: close before open). */
  function roomOf(s: Session, lag: number): number {
    const budget = Math.min(s.limit, (allowanceOf(s) ?? Infinity) - (s.account.usage?.active ?? 0));
    return budget - releasedWithin(s.account, lag).length;
  }
  function cancelWaits(): void { for (const c of Array.from(cancels)) c(); }
  function endPending(): void {
    const p = pending;
    pending = undefined;
    if (p) { clearTimeout(p.timer); p.end(); }
  }
  function newPending(steps?: number): Pending {
    endPending();
    let end = (): void => undefined;
    const done = new Promise<void>((r) => { end = r; });
    return pending = { ...(steps === undefined ? {} : { steps }), done, end };
  }
  /** Resolves `p`'s value, or `fallback` after `ms` or when cancelled (stop, a new play). */
  function bounded<T>(p: Promise<T> | undefined, ms: number, fallback: T): Promise<T> {
    return new Promise<T>((resolve) => {
      let done = false;
      const finish = (v: T): void => { if (done) return; done = true; cancels.delete(cancel); clearTimeout(h); resolve(v); };
      const cancel = (): void => finish(fallback);
      const h = setTimeout(() => finish(fallback), ms);
      cancels.add(cancel);
      if (p) p.then(finish, () => finish(fallback));
    });
  }
  /** Sleeps `ms`; false when the session was superseded or stopped meanwhile. */
  async function sleep(ms: number, s: Session): Promise<boolean> {
    await bounded<void>(undefined, ms, undefined);
    return sess === s;
  }
  /**
   * The account check: active_cons / max_connections from the panel, <= 2.5 s, undefined when unanswered. It is only
   * asked with no stream held (close before open), so a complete answer counts the other viewers plus those of our r
   * streams released in the last RELEASE_WAIT_MAX_MS it may still include: active − r <= others <= active. With r = 0 it
   * is exact, else the previous estimate is kept inside those bounds (a viewer who left lowers it, one who joined raises
   * it). Auto reads the same estimate, so a zap run does not flip it to 1.
   */
  async function askPanel(s: Session): Promise<AdmitAnswer | undefined> {
    const admit = deps.data.admit;
    let p: Promise<AdmitAnswer | undefined> | undefined;
    try { p = admit ? admit(s.payers[0]!) : undefined; } catch (_e) { p = undefined; }
    const a = await bounded<AdmitAnswer | undefined>(p, ADMIT_CAP_MS, undefined);
    if (isComplete(a)) {
      const acc = s.account, r = releasedWithin(acc, RELEASE_WAIT_MAX_MS).length;
      acc.usage = { active: Math.min(a.active, Math.max(a.active - r, acc.usage?.active ?? 0)), max: a.max, at: Date.now() };
    }
    return a;
  }
  /** Shows "freeing the previous channel" while the open gate waits for the panel to drop our released stream. */
  function waiting(s: Session, on: boolean): void {
    const v = on ? 'previous-stream' as const : undefined;
    if (sess === s && st.waiting !== v) set({ waiting: v });
  }
  /**
   * The open gate (§2.4, ARVIO #849): runs before every open on a limited account (not after Play anyway).
   * - The panel can be asked (Xtream, an M3U of Xtream entries): every open asks, except a reconnect inside a live
   *   recovery while the local estimate has room. The panel's count is exact at that moment, so the open goes ahead
   *   only when active + 1 <= max (never evicts another viewer) and our streams it may still count (released in the last
   *   RELEASE_WAIT_MAX_MS, at most active − the other viewers) + 1 <= the device limit. Otherwise, while some of the
   *   count may be ours, it polls every ROOM_POLL_MS; when the other viewers alone fill the account it answers "full".
   * - No answer (or no panel to ask): the local estimate (`roomOf`, released within RELEASE_LAG_MS, or
   *   UNASKED_RELEASE_LAG_MS without a panel) decides, waiting for our oldest released stream to drop out; when none of
   *   ours can still be counted it goes ahead (best effort).
   * The limit follows each complete answer, never an answer that expires during a wait (Auto: 2 with 2+ free).
   * Returns the panel's full answer, or undefined: go ahead, or superseded / stopped meanwhile (the caller checks).
   */
  async function admitOpen(s: Session): Promise<Counts | undefined> {
    const lag = s.canAdmit ? RELEASE_LAG_MS : UNASKED_RELEASE_LAG_MS;
    try {
      for (;;) {
        const local = roomOf(s, lag) >= 1;
        const a = s.canAdmit && (s.phase !== 'recovering' || !local) ? await askPanel(s) : undefined;
        if (sess !== s) return undefined;
        let ms = ROOM_POLL_MS;
        if (isComplete(a)) {
          s.limit = limitFor(s);
          const ours = a.active - s.account.usage!.active;
          if (a.active + 1 <= a.max && ours + 1 <= s.limit) return undefined;
          if (ours < 1) return a;
        } else {
          const oldest = releasedWithin(s.account, lag)[0];
          if (local || oldest === undefined) return undefined;
          ms = Math.max(1, oldest + lag - Date.now());
        }
        waiting(s, true);
        if (!(await sleep(ms, s))) return undefined;
      }
    } finally { waiting(s, false); }
  }
  /** Effective limit of the account: the strictest of the sources sharing it. Auto reads an answer under USAGE_FRESH_MS
   *  old. */
  function limitFor(s: Session): number {
    const { usage, limits } = s.account;
    const fresh = usage && Date.now() - usage.at < USAGE_FRESH_MS ? usage : undefined;
    for (const source of s.payers) {
      const settings = deps.sourceSettings ? deps.sourceSettings(source) : undefined;
      const setting = settings ? settings.connectionLimit : undefined;
      limits.set(source, s.unlimited && !(Number(setting) >= 1) ? Infinity : effectiveLimit(setting, allowanceOf(s), fresh));
    }
    return Math.min(...Array.from(limits.values()));
  }
  function accountFullError(a: Counts): PlayerError {
    return makeError('NETWORK_RATE_LIMITED', {
      fatal: true, phase: 'preflight', message: 'The account is full (active_cons >= max_connections): no stream was opened',
      params: { reason: 'account-full', active: a.active, max: a.max },
    });
  }
  /** Ends the current session's attempts with an error screen (Retry / Play anyway) and releases its lease. */
  function fail(e: PlayerError): void {
    releaseLease();
    set({ error: e, status: 'error' });
  }

  async function start(s: Session, o: AttemptOptions): Promise<void> {
    const { req } = s, link = req.direct;
    // The cfg of the catalog on screen at the press (its RPC runs while the old stream closes), or the row's own.
    const cfgP = link ? undefined : rowCfg.get(req.row) ?? cfgOf(req.ref.source);
    // Close before open, first of all: it never waits for the cfg or the resolver.
    await closeStream();
    if (sess !== s) return;
    const payers = link ? await payersOf(link.url) : [req.ref.source];
    if (sess !== s) return;
    // A direct link reads the cfg of one source, and only for its account. Of the PlayCfg only `cfg` goes to the resolver.
    const pc = cfgP ? await cfgP : payers.length ? await cfgOf(payers[0]!) : undefined;
    if (sess !== s) return;
    let resolver: PlayResolver | undefined;
    if (!link && pc) {
      rowCfg.set(req.row, pc);
      const resolverLoad = deps.resolvers[pc.plugin];
      if (!resolverLoad) throw makeError('UNSUPPORTED_FEATURE', { message: `no resolver for ${pc.plugin} in this build` });
      resolver = await resolverLoad();
      if (sess !== s) return;
    }
    s.payers = payers;
    s.account = accountOf(pc?.account ?? req.ref.source);
    s.max = pc?.maxConnections;
    s.unlimited = !!pc?.unlimited;
    s.limit = limitFor(s);                               // without payers: no limit
    s.canAdmit = !!pc?.canAdmit && !!deps.data.admit && s.limit !== Infinity;
    // A full line shows "account full" instead of evicting another viewer (ARVIO #849/#867), and the streams the panel
    // still counts for this device stay within its limit.
    const full = s.limit === Infinity || o.skip ? undefined : await admitOpen(s);
    if (sess !== s) return;
    if (full) { fail(accountFullError(full)); return; }
    const lease = await guard.acquire(s.account.id, 'main');
    if (sess !== s) { lease.release(); return; }
    const h: NonNullable<typeof holder> = holder = { s, lease, counted: true };
    lease.onRevoke(() => { h.lease = undefined; if (sess === s) { owner = undefined; void stopInternal(); } });
    const { signal } = loadAbort = new AbortController();
    const preq: import('@tuo/source-core').PlayRequest = { ref: req.ref, row: req.row };
    if (req.episode) preq.episode = req.episode;
    if (req.catchup) preq.catchup = req.catchup;
    const alternate = o.alternate || req.alternate;
    if (alternate) preq.alternate = true;
    // The resolver sees the slots left once our released streams (any kind) and the other viewers are counted: at ≤ 1 it
    // picks ts, so a run of zaps never stacks HLS sessions (they outlive stop on the panel) past the account's room.
    // The alternate attempt keeps the first attempt's value: `alternate` means "the other format" of the same choice.
    const free = alternate && s.free !== undefined ? s.free
      : s.limit === Infinity ? Infinity : Math.max(1, roomOf(s, RELEASE_LAG_MS));
    s.free = free;
    const http = deps.http?.();
    const rctx: import('@tuo/source-core').ResolveContext<Record<string, unknown>> = {
      ...(http ? { http } : {}),
      cfg: resolverCfg(req.ref.source, pc?.cfg ?? {}), target: deps.target, lessons: deps.lessons, signal, connectionLimit: free,
    };
    // Something newer will replace this stream, reuse it or leave it: until then nothing opens. The lease goes back (no
    // stream opened on it) and the checks, whose answer would be old, run again.
    const afterPending = async (): Promise<void> => {
      h.counted = false;
      releaseLease();
      while (pending && sess === s) await pending.done;
      if (sess === s) await start(s, o);
    };
    // All that can wait comes before resolve(): some portals make a link there, and every link counts.
    const p = await ensurePlayer();
    if (sess !== s) return; // the newer play or stop has closed, or is closing, what this attempt held
    if (pending) return afterPending();
    // A copy of the link: the saved position below is set on it.
    const src: PlayerSource = link ? Object.assign({}, link) : await resolver!.resolve(preq, rctx);
    if (sess !== s) return;
    if (pending) return afterPending(); // pressed while it was resolved: its link is old by the time the press is over
    s.onPlayed = resolver && resolver.played ? () => resolver!.played!(preq, rctx) : undefined;
    const saved = !src.live ? deps.data.user.progress(s.key) : undefined;
    if (saved && shouldResume(saved, deps.data.user.isWatched(s.key)) && src.startPosition === undefined) src.startPosition = saved.pos;
    deps.marks('zap:load-called');
    lastOpenAt = Date.now();
    set({ live: !!src.live });
    try {
      await p.load(src, { signal });
    } catch (_e) {
      // A fatal load error also arrives as the player's 'error' event, which handles it (once); aborts need nothing.
      return;
    }
    if (sess !== s) return;
    clearInterval(progressTimer);
    progressTimer = setInterval(() => { void saveProgress(); }, PROGRESS_EVERY_MS);
  }

  /** Bounded live recovery after a drop (ARVIO #866 point 1, #867): stop + release first, then wait, then reacquire. */
  async function recoverLive(s: Session, e: PlayerError): Promise<void> {
    const t = Date.now();
    const log = (reconnects.get(s.key) ?? []).filter((x) => t - x < RECONNECT_WINDOW_MS);
    if (log.length >= RECONNECT_DELAYS_MS.length) { reconnects.set(s.key, log); fail(e); return; }
    log.push(t);
    reconnects.set(s.key, log);
    s.phase = 'recovering';
    set({ status: 'buffering', error: null });
    await closeStream();
    if (!(await sleep(RECONNECT_DELAYS_MS[log.length - 1]!, s))) return;
    if (!network.online()) {
      // The network is gone: wait for it (bounded), then reconnect through the open gate, without the eviction check.
      const back = await bounded<boolean>(network.waitOnline(), OFFLINE_WAIT_MS, false);
      if (sess !== s) return;
      if (!back) { fail(makeError('NETWORK_OFFLINE', { fatal: true, phase: 'playback', message: 'The network did not come back' })); return; }
    } else if (s.canAdmit && e.code === 'NETWORK_UNREACHABLE') {
      // A reset or EOF on a healthy network looks like an eviction by another device: reconnect only once the panel
      // shows a free slot (our own lost connection can linger in its count), else "account full".
      const end = Date.now() + EVICTION_WAIT_MS;
      for (;;) {
        const a = await askPanel(s);
        if (sess !== s) return;
        // Not full: the reconnect still goes through the open gate (the panel may count our lost stream).
        if (!isComplete(a) || a.active < a.max) break;
        if (Date.now() + EVICTION_POLL_MS > end) { fail(accountFullError(a)); return; }
        if (!(await sleep(EVICTION_POLL_MS, s))) return;
      }
    }
    await attempt(s);
  }

  async function onError(e: PlayerError): Promise<void> {
    const s = sess;
    if (!s || s.closed) return;
    const status = Number(e.params?.httpStatus) || 0;
    // "This account may not open another stream now": 458/509 are the panel's own "no" (no connection registered); a
    // 403/429, which the engines map to these codes, may come from the edge after the panel's 302 (registered there).
    const panelRefused = status === 458 || status === 509;
    if (panelRefused && holder) holder.counted = false;
    const refusal = s.payers.length > 0 && (panelRefused || e.code === 'NETWORK_FORBIDDEN' || e.code === 'NETWORK_RATE_LIMITED');
    const live = s.req.ref.kind === 'live', starting = s.phase === 'starting';
    // 1. A live channel that already played and dropped: bounded recovery here (the player itself never reconnects).
    if (!starting && live && !s.req.catchup && !refusal && (DROP_CODES.test(e.code) || (e.code === 'NETWORK_HTTP_STATUS' && status >= 500))) {
      await recoverLive(s, e);
      return;
    }
    // 2. Startup: one alternate-format attempt (live, catch-up URL shapes).
    if (starting && live && ALTERNATE_CODES.test(e.code) && !s.alternateTried) {
      s.alternateTried = true;
      fail(e);
      await attempt(s, { alternate: true });
      return;
    }
    // 3. Stream limit at startup: release, wait 4 s, retry once, then surface `stream-limit` (§2.4). The retry asks the
    // panel first when it can: still full → account full, with no stream request. Never after Play anyway.
    if (starting && refusal && !s.limitRetried) {
      s.limitRetried = true;
      fail(e);
      if (await sleep(STREAM_LIMIT_RETRY_MS, s)) await attempt(s);
      return;
    }
    // A refusal on a reconnect ends it at once (ARVIO #867): no retry against a panel that says no.
    fail(refusal ? Object.assign({}, e, { params: Object.assign({}, e.params, { reason: 'stream-limit' }) }) : e);
  }

  /** One try of the session to open its stream: the first, the alternate format, the limit retry or a reconnect. */
  async function attempt(s: Session, o: AttemptOptions = {}): Promise<void> {
    try { await start(s, o); } catch (e) { if (sess === s) await onError(classifyError(e)); }
  }

  /** The live channel that plays or opens, whatever asked for it: it is never opened again. */
  function playsIt(req: Req): boolean {
    const s = sess;
    return !!s && req.ref.kind === 'live' && !req.catchup && !s.req.catchup && !req.alternate && s.key === itemKeyOf(req.ref)
      && !hidden && st.status !== 'idle' && st.status !== 'error' && st.status !== 'ended';
  }
  /** The playing channel goes on, and is the one shown. */
  function keep(s: Session): void {
    endPending();
    if (sess === s && st.row !== s.req.row) set({ row: s.req.row });
  }

  /** The newest request starts a new session, or waits for show. `force` = Play anyway (after the explicit warning): its
   *  first attempt skips the account check and the released-session rule, and a refusal ends it with no automatic retry.
   *  Never part of the request, so every later attempt checks again. Nothing is awaited before start() begins to close:
   *  the new session replaces the old one and its work in one step. */
  function begin(req: Req, force = false): Promise<void> {
    endPending();
    const layout = resume && resume.layout;
    if (hidden) {
      resume = { req, ...(layout ? { layout } : {}) };
      // An error or an ended film that hide left is over. The row is already the new one, for Player and the lock.
      if (sess) { sess = undefined; set({ ref: undefined, status: 'idle', error: null }); }
      set({ row: req.row, saved: true });
      return Promise.resolve();
    }
    resume = undefined;
    cancelWaits();
    void saveProgress(); // the previous session's position, read now: the write never delays the close
    const item = itemKeyOf(req.ref), key = req.episode ? episodeKeyOf(req.ref, req.episode.rid) : item, live = req.ref.kind === 'live';
    // Watch from start comes without an index: it keeps the one of the channel it plays.
    const { idx, of } = req.idx === undefined && sess && sess.key === key ? sess.req : req;
    const s: Session = sess = {
      req: Object.assign({}, req, { idx, of }), key, phase: 'starting', alternateTried: false, limitRetried: force,
      payers: req.direct ? [] : [req.ref.source],
      account: accountOf(req.ref.source), limit: 1, canAdmit: false, // start() sets them before anything reads them
    };
    set({ status: 'loading', ref: req.ref, row: req.row, key, error: null, waiting: undefined, saved: undefined, currentTime: 0,
      live: live && !req.catchup, catchup: req.catchup, ...(layout && st.layout === 'hidden' ? { layout } : {}) });
    if (live) void deps.data.user.pushHistory(item).catch(() => undefined);
    return attempt(s, { skip: force });
  }

  /** Show runs what hide saved, unless a press that is newer still reads its request. */
  function resumeSaved(): Promise<void> {
    return hidden || pending || !resume ? Promise.resolve() : begin(resume.req);
  }

  /** What every close of a session starts with. A press that still reads its request goes on. */
  function endWork(): void {
    cancelWaits();
    if (pending && pending.steps !== undefined) endPending();
    clearInterval(progressTimer);
    void saveProgress(); // reads the position now: the write never delays the close
  }

  async function stopInternal(): Promise<void> {
    endWork();
    sess = undefined;
    // With the session goes its ref: screens have nothing to step from or reuse. The layer is hidden at once too, but the
    // status (and with it background sync) changes only when the stream is closed. The row stays: Player shows it.
    set({ ref: undefined, layout: 'hidden' });
    await closeStream();
    if (sess || holder) return; // a newer play owns the state, or the stop that closes its stream does
    // Nothing plays any more: a layout chosen during the close goes too, so no black full-screen video stays over the
    // screens. Not with a play kept for show: that layout is the one to show it in.
    set({ status: 'idle', error: null, waiting: undefined, currentTime: 0, ...(resume ? {} : { layout: 'hidden' as const }) });
  }

  const posIn = (list: ArrayLike<number>, idx: number | undefined): number => {
    if (idx === undefined) return -1;
    for (let i = 0; i < list.length; i++) if (list[i] === idx) return i;
    return -1;
  };

  /** CH± walks the list on screen (setZapList) when it contains the current channel, else the provider order. */
  function zapList(s: Session): ArrayLike<number> | undefined {
    const l = zapLists.get(s.req.ref.source);
    if (l && l.length && posIn(l, s.req.idx) >= 0) return l;
    const sec = deps.data.section(s.req.ref.source, 'live');
    return sec && defaultOrder(sec);
  }

  /** Reads the row `steps` channels away from the playing one, and plays it. Separator rows and the rows behind the
   *  parental PIN do not count and never play (a list handed in by a screen may still carry them). */
  async function tune(me: Pending): Promise<void> {
    const s = sess, steps = me.steps;
    if (!s || !steps) { if (s) keep(s); return; }         // CH+ and CH-: back on the playing channel
    const { source } = s.req.ref, section = (): SectionView | undefined => deps.data.section(source, 'live');
    for (let sec = section(); sec && s.req.idx !== undefined && s.req.of !== sec; sec = section()) {
      const idx = await deps.data.indexOf(s.req.ref).catch(() => -1);
      if (pending !== me) return;
      if (section() === sec) s.req = Object.assign({}, s.req, { idx, of: sec });
    }
    const sec = section(), list = zapList(s);
    if (!sec || !list || !list.length) { keep(s); return; }
    const blocked = (i: number): boolean => !!deps.blocked && deps.blocked(source, i);
    const n = list.length, delta = steps > 0 ? 1 : -1;
    let p = posIn(list, s.req.idx);
    if (p < 0) p = delta > 0 ? -1 : 0;
    for (let left = Math.abs(steps), skipped = 0; left;) {
      p = (p + delta + n) % n;
      if (!((sec.flags[list[p]!] ?? 0) & RowFlag.separator) && !blocked(list[p]!)) { left--; skipped = 0; }
      else if (++skipped === n) { keep(s); return; }      // nothing to open
    }
    const idx = list[p]!;
    const read = deps.data.row(source, 'live', idx).catch(() => undefined);
    set({ row: { ref: s.req.ref, name: sec.name(idx), ext: sec.ext[idx] ?? 0 } });
    const row = await read;
    if (pending !== me) return;
    if (section() !== sec) { await tune(me); return; }    // a refresh: the row may be another channel
    const req: Req | undefined = row && !blocked(idx) ? { ref: row.ref, row, idx, of: sec } : undefined; // the lock may close while it is read
    if (!req || playsIt(req)) keep(s); else await begin(req);
  }

  /** Verdicts for every container, live or not (films and series share theirs), in one pass, then one change
   *  notification (cells re-read canPlay). */
  function warmVerdicts(): void {
    if (warming) return;
    warming = true;
    ensurePlayer().then((p) => Promise.all([true, false].map((live) => Promise.all(EXT_NAMES.map((ext, code) => {
      if (!ext) return undefined;
      return p.canPlay({ url: `https://invalid.example/x.${ext}`, live, hints: { filename: `x.${ext}` } })
        .then((r) => { verdicts.set(`${live}:${code}`, r.verdict === 'no' ? 'no' : r.verdict === 'yes' ? 'yes' : 'unknown'); }, () => undefined);
    }))))).then(() => { verdictsRev++; set({}); }, () => { warming = false; });
  }

  const api: AppPlaybackController = {
    async play(what, signal) {
      if (signal && signal.aborted) return false;
      const me = newPending();
      if (owner) owner = me;                              // it answers for the stream that nobody shows yet
      /** This press plays nothing (any more). */
      const drop = (): void => {
        if (owner === me) void api.stop();
        else if (pending === me) { endPending(); void resumeSaved(); }
      };
      if (signal) signal.addEventListener('abort', drop);
      try {
        const target = typeof what === 'function' ? await what(() => pending === me).catch(() => undefined) : what;
        if (pending !== me) return false;
        if (!target) { drop(); return false; }
        const req: Req = Object.assign({}, target, { of: deps.data.section(target.ref.source, target.ref.kind) });
        owner = signal && me;
        if (sess && playsIt(req)) {
          sess.req = Object.assign({}, sess.req, req.idx === undefined ? {} : { idx: req.idx, of: req.of });
          keep(sess);
        } else await begin(req);
        return !signal || owner === me;
      } finally {
        if (owner === me) owner = undefined;
        if (signal) signal.removeEventListener('abort', drop);
      }
    },
    retry(o) {
      const s = sess;
      if (!s) return Promise.resolve();
      reconnects.delete(s.key); // Retry starts a fresh recovery budget
      return begin(s.req, !!(o && o.force));
    },
    zap(delta) {
      const s = sess;
      // An older press opened what nobody shows yet and the pending one replaces it: there is nothing to step from.
      if (!s || hidden || s.req.ref.kind !== 'live' || (pending && owner === pending)) return false;
      const list = zapList(s);
      if (!list || !list.length) return false;
      const t = Date.now();
      // Part of a burst: within 1.5 s of the previous press, within 4 s of the last tune that opened a stream, or a tune
      // still pending. A burst opens one stream, 500 ms after its last press; an isolated CH± tunes at once.
      const burst = t - lastZapAt < ZAP_WINDOW_MS || t - lastOpenAt < ZAP_BURST_WINDOW_MS || !!(pending && pending.timer);
      lastZapAt = t;
      const me = newPending(((pending && pending.steps) || 0) + delta);
      if (burst) me.timer = setTimeout(() => { delete me.timer; void tune(me); }, ZAP_DELAY_MS);
      else void tune(me);
      return true;
    },
    stop(o) {
      resume = owner = undefined;
      if (!(o && o.keepPress)) endPending();
      if (st.saved) set({ saved: undefined });
      return stopInternal();
    },
    // Without a rect the previous preview/mini box is kept (Back from full screen to the preview pane).
    layout(mode, rect) { if (rect) layoutRect = rect; set({ layout: mode }); },
    rect: () => layoutRect,
    state: () => st,
    on(cb) { subs.add(cb); return () => { subs.delete(cb); }; },
    canPlay(row) {
      // The player's own canPlay with the build's caps table, on a synthetic source per container: all containers are
      // answered in one pass on the first call; until then 'unknown', and verdictRev() + a state notification announce them.
      const hit = verdicts.get(`${row.ref.kind === 'live'}:${row.containerExt ?? row.ext}`);
      if (hit) return hit;
      warmVerdicts();
      return 'unknown';
    },
    verdictRev: () => verdictsRev,
    selectAudio(id) { if (player) player.selectAudioTrack(id); },
    selectText(id) { if (player) player.selectTextTrack(id); },
    togglePause() {
      if (!player || !sess) return;
      if (sess.closed) { if (st.status === 'ended') void begin(sess.req); return; }
      if (st.status === 'playing' || st.status === 'buffering') player.pause();
      else if (st.status === 'paused' || st.status === 'ready' || st.status === 'ended') void player.play().catch(() => undefined);
    },
    seekBy(seconds) {
      if (!player || !sess || sess.closed || st.live) return;
      const { currentTime, duration } = player.getState();
      const max = Number.isFinite(duration) && duration > 0 ? duration - 1 : Infinity;
      void player.seek(Math.max(0, Math.min(max, currentTime + seconds))).catch(() => undefined);
    },
    attachSurface(video) { surface = video; if (player) player.attach(video as never); },
    setZapList(source, order) { zapLists.set(source, order); },
    async setHidden(h) {
      hidden = h;
      const s = sess;
      if (!h) {
        cfgCache.clear(); // re-resolve (Stalker/tmp links need it)
        await resumeSaved();
      } else if (s && (st.status === 'error' || (st.status === 'ended' && !st.live))) {
        // Show brings back this error, or the ended film, and only the user plays it again. The new object ends the
        // automatic retry or the alternate format that may be on its way.
        endWork();
        sess = Object.assign({}, s, { closed: true });
        set({ row: s.req.row, waiting: undefined });
        await closeStream();
      } else if (s) {
        resume = { req: s.req, layout: st.layout };
        set({ saved: true });
        await stopInternal();
      }
    },
    saveProgress,
  };
  return api;
}
