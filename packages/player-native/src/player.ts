import { Emitter, makeError, redact, resolveRecovery, Store, emptyTracks } from '@monktv/player-core';
import type {
  CanPlayOptions, CanPlayResult, CapsTable, LoadOptions, Logger, LogLevel, PlaybackReasonCode, Player, PlayerError, PlayerEvents, PlayerSource,
  PlayerState, PlayerStatus, SessionEndReason, TrackSelection, Unsubscribe,
} from '@monktv/player-core';
import { evaluateNative } from './can-play';
import { ViewHost, type NativeView, type ViewEvent, type StreamConnections } from './host';
import { MEDIA3, type NativeRuntime } from './runtime';
import { canAddSidecar, classifyNative, toNativeSource } from './source';
import { seconds } from './time';
import { mapTracks, type MappedTracks, type TrackLists } from './tracks';

const LEVELS: Record<LogLevel, number> = { silent: 0, error: 1, warn: 2, info: 3, debug: 4 };

export interface NativePlayerOptions {
  /** Static capabilities for canPlay() (@monktv/player-core/caps/android). Nothing imports a caps table implicitly. */
  caps?: CapsTable;
  /** From the first frame on: the native player is created muted. Default false. */
  muted?: boolean;
  /** Default true. */
  autoplay?: boolean;
  /** Until the source is ready. Default 15000. */
  startupTimeoutMs?: number;
  /** Live only. Default 10000. */
  stallTimeoutMs?: number;
  /** How long closing a source waits for each answer of the native player (see ViewHost.close). Default 3000. */
  releaseTimeoutMs?: number;
  /** Default: Media3 through react-native-video (Android). MPV for the iPhone module. */
  runtime?: NativeRuntime;
  /** Cancels the requests of a closed source, so a close need not wait for the native player's events. */
  connections?: StreamConnections;
  /** Default 250. */
  timeUpdateIntervalMs?: number;
  logger?: Logger;
  /** Default 'warn'. */
  logLevel?: LogLevel;
}

/** The part of `Player` this runtime implements. */
export interface NativePlayer extends Pick<Player,
  'id' | 'attach' | 'load' | 'stop' | 'destroy' | 'play' | 'pause' | 'seek' | 'getState' | 'subscribe' | 'on' | 'canPlay' | 'selectAudioTrack' | 'selectTextTrack'> {
  /** For <NativeVideoSurface> only. */
  readonly host: ViewHost;
}

interface Session {
  token: number;
  source: PlayerSource;
  live: boolean;
  view: NativeView;
  /** Titles of the sidecars passed to the player. */
  sidecars: string[];
  startedAt: number;
  ready: boolean;
  everPlayed: boolean;
  ended: boolean;
  /** What play() and pause() asked for. */
  paused: boolean;
  playing: boolean;
  buffering: boolean;
  pendingSeek?: number;
  lists: TrackLists;
  mapped?: MappedTracks;
  wantAudio?: string;
  text: string | null;
  settle?: { resolve: () => void; reject: (e: PlayerError) => void };
  startupTimer?: ReturnType<typeof setTimeout>;
  watch?: ReturnType<typeof setInterval>;
  /** A position was asked for and has not come back. */
  asking: boolean;
  /** The last position asked for was a real one, so it not moving means something. */
  measured: boolean;
  lastTime: number;
  lastProgressAt: number;
}

let nextId = 0;

class AndroidPlayer implements NativePlayer {
  readonly id = `n${++nextId}`;
  readonly host: ViewHost;
  private store: Store;
  private events = new Emitter<PlayerEvents>();
  private session: Session | null = null;
  private destroyed: Promise<void> | undefined;

  private readonly runtime: NativeRuntime;

  constructor(private options: NativePlayerOptions) {
    this.runtime = options.runtime ?? MEDIA3;
    this.store = new Store(0); // progressUpdateInterval already spaces the events: a second limit would drop every early one
    this.store.set({ muted: !!options.muted });
    this.host = new ViewHost(options.releaseTimeoutMs ?? 3000, (m) => this.log('warn', m), options.connections);
  }

  private log(level: Exclude<LogLevel, 'silent'>, ...args: unknown[]): void {
    if (LEVELS[level] > LEVELS[this.options.logLevel ?? 'warn']) return;
    (this.options.logger ?? console)[level](`[tuo-player ${this.id}]`, ...args.map((a) => redact(a)));
  }

  private emit<E extends keyof PlayerEvents>(event: E, payload: PlayerEvents[E]): void { this.events.emit(event, redact(payload)); }
  on<E extends keyof PlayerEvents>(event: E, listener: (payload: PlayerEvents[E]) => void): Unsubscribe { return this.events.on(event, listener); }
  subscribe = (listener: () => void): Unsubscribe => this.store.subscribe(listener);
  getState = (): PlayerState => this.store.getState();

  private setStatus(status: PlayerStatus): void {
    const previous = this.getState().status;
    if (previous === status) return;
    this.store.set({ status });
    this.emit('statusChange', { status, previous });
  }

  /** Nothing to do: the mounted <NativeVideoSurface player={this}> is the surface. A load() before it waits for it. */
  attach(): void { /* see above */ }

  /** Never makes a request, whatever `inspect` says. */
  async canPlay(source: PlayerSource, options: CanPlayOptions = {}): Promise<CanPlayResult> {
    return evaluateNative(source, this.options.caps, options, this.runtime);
  }

  // ── load ──────────────────────────────────────────────────────────────────
  async load(source: PlayerSource, opts: LoadOptions = {}): Promise<void> {
    if (this.destroyed) throw makeError('ABORTED', { message: 'Player destroyed', phase: 'preflight' });
    // The newest call wins: the token is taken before the first await.
    const token = this.store.nextToken();
    const superseded = () => makeError('ABORTED', { message: 'Superseded by another load()', phase: 'preflight', sourceId: source.id });
    await this.teardown('replaced');
    if (!this.store.isCurrent(token)) throw superseded();
    this.store.set({
      source, engine: null, error: null, currentTime: 0, duration: NaN, buffered: [], seekable: [], tracks: emptyTracks(),
      selection: { video: 'auto', audio: null, text: null }, live: !!source.live, videoSize: undefined,
    });
    this.setStatus('loading');
    const preflight = await this.canPlay(source);
    if (!this.store.isCurrent(token) || opts.signal?.aborted) throw superseded();
    if (preflight.verdict === 'no') {
      const r = preflight.reasons[0]!;
      const err = makeError(r.code, {
        ...r, phase: 'preflight', sourceId: source.id,
        recovery: resolveRecovery(r.code, { phase: 'preflight', live: !!source.live, canRefresh: !!source.refresh, hasOtherEngine: false }),
      });
      this.showError(err);
      throw err;
    }

    const paused = this.options.autoplay === false;
    const native = toNativeSource(source, classifyNative(source).kind, opts.startPosition ?? source.startPosition);
    const view = this.host.open({
      source: native, paused, muted: !!this.options.muted, progressUpdateInterval: this.options.timeUpdateIntervalMs ?? 250,
      selectedTextTrack: { type: 'disabled' },
    }, (e) => { if (!session.ended) this.onEvent(session, e); });
    const session: Session = this.session = {
      token, source, live: !!source.live, view, sidecars: (native.textTracks ?? []).map((t) => t.title), startedAt: Date.now(),
      ready: false, everPlayed: false, ended: false, paused, playing: false, buffering: false,
      lists: { audio: [], text: [], video: [] }, text: null, asking: false, measured: false, lastTime: 0, lastProgressAt: Date.now(),
    };
    const done = new Promise<void>((resolve, reject) => { session.settle = { resolve, reject }; });
    done.catch(() => undefined); // an early reject is never unhandled
    const startupMs = this.options.startupTimeoutMs ?? 15000;
    session.startupTimer = setTimeout(() => {
      this.fail(session, 'STARTUP_TIMEOUT', { message: `Not ready within ${startupMs} ms of load()`, params: { timeoutMs: startupMs } });
    }, startupMs);
    this.store.set({ engine: this.runtime.engine });
    opts.signal?.addEventListener('abort', () => {
      if (!session.ended) void this.teardown('stopped', makeError('ABORTED', { message: 'Load aborted by signal', phase: 'startup', sourceId: source.id }));
    }, { once: true });
    return done;
  }

  // ── events of the native view ─────────────────────────────────────────────
  private onEvent(s: Session, e: ViewEvent): void {
    switch (e.type) {
      case 'loadStart':
        // A ref command sent before the native view existed is lost (VideoManagerModule.kt:26-32).
        if (s.paused !== (this.options.autoplay === false)) this.command(s, s.paused ? 'pause' : 'resume');
        break;
      case 'load': this.onReady(s, e); break;
      case 'playing': s.playing = e.value; this.follow(s); break;
      case 'buffer': s.buffering = e.value; this.follow(s, !e.value); break;
      // Android sends it at every STATE_READY, so also when something else paused the player (audio focus).
      case 'ready': this.follow(s, true); break;
      case 'progress': this.onProgress(s, e); break;
      case 'seek': {
        if (!s.ready) break;
        const t = seconds(e.currentTime);
        if (t !== undefined) this.store.setTime(t, this.getState().duration, true);
        this.emit('seeked', { currentTime: this.getState().currentTime });
        break;
      }
      case 'audio': s.lists = { ...s.lists, audio: e.tracks }; this.publishTracks(s); break;
      case 'text': s.lists = { ...s.lists, text: e.tracks }; this.publishTracks(s); break;
      case 'video': s.lists = { ...s.lists, video: e.tracks }; this.publishTracks(s); break;
      case 'end': this.onEnd(s); break;
      case 'error': {
        const { code, ...rest } = this.runtime.mapError(e.error);
        // After "behind the live window" the library prepares again by itself (REV:2067-2072) and no prop turns that
        // off: like every other error it closes the source, so nothing opens that the app has not asked for.
        this.fail(s, code, rest);
        break;
      }
      case 'lost': this.fail(s, 'ABORTED', { message: 'The video surface was unmounted' }); break;
      case 'idle': break; // only the close waits for it
    }
  }

  private onReady(s: Session, e: Extract<ViewEvent, { type: 'load' }>): void {
    if (s.ready) return;
    s.ready = true;
    clearTimeout(s.startupTimer);
    this.setDuration(s, e.duration);
    // Like the web's live MPEG-TS, a live source has no end. Media3's own duration is the HLS/DASH window, or none.
    this.store.set({
      ...(s.live ? { duration: Infinity } : {}),
      ...(e.size?.width && e.size.height ? { videoSize: { width: e.size.width, height: e.size.height } } : {}),
    });
    const at = seconds(e.currentTime);
    if (at !== undefined) this.store.setTime(at, this.getState().duration, true);
    // The only event with all three lists: they also come one by one, text first, and an app that picks the languages
    // on the first tracksChange would find no audio.
    s.lists = { audio: e.audio ?? s.lists.audio, text: e.text ?? s.lists.text, video: e.video ?? s.lists.video };
    this.publishTracks(s);
    if (s.ended) return;
    this.setStatus('ready');
    if (s.ended) return; // a listener stopped or replaced the source
    if (s.pendingSeek !== undefined) this.seekNow(s, s.pendingSeek);
    this.warnSidecars(s);
    s.settle?.resolve();
    s.settle = undefined;
    this.follow(s);
    if (!s.ended) this.startWatch(s);
  }

  /** The status once ready. `settled`: the player is ready, so when it is not playing something paused it. */
  private follow(s: Session, settled = false): void {
    if (!s.ready || s.ended) return;
    const { status } = this.getState();
    if (s.playing) {
      if (!s.everPlayed) { s.everPlayed = true; s.lastProgressAt = Date.now(); this.emit('firstFrame', { startupMs: Date.now() - s.startedAt }); }
      if (!s.ended) this.setStatus('playing');
    } else if (s.paused || (settled && !s.buffering)) {
      if (status === 'playing' || status === 'buffering') this.setStatus('paused');
    } else if (s.buffering) this.setStatus('buffering');
  }

  /** A known length, or the window of a live source. An unknown one changes nothing. */
  private setDuration(s: Session, value: unknown): void {
    const d = seconds(value);
    if (!d) return;
    const st = this.getState();
    if (st.seekable[0]?.end !== d) this.store.set({ seekable: [{ start: 0, end: d }] });
    if (!s.live) this.store.set({ duration: d });
  }

  private onProgress(s: Session, e: Extract<ViewEvent, { type: 'progress' }>): void {
    if (!s.ready) return;
    this.setDuration(s, e.seekableDuration);
    const at = seconds(e.currentTime);
    if (at === undefined) return; // no duration: Android reports TIME_UNSET once and then nothing, see askPosition()
    this.setTime(s, at);
    const end = seconds(e.playableDuration);
    const buffered = end !== undefined && end > at ? [{ start: at, end }] : [];
    const old = this.getState().buffered;
    if (buffered.length !== old.length || Math.abs((buffered[0]?.end ?? 0) - (old[0]?.end ?? 0)) > 0.01) {
      this.store.set({ buffered });
      this.emit('bufferedChange', { buffered });
    }
  }

  private setTime(s: Session, at: number): void {
    if (at !== s.lastTime) { s.lastTime = at; s.lastProgressAt = Date.now(); }
    const { duration } = this.getState();
    if (this.store.setTime(at, duration)) this.emit('timeUpdate', { currentTime: at, duration });
  }

  private onEnd(s: Session): void {
    // A live stream that ends has dropped. As on the web the app decides what to do about it.
    if (s.live) { this.fail(s, 'NETWORK_UNREACHABLE', { message: 'The live stream connection closed', scope: 'network', confidence: 'likely' }); return; }
    if (!s.ready) return;
    this.setStatus('ended');
    if (s.ended) return;
    this.emit('ended', {});
    if (s.ended) return;
    // Over, but the view stays with its last frame until the next load() or stop(): its download is complete.
    s.ended = true;
    this.clearTimers(s);
    const { currentTime, duration } = this.getState();
    this.emitSessionEnd(s, 'ended', currentTime, duration);
  }

  // ── position without a duration, and stalls ───────────────────────────────
  /** Live, or no duration: onProgress says nothing there (REV:296-304), so the position is asked for, and a live
   *  stream is watched. */
  private startWatch(s: Session): void {
    if (!s.live && !isNaN(this.getState().duration)) return;
    const limit = this.options.stallTimeoutMs ?? 10000;
    s.lastProgressAt = Date.now();
    s.watch = setInterval(() => {
      const { status } = this.getState();
      // Without a real position only buffering shows a stall: an unknown position is never a drop.
      const watched = s.live && (status === 'buffering' || (status === 'playing' && s.measured && !s.asking));
      if (!watched) s.lastProgressAt = Date.now();
      else if (Date.now() - s.lastProgressAt > limit) {
        this.fail(s, 'STALL_TIMEOUT', { message: `Live playback made no progress for ${limit} ms`, params: { timeoutMs: limit } });
        return;
      }
      this.askPosition(s);
    }, 1000);
  }

  private askPosition(s: Session): void {
    const handle = s.view.handle;
    if (s.asking || !handle) return;
    s.asking = true;
    const answer = (value?: unknown) => {
      s.asking = false;
      if (s.ended) return;
      const at = seconds(value);
      s.measured = at !== undefined;
      if (at !== undefined) this.setTime(s, at);
    };
    // Rejects, or throws, while there is no native player or no component.
    try { handle.getCurrentPosition().then(answer, () => answer()); } catch { answer(); }
  }

  private clearTimers(s: Session): void {
    clearTimeout(s.startupTimer);
    clearInterval(s.watch);
  }

  // ── tracks ────────────────────────────────────────────────────────────────
  private publishTracks(s: Session): void {
    if (!s.ready || s.ended) return;
    const m = s.mapped = mapTracks(s.lists, s.sidecars);
    // The same track may have another index now.
    if (s.wantAudio !== undefined && m.choice.has(s.wantAudio)) this.host.update(s.view, { selectedAudioTrack: m.choice.get(s.wantAudio)! });
    if (s.text !== null && !m.choice.has(s.text)) this.setText(s, null);
    else if (s.text !== null) this.host.update(s.view, { selectedTextTrack: m.choice.get(s.text)! });
    if (JSON.stringify(m.tracks) !== JSON.stringify(this.getState().tracks)) {
      this.store.set({ tracks: m.tracks });
      this.emit('tracksChange', m.tracks);
    }
    this.publishSelection(s);
  }

  /**
   * Audio: what the player reports. Text: what was asked for, because the library cannot report it: it reads the text
   * selection at renderer 3, which is not the text renderer (getTextTrackInfo: `selectionArray.get(C.TRACK_TYPE_TEXT)`).
   */
  private publishSelection(s: Session): void {
    if (s.ended || !s.mapped) return;
    const selection: TrackSelection = { video: 'auto', audio: s.mapped.audio, text: s.text };
    const old = this.getState().selection;
    if (old.audio === selection.audio && old.text === selection.text) return;
    this.store.set({ selection });
    this.emit('selectionChange', selection);
  }

  selectAudioTrack(id: string): void {
    const s = this.active();
    const choice = s?.mapped?.choice.get(id);
    if (!s || !choice || id.indexOf('audio:') !== 0) return;
    s.wantAudio = id;
    this.host.update(s.view, { selectedAudioTrack: choice }); // the selection changes when onAudioTracks reports it
  }

  selectTextTrack(id: string | null): void {
    const s = this.active();
    if (!s?.mapped) return;
    if (id !== null && !s.mapped.tracks.text.some((t) => t.id === id)) return;
    if (id !== null && !s.mapped.choice.has(id)) {
      this.warning(s, 'UNSUPPORTED_FEATURE', 'react-native-video cannot select this text track: its title and language are those of another one', { scope: 'text', trackId: id });
      return;
    }
    this.setText(s, id);
    this.publishSelection(s);
  }

  private setText(s: Session, id: string | null): void {
    s.text = id;
    this.host.update(s.view, { selectedTextTrack: id === null ? { type: 'disabled' } : s.mapped!.choice.get(id)! });
  }

  /** Sidecars that could not be passed on, or that the player did not list. */
  private warnSidecars(s: Session): void {
    for (const sub of s.source.subtitles ?? []) {
      if (!canAddSidecar(sub)) this.warning(s, 'UNSUPPORTED_SUBTITLE_FORMAT', `react-native-video adds SRT, VTT and TTML sidecars by URL only, not this ${sub.format} one`, { scope: 'text', params: { format: sub.format } });
    }
    const asked = s.sidecars.length;
    const listed = this.getState().tracks.text.filter((t) => t.origin === 'sidecar').length;
    if (listed < asked) this.warning(s, 'UNSUPPORTED_SUBTITLE_FORMAT', `The player lists ${listed} of the ${asked} sidecar subtitles of this source`, { scope: 'text' });
  }

  private warning(s: Session, code: PlaybackReasonCode, message: string, o: Partial<PlayerError> = {}): void {
    if (s.ended) return;
    this.log('warn', code, message);
    this.emit('warning', this.error(s, code, { ...o, message, fatal: false }));
  }

  // ── errors and the end of a session ───────────────────────────────────────
  private error(s: Session, code: PlaybackReasonCode, partial: Partial<PlayerError>): PlayerError {
    return makeError(code, {
      engine: this.runtime.engine, evidence: 'engine', ...partial, phase: s.everPlayed ? 'playback' : 'startup', everPlayed: s.everPlayed,
      position: this.getState().currentTime, ...(s.source.id ? { sourceId: s.source.id } : {}),
    });
  }

  /** Every error is fatal and closes the source: this runtime never retries, refreshes or reconnects (the app does). */
  private fail(s: Session, code: PlaybackReasonCode, partial: Partial<PlayerError>): void {
    if (s.ended) return;
    const err = this.error(s, code, { ...partial, fatal: true });
    const status = err.params?.httpStatus;
    err.recovery = resolveRecovery(code, {
      phase: err.phase, live: s.live, hasOtherEngine: false, canRefresh: !!s.source.refresh, ...(typeof status === 'number' ? { httpStatus: status } : {}),
    });
    this.log('error', err.code, err.message);
    void this.teardown('error', err);
  }

  private showError(err: PlayerError): void {
    this.store.set({ error: err });
    this.setStatus('error');
    this.emit('error', err);
  }

  /** Ends the session: closes its view, then rejects a pending load() and reports the end (the web runtime's order). */
  private async teardown(reason: SessionEndReason, err?: PlayerError): Promise<void> {
    const s = this.session;
    if (!s) return;
    // Already over: a natural end keeps its view until now, and a close in progress is waited for.
    if (s.ended) return this.host.close(s.view);
    s.ended = true;
    this.clearTimers(s);
    const { currentTime, duration } = this.getState();
    await this.host.close(s.view);
    s.settle?.reject(err ?? this.error(s, 'ABORTED', { message: reason === 'replaced' ? 'Superseded by another load()' : `Player ${reason}` }));
    s.settle = undefined;
    if (err && reason === 'error' && this.store.isCurrent(s.token)) this.showError(err);
    this.emitSessionEnd(s, reason, currentTime, duration);
  }

  private emitSessionEnd(s: Session, reason: SessionEndReason, position: number, duration: number): void {
    this.emit('sessionEnd', { reason, position, duration, ...(s.source.id ? { sourceId: s.source.id } : {}) });
  }

  // ── transport ─────────────────────────────────────────────────────────────
  private active(): Session | null { return this.session && !this.session.ended ? this.session : null; }

  /** The prop is the state; the command also works when the prop does not change (after the system paused the player)
   *  and while the app is in the background, where props are not applied. */
  private command(s: Session, c: 'pause' | 'resume'): void {
    if (!s.view.started) return; // sent at onLoadStart
    try { s.view.handle?.[c](); } catch (e) { this.log('warn', `${c} failed`, e); }
  }

  private setPaused(s: Session, paused: boolean): void {
    s.paused = paused;
    this.host.update(s.view, { paused });
    this.command(s, paused ? 'pause' : 'resume');
    this.follow(s);
  }

  async play(): Promise<void> { const s = this.active(); if (s) this.setPaused(s, false); }
  pause(): void { const s = this.active(); if (s) this.setPaused(s, true); }

  async seek(position: number): Promise<void> {
    const s = this.active();
    const to = seconds(position);
    if (!s || to === undefined) return;
    if (s.ready) this.seekNow(s, to);
    else if (!s.live) s.pendingSeek = to; // the native player drops a seek before it has the source
  }

  private seekNow(s: Session, to: number): void {
    const end = this.getState().seekable[0]?.end;
    if (end === undefined) {
      // Media3 would start a source it cannot seek in from the beginning, with a new request.
      this.warning(s, 'UNSUPPORTED_FEATURE', 'This source cannot be seeked', { scope: 'source', params: { feature: 'seek' } });
      return;
    }
    const target = Math.min(to, end);
    this.emit('seeking', { target });
    if (s.ended) return;
    try { s.view.handle?.seek(target); } catch (e) { this.log('warn', 'seek failed', e); }
  }

  async stop(): Promise<void> {
    // A load() that has not opened its view yet must not do it after this.
    const token = this.store.nextToken();
    await this.teardown('stopped');
    if (this.destroyed || !this.store.isCurrent(token)) return;
    this.store.set({ source: null, engine: null, currentTime: 0, duration: NaN, buffered: [], seekable: [] });
    this.setStatus('idle');
  }

  destroy(): Promise<void> {
    return this.destroyed ?? (this.destroyed = (async () => {
      this.store.nextToken();
      await this.teardown('destroyed');
      this.setStatus('destroyed');
      this.events.clear();
    })());
  }
}

/** Creates the Android player. Mount one <NativeVideoSurface player={player}> (@monktv/player-native/surface) for it. */
export function createNativePlayer(options: NativePlayerOptions = {}): NativePlayer {
  return new AndroidPlayer(options);
}
