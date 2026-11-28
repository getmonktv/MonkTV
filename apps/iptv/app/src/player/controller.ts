// PlaybackController (DESIGN §2.6, §5.11, §5.12, §5.18): owns the single player layer, the stream lease, the zap
// debounce, the alternate-format swap, the stream-limit retry and progress writes. The player itself comes from
// @tuo/player-web with the build's preset ('#tuo-preset'), created lazily on the first play so neither the engines
// nor the preset sit in the initial UI chunk.
import { emptyTracks, makeError, type Player, type PlayerError, type PlayerSource } from '@tuo/player-core';
import {
  createAccountMeter, createConnectionGuard, type BuildTarget, type ConnectionGuard, type ItemKey, type LessonStore, type MediaKind, type PlayResolver,
  type RemoteId, type RowView, type SourceId, type StreamLease,
} from '@tuo/source-core';
import type { UserState } from '@tuo/catalog-store';
import type { PerfMark, PlaybackController, PlaybackState, Rect, SectionView } from '../contracts';

/** The subset of the player the controller drives (FakePlayer in tests implements it). */
export type PlayerLike = Pick<Player, 'attach' | 'load' | 'stop' | 'play' | 'getState' | 'on' | 'canPlay'>;

export interface ControllerDeps {
  /** Lazily creates the player with the build's preset (muted in tests). */
  createPlayer(): Promise<PlayerLike>;
  resolvers: Readonly<Record<string, () => Promise<PlayResolver>>>;
  target: BuildTarget;
  data: {
    section(source: SourceId, kind: MediaKind): SectionView | undefined;
    row(source: SourceId, kind: MediaKind, i: number): Promise<RowView>;
    playCfg(source: SourceId): Promise<{ plugin: string; cfg: Record<string, unknown>; account?: string; maxConnections?: number }>;
    user: UserState;
    setActivity(a: { playing?: boolean }): void;
  };
  lessons: LessonStore;
  marks(m: PerfMark): void;
  keepAwake: { on(): void; off(): void };
  /** Stream leases per account (default: a guard over per-account meters with AccountInfo.maxConnections). */
  guard?: ConnectionGuard;
  now?(): number;
  setTimeout?(fn: () => void, ms: number): unknown;
  clearTimeout?(h: unknown): void;
}

export const ZAP_WINDOW_MS = 1500;
export const ZAP_DELAY_MS = 500;
export const STREAM_LIMIT_RETRY_MS = 4000;
export const PROGRESS_EVERY_MS = 10_000;
const ALTERNATE_CODES = /^(UNSUPPORTED_|MANIFEST_PARSE|NETWORK_GONE)/;
const LIMIT_STATUS = [458, 403, 509];

type PlayArg = Parameters<PlaybackController['play']>[0] & { /** row index in the section (zap context) */ idx?: number };

interface Session {
  token: number;
  ref: PlayArg['ref'];
  row: RowView;
  idx?: number;
  req: PlayArg;
  lease?: StreamLease;
  alternateTried: boolean;
  limitRetried: boolean;
  key: string;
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
}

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
  let zapTimer: unknown;
  let zapTarget: number | undefined;
  let progressTimer: unknown;
  let hiddenResume: PlayArg | undefined;
  let layoutRect: Rect | undefined;
  let st: PlaybackState = {
    status: 'idle', layout: 'hidden', live: false, currentTime: 0, duration: NaN, tracks: emptyTracks(),
    selection: { video: 'auto', audio: null, text: null }, error: null,
  };

  function set(patch: Partial<PlaybackState>): void {
    st = Object.assign({}, st, patch);
    subs.forEach((cb) => { try { cb(st); } catch (_e) { /* listener */ } });
  }

  function ensurePlayer(): Promise<PlayerLike> {
    if (!playerP) {
      playerP = deps.createPlayer().then((p) => {
        player = p;
        if (surface) p.attach(surface as never);
        p.on('statusChange', ({ status }) => {
          set({ status });
          const playing = status === 'playing' || status === 'buffering' || status === 'loading';
          deps.data.setActivity({ playing });
          if (status === 'playing') deps.keepAwake.on();
          if (status === 'paused' || status === 'ended' || status === 'idle' || status === 'error') deps.keepAwake.off();
          if (status === 'paused' || status === 'ended') void saveProgress();
        });
        p.on('timeUpdate', ({ currentTime, duration }) => set({ currentTime, duration }));
        p.on('tracksChange', (tracks) => set({ tracks }));
        p.on('selectionChange', (selection) => set({ selection }));
        p.on('error', (e) => { void onError(e); });
        return p;
      }, (e: unknown) => { playerP = undefined; throw e; });
    }
    return playerP;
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

  async function release(): Promise<void> {
    const s = sess;
    if (s && s.lease) { const l = s.lease; s.lease = undefined; l.release(); }
  }

  async function start(req: PlayArg, s: Session): Promise<void> {
    const cfg = await cfgOf(req.ref.source);
    if (s.token !== token) return;
    const resolverLoad = deps.resolvers[cfg.plugin];
    if (!resolverLoad) throw makeError('UNSUPPORTED_FEATURE', { message: `no resolver for ${cfg.plugin} in this build` });
    const resolver = await resolverLoad();
    const account = cfg.account ?? req.ref.source;
    const m = meters.get(account) ?? createAccountMeter(cfg.maxConnections ?? 1);
    m.setMaxConnections(cfg.maxConnections);
    meters.set(account, m);
    // The previous stream is released (player.stop) before the next load (§5.11).
    if (player && st.status !== 'idle') await player.stop();
    await release();
    const lease = await guard.acquire(account, 'main');
    if (s.token !== token) { lease.release(); return; }
    s.lease = lease;
    lease.onRevoke(() => { if (sess === s) void stopInternal(); });
    const ac = { aborted: false, addEventListener() { /* resolvers are pure */ }, removeEventListener() { /* noop */ } };
    const preq: import('@tuo/source-core').PlayRequest = { ref: req.ref, row: s.row };
    if (req.episode) preq.episode = req.episode;
    if (req.catchup) preq.catchup = req.catchup;
    if (req.alternate) preq.alternate = true;
    const src: PlayerSource = await resolver.resolve(preq, { cfg, target: deps.target, lessons: deps.lessons, signal: ac });
    if (s.token !== token) { await release(); return; }
    const p = await ensurePlayer();
    if (s.token !== token) { await release(); return; }
    const resume = !src.live ? deps.data.user.progress(s.key as ItemKey) : undefined;
    if (resume && resume.pos > 60 && !deps.data.user.isWatched(s.key as ItemKey) && src.startPosition === undefined) src.startPosition = resume.pos;
    deps.marks('zap:load-called');
    set({ live: !!src.live });
    await p.load(src);
    if (s.token === token) startProgressTimer();
  }

  async function onError(e: PlayerError): Promise<void> {
    const s = sess;
    set({ error: e, status: 'error' });
    if (!s || !e.fatal) return;
    if (ALTERNATE_CODES.test(e.code) && !s.alternateTried && s.ref.kind === 'live') {
      s.alternateTried = true;
      await run(Object.assign({}, s.req, { alternate: true }), s);
      return;
    }
    const status = (e.params as { status?: number } | undefined)?.status;
    if ((e.code === 'NETWORK_FORBIDDEN' || (status !== undefined && LIMIT_STATUS.indexOf(status) >= 0)) && !s.limitRetried) {
      // Stream limit: release, wait 4 s, retry once, then surface `stream-limit` (§2.4).
      s.limitRetried = true;
      await release();
      setT(() => { if (sess === s) void run(s.req, s); }, STREAM_LIMIT_RETRY_MS);
      return;
    }
    if (s.limitRetried && (e.code === 'NETWORK_FORBIDDEN' || (status !== undefined && LIMIT_STATUS.indexOf(status) >= 0))) {
      set({ error: makeError(e.code, Object.assign({}, e, { params: Object.assign({}, e.params, { reason: 'stream-limit' }) })) });
    }
    await release();
  }

  async function run(req: PlayArg, reuse?: Session): Promise<void> {
    const t = reuse ? reuse.token : ++token;
    const row = req.row ?? (req.idx !== undefined ? await deps.data.row(req.ref.source, req.ref.kind, req.idx) : undefined);
    if (!row) throw makeError('UNSUPPORTED_FEATURE', { message: 'play() needs a row or a row index' });
    const s: Session = reuse ?? { token: t, ref: req.ref, row, req, alternateTried: false, limitRetried: false, key: keyOf(req.ref, req.episode) };
    if (req.idx !== undefined) s.idx = req.idx;
    if (!reuse) {
      if (sess && sess !== s) await saveProgress();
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
    stopProgressTimer();
    if (zapTimer !== undefined) { clearT(zapTimer); zapTimer = undefined; }
    await saveProgress();
    if (player) await player.stop();
    await release();
    sess = undefined;
    deps.keepAwake.off();
    deps.data.setActivity({ playing: false });
    set({ status: 'idle', error: null, currentTime: 0 });
  }

  function zapList(source: SourceId): ArrayLike<number> | undefined {
    return zapLists.get(source) ?? deps.data.section(source, 'live')?.order('provider');
  }

  function tuneTo(pos: number): void {
    const s = sess;
    if (!s) return;
    const list = zapList(s.ref.source);
    if (!list || !list.length) return;
    const idx = list[pos]!;
    const sec = deps.data.section(s.ref.source, 'live');
    void deps.data.row(s.ref.source, 'live', idx).then((row) => run({ ref: row.ref, row, idx }));
    if (sec) set({ row: { ref: s.ref, name: sec.name(idx), ext: sec.ext[idx] ?? 0 } });
  }

  const api: AppPlaybackController = {
    play: (req) => run(req as PlayArg),
    zap(delta) {
      const s = sess;
      if (!s || s.ref.kind !== 'live') return;
      const list = zapList(s.ref.source);
      if (!list || !list.length) return;
      let pos = zapTarget;
      if (pos === undefined) {
        pos = 0;
        if (s.idx !== undefined) for (let i = 0; i < list.length; i++) if (list[i] === s.idx) { pos = i; break; }
      }
      pos = (pos + delta + list.length) % list.length;
      zapTarget = pos;
      const t = now();
      const burst = t - lastZapAt < ZAP_WINDOW_MS;
      lastZapAt = t;
      if (zapTimer !== undefined) { clearT(zapTimer); zapTimer = undefined; }
      // An isolated CH± tunes at once; within 1.5 s of the previous press it waits 500 ms (OwnTV ZapTuneDelay).
      if (!burst) { zapTarget = undefined; tuneTo(pos); return; }
      const target = pos;
      zapTimer = setT(() => { zapTimer = undefined; zapTarget = undefined; tuneTo(target); }, ZAP_DELAY_MS);
    },
    stop: () => stopInternal(),
    layout(mode, rect) { layoutRect = rect; set({ layout: mode }); },
    rect: () => layoutRect,
    state: () => st,
    on(cb) { subs.add(cb); return () => { subs.delete(cb); }; },
    canPlay(row) {
      const k = `${row.ref.kind}:${row.containerExt ?? row.ext}`;
      const hit = verdicts.get(k);
      if (hit) return hit;
      verdicts.set(k, 'unknown');
      // The player's own canPlay with the build's caps table, on a synthetic source of the row's container.
      const ext = ['', 'ts', 'm3u8', 'mp4', 'mkv', 'avi'][row.containerExt ?? row.ext] ?? '';
      if (ext) {
        void ensurePlayer().then((p) => p.canPlay({ url: `https://invalid.example/x.${ext}`, live: row.ref.kind === 'live', hints: { filename: `x.${ext}` } }))
          .then((r) => { verdicts.set(k, r.verdict === 'no' ? 'no' : r.verdict === 'yes' ? 'yes' : 'unknown'); }, () => undefined);
      }
      return 'unknown';
    },
    attachSurface(video) { surface = video; if (player) player.attach(video as never); },
    setZapList(source, order) { zapLists.set(source, order); },
    async setHidden(hidden) {
      if (hidden) {
        if (sess) { hiddenResume = sess.req; await stopInternal(); }
      } else if (hiddenResume) {
        const r = hiddenResume; hiddenResume = undefined;
        cfgCache.clear(); // re-resolve (Stalker/tmp links need it)
        await run(r);
      }
    },
    saveProgress,
  };
  return api;
}
