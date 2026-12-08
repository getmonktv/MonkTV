import { describe, expect, it } from 'vitest';
import { sheetAt, sheetEnd } from '../src/ui/motion';

describe('sheet drag', () => {
  it('closes past a quarter of its height or on a flick down; a short drag or a flick up stays', () => {
    expect(sheetEnd(110, 0.1, 400)).toBe(true);
    expect(sheetEnd(90, 0.1, 400)).toBe(false);
    expect(sheetEnd(30, 0.8, 400)).toBe(true);
    expect(sheetEnd(30, -0.8, 400)).toBe(false);
    expect(sheetEnd(0, 0, 400)).toBe(false);
  });
});

describe('sheet exit', () => {
  it('rests in place while open', () => {
    expect(sheetAt(true, 500, false, false)).toEqual({ x: 0, y: 0, opacity: 1 });
    expect(sheetAt(false, 744, false, true)).toEqual({ x: 0, y: 0, opacity: 1 });
  });

  it('slides fully off: down on phones, right on wide screens, never fading', () => {
    expect(sheetAt(true, 500, true, false)).toEqual({ x: 0, y: 500, opacity: 1 });
    expect(sheetAt(false, 744, true, false)).toEqual({ x: 744, y: 0, opacity: 1 });
  });

  it('under reduced motion fades out in place', () => {
    expect(sheetAt(true, 500, true, true)).toEqual({ x: 0, y: 0, opacity: 0 });
    expect(sheetAt(false, 744, true, true)).toEqual({ x: 0, y: 0, opacity: 0 });
  });
});
