import {
  classifyError, classifySource, Emitter, evaluate, makeError, probeRequests, redact, resolveRecovery, Store,
} from '@monktv/player-core';
import type {
  CanPlayOptions, CanPlayResult, Capabilities, EngineAdapter, EngineContext, EngineInstance, LoadOptions, LogLevel,
  PlaybackReasonCode, PlaybackStats, Player, PlayerError, PlayerEvents, PlayerOptions, PlayerSource, PlayerState,
  PlayerStatus, SessionEndReason, SubtitleInput, TextTrack, TimeRange, Unsubscribe,
} from '@monktv/player-core';
import { probeCapabilities, sniff } from './probe';

const LEVELS: Record<LogLevel, number> = { silent: 0, error: 1, warn: 2, info: 3, debug: 4 };
const AUTH_CODES: PlaybackReasonCode[] = ['NETWORK_UNAUTHORIZED', 'NETWORK_FORBIDDEN', 'NETWORK_GONE'];

let nextId = 0;

function ranges(r: TimeRanges): TimeRange[] {
  const out: TimeRange[] = [];
  for (let i = 0; i < r.length; i++) out.push({ start: r.start(i), end: r.end(i) });
  return out;
}

function sameRanges(a: TimeRange[], b: TimeRange[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i]!.start - b[i]!.start) > 0.01 || Math.abs(a[i]!.end - b[i]!.end) > 0.01) return false;
  return true;
}

interface Session {
  token: number;
  source: PlayerSource;
  url: string;
  headers?: Record<string, string>;
  engine: EngineAdapter;
  instance: EngineInstance | null;
  abort: AbortController;
  preflight: CanPlayResult;
  startedAt: number;
  everPlayed: boolean;
  firstFrameSent: boolean;
  refreshed: boolean;
  prefApplied: boolean;
  reconnects: number;
  fallbackUsed: boolean;
  /** Sidecars shown by an optional SubtitleRenderer (e.g. ASS); destroyed with the engine instance. */
  rendered: Array<{ track: TextTrack; setOffset?(s: number): void; destroy(): void }>;
  startupTimer?: ReturnType<typeof setTimeout>;
  stallTimer?: ReturnType<typeof setInterval>;
  lastProgressAt: number;
  lastTime: number;
  settle?: { resolve: () => void; reject: (e: PlayerError) => void };
  ended: boolean;
  /** +1 on every engine start and teardown: a late result of an older engine of this session is dropped. */
  run: number;
}

interface Keep {
  audioLang?: string;
  textLang?: string | null;
  volume: number;
  muted: boolean;
  rate: number;
}

class WebPlayer implements Player {
  readonly id = `p${++nextId}`;
  private store: Store;
  private events = new Emitter<PlayerEvents>();
  private video: HTMLVideoElement | null = null;
  private session: Session | null = null;
  private caps: Capabilities | null = null;
  private pluginCleanups: Array<() => void> = [];
  private videoOff: Array<() => void> = [];
  private destroyed = false;
  /** Settles once every engine destroyed so far has closed (its destroy() promise). */
  private closing: Promise<void> = Promise.resolve();
  /** Engines whose destroy() has not settled yet. */
  private closingCount = 0;
  /** Token of the load() that is still in its preflight (it counts while it is the current one). */
  private opening = -1;
  /** Aborts of the canPlay() inspections in progress. */
  private inspections = new Set<() => void>();

  constructor(private options: PlayerOptions) {
    if (!options || !Array.isArray(options.engines)) throw new TypeError('createPlayer: options.engines is required on web');
    this.store = new Store(options.timeUpdateIntervalMs ?? 250);
    for (const p of options.plugins ?? []) {
      if (p.apiVersion !== 1) { this.log('warn', `plugin ${p.name}: unsupported apiVersion ${String(p.apiVersion)}`); continue; }
      const off = p.setup(this);
      if (typeof off === 'function') this.pluginCleanups.push(off);
    }
  }

  // ── logging / events ──────────────────────────────────────────────────────
  private log(level: Exclude<LogLevel, 'silent'>, ...args: unknown[]): void {
    const max = LEVELS[this.options.logLevel ?? 'warn'];
    if (LEVELS[level] > max) return;
    const logger = this.options.logger ?? console;
    logger[level](`[tuo-player ${this.id}]`, ...args.map((a) => redact(a)));
  }

  private emit<E extends keyof PlayerEvents>(event: E, payload: PlayerEvents[E]): void {
    this.events.emit(event, redact(payload));
  }

  on<E extends keyof PlayerEvents>(event: E, listener: (payload: PlayerEvents[E]) => void): Unsubscribe {
    return this.events.on(event, listener);
  }

  subscribe = (listener: () => void): Unsubscribe => this.store.subscribe(listener);
  getState = (): PlayerState => this.store.getState();

  private setStatus(status: PlayerStatus): void {
    const previous = this.store.getState().status;
    if (previous === status) return;
    this.store.set({ status });
    this.emit('statusChange', { status, previous });
  }

  // ── element ───────────────────────────────────────────────────────────────
  attach(video: HTMLVideoElement): void {
    for (const off of this.videoOff) off();
    this.videoOff = [];
    this.video = video;
    const on = (type: string, fn: () => void) => {
      video.addEventListener(type, fn);
      this.videoOff.push(() => video.removeEventListener(type, fn));
    };
    const active = () => !!this.session && !this.session.ended;
    on('playing', () => { if (active()) this.setStatus('playing'); });
    on('pause', () => { if (active() && !video.ended) this.setStatus('paused'); });
    on('waiting', () => { if (active()) this.setStatus('buffering'); });
    on('ended', () => {
      const s = this.session;
      if (!s || s.ended || this.store.getState().live) return;
      this.setStatus('ended');
      this.emit('ended', {});
      this.endSession('ended');
    });
    on('timeupdate', () => {
      if (!active()) return;
      const s = this.session!;
      if (video.currentTime !== s.lastTime) { s.lastTime = video.currentTime; s.lastProgressAt = Date.now(); }
      if (!s.firstFrameSent && !video.paused && video.currentTime > 0 && typeof (video as HTMLVideoElement & { requestVideoFrameCallback?: unknown }).requestVideoFrameCallback !== 'function') this.firstFrame(s);
      if (this.store.setTime(video.currentTime, video.duration)) this.emit('timeUpdate', { currentTime: video.currentTime, duration: video.duration });
    });
    on('durationchange', () => { if (active()) this.store.set({ duration: video.duration }); });
    on('progress', () => {
      if (!active()) return;
      const b = ranges(video.buffered);
      if (!sameRanges(b, this.store.getState().buffered)) { this.store.set({ buffered: b, seekable: ranges(video.seekable) }); this.emit('bufferedChange', { buffered: b }); }
    });
    on('volumechange', () => { this.store.set({ volume: video.volume, muted: video.muted }); this.emit('volumeChange', { volume: video.volume, muted: video.muted }); });
    on('ratechange', () => { this.store.set({ rate: video.playbackRate }); this.emit('rateChange', { rate: video.playbackRate }); });
    on('seeking', () => { if (active()) this.emit('seeking', { target: video.currentTime }); });
    on('seeked', () => { if (active()) { this.store.setTime(video.currentTime, video.duration, true); this.emit('seeked', { currentTime: video.currentTime }); } });
    on('resize', () => { if (active()) this.store.set({ videoSize: { width: video.videoWidth, height: video.videoHeight } }); });
  }

  private requireVideo(): HTMLVideoElement {
    if (!this.video) throw new Error('Player.attach(videoElement) must be called before load()');
    return this.video;
  }

  // ── canPlay ───────────────────────────────────────────────────────────────
  /** A stream is open, opening (from the first tick of load()) or still closing. After a natural end the engine is kept. */
  private streamActive(): boolean {
    const s = this.session;
    return this.closingCount > 0 || this.store.isCurrent(this.opening) || !!s && (!s.ended || !!s.instance);
  }

  /** `inspect` makes a request only while no stream is active, and load() aborts it: the two never use two connections. */
  async canPlay(source: PlayerSource, options: CanPlayOptions = {}): Promise<CanPlayResult> {
    const forced = this.options.engine && this.options.engine !== 'auto' ? this.options.engine : undefined;
    const engines = this.options.engines.filter((e) => (!options.engines || options.engines.indexOf(e.id) >= 0) && (!forced || e.id === forced));
    let sniffSig;
    let inspectedCodecs: string | undefined;
    const inspect = this.streamActive() ? 'none' : options.inspect;
    const ctrl = new AbortController();
    const abort = () => ctrl.abort();
    if (options.signal?.aborted) abort();
    else options.signal?.addEventListener('abort', abort);
    this.inspections.add(abort);
    try {
      if (inspect === 'sniff') {
        const r = await sniff(source.url, { headers: source.headers, signal: ctrl.signal, timeoutMs: options.timeoutMs });
        sniffSig = r.signature;
      }
      if (inspect === 'manifest' && !source.codecs) {
        // Only a registered adapter reads the manifest, with the library it already imports.
        const kind = classifySource(source).kind;
        const inspector = engines.find((e) => e.inspect && e.kinds.indexOf(kind) >= 0 && e.isAvailable());
        if (inspector) {
          const info = await inspector.inspect!(source.url, kind, {
            ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
            signal: ctrl.signal,
            ...(source.headers ? { headers: source.headers } : {}),
            ...(this.options.requestFilter ? { requestFilter: this.options.requestFilter } : {}),
          }).catch(() => null);
          inspectedCodecs = info?.codecs;
        }
      }
    } finally {
      this.inspections.delete(abort);
      options.signal?.removeEventListener('abort', abort);
    }
    const caps = await this.capabilitiesFor(source, engines, inspectedCodecs);
    const res = evaluate(source, caps, engines, {
      hasRequestFilter: !!this.options.requestFilter,
      engineOrder: this.options.engineOrder ?? this.options.caps?.engineOrder,
      only: forced ? [forced] : options.engines,
      sniff: sniffSig,
      inspectedCodecs,
    });
    if (options.inspect === 'manifest' && !inspectedCodecs && res.unknowns.indexOf('manifest') < 0 && (res.kind === 'hls' || res.kind === 'dash')) res.unknowns.push('manifest');
    return res;
  }

  private async capabilitiesFor(source: PlayerSource, engines: EngineAdapter[], codecs?: string): Promise<Capabilities> {
    const base = this.caps ?? (this.caps = await probeCapabilities({ caps: this.options.caps }));
    const reqs = probeRequests(source, Array.from(new Set(engines.map((e) => e.id))), base, codecs);
    const drm = source.drm ? (Object.keys(source.drm.systems) as Array<keyof typeof source.drm.systems>) : undefined;
    if (!reqs.length && !drm) return base;
    // The base has no answers; its browser flags stay those of the first probe (Shaka's polyfills can add EME later).
    const { runtime } = await probeCapabilities({ requests: reqs, drm });
    return { ...base, runtime: { ...base.runtime, answers: runtime.answers, drm: runtime.drm } };
  }

  // ── load ──────────────────────────────────────────────────────────────────
  async load(source: PlayerSource, opts: LoadOptions = {}): Promise<void> {
    if (this.destroyed) throw makeError('ABORTED', { message: 'Player destroyed', phase: 'preflight' });
    const video = this.requireVideo();
    const keep = opts.keepSelection ? this.captureKeep() : undefined;
    // The newest call wins: the token is taken before the first await.
    const token = this.opening = this.store.nextToken();
    this.inspections.forEach((abort) => abort());
    const superseded = () => makeError('ABORTED', { message: 'Superseded by another load()', phase: 'preflight', sourceId: source.id });
    await this.teardownSession('replaced');
    if (!this.store.isCurrent(token)) throw superseded();
    const abort = new AbortController();
    if (opts.signal) {
      if (opts.signal.aborted) abort.abort();
      else opts.signal.addEventListener('abort', () => abort.abort(), { once: true });
    }
    this.store.set({ source, engine: null, error: null, currentTime: 0, duration: NaN, buffered: [], seekable: [], tracks: { video: [], audio: [], text: [] }, selection: { video: 'auto', audio: null, text: null }, live: !!source.live });
    this.setStatus('loading');
    const startedAt = Date.now();

    let preflight: CanPlayResult;
    try {
      preflight = await this.canPlay(source);
    } catch (e) {
      throw this.finalError(classifyError(e, { phase: 'preflight', sourceId: source.id }), token);
    } finally {
      if (this.opening === token) this.opening = -1;
    }
    if (!this.store.isCurrent(token) || abort.signal.aborted) throw superseded();
    if (preflight.verdict === 'no' || !preflight.engine) {
      const r = preflight.reasons[0];
      const code = r?.code ?? 'UNKNOWN';
      const err = makeError(code, {
        ...r, phase: 'preflight', fatal: true, sourceId: source.id, everPlayed: false,
        recovery: resolveRecovery(code, { phase: 'preflight', live: !!source.live, canRefresh: !!source.refresh, hasOtherEngine: false }),
      });
      throw this.finalError(err, token);
    }
    const adapter = this.options.engines.find((e) => e.id === preflight.engine && e.kinds.indexOf(preflight.kind) >= 0) ?? this.options.engines.find((e) => e.id === preflight.engine)!;
    const session: Session = {
      token, source, url: source.url, headers: source.headers, engine: adapter, instance: null, abort, preflight, startedAt,
      everPlayed: false, firstFrameSent: false, refreshed: false, prefApplied: false, reconnects: 0, fallbackUsed: false, rendered: [],
      lastProgressAt: Date.now(), lastTime: 0, ended: false, run: 0,
    };
    this.session = session;
    const done = new Promise<void>((resolve, reject) => { session.settle = { resolve, reject }; });
    // Mark as handled so an early reject never shows up as an unhandled rejection before we await it.
    done.catch(() => undefined);
    abort.signal.addEventListener('abort', () => {
      if (!session.ended) void this.teardownSession('stopped', makeError('ABORTED', { message: 'Load aborted by signal', phase: 'startup', sourceId: source.id }));
    }, { once: true });
    void this.startEngine(session, opts.startPosition ?? source.startPosition, keep, video);
    return done;
  }

  private captureKeep(): Keep {
    const st = this.store.getState();
    const audio = st.tracks.audio.find((a) => a.id === st.selection.audio);
    const text = st.selection.text === null ? null : st.tracks.text.find((t) => t.id === st.selection.text)?.language;
    return { audioLang: audio?.language, textLang: text, volume: st.volume, muted: st.muted, rate: st.rate };
  }

  private makeCtx(session: Session, adapter: EngineAdapter, video: HTMLVideoElement): EngineContext {
    return {
      video,
      source: session.source,
      options: this.options,
      ...(this.options.requestFilter ? { requestFilter: this.options.requestFilter } : {}),
      signal: session.abort.signal,
      preflight: session.preflight,
      makeError: (code, partial = {}) => makeError(code, {
        engine: adapter.id,
        ...partial,
        phase: session.everPlayed ? 'playback' : 'startup',
        everPlayed: session.everPlayed,
        position: video.currentTime,
        ...(session.source.id ? { sourceId: session.source.id } : {}),
      }),
    };
  }

  private async startEngine(session: Session, startPosition: number | undefined, keep: Keep | undefined, video: HTMLVideoElement): Promise<void> {
    const adapter = session.engine; // of this start: a fallback replaces session.engine, late errors keep this id
    const run = ++session.run;
    const current = () => !session.ended && session.run === run;
    this.clearTimers(session);
    const startupMs = this.options.startupTimeoutMs ?? 15000;
    session.startupTimer = setTimeout(() => {
      if (current() && !session.firstFrameSent) {
        void this.onFatal(session, makeError('STARTUP_TIMEOUT', { message: `No frame within ${startupMs} ms of load()`, phase: 'startup', engine: adapter.id, everPlayed: session.everPlayed, sourceId: session.source.id, params: { timeoutMs: startupMs } }));
      }
    }, startupMs);
    let instance: EngineInstance;
    try {
      instance = await adapter.create(this.makeCtx(session, adapter, video));
    } catch (e) {
      if (current()) void this.onFatal(session, classifyError(e, { phase: 'startup', engine: adapter.id, sourceId: session.source.id }));
      return;
    }
    if (!current()) { await instance.destroy(); return; }
    session.instance = instance;
    this.store.set({ engine: adapter.id });
    instance.on('error', (err) => { if (current()) void this.onFatal(session, err); });
    instance.on('warning', (w) => { if (current()) { this.log('warn', w.code, w.message); this.emit('warning', w); } });
    instance.on('state', (patch) => {
      if (!current()) return;
      this.store.set(patch);
      if (patch.tracks) {
        this.emit('tracksChange', patch.tracks);
        if (keep) this.applyKeep(instance, keep);
        else if (!session.prefApplied) this.applyPreferred(session, instance);
      }
      if (patch.selection) this.emit('selectionChange', patch.selection);
      if (patch.live && this.store.getState().live && current()) this.armStallTimer(session, video);
    });
    video.loop = !!this.options.loop && !session.source.live;
    if (keep) { instance.setVolume(keep.volume); instance.setMuted(keep.muted); instance.setRate(keep.rate); }
    else {
      if (this.options.muted !== undefined) instance.setMuted(this.options.muted);
      if (this.options.volume !== undefined) instance.setVolume(this.options.volume);
    }
    this.watchFirstFrame(session, video);
    if (!current()) return; // a listener above stopped or replaced the session: this instance is destroyed
    try {
      await instance.load(session.url, {
        ...(startPosition !== undefined ? { startPosition } : {}),
        ...(session.headers ? { headers: session.headers } : {}),
        live: !!session.source.live,
        ...(session.preflight.container ? { container: session.preflight.container } : {}),
      });
    } catch (e) {
      if (current()) void this.onFatal(session, classifyError(e, { phase: session.everPlayed ? 'playback' : 'startup', engine: adapter.id, sourceId: session.source.id }));
      return;
    }
    if (!current()) return;
    if (!keep && !session.prefApplied) this.applyPreferred(session, instance);
    this.setStatus('ready');
    if (!current()) return; // a 'ready' listener ended the session: no play(), sidecar or timer for a closed engine
    if (this.store.getState().live) this.armStallTimer(session, video);
    for (const sub of session.source.subtitles ?? []) {
      this.addSidecar(session, instance, sub).catch((w: PlayerError) => { if (current()) this.emit('warning', classifyError(w, { fatal: false })); });
    }
    if (this.options.autoplay !== false) {
      instance.play().catch((e: unknown) => {
        if (current()) this.emit('warning', makeError('UNSUPPORTED_FEATURE', { fatal: false, message: `Autoplay was blocked by the browser (${(e as Error)?.name ?? 'error'}); call play() after a user gesture`, phase: 'startup', everPlayed: false, params: { feature: 'autoplay' } }));
      });
    }
    session.settle?.resolve();
    session.settle = undefined;
  }

  private watchFirstFrame(session: Session, video: HTMLVideoElement): void {
    const v = video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
    if (typeof v.requestVideoFrameCallback === 'function') {
      v.requestVideoFrameCallback(() => { if (this.session === session && !session.ended) this.firstFrame(session); });
    }
  }

  private firstFrame(session: Session): void {
    if (session.firstFrameSent) return;
    session.firstFrameSent = true;
    if (session.startupTimer) clearTimeout(session.startupTimer);
    session.lastProgressAt = Date.now();
    if (session.everPlayed) return; // resumed after refresh/reconnect: firstFrame is emitted once per session
    session.everPlayed = true;
    this.emit('firstFrame', { startupMs: Date.now() - session.startedAt });
  }

  private armStallTimer(session: Session, video: HTMLVideoElement): void {
    if (session.stallTimer) return;
    const limit = this.options.stallTimeoutMs ?? 10000;
    session.lastProgressAt = Date.now();
    session.stallTimer = setInterval(() => {
      if (session.ended) return;
      const st = this.store.getState().status;
      if (video.currentTime !== session.lastTime) { session.lastTime = video.currentTime; session.lastProgressAt = Date.now(); return; }
      if ((st === 'playing' || st === 'buffering') && Date.now() - session.lastProgressAt > limit) {
        void this.onFatal(session, makeError('STALL_TIMEOUT', { message: `Live playback made no progress for ${limit} ms`, phase: 'playback', everPlayed: session.everPlayed, engine: session.engine.id, position: video.currentTime, sourceId: session.source.id, params: { timeoutMs: limit } }));
      }
    }, 1000);
  }

  private clearTimers(session: Session): void {
    if (session.startupTimer) clearTimeout(session.startupTimer);
    if (session.stallTimer) clearInterval(session.stallTimer);
    session.startupTimer = undefined;
    session.stallTimer = undefined;
  }

  /** preferredAudioLanguages / preferredTextLanguages: applied once per session, on the first track list. */
  private applyPreferred(session: Session, instance: EngineInstance): void {
    const pa = this.options.preferredAudioLanguages;
    const pt = this.options.preferredTextLanguages;
    if (!pa?.length && !pt?.length) { session.prefApplied = true; return; }
    const t = instance.getTracks();
    if (!t.audio.length && !t.text.length) return;
    session.prefApplied = true;
    const primary = (l?: string) => (l ?? '').toLowerCase().split('-')[0];
    const pick = <T extends { language?: string }>(list: T[], prefs: string[]): T | undefined => {
      for (const p of prefs) {
        const exact = list.find((x) => (x.language ?? '').toLowerCase() === p.toLowerCase());
        if (exact) return exact;
        const loose = list.find((x) => x.language && primary(x.language) === primary(p));
        if (loose) return loose;
      }
      return undefined;
    };
    if (pa?.length) {
      const a = pick(t.audio, pa);
      if (a && !a.default) instance.selectAudio(a.id);
    }
    if (pt?.length) {
      const x = pick(t.text, pt);
      if (x) instance.selectText(x.id);
    }
  }

  private applyKeep(instance: EngineInstance, keep: Keep): void {
    const t = instance.getTracks();
    if (keep.audioLang) {
      const a = t.audio.find((x) => x.language === keep.audioLang);
      if (a && !a.default) instance.selectAudio(a.id);
    }
    if (keep.textLang === null) return;
    if (keep.textLang) {
      const x = t.text.find((y) => y.language === keep.textLang);
      if (x) instance.selectText(x.id);
    }
  }

  // ── errors and recovery ───────────────────────────────────────────────────
  private async onFatal(session: Session, raw: PlayerError): Promise<void> {
    if (session.ended) return;
    const video = this.video!;
    const phase: PlayerError['phase'] = session.everPlayed ? 'playback' : 'startup';
    const live = !!session.source.live || this.store.getState().live;
    const err: PlayerError = {
      ...raw,
      fatal: true,
      phase: raw.phase === 'preflight' ? 'preflight' : phase,
      everPlayed: session.everPlayed,
      position: video.currentTime,
      ...(session.source.id ? { sourceId: session.source.id } : {}),
    };
    const httpStatus = typeof err.params?.httpStatus === 'number' ? err.params.httpStatus : undefined;
    const others = session.preflight.candidates.filter((c) => c.engine !== session.engine.id && c.verdict !== 'no');
    err.recovery = resolveRecovery(err.code, {
      phase: err.phase, live, httpStatus,
      hasOtherEngine: others.length > 0,
      canRefresh: !!session.source.refresh && !session.refreshed,
    });
    this.log('error', err.code, err.message);

    // 1. Auth/gone: refresh the source once, then reload at the current position with keepSelection.
    if (AUTH_CODES.indexOf(err.code) >= 0 && session.source.refresh && !session.refreshed) {
      session.refreshed = true;
      const run = session.run;
      const reason = err.code === 'NETWORK_GONE' ? 'gone' : 'auth';
      try {
        const fresh = await session.source.refresh({ reason, error: redact(err), signal: session.abort.signal });
        if (session.ended || session.run !== run) return;
        await this.restart(session, fresh, session.everPlayed ? video.currentTime : undefined);
        return;
      } catch (e) {
        if (session.ended || session.run !== run) return;
        this.log('warn', 'source.refresh failed', e);
        err.recovery = 'other-source';
      }
    }

    // 2. Live reconnect on network/timeout errors during playback.
    const reconnectable = err.category === 'network' || err.category === 'timeout' || err.category === 'network-blocked' && err.code !== 'NETWORK_MIXED_CONTENT' && err.code !== 'NETWORK_CORS';
    const max = this.options.maxReconnects ?? 3;
    if (live && err.phase === 'playback' && reconnectable && session.reconnects < max) {
      session.reconnects++;
      const delayMs = 1000 * Math.pow(2, session.reconnects - 1);
      this.emit('reconnecting', { attempt: session.reconnects, max, delayMs });
      this.setStatus('buffering');
      await this.teardownInstance(session);
      await new Promise((r) => setTimeout(r, delayMs));
      if (session.ended) return;
      let fresh: { url: string; headers?: Record<string, string> } | undefined;
      if (session.source.refresh) {
        try { fresh = await session.source.refresh({ reason: 'reconnect', error: redact(err), signal: session.abort.signal }); } catch (e) { this.log('warn', 'refresh(reconnect) failed', e); }
      }
      if (session.ended) return;
      await this.restart(session, fresh, undefined);
      return;
    }
    if (live && err.phase === 'playback' && reconnectable) err.attempt = session.reconnects;

    // 3. One-hop engine fallback. Q8: native HLS failing falls back to hls.js automatically (when registered);
    //    other engines fall back only with options.engineFallback, for UNSUPPORTED_* / MEDIA_CORRUPT.
    const nativeHls = session.engine.id === 'html-video' && session.preflight.kind === 'hls' && AUTH_CODES.indexOf(err.code) < 0 && err.code !== 'NETWORK_MIXED_CONTENT';
    const hlsjsNext = nativeHls ? this.options.engines.find((e) => e.id === 'hlsjs' && e.isAvailable()) : undefined;
    if (!session.fallbackUsed && (hlsjsNext || this.options.engineFallback && err.recovery === 'other-engine' && others.length)) {
      const next = hlsjsNext ?? this.options.engines.find((e) => e.id === others[0]!.engine);
      if (next) {
        session.fallbackUsed = true;
        this.emit('warning', { ...err, fatal: false });
        await this.teardownInstance(session);
        if (session.ended) return;
        session.engine = next;
        void this.startEngine(session, session.everPlayed ? video.currentTime : undefined, this.captureKeep(), video);
        return;
      }
    }

    // 4. Give up: typed error to the app.
    await this.teardownSession('error', err);
  }

  private async restart(session: Session, fresh: { url: string; headers?: Record<string, string> } | undefined, position: number | undefined): Promise<void> {
    const keep = this.captureKeep();
    await this.teardownInstance(session);
    if (session.ended) return;
    if (fresh) { session.url = fresh.url; if (fresh.headers) session.headers = fresh.headers; }
    session.firstFrameSent = false;
    void this.startEngine(session, position, keep, this.video!);
  }

  private async teardownInstance(session: Session): Promise<void> {
    session.run++;
    this.clearTimers(session);
    for (const r of session.rendered.splice(0)) { try { r.destroy(); } catch (e) { this.log('warn', 'subtitle renderer destroy failed', e); } }
    const inst = session.instance;
    session.instance = null;
    if (inst) {
      const before = this.closing;
      // destroy() is called now, not after `before`: mpegts.js aborts its fetch synchronously.
      this.closingCount++;
      this.closing = (async () => {
        try { await inst.destroy(); } catch (e) { this.log('warn', 'engine destroy failed', e); }
        this.closingCount--;
        await before;
      })();
    }
    await this.closing;
  }

  /** Ends the current session: destroys the engine, emits sessionEnd, rejects a pending load() with `err`. */
  private async teardownSession(reason: SessionEndReason, err?: PlayerError): Promise<void> {
    const s = this.session;
    if (!s) return;
    // Already over: a natural end keeps the engine (last frame) until now, and a close in progress is waited for.
    if (s.ended) return this.teardownInstance(s);
    s.ended = true;
    const position = this.video?.currentTime ?? 0;
    const duration = this.video?.duration ?? NaN;
    await this.teardownInstance(s);
    s.settle?.reject(err ?? makeError('ABORTED', { message: reason === 'replaced' ? 'Superseded by another load()' : `Player ${reason}`, phase: s.everPlayed ? 'playback' : 'startup', everPlayed: s.everPlayed, ...(s.source.id ? { sourceId: s.source.id } : {}) }));
    s.settle = undefined;
    if (err && reason === 'error' && this.store.isCurrent(s.token)) {
      this.store.set({ error: err });
      this.setStatus('error');
      this.emit('error', err);
    }
    this.emit('sessionEnd', { reason, position, duration, ...(s.source.id ? { sourceId: s.source.id } : {}) });
  }

  private endSession(reason: SessionEndReason): void {
    const s = this.session;
    if (!s || s.ended) return;
    s.ended = true;
    this.clearTimers(s);
    this.emit('sessionEnd', { reason, position: this.video?.currentTime ?? 0, duration: this.video?.duration ?? NaN, ...(s.source.id ? { sourceId: s.source.id } : {}) });
  }

  private finalError(err: PlayerError, token: number): PlayerError {
    if (this.store.isCurrent(token)) {
      this.store.set({ error: err });
      this.setStatus('error');
      this.emit('error', err);
    }
    return err;
  }

  // ── transport ─────────────────────────────────────────────────────────────
  private inst(): EngineInstance | null { return this.session && !this.session.ended ? this.session.instance : null; }

  async play(): Promise<void> { await this.inst()?.play(); }
  pause(): void { this.inst()?.pause(); }
  async seek(position: number): Promise<void> {
    const i = this.inst();
    if (!i) return;
    i.seek(position);
  }
  async stop(): Promise<void> {
    // A load() still in its preflight has no session yet: advancing the token makes it bail out instead of opening a
    // stream after the caller believed playback had stopped (and released its connection lease).
    const token = this.store.nextToken();
    await this.teardownSession('stopped');
    if (this.destroyed || !this.store.isCurrent(token)) return;
    this.store.set({ source: null, engine: null, currentTime: 0, duration: NaN, buffered: [], seekable: [] });
    this.setStatus('idle');
  }
  async destroy(): Promise<void> {
    if (this.destroyed) return this.closing;
    this.destroyed = true;
    this.store.nextToken();
    await this.teardownSession('destroyed');
    for (const off of this.pluginCleanups) { try { off(); } catch (e) { this.log('warn', 'plugin cleanup failed', e); } }
    this.pluginCleanups = [];
    for (const off of this.videoOff) off();
    this.videoOff = [];
    this.setStatus('destroyed');
    this.events.clear();
  }
  setRate(rate: number): void { const i = this.inst(); if (i) i.setRate(rate); else if (this.video) this.video.playbackRate = rate; }
  setVolume(volume: number): void { const i = this.inst(); if (i) i.setVolume(volume); else if (this.video) this.video.volume = volume; }
  setMuted(muted: boolean): void { const i = this.inst(); if (i) i.setMuted(muted); else if (this.video) this.video.muted = muted; }
  // state.selection changes only when the engine reports the switch (engine 'state' events), never optimistically.
  selectAudioTrack(id: string): void { this.inst()?.selectAudio(id); }
  selectTextTrack(id: string | null): void { this.inst()?.selectText(id); }
  selectVideoQuality(id: string | 'auto'): void { this.inst()?.selectQuality(id); }

  async addSubtitle(sub: SubtitleInput): Promise<TextTrack> {
    const i = this.inst();
    if (!i) throw makeError('ABORTED', { message: 'No source loaded', fatal: false, phase: 'playback' });
    return this.addSidecar(this.session!, i, sub);
  }

  /**
   * Sidecar routing: a registered SubtitleRenderer that handles the format and passes its feature check wins;
   * otherwise the engine's text path (WebVTT through <track>, any format through Shaka). Anything else is a
   * typed UNSUPPORTED_SUBTITLE_FORMAT: SRT/ASS have no text parser in v1 (Q2 gate: media-captions not adopted).
   * One that is ready after its engine was replaced or closed is dropped (ABORTED).
   */
  private async addSidecar(session: Session, i: EngineInstance, sub: SubtitleInput): Promise<TextTrack> {
    const gone = () => session.ended || session.instance !== i;
    const aborted = () => makeError('ABORTED', { fatal: false, phase: 'playback', message: 'Session ended' });
    const renderer = (this.options.subtitleRenderers ?? []).find((r) => r.formats.indexOf(sub.format) >= 0 && r.isAvailable());
    if (renderer && this.video) {
      const r = await renderer.attach(this.video, sub, { signal: session.abort.signal });
      if (gone()) { r.destroy(); throw aborted(); }
      session.rendered.push(r);
      this.store.set({ tracks: this.mergedTracks(i) });
      return r.track;
    }
    if (!i.addSubtitle) throw makeError('UNSUPPORTED_SUBTITLE_FORMAT', { fatal: false, phase: 'playback', message: `${session.engine.id} cannot add sidecar subtitles`, params: { format: sub.format } });
    const t = await i.addSubtitle(sub);
    if (gone()) throw aborted();
    this.store.set({ tracks: this.mergedTracks(i) });
    return t;
  }

  private mergedTracks(i: EngineInstance) {
    const t = i.getTracks();
    const extra = this.session ? this.session.rendered.map((r) => r.track) : [];
    return extra.length ? { ...t, text: t.text.concat(extra) } : t;
  }

  setSubtitleOffset(seconds: number): void {
    this.inst()?.setSubtitleOffset?.(seconds);
    for (const r of this.session?.rendered ?? []) r.setOffset?.(seconds);
    this.store.set({ subtitleOffset: seconds });
  }

  getStats(): PlaybackStats | null {
    const s = this.session;
    const i = this.inst();
    if (!s || !i) return null;
    return { engine: s.engine.id, bufferAhead: 0, rebufferCount: 0, rebufferTimeMs: 0, ...i.getStats() };
  }
}

/** Creates a web player. `options.engines` lists the engine adapters this app registers (others are never imported). */
export function createPlayer(options: PlayerOptions): Player {
  return new WebPlayer(options);
}
