// The held-key detector. A key repeat (the platform's own flag) is held; so are presses closer than 125 ms (remotes that
// send no repeat flag). 120 ms without a key is rest. Images, the billboard and anything that loads on focus wait for
// rest, so a held key never queues requests or decodes, however slowly a device handles each press.
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { platform } from '../platform';
import { motion } from './theme';

export const keyRest = createStore<{ resting: boolean; keys: boolean }>(() => ({ resting: true, keys: false }));

let last = -Infinity;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Records a key press at `now` (ms); `repeat`: the platform says the key is held. */
export function notePress(repeat = false, now: number = Date.now()): void {
  const fast = repeat || now - last < motion.heldMs;
  last = now;
  if (!keyRest.getState().keys) keyRest.setState({ keys: true });
  if (fast && keyRest.getState().resting) keyRest.setState({ resting: false });
  if (timer !== undefined) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = undefined;
    if (!keyRest.getState().resting) keyRest.setState({ resting: true });
  }, motion.imageRestMs);
}

let started = false;
/** Watches every key that reaches the app (never consumes one). Once per app. */
export function startKeyRest(): void {
  if (started) return;
  started = true;
  platform.onKey((e) => {
    if (e.type === 'down') notePress(e.repeat);
    return false;
  });
}

/** Whether to draw the focus: always on a TV, elsewhere once a key was used (touch and mouse never see a ring). */
export function useShowFocus(): boolean {
  const keys = useStore(keyRest, (s) => s.keys);
  return keys || platform.isTV;
}

/** False while a key is held. */
export function useResting(): boolean {
  return useStore(keyRest, (s) => s.resting);
}
