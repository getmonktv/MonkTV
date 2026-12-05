import { describe, expect, it } from 'vitest';
import { offsetToShow } from '../src/ui/reveal';

describe('offsetToShow (as ARVIO: only a cut-off item moves the list, by the part that is cut off)', () => {
  it('in view: nothing moves', () => {
    expect(offsetToShow(0, 1000, 400, 100, 50)).toBe(0);
    expect(offsetToShow(300, 1000, 900, 100, 50)).toBe(300);
  });
  it('cut off below: the list moves up just enough, the margin included', () => {
    expect(offsetToShow(0, 1000, 950, 100, 50)).toBe(100);
  });
  it('cut off above: the list moves down to it, never past the top', () => {
    expect(offsetToShow(500, 1000, 450, 100, 50)).toBe(400);
    expect(offsetToShow(30, 1000, 10, 100, 50)).toBe(0);
  });
});
