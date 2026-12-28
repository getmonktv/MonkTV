// The web engine: the <video> element, which is the device's own player (a browser's, or a TV's media pipeline behind
// it on webOS and VIDAA). A build's add-on (`#web-extra`: mse.ts) plays what that <video> cannot take from a URL.
// Which one plays a stream is chosen before opening, from static facts only, and never changes while it plays. Every
// one closes synchronously, never retries and never loads ahead.
import { platform } from '@monktv/platform';
import { type Engine, type EngineEvent, type EnginePip, liveWindow, videoVolume } from '../gate';
import {
  cueText,
  fetchSubtitle,
  fileIndex,
  isFile,
  type Lines,
  NO_LINES,
  sameLines,
  sidecarTracks,
} from '../subtitles';
import { DEFAULT_SUBTITLE_STYLE, LIVE_BUFFER_S, mediaTrack, StreamError } from '../types';
import type { Adjustments, Controls, Format, Stream, Subtitle, SubtitleStyle, Support, Track } from '../types';

type Emit = (e: EngineEvent) => void;
interface Running {
  /** Stops it, and says whether its <video> let the stream go (asked again on every call). */
  stop(): boolean;
  seek(t: number): void;
  pause?(): void;
  audio(id: string): void;
  /** The first subtitle line, and the second (`second`: Controls.secondText). */
  text(id: string | null, second: string | null): void;
  side?: Sidecars;
}

/** What an add-on's stream gets from the engine, which owns the <video>, its listeners and the sidecar subtitles. */
export interface Ctx {
  v: HTMLVideoElement;
  stream: Stream;
  side: Sidecars;
  /** A listener, removed when the stream stops. */
  on(t: EventTarget, ev: string, f: (e: Event) => void): void;
  state(patch: Extract<EngineEvent, { type: 'state' }>['patch']): void;
  emit: Emit;
  /** Sends the live range again (Run.range) if it changed. */
  report(): void;
  failed(e: StreamError): void;
  done(): boolean;
}
/** An add-on's running stream. */
export interface Run extends Omit<Running, 'stop'> {
  /** Live: what can be reached without a new request. */
  range(): { back: number; ahead: number };
  /** Aborts its requests synchronously. */
  teardown(): void;
  /** Read as one endless stream: no duration. */
  lengthless?: boolean;
}
/** Plays formats a device's <video> cannot take from a URL. */
export interface AddOn {
  /** Static: whether it plays this format here. */
  takes(f: Format): boolean;
  /** Loads its library, or throws a StreamError for what it cannot start; then starts on the engine's <video>.
   *  `signal`: the open was superseded, and whatever load opened closes. */
  load(stream: Stream, signal: AbortSignal): Promise<(c: Ctx) => Run>;
}
/** What a build adds to the <video> (`#web-extra`). */
export interface Extra {
  /** The stream formats its maker lists for the device's own player: <video> takes them where the add-on does not, or
   *  where its canPlayType confirms them (playerOf). */
  pipeline: ReadonlyArray<'hls' | 'ts'>;
  addOn?: AddOn;
  /** What the device's player cannot change, by its maker's documentation. */
  controls?: Partial<Controls>;
}

const MIME = { hls: 'application/vnd.apple.mpegurl', ts: 'video/mp2t' } as const;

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

/** The buffered range the picture is in (half a second either side counts), or undefined. */
export function around(v: HTMLVideoElement): [number, number] | undefined {
  const b = v.buffered,
    t = v.currentTime;
  for (let i = 0; i < b.length; i++) if (t >= b.start(i) - 0.5 && t <= b.end(i) + 0.5) return [b.start(i), b.end(i)];
  return undefined;
}
export const bufferedEnd = (v: HTMLVideoElement): number => around(v)?.[1] ?? v.currentTime;

// ---------- <video> ----------
// <video> hides the HTTP status. It also reconnects by itself after a drop (measured in Chromium and WebKit, ~300 ms
// later, with a range request from where it stopped) and cannot be told not to: a refusal of that reconnect arrives as
// a network error. An MSE loader of our own was rejected (docs/architecture.md › Traps).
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
  // Before the first data Chromium reports 401/403/404/458, an unreachable server, a non-media answer and a stream it
  // cannot decode alike, with the same events, and leaves the message empty for a stream from another origin
  // (measured 17 Dec 2026, Chromium 151): neither a refusal nor a format can be claimed.
  return new StreamError(
    'unknown',
    'The device could not open the file and does not say why: refused, unreachable, or a format it cannot read',
  );
}

// ---------- sidecar subtitles ----------
// One <track> per file, without a source until it is selected: then the file is fetched once, turned into WebVTT and
// given as a blob. They are removed with the stream.
interface Sidecars {
  list: Track[];
  current: string | null;
  owns(t: TextTrack): boolean;
  /** A file's track (x0…xN). */
  track(id: string): TextTrack | undefined;
  /** Shows the files among the two lines' ids; `current` is the first line's when it is a file. */
  select(id: string | null, second: string | null): void;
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
  const own = new Set(els.map((e) => e.track));
  let shown: number[] = [];
  const loads = new Map<number, Promise<void>>();
  const me: Sidecars = {
    list: sidecarTracks(subs),
    current: null,
    owns: (t) => own.has(t),
    track: (id) => (isFile(id) ? els[fileIndex(id)]?.track : undefined),
    select(id, second) {
      const at = (x: string | null) => (isFile(x) && els[fileIndex(x)] ? fileIndex(x) : -1);
      const want = [at(id), at(second)].filter((i) => i >= 0);
      me.current = at(id) >= 0 ? id : null;
      els.forEach((e, k) => {
        if (want.indexOf(k) < 0) e.track.mode = 'disabled';
      });
      for (const i of want) {
        const el = els[i]!;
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
            if (shown.indexOf(i) >= 0) el.track.mode = 'hidden'; // read, not drawn: MonkTV draws the lines
          },
          () => void loads.delete(i), // picked again, it is fetched again
        );
      }
      shown = want;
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
// The browser draws every text track (the stream's, the add-on's, the files'): their look and place are a rule of the
// page, and a delay moves each cue's times (its own are kept). An add-on adds cues while it reads, so new ones are caught
// at the next timeupdate. The sound has no delay in a browser.
const CONTROLS: Controls = {
  speed: true,
  textDelay: true,
  audioDelay: false,
  // hls.js shows one of its own text tracks at a time: the other line is a subtitle file.
  secondText: 'one-own',
};

/** Keeps every cue of the tracks shown at its own times (kept per cue) plus `delay`, checked cue by cue on each call:
 *  an add-on (HLS) adds and drops cues while it reads, and keeps a hidden track's cues with the delay they had when it is shown
 *  again. A track at no delay whose cues were never moved is skipped. */
export function cueTimer(v: Pick<HTMLVideoElement, 'textTracks'>) {
  const own = new WeakMap<TextTrackCue, [number, number]>();
  /** Per track: the delay its cues were last set to. */
  const done = new WeakMap<TextTrack, number>();
  let delay = 0;
  const apply = () => {
    for (let i = 0; i < v.textTracks.length; i++) {
      const t = v.textTracks[i]!;
      const cues = t.mode !== 'disabled' ? t.cues : null;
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

export function createWebEngine({ pipeline, addOn, controls: own }: Extra = { pipeline: [] }): Engine & {
  attach(v: HTMLVideoElement | null): void;
  support(format: Format): Support;
  subtitles(h: ((l: Lines, look: SubtitleStyle) => void) | undefined): void;
} {
  /** Who plays a format here, chosen before opening from static facts: the device's <video> for a format its maker lists
   *  (Extra.pipeline) where no add-on takes it or canPlayType confirms it, else the add-on, else <video> where nothing
   *  else can. Matroska: Chromium answers 'maybe' and plays H.264/VP9 + AAC/Opus; TVs' engines answer '' though their
   *  media pipeline may play it: tried there too. */
  const playerOf = (f: Format): AddOn | 'video' | undefined => {
    switch (f) {
      case 'hls':
      case 'ts': {
        const listed = pipeline.indexOf(f) >= 0;
        if (listed && (!addOn?.takes(f) || canPlay(MIME[f]))) return 'video';
        if (addOn?.takes(f)) return addOn;
        return listed || (f === 'hls' && canPlay(MIME.hls)) ? 'video' : undefined;
      }
      case 'mp4':
        return canPlay('video/mp4') && !overlapsRanges() ? 'video' : undefined;
      case 'mkv':
        return (canPlay('video/x-matroska') || platform.isTV) && !overlapsRanges() ? 'video' : undefined;
      // A link that does not say its format: the add-on's first request finds out (mse.ts firstAnswer). Without one, a
      // TV's <video> sends it to the set's own pipeline, which reads it.
      case 'other':
        return addOn?.takes(f) ? addOn : platform.isTV ? 'video' : undefined;
      // AVI, FLV, WMV and the like: no browser plays them, and <video> reports that only as a vague error after opening.
      default:
        return undefined;
    }
  };
  /** Worked out once per format: none of it changes while the page lives, and the title page asks for every source it
   *  sorts. */
  const known: Partial<Record<Format, Support>> = {};
  const support = (f: Format): Support =>
    (known[f] ??= !playerOf(f) ? 'no' : f === 'mkv' || f === 'other' ? 'maybe' : 'yes');
  const controls: Controls = { ...CONTROLS, ...own };

  let video: HTMLVideoElement | null = null;
  let mounted: Array<() => void> = [];
  let cur: Running | undefined;
  /** The two subtitle lines the gate asked for (the second: Controls.secondText). */
  let lines: { first: string | null; second: string | null } = { first: null, second: null };
  /** A stream whose <video> did not confirm its close: every close asks it again, so nothing opens after it. */
  let held: Running | undefined;
  let cues: ReturnType<typeof cueTimer> | undefined;
  let look: SubtitleStyle = DEFAULT_SUBTITLE_STYLE;
  let onLines: ((l: Lines, look: SubtitleStyle) => void) | undefined;
  let drawn: Lines = NO_LINES;
  /** The track a line reads: a file's, the device's own player's by its number, else the one an add-on shows (hls.js
   *  shows one of its own). */
  const trackOf = (v: HTMLVideoElement, side: Sidecars, id: string | null): TextTrack | undefined => {
    if (id === null) return undefined;
    if (isFile(id)) return side.track(id);
    const t = v.textTracks[Number(id)];
    if (t && t.mode !== 'disabled' && !side.owns(t)) return t;
    for (let i = 0; i < v.textTracks.length; i++) {
      const x = v.textTracks[i]!;
      if (x.mode !== 'disabled' && !side.owns(x)) return x;
    }
    return undefined;
  };
  const textOf = (t: TextTrack | undefined): string => {
    const a = t && t.mode !== 'disabled' ? t.activeCues : null;
    let out = '';
    for (let i = 0; a && i < a.length; i++) {
      const x = cueText((a[i] as VTTCue).text ?? '');
      if (x) out = out ? `${out}\n${x}` : x;
    }
    return out;
  };
  /** Sends the lines on screen now, when they changed (each read track's cuechange, a pick). */
  const draw = () => {
    const v = video;
    const side = cur?.side;
    const one = v && side ? trackOf(v, side, lines.first) : undefined;
    const two = v && side ? trackOf(v, side, lines.second) : undefined;
    const next = { first: textOf(one), second: two === one ? '' : textOf(two) };
    if (sameLines(next, drawn)) return;
    drawn = next;
    onLines?.(next, look);
  };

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
    lines = { first: null, second: null };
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
    const by = playerOf(stream.format);
    const guessed = stream.format === 'mkv' && !canPlay('video/x-matroska');
    if (!by)
      throw new StreamError('unsupported', `This browser cannot play ${stream.format} streams`, undefined, 'format');
    const start = by === 'video' ? undefined : await by.load(stream, signal);
    if (signal.aborted) throw new StreamError('network', 'Aborted');

    return new Promise<void>((resolve, reject) => {
      let loaded = false,
        done = false;
      const offs: Array<() => void> = [];
      const on = (t: EventTarget, ev: string, f: (e: Event) => void) => {
        t.addEventListener(ev, f);
        offs.push(() => t.removeEventListener(ev, f));
      };
      let teardown = () => undefined as void;
      let run: Run | undefined;
      const side = sidecars(v, stream.subtitles);
      // The lines change with each shown track's cues (an add-on's tracks come later) and with a track shown or hidden.
      for (let i = 0; i < v.textTracks.length; i++) on(v.textTracks[i]!, 'cuechange', draw);
      on(v.textTracks, 'addtrack', (e) => {
        const t = (e as TrackEvent).track;
        if (t) on(t, 'cuechange', draw);
      });
      on(v.textTracks, 'change', draw);
      const timer = (cues = cueTimer(v));
      // The load algorithm drops the fetch and sets these before it returns (HTML spec): an element that still says it is
      // loading did not let the stream go.
      const released = () => v.readyState === 0 && v.networkState !== 2;
      const stop = () => {
        if (!done) {
          done = true;
          if (cues === timer) cues = undefined;
          offs.forEach((f) => f());
          teardown(); // aborts the engine's requests synchronously
          side.stop();
          v.removeAttribute('src');
          v.load?.();
        }
        // VIDAA's guide lists load() as unsupported (it may be there and do nothing) and releases with `src = ""`.
        if (!released()) {
          v.src = '';
          v.load?.();
        }
        return released();
      };
      const failed = (e: StreamError) => {
        if (done) return;
        stop();
        if (!loaded) reject(e);
        else emit({ type: 'failed', error: e });
      };
      signal.addEventListener('abort', () => {
        if (!loaded) failed(new StreamError('network', 'Aborted'));
      });

      const state = (patch: Extract<EngineEvent, { type: 'state' }>['patch']) => emit({ type: 'state', patch });
      // Live: what can be reached without a new request (the playlist's window, or what the add-on holds), and whether
      // a paused stream filled its buffer. Sent when it changes by half a second or more.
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
      const duration = () =>
        state({ duration: stream.live || run?.lengthless || !isFinite(v.duration) ? 0 : v.duration });
      const size = () => {
        if (v.videoWidth) state({ size: { width: v.videoWidth, height: v.videoHeight } });
      };
      on(v, 'resize', size); // a playlist's other quality
      on(v, 'loadedmetadata', () => {
        if (loaded || done) return;
        loaded = true;
        size();
        duration(); // VIDAA's guide lists durationchange as unsupported
        if (stream.startAt && !run) v.currentTime = stream.startAt;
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
      on(v, 'durationchange', duration);
      on(v, 'seeked', () => emit({ type: 'seeked' }));
      on(v, 'ended', () => state({ status: 'ended' }));
      on(v, 'error', () => failed(videoFailure(v, loaded, guessed)));

      if (start) {
        const r = (run = start({ v, stream, side, on, state, emit, report, failed, done: () => done }));
        range = r.range;
        teardown = r.teardown;
        cur = { ...r, stop, side };
        if (done) r.teardown(); // it failed while starting, before its teardown was known
      } else {
        const vt = v as HTMLVideoElement & {
          audioTracks?: ArrayLike<{ id: string; label: string; language: string; kind: string; enabled: boolean }> &
            EventTarget;
        };
        let listed = false;
        const tracks = () => {
          listed = true;
          const audio: Track[] = [],
            text: Track[] = [];
          let audioId: string | undefined,
            textId: string | null = null;
          const at = vt.audioTracks;
          if (at)
            for (let i = 0; i < at.length; i++) {
              const t = at[i]!;
              audio.push(mediaTrack(t, i));
              if (t.enabled) audioId = String(i);
            }
          for (let i = 0; i < v.textTracks.length; i++) {
            const t = v.textTracks[i]!;
            if (side.owns(t)) continue;
            text.push(mediaTrack(t, i));
            if (t.mode !== 'disabled' && String(i) !== lines.second) textId = String(i);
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
        // A sidecar's own addtrack brings nothing new once a list was sent: every list names them all (side.list).
        on(v.textTracks, 'addtrack', (e) => {
          const t = (e as TrackEvent).track;
          if (!(listed && t && side.owns(t))) tracks();
        });
        // A live stream in the device's own player (Safari's HLS, a TV's pipeline): its seekable window, if it has one.
        range = () => {
          const sk = v.seekable;
          return sk.length ? liveWindow(sk.start(0), sk.end(sk.length - 1), v.currentTime) : { back: 0, ahead: 0 };
        };
        cur = {
          stop,
          side,
          seek: (t) => {
            v.currentTime = t;
          },
          audio: (id) => {
            const at = vt.audioTracks;
            if (at) for (let i = 0; i < at.length; i++) at[i]!.enabled = String(i) === id;
            tracks();
          },
          // Both lines are text tracks shown at once (read by draw, drawn by the page).
          text: (id, second) => {
            lines.second = second;
            side.select(id, second);
            for (let i = 0; i < v.textTracks.length; i++) {
              const t = v.textTracks[i]!;
              if (!side.owns(t)) t.mode = String(i) === id || String(i) === second ? 'hidden' : 'disabled';
            }
            tracks();
          },
        };
        on(v, 'loadedmetadata', tracks);
        on(v, 'canplay', tracks); // VIDAA's guide lists no addtrack or change events on its track lists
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
    support,
    open,
    pip,
    close() {
      const c = cur ?? held;
      cur = undefined;
      // Asked of the element the stream ran on, attached or not.
      held = c && !c.stop() ? c : undefined;
      draw();
      return Promise.resolve(!held);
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
      lines.first = id;
      cur?.text(id, lines.second);
      cues?.apply();
      draw();
    },
    selectText2: (id) => {
      lines.second = id;
      cur?.text(lines.first, id);
      cues?.apply();
      draw();
    },
    volume: volumeControl ? volume : undefined,
    controls,
    adjust(a: Adjustments) {
      if (!cur || !video) return;
      video.playbackRate = a.speed;
      cues?.setDelay(a.textDelay);
    },
    style(s: SubtitleStyle) {
      look = s;
      onLines?.(drawn, look);
    },
    /** Who draws the lines (captions.ts): every change, and the look with them. */
    subtitles(h: ((l: Lines, look: SubtitleStyle) => void) | undefined) {
      onLines = h;
      if (h) h(drawn, look);
    },
  };
}
