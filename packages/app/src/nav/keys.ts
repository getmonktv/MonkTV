// Screen keys. Handlers run before norigin, newest first: an overlay that mounts later sees Back before its screen, and
// a screen sees it before the shell's Back ladder (registered first, at startup). The platform keeps handlers inside
// the overlay layer before the screen's, whenever the screen registered its own (a screen that loads after its overlay
// opened, a handler that turns on later): a screen never takes a key from an open overlay.
import { createContext, useContext, useEffect, useRef } from 'react';
import { platform } from '../platform';
import type { KeyEvent } from '@monktv/platform/types';

type Handler = (e: KeyEvent) => boolean | 'focus' | void;

/** True inside the overlay layer (ui/Layer.tsx provides it). */
export const LayerContext = createContext(false);
/** True inside an overlay that is leaving (its short exit, ui/Layer.tsx): it takes no key and no focus. */
export const LeavingContext = createContext(false);

/** Adds a handler of a screen, or of the layer (`inLayer`), which the platform keeps ahead of every screen's. Returns
 *  an unsubscribe. */
export function addKeyHandler(h: Handler, inLayer: boolean): () => void {
  return platform.onKey(h, inLayer ? { layer: true } : undefined);
}

/** A ref that always holds `value` from the latest render, for callbacks that must not change identity. */
export function useLatest<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

/** Every key event while mounted and `enabled`. Return true to consume it; 'focus' gives it to the focus system at once,
 *  so no older handler sees it (a modal overlay). The latest handler is always used. */
export function useKey(handler: Handler, enabled = true): void {
  const latest = useLatest(handler);
  const inLayer = useContext(LayerContext);
  const leaving = useContext(LeavingContext);
  const on = enabled && !leaving;
  useEffect(() => (on ? addKeyHandler((e) => latest.current(e), inLayer) : undefined), [on, inLayer]);
}

/** Back while mounted and `enabled`: `handler` runs on the press (not its repeats) and Back goes no further, unless the
 *  handler returns false. */
export function useBack(handler: () => boolean | void, enabled = true): void {
  useKey((e) => {
    if (e.key !== 'back') return false;
    if (e.type !== 'down' || e.repeat) return true;
    return handler() !== false;
  }, enabled);
}
