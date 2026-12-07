import { describe, expect, it } from 'vitest';
import { offsetOf, spanOf } from './rowWindow';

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
});
