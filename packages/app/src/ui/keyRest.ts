// Key rest: 120 ms without a key. Every key press ends the rest, so images, the billboard and anything that loads on
// focus wait for it: a held key (or a quick run of presses) never queues requests or decodes, however slowly a device
// handles each press.
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { useLatest } from '../nav';
import { platform } from '../platform';
import { motion } from './theme';

/** `held`: a key came before the rest after the one before (a held key or a quick run): scrolls snap instead of
 *  gliding, so the focus never waits for a glide. */
export const keyRest = createStore<{ resting: boolean; keys: boolean; held: boolean; pointer: boolean }>(() => ({
  resting: true,
  keys: false,
  held: false,
  /** A TV's pointer shows (LG's Magic Remote, a mouse): hover moves the focus and nothing scrolls by itself. */
  pointer: false,
}));

/** A TV's pointer is shown, so what it hovers takes the focus. */
export const pointerMoves = (): boolean => platform.isTV && keyRest.getState().pointer;

/** The focus key of the control under a TV's pointer, if any. */
let under: string | undefined;
/** It came under the pointer since the pointer's last move. */
let fresh = false;
let take: (key: string) => void = () => undefined;
/** `f` gives the focus to the control the pointer moved onto. */
export function onPointerTakes(f: (key: string) => void): void {
  take = f;
}
/** The pointer is over the control with `key`: its next move takes the focus there. The browser reports what is under
 *  the pointer before each move, and also when the page changes under a still one, which is no wish of the user's. */
export function pointerOver(key: string | undefined): void {
  under = key;
  fresh = key !== undefined;
}
/** The pointer left the control with `key`. */
export function pointerLeft(key: string): void {
  if (under === key) under = undefined;
}
/** Whether OK while a TV's pointer shows goes to the focused control: only when the pointer is on it. A Magic Remote's
 *  OK sends the key and, over what the pointer is on, a click (LG's own toolkit keeps the pointer mode on that key and
 *  focuses what the pointer hovers); over nothing focusable (empty space, a row's arrow) the key must press nothing. */
export function okGoesToFocus(focused: string | undefined): boolean {
  return !keyRest.getState().pointer || (under !== undefined && under === focused);
}

let moves = 0;
/** How many times the user could have moved the focus (a key, a TV pointer's hover): a focus that changed without one
 *  was moved by code, such as norigin giving a removed element's focus to the screen's first child. */
export const userMoves = (): number => moves;
/** A TV pointer hovered something: it takes the focus there. */
export const noteHover = (): void => void moves++;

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

function notePress(key: string): void {
  moves++;
  // A key hides a TV's pointer (webOS does so itself): the remote's focus model again. Not OK: on a Magic Remote it is
  // the pointer's click too.
  if (key !== 'ok' && keyRest.getState().pointer) keyRest.setState({ pointer: false });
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
    if (e.type === 'down') notePress(e.key);
  });
  platform.watchPointer?.((visible) => {
    const was = keyRest.getState().pointer;
    if (was !== visible) keyRest.setState({ pointer: visible });
    if (!visible || under === undefined || (was && !fresh)) return;
    fresh = false;
    take(under);
  });
  // A mouse or a finger in a browser or on the desktop: no ring until the next key (`:focus-visible`).
  platform.watchPointerPress?.(() => {
    if (keyRest.getState().keys) keyRest.setState({ keys: false });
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

/** `atRest` for a component: each call replaces the pending one, a call without `fn` only cancels it, and unmount
 *  cancels it. */
export function useAtRest(): (fn?: () => void) => void {
  const cancel = useRef<() => void>(() => undefined);
  useEffect(() => () => cancel.current(), []);
  return useCallback((fn?: () => void) => {
    cancel.current();
    cancel.current = fn ? atRest(fn) : () => undefined;
  }, []);
}

/** A rail's choice: `later` applies the focused entry once the focus rests on it (motion.railRestMs), `now` (OK) at
 *  once; each drops the one still waiting. */
export function useRailRest<T>(apply: (id: T) => void): { later(id: T): void; now(id: T): void } {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const fn = useLatest(apply);
  useEffect(() => () => clearTimeout(timer.current), []);
  return useMemo(
    () => ({
      later(id) {
        clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          timer.current = undefined;
          fn.current(id);
        }, motion.railRestMs);
      },
      now(id) {
        clearTimeout(timer.current);
        timer.current = undefined;
        fn.current(id);
      },
    }),
    [],
  );
}

type Idle = (cb: () => void, o?: { timeout: number }) => number;
const ric = (globalThis as { requestIdleCallback?: Idle }).requestIdleCallback;
const cic = (globalThis as { cancelIdleCallback?: (h: number) => void }).cancelIdleCallback;
/** Runs `fn` once the app is idle (at most `timeoutMs` later); after `fallbackMs` where there is no idle callback
 *  (Safari, older TV engines). Returns a cancel. */
export function whenIdle(fn: () => void, timeoutMs: number, fallbackMs: number): () => void {
  if (ric && cic) {
    const h = ric(fn, { timeout: timeoutMs });
    return () => cic(h);
  }
  const t = setTimeout(fn, fallbackMs);
  return () => clearTimeout(t);
}

/** Whether a focus move may scroll its page or list to it: on a TV, or once a key was used. A finger or a mouse scrolls
 *  by itself; a focus set by code there (the one restored when a sheet closes, a list that grows) must never move it. */
export function focusScrolls(): boolean {
  const s = keyRest.getState();
  // A TV's pointer moves the focus by hovering: the page stays under it.
  return !s.pointer && (platform.isTV || s.keys);
}

/** Whether to draw the focus: always on a TV, elsewhere once a key was used (touch and mouse never see a ring). */
export function useShowFocus(): boolean {
  const keys = useStore(keyRest, (s) => s.keys);
  return keys || platform.isTV;
}
