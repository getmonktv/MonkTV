// The player's gesture recognizer: taps wait for a possible second one, quick taps keep double-tapping, a still finger
// holds, a vertical drag slides on its side, a horizontal one scrubs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGestures, DOUBLE_TAP_MS, HOLD_MS } from '../src/gestures';
import type { GestureOptions } from '../src/types';

function setup(take = true, hold = take, scrub = take) {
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
    onHoldSlide: (d) => log.push(`h:${d}`),
    onHoldEnd: () => log.push('holdEnd'),
    onSlideStart: (side) => {
      log.push(`slide:${side}`);
      return take;
    },
    onSlide: (d) => log.push(`d:${d}`),
    onSlideEnd: () => log.push('slideEnd'),
    onScrubStart: () => {
      log.push('scrub');
      return scrub;
    },
    onScrub: (d) => log.push(`x:${d}`),
    onScrubEnd: (commit) => log.push(`scrubEnd:${commit}`),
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

  it('a still finger holds until it lifts, with no tap; moved while held, it reports how far up', () => {
    const { log, g } = setup();
    g.down(400);
    vi.advanceTimersByTime(HOLD_MS);
    g.move(3, -80);
    g.up();
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(log).toEqual(['hold', 'h:0.2', 'holdEnd']);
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

  it('a refused slide, hold or scrub and a cancel do nothing more', () => {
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
    expect(log).toEqual(['slide:right', 'hold', 'scrub']);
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

  it('a horizontal drag scrubs until it lifts; a drag the system takes ends without a commit; refused, nothing', () => {
    let { log, g } = setup();
    g.down(400);
    g.move(40, 5);
    g.move(200, 30);
    g.up();
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(log).toEqual(['scrub', 'x:0.05', 'x:0.25', 'scrubEnd:true']);
    ({ log, g } = setup());
    g.down(400);
    g.move(-80, 0);
    g.cancel();
    expect(log).toEqual(['scrub', 'x:-0.1', 'scrubEnd:false']);
    ({ log, g } = setup(true, true, false));
    g.down(400);
    g.move(80, 0);
    g.move(120, 0);
    g.up();
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(log).toEqual(['scrub']);
  });
});
