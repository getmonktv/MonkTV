import { describe, expect, it } from 'vitest';
import { aheadOf, cover, holds, offsetOf, poolOf, spanOf } from './rowWindow';

const N = 300_000;
const ROW = 70;
const view = (y: number, speed = 0) => ({ y, height: 700, speed });

describe('a list of same-height rows draws only what is near the view', () => {
  it('draws the rows in view and a margin, by blocks of 8, the same however long the list', () => {
    expect(spanOf(N, ROW, 0, view(0), -1)).toEqual({ from: 0, to: 16 });
    // 10 rows in view at row 1000: 998..1012, in blocks.
    expect(spanOf(N, ROW, 0, view(1000 * ROW), -1)).toEqual({ from: 992, to: 1016 });
    expect(spanOf(30, ROW, 0, view(0), -1)).toEqual({ from: 0, to: 16 });
    expect(spanOf(10, ROW, 0, view(0), -1)).toEqual({ from: 0, to: 10 });
    expect(spanOf(0, ROW, 0, view(0), -1)).toEqual({ from: 0, to: 0 });
  });

  it('moves only when the view crosses a block', () => {
    expect(spanOf(N, ROW, 0, view(1000 * ROW + 100), -1)).toEqual(spanOf(N, ROW, 0, view(1000 * ROW), -1));
  });

  it('draws ahead of a fling, at most a viewport, on its side', () => {
    // 5 points per ms down: 750 points ahead, capped at the 700 of the view.
    expect(spanOf(N, ROW, 0, view(1000 * ROW, 5), -1)).toEqual({ from: 992, to: 1024 });
    expect(spanOf(N, ROW, 0, view(1000 * ROW, -5), -1)).toEqual({ from: 984, to: 1016 });
  });

  it('keeps the focused row and its neighbours drawn while a glide brings them in, never a far one', () => {
    expect(spanOf(N, ROW, 0, view(1000 * ROW), 1017)).toEqual({ from: 992, to: 1019 });
    expect(spanOf(N, ROW, 0, view(1000 * ROW), 99_999)).toEqual({ from: 992, to: 1016 });
  });

  it('places a row at 40 % of the view, within the list', () => {
    expect(offsetOf(N, ROW, 10, 700, 1000, 0.4)).toBe(10 + 1000 * ROW - 252);
    expect(offsetOf(N, ROW, 10, 700, 0, 0.4)).toBe(0);
    expect(offsetOf(N, ROW, 10, 700, N - 1, 0.4)).toBe(N * ROW + 20 - 700);
  });

  it('rests the last row above a bar that covers the bottom 64 of the view', () => {
    const y = offsetOf(N, ROW, 10, 700 - 64, N - 1, 0.4);
    expect(10 + N * ROW + 10 - y).toBe(700 - 64);
  });

  it('recycles a pool of cells that holds any span it draws', () => {
    const pool = poolOf(ROW, 700);
    for (const speed of [0, 5, -5])
      for (const focus of [-1, 1017, 1030]) {
        const s = spanOf(N, ROW, 0, view(1000 * ROW + 33, speed), focus);
        expect(s.to - s.from).toBeLessThanOrEqual(pool);
      }
  });

  it('a scroll frame draws only the rows in view it misses, keeping those drawn ahead', () => {
    const need = { from: 1000, to: 1016 };
    expect(holds({ from: 992, to: 1024 }, need)).toBe(true);
    expect(holds({ from: 992, to: 1008 }, need)).toBe(false);
    // Down: the rows behind leave, those ahead stay.
    expect(cover({ from: 984, to: 1030 }, need, true, 64)).toEqual({ from: 1000, to: 1030 });
    // Up, and a jump far away: only what is in view.
    expect(cover({ from: 980, to: 1010 }, need, false, 64)).toEqual({ from: 980, to: 1016 });
    expect(cover({ from: 50, to: 80 }, need, true, 64)).toEqual(need);
    // Never more than the pool.
    expect(cover({ from: 990, to: 2000 }, need, true, 64)).toEqual({ from: 1000, to: 1064 });
  });

  it('reads ahead of a scroll by its speed, at most 200 rows, nothing at rest', () => {
    expect(aheadOf(N, ROW, 0, view(1000 * ROW))).toBe(-1);
    // Down at 1.4 points/ms: 20 rows past the bottom row (1010).
    expect(aheadOf(N, ROW, 0, view(1000 * ROW, 1.4))).toBe(1030);
    // Up, a fast fling: 200 rows above the top.
    expect(aheadOf(N, ROW, 0, view(1000 * ROW, -50))).toBe(800);
    expect(aheadOf(N, ROW, 0, view(10 * ROW, -50))).toBe(0);
    expect(aheadOf(1020, ROW, 0, view(1000 * ROW, 50))).toBe(1019);
  });
});
