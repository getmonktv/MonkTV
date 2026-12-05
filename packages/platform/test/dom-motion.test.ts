// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAnimation } from '../src/dom/motion';

afterEach(() => vi.unstubAllGlobals());

const reduce = (on: boolean): void => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: on && q.indexOf('reduce') >= 0 }) as MediaQueryList);
};

describe('DOM animation kit', () => {
  it('animates nothing on a slow device', () => {
    const a = createAnimation(true);
    expect(a.on).toBe(false);
    const s = a.useTo({ y: -6, scale: 1.04 }, 140) as Record<string, unknown>;
    expect(Object.keys(s).filter((k) => k.indexOf('transition') === 0)).toEqual([]);
    expect(s.transform).toEqual([{ translateX: 0 }, { translateY: -6 }, { scale: 1.04 }]);
    expect(a.useFrom({ opacity: 0 }, 220)).toBeUndefined();
    expect(a.usePulse()).toBeUndefined();
  });

  it('eases to a value, plays an entrance once and pulses when on', () => {
    reduce(false);
    const a = createAnimation(false);
    expect(a.useTo({ opacity: 0.5 }, 140)).toMatchObject({
      opacity: 0.5,
      transitionDuration: '140ms',
      transitionProperty: 'opacity, transform',
    });
    // Capped at a held press's sink, the longest easing (500 ms).
    expect(a.useTo({ opacity: 1 }, 900)).toMatchObject({ transitionDuration: '500ms' });
    const from = a.useFrom({ x: 24, opacity: 0 }, 220);
    expect(from).toBeDefined();
    expect(a.useFrom({ x: 24, opacity: 0 }, 220)).toBe(from); // made once
    expect(a.usePulse()).toBeDefined();
  });

  it('the user switch turns it off like a slow device', () => {
    reduce(false);
    const a = createAnimation(false);
    a.setOff(true);
    expect(a.on).toBe(false);
    expect(a.useFrom({ opacity: 0 }, 220)).toBeUndefined();
    expect(Object.keys(a.useTo({ opacity: 1 }, 140) as object)).toEqual(['opacity']);
    a.setOff(false);
    expect(a.on).toBe(true);
  });

  it('reduced motion: opacity still fades, nothing moves, no pulse', () => {
    reduce(true);
    const a = createAnimation(false);
    expect(a.reduced).toBe(true);
    expect(a.useTo({ y: -6 }, 140)).toMatchObject({ transitionProperty: 'opacity' });
    // The slide is dropped: the same keyframes as a plain fade.
    expect(a.useFrom({ x: 24, opacity: 0 }, 220)).toBe(a.useFrom({ opacity: 0 }, 220));
    expect(a.usePulse()).toBeUndefined();
  });

  it('a pan is inert: a slide ends at once', () => {
    const a = createAnimation(false);
    const done = vi.fn();
    const p = a.usePan({ axis: 'x', size: 390, decide: () => true, done });
    expect(p.handlers).toEqual({});
    p.slide();
    expect(done).toHaveBeenCalledTimes(1);
  });
});
