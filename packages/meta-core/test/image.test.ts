import { describe, expect, it } from 'vitest';
import { imageUrl, imageWidth } from '../src/index';
import type { DeviceClass, ImageSlot } from '../src/index';

const T = 'https://image.tmdb.org/t/p/';
// §4.5 table: slot → [tv-low, tv, phone, tablet, desktop]
const TABLE: [ImageSlot, [string, string, string, string, string]][] = [
  ['poster', ['w185', 'w342', 'w342', 'w342', 'w342']],
  ['poster-focused', ['w342', 'w500', 'w500', 'w500', 'w500']],
  ['backdrop', ['w780', 'w1280', 'w780', 'w780', 'w1280']],
  ['cast', ['w185', 'w185', 'w185', 'w185', 'w185']],
  ['still', ['w300', 'w300', 'w300', 'w300', 'w300']],
  ['logo', ['w300', 'w300', 'w300', 'w300', 'w500']],
];
const CLASSES: DeviceClass[] = ['tv-low', 'tv', 'phone', 'tablet', 'desktop'];

describe('imageUrl §4.5 table', () => {
  for (const [slot, sizes] of TABLE) {
    CLASSES.forEach((dc, i) => {
      it(`${slot} on ${dc} → ${sizes[i]}`, () => {
        expect(imageUrl({ host: 'tmdb', path: '/abc.jpg' }, slot, dc)).toBe(`${T}${sizes[i]}/abc.jpg`);
      });
    });
  }
  it('never returns original', () => {
    for (const [slot] of TABLE) for (const dc of CLASSES) expect(imageUrl({ host: 'tmdb', path: '/x.jpg' }, slot, dc)).not.toMatch(/original/);
  });
  it('phone/tablet posters follow PixelRatio × slot within w185-w342', () => {
    expect(imageWidth('poster', 'phone', { slotWidth: 60, pixelRatio: 2 })).toBe(185);
    expect(imageWidth('poster', 'phone', { slotWidth: 110, pixelRatio: 2 })).toBe(342);
    expect(imageWidth('poster', 'tablet', { slotWidth: 160, pixelRatio: 3 })).toBe(342);
    expect(imageWidth('poster', 'tv-low', { slotWidth: 160, pixelRatio: 3 })).toBe(185);
  });
  it('phone/tablet posters: a needed width of exactly 185, just above it and above 342', () => {
    const width = (slotWidth: number, pixelRatio?: number) => (['phone', 'tablet'] as const).map((d) => imageWidth('poster', d, pixelRatio === undefined ? { slotWidth } : { slotWidth, pixelRatio }));
    for (const [slot, ratio] of [[185, undefined], [92.5, 2], [185, 0], [1, 1], [154.5, 1]] as const) expect(width(slot, ratio)).toEqual([185, 185]);
    for (const [slot, ratio] of [[185.5, undefined], [93, 2], [342, 1], [342.5, 1], [800, 3], [0, 3]] as const) expect(width(slot, ratio)).toEqual([342, 342]);
    expect(imageWidth('poster-focused', 'phone', { slotWidth: 10 })).toBe(500);
    expect(imageWidth('poster', 'desktop', { slotWidth: 10 })).toBe(342);
  });
  it('tmdb paths without a leading slash', () => {
    expect(imageUrl({ host: 'tmdb', path: 'abc.jpg' }, 'cast', 'tv')).toBe(`${T}w185/abc.jpg`);
  });
});

describe('provider URL rewrite', () => {
  it('swaps the size segment of image.tmdb.org URLs', () => {
    const u = 'https://image.tmdb.org/t/p/w600_and_h900_bestv2/q719jXXEzOoYaps6babgKnONONX.jpg';
    expect(imageUrl(u, 'poster', 'tv-low')).toBe('https://image.tmdb.org/t/p/w185/q719jXXEzOoYaps6babgKnONONX.jpg');
    expect(imageUrl(u, 'poster', 'tv')).toBe('https://image.tmdb.org/t/p/w342/q719jXXEzOoYaps6babgKnONONX.jpg');
    expect(imageUrl({ host: 'provider', path: u }, 'poster-focused', 'desktop')).toBe('https://image.tmdb.org/t/p/w500/q719jXXEzOoYaps6babgKnONONX.jpg');
    expect(imageUrl('http://image.tmdb.org/t/p/original/a.png', 'backdrop', 'tv')).toBe('http://image.tmdb.org/t/p/w1280/a.png');
    expect(imageUrl('https://IMAGE.TMDB.ORG/t/p/w500/a.jpg', 'cast', 'phone')).toBe('https://IMAGE.TMDB.ORG/t/p/w185/a.jpg');
  });
  it('leaves other hosts unchanged', () => {
    for (const u of ['http://logos.example.test/rai1.png', 'https://images.metahub.space/poster/medium/tt0111161/img', 'https://cdn.example.test/t/p/w600/x.jpg']) {
      expect(imageUrl(u, 'poster', 'tv-low')).toBe(u);
    }
    expect(imageUrl({ host: 'metahub', path: 'https://images.metahub.space/logo/medium/tt1/img' }, 'logo', 'tv')).toBe('https://images.metahub.space/logo/medium/tt1/img');
  });
});
