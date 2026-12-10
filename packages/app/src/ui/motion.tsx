// The app's motion (docs/motion.md), on the platform's kit: only opacity and transform, every transition 320 ms or less,
// enter-only (closing and popping are instant; overlays fade out, a sheet slides off, and nothing waits for them). Off
// on slow devices and when the user turns animations off.
import { useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { Curve, MotionValues } from '@monktv/platform/types';
import type { NavState } from '../nav';
import { animation, platform } from '../platform';
import { color, motion, type Ui } from './theme';

/** A View that takes the kit's styles (the Pressable is in press.tsx). */
export const MotionView = animation.animatable(View);

/** A style that eases to `to` whenever a value changes ('move' by default). */
export const useTo = (to: MotionValues, ms: number = motion.fastMs, curve?: Curve): unknown =>
  animation.useTo(to, ms, curve);
/** A style that plays once at mount from `from` to rest ('enter' by default). Undefined: none. */
export const useFrom = (
  from: MotionValues | undefined,
  ms: number = motion.enterMs,
  delay = 0,
  curve?: Curve,
): unknown => animation.useFrom(from, ms, delay, curve);
/** Movement may play: animations are on and the system does not ask for reduced motion (docs/motion.md). Opacity fades
 *  follow animation.on alone. */
export const moves = (): boolean => animation.on && !animation.reduced;
/** On TVs at most this many rings turn; the others show the pose (docs/motion.md › One loop on screen). */
const TV_RINGS = 3;
/** The rings asking to turn, in the order they asked. */
const turning = createStore<readonly string[]>(() => []);
/** A turn every `lapMs` while `active` (one shared loop per lap length). Undefined: show the still pose, as every ring
 *  past the first three on a TV does. */
export function useSpin(active: boolean, lapMs: number = motion.lapMs): unknown {
  const id = useId();
  useEffect(() => {
    if (!active || !platform.isTV) return undefined;
    turning.setState((s) => s.concat(id), true);
    return () => turning.setState((s) => s.filter((x) => x !== id), true);
  }, [active, id]);
  const allowed = useStore(turning, (s) => !platform.isTV || s.indexOf(id) < TV_RINGS);
  return animation.useSpin(active && allowed, lapMs);
}
/** The ensō's clips held at `deg`, turned there from `from` at mount and from the last angle after (docs/motion.md ›
 *  Wipe): the wipe is 0 → 360 at mount, the first run's thirds 120, 240 and 360. */
export const useSweep = (deg: number, from?: number) => animation.useSweep(deg, from);

/** Its children fade in once at mount when `after` (they replace a skeleton or an empty slot); at once otherwise.
 *  `style` lays out the wrapper. */
export function Appear({
  after,
  style,
  children,
}: {
  after: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}): ReactElement {
  const enter = useFrom(after ? { opacity: 0 } : undefined, motion.fadeMs) as ViewStyle;
  return <MotionView style={style ? [style, enter] : enter}>{children}</MotionView>;
}

/** How long a slot waits for what decides it (the detail, a logo) before it settles on what it has. */
const SETTLE_MS = 1500;
/** True once `ready` was, or SETTLE_MS after mount: a slot decides once what it shows, so nothing in it is replaced
 *  later (a name by a logo, a star by the IMDb badge). Key the owner by the title for a new wait. */
export function useSettled(ready: boolean): boolean {
  const [late, setLate] = useState(false);
  const was = useRef(false);
  useEffect(() => {
    if (ready || was.current) return undefined;
    const t = setTimeout(() => setLate(true), SETTLE_MS);
    return () => clearTimeout(t);
  }, [ready]);
  if (ready || late) was.current = true;
  return was.current;
}

/** False while `on` is off; true once `on` has lasted `ms` (at once when `ms` <= 0): work shows only when it is slow. */
export function useAfter(on: boolean, ms: number): boolean {
  const [after, setAfter] = useState(on && ms <= 0);
  useEffect(() => {
    if (!on) {
      setAfter(false);
      return undefined;
    }
    const t = setTimeout(() => setAfter(true), ms);
    return () => clearTimeout(t);
  }, [on, ms]);
  return after;
}

/** iOS presses in under a finger; Android's ripple shows the press and nothing scales (docs/design.md › Components). */
const PRESS_SCALES = platform.look.idiom !== 'material';

/** A held touch, until it lifts. 'press': it presses in (×0.97). 'sink' (iOS, on what takes a long press): it
 *  sinks to 0.95 over the rest of the hold, as a context menu's preview does before the menu opens, and eases back when
 *  released early or once the long press fired. Without movement (animations off, reduced motion) nothing sinks. */
export function heldTo(how: 'press' | 'sink', pressed: boolean, moves: boolean): { scale: number; ms: number } {
  if (!pressed) return { scale: 1, ms: motion.fastMs };
  if (how === 'press') return { scale: PRESS_SCALES && moves ? 0.97 : 1, ms: motion.pressMs };
  // "Pressed" shows pressDelayMs after the touch: the sink ends as the long press fires.
  return { scale: moves ? 0.95 : 1, ms: motion.longPressMs - motion.pressDelayMs };
}

/** Focus grows slightly on wide screens while animations are on (cards 5 %, controls 3 %); a held touch presses in, or
 *  sinks (`sink`: see heldTo). The ring is not animated: it moves at once. */
export function useLift(u: Ui, focused: boolean, pressed: boolean, grow = false, sink = false): unknown {
  const held = heldTo(sink ? 'sink' : 'press', pressed, moves());
  return animation.useTo(
    { scale: pressed ? held.scale : focused && !u.stacked && animation.on ? (grow ? 1.05 : 1.03) : 1 },
    held.ms,
  );
}

/** One pulsing group of skeleton boxes (one animation for the group). */
export function Pulse({
  style,
  children,
  testID,
}: {
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
  testID?: string;
}): ReactElement {
  return (
    <MotionView style={[style, animation.usePulse() as ViewStyle]} testID={testID}>
      {children}
    </MotionView>
  );
}

/** One skeleton box: raised, the exact size of what it stands for. */
export function Skel({
  w,
  h,
  r,
  style,
}: {
  w: number | `${number}%`;
  h: number;
  r?: number;
  style?: StyleProp<ViewStyle>;
}): ReactElement {
  return <View style={[{ width: w, height: h, borderRadius: r ?? 6, backgroundColor: color.card }, style]} />;
}

/** Where a sheet is moved to (docs/motion.md › Sheets): `away` px off its edge (below the screen on phones, right of
 *  it on wide screens) once `leaving`, else at rest. Under reduced motion it stays in place and fades. */
export function sheetAt(stacked: boolean, away: number, leaving: boolean, reduced: boolean): MotionValues {
  const slide = leaving && !reduced;
  return {
    x: slide && !stacked ? away : 0,
    y: slide && stacked ? away : 0,
    opacity: leaving && reduced ? 0 : 1,
  };
}

/** How far a phone's sheet slides down to leave (px), from where it was laid out in the layer: its own height (it sits
 *  on the layer's bottom), or down to the screen's bottom when the layer is lifted above a keyboard (native). The web's
 *  keyboard shrinks the screen's height (the visual viewport), not the layer: the screen alone would leave it in view. */
export const sheetDrop = (top: number, height: number, screen: number): number => Math.max(height, screen - top);

/** A released drag of a sheet (dy in px, vy in px/ms): past a quarter of its height, or a flick down, closes it. */
export function sheetEnd(dy: number, vy: number, height: number): boolean {
  return dy > 0 && (dy > 0.25 * height || vy > 0.5);
}

/** How a screen enters: wide screens and video routes fade (nothing that norigin or the video box measures moves);
 *  phones slide 24 pt with a push, back from the left with a pop, and crossfade tabs. */
export function enterOf(u: Ui, last: NavState['last'], video: boolean): { from: MotionValues; ms: number } {
  if (video || !u.stacked || last === 'reset' || last === 'replace') return { from: { opacity: 0 }, ms: motion.fadeMs };
  return last === 'push'
    ? { from: { x: 24, opacity: 0 }, ms: motion.enterMs }
    : { from: { x: -24, opacity: 0 }, ms: 200 };
}
