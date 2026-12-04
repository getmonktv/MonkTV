// The player's gesture recognizer: taps wait for a possible second one, quick taps keep double-tapping, a still finger
// holds, a vertical drag slides on its side.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGestures, DOUBLE_TAP_MS, HOLD_MS } from '../src/gestures';
import type { GestureOptions } from '../src/types';

function setup(take = true, hold = take) {
  const log: string[] = [];
  const o: GestureOptions = {
    width: 800,
    height: 400,
    onTap: () => log.push('tap'),
    onDoubleTap: (x) => log.push(`double:${x}`),
    onHold: () => {
      log.push('hold');
      return hold;
    },
    onHoldEnd: () => log.push('holdEnd'),
    onSlideStart: (side) => {
      log.push(`slide:${side}`);
      return take;
    },
    onSlide: (d) => log.push(`d:${d}`),
    onSlideEnd: () => log.push('slideEnd'),
  };
  return { log, g: createGestures(() => o) };
}

describe('player gestures', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('a tap fires once no second tap came', () => {
    const { log, g } = setup();
    g.down(100);
    g.up();
    expect(log).toEqual([]);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(log).toEqual(['tap']);
  });

  it('two quick taps are a double tap, and each quick tap after it another', () => {
    const { log, g } = setup();
    for (const x of [600, 600, 600]) {
      g.down(x);
      g.up();
      vi.advanceTimersByTime(100);
    }
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(log).toEqual(['double:0.75', 'double:0.75']);
    g.down(100); // after a pause: a tap again
    g.up();
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(log).toEqual(['double:0.75', 'double:0.75', 'tap']);
  });

  it('a still finger holds until it lifts, with no tap', () => {
    const { log, g } = setup();
    g.down(400);
    vi.advanceTimersByTime(HOLD_MS);
    g.move(3, 2); // within the slop
    g.up();
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(log).toEqual(['hold', 'holdEnd']);
  });

  it('a vertical drag slides on the side it started, up positive', () => {
    const { log, g } = setup();
    g.down(100);
    g.move(2, -40);
    g.move(2, -200);
    g.up();
    vi.advanceTimersByTime(HOLD_MS + DOUBLE_TAP_MS);
    expect(log).toEqual(['slide:left', 'd:0.1', 'd:0.5', 'slideEnd']);
  });

  it('a refused slide or hold, a sideways drag and a cancel do nothing more', () => {
    const { log, g } = setup(false);
    g.down(700);
    g.move(0, 50);
    g.move(0, 80);
    g.up();
    g.down(700);
    vi.advanceTimersByTime(HOLD_MS);
    g.up();
    g.down(700);
    g.move(60, 5);
    g.up();
    g.down(700);
    g.cancel();
    vi.advanceTimersByTime(HOLD_MS + DOUBLE_TAP_MS);
    expect(log).toEqual(['slide:right', 'hold']);
  });

  it('after a refused hold (a live channel), the resting finger can still slide', () => {
    const { log, g } = setup(true, false);
    g.down(100);
    vi.advanceTimersByTime(HOLD_MS);
    g.move(0, -40);
    g.up();
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(log).toEqual(['hold', 'slide:left', 'd:0.1', 'slideEnd']);
  });
});
