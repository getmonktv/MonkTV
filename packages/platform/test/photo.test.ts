import { describe, expect, it } from 'vitest';
import { squareCrop } from '../src/common';

describe('a profile photo', () => {
  it('is the centre square, scaled down to the avatar and never up', () => {
    // A phone's 4032×3024 landscape photo.
    expect(squareCrop(4032, 3024, 256)).toEqual({ x: 504, y: 0, size: 3024, out: 256 });
    // Portrait, odd margins rounded down.
    expect(squareCrop(1080, 1921, 256)).toEqual({ x: 0, y: 420, size: 1080, out: 256 });
    // Smaller than the avatar: kept at its own size.
    expect(squareCrop(120, 200, 256)).toEqual({ x: 0, y: 40, size: 120, out: 120 });
    // An empty image still gives a drawable pixel.
    expect(squareCrop(0, 0, 256)).toEqual({ x: 0, y: 0, size: 1, out: 1 });
  });
});
