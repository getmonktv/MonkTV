// The animation kit of the DOM targets: CSS transitions and keyframes, which the compositor runs (no Animated here,
// so the TV bundles carry none). react-native-web compiles keyframes only through StyleSheet.create, so each distinct
// keyframe style is made once and kept.
import { StyleSheet } from 'react-native';
import { inertPan, restStyle } from '../common';
import type { AnimationKit, MotionValues } from '../types';

const MOVE = 'cubic-bezier(0.2, 0, 0, 1)';
const ENTER = 'cubic-bezier(0.05, 0.7, 0.1, 1)';
const MAX_MS = 300;
/** `useTo` only: a held press sinks for the whole hold (the app's `motion.longPressMs`). */
const HOLD_MS = 500;

const frame = (v: MotionValues, moves: boolean): Record<string, unknown> => ({
  opacity: v.opacity ?? 1,
  ...(moves ? { transform: `translate3d(${v.x ?? 0}px,${v.y ?? 0}px,0) scale(${v.scale ?? 1})` } : null),
});

export function createAnimation(lowEnd: boolean): AnimationKit {
  let off = false;
  const query =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : undefined;
  const reduced = (): boolean => !!query && query.matches;
  const on = (): boolean => !lowEnd && !off;
  const made = new Map<string, unknown>();
  const once = (key: string, style: Record<string, unknown>): unknown => {
    let s = made.get(key);
    if (!s) {
      s = StyleSheet.create({ a: style as never }).a;
      made.set(key, s);
    }
    return s;
  };
  return {
    get on() {
      return on();
    },
    get reduced() {
      return reduced();
    },
    setOff(v) {
      off = v;
    },
    animatable: (c) => c,
    useTo(to, ms) {
      const rest = restStyle(to);
      if (!on()) return rest;
      return {
        ...rest,
        transitionProperty: reduced() ? 'opacity' : 'opacity, transform',
        transitionDuration: `${Math.min(ms, HOLD_MS)}ms`,
        transitionTimingFunction: MOVE,
      };
    },
    useFrom(from, ms, delay = 0) {
      if (!from || !on()) return undefined;
      const moves = !reduced() && (from.x !== undefined || from.y !== undefined || from.scale !== undefined);
      const d = Math.min(ms, reduced() ? 200 : MAX_MS);
      const keyframes = { from: frame(from, moves), to: frame({}, moves) };
      // 'backwards': the first frame holds `from` (also during the delay); afterwards nothing stays on the element.
      return once(`${JSON.stringify(keyframes)}|${d}|${delay}`, {
        animationKeyframes: [keyframes],
        animationDuration: `${d}ms`,
        animationDelay: `${delay}ms`,
        animationTimingFunction: ENTER,
        animationFillMode: 'backwards',
      });
    },
    usePulse() {
      if (!on() || reduced()) return undefined;
      return once('pulse', {
        animationKeyframes: [{ '0%': { opacity: 1 }, '50%': { opacity: 0.55 }, '100%': { opacity: 1 } }],
        animationDuration: '1000ms',
        animationTimingFunction: 'ease-in-out',
        animationIterationCount: 'infinite',
      });
    },
    usePan: inertPan,
  };
}
