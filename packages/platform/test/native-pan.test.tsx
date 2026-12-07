// @vitest-environment jsdom
// The native kit's usePan, with React Native's Animated and PanResponder replaced by stand-ins: it pins what the
// Stack relies on (the handle stays mounted for the whole drag, so `busy` is false while the finger drags).
import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import type { Pan, PanOptions } from '../src/types';

const finish: Array<() => void> = [];
vi.mock('react-native', () => {
  class Value {
    constructor(public v: number) {}
    setValue(v: number) {
      this.v = v;
    }
    interpolate() {
      return this;
    }
  }
  return {
    AccessibilityInfo: { isReduceMotionEnabled: () => Promise.resolve(false), addEventListener: () => undefined },
    AppState: { currentState: 'active', addEventListener: () => undefined },
    Animated: {
      Value,
      timing: (v: Value, c: { toValue: number }) => ({
        start: (done: () => void) =>
          finish.push(() => {
            v.setValue(c.toValue);
            done();
          }),
      }),
    },
    Easing: { bezier: () => () => 0, out: () => () => 0, cubic: () => 0, inOut: () => () => 0, ease: () => 0 },
    // The config itself: the test calls its callbacks as the responder system would.
    PanResponder: { create: (config: object) => ({ panHandlers: config }) },
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type G = { dx: number; dy: number; vx: number; vy: number };
type Handlers = {
  onStartShouldSetPanResponderCapture(e: { nativeEvent: { pageX: number } }): boolean;
  onMoveShouldSetPanResponder(e: unknown, g: G): boolean;
  onMoveShouldSetPanResponderCapture(e: unknown, g: G): boolean;
  onPanResponderGrant(): void;
  onPanResponderMove(e: unknown, g: G): void;
  onPanResponderRelease(e: unknown, g: G): void;
};

async function mount(o: Omit<PanOptions, 'done'>) {
  const { createAnimation } = await import('../src/native/motion');
  const kit = createAnimation(false);
  const log: string[] = [];
  let pan: Pan | undefined;
  const Probe = (): ReactElement | null => {
    pan = kit.usePan({
      ...o,
      onStart: () => log.push('start'),
      onCancel: () => log.push('cancel'),
      done: () => log.push('done'),
    });
    return null;
  };
  await act(async () => createRoot(document.createElement('div')).render(<Probe />));
  return { log, pan: () => pan!, h: () => pan!.handlers as Handlers };
}
const drag = (dx: number, dy = 0, vx = 0): G => ({ dx, dy, vx, vy: 0 });

describe('native usePan', () => {
  it('an edge drag: claimed only from the edge, before the views under the finger; busy only after the release', async () => {
    const p = await mount({ axis: 'x', size: 390, edge: 20, decide: (d, _v, s) => d > s * 0.4 });
    const h = p.h();
    expect(h.onStartShouldSetPanResponderCapture({ nativeEvent: { pageX: 120 } })).toBe(false); // taps stay below
    expect(h.onMoveShouldSetPanResponderCapture(null, drag(40))).toBe(false); // not from the edge
    expect(h.onStartShouldSetPanResponderCapture({ nativeEvent: { pageX: 8 } })).toBe(false);
    expect(h.onMoveShouldSetPanResponderCapture(null, drag(3, 30))).toBe(false); // a scroll
    expect(h.onMoveShouldSetPanResponderCapture(null, drag(30, 4))).toBe(true);
    expect(h.onMoveShouldSetPanResponder(null, drag(30, 4))).toBe(false); // edge drags only by capture
    await act(async () => h.onPanResponderGrant());
    expect(p.log).toEqual(['start']);
    expect(p.pan().busy).toBe(false); // the finger drags: nothing unmounts or stops taking touches
    await act(async () => h.onPanResponderMove(null, drag(250)));
    expect(p.pan().busy).toBe(false);
    await act(async () => h.onPanResponderRelease(null, drag(250)));
    expect(p.pan().busy).toBe(true); // sliding out
    expect(p.log).toEqual(['start']);
    await act(async () => finish.shift()!());
    expect(p.pan().busy).toBe(false);
    expect(p.log).toEqual(['start', 'done']);
  });

  it('released early it settles back; a sheet takes its drag from the handle without capture', async () => {
    const p = await mount({ axis: 'x', size: 390, edge: 20, decide: (d, _v, s) => d > s * 0.4 });
    p.h().onStartShouldSetPanResponderCapture({ nativeEvent: { pageX: 5 } });
    await act(async () => p.h().onPanResponderGrant());
    await act(async () => p.h().onPanResponderRelease(null, drag(60)));
    expect(p.pan().busy).toBe(true);
    await act(async () => finish.shift()!());
    expect(p.log).toEqual(['start', 'cancel']);
    expect(p.pan().busy).toBe(false);

    const s = await mount({ axis: 'y', size: 500, decide: () => true });
    expect(s.h().onMoveShouldSetPanResponderCapture(null, drag(0, 30))).toBe(false);
    expect(s.h().onMoveShouldSetPanResponder(null, drag(0, 30))).toBe(true);
    expect(s.h().onMoveShouldSetPanResponder(null, drag(30, 4))).toBe(false);
  });
});
