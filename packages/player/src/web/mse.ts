// The web engine's add-on for what a browser's <video> cannot play from a URL: hls.js for HLS and mpegts.js for MPEG-TS,
// both through MSE. In the web, VIDAA and Tizen builds (`#web-extra` in package.json); the webOS build carries neither.
// Both close synchronously (XHR/fetch abort), never retry and never load ahead.
import type HlsType from 'hls.js';
import type { ErrorData, LoaderConfig, LoadPolicy } from 'hls.js';
import { httpError, notMedia } from '../gate';
import { isFile } from '../subtitles';
import { LIVE_BUFFER_S, StreamError } from '../types';
import type { Format, Track } from '../types';
import { around, bufferedEnd, type AddOn, type Ctx, type Extra, type Run } from './engine';

/** An HLS rendition as a Track, numbered by its index: its NAME, LANGUAGE, FORCED=YES, the accessibility
 *  CHARACTERISTICS (SDH, described video), CHANNELS="6" and its codec. */
function renditionOf(
  t: {
    name?: string;
    lang?: string;
    forced?: boolean;
    characteristics?: string;
    channels?: string;
    audioCodec?: string;
  },
  i: number,
): Track {
  const c = t.characteristics ?? '';
  const ch = parseInt(t.channels ?? '', 10);
  return {
    id: String(i),
    label: t.name || '',
    ...(t.lang ? { language: t.lang } : {}),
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

function hls(Hls: typeof HlsType, { v, stream, side, on, state, report, failed }: Ctx): Run {
  const h = new Hls({
    ...HLS_CONFIG,
    ...(stream.live ? HLS_LIVE : {}),
    errorController: strictErrors(Hls),
    startPosition: stream.startAt ?? -1,
  });
  h.on(Hls.Events.LEVEL_UPDATED, report);
  h.on(Hls.Events.BUFFER_APPENDED, report);
  const tracks = () =>
    state({
      audio: h.audioTracks.map(renditionOf),
      text: h.subtitleTracks.map(renditionOf).concat(side.list),
      audioId: String(h.audioTrack),
      textId: side.current ?? (h.subtitleTrack >= 0 ? String(h.subtitleTrack) : null),
    });
  h.on(Hls.Events.ERROR, (_e, d) => {
    if (d.fatal) failed(hlsFailure(d));
  });
  for (const ev of [
    Hls.Events.AUDIO_TRACKS_UPDATED,
    Hls.Events.SUBTITLE_TRACKS_UPDATED,
    Hls.Events.AUDIO_TRACK_SWITCHED,
    Hls.Events.SUBTITLE_TRACK_SWITCH,
  ])
    h.on(ev, tracks);
  if (side.list.length) on(v, 'loadedmetadata', tracks);
  h.subtitleDisplay = false; // its track is read (mode 'hidden'), not drawn: MonkTV draws the lines
  h.loadSource(stream.url);
  h.attachMedia(v);
  return {
    // The playlist's window, a target duration short of its first segment (it may leave the playlist meanwhile).
    range: () => {
      const d = h.latestLevelDetails;
      if (!d || !d.live) return { back: 0, ahead: 0 };
      const t = v.currentTime;
      return {
        back: t - (d.fragmentStart + d.levelTargetDuration),
        ahead: (h.liveSyncPosition ?? d.edge) - t,
      };
    },
    teardown: () => h.destroy(),
    seek: (t) => {
      v.currentTime = t;
    },
    audio: (id) => {
      h.audioTrack = Number(id);
    },
    // hls.js shows one of its own tracks: the other line is a file (Controls.secondText 'one-own').
    text: (id, second) => {
      side.select(id, second);
      const mine = [id, second].find((x) => x !== null && !isFile(x));
      h.subtitleTrack = mine !== undefined ? Number(mine) : -1;
      tracks();
    },
  };
}

function mpegts(ts: MpegtsLib, { v, stream, side, on, state, emit, report, failed, done }: Ctx): Run {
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
    done() || bufferedEnd(v) - v.currentTime < LIVE_BUFFER_S
      ? undefined
      : new Promise<void>((r) => {
          wake = r;
          report();
        });
  for (const ev of ['timeupdate', 'seeking', 'play']) on(v, ev, kick);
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
  const range = () => {
    const r = around(v),
      t = v.currentTime;
    return r ? { back: t - r[0] - 0.5, ahead: r[1] - t - 1 } : { back: 0, ahead: 0 };
  };
  // mpegts.js plays faster until it reaches the end of what it holds (liveSync). Once the user paused or went back,
  // the stream plays on from there at its own speed; a seek to the end of the buffer catches up again.
  const chase = (go: boolean) => {
    const cfg = liveConfig(p);
    if (cfg && stream.live) cfg.liveSync = go;
    if (!go) v.playbackRate = 1;
  };
  p.on(ts.Events.ERROR, (type, detail, info) => failed(mpegtsFailure(type, detail, info)));
  // A live HTTP stream that completes has dropped.
  p.on(ts.Events.LOADING_COMPLETE, () => {
    if (stream.live) failed(new StreamError('network', 'The live stream connection closed'));
  });
  const tracks = () => state({ text: side.list, textId: side.current });
  if (side.list.length) on(v, 'loadedmetadata', tracks);
  p.attachMediaElement(v);
  p.load();
  return {
    range,
    lengthless: true,
    teardown: () => {
      kick(); // a waiting loader wakes and sees its abort
      p.unload();
      p.detachMediaElement();
      p.destroy();
    },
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
    text: (id, second) => {
      side.select(id, second);
      tracks();
    },
  };
}

const addOn: AddOn = {
  takes: (f) => (f === 'hls' || f === 'ts') && !!mse()?.isTypeSupported(MP4_AVC),
  async load(stream) {
    if (stream.format === 'ts') {
      if (stream.startAt)
        throw new StreamError(
          'unsupported',
          'This browser cannot start an MPEG-TS file at a position',
          undefined,
          'format',
        );
      const ts = ((await import('mpegts.js')) as unknown as { default: MpegtsLib }).default;
      return (c) => mpegts(ts, c);
    }
    const Hls = (await import('hls.js')).default;
    return (c) => hls(Hls, c);
  },
};

/** The web and Tizen builds: no stream format the browser's <video> is trusted with beyond what it says it plays. */
export const extra: Extra = { pipeline: [], addOn };
