// The animation kit of the native builds: React Native's Animated, always on the native driver, so a busy JS thread
// never stalls an animation. Only opacity and transform; ≤ 320 ms; nothing waits for an animation. Loops share one
// value per lap length and stop while the app is in the background.
import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, PanResponder } from 'react-native';
import { CURVES, MAX_MS, noSweep, signal, sweepAngle, sweepLegs } from '../common';
import type { AnimationKit, Curve, Pan, PanOptions, Sweep } from '../types';

const EASE: Record<Curve, (t: number) => number> = {
  linear: Easing.linear,
  move: Easing.bezier(...CURVES.move),
  enter: Easing.bezier(...CURVES.enter),
  exit: Easing.bezier(...CURVES.exit),
  wipeIn: Easing.bezier(...CURVES.wipeIn),
  wipeOut: Easing.bezier(...CURVES.wipeOut),
  stamp: Easing.bezier(...CURVES.stamp),
  lap: Easing.bezier(...CURVES.lap),
};
const OUT = Easing.out(Easing.cubic);
/** `useTo` only: a held press sinks for the whole hold (the app's `motion.longPressMs`). */
const HOLD_MS = 500;
const SETTLE_MS = 200;
const KEYS = ['opacity', 'x', 'y', 'scale', 'scaleY', 'rotate'] as const;
type K = (typeof KEYS)[number];
const REST: Record<K, number> = { opacity: 1, x: 0, y: 0, scale: 1, scaleY: 1, rotate: 0 };

type Values = Partial<Record<K, Animated.Value>>;
const deg = (v: Animated.Value) => v.interpolate({ inputRange: [0, 360], outputRange: ['0deg', '360deg'] });
/** One style over the values: opacity when there is one; translate, rotate, scale and scaleY together. */
function styleOf(v: Values): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (v.opacity) out.opacity = v.opacity;
  if (v.x || v.y || v.scale || v.scaleY || v.rotate) {
    const t: object[] = [{ translateX: v.x ?? 0 }, { translateY: v.y ?? 0 }];
    if (v.rotate) t.push({ rotate: deg(v.rotate) });
    t.push({ scale: v.scale ?? 1 });
    if (v.scaleY) t.push({ scaleY: v.scaleY });
    out.transform = t;
  }
  return out;
}
const timing = (
  v: Animated.Value,
  toValue: number,
  duration: number,
  easing: (t: number) => number,
  delay = 0,
  max = MAX_MS,
) => Animated.timing(v, { toValue, duration: Math.min(duration, max), easing, delay, useNativeDriver: true });

/** The app in the foreground (the native builds' `platform.visible`). 'inactive' (a system dialog, the app switcher)
 *  is not hidden. */
export const appShown = signal(AppState.currentState !== 'background');
AppState.addEventListener('change', (s) => {
  if (s === 'background') appShown.emit(false);
  else if (s === 'active') appShown.emit(true);
});

/** Vega: whether nested `overflow: hidden` clips rotated children is not yet seen on a device (`clips` false). */
export function createAnimation(lowEnd: boolean, clips = true): AnimationKit {
  let off = false;
  let reduced = false;
  AccessibilityInfo.isReduceMotionEnabled().then(
    (r) => {
      reduced = r;
    },
    () => undefined,
  );
  AccessibilityInfo.addEventListener('reduceMotionChanged', (r) => {
    reduced = r;
  });
  const on = (): boolean => !lowEnd && !off;

  // Every skeleton shares one loop, running while at least one pulses.
  const pulse = new Animated.Value(1);
  const pulseStyle = { opacity: pulse };
  let pulsing = 0;
  let loop: Animated.CompositeAnimation | undefined;

  const animated = new WeakMap<object, unknown>();

  // Loops stop in the background and start again on return.
  const useActive = (): boolean => {
    const [a, setA] = useState(appShown.value);
    useEffect(() => {
      setA(appShown.value);
      return appShown.on(setA);
    }, []);
    return a;
  };

  // One rotation per lap length, running while at least one view turns.
  const spins = new Map<
    number,
    { v: Animated.Value; style: object; users: number; loop?: Animated.CompositeAnimation }
  >();

  return {
    get on() {
      return on();
    },
    get reduced() {
      return reduced;
    },
    clips,
    setOff(v) {
      off = v;
    },
    animatable<P extends object>(c: ComponentType<P>): ComponentType<P> {
      let a = animated.get(c) as ComponentType<P> | undefined;
      if (!a) {
        a = Animated.createAnimatedComponent(c as never) as unknown as ComponentType<P>;
        animated.set(c, a);
      }
      return a;
    },
    // A value that is already where it should be is never set or animated again: on Fabric every native animation that
    // ends, and every setValue, re-renders its component (React Native syncs the props back), so a card that mounts
    // with its rest values, or a kept page shown again (its effects run again), would cost a commit per value.
    useTo(to, ms, curve = 'move') {
      const r = useRef<{ v: Values; style: unknown; at: Partial<Record<K, number>> } | null>(null);
      if (!r.current) {
        const v: Values = {};
        const at: Partial<Record<K, number>> = {};
        for (const k of KEYS) if (to[k] !== undefined) v[k] = new Animated.Value((at[k] = to[k] as number));
        r.current = { v, style: styleOf(v), at };
      }
      useEffect(() => {
        const cur = r.current!;
        const runs: Animated.CompositeAnimation[] = [];
        const moving: [K, number][] = [];
        for (const k of KEYS) {
          const v = cur.v[k];
          const target = to[k];
          if (!v || target === undefined || cur.at[k] === target) continue;
          if (!on() || (reduced && k !== 'opacity')) {
            v.setValue(target);
            cur.at[k] = target;
          } else {
            runs.push(timing(v, target, ms, EASE[curve], 0, HOLD_MS));
            // Somewhere on the way until it ends: stopped half way, the next effect takes it on.
            delete cur.at[k];
            moving.push([k, target]);
          }
        }
        if (!runs.length) return undefined;
        const a = Animated.parallel(runs);
        a.start(({ finished }) => {
          if (finished) for (const [k, target] of moving) cur.at[k] = target;
        });
        return () => a.stop();
      }, [to.opacity, to.x, to.y, to.scale, to.scaleY, to.rotate, ms]);
      return r.current.style;
    },
    useFrom(from, ms, delay = 0, curve = 'enter') {
      const r = useRef<{ v: Values; style: unknown; done: boolean } | null>(null);
      // The values start at `from` once, on the first render that asks: an effect that runs again (a hidden page
      // shown again) eases from where they are to rest, or does nothing once they have reached it.
      if (!r.current && from && on()) {
        const v: Values = {};
        for (const k of KEYS) if (from[k] !== undefined) v[k] = new Animated.Value(from[k] as number);
        r.current = { v, style: styleOf(v), done: false };
      }
      const made = !!r.current;
      useEffect(() => {
        const cur = r.current;
        if (!cur || cur.done) return undefined;
        const runs: Animated.CompositeAnimation[] = [];
        for (const k of KEYS) {
          const v = cur.v[k];
          if (!v) continue;
          if (reduced && k !== 'opacity') v.setValue(REST[k]);
          else runs.push(timing(v, REST[k], reduced ? Math.min(ms, 200) : ms, EASE[reduced ? 'move' : curve], delay));
        }
        const a = Animated.parallel(runs);
        a.start(({ finished }) => {
          if (finished) cur.done = true;
        });
        return () => a.stop();
      }, [made]);
      return r.current?.style;
    },
    usePulse() {
      const shown = useActive();
      const running = on() && !reduced && shown;
      useEffect(() => {
        if (!running) return undefined;
        if (pulsing++ === 0) {
          loop = Animated.loop(
            Animated.sequence([
              Animated.timing(pulse, {
                toValue: 0.55,
                duration: 700,
                easing: Easing.inOut(Easing.ease),
                useNativeDriver: true,
              }),
              Animated.timing(pulse, {
                toValue: 1,
                duration: 700,
                easing: Easing.inOut(Easing.ease),
                useNativeDriver: true,
              }),
            ]),
          );
          loop.start();
        }
        return () => {
          if (--pulsing > 0) return;
          loop?.stop();
          loop = undefined;
          pulse.setValue(1);
        };
      }, [running]);
      return running ? pulseStyle : undefined;
    },
    useSpin(want, lapMs) {
      const shown = useActive();
      const running = want && on() && !reduced && shown;
      let s = spins.get(lapMs);
      if (!s) {
        const v = new Animated.Value(0);
        s = { v, style: { transform: [{ rotate: deg(v) }] }, users: 0 };
        spins.set(lapMs, s);
      }
      const spin = s;
      useEffect(() => {
        if (!running) return undefined;
        if (spin.users++ === 0) {
          spin.v.setValue(0);
          spin.loop = Animated.loop(
            Animated.timing(spin.v, { toValue: 360, duration: lapMs, easing: EASE.lap, useNativeDriver: true }),
          );
          spin.loop.start();
        }
        return () => {
          if (--spin.users > 0) return;
          spin.loop?.stop();
          spin.loop = undefined;
        };
      }, [running]);
      return running ? spin.style : undefined;
    },
    useSweep(deg, from = deg) {
      // One value in degrees (0–360); each half's rotor is a clamped interpolation of it.
      const to = sweepAngle(deg);
      const r = useRef<{ v: Animated.Value; at: number; styles: Sweep } | null>(null);
      if (!r.current) {
        const start = on() && !reduced ? sweepAngle(from) : to;
        const v = new Animated.Value(start);
        const half = (lo: number, sign: number) =>
          v.interpolate({
            inputRange: [lo, lo + 180],
            outputRange: ['0deg', `${sign * 180}deg`],
            extrapolate: 'clamp',
          });
        r.current = {
          v,
          at: start,
          styles: {
            clipped: true,
            rotor1: { transform: [{ rotate: half(0, 1) }] },
            inner1: { transform: [{ rotate: half(0, -1) }] },
            rotor2: { transform: [{ rotate: half(180, 1) }] },
            inner2: { transform: [{ rotate: half(180, -1) }] },
          },
        };
      }
      const [whole, setWhole] = useState(r.current.at >= 360);
      useEffect(() => {
        const cur = r.current!;
        const was = cur.at;
        cur.at = to;
        const legs = on() && !reduced ? sweepLegs(was, to) : [];
        if (!legs.length) {
          cur.v.setValue(to);
          setWhole(to >= 360);
          return undefined;
        }
        setWhole(false);
        cur.v.setValue(was);
        const a = Animated.sequence(
          legs.map((l) =>
            Animated.timing(cur.v, {
              toValue: 180 * l.half + l.to,
              duration: l.ms,
              easing: EASE[l.curve],
              useNativeDriver: true,
            }),
          ),
        );
        a.start(({ finished }) => {
          if (finished && to >= 360) setWhole(true);
        });
        return () => a.stop();
      }, [to]);
      return !clips || whole ? noSweep() : r.current.styles;
    },
    usePan(o: PanOptions): Pan {
      const latest = useRef(o);
      latest.current = o;
      const [busy, setBusy] = useState(false);
      const v = useRef(new Animated.Value(0)).current;
      /** Where the touch started (screen x), for `edge`. */
      const startX = useRef(0);
      const run = useRef<{ settle(out: boolean, d: number): void } | null>(null);
      if (!run.current) {
        const end = (out: boolean): void => {
          const cur = latest.current;
          setBusy(false);
          // The value is reset when the next drag starts, not here: the page that slid out must not jump back for the
          // frame before it unmounts.
          if (out) cur.done();
          else cur.onCancel?.();
        };
        run.current = {
          settle(out, d) {
            const size = latest.current.size;
            const to = out ? size : 0;
            if (!on()) {
              v.setValue(to);
              end(out);
              return;
            }
            setBusy(true);
            const ms = out ? Math.min(MAX_MS, 120 + 180 * (1 - Math.min(1, d / size))) : SETTLE_MS;
            Animated.timing(v, { toValue: to, duration: ms, easing: OUT, useNativeDriver: true }).start(() => end(out));
          },
        };
      }
      const responder = useMemo(() => {
        const drags = (g: { dx: number; dy: number }) =>
          latest.current.axis === 'x' ? g.dx > 6 && g.dx > 2 * Math.abs(g.dy) : g.dy > 6 && g.dy > Math.abs(g.dx);
        return PanResponder.create({
          onStartShouldSetPanResponder: () => false,
          // Never claims a touch's start, so the views under the finger keep their taps.
          onStartShouldSetPanResponderCapture: (e) => {
            startX.current = e.nativeEvent.pageX;
            return false;
          },
          onMoveShouldSetPanResponder: (_e, g) => latest.current.edge === undefined && drags(g),
          // An edge drag is claimed before the views under the finger (a list would scroll it away); any other
          // touch, and a drag that goes another way, stays theirs.
          onMoveShouldSetPanResponderCapture: (_e, g) => {
            const edge = latest.current.edge;
            return edge !== undefined && startX.current < edge && drags(g);
          },
          onPanResponderGrant: () => {
            v.setValue(0);
            latest.current.onStart?.();
          },
          onPanResponderMove: (_e, g) => v.setValue(Math.max(0, latest.current.axis === 'x' ? g.dx : g.dy)),
          onPanResponderRelease: (_e, g) => release(g),
          onPanResponderTerminate: (_e, g) => release(g),
        });
      }, []);
      function release(g: { dx: number; dy: number; vx: number; vy: number }): void {
        const cur = latest.current;
        const d = cur.axis === 'x' ? g.dx : g.dy;
        run.current!.settle(cur.decide(d, cur.axis === 'x' ? g.vx : g.vy, cur.size), Math.max(0, d));
      }
      const size = o.size;
      const axis = o.axis;
      const styles = useMemo(() => {
        const s = Math.max(1, size);
        return {
          style: { transform: [axis === 'x' ? { translateX: v } : { translateY: v }] },
          below:
            axis === 'x'
              ? { transform: [{ translateX: v.interpolate({ inputRange: [0, s], outputRange: [-0.3 * s, 0] }) }] }
              : undefined,
          shade:
            axis === 'x'
              ? { opacity: v.interpolate({ inputRange: [0, s], outputRange: [0.25, 0], extrapolate: 'clamp' }) }
              : undefined,
        };
      }, [size, axis]);
      return {
        handlers: responder.panHandlers,
        ...styles,
        busy,
        slide() {
          if (!on()) {
            latest.current.done();
            return;
          }
          v.setValue(0);
          setBusy(true);
          latest.current.onStart?.();
          run.current!.settle(true, 0);
        },
      };
    },
  };
}
