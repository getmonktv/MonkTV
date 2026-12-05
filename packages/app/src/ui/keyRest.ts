// Key rest: 120 ms without a key. Every key press ends the rest, so images, the billboard and anything that loads on
// focus wait for it: a held key (or a quick run of presses) never queues requests or decodes, however slowly a device
// handles each press.
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { platform } from '../platform';
import { motion } from './theme';

/** `held`: a key came before the rest after the one before (a held key or a quick run): scrolls snap instead of
 *  gliding, so the focus never waits for a glide. */
export const keyRest = createStore<{ resting: boolean; keys: boolean; held: boolean }>(() => ({
  resting: true,
  keys: false,
  held: false,
}));

let timer: ReturnType<typeof setTimeout> | undefined;
let due = 0;

function wait(ms: number): void {
  if (timer !== undefined) clearTimeout(timer);
  due = Date.now() + ms;
  timer = setTimeout(() => {
    timer = undefined;
    // A late timer means the app was busy, and a held key's next repeat may be waiting behind that work: rest is only
    // a quiet time in which the app could have seen a key.
    if (Date.now() - due > LATE_MS) wait(motion.imageRestMs / 2);
    else keyRest.setState({ resting: true, held: false });
  }, ms);
}
const LATE_MS = 20;

function notePress(): void {
  const s = keyRest.getState();
  if (!s.resting && !s.held) keyRest.setState({ held: true });
  else if (!s.keys || s.resting) keyRest.setState({ keys: true, resting: false });
  wait(motion.imageRestMs);
}

let started = false;
/** Watches every key, held repeats included, whoever takes it. Once per app. */
export function startKeyRest(): void {
  if (started) return;
  started = true;
  platform.watchKeys((e) => {
    if (e.type === 'down') notePress();
  });
}

/** Runs `fn` now while the keys rest (always on touch and mouse: they never end the rest), else once at the next rest.
 *  Returns a cancel. */
export function atRest(fn: () => void): () => void {
  if (keyRest.getState().resting) {
    fn();
    return () => undefined;
  }
  const off = keyRest.subscribe((s) => {
    if (!s.resting) return;
    off();
    fn();
  });
  return off;
}

/** Whether a focus move may scroll its page or list to it: on a TV, or once a key was used. A finger or a mouse scrolls
 *  by itself; a focus set by code there (the one restored when a sheet closes, a list that grows) must never move it. */
export function focusScrolls(): boolean {
  return platform.isTV || keyRest.getState().keys;
}

/** Whether to draw the focus: always on a TV, elsewhere once a key was used (touch and mouse never see a ring). */
export function useShowFocus(): boolean {
  const keys = useStore(keyRest, (s) => s.keys);
  return keys || platform.isTV;
}
