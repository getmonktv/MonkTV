// The desktop app (apps/desktop): libmpv in the Qt shell, drawn under the page, through the shared mpv driver (../mpv.ts)
// and the native engine (one view per source, the next mounted only after the previous one confirmed its close). The
// page reaches the shell's one player and its window over Qt WebChannel (`window.__monktvShell`, injected by the shell).
// Picture in picture is the window itself turned small and always on top: the same player, the same stream.
import { platform } from '@monktv/platform';
import { createElement, Fragment, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { createPlayback, type EnginePip, type SystemNow } from '../gate';
import { systemControls } from '../native/pip';
import { mpvVideo, type MpvProps, type MpvRef } from '../mpv';
import { createNativeEngine } from '../native/engine';
import type {
  DownloadEvent,
  DownloadJob,
  Downloads,
  Pip,
  TrailerProps,
  VideoSurfaceProps,
  YouTubeStream,
} from '../types';
import { clear, flat, hidden, InkLayer } from '../under';

export * from '../types';

interface Signal<F> {
  connect(f: F): void;
  disconnect(f: F): void;
}
/** apps/desktop/src/Player.h. */
interface Shell {
  open(id: number, source: MpvProps['source'], paused: boolean, volume: number, fit: string): void;
  stop(id: number): void;
  setPaused(paused: boolean): void;
  setVolume(volume: number): void;
  setFit(fit: string): void;
  seek(seconds: number): void;
  select(type: string, id: string): void;
  option(name: string, value: string): void;
  addSubtitle(text: string, name: string, title: string, lang: string): void;
  place(x: number, y: number, width: number, height: number): void;
  state: Signal<(id: number, state: string) => void>;
  failure: Signal<(id: number, kind: string, status: number) => void>;
  time: Signal<(id: number, seconds: number) => void>;
  duration: Signal<(id: number, seconds: number) => void>;
  tracks: Signal<(id: number, json: string) => void>;
  text: Signal<(id: number, line: number, text: string) => void>;
  cache: Signal<(id: number, json: string) => void>;
  stopped: Signal<(id: number, ok: boolean) => void>;
}
/** apps/desktop/src/Frame.h: the window. */
interface Frame {
  /** The window is the small one. */
  readonly pip: boolean;
  pipChanged: Signal<() => void>;
  /** Not minimized or hidden. */
  readonly shown: boolean;
  shownChanged: Signal<() => void>;
  setPip(on: boolean): void;
  move(): void;
  resize(): void;
  /** What plays, for the system's media controls (macOS: Now Playing and the media keys). */
  nowPlaying(now: SystemNow): void;
  /** A press on those controls (gate.ts SystemCommand). */
  command: Signal<(kind: string, by: number) => void>;
}
/** apps/desktop/src/Downloads.h: an answer comes through the last argument (Qt WebChannel). */
interface Files {
  start(job: DownloadJob): void;
  stop(answer: (closed: boolean) => void): void;
  files(answer: (list: Awaited<ReturnType<Downloads['files']>>) => void): void;
  remove(ids: readonly string[], answer: () => void): void;
  url(id: string, answer: (url: string) => void): void;
  free(answer: (bytes: number) => void): void;
  event: Signal<(e: DownloadEvent) => void>;
}
interface Objects {
  mpv: Shell;
  frame: Frame;
  downloads: Files;
}
const objects: Promise<Objects | undefined> =
  (typeof window !== 'undefined' && (window as { __monktvShell?: Promise<Objects> }).__monktvShell) ||
  Promise.resolve(undefined);
const shell = objects.then((o) => o?.mpv);
const frame = objects.then((o) => o?.frame);
/** Asks the shell; `otherwise` without one. */
const ask = <T>(otherwise: T, f: (files: Files, answer: (v: T) => void) => void): Promise<T> =>
  objects.then((o) => (o ? new Promise<T>((resolve) => f(o.downloads, resolve)) : otherwise));
export const downloads: Downloads | undefined = {
  start: (job) => objects.then((o) => o?.downloads.start(job)),
  stop: () => ask(true, (d, answer) => d.stop(answer)),
  files: () => ask<Awaited<ReturnType<Downloads['files']>>>([], (d, answer) => d.files(answer)),
  remove: (ids) => ask<void>(undefined, (d, answer) => d.remove(ids, () => answer())),
  async url(id) {
    const url = await ask('', (d, answer) => d.url(id, answer));
    if (!url) throw new Error('not whole');
    return url;
  },
  free: () => ask<number | undefined>(undefined, (d, answer) => d.free(answer)),
  watch(h) {
    let off = (): void => undefined;
    let on = true;
    void objects.then((o) => {
      if (!o || !on) return;
      o.downloads.event.connect(h);
      off = () => o.downloads.event.disconnect(h);
    });
    return () => {
      on = false;
      off();
    };
  },
};

let views = 0;

/** One source: opened in the shell at mount, never changed; stop() closes it. */
function MpvView(p: MpvProps) {
  const box = useRef<HTMLDivElement>(null);
  const me = useRef({ id: ++views, shell: undefined as Shell | undefined, off: [] as Array<() => void> }).current;
  const stops = useRef<Array<(ok: boolean) => void>>([]);
  const ev = useRef(p);
  ev.current = p;
  const call = (f: (s: Shell) => void): Promise<void> => shell.then((s) => (s ? f(s) : undefined));
  useImperativeHandle(p.ref, (): MpvRef => ({
    setPaused: (v) => call((s) => s.setPaused(v)),
    seek: (t) => call((s) => s.seek(t)),
    select: (type, id) => call((s) => s.select(type, id)),
    addSubtitle: (text, name, title, lang) => call((s) => s.addSubtitle(text, name, title, lang)),
    option: (name, value) => call((s) => s.option(name, value)),
    stop: () =>
      shell.then((s) => {
        if (!s) return true;
        return new Promise<boolean>((resolve) => {
          stops.current.push(resolve);
          s.stop(me.id);
        });
      }),
  }));
  useEffect(() => {
    let gone = false;
    void shell.then((s) => {
      if (gone) return;
      if (!s) {
        ev.current.onFailure({ nativeEvent: { kind: 'player' } });
        return;
      }
      me.shell = s;
      const on = <F extends (id: number, ...a: never[]) => void>(sig: Signal<F>, f: F) => {
        sig.connect(f);
        me.off.push(() => sig.disconnect(f));
      };
      const mine = (id: number) => id === me.id;
      on(s.state, (id, state) => mine(id) && ev.current.onState({ nativeEvent: { state } }));
      on(
        s.failure,
        (id, kind, status) => mine(id) && ev.current.onFailure({ nativeEvent: status ? { kind, status } : { kind } }),
      );
      on(s.time, (id, seconds) => mine(id) && ev.current.onTime({ nativeEvent: { seconds } }));
      on(s.duration, (id, seconds) => mine(id) && ev.current.onDuration({ nativeEvent: { seconds } }));
      on(s.tracks, (id, json) => mine(id) && ev.current.onTracks({ nativeEvent: { json } }));
      on(s.text, (id, line, text) => mine(id) && ev.current.onText({ nativeEvent: { line, text } }));
      on(s.cache, (id, json) => mine(id) && ev.current.onCache?.({ nativeEvent: { json } }));
      on(s.stopped, (id, ok) => {
        if (!mine(id)) return;
        const all = stops.current;
        stops.current = [];
        all.forEach((r) => r(ok));
      });
      const p0 = ev.current;
      s.open(me.id, p0.source, p0.paused, p0.volume, p0.fit);
    });
    return () => {
      gone = true;
      me.off.forEach((f) => f());
      me.off = [];
    };
  }, []);
  useEffect(() => void me.shell?.setPaused(p.paused), [p.paused]);
  useEffect(() => void me.shell?.setVolume(p.volume), [p.volume]);
  useEffect(() => void me.shell?.setFit(p.fit), [p.fit]);
  // The shell draws the picture where this box is: after every render, on a resize, and nothing once it is gone.
  useLayoutEffect(() => {
    const place = (): void => {
      const el = box.current;
      const r = el?.getBoundingClientRect();
      void call((s) => (r && !hidden(flat(p.style)) ? s.place(r.left, r.top, r.width, r.height) : s.place(0, 0, 0, 0)));
    };
    place();
    const ro = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(place);
    if (box.current) ro?.observe(box.current);
    window.addEventListener('resize', place);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', place);
    };
  });
  useEffect(() => () => void call((s) => s.place(0, 0, 0, 0)), []);
  return createElement('div', { ref: box, style: { ...clear(p.style), pointerEvents: 'none' } });
}

/** The small window floats only while it is on screen: minimized, the page is hidden and nothing floats. */
let small = false;
/** The answer a request waits for: a newer request settles it. */
let settle: (() => void) | undefined;
const floating: EnginePip = {
  set: (on) =>
    frame.then((f) => {
      if (!f) return false;
      settle?.();
      // Always sent: the shell follows the newest request, also one that reverses another still under way.
      f.setPip(on);
      if (f.pip === on) return f.pip;
      return new Promise<boolean>((resolve) => {
        const done = () => {
          f.pipChanged.disconnect(done);
          if (settle === done) settle = undefined;
          resolve(f.pip);
        };
        settle = done;
        f.pipChanged.connect(done);
      });
    }),
  floating: () => small,
  watch(h) {
    void frame.then((f) => {
      if (!f) return;
      const update = () => h((small = f.pip && f.shown));
      small = f.pip && f.shown;
      f.pipChanged.connect(update);
      f.shownChanged.connect(update);
    });
  },
};

/** The system's media controls and the media keys (Frame.h nowPlaying). */
const system = systemControls(
  (now) => void frame.then((f) => f?.nowPlaying(now)),
  (press) => void frame.then((f) => f?.command.connect((kind, by) => press({ kind, by }))),
);

const video = mpvVideo(MpvView);
const { engine, VideoSurface: Picture } = createNativeEngine(video);
export const support = video.support;
export const controls = video.controls;
// No tab slot: the shell is one window with one player.
export const playback = createPlayback({ ...engine, pip: floating, system }, platform);
/** The window turns small, without its frame, above every other app's (Frame.h). */
export const pip: Pip = {
  move: () => void frame.then((f) => f?.move()),
  resize: () => void frame.then((f) => f?.resize()),
};

/** The picture is under the page: the app leaves its background to the VideoSurface. */
export const underPage: boolean = true;

/** Under everything: the app's ink everywhere but the picture's box, where the page is see-through. */
export function VideoSurface(p: VideoSurfaceProps) {
  const style = flat(p.style);
  // The ink is the layer's: on the picture's own views (mpv.ts wraps it with the captions) it would cover the picture.
  const { backgroundColor: _ink, ...picture } = style;
  return createElement(
    Fragment,
    null,
    createElement(InkLayer, { style, ink: p.ink ?? '#000' }),
    createElement(Picture, { ...p, style: picture }),
  );
}

/** No trailers: YouTube refuses an app page (file://), as on the TVs. */
export const Trailer = (_p: TrailerProps): null => null;
export const trailers: boolean = false;
/** The shell's Qt and the mpv and FFmpeg each desktop build bundles (apps/desktop/scripts/app.sh, desktop.yml):
 *  Homebrew's on macOS, Ubuntu's on Linux (both GPL builds), shinchiro's mpv and BtbN's LGPL FFmpeg on Windows. */
const os = /Windows/.test(navigator.userAgent) ? 'windows' : /Macintosh/.test(navigator.userAgent) ? 'mac' : 'linux';
export const licences: readonly string[] = [
  'Qt: GNU LGPL 3.0',
  'mpv: GNU GPL 2.0 or later',
  os === 'windows'
    ? 'FFmpeg: GNU LGPL 2.1 or later'
    : os === 'mac'
      ? 'FFmpeg: GNU GPL 3.0 or later'
      : 'FFmpeg: GNU GPL 2.0 or later',
];
/** No YouTube streams here (docs/platforms.md › YouTube): add-ons' YouTube rows are not listed. */
export const youtube: YouTubeStream | undefined = undefined;
/** Not a page in a browser: see browser.ts. */
export const browser: boolean = false;
