// PlaybackController (DESIGN §2.6, §5.11, §5.12, §5.18): owns the single player layer, the stream lease, the zap
// debounce, the alternate-format swap, the stream-limit retry and progress writes. The player itself comes from
// @tuo/player-web with the build's preset ('#tuo-preset'), created lazily on the first play so neither the engines
// nor the preset sit in the initial UI chunk.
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
    playCfg(source: SourceId): Promise<{ plugin: string; cfg: Record<string, unknown>; account?: string; maxConnections?: number }>;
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
  /** Pending index lookup when the caller gave none (zap waits for it). */
  idxP?: Promise<void>;
  langApplied?: boolean;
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
  let hiddenLayout: PlaybackState['layout'] | undefined;
  let verdictsRev = 0;
  let warming: Promise<void> | undefined;
  const defaultOrders = new WeakMap<SectionView, { rev: number; list: Uint32Array }>();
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
      if (v === undefined || v === null || v === '' || v === 'auto') continue;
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

  async function release(): Promise<void> {
    const s = sess;
    if (s && s.lease) { const l = s.lease; s.lease = undefined; l.release(); }
  }

  async function start(req: PlayArg, s: Session): Promise<void> {
    // playCfg answers { plugin, cfg, account, maxConnections, secrets }: only `cfg` goes to the resolver.
    const pc = await cfgOf(req.ref.source);
    if (s.token !== token) return;
    const resolverLoad = deps.resolvers[pc.plugin];
    if (!resolverLoad) throw makeError('UNSUPPORTED_FEATURE', { message: `no resolver for ${pc.plugin} in this build` });
    const resolver = await resolverLoad();
    const account = pc.account ?? req.ref.source;
    const m = meters.get(account) ?? createAccountMeter(pc.maxConnections ?? 1);
    m.setMaxConnections(pc.maxConnections);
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
    const src: PlayerSource = await resolver.resolve(preq, { cfg: resolverCfg(req.ref.source, pc.cfg), target: deps.target, lessons: deps.lessons, signal: ac });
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
    else if (!reuse && req.ref.kind === 'live' && deps.data.indexOf) {
      // Screens play with { ref, row } only (§5.18): the zap position comes from the worker's rid lookup, off the load path.
      s.idxP = deps.data.indexOf(req.ref).then((i) => { if (i >= 0) s.idx = i; }, () => undefined).then(() => { s.idxP = undefined; });
    }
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
    // Nothing plays any more: the layer goes back to its hidden box, so no black full-screen video stays over the screens.
    set({ status: 'idle', error: null, currentTime: 0, layout: 'hidden' });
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
      const burst = t - lastZapAt < ZAP_WINDOW_MS;
      lastZapAt = t;
      if (zapTimer !== undefined) { clearT(zapTimer); zapTimer = undefined; }
      // An isolated CH± tunes at once; within 1.5 s of the previous press it waits 500 ms (OwnTV ZapTuneDelay).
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
