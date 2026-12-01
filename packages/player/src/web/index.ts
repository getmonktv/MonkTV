import { platform } from '@monktv/platform';
import { createElement, useCallback } from 'react';
import { createPlayback } from '../gate';
import type { Playback, VideoSurfaceProps } from '../types';
import { createWebEngine, support } from './engine';
import { createSlot, fallbackHolder, idbHolder, storageHolder, webChannel } from './slot';

export * from '../types';
export { support };

const engine = createWebEngine();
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
      objectFit: fit ?? 'contain',
    },
  });
  return createElement('div', { style: { overflow: 'hidden', ...flat(style) } }, video);
}
