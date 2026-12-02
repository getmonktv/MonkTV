import { describe, expect, it } from 'vitest';
import { sheetEnd } from '../src/ui/motion';

describe('sheet drag', () => {
  it('closes past a quarter of its height or on a flick down; a short drag or a flick up stays', () => {
    expect(sheetEnd(110, 0.1, 400)).toBe(true);
    expect(sheetEnd(90, 0.1, 400)).toBe(false);
    expect(sheetEnd(30, 0.8, 400)).toBe(true);
    expect(sheetEnd(30, -0.8, 400)).toBe(false);
    expect(sheetEnd(0, 0, 400)).toBe(false);
  });
});
