// Samsung Tizen TVs: the set's own player, AVPlay (`webapis.avplay`, from $WEBAPIS/webapis/webapis.js). One player
// object per app: open, prepare, play, then stop and close, its picture on the TV's video plane under the page (an
// <object type="application/avplayer"> marks the place), so the page is see-through and the ink covers the rest
// (../under.ts). It plays every format the set decodes, with the set's hardware decoders: no MSE engine in this build.
// Subtitles are drawn by us in HTML over the box: the set's own text (onsubtitlechange) and the files next to a video.
import { platform } from '@monktv/platform';
import { createElement, Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPlayback, type Engine, type EngineEvent, httpError, notMedia } from '../gate';
import { type Cue, cueAt, cueText, fetchSubtitle, parseVtt, sidecarTracks } from '../subtitles';
import { DEFAULT_SUBTITLE_STYLE, StreamError, SUBTITLE_RGB } from '../types';
import type {
  Controls,
  Fit,
  Format,
  Pip,
  Stream,
  SubtitleStyle,
  Support,
  Track,
  TrailerProps,
  VideoSurfaceProps,
} from '../types';
import { clear, flat, hidden, InkLayer } from '../under';

export * from '../types';

type AvState = 'NONE' | 'IDLE' | 'READY' | 'PLAYING' | 'PAUSED';
interface AvTrack {
  index: number;
  type: string;
  extra_info: unknown;
}
/** What AVPlay calls back (Samsung's AVPlayPlaybackCallback): only what this engine reads. */
export interface AvListener {
  onbufferingstart(): void;
  onbufferingcomplete(): void;
  oncurrentplaytime(ms: number): void;
  onstreamcompleted(): void;
  onevent(event: string, data: string): void;
  onerror(error: string): void;
  /** Tizen 6.0+: a JSON with the URL and the HTTP headers (credentials): only a status, a type and codec names are read. */
  onerrormsg(error: string, json: string): void;
  onsubtitlechange(duration: string | number, text: string, type: string, attributes: unknown): void;
}
/** `webapis.avplay`: only the methods this engine calls. */
export interface AvPlay {
  open(url: string): void;
  close(): void;
  stop(): void;
  play(): void;
  pause(): void;
  prepareAsync(ok: () => void, err: (e: { name?: string }) => void): void;
  seekTo(ms: number, ok: () => void, err: () => void): void;
  getState(): AvState;
  getDuration(): number;
  setListener(l: AvListener): void;
  setDisplayRect(x: number, y: number, width: number, height: number): void;
  setDisplayMethod(mode: string): void;
  setStreamingProperty(type: string, value: string): void;
  getStreamingProperty(type: string): string;
  getTotalTrackInfo(): AvTrack[];
  getCurrentStreamInfo(): AvTrack[];
  setSelectTrack(type: 'AUDIO' | 'TEXT', index: number): void;
  setSilentSubtitle(silent: boolean): void;
  setSubtitlePosition(ms: number): void;
}

/** Samsung's media specifications: HLS (fMP4 since Tizen 3), MPEG-TS, MP4 and Matroska; AVI, FLV, MOV, WebM and the
 *  like maybe. A file the set cannot decode fails as 'unsupported' only when AVPlay names the codec (avFailure). */
export function support(format: Format): Support {
  return format === 'other' ? 'maybe' : 'yes';
}
/** No speed (AVPlay's setSpeed is trick play: -16× to 16×, no 0.5–2 with sound) and no sound delay. */
export const controls: Controls = {
  subtitleFiles: true,
  speed: false,
  textDelay: true,
  audioDelay: false,
  subtitleSize: true,
  subtitlePosition: true,
  subtitleColor: true,
  subtitleBackground: true,
  secondText: 'one-own', // AVPlay shows one own track; files are drawn by the app, above or below it
};

const online = (): boolean => typeof navigator === 'undefined' || navigator.onLine !== false;
const json = (v: unknown): Record<string, unknown> => {
  try {
    const o: unknown = typeof v === 'string' ? JSON.parse(v) : v;
    return o && typeof o === 'object' ? (o as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
const str = (o: Record<string, unknown>, k: string): string => (typeof o[k] === 'string' ? (o[k] as string) : '');
/** A codec or demuxer name as AVPlay gives it, or '' for anything that does not look like one. */
const name = (s: string): string => (/^[\w.-]{1,32}$/.test(s) ? s : '');

/** Why AVPlay failed, as a FailReason. `msg`: onerrormsg's JSON (Tizen 6.0+), which holds the URL and the HTTP
 *  headers: only the status, the Content-Type, the curl code and the codec names are read, nothing is copied. A
 *  non-media answer (an account-full page) also reads as NOT_SUPPORTED: without a codec named it is 'refused', never
 *  'unsupported', which would send the next candidate to the same account. */
export function avFailure(error: string, format: Format, msg?: string, status?: number): StreamError {
  const j = json(msg);
  // A panel's 302 to its edge may come first: only the last answer's status and type count.
  const all = str(j, 'http_response_header');
  const at = [...all.matchAll(/HTTP\/\d(?:\.\d)?\s+\d{3}/g)].pop()?.index ?? 0;
  const head = all.slice(at);
  const code = Number(/HTTP\/\d(?:\.\d)?\s+(\d{3})/.exec(head)?.[1] ?? status);
  if (code >= 400) return httpError(code);
  const bad = notMedia(format, /content-type:\s*([^\r\n]+)/i.exec(head)?.[1] ?? null);
  if (bad) return new StreamError('refused', bad);
  if (/NO_SUCH_FILE/.test(error)) return new StreamError('not-found', 'The stream does not exist');
  if (/NOT_?SUPPORTED/i.test(error)) {
    const c = name(str(j, 'codec')) || name(str(j, 'demux'));
    return c
      ? new StreamError('unsupported', `This TV cannot decode this file (${c})`)
      : new StreamError('refused', "The server's answer is not a video this TV can read");
  }
  if (/INVALID_URI/.test(error)) return new StreamError('unsupported', 'The TV player cannot open this address');
  if (/CONNECTION_FAILED/.test(error)) {
    if (!online()) return new StreamError('offline', 'The device is offline');
    return j.connect_error !== undefined && j.connect_error !== ''
      ? new StreamError('network', 'The server could not be reached')
      : new StreamError('refused', 'The server refused the stream or could not be reached');
  }
  return new StreamError('network', 'The TV player failed');
}

/** AVPlay's tracks (extra_info: Samsung's JSON per type) as Tracks, numbered by AVPlay's index. */
export function avTracks(info: readonly AvTrack[]): { audio: Track[]; text: Track[] } {
  const audio: Track[] = [],
    text: Track[] = [];
  for (const t of info) {
    const x = json(t.extra_info);
    if (t.type === 'AUDIO') {
      const ch = Number(x.channels);
      const lang = str(x, 'language');
      const codec = str(x, 'fourCC');
      audio.push({
        id: String(t.index),
        label: '',
        ...(lang ? { language: lang } : {}),
        ...(ch > 0 ? { channels: ch } : {}),
        ...(codec ? { codec } : {}),
      });
    } else if (t.type === 'TEXT') {
      const lang = str(x, 'track_lang');
      text.push({ id: String(t.index), label: '', ...(lang ? { language: lang } : {}) });
    }
  }
  return { audio, text };
}

/** AVPlay's display rect is on a 1920×1080 screen, whatever the page's size. */
const SCREEN_W = 1920,
  SCREEN_H = 1080;
type Rect = [x: number, y: number, w: number, h: number];
const FULL = 'PLAYER_DISPLAY_MODE_FULL_SCREEN',
  LETTER = 'PLAYER_DISPLAY_MODE_LETTER_BOX';
/** How long a close waits for a seek that never answers before it calls stop and close anyway. */
const SEEK_ANSWER_MS = 5000;

/** The plane's rect and mode for a box (null: hidden) and a fit. Cover: a rect of the picture's shape around the box,
 *  stretched into it, that the ink crops; it cannot pass the screen's edges (the rect is unsigned, Samsung's crop is
 *  for signage sets only), so there the picture is letterboxed. */
export function display(box: Rect | null, fit: Fit, aspect: number): { rect: Rect; mode: string } {
  if (!box) return { rect: [0, 0, 1, 1], mode: LETTER };
  if (fit === 'fill') return { rect: box, mode: FULL };
  if (fit === 'cover' && aspect > 0) {
    const [x, y, w, h] = box;
    const r: Rect =
      w / h > aspect
        ? [x, y - Math.round((w / aspect - h) / 2), w, Math.round(w / aspect)]
        : [x - Math.round((h * aspect - w) / 2), y, Math.round(h * aspect), h];
    if (r[0] >= 0 && r[1] >= 0 && r[0] + r[2] <= SCREEN_W && r[1] + r[3] <= SCREEN_H) return { rect: r, mode: FULL };
  }
  return { rect: box, mode: LETTER };
}

type Emit = (e: EngineEvent) => void;
/** One open: what its callbacks and the calls between them share. */
interface Open {
  stream: Stream;
  emit: Emit;
  ready: boolean;
  paused: boolean;
  /** A seekTo runs: AVPlay allows no other call until it answers, stop and close included. */
  seeking: boolean;
  /** Closed while a seek ran: stops and closes AVPlay once the seek answered. */
  closed?: () => void;
  next?: number;
  queue: Array<() => void>;
  audio?: number;
  /** The picture's width over its height, 0 until known. */
  aspect: number;
  live: { back: number; ahead: number };
  /** The text track shown, and a file's cues once fetched. */
  text: { id: string | null; cues: Cue[] };
  /** The second line (Controls.secondText): one of the two may be AVPlay's own track, the other a file. */
  text2: { id: string | null; cues: Cue[] };
  /** The HTTP status AVPlay's PLAYER_MSG_HTTP_ERROR_CODE gave, if any. */
  status?: number;
  delay: number;
  subs: AbortController;
}

export function createAvplayEngine(av: AvPlay | undefined) {
  let mounted = false;
  let waiting: Array<() => void> = [];
  let gen = 0;
  let cur: Open | undefined;
  let box: Rect | null = null;
  let fit: Fit = 'contain';
  let shownRect = '';
  let look: SubtitleStyle = DEFAULT_SUBTITLE_STYLE;
  let onText: ((text: string, style: SubtitleStyle) => void) | undefined;
  let shownText = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Clears AVPlay's own text after its duration (onsubtitlechange). */
  let own: ReturnType<typeof setTimeout> | undefined;
  /** The second line's file timer (fileText). */
  let timer2: ReturnType<typeof setTimeout> | undefined;
  /** What each line shows: the second is drawn above the first, in the same box. */
  const parts = ['', ''];

  const state = (o: Open, patch: Extract<EngineEvent, { type: 'state' }>['patch']) => o.emit({ type: 'state', patch });
  const call = (f: () => void): boolean => {
    try {
      f();
      return true;
    } catch {
      return false;
    }
  };
  const read = <T>(f: () => T, or: T): T => {
    try {
      return f();
    } catch {
      return or;
    }
  };

  /** The plane where the box is: after a place() and once the picture's shape is known. Never on a closed player. */
  const show = () => {
    if (!av || !cur) return;
    if (cur.seeking) {
      if (!cur.queue.includes(show)) cur.queue.push(show);
      return;
    }
    const d = display(box, fit, cur.aspect);
    const key = `${d.rect.join(',')}${d.mode}`;
    if (key === shownRect) return;
    if (call(() => av.setDisplayMethod(d.mode)) && call(() => av.setDisplayRect(...d.rect))) shownRect = key;
  };

  /** Line `n` (0 the first, 1 the second) shows `t`; no line: both empty. */
  const text = (t: string, n = 0) => {
    if (n < 0) parts[0] = parts[1] = '';
    else parts[n] = t;
    const all = parts[1] && parts[0] ? `${parts[1]}\n${parts[0]}` : parts[1] || parts[0]!;
    if (all === shownText) return;
    shownText = all;
    onText?.(all, look);
  };
  const isFile = (id: string | null) => id?.charAt(0) === 'x';
  /** Which line shows AVPlay's own track (-1: neither). */
  const ownLine = (o: Open) =>
    o.text.id !== null && !isFile(o.text.id) ? 0 : o.text2.id !== null && !isFile(o.text2.id) ? 1 : -1;
  /** The text of the files shown at `ms` of the picture, and a timer to each one's next change while it plays. */
  const fileText = (o: Open, ms: number) => {
    for (const n of [0, 1]) {
      const line = n ? o.text2 : o.text;
      if (!isFile(line.id)) continue;
      const was = n ? timer2 : timer;
      if (was !== undefined) clearTimeout(was);
      const t = ms / 1000 - o.delay;
      const c = cueAt(line.cues, t);
      text(c.text, n);
      const next =
        !o.paused && c.edge !== undefined && c.edge - t < 10
          ? setTimeout(() => fileText(o, (c.edge! + o.delay) * 1000 + 1), (c.edge - t) * 1000)
          : undefined;
      if (n) timer2 = next;
      else timer = next;
    }
  };

  /** Line `n` shows `id`: AVPlay's own track (only one: AVPlay shows one), or a file fetched once and drawn here. */
  const line = (o: Open, n: 0 | 1, id: string | null) => {
    if (n) o.text2 = { id, cues: [] };
    else o.text = { id, cues: [] };
    text('', n);
    const file = isFile(id) ? o.stream.subtitles?.[Number(id!.slice(1))] : undefined;
    const own = ownLine(o);
    if (own < 0) call(() => av!.setSilentSubtitle(true));
    else if (own === n && call(() => av!.setSelectTrack('TEXT', Number(id)))) call(() => av!.setSilentSubtitle(false));
    if (file)
      fetchSubtitle(file, o.subs.signal).then(
        (vtt) => {
          const l = n ? o.text2 : o.text;
          if (cur !== o || l.id !== id) return;
          l.cues = parseVtt(vtt);
        },
        () => undefined,
      );
  };

  const tracks = (o: Open) => {
    if (!av) return;
    const { audio, text: own } = avTracks(read(() => av.getTotalTrackInfo(), []));
    const now = read(() => av.getCurrentStreamInfo(), []).find((t) => t.type === 'AUDIO');
    state(o, {
      audio,
      text: own.concat(sidecarTracks(o.stream.subtitles)),
      ...(now && now.index >= 0 ? { audioId: String(now.index) } : {}),
      textId: o.text.id,
    });
  };

  /** Runs `f` now, or once the running seek answered. */
  const when = (o: Open, f: () => void) => {
    if (o.seeking) o.queue.push(f);
    else f();
  };
  const seekNow = (o: Open, ms: number, then: () => void) => {
    o.seeking = true;
    const done = () => {
      if (o.closed) return o.closed();
      if (cur !== o) return;
      if (o.next !== undefined) {
        const n = o.next;
        o.next = undefined;
        return seekNow(o, n, then);
      }
      o.seeking = false;
      then();
      const q = o.queue;
      o.queue = [];
      q.forEach((f) => f());
    };
    if (!call(() => av!.seekTo(Math.max(0, Math.round(ms)), done, done))) done();
  };

  /** A close that waits for a running seek to answer; engine.close() confirms only after it. */
  let closing: Promise<void> | undefined;
  /** stop() then close(): valid in every state but not while a seekTo runs, so then they wait for its answer (or,
   *  if it never answers, SEEK_ANSWER_MS). Later callbacks of this open are dropped (gen). */
  const closeNow = () => {
    gen++;
    const o = cur;
    cur = undefined;
    shownRect = '';
    o?.subs.abort();
    if (timer !== undefined) clearTimeout(timer);
    if (timer2 !== undefined) clearTimeout(timer2);
    if (own !== undefined) clearTimeout(own);
    timer = timer2 = own = undefined;
    text('', -1);
    if (!av) return;
    const stop = () => {
      call(() => av.stop());
      call(() => av.close());
    };
    if (!o?.seeking) return stop();
    o.queue = [];
    o.next = undefined;
    const p = new Promise<void>((r) => {
      const guard = setTimeout(() => o.closed?.(), SEEK_ANSWER_MS);
      o.closed = () => {
        o.closed = undefined;
        o.seeking = false;
        clearTimeout(guard);
        stop();
        r();
      };
    });
    closing = p;
    void p.then(() => {
      if (closing === p) closing = undefined;
    });
  };

  async function open(stream: Stream, signal: AbortSignal, emit: Emit): Promise<void> {
    if (!av) throw new StreamError('unsupported', 'The TV player is not available on this set');
    const headers = stream.headers ?? {};
    if (Object.keys(headers).some((k) => !/^(user-agent|cookie)$/i.test(k)))
      throw new StreamError('unsupported', 'This stream needs request headers the TV player cannot send');
    if (!mounted)
      await new Promise<void>((r) => {
        waiting.push(r);
        signal.addEventListener('abort', () => r());
      });
    if (signal.aborted) throw new StreamError('network', 'Aborted');
    const my = ++gen;
    const o: Open = {
      stream,
      emit,
      ready: false,
      paused: false,
      seeking: false,
      queue: [],
      aspect: 0,
      live: { back: 0, ahead: 0 },
      text: { id: null, cues: [] },
      text2: { id: null, cues: [] },
      delay: 0,
      subs: new AbortController(),
    };
    cur = o;
    if (!call(() => av.open(stream.url))) {
      closeNow();
      throw new StreamError('unsupported', 'The TV player cannot open this address');
    }
    return new Promise<void>((resolve, reject) => {
      const mine = () => my === gen && cur === o;
      /** The first failure wins: the player closes at once, before the open rejects or the gate hears it. */
      const fail = (e: StreamError) => {
        if (!mine()) return;
        closeNow();
        if (o.ready) emit({ type: 'failed', error: e });
        else reject(e);
      };
      signal.addEventListener('abort', () => {
        if (!o.ready && mine()) {
          closeNow();
          reject(new StreamError('network', 'Aborted'));
        }
      });
      // onerror may come before onerrormsg, which says more: it decides after the callbacks already queued.
      const later = (error: string) => setTimeout(() => fail(avFailure(error, stream.format, undefined, o.status)), 0);
      const listener: AvListener = {
        onbufferingstart: () => mine() && o.ready && state(o, { status: 'buffering' }),
        onbufferingcomplete: () => mine() && o.ready && state(o, { status: o.paused ? 'paused' : 'playing' }),
        oncurrentplaytime(ms) {
          if (!mine() || !o.ready || o.seeking) return;
          state(o, { position: ms / 1000 });
          if (isFile(o.text.id) || isFile(o.text2.id)) fileText(o, ms);
          if (stream.live && stream.format === 'hls') {
            // The DVR window, "start|end" in ms: seeks stay inside it.
            const [a, b] = read(() => av.getStreamingProperty('GET_LIVE_DURATION'), '')
              .split('|')
              .map(Number);
            const back = a! >= 0 && b! > a! ? Math.max(0, Math.floor((ms - a!) / 500) / 2) : 0;
            const ahead = a! >= 0 && b! > a! ? Math.max(0, Math.floor((b! - ms) / 500) / 2) : 0;
            if (Math.abs(back - o.live.back) >= 0.5 || Math.abs(ahead - o.live.ahead) >= 0.5) {
              o.live = { back, ahead };
              state(o, o.live);
            }
          }
        },
        onstreamcompleted: () => mine() && o.ready && state(o, { status: 'ended' }),
        onevent(event, data) {
          if (!mine()) return;
          if (/HTTP_ERROR_CODE/.test(event)) {
            const s = Number(/\b(\d{3})\b/.exec(String(data))?.[1]);
            if (s >= 400) o.status = s;
          } else if (o.ready && /BITRATE_CHANGE|RESOLUTION_CHANGED/.test(event)) when(o, () => tracks(o));
        },
        onerror: (error) => mine() && later(String(error)),
        onerrormsg: (error, msg) => fail(avFailure(String(error), stream.format, msg, o.status)),
        // The stream's own text: shown for `duration` ms, or until the next one.
        onsubtitlechange(duration, t) {
          const n = ownLine(o);
          if (!mine() || n < 0) return;
          if (own !== undefined) clearTimeout(own);
          own = undefined;
          text(cueText(String(t ?? '').replace(/<br\s*\/?>/gi, '\n')), n);
          const d = Number(duration);
          if (d > 0) own = setTimeout(() => mine() && text('', n), d);
        },
      };
      call(() => av.setListener(listener));
      show();
      call(() => av.setSilentSubtitle(true));
      for (const k of Object.keys(headers))
        call(() => av.setStreamingProperty(/^cookie$/i.test(k) ? 'COOKIE' : 'USER_AGENT', headers[k]!));
      const ready = () => {
        if (!mine()) return;
        // An "already connected" video served for a live channel is not caught here yet: AVPlay shows neither its bytes
        // nor its Content-Type, and whether a real live stream reports no length is unmeasured (docs/handoff.md).
        o.ready = true;
        const info = read(() => av.getCurrentStreamInfo(), []).find((t) => t.type === 'VIDEO');
        const v = json(info?.extra_info);
        o.aspect = Number(v.Width) > 0 && Number(v.Height) > 0 ? Number(v.Width) / Number(v.Height) : 0;
        show();
        resolve();
        const play = () => {
          if (!mine()) return;
          call(() => av.play());
          state(o, {
            status: 'playing',
            duration: stream.live || stream.format === 'ts' ? 0 : read(() => av.getDuration(), 0) / 1000,
          });
          tracks(o);
        };
        if (stream.startAt && !stream.live) seekNow(o, stream.startAt * 1000, play);
        else play();
      };
      const refused = (e: { name?: string }) => mine() && later(String(e?.name ?? ''));
      if (!call(() => av.prepareAsync(ready, refused))) later('');
    });
  }

  const engine: Engine & {
    attach(o: unknown): void;
    place(r: { left: number; top: number; width: number; height: number } | null, f: Fit, pageWidth: number): void;
    subtitles(h: ((text: string, style: SubtitleStyle) => void) | undefined): void;
  } = {
    /** The <object type="application/avplayer"> is in the page (or gone). */
    attach(el) {
      mounted = !!el;
      if (!mounted) return;
      const w = waiting;
      waiting = [];
      w.forEach((f) => f());
    },
    /** The box on the page (null: hidden), scaled to AVPlay's 1920-wide screen. */
    place(r, f, pageWidth) {
      const k = pageWidth > 0 ? SCREEN_W / pageWidth : 1;
      box = r && ([r.left, r.top, r.width, r.height].map((v) => Math.max(0, Math.round(v * k))) as Rect);
      fit = f;
      show();
    },
    subtitles(h) {
      onText = h;
      h?.(shownText, look);
    },
    open,
    async close() {
      closeNow();
      await closing;
      return !av || read(() => av.getState(), undefined) === 'NONE';
    },
    seek(t) {
      const o = cur;
      if (!o?.ready || !av) return;
      if (o.seeking) o.next = t * 1000;
      else seekNow(o, t * 1000, () => o.emit({ type: 'seeked' }));
    },
    pause() {
      const o = cur;
      if (!o?.ready || !av) return;
      when(o, () => {
        if (!call(() => av.pause())) return;
        o.paused = true;
        state(o, { status: 'paused' });
        if (timer !== undefined) clearTimeout(timer);
        if (timer2 !== undefined) clearTimeout(timer2);
      });
    },
    resume() {
      const o = cur;
      if (!o?.ready || !av) return;
      when(o, () => {
        if (!call(() => av.play())) return;
        o.paused = false;
        state(o, { status: 'playing' });
        if (o.audio !== undefined) engine.selectAudio(String(o.audio));
      });
    },
    selectAudio(id) {
      const o = cur;
      if (!o?.ready || !av) return;
      when(o, () => {
        // AVPlay switches the sound only while it plays: a paused one switches when it plays again.
        if (o.paused || read(() => av.getState(), 'NONE') !== 'PLAYING') {
          o.audio = Number(id);
          return;
        }
        o.audio = undefined;
        call(() => av.setSelectTrack('AUDIO', Number(id)));
        tracks(o);
      });
    },
    selectText(id) {
      const o = cur;
      if (!o?.ready || !av) return;
      when(o, () => {
        line(o, 0, id);
        state(o, { textId: id });
      });
    },
    selectText2(id) {
      const o = cur;
      if (!o?.ready || !av) return;
      when(o, () => line(o, 1, id));
    },
    controls,
    adjust(a) {
      const o = cur;
      if (!o?.ready || !av) return;
      o.delay = a.textDelay;
      when(o, () => call(() => av.setSubtitlePosition(Math.round(a.textDelay * 1000))));
    },
    style(s) {
      look = s;
      onText?.(shownText, look);
    },
  };
  return engine;
}

const avplay =
  typeof window === 'undefined' ? undefined : (window as { webapis?: { avplay?: AvPlay } }).webapis?.avplay;
const engine = createAvplayEngine(avplay);
// No tab slot: a Tizen app is one instance. No volume: TV builds have no slide for it, the remote sets the TV's own.
export const playback = createPlayback(engine, platform);
// Leaving the app: the one player closes before the page goes.
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => void engine.close());

/** The picture is under the page: the app leaves its background to the VideoSurface. */
export const underPage: boolean = true;
/** A TV floats nothing. */
export const pip: Pip = false;
/** No trailers: YouTube refuses an app page (file://). */
export const Trailer = (_p: TrailerProps): null => null;
export const trailers: boolean = false;
/** Not a page in a browser. */
export const browser: boolean = false;

/** The ink everywhere but the box; in the box, AVPlay's <object> and the subtitles we draw. */
export function VideoSurface(p: VideoSurfaceProps) {
  const s = flat(p.style);
  const fit = p.fit ?? 'contain';
  const el = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  const [sub, setSub] = useState({ text: '', style: DEFAULT_SUBTITLE_STYLE });
  useEffect(() => {
    engine.subtitles((text, style) => setSub({ text, style }));
    return () => engine.subtitles(undefined);
  }, []);
  const object = useCallback((o: HTMLObjectElement | null) => engine.attach(o), []);
  useLayoutEffect(() => {
    const place = () => {
      const r = el.current?.getBoundingClientRect();
      engine.place(r && !hidden(s) ? r : null, fit, document.documentElement.clientWidth);
      if (r && Math.abs(r.height - height) >= 1) setHeight(r.height);
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  });
  const st = sub.style;
  const line = sub.text
    ? createElement(
        'div',
        {
          style: {
            position: 'absolute',
            left: '5%',
            right: '5%',
            bottom: `${6 + st.position}%`,
            textAlign: 'center',
            whiteSpace: 'pre-line',
          },
        },
        createElement(
          'span',
          {
            style: {
              fontSize: Math.round(((height || 1080) * 0.05 * st.size) / 100),
              lineHeight: 1.25,
              color: SUBTITLE_RGB[st.color],
              ...(st.background === 'box'
                ? { backgroundColor: 'rgba(0,0,0,0.75)', padding: '0 0.25em' }
                : { textShadow: '0 0 3px #000, 0 0 2px #000, 1px 1px 2px #000' }),
            },
          },
          sub.text,
        ),
      )
    : null;
  return createElement(
    Fragment,
    null,
    createElement(InkLayer, { style: s, ink: p.ink ?? '#000' }),
    createElement(
      'div',
      { ref: el, style: { ...clear(s), pointerEvents: 'none' } },
      createElement('object', {
        ref: object,
        type: 'application/avplayer',
        style: { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%' },
      }),
      hidden(s) ? null : line,
    ),
  );
}
