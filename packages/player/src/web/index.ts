import { platform } from '@monktv/platform';
import { createElement, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPlayback } from '../gate';
import { NO_LINES } from '../subtitles';
import { DEFAULT_SUBTITLE_STYLE, type Pip, type Playback, type TrailerProps, type VideoSurfaceProps } from '../types';
import { Captions } from './captions';
import { extra } from '#web-extra';
import { createWebEngine } from './engine';
import { createSlot, fallbackHolder, idbHolder, storageHolder, webChannel } from './slot';

export * from '../types';

/** The build's add-on and what its device's own player is known to take (package.json's `imports`: webos.ts,
 *  vidaa.ts, else mse.ts). */
const engine = createWebEngine(extra);
export const { support, controls } = engine;
const idb = ((): IDBFactory | undefined => {
  try {
    return typeof indexedDB === 'undefined' ? undefined : indexedDB;
  } catch {
    return undefined;
  }
})();
const local = storageHolder(() => window.localStorage);
const slot = createSlot(
  webChannel,
  typeof window === 'undefined' ? undefined : idb ? fallbackHolder(idbHolder(idb), local) : local,
);
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => slot.release());

export const playback: Playback = createPlayback(engine, platform, slot);

/** webOS shows no trailers: it runs from file://, which YouTube refuses, and its pages cannot reach YouTube's
 *  streams (CORS): no driver in its bundle. The web and VIDAA entry (browser.ts) has its own. */
export const Trailer = (_p: TrailerProps): null => null;
export const trailers: boolean = false;
export const underPage: boolean = false;
/** Not on webOS (no API in its engines; a TV floats nothing). The web and VIDAA entry has its own. */
export const pip: Pip = false;

/** React Native styles (objects, nested arrays, falsy entries) as one DOM style. */
const flat = (s: unknown, out: Record<string, unknown> = {}): Record<string, unknown> => {
  if (Array.isArray(s)) s.forEach((x) => flat(x, out));
  else if (s && typeof s === 'object') Object.assign(out, s);
  return out;
};

/** The style goes on a box and the video fills it: an absolutely placed <video> keeps its intrinsic size between
 *  `left` and `right` (CSS sizes replaced elements that way), a box stretches. The subtitle lines are drawn over it. */
export function VideoSurface({ style, fit }: VideoSurfaceProps) {
  const el = useRef<HTMLVideoElement | null>(null);
  const ref = useCallback((v: HTMLVideoElement | null) => {
    el.current = v;
    engine.attach(v);
  }, []);
  const [sub, setSub] = useState({ lines: NO_LINES, look: DEFAULT_SUBTITLE_STYLE });
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [natural, setNatural] = useState<{ width: number; height: number }>();
  useEffect(() => {
    engine.subtitles((lines, look) => setSub({ lines, look }));
    const v = el.current;
    const size = () => v?.videoWidth && setNatural({ width: v.videoWidth, height: v.videoHeight });
    v?.addEventListener('resize', size);
    return () => {
      engine.subtitles(undefined);
      v?.removeEventListener('resize', size);
    };
  }, []);
  useLayoutEffect(() => {
    const measure = () => {
      const v = el.current;
      if (v && (v.clientWidth !== box.width || v.clientHeight !== box.height))
        setBox({ width: v.clientWidth, height: v.clientHeight });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  });
  const video = createElement('video', {
    ref,
    playsInline: true,
    style: {
      display: 'block',
      width: '100%',
      height: '100%',
      backgroundColor: 'transparent',
      objectFit: fit ?? 'contain', // contain, cover and fill are CSS's own
    },
  });
  return createElement(
    'div',
    { style: { overflow: 'hidden', position: 'relative', ...flat(style) } },
    video,
    createElement(Captions, { lines: sub.lines, look: sub.look, box, fit: fit ?? 'contain', natural }),
  );
}
/** Not a page in a browser: see browser.ts. */
export const browser: boolean = false;
