// Web engines: hls.js for HLS, mpegts.js for MPEG-TS, <video> for progressive files (and for HLS where there is no MSE).
// Every one closes synchronously (XHR/fetch abort), never retries and never loads ahead.
import { platform } from '@monktv/platform';
import type HlsType from 'hls.js';
import type { ErrorData, LoaderConfig, LoadPolicy } from 'hls.js';
import { type Engine, type EngineEvent, type EnginePip, httpError, notMedia, videoVolume } from '../gate';
import { fetchSubtitle, sidecarTracks } from '../subtitles';
import { kindOf, LIVE_BUFFER_S, StreamError, SUBTITLE_RGB } from '../types';
import type { Adjustments, Controls, Format, Stream, Subtitle, SubtitleStyle, Support, Track } from '../types';

type Emit = (e: EngineEvent) => void;
interface Running {
  stop(): void;
  seek(t: number): void;
  pause?(): void;
  audio(id: string): void;
  text(id: string | null): void;
}

/** What an HLS rendition says of itself: FORCED=YES, the accessibility CHARACTERISTICS (SDH, described video),
 *  CHANNELS="6" and its codec. */
function renditionOf(t: {
  forced?: boolean;
  characteristics?: string;
  channels?: string;
  audioCodec?: string;
}): Partial<Track> {
  const c = t.characteristics ?? '';
  const ch = parseInt(t.channels ?? '', 10);
  return {
    ...(t.forced ? { forced: true } : {}),
    ...(/transcribes-spoken-dialog|describes-music-and-sound/.test(c) ? { sdh: true } : {}),
    ...(/describes-video/.test(c) ? { commentary: true } : {}),
    ...(ch > 0 ? { channels: ch } : {}),
    ...(t.audioCodec ? { codec: t.audioCodec } : {}),
  };
}

const MP4_AVC = 'video/mp4; codecs="avc1.42E01E,mp4a.40.2"';
const mse = (): { isTypeSupported(t: string): boolean } | undefined => {
  if (typeof window === 'undefined') return undefined;
  const w = window as unknown as {
    MediaSource?: { isTypeSupported(t: string): boolean };
    ManagedMediaSource?: { isTypeSupported(t: string): boolean };
  };
  return w.MediaSource ?? w.ManagedMediaSource;
};
const canPlay = (type: string) =>
  typeof document === 'undefined' ? '' : document.createElement('video').canPlayType(type);
/** WebKit's <video> (Safari, every iOS browser) sends overlapping range requests when it opens or seeks a file
 *  (measured), and it cannot be told not to: there a progressive file would take two connections. The vendor string
 *  names the engine, not the device. */
const overlapsRanges = () => typeof navigator !== 'undefined' && navigator.vendor === 'Apple Computer, Inc.';

/** Plays; `refused` runs if autoplay is refused. Chromium before 50 (webOS 3 and 4) returns nothing from play(), and
 *  refuses nothing. */
function play(v: HTMLMediaElement, refused: () => void): void {
  (v.play() as Promise<void> | undefined)?.catch(refused);
}

/** Static: MSE, canPlayType and the engine only. Matroska: Chromium answers 'maybe' and plays H.264/VP9 + AAC/Opus;
 *  TVs' engines (webOS, Tizen, VIDAA) answer '' though their media pipeline may play it: tried there too. */
export function support(format: Format): Support {
  const m = mse();
  switch (format) {
    case 'hls':
      return m?.isTypeSupported(MP4_AVC) || canPlay('application/vnd.apple.mpegurl') ? 'yes' : 'no';
    case 'ts':
      return m?.isTypeSupported(MP4_AVC) ? 'yes' : 'no';
    case 'mp4':
      return canPlay('video/mp4') && !overlapsRanges() ? 'yes' : 'no';
    case 'mkv':
      return (canPlay('video/x-matroska') || platform.isTV) && !overlapsRanges() ? 'maybe' : 'no';
    // AVI, FLV, WMV and the like: no browser plays them, and <video> reports that only as a vague error after opening.
    default:
      return 'no';
  }
}

// ---------- hls.js: no retry of any load, no extra loads, no other rendition after a failure ----------
// hls.js decides how to answer an error (retry, or switch to another rendition: a new request on the same account) in
// its error controller, its first ERROR listener. Marked fatal there, the error only stops loading; we then destroy it.
// Only errors hls.js answers with no request stay non-fatal: stalls (it nudges the playhead) and an append that did not
// grow the buffer (alternate audio overlapping the video's range: with appendErrorMaxRetry 0 the fragment is marked a
// gap at once instead of being loaded again).
const KEPT = ['bufferStalledError', 'bufferNudgeOnStall', 'bufferSeekOverHole', 'bufferAppendNoProgress'];
function strictErrors(Hls: typeof HlsType) {
  const Strict = class extends Hls.DefaultConfig.errorController {};
  const proto = Strict.prototype as unknown as { onError(e: string, d: ErrorData): void };
  const own = proto.onError;
  proto.onError = function (this: unknown, e, d) {
    if (KEPT.indexOf(String(d.details)) < 0) d.fatal = true;
    own.call(this, e, d);
  };
  return Strict;
}
const NO_RETRY = { maxNumRetry: 0, retryDelayMs: 0, maxRetryDelayMs: 0, shouldRetry: () => false };
const policy = (ttfb: number, total: number): LoadPolicy => ({
  default: {
    maxTimeToFirstByteMs: ttfb,
    maxLoadTimeMs: total,
    timeoutRetry: NO_RETRY,
    errorRetry: NO_RETRY,
  } as LoaderConfig,
});
/** A live stream's buffers: LIVE_BUFFER_S ahead of the picture (so a paused one stops loading there), as much behind
 *  it. Going further back reads the playlist's window again, one segment at a time. */
const HLS_LIVE = { maxBufferLength: LIVE_BUFFER_S, maxMaxBufferLength: LIVE_BUFFER_S, backBufferLength: LIVE_BUFFER_S };
/** mpegts.js keeps up to this much behind the picture of a live stream (its default is 3 min): the room to go back. */
const TS_BACK_S = 60;
const HLS_CONFIG = {
  testBandwidth: false,
  appendErrorMaxRetry: 0,
  startFragPrefetch: false,
  fragLoadPolicy: policy(10000, 120000),
  keyLoadPolicy: policy(8000, 20000),
  certLoadPolicy: policy(8000, 20000),
  playlistLoadPolicy: policy(10000, 20000),
  manifestLoadPolicy: policy(10000, 20000),
  steeringManifestLoadPolicy: policy(10000, 20000),
  interstitialAssetListLoadPolicy: policy(10000, 20000),
};

const online = (): boolean => typeof navigator === 'undefined' || navigator.onLine !== false;

function hlsFailure(d: ErrorData): StreamError {
  const status = d.response?.code;
  const details = String(d.details);
  if (status && status >= 400) return httpError(status);
  if (details === 'manifestParsingError' || details === 'fragParsingError')
    return new StreamError('refused', 'The answer is not an HLS stream');
  if (d.type === 'networkError') {
    const timeout = details.indexOf('TimeOut') >= 0;
    return new StreamError(
      'network',
      timeout ? 'The server did not answer in time' : 'The connection failed or the playlist broke',
      undefined,
      // Refused before any answer while the device is online: the server does not let browsers read it, or is down.
      !timeout && !status && online() ? 'cors' : undefined,
    );
  }
  return new StreamError('unsupported', 'This device cannot play the stream', undefined, 'format');
}

// ---------- mpegts.js: a loader that always aborts its fetch at once ----------
// mpegts.js 1.8.2's FetchStreamLoader skips AbortController.abort() on Chrome while buffering and closes only when the
// next chunk arrives: the old stream stayed open during a zap. This one aborts synchronously, checks the status and the
// first bytes, and never reports EARLY_EOF (mpegts.js reconnects on it by itself).
interface LoaderBase {
  _status: number;
  _needStash: boolean;
  destroy(): void;
  isWorking(): boolean;
  onContentLengthKnown: ((n: number) => void) | null;
  onURLRedirect: ((u: string) => void) | null;
  onDataArrival: ((chunk: ArrayBuffer, byteStart: number, received: number) => void) | null;
  onError: ((type: string, info: { code: number; msg: string }) => void) | null;
  onComplete: ((from: number, to: number) => void) | null;
}
interface MpegtsLib {
  BaseLoader: new (name: string) => LoaderBase;
  LoaderStatus: { kIdle: number; kConnecting: number; kBuffering: number; kError: number; kComplete: number };
  LoaderErrors: { EXCEPTION: string; HTTP_STATUS_CODE_INVALID: string };
  Events: { ERROR: string; LOADING_COMPLETE: string };
  LoggingControl: { applyConfig(cfg: { enableAll: boolean }): void };
  createPlayer(src: object, cfg: object): MpegtsPlayer;
}
interface MpegtsPlayer {
  attachMediaElement(v: HTMLMediaElement): void;
  detachMediaElement(): void;
  load(): void;
  unload(): void;
  destroy(): void;
  on(ev: string, cb: (...a: unknown[]) => void): void;
}
const NOT_MEDIA = 'not-media:';

/** The buffered range the picture is in (half a second either side counts), or undefined. */
function around(v: HTMLVideoElement): [number, number] | undefined {
  const b = v.buffered,
    t = v.currentTime;
  for (let i = 0; i < b.length; i++) if (t >= b.start(i) - 0.5 && t <= b.end(i) + 0.5) return [b.start(i), b.end(i)];
  return undefined;
}
const bufferedEnd = (v: HTMLVideoElement): number => around(v)?.[1] ?? v.currentTime;

/** mpegts.js's own copy of its config, which its live sync reads at every timeupdate (1.8.2: MSEPlayer's engine on the
 *  main thread). Undefined if an update moved it; a unit test fails then. */
export function liveConfig(p: object): { liveSync: boolean } | undefined {
  const cfg = (p as { _player_engine?: { _config?: { liveSync?: unknown } } })._player_engine?._config;
  return cfg && typeof cfg.liveSync === 'boolean' ? (cfg as { liveSync: boolean }) : undefined;
}

/** `hold`: undefined to read on, or a promise to wait for first (the buffer ahead is full: the socket's own flow
 *  control then keeps the server waiting on the one connection, and memory stays bounded). */
function abortingLoader(lib: MpegtsLib, format: Format, hold: () => Promise<void> | undefined) {
  const S = lib.LoaderStatus,
    E = lib.LoaderErrors;
  return class AbortingLoader extends lib.BaseLoader {
    private ac: AbortController | null = null;
    constructor() {
      super('monktv-fetch-loader');
      this._needStash = true;
    }
    destroy() {
      this.abort();
      super.destroy();
    }
    abort() {
      if (this.ac && !this.ac.signal.aborted) this.ac.abort();
    }
    open(ds: { url: string }, range: { from: number }) {
      const ac = (this.ac = new AbortController());
      const fail = (type: string, code: number, msg: string) => {
        if (ac.signal.aborted) return;
        this._status = S.kError;
        this.onError?.(type, { code, msg });
      };
      // Closes at once, then reports: fail() reports nothing once aborted.
      const refuse = (why: string | undefined) => {
        ac.abort();
        this._status = S.kError;
        this.onError?.(E.EXCEPTION, { code: -2, msg: NOT_MEDIA + why });
      };
      this._status = S.kConnecting;
      fetch(ds.url, { mode: 'cors', credentials: 'omit', cache: 'no-store', signal: ac.signal })
        .then(async (res) => {
          if (!res.ok || !res.body) {
            res.body?.cancel().catch(() => undefined);
            return fail(E.HTTP_STATUS_CODE_INVALID, res.status, 'HTTP status');
          }
          const reader = res.body.getReader();
          let received = 0,
            checked = false;
          for (;;) {
            const wait = checked ? hold() : undefined;
            if (wait) await wait;
            if (ac.signal.aborted) {
              reader.cancel().catch(() => undefined);
              return;
            }
            const r = await reader.read();
            if (ac.signal.aborted) {
              reader.cancel().catch(() => undefined);
              return;
            }
            if (r.done) {
              if (!checked) return refuse(notMedia(format, null, new Uint8Array(0)));
              this._status = S.kComplete;
              return this.onComplete?.(range.from, range.from + received - 1);
            }
            if (!checked) {
              checked = true;
              const bad = notMedia(format, res.headers.get('Content-Type'), r.value);
              if (bad) {
                reader.cancel().catch(() => undefined);
                return refuse(bad);
              }
            }
            this._status = S.kBuffering;
            const chunk = r.value.slice().buffer as ArrayBuffer;
            const start = range.from + received;
            received += chunk.byteLength;
            this.onDataArrival?.(chunk, start, received);
          }
        })
        .catch(() => fail(E.EXCEPTION, -1, 'connection failed'));
    }
  };
}

function mpegtsFailure(type: unknown, detail: unknown, info: unknown): StreamError {
  const i = (info ?? {}) as { code?: number; msg?: string };
  if (detail === 'HttpStatusCodeInvalid' && i.code) return httpError(i.code);
  if (typeof i.msg === 'string' && i.msg.indexOf(NOT_MEDIA) === 0)
    return new StreamError('refused', i.msg.slice(NOT_MEDIA.length));
  if (type === 'NetworkError')
    return new StreamError(
      'network',
      'The connection failed or was closed',
      undefined,
      // fetch failed before any answer (code -1) while online: no CORS, or the server is down.
      i.code === -1 && online() ? 'cors' : undefined,
    );
  if (detail === 'FormatError' || detail === 'FormatUnsupported')
    return new StreamError('refused', 'The answer is not an MPEG-TS stream');
  return new StreamError('unsupported', 'This device cannot decode the stream', undefined, 'format');
}

// ---------- <video> ----------
// <video> hides the HTTP status. It also reconnects by itself after a drop (measured in Chromium and WebKit, ~300 ms
// later, with a range request from where it stopped) and cannot be told not to: a refusal of that reconnect arrives as
// a network error. An MSE loader of our own was rejected (docs/handoff.md).
// `guessed`: the device never claimed the format (a TV's Matroska), so a failure before data is read as "cannot play".
function videoFailure(v: HTMLVideoElement, loaded: boolean, guessed: boolean): StreamError {
  const code = v.error?.code;
  if (code === 3 || (!loaded && /NO_SUPPORTED_STREAMS|codec/i.test(v.error?.message ?? '')))
    return new StreamError('unsupported', 'This device cannot decode the file', undefined, 'format');
  if (loaded || code === 2)
    return new StreamError(
      'network',
      'The connection failed or was closed (the browser does not tell whether the server refused it)',
    );
  if (guessed) return new StreamError('unsupported', 'This device could not open the file', undefined, 'format');
  // Before the first data Chromium reports 401/403/404/458, an unreachable server and a non-media answer alike.
  return new StreamError(
    'refused',
    'The server refused the file, could not be reached, or did not send a playable video',
  );
}

// ---------- sidecar subtitles ----------
// One <track> per file, without a source until it is selected: then the file is fetched once, turned into WebVTT and
// given as a blob. They are removed with the stream.
interface Sidecars {
  list: Track[];
  current: string | null;
  owns(t: TextTrack): boolean;
  select(id: string | null): boolean;
  stop(): void;
}

function sidecars(v: HTMLVideoElement, subs: Subtitle[] = []): Sidecars {
  const ac = new AbortController();
  const urls: string[] = [];
  const els = subs.map((s) => {
    const el = document.createElement('track');
    el.kind = 'subtitles';
    el.label = s.label || s.language || '';
    if (s.language) el.srclang = s.language;
    v.appendChild(el);
    el.track.mode = 'disabled';
    return el;
  });
  const loads = new Map<number, Promise<void>>();
  const me: Sidecars = {
    list: sidecarTracks(subs),
    current: null,
    owns: (t) => els.some((e) => e.track === t),
    select(id) {
      const i = id && id.charAt(0) === 'x' ? Number(id.slice(1)) : -1;
      me.current = els[i] ? id : null;
      els.forEach((e, k) => {
        if (k !== i) e.track.mode = 'disabled';
      });
      const el = els[i];
      if (!el) return false;
      let p = loads.get(i);
      if (!p) {
        p = fetchSubtitle(subs[i]!, ac.signal).then((text) => {
          const u = URL.createObjectURL(new Blob([text], { type: 'text/vtt' }));
          urls.push(u);
          el.src = u;
        });
        loads.set(i, p);
      }
      p.then(
        () => {
          if (me.current === id) el.track.mode = 'showing';
        },
        () => undefined,
      );
      return true;
    },
    stop() {
      ac.abort();
      els.forEach((e) => e.remove());
      urls.forEach((u) => URL.revokeObjectURL(u));
    },
  };
  return me;
}

// ---------- picture in picture ----------
// The standard API (Chromium, Firefox 153+, Safari 14+), else WebKit's presentation mode (older Safari, iPhone).
type WebkitVideo = HTMLVideoElement & {
  webkitSupportsPresentationMode?(mode: string): boolean;
  webkitSetPresentationMode?(mode: string): void;
  webkitPresentationMode?: string;
};
const PIP_EVENTS = ['enterpictureinpicture', 'leavepictureinpicture', 'webkitpresentationmodechanged'];

/** Whether this browser can float a video. WebKit says it supports the API where it cannot float (measured in a WebKit
 *  build): its own answer goes first. */
export function pipSupported(): boolean {
  if (typeof document === 'undefined') return false;
  const v = document.createElement('video') as WebkitVideo;
  if (typeof v.webkitSupportsPresentationMode === 'function')
    return v.webkitSupportsPresentationMode('picture-in-picture');
  return document.pictureInPictureEnabled === true && typeof v.requestPictureInPicture === 'function';
}

const floats = (v: WebkitVideo | null): boolean =>
  !!v &&
  ((typeof document !== 'undefined' && document.pictureInPictureElement === v) ||
    v.webkitPresentationMode === 'picture-in-picture');

/** WebKit on iOS keeps a video's volume at 1 (the system's buttons own it). */
const volumeControl = ((): boolean => {
  if (typeof document === 'undefined') return false;
  const v = document.createElement('video');
  v.volume = 0.5;
  return v.volume === 0.5;
})();

// ---------- subtitle look, place and delay ----------
// The browser draws every text track (the stream's, hls.js's, the files'): their look and place are a rule of the page,
// and a delay moves each cue's times (its own are kept). hls.js adds cues while it reads, so new ones are caught at the
// next timeupdate. The sound has no delay in a browser.
export const controls: Controls = {
  subtitleFiles: true,
  speed: true,
  textDelay: true,
  audioDelay: false,
  subtitleSize: true,
  subtitlePosition: true,
  subtitleColor: true,
  subtitleBackground: true,
};

/** The cues' look (::cue), and their place: Chromium and WebKit (every web target) draw them in a box of the video's
 *  size that moves up as a whole, so a cue keeps its own line and several lines stay together. */
const cueCss = (s: SubtitleStyle): string =>
  `video::cue{font-size:${s.size}%;color:${SUBTITLE_RGB[s.color]};` +
  (s.background === 'box'
    ? 'background-color:rgba(0,0,0,0.75);text-shadow:none}'
    : 'background-color:transparent;text-shadow:0 0 3px #000,0 0 2px #000,1px 1px 2px #000}') +
  `video::-webkit-media-text-track-container{transform:translateY(-${s.position}%)}`;

/** Keeps every cue of the tracks shown at its own times (kept per cue) plus `delay`, checked cue by cue on each call:
 *  hls.js adds and drops cues while it reads, and keeps a hidden track's cues with the delay they had when it is shown
 *  again. A track at no delay whose cues were never moved is skipped. */
export function cueTimer(v: Pick<HTMLVideoElement, 'textTracks'>) {
  const own = new WeakMap<TextTrackCue, [number, number]>();
  /** Per track: the delay its cues were last set to. */
  const done = new WeakMap<TextTrack, number>();
  let delay = 0;
  const apply = () => {
    for (let i = 0; i < v.textTracks.length; i++) {
      const t = v.textTracks[i]!;
      const cues = t.mode === 'showing' ? t.cues : null;
      if (!cues) continue;
      if (!delay && !done.get(t)) continue;
      done.set(t, delay);
      for (let j = 0; j < cues.length; j++) {
        const c = cues[j]!;
        let o = own.get(c);
        if (!o) own.set(c, (o = [c.startTime, c.endTime]));
        if (c.startTime !== o[0] + delay) {
          c.startTime = o[0] + delay;
          c.endTime = o[1] + delay;
        }
      }
    }
  };
  return {
    apply,
    setDelay(d: number) {
      delay = d;
      apply();
    },
  };
}

let cueSheet: HTMLStyleElement | undefined;

export function createWebEngine(): Engine & { attach(v: HTMLVideoElement | null): void } {
  let video: HTMLVideoElement | null = null;
  let mounted: Array<() => void> = [];
  let cur: Running | undefined;
  let cues: ReturnType<typeof cueTimer> | undefined;

  /** The video's own: a page cannot set the system's. */
  const volume = videoVolume((x) => {
    if (video) video.volume = x;
  });
  let onPip: ((on: boolean) => void) | undefined;
  const pipChanged = () => onPip?.(floats(video));
  const attach = (v: HTMLVideoElement | null) => {
    PIP_EVENTS.forEach((e) => video?.removeEventListener(e, pipChanged));
    video = v;
    PIP_EVENTS.forEach((e) => v?.addEventListener(e, pipChanged));
    if (v) {
      v.volume = volume.level;
      const m = mounted;
      mounted = [];
      m.forEach((f) => f());
    }
  };

  async function open(stream: Stream, signal: AbortSignal, emit: Emit): Promise<void> {
    if (!video)
      await new Promise<void>((r) => {
        mounted.push(r);
        signal.addEventListener('abort', () => r());
      });
    const v = video;
    if (signal.aborted || !v) throw new StreamError('network', 'Aborted');
    v.playbackRate = 1;
    if (stream.headers && Object.keys(stream.headers).length)
      throw new StreamError(
        'unsupported',
        'This stream needs request headers, which browsers cannot send',
        undefined,
        'headers',
      );
    if (typeof location !== 'undefined' && location.protocol === 'https:' && /^http:/i.test(stream.url))
      throw new StreamError('unsupported', 'An https page cannot play an http stream', undefined, 'insecure');
    const s = support(stream.format);
    const guessed = stream.format === 'mkv' && !canPlay('video/x-matroska');
    if (s === 'no')
      throw new StreamError('unsupported', `This browser cannot play ${stream.format} streams`, undefined, 'format');
    const useMse = !!mse()?.isTypeSupported(MP4_AVC);
    const lib: 'hls' | 'mpegts' | 'video' =
      stream.format === 'hls' && useMse ? 'hls' : stream.format === 'ts' ? 'mpegts' : 'video';
    if (lib === 'mpegts' && stream.startAt)
      throw new StreamError(
        'unsupported',
        'This browser cannot start an MPEG-TS file at a position',
        undefined,
        'format',
      );
    const mod =
      lib === 'hls'
        ? (await import('hls.js')).default
        : lib === 'mpegts'
          ? ((await import('mpegts.js')) as unknown as { default: MpegtsLib }).default
          : undefined;
    if (signal.aborted) throw new StreamError('network', 'Aborted');

    return new Promise<void>((resolve, reject) => {
      let loaded = false,
        done = false;
      const offs: Array<() => void> = [];
      const on = (t: EventTarget, ev: string, f: () => void) => {
        t.addEventListener(ev, f);
        offs.push(() => t.removeEventListener(ev, f));
      };
      let teardown = () => undefined as void;
      const side = sidecars(v, stream.subtitles);
      const timer = (cues = cueTimer(v));
      const stop = () => {
        if (done) return;
        done = true;
        if (cues === timer) cues = undefined;
        offs.forEach((f) => f());
        teardown(); // aborts the engine's requests synchronously
        side.stop();
        v.removeAttribute('src');
        v.load();
      };
      const failed = (e: StreamError) => {
        if (done) return;
        stop();
        if (!loaded) reject(e);
        else
          emit({
            type: 'failed',
            failure: { reason: e.reason, detail: e.detail, ...(e.status ? { status: e.status } : {}) },
          });
      };
      signal.addEventListener('abort', () => {
        if (!loaded) failed(new StreamError('network', 'Aborted'));
      });

      const state = (patch: Extract<EngineEvent, { type: 'state' }>['patch']) => emit({ type: 'state', patch });
      // Live: what can be reached without a new request (the playlist's window, or what mpegts.js holds), and whether a
      // paused stream filled its buffer. Sent when it changes by half a second or more.
      let range: () => { back: number; ahead: number } = () => ({ back: 0, ahead: 0 });
      let told = { back: 0, ahead: 0, full: false };
      const report = () => {
        if (!stream.live || done) return;
        const r = range();
        const back = Math.max(0, Math.floor(r.back * 2) / 2),
          ahead = Math.max(0, Math.floor(r.ahead * 2) / 2);
        const full = v.paused && bufferedEnd(v) - v.currentTime >= LIVE_BUFFER_S - 1;
        if (Math.abs(back - told.back) < 0.5 && Math.abs(ahead - told.ahead) < 0.5 && full === told.full) return;
        told = { back, ahead, full };
        state(told);
      };
      on(v, 'progress', report);
      on(v, 'pause', report);
      on(v, 'loadedmetadata', () => {
        if (loaded || done) return;
        loaded = true;
        if (stream.startAt && lib === 'video') v.currentTime = stream.startAt;
        play(v, () => state({ status: 'paused' })); // autoplay refused: the app resumes after a gesture
        resolve();
      });
      on(v, 'playing', () => state({ status: 'playing' }));
      on(v, 'pause', () => {
        if (!v.ended) state({ status: 'paused' });
      });
      on(v, 'waiting', () => state({ status: 'buffering' }));
      on(v, 'timeupdate', () => {
        state({ position: v.currentTime });
        timer.apply();
        report();
      });
      on(v, 'durationchange', () =>
        state({ duration: stream.live || lib === 'mpegts' || !isFinite(v.duration) ? 0 : v.duration }),
      );
      on(v, 'seeked', () => emit({ type: 'seeked' }));
      on(v, 'ended', () =>
        stream.live ? failed(new StreamError('network', 'The live stream ended')) : state({ status: 'ended' }),
      );
      on(v, 'error', () => failed(videoFailure(v, loaded, guessed)));

      if (lib === 'hls') {
        const Hls = mod as typeof HlsType;
        const hls = new Hls({
          ...HLS_CONFIG,
          ...(stream.live ? HLS_LIVE : {}),
          errorController: strictErrors(Hls),
          startPosition: stream.startAt ?? -1,
        });
        // The playlist's window, a target duration short of its first segment (it may leave the playlist meanwhile).
        range = () => {
          const d = hls.latestLevelDetails;
          if (!d || !d.live) return { back: 0, ahead: 0 };
          const t = v.currentTime;
          return {
            back: t - (d.fragmentStart + d.levelTargetDuration),
            ahead: (hls.liveSyncPosition ?? d.edge) - t,
          };
        };
        hls.on(Hls.Events.LEVEL_UPDATED, report);
        hls.on(Hls.Events.BUFFER_APPENDED, report);
        teardown = () => {
          hls.destroy();
        };
        const tracks = () =>
          state({
            audio: hls.audioTracks.map((t, i): Track => ({
              id: String(i),
              label: t.name || '',
              ...(t.lang ? { language: t.lang } : {}),
              ...renditionOf(t),
            })),
            text: hls.subtitleTracks
              .map((t, i): Track => ({
                id: String(i),
                label: t.name || '',
                ...(t.lang ? { language: t.lang } : {}),
                ...renditionOf(t),
              }))
              .concat(side.list),
            audioId: String(hls.audioTrack),
            textId: side.current ?? (hls.subtitleTrack >= 0 && hls.subtitleDisplay ? String(hls.subtitleTrack) : null),
          });
        hls.on(Hls.Events.ERROR, (_e, d) => {
          if (d.fatal) failed(hlsFailure(d));
        });
        for (const ev of [
          Hls.Events.AUDIO_TRACKS_UPDATED,
          Hls.Events.SUBTITLE_TRACKS_UPDATED,
          Hls.Events.AUDIO_TRACK_SWITCHED,
          Hls.Events.SUBTITLE_TRACK_SWITCH,
        ])
          hls.on(ev, tracks);
        cur = {
          stop,
          seek: (t) => {
            v.currentTime = t;
          },
          audio: (id) => {
            hls.audioTrack = Number(id);
          },
          text: (id) => {
            const own = !side.select(id) && id !== null;
            hls.subtitleDisplay = own;
            hls.subtitleTrack = own ? Number(id) : -1;
            tracks();
          },
        };
        if (side.list.length) on(v, 'loadedmetadata', tracks);
        hls.loadSource(stream.url);
        hls.attachMedia(v);
      } else if (lib === 'mpegts') {
        const ts = mod as MpegtsLib;
        // mpegts.js logs to the console by itself, stream URLs (credentials) included: errors reach us as events instead.
        ts.LoggingControl.applyConfig({ enableAll: false });
        // isLive for every TS (live and catch-up): one request, no range or seek requests, no lazy-load reconnects. So a
        // TS file has no length and cannot seek (the gate sends no seek without a duration).
        // Reads no further than LIVE_BUFFER_S ahead of the picture: held until it plays on or moves (a paused live
        // stream keeps its one connection, waiting, and its memory bounded).
        let wake: (() => void) | undefined;
        const kick = () => {
          const w = wake;
          wake = undefined;
          w?.();
        };
        const hold = (): Promise<void> | undefined =>
          done || bufferedEnd(v) - v.currentTime < LIVE_BUFFER_S
            ? undefined
            : new Promise<void>((r) => {
                wake = r;
                report();
              });
        for (const ev of ['timeupdate', 'seeking', 'play']) on(v, ev, kick);
        offs.push(kick); // a stop wakes it, so the loader sees its abort
        const p = ts.createPlayer(
          { type: 'mpegts', isLive: true, url: stream.url },
          {
            enableWorker: false,
            lazyLoad: false,
            enableStashBuffer: !stream.live,
            liveSync: stream.live,
            autoCleanupMaxBackwardDuration: TS_BACK_S,
            autoCleanupMinBackwardDuration: TS_BACK_S / 2,
            customLoader: abortingLoader(ts, stream.format, hold),
          },
        );
        // What it holds around the picture: the buffered range the picture is in, a little short of each end.
        range = () => {
          const r = around(v),
            t = v.currentTime;
          return r ? { back: t - r[0] - 0.5, ahead: r[1] - t - 1 } : { back: 0, ahead: 0 };
        };
        // mpegts.js plays faster until it reaches the end of what it holds (liveSync). Once the user paused or went back,
        // the stream plays on from there at its own speed; a seek to the end of the buffer catches up again.
        const chase = (on: boolean) => {
          const cfg = liveConfig(p);
          if (cfg && stream.live) cfg.liveSync = on;
          if (!on) v.playbackRate = 1;
        };
        teardown = () => {
          p.unload();
          p.detachMediaElement();
          p.destroy();
        };
        p.on(ts.Events.ERROR, (type, detail, info) => failed(mpegtsFailure(type, detail, info)));
        // A live HTTP stream that completes has dropped.
        p.on(ts.Events.LOADING_COMPLETE, () => {
          if (stream.live) failed(new StreamError('network', 'The live stream connection closed'));
        });
        const tracks = () => state({ text: side.list, textId: side.current });
        cur = {
          stop,
          // Only inside what it holds (the gate checks `back` and `ahead`): never a request (mpegts.js would reopen).
          seek: (t) => {
            const r = range();
            if (!stream.live || t < v.currentTime - r.back - 0.5 || t > v.currentTime + r.ahead + 0.5)
              return emit({ type: 'seeked' });
            chase(t >= bufferedEnd(v) - 2);
            v.currentTime = t;
          },
          pause: () => chase(false),
          audio: () => undefined,
          text: (id) => {
            side.select(id);
            tracks();
          },
        };
        if (side.list.length) on(v, 'loadedmetadata', tracks);
        p.attachMediaElement(v);
        p.load();
      } else {
        const vt = v as HTMLVideoElement & {
          audioTracks?: ArrayLike<{ id: string; label: string; language: string; kind: string; enabled: boolean }> &
            EventTarget;
        };
        const tracks = () => {
          const audio: Track[] = [],
            text: Track[] = [];
          let audioId: string | undefined,
            textId: string | null = null;
          const at = vt.audioTracks;
          if (at)
            for (let i = 0; i < at.length; i++) {
              const t = at[i]!;
              audio.push({
                id: String(i),
                label: t.label || '',
                ...(t.language ? { language: t.language } : {}),
                ...kindOf(t),
              });
              if (t.enabled) audioId = String(i);
            }
          for (let i = 0; i < v.textTracks.length; i++) {
            const t = v.textTracks[i]!;
            if (side.owns(t)) continue;
            text.push({
              id: String(i),
              label: t.label || '',
              ...(t.language ? { language: t.language } : {}),
              ...kindOf(t),
            });
            if (t.mode === 'showing') textId = String(i);
          }
          state({
            audio,
            text: text.concat(side.list),
            ...(audioId !== undefined ? { audioId } : {}),
            textId: side.current ?? textId,
          });
        };
        if (vt.audioTracks) {
          on(vt.audioTracks, 'addtrack', tracks);
          on(vt.audioTracks, 'change', tracks);
        }
        on(v.textTracks, 'addtrack', tracks);
        // A live HLS stream in the browser's own player (Safari): its seekable window.
        range = () => {
          const sk = v.seekable;
          return sk.length
            ? { back: v.currentTime - sk.start(0), ahead: sk.end(sk.length - 1) - v.currentTime }
            : { back: 0, ahead: 0 };
        };
        cur = {
          stop,
          seek: (t) => {
            v.currentTime = t;
          },
          audio: (id) => {
            const at = vt.audioTracks;
            if (at) for (let i = 0; i < at.length; i++) at[i]!.enabled = String(i) === id;
            tracks();
          },
          text: (id) => {
            const sidecar = side.select(id);
            for (let i = 0; i < v.textTracks.length; i++) {
              const t = v.textTracks[i]!;
              if (!side.owns(t)) t.mode = !sidecar && String(i) === id ? 'showing' : 'disabled';
            }
            tracks();
          },
        };
        on(v, 'loadedmetadata', tracks);
        // How to read the one file the user opened, not a preload of anything else. Measured in Chromium: with the
        // default 'metadata' an MKV/WebM whose index is at the end costs 3 requests to open (start, index, start
        // again), with 'auto' 1; a later seek reads the index then. Every later request goes where the first one was
        // redirected (Chromium keeps the redirect for the resource), so a panel that counts redirects sees one.
        v.preload = 'auto';
        v.src = stream.url; // starts loading: a load() after it would restart it with a second request
      }
    });
  }

  const pip: EnginePip = {
    set(on) {
      const v = video as WebkitVideo | null;
      if (!v || on === floats(v)) return Promise.resolve(floats(v));
      const now = () => floats(v);
      if (typeof document !== 'undefined' && document.pictureInPictureEnabled && v.requestPictureInPicture)
        return (on ? v.requestPictureInPicture().then(now) : document.exitPictureInPicture().then(now)).catch(now);
      v.webkitSetPresentationMode?.(on ? 'picture-in-picture' : 'inline');
      return Promise.resolve(now());
    },
    floating: () => floats(video),
    watch(h) {
      onPip = h;
    },
  };

  return {
    attach,
    open,
    pip,
    close() {
      const c = cur;
      cur = undefined;
      c?.stop();
      return Promise.resolve(true);
    },
    seek: (t) => cur?.seek(t),
    pause: () => {
      cur?.pause?.();
      video?.pause();
    },
    resume: () => {
      if (video) play(video, () => undefined);
    },
    selectAudio: (id) => cur?.audio(id),
    selectText: (id) => {
      cur?.text(id);
      cues?.apply();
    },
    volume: volumeControl ? volume : undefined,
    controls,
    adjust(a: Adjustments) {
      if (!cur || !video) return;
      video.playbackRate = a.speed;
      cues?.setDelay(a.textDelay);
    },
    style(s: SubtitleStyle) {
      if (typeof document === 'undefined') return;
      if (!cueSheet) {
        cueSheet = document.createElement('style');
        document.head.appendChild(cueSheet);
      }
      cueSheet.textContent = cueCss(s);
    },
  };
}
