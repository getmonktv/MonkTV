// The desktop app (apps/desktop): libmpv in the Qt shell, drawn under the page, through the shared mpv driver (../mpv.ts)
// and the native engine (one view per source, the next mounted only after the previous one confirmed its close). The
// page reaches the shell's one player over Qt WebChannel (`window.__monktvShell`, injected by the shell).
import { platform } from '@monktv/platform';
import { createElement, Fragment, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { createPlayback } from '../gate';
import { mpvVideo, type MpvProps, type MpvRef } from '../mpv';
import { createNativeEngine } from '../native/engine';
import type { TrailerProps, VideoSurfaceProps } from '../types';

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
  stopped: Signal<(id: number, ok: boolean) => void>;
}
const shell: Promise<Shell | undefined> =
  (typeof window !== 'undefined' && (window as { __monktvShell?: Promise<Shell> }).__monktvShell) ||
  Promise.resolve(undefined);

/** React Native styles (objects, nested arrays, falsy entries) as one DOM style. */
const flat = (s: unknown, out: Record<string, unknown> = {}): Record<string, unknown> => {
  if (Array.isArray(s)) s.forEach((x) => flat(x, out));
  else if (s && typeof s === 'object') Object.assign(out, s);
  return out;
};
/** The box's own style, see-through: mpv's picture under the page shows there. */
const clear = (s: unknown): Record<string, unknown> => {
  const { backgroundColor: _b, opacity: _o, ...rest } = flat(s);
  return rest;
};
const hidden = (s: Record<string, unknown>): boolean => s.opacity === 0 || (s.width === 1 && s.height === 1);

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

const video = mpvVideo(MpvView);
const { engine, VideoSurface: Picture } = createNativeEngine(video);
export const support = video.support;
export const controls = video.controls;
// No tab slot: the shell is one window with one player.
export const playback = createPlayback(engine, platform);

/** The picture is under the page: the app leaves its background to the VideoSurface. */
export const underPage: boolean = true;

/** Under everything: the app's ink everywhere but the picture's box, where the page is see-through. */
export function VideoSurface(p: VideoSurfaceProps) {
  const s = flat(p.style);
  const ink = p.ink ?? '#000';
  const shown = !hidden(s);
  const layer = {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
    pointerEvents: 'none',
    ...(shown ? {} : { backgroundColor: ink }),
  };
  return createElement(
    Fragment,
    null,
    createElement(
      'div',
      { style: layer },
      shown ? createElement('div', { style: { ...clear(s), boxShadow: `0 0 0 100000px ${ink}` } }) : null,
    ),
    createElement(Picture, p),
  );
}

/** No trailers: YouTube refuses an app page (file://), as on the TVs. */
export const Trailer = (_p: TrailerProps): null => null;
export const trailers: boolean = false;
/** Not a page in a browser: see browser.ts. */
export const browser: boolean = false;
