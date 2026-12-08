// The animation kit of the DOM targets: CSS transitions and keyframes, which the compositor runs (no Animated here,
// so the TV bundles carry none). react-native-web compiles keyframes only through StyleSheet.create, so each distinct
// keyframe style is made once and kept. Loops are one keyframe style each, so every view that uses one turns in phase;
// a hidden page draws no frames, so they stop there with nothing to do.
import { useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { CURVES, MAX_MS, heldSweep, inertPan, moves, noSweep, restStyle, sweepAngle, sweepLegs } from '../common';
import type { AnimationKit, Curve, MotionValues, Sweep } from '../types';

/** `useTo` only: a held press sinks for the whole hold (the app's `motion.longPressMs`). */
const HOLD_MS = 500;
const ease = (c: Curve): string => (c === 'linear' ? 'linear' : `cubic-bezier(${CURVES[c].join(', ')})`);

const css = (v: MotionValues, move: boolean): Record<string, unknown> => ({
  opacity: v.opacity ?? 1,
  ...(move
    ? {
        transform:
          `translate3d(${v.x ?? 0}px,${v.y ?? 0}px,0) rotate(${v.rotate ?? 0}deg) scale(${v.scale ?? 1})` +
          (v.scaleY !== undefined ? ` scaleY(${v.scaleY})` : ''),
      }
    : null),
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
  const turn = (from: number, to: number, ms: number, delay: number, c: Curve, count = '1'): unknown =>
    once(`turn|${from}|${to}|${ms}|${delay}|${c}|${count}`, {
      animationKeyframes: [{ from: { transform: `rotate(${from}deg)` }, to: { transform: `rotate(${to}deg)` } }],
      animationDuration: `${ms}ms`,
      animationDelay: `${delay}ms`,
      animationTimingFunction: ease(c),
      animationIterationCount: count,
      animationFillMode: 'both',
    });
  return {
    get on() {
      return on();
    },
    get reduced() {
      return reduced();
    },
    clips: true,
    setOff(v) {
      off = v;
    },
    animatable: (c) => c,
    useTo(to, ms, curve = 'move') {
      const rest = restStyle(to);
      if (!on()) return rest;
      return {
        ...rest,
        transitionProperty: reduced() ? 'opacity' : 'opacity, transform',
        transitionDuration: `${Math.min(ms, HOLD_MS)}ms`,
        transitionTimingFunction: ease(curve),
      };
    },
    useFrom(from, ms, delay = 0, curve = 'enter') {
      if (!from || !on()) return undefined;
      const move = !reduced() && moves(from);
      const d = Math.min(ms, reduced() ? 200 : MAX_MS);
      const keyframes = { from: css(from, move), to: css({}, move) };
      // 'backwards': the first frame holds `from` (also during the delay); afterwards nothing stays on the element.
      return once(`${JSON.stringify(keyframes)}|${d}|${delay}|${curve}`, {
        animationKeyframes: [keyframes],
        animationDuration: `${d}ms`,
        animationDelay: `${delay}ms`,
        animationTimingFunction: ease(curve === 'stamp' && reduced() ? 'move' : curve),
        animationFillMode: 'backwards',
      });
    },
    usePulse() {
      if (!on() || reduced()) return undefined;
      return once('wash', {
        animationKeyframes: [{ '0%': { opacity: 1 }, '50%': { opacity: 0.55 }, '100%': { opacity: 1 } }],
        animationDuration: '1400ms',
        animationTimingFunction: 'ease-in-out',
        animationIterationCount: 'infinite',
      });
    },
    useSpin(active, lapMs) {
      if (!active || !on() || reduced()) return undefined;
      return turn(0, 360, lapMs, 0, 'lap', 'infinite');
    },
    useSweep(deg, from = deg) {
      // The turn under way (or the last one): from where to where. A new angle starts a new turn, or snaps down.
      const to = sweepAngle(deg);
      const at = useRef<{ from: number; to: number } | null>(null);
      const moving = on() && !reduced();
      if (!at.current) at.current = { from: moving ? sweepAngle(from) : to, to };
      else if (at.current.to !== to) at.current = { from: moving && to > at.current.to ? at.current.to : to, to };
      const now = at.current;
      const legs = sweepLegs(now.from, now.to);
      // The whole ring once drawn: the plain layer (a timer: a hidden tab runs no animation to its end).
      const [ended, setEnded] = useState<object | null>(null);
      const whole = now.to >= 360;
      useEffect(() => {
        if (!whole || !legs.length) return undefined;
        const last = legs[legs.length - 1]!;
        const t = setTimeout(() => setEnded(now), last.delay + last.ms);
        return () => clearTimeout(t);
      }, [now]);
      if (whole && (!legs.length || ended === now)) return noSweep();
      const held = heldSweep(now.to);
      const leg = (half: 0 | 1): { rotor: unknown; inner: unknown } | undefined => {
        const l = legs.find((x) => x.half === half);
        return (
          l && {
            rotor: turn(l.from, l.to, l.ms, l.delay, l.curve),
            inner: turn(-l.from, -l.to, l.ms, l.delay, l.curve),
          }
        );
      };
      const one = leg(0);
      const two = leg(1);
      const out: Sweep = {
        clipped: true,
        rotor1: one?.rotor ?? held.rotor1,
        inner1: one?.inner ?? held.inner1,
        rotor2: two?.rotor ?? held.rotor2,
        inner2: two?.inner ?? held.inner2,
      };
      return out;
    },
    usePan: inertPan,
  };
}
