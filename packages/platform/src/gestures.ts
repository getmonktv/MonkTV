// Touch gestures (phones, tablets, touch browsers): the player's taps, double taps, held finger, vertical slides and
// sideways drags (scrubbing) on one view, a sideways drag over a vertical list (the Guide's time) and a row dragged to a
// new place. Only touch builds
// import this file: Tizen, webOS and native TV builds carry none of it.
import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform as RN } from 'react-native';
import type { DragX, DragXOptions, DragY, DragYOptions, GestureOptions } from './types';

/** A second tap within this many ms is a double tap; a single tap waits as long. */
export const DOUBLE_TAP_MS = 300;
/** A finger resting this long without moving holds. */
export const HOLD_MS = 500;
/** Moving farther than this (px) is a drag, not a tap or a hold. */
const SLOP = 10;
/** A drag whose finger rested this long before lifting does not glide. */
const REST_MS = 100;

/** The recognizer without React or a renderer (tests drive it). x, y: px on the screen; dx, dy: px from the start. */
export function createGestures(get: () => GestureOptions) {
  let x0 = 0;
  let moved = false;
  let held: boolean | undefined; // undefined: not held; false: the hold was refused
  let sliding = false;
  let scrubbing = false;
  let lastTap = 0;
  let streak = false;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let tapTimer: ReturnType<typeof setTimeout> | undefined;
  const clearHold = (): void => {
    if (holdTimer !== undefined) clearTimeout(holdTimer);
    holdTimer = undefined;
  };
  const end = (commit: boolean): void => {
    clearHold();
    if (held) get().onHoldEnd();
    else if (sliding) get().onSlideEnd();
    else if (scrubbing) get().onScrubEnd(commit);
  };
  return {
    down(x: number): void {
      x0 = x;
      moved = sliding = scrubbing = false;
      held = undefined;
      clearHold();
      holdTimer = setTimeout(() => {
        holdTimer = undefined;
        held = get().onHold();
      }, HOLD_MS);
    },
    move(dx: number, dy: number): void {
      // A held finger stays held (and reports how far it moved up or down); a refused hold is no hold, so the finger
      // can still slide.
      if (held) {
        get().onHoldSlide(-dy / Math.max(1, get().height));
        return;
      }
      if (moved) {
        if (sliding) get().onSlide(-dy / Math.max(1, get().height));
        else if (scrubbing) get().onScrub(dx / Math.max(1, get().width));
        return;
      }
      if (Math.abs(dx) <= SLOP && Math.abs(dy) <= SLOP) return;
      moved = true;
      clearHold();
      if (Math.abs(dy) > Math.abs(dx)) {
        sliding = get().onSlideStart(x0 < get().width / 2 ? 'left' : 'right');
        if (sliding) get().onSlide(-dy / Math.max(1, get().height));
      } else {
        scrubbing = get().onScrubStart();
        if (scrubbing) get().onScrub(dx / Math.max(1, get().width));
      }
    },
    up(): void {
      const tap = !moved && held === undefined;
      end(true);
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
      end(false);
      held = undefined;
      sliding = scrubbing = false;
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

/** Hook: a sideways drag over a list that scrolls up and down. The first move past the slop decides the touch: more
 *  sideways than up or down takes it (from the views under the finger: a drag is no tap), else the list keeps it. */
export function useDragX(o: DragXOptions): DragX {
  const latest = useRef(o);
  latest.current = o;
  const [dragging, setDragging] = useState(false);
  const made = useMemo(() => {
    let way: 'x' | 'y' | undefined;
    // Where the drag took over: the content moves from there, without the slop's jump.
    let x0 = 0;
    // When the finger last moved: one that rested before it lifted throws nothing.
    let moved = 0;
    const end = (vx: number): void => {
      if (way === 'x') {
        setDragging(false);
        latest.current.onEnd(Date.now() - moved > REST_MS ? 0 : vx);
      }
      way = undefined;
    };
    const handlers = PanResponder.create({
      onStartShouldSetPanResponderCapture: () => {
        way = undefined;
        latest.current.onDown?.();
        return false;
      },
      onMoveShouldSetPanResponderCapture: (_e, s) => {
        if (way === undefined && (Math.abs(s.dx) > SLOP || Math.abs(s.dy) > SLOP))
          way = Math.abs(s.dx) > Math.abs(s.dy) ? 'x' : 'y';
        return way === 'x';
      },
      onPanResponderGrant: (_e, s) => {
        x0 = s.dx;
        setDragging(true);
        latest.current.onStart();
      },
      onPanResponderMove: (_e, s) => {
        moved = Date.now();
        latest.current.onMove(s.dx - x0);
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: (_e, s) => end(s.vx),
      onPanResponderTerminate: (_e, s) => end(s.vx),
    }).panHandlers;
    return { handlers, scrollStyle: RN.OS === 'web' ? { touchAction: 'pan-y' } : undefined };
  }, []);
  return { ...made, scrollEnabled: RN.OS === 'web' ? undefined : !dragging };
}

/** The DOM's document, as far as a drag needs it (this file also builds without the DOM's types). */
interface TouchDoc {
  addEventListener(type: 'touchmove', h: (e: { cancelable: boolean; preventDefault(): void }) => void, o: object): void;
  removeEventListener(type: 'touchmove', h: (e: { cancelable: boolean; preventDefault(): void }) => void): void;
}

/** Hook: a row dragged up and down while `armed` (its grip at once, the row after a long press). The drag is taken from
 *  the views under the finger and from the page's scroll: on the DOM a touch that moves while armed is kept from
 *  scrolling the page (a grip already says so with touch-action). */
export function useDragY(o: DragYOptions): DragY {
  const latest = useRef(o);
  latest.current = o;
  const handlers = useMemo(() => {
    let on = false;
    const end = (): void => {
      if (!on) return;
      on = false;
      latest.current.onEnd();
    };
    return PanResponder.create({
      onStartShouldSetPanResponderCapture: () => latest.current.armed(),
      onMoveShouldSetPanResponderCapture: () => latest.current.armed(),
      onPanResponderGrant: () => {
        on = true;
        latest.current.onStart();
      },
      onPanResponderMove: (_e, s) => latest.current.onMove(s.dy, s.moveY),
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: end,
      onPanResponderTerminate: end,
    }).panHandlers;
  }, []);
  useEffect(() => {
    const doc = RN.OS === 'web' ? (globalThis as { document?: TouchDoc }).document : undefined;
    if (!doc) return undefined;
    const stop = (e: { cancelable: boolean; preventDefault(): void }): void => {
      if (latest.current.armed() && e.cancelable) e.preventDefault();
    };
    doc.addEventListener('touchmove', stop, { passive: false });
    return () => doc.removeEventListener('touchmove', stop);
  }, []);
  return { handlers, gripStyle: RN.OS === 'web' ? { touchAction: 'none', cursor: 'grab' } : undefined };
}
