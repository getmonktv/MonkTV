// Touch gestures (phones, tablets, touch browsers): the player's taps, double taps, held finger, vertical slides and
// sideways drags (scrubbing) on one view, a sideways drag over a vertical list (the Guide's time), a row dragged to a
// new place and a page pulled down from its top. Only touch builds import this file: Tizen, webOS and native TV builds
// carry none of it.
import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform as RN } from 'react-native';
import type { DragX, DragXOptions, DragY, DragYOptions, GestureOptions, PullDownOptions } from './types';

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

/** The DOM's window, as far as a drag needs it (this file also builds without the DOM's types). */
type Cancelable = { cancelable: boolean; preventDefault(): void };
interface TouchWindow {
  addEventListener(type: 'touchmove', h: (e: Cancelable) => void, o: object): void;
  removeEventListener(type: 'touchmove', h: (e: Cancelable) => void): void;
}

/** Hook: a row dragged up and down while `armed` (its grip at once, the row after a long press). The drag takes the
 *  touch from the views under the finger, never from the page's scroll view: on native a scroll view's own pan is not
 *  JavaScript's responder and moves the page with the finger, so the page must turn its scrolling off while a row is
 *  carried. On the DOM the touch's moves are cancelled while it drags (a grip also says so with touch-action), and only
 *  then: every other touch scrolls. */
export function useDragY(o: DragYOptions): DragY {
  const latest = useRef(o);
  latest.current = o;
  const on = useRef(false);
  const handlers = useMemo(() => {
    const end = (): void => {
      if (!on.current) return;
      on.current = false;
      latest.current.onEnd();
    };
    return PanResponder.create({
      onStartShouldSetPanResponderCapture: () => latest.current.armed(),
      onMoveShouldSetPanResponderCapture: () => latest.current.armed(),
      onPanResponderGrant: () => {
        on.current = true;
        latest.current.onStart();
      },
      onPanResponderMove: (_e, s) => latest.current.onMove(s.dy, s.moveY),
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: end,
      onPanResponderTerminate: end,
    }).panHandlers;
  }, []);
  useEffect(() => {
    // On the window, after react-native-web's responder (on the document) has granted the drag the same move.
    const win = RN.OS === 'web' ? (globalThis as unknown as Partial<TouchWindow>) : undefined;
    if (!win?.addEventListener) return undefined;
    const stop = (e: Cancelable): void => {
      if (on.current && e.cancelable) e.preventDefault();
    };
    win.addEventListener('touchmove', stop, { passive: false });
    return () => win.removeEventListener!('touchmove', stop);
  }, []);
  return { handlers, gripStyle: RN.OS === 'web' ? { touchAction: 'none', cursor: 'grab' } : undefined };
}

/** How far past the top a page is pulled before letting go opens what the pull opens (iOS, the DOM). */
const PULL = 72;
/** Android: a pull held this long (its stretch reports no distance). */
const PULL_MS = 250;

type ScrollEvent = { nativeEvent: { contentOffset: { y: number } } };
type TouchEvent = {
  nativeEvent: {
    pageY?: number;
    touches?: ArrayLike<{ pageY: number }>;
    changedTouches?: ArrayLike<{ pageY: number }>;
  };
};
/** The finger's y, from its touch: React Native's events carry it in their touches too, and WebKit's TouchEvent has a
 *  pageY of its own that is always 0 (UIEvent's legacy one). */
const fingerY = (e: TouchEvent): number | undefined => {
  const n = e.nativeEvent;
  return (n.touches?.[0] ?? n.changedTouches?.[0])?.pageY ?? n.pageY;
};

/** Hook: a page's vertical scroll view pulled down from its top. iOS: the rubber band's offset passes −PULL (`onArm`,
 *  where the app plays its haptic) and the finger lets go there. Android: the scroll view takes the touch from React
 *  at its slop and its stretch moves nothing, so a drag counts that started at the top, went down (the moves React saw
 *  before), ended at the top and lasted PULL_MS. The DOM: the touches, PULL below where they started at the top. */
export function usePullDown(o: PullDownOptions): object {
  const latest = useRef(o);
  latest.current = o;
  return useMemo(() => {
    let y = 0;
    let dragging = false;
    let armed = false;
    // Where a touch that began at the top started (undefined: it did not, or it went up), when, and that it went down.
    let y0: number | undefined;
    let t0 = 0;
    let down = false;
    const arm = (on: boolean): void => {
      if (on === armed) return;
      armed = on;
      latest.current.onArm?.(on);
    };
    const pull = (): void => {
      arm(false);
      if (latest.current.enabled) latest.current.onPull();
    };
    const onScroll = (e: ScrollEvent): void => {
      y = e.nativeEvent.contentOffset.y;
      if (RN.OS === 'ios' && dragging) arm(latest.current.enabled && y <= -PULL);
      latest.current.onScroll?.(e);
    };
    if (RN.OS === 'ios')
      return {
        onScroll,
        onScrollBeginDrag: () => {
          dragging = true;
        },
        onScrollEndDrag: (e: ScrollEvent) => {
          dragging = false;
          if (e.nativeEvent.contentOffset.y <= -PULL) pull();
          else arm(false);
        },
      };
    const start = (e: TouchEvent): void => {
      const f = fingerY(e);
      y0 = latest.current.enabled && y <= 0 && f !== undefined ? f : undefined;
      t0 = Date.now();
      down = false;
    };
    const move = (e: TouchEvent): void => {
      const f = fingerY(e);
      if (y0 === undefined || f === undefined) return;
      const d = f - y0;
      if (d < -2) {
        y0 = undefined;
        arm(false);
        return;
      }
      if (d > 2) down = true;
      if (RN.OS === 'web') arm(d >= PULL);
    };
    if (RN.OS === 'android')
      return {
        onScroll,
        onTouchStart: start,
        onTouchMove: move,
        onScrollEndDrag: (e: ScrollEvent) => {
          const at = e.nativeEvent.contentOffset.y;
          if (y0 !== undefined && down && at <= 0 && Date.now() - t0 >= PULL_MS) pull();
          y0 = undefined;
        },
      };
    return {
      onScroll,
      onTouchStart: start,
      onTouchMove: move,
      onTouchEnd: () => {
        const go = armed;
        y0 = undefined;
        if (go) pull();
        else arm(false);
      },
      onTouchCancel: () => {
        y0 = undefined;
        arm(false);
      },
    };
  }, []);
}
