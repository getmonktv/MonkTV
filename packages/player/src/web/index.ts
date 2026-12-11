import { platform } from '@monktv/platform';
import { createElement, useCallback } from 'react';
import { createPlayback } from '../gate';
import type { Pip, Playback, TrailerProps, VideoSurfaceProps } from '../types';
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
 *  `left` and `right` (CSS sizes replaced elements that way), a box stretches. */
export function VideoSurface({ style, fit }: VideoSurfaceProps) {
  const ref = useCallback((el: HTMLVideoElement | null) => engine.attach(el), []);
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
  return createElement('div', { style: { overflow: 'hidden', ...flat(style) } }, video);
}
/** Not a page in a browser: see browser.ts. */
export const browser: boolean = false;
