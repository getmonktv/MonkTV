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
// ONE stream connection, always, whatever the account allows (the user's rule, 2026-11-30; ARVIO #849 / #866 / #867). It
// counts as the provider counts: a closed stream stays in a panel's active_cons for seconds, so a new one opens only when
// the one before is closed here AND, as far as it can be known, no longer counted there. There is no setting, and no path
// skips this wait: zap, version switch, alternate format, retry, reconnect, Play anyway, links of add-ons, a restart of
// the app and another tab (`streamLog`) all go through admitOpen().
// - A panel that can be asked (Xtream, an M3U of Xtream entries) is asked before every open (<= 2.5 s), with no stream
//   held: while its count may hold one of ours it is polled ("freeing the previous channel"). When the other viewers
//   alone fill the account: "account full". Play anyway skips only that answer, never the wait.
// - Without an answer the new stream waits for a fixed time after the close: UNASKED_RELEASE_LAG_MS where there is no
//   panel to ask, RELEASE_WAIT_MAX_MS where one did not answer or the player could not confirm its close.
// - A link whose account is not known may be on any account, so it waits for all of them, and they wait for it.
// - The user's own server (no provider limit) has nothing to wait for; this device still plays one stream at a time.
// A zap burst costs one open; a live drop gets a bounded recovery (3 per channel in 5 min at 2/5/10 s) that waits for the
// network or, after a reset on a healthy network, for a free slot, instead of evicting another viewer. While the app is
// hidden nothing opens.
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
export type PlayerLike = Pick<Player, 'attach' | 'load' | 'stop' | 'play' | 'pause' | 'seek' | 'getState' | 'on' | 'canPlay' | 'selectAudioTrack' | 'selectTextTrack'> & {
  /** After stop(): false when the close could not be confirmed (native builds). Absent = stop() is the confirmation. */
  closeConfirmed?(): boolean;
};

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
  /** Synchronous storage shared by every instance of the app on this device (tabs, and the app before a restart): where
   *  the last stream is recorded. */
  streamLog?: { get(): string | undefined; set(v: string): void; /** Several instances can run at once (tabs). */ shared: boolean };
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
 * How long a panel may still count a stream this device closed, where its count does not say that it is gone. Measured
 * on the real panel (A-real-after, 2026-11-28): every /live request registers a connection at the 302 to the edge; a
 * cancelled one is released seconds later (a version switch's previous stream after ~10 s, Back after 2.2 s, one Stop
 * after 16.8 s).
 */
export const RELEASE_WAIT_MAX_MS = 20_000;
/** No panel to ask (plain M3U, Stalker): nothing can tell when the count drops, so this is only an estimate (ARVIO #866:
 *  1-3 s after a channel change; Back 2.2 s on the real panel). Also the least time between two different accounts:
 *  one account can have two addresses. */
export const UNASKED_RELEASE_LAG_MS = 3000;
/** A panel that did not answer is asked again this often. */
export const ASK_AGAIN_MS = 3000;
/** While it plays, the record of the open stream (`streamLog`) is renewed this often: another tab sees it change. */
export const STREAM_LOG_EVERY_MS = 4000;
/** While our released streams may still be counted and the account has no spare slot: ask the panel this often. */
export const ROOM_POLL_MS = 1000;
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

/** What the playlists on one account share (DESIGN §2.4): the panel's last complete answer. `active` = the other viewers:
 *  our released streams are credited back. */
interface Account { id: string; usage?: Counts & { at: number } }

/** A closed stream that its provider may still count. */
interface Released {
  /** Its account; undefined = not known: it may be on any. */
  id: string | undefined;
  at: number;
  /** A source whose panel can tell. */
  ask?: SourceId;
  /** The player confirmed the close. */
  sure: boolean;
}
/** The last stream of any instance of the app on this device (a hash of its account, never a credential). */
interface StreamRecord { by: string; open: boolean; at: number; id?: string; ask?: SourceId }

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
  /** Set by every start(): the account, and whether its panel can be asked. */
  account: Account;
  canAdmit: boolean;
  /** The sources whose account the stream uses, the one asked first: the request's own, or for a direct link those it is
   *  an Xtream URL of. Nobody's link has none: its account is not known, and a refusal is not about connections. */
  payers: readonly SourceId[];
  /** The source has no provider limit (the user's own server): nothing counts its streams. */
  unlimited?: boolean;
  /** 'starting' until it first plays (a later live failure is a drop, not a startup failure); 'recovering' between a live
   *  drop and the reconnected stream playing. */
  phase: 'starting' | 'playing' | 'recovering';
  /** Resolver hook for lessons that may only be stored once the attempt played (format swap). */
  onPlayed?: () => void;
}

/** `force`: Play anyway's one attempt, also when the other viewers fill the account. `alternate`: the other format of the same choice. */
interface AttemptOptions { force?: boolean; alternate?: boolean }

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
  /** The one stream lease this controller holds (one player surface, §5.12). `counted` from its load() on, and not
   *  once the panel refused it with the max-connections answer (458/509): no connection registered, nothing lingers.
   *  Without `lease` once revoked: the guard has taken it back, its stream is still to be closed and counted. */
  let holder: { s: Session; lease?: StreamLease; counted: boolean } | undefined;
  const accounts = new Map<string, Account>();
  /** Our closed streams that may still be counted somewhere, oldest first. */
  let released: Released[] = [];
  /** This instance of the app, and the last record of another one: `seen` = when this very record was first read. */
  const me = Math.random().toString(36).slice(2);
  let foreign: { raw: string; seen: number } | undefined;
  let logTimer: ReturnType<typeof setInterval> | undefined;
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

  /** Who may count the stream of `s`. */
  const lineOf = (s: Session): Pick<Released, 'id' | 'ask'> =>
    ({ id: s.req.direct && !s.payers.length ? undefined : s.account.id, ...(s.canAdmit ? { ask: s.payers[0]! } : {}) });
  function writeLog(s: Session, open: boolean): void {
    if (!deps.streamLog || s.unlimited) return;
    const r: StreamRecord = { by: me, open, at: Date.now(), ...lineOf(s) };
    try { deps.streamLog.set(JSON.stringify(r)); } catch (_e) { /* storage: this instance still keeps its own list */ }
  }
  /** The last stream, when another instance had it: still open in another tab, or of the app before a restart. Nobody
   *  can tell when an instance that ended abruptly closed it: at the latest when its record is first seen. */
  function foreignStream(): (Released & { open: boolean }) | undefined {
    let raw: string | undefined, r: StreamRecord | undefined;
    try { raw = deps.streamLog?.get(); r = raw ? JSON.parse(raw) as StreamRecord : undefined; } catch (_e) { return undefined; }
    if (!raw || !r || typeof r !== 'object' || r.by === me) return undefined;
    if (!foreign || foreign.raw !== raw) foreign = { raw, seen: Date.now() };
    // A clock that was set back must not make it last.
    const at = r.open || !(Number(r.at) <= foreign.seen) ? foreign.seen : Number(r.at);
    return { id: typeof r.id === 'string' ? r.id : undefined, at, sure: false, open: r.open === true,
      ...(typeof r.ask === 'string' ? { ask: r.ask } : {}) };
  }
  /** Releases the lease and, when its stream counts, notes the release (the provider may still count it for a while). */
  function releaseLease(sure = true): void {
    const h = holder;
    if (!h) return;
    holder = undefined;
    clearInterval(logTimer);
    if (h.counted && !h.s.unlimited) {
      const t = Date.now();
      released = released.filter((r) => t - r.at < RELEASE_WAIT_MAX_MS).concat({ ...lineOf(h.s), at: t, sure });
      writeLog(h.s, false);
    }
    if (h.lease) h.lease.release();
  }
  /** The close of close-before-open (§5.11): aborts the load (one still in preflight never opens its stream), stops the
   *  player (engine destroyed: fetch aborted, media element unloaded), then releases the lease held when the close began,
   *  never a newer one. */
  async function closeStream(): Promise<void> {
    const h = holder;
    if (loadAbort) loadAbort.abort();
    loadAbort = undefined;
    clearInterval(logTimer);
    if (h && h.counted) writeLog(h.s, false); // now: a page that is being left runs nothing after an await
    if (player) await player.stop();
    if (holder === h) releaseLease(!player || !player.closeConfirmed || player.closeConfirmed());
  }
  function accountOf(id: string): Account {
    let a = accounts.get(id);
    if (!a) { a = { id }; accounts.set(id, a); }
    return a;
  }
  /** Our closed streams of the last `ms` (and the one of another instance) that `id` may still count: those of that
   *  account, and those of no known account. `id` undefined = any account. */
  function recent(id: string | undefined, ms = RELEASE_WAIT_MAX_MS): Released[] {
    const t = Date.now(), other = foreignStream();
    return released.concat(other ? [other] : []).filter((r) => t - r.at < ms && (id === undefined || r.id === undefined || r.id === id));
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
   * streams closed in the last RELEASE_WAIT_MAX_MS it may still include: active − r <= others <= active. With r = 0 it
   * is exact, else the previous estimate is kept inside those bounds (a viewer who left lowers it, one who joined raises
   * it). With no estimate yet every one that can be ours is taken for ours.
   */
  async function askPanel(acc: Account, source: SourceId): Promise<AdmitAnswer | undefined> {
    const admit = deps.data.admit;
    let p: Promise<AdmitAnswer | undefined> | undefined;
    try { p = admit ? admit(source) : undefined; } catch (_e) { p = undefined; }
    const a = await bounded<AdmitAnswer | undefined>(p, ADMIT_CAP_MS, undefined);
    if (isComplete(a)) {
      const r = recent(acc.id).length;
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
   * Waits until `acc` counts none of our closed streams. With a panel (`ask`): until its count has none of them (with `always`
   * it is asked also when there is nothing to wait for, so the answer is the one right before the open); while it does not answer, until they are RELEASE_WAIT_MAX_MS old. Without one: until
   * they are UNASKED_RELEASE_LAG_MS old, or RELEASE_WAIT_MAX_MS when their close is not confirmed or their own panel
   * could have told. Answers the panel's last complete answer, if any. The caller checks whether `s` is still current.
   */
  async function freed(s: Session, acc: Account | undefined, ask: SourceId | undefined, always: boolean): Promise<Counts | undefined> {
    const lasts = (r: Released): number => (ask || r.ask || !r.sure ? RELEASE_WAIT_MAX_MS : UNASKED_RELEASE_LAG_MS) - (Date.now() - r.at);
    const ours = (): Released[] => recent(acc ? acc.id : undefined).filter((r) => lasts(r) > 0);
    for (;;) {
      const a = acc && ask && (always || ours().length) ? await askPanel(acc, ask) : undefined;
      if (sess !== s) return undefined;
      if (isComplete(a) && a.active - acc!.usage!.active < 1) return a;
      const left = ours();
      if (!isComplete(a) && !left.length) return undefined;
      waiting(s, true);
      const ms = isComplete(a) ? ROOM_POLL_MS : Math.max(1, Math.min(...left.map(lasts), ...(ask ? [ASK_AGAIN_MS] : [])));
      if (!(await sleep(ms, s))) return undefined;
    }
  }
  /**
   * The open gate (§2.4, ARVIO #849), before every open that a provider counts: no earlier stream of this device may
   * still be counted. Returns an error (another tab plays, or the other viewers fill the account), or undefined: go
   * ahead, or superseded / stopped meanwhile (the caller checks).
   */
  async function admitOpen(s: Session, force: boolean): Promise<PlayerError | undefined> {
    const tab = deps.streamLog?.shared ? foreignStream() : undefined, before = tab && tab.open ? foreign!.raw : undefined;
    try {
      // Renewed meanwhile: it plays in another tab. Looked at for as long as a running one needs to renew it.
      if (before !== undefined) {
        for (const end = tab!.at + 2 * STREAM_LOG_EVERY_MS; Date.now() < end;) {
          waiting(s, true);
          if (!(await sleep(Math.min(500, end - Date.now()), s))) return undefined;
          const now = foreignStream();
          if (!now || !now.open) break;
          if (foreign!.raw !== before) return otherTabError();
        }
      }
      let a: Counts | undefined;
      if (lineOf(s).id === undefined) {
        // It may be on any account: each panel that can tell about a stream of ours is asked, then the rest is waited for.
        const asks = new Map<string, SourceId>();
        for (const r of recent(undefined)) if (r.id !== undefined && r.ask) asks.set(r.id, r.ask);
        const gone = new Set<string>();
        for (const [id, ask] of Array.from(asks)) {
          if (await freed(s, accountOf(id), ask, false)) gone.add(id);
          if (sess !== s) return undefined;
        }
        released = released.filter((r) => r.id === undefined || !gone.has(r.id));
        if (recent(undefined).some((r) => r.id === undefined || !gone.has(r.id))) await freed(s, undefined, undefined, false);
      } else {
        a = await freed(s, s.account, s.canAdmit ? s.payers[0] : undefined, !force);
        // Another account's stream: one account can have two addresses.
        while (sess === s) {
          const last = recent(undefined, UNASKED_RELEASE_LAG_MS).filter((r) => r.id !== undefined && r.id !== s.account.id).pop();
          if (!last) break;
          waiting(s, true);
          await sleep(Math.max(1, last.at + UNASKED_RELEASE_LAG_MS - Date.now()), s);
        }
      }
      if (sess !== s) return undefined;
      return a && !force && a.active + 1 > a.max ? accountFullError(a) : undefined;
    } finally { waiting(s, false); }
  }
  function otherTabError(): PlayerError {
    return makeError('NETWORK_RATE_LIMITED', {
      fatal: true, phase: 'preflight', message: 'Another tab of the app is playing: no stream was opened', params: { reason: 'other-tab' },
    });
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
    s.unlimited = !!pc?.unlimited;
    s.canAdmit = !!pc?.canAdmit && !!deps.data.admit && !s.unlimited;
    // An account that the other viewers fill shows "account full" instead of evicting one of them (ARVIO #849/#867).
    const refused = s.unlimited ? undefined : await admitOpen(s, !!o.force);
    if (sess !== s) return;
    if (refused) { fail(refused); return; }
    const lease = await guard.acquire(s.account.id, 'main');
    if (sess !== s) { lease.release(); return; }
    const h: NonNullable<typeof holder> = holder = { s, lease, counted: false };
    lease.onRevoke(() => { h.lease = undefined; if (sess === s) { owner = undefined; void stopInternal(); } });
    const { signal } = loadAbort = new AbortController();
    const preq: import('@tuo/source-core').PlayRequest = { ref: req.ref, row: req.row };
    if (req.episode) preq.episode = req.episode;
    if (req.catchup) preq.catchup = req.catchup;
    const alternate = o.alternate || req.alternate;
    if (alternate) preq.alternate = true;
    // One connection: the resolver picks ts (one request, and no session that a panel counts after the stop).
    const http = deps.http?.();
    const rctx: import('@tuo/source-core').ResolveContext<Record<string, unknown>> = {
      ...(http ? { http } : {}),
      cfg: resolverCfg(req.ref.source, pc?.cfg ?? {}), target: deps.target, lessons: deps.lessons, signal, connectionLimit: s.unlimited ? Infinity : 1,
    };
    // Something newer will replace this stream, reuse it or leave it: until then nothing opens. The lease goes back (no
    // stream opened on it) and the checks, whose answer would be old, run again.
    const afterPending = async (): Promise<void> => {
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
    // Another tab that opened while this one waited comes first: its record is newer than the gate's look.
    const other = s.unlimited || !deps.streamLog?.shared ? undefined : foreignStream();
    if (other && other.open && Date.now() - foreign!.seen < 2 * STREAM_LOG_EVERY_MS) { fail(otherTabError()); return; }
    h.counted = true; // from here on its provider may count it
    writeLog(s, true);
    clearInterval(logTimer);
    if (deps.streamLog && !s.unlimited) logTimer = setInterval(() => { if (holder === h) writeLog(s, true); }, STREAM_LOG_EVERY_MS);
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
        const a = await askPanel(s.account, s.payers[0]!);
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
   *  first attempt opens also when the other viewers fill the account, never while a stream of ours may still be
   *  counted, and a refusal ends it with no automatic retry.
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
      account: accountOf(req.ref.source), canAdmit: false, // start() sets them before anything reads them
    };
    set({ status: 'loading', ref: req.ref, row: req.row, key, error: null, waiting: undefined, saved: undefined, currentTime: 0,
      live: live && !req.catchup, catchup: req.catchup, ...(layout && st.layout === 'hidden' ? { layout } : {}) });
    if (live) void deps.data.user.pushHistory(item).catch(() => undefined);
    return attempt(s, { force });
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
