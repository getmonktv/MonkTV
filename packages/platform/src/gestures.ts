// The player's touch gestures (phones, tablets, touch browsers): taps, double taps, a held finger and vertical slides on
// one view. Only touch builds import this file: Tizen, webOS and native TV builds carry none of it.
import { useEffect, useMemo, useRef } from 'react';
import { PanResponder } from 'react-native';
import type { GestureOptions } from './types';

/** A second tap within this many ms is a double tap; a single tap waits as long. */
export const DOUBLE_TAP_MS = 300;
/** A finger resting this long without moving holds. */
export const HOLD_MS = 500;
/** Moving farther than this (px) is a drag, not a tap or a hold. */
const SLOP = 10;

/** The recognizer without React or a renderer (tests drive it). x, y: px on the screen; dx, dy: px from the start. */
export function createGestures(get: () => GestureOptions) {
  let x0 = 0;
  let moved = false;
  let held: boolean | undefined; // undefined: not held; false: the hold was refused
  let sliding = false;
  let lastTap = 0;
  let streak = false;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let tapTimer: ReturnType<typeof setTimeout> | undefined;
  const clearHold = (): void => {
    if (holdTimer !== undefined) clearTimeout(holdTimer);
    holdTimer = undefined;
  };
  const end = (): void => {
    clearHold();
    if (held) get().onHoldEnd();
    else if (sliding) get().onSlideEnd();
  };
  return {
    down(x: number): void {
      x0 = x;
      moved = sliding = false;
      held = undefined;
      clearHold();
      holdTimer = setTimeout(() => {
        holdTimer = undefined;
        held = get().onHold();
      }, HOLD_MS);
    },
    move(dx: number, dy: number): void {
      // A held finger stays held; a refused hold is no hold, so the finger can still slide.
      if (held || moved) {
        if (sliding) get().onSlide(-dy / Math.max(1, get().height));
        return;
      }
      if (Math.abs(dx) <= SLOP && Math.abs(dy) <= SLOP) return;
      moved = true;
      clearHold();
      if (Math.abs(dy) > Math.abs(dx)) {
        sliding = get().onSlideStart(x0 < get().width / 2 ? 'left' : 'right');
        if (sliding) get().onSlide(-dy / Math.max(1, get().height));
      }
    },
    up(): void {
      const tap = !moved && held === undefined;
      end();
      if (!tap) return;
      const now = Date.now();
      const quick = now - lastTap < DOUBLE_TAP_MS;
      lastTap = now;
      if (tapTimer !== undefined) clearTimeout(tapTimer);
      tapTimer = undefined;
      if (quick || streak) {
        // The second tap, and each quick one after it (a streak ends after a pause of DOUBLE_TAP_MS).
        streak = true;
        get().onDoubleTap(Math.min(1, Math.max(0, x0 / Math.max(1, get().width))));
        tapTimer = setTimeout(() => {
          tapTimer = undefined;
          streak = false;
        }, DOUBLE_TAP_MS);
        return;
      }
      tapTimer = setTimeout(() => {
        tapTimer = undefined;
        get().onTap();
      }, DOUBLE_TAP_MS);
    },
    /** The system took the touch: no tap. */
    cancel(): void {
      moved = true;
      end();
      held = undefined;
      sliding = false;
    },
    dispose(): void {
      clearHold();
      if (tapTimer !== undefined) clearTimeout(tapTimer);
      tapTimer = undefined;
    },
  };
}

/** Hook: the handlers to spread on the view that takes the gestures (a full-screen layer under the controls). */
export function useGestures(o: GestureOptions): object {
  const latest = useRef(o);
  latest.current = o;
  const g = useMemo(() => createGestures(() => latest.current), []);
  useEffect(() => () => g.dispose(), [g]);
  return useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        // Nothing above the player takes a slide or a hold away from it.
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => g.down(e.nativeEvent.pageX),
        onPanResponderMove: (_e, s) => g.move(s.dx, s.dy),
        onPanResponderRelease: () => g.up(),
        onPanResponderTerminate: () => g.cancel(),
      }).panHandlers,
    [g],
  );
}
