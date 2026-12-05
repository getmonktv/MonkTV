// The app's motion, on the platform's kit: only opacity and transform, every transition 300 ms or less, enter-only
// (closing, popping and unmounting are instant). Off on slow devices and when the user turns animations off.
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import type { MotionValues } from '@monktv/platform/types';
import type { NavState } from '../nav';
import { animation } from '../platform';
import { color, motion, type Ui } from './theme';

/** A View that takes the kit's styles (the Pressable is in press.tsx). */
export const MotionView = animation.animatable(View);

/** A style that eases to `to` whenever a value changes. */
export const useTo = (to: MotionValues, ms: number = motion.fastMs): unknown => animation.useTo(to, ms);
/** A style that plays once at mount from `from` to rest. Undefined: none. */
export const useFrom = (from: MotionValues | undefined, ms: number = motion.enterMs, delay = 0): unknown =>
  animation.useFrom(from, ms, delay);

/** Its children fade in once at mount when `after` (they replace a skeleton or an empty slot); at once otherwise. */
export function Appear({ after, children }: { after: boolean; children: ReactNode }): ReactElement {
  return (
    <MotionView style={useFrom(after ? { opacity: 0 } : undefined, motion.fadeMs) as ViewStyle}>{children}</MotionView>
  );
}

/** How long a slot waits for what decides it (the detail, a logo) before it settles on what it has. */
export const SETTLE_MS = 1500;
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

/** A held touch, until it lifts. 'press': it presses in (0.97, dimmed). 'sink' (iOS, on what takes a long press): it
 *  sinks to 0.95 over the rest of the hold, as a context menu's preview does before the menu opens, and eases back when
 *  released early or once the long press fired. Without movement (animations off, reduced motion) nothing sinks. */
export function heldTo(
  how: 'press' | 'sink',
  pressed: boolean,
  moves: boolean,
): { scale: number; opacity: number; ms: number } {
  if (!pressed) return { scale: 1, opacity: 1, ms: motion.fastMs };
  if (how === 'press') return { scale: 0.97, opacity: 0.9, ms: motion.pressMs };
  // "Pressed" shows pressDelayMs after the touch: the sink ends as the long press fires.
  return { scale: moves ? 0.95 : 1, opacity: 1, ms: motion.longPressMs - motion.pressDelayMs };
}

/** Focus grows slightly on wide screens while animations are on (cards 5 %, controls 3 %); a held touch presses in, or
 *  sinks (`sink`: see heldTo). The ring is not animated: it moves at once. */
export function useLift(u: Ui, focused: boolean, pressed: boolean, grow = false, sink = false): unknown {
  const held = heldTo(sink ? 'sink' : 'press', pressed, animation.on && !animation.reduced);
  return animation.useTo(
    {
      scale: pressed ? held.scale : focused && !u.stacked && animation.on ? (grow ? 1.05 : 1.03) : 1,
      opacity: held.opacity,
    },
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

/** One skeleton box: stone, the exact size of what it stands for. */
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
  return <View style={[{ width: w, height: h, borderRadius: r ?? 6, backgroundColor: color.stone }, style]} />;
}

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
