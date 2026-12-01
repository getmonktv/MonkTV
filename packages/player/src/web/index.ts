import { platform } from '@monktv/platform';
import { createElement, useCallback } from 'react';
import { createPlayback } from '../gate';
import type { Playback, VideoSurfaceProps } from '../types';
import { createWebEngine, support } from './engine';
import { createSlot, idbHolder, webChannel } from './slot';

export * from '../types';
export { support };

const engine = createWebEngine();
const idb = ((): IDBFactory | undefined => { try { return typeof indexedDB === 'undefined' ? undefined : indexedDB; } catch { return undefined; } })();
const slot = createSlot(webChannel, idb && idbHolder(idb));
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => slot.release());

export const playback: Playback = createPlayback(engine, platform, slot);

/** React Native styles (objects, nested arrays, falsy entries) as one DOM style. */
const flat = (s: unknown, out: Record<string, unknown> = {}): Record<string, unknown> => {
  if (Array.isArray(s)) s.forEach((x) => flat(x, out));
  else if (s && typeof s === 'object') Object.assign(out, s);
  return out;
};

export function VideoSurface({ style, fit }: VideoSurfaceProps) {
  const ref = useCallback((el: HTMLVideoElement | null) => engine.attach(el), []);
  return createElement('video', { ref, playsInline: true, style: { display: 'block', backgroundColor: '#000', objectFit: fit ?? 'contain', ...flat(style) } });
}
