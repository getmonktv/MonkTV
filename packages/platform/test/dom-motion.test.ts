// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_MS, heldSweep, sweepLegs } from '../src/common';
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

  it('the sweep: the wipe is the whole ring in its two halves; a third is 240 ms split by angle', () => {
    const plan = (a: number, b: number) => sweepLegs(a, b).map((l) => [l.half, l.from, l.to, l.ms, l.delay, l.curve]);
    expect(plan(0, 360)).toEqual([
      [0, 0, 180, 270, 0, 'wipeIn'],
      [1, 0, 180, 300, 270, 'wipeOut'],
    ]);
    expect(plan(0, 120)).toEqual([[0, 0, 120, 240, 0, 'wipeOut']]);
    // ⅓ → ⅔ crosses 180°: 60° + 60°, 120 + 120 ms, back to back.
    expect(plan(120, 240)).toEqual([
      [0, 120, 180, 120, 0, 'wipeOut'],
      [1, 0, 60, 120, 120, 'wipeOut'],
    ]);
    // A kids profile's ⅓ → whole: 60° + 180°, 60 + 180 ms.
    expect(plan(120, 360)).toEqual([
      [0, 120, 180, 60, 0, 'wipeOut'],
      [1, 0, 180, 180, 60, 'wipeOut'],
    ]);
    expect(plan(240, 360)).toEqual([[1, 60, 180, 240, 0, 'wipeOut']]);
    // Down or nowhere: nothing turns (a smaller angle snaps).
    expect(plan(240, 120)).toEqual([]);
    expect(plan(120, 120)).toEqual([]);
    for (const [a, b] of [
      [0, 360],
      [0, 120],
      [120, 240],
      [120, 360],
      [240, 360],
      [0, 240],
    ] as const)
      for (const l of sweepLegs(a, b)) expect(l.ms).toBeLessThanOrEqual(MAX_MS);
    // Held: each half's rotor at its own angle, the drawing turned back inside it.
    expect(heldSweep(240)).toMatchObject({
      clipped: true,
      rotor1: { transform: [{ rotate: '180deg' }] },
      inner1: { transform: [{ rotate: '-180deg' }] },
      rotor2: { transform: [{ rotate: '60deg' }] },
    });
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
