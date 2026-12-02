// The app's motion, on the platform's kit: only opacity and transform, every transition 300 ms or less, enter-only
// (closing, popping and unmounting are instant). Off on slow devices and when the user turns animations off.
import type { ReactElement, ReactNode } from 'react';
import { Pressable as RNPressable, View, type StyleProp, type ViewStyle } from 'react-native';
import type { MotionValues } from '@monktv/platform/types';
import type { NavState } from '../nav';
import { animation } from '../platform';
import { color, motion, type Ui } from './theme';

/** A View and a Pressable that take the kit's styles. */
export const MotionView = animation.animatable(View);
export const MotionPressable = animation.animatable(RNPressable);

/** A style that eases to `to` whenever a value changes. */
export const useTo = (to: MotionValues, ms: number = motion.fastMs): unknown => animation.useTo(to, ms);
/** A style that plays once at mount from `from` to rest. Undefined: none. */
export const useFrom = (from: MotionValues | undefined, ms: number = motion.enterMs, delay = 0): unknown =>
  animation.useFrom(from, ms, delay);

/** Focus rises (cards also grow 4 % on wide screens, while animations are on); a held touch presses in. The ring is
 *  not animated: it moves at once. */
export function useLift(u: Ui, focused: boolean, pressed: boolean, grow = false): unknown {
  return animation.useTo(
    {
      y: focused ? -u.lift : 0,
      scale: pressed ? 0.97 : focused && grow && !u.stacked && animation.on ? 1.04 : 1,
      opacity: pressed ? 0.9 : 1,
    },
    pressed ? motion.pressMs : motion.fastMs,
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
