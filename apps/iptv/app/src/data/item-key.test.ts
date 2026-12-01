import { describe, expect, it } from 'vitest';
import { isWatchedProgress } from '@monktv/catalog-store';
import type { ItemRef, ProgressEntry } from '../contracts';
import { episodeKeyOf, itemKeyOf, refOfKey, shouldResume } from './item-key';

const p = (pos: number, dur: number, at = 0): ProgressEntry => ({ pos, dur, at });
const ref: ItemRef = { source: 'src_x', kind: 'series', rid: 7 };

describe('watched rule', () => {
  it('pos ≥ 90 % of dur or < 120 s left', () => {
    expect(isWatchedProgress(undefined)).toBe(false);
    expect(isWatchedProgress(p(5399, 6000))).toBe(false);
    expect(isWatchedProgress(p(5400, 6000))).toBe(true);   // 90 %
    expect(isWatchedProgress(p(800, 1000))).toBe(false);
    expect(isWatchedProgress(p(881, 1000))).toBe(true);    // 119 s left, below 90 %
    expect(isWatchedProgress(p(880, 1000))).toBe(false);   // exactly 120 s left
    expect(isWatchedProgress(p(10, 0))).toBe(false);       // unknown duration
  });
});

describe('resume prompt thresholds', () => {
  it('only when 60 s < pos and not watched', () => {
    expect(shouldResume(undefined, false)).toBe(false);
    expect(shouldResume(p(59, 3600), false)).toBe(false);
    expect(shouldResume(p(60, 3600), false)).toBe(false);
    expect(shouldResume(p(61, 3600), false)).toBe(true);
    expect(shouldResume(p(1800, 3600), true)).toBe(false);
  });
});

describe('keys', () => {
  it('round-trips ItemKeys and builds EpisodeKeys', () => {
    expect(itemKeyOf(ref)).toBe('src_x|series|7');
    expect(episodeKeyOf(ref, 101)).toBe('src_x|series|7|e|101');
    expect(refOfKey('src_x|series|7')).toEqual(ref);
    expect(refOfKey('src_x|movie|abc')).toEqual({ source: 'src_x', kind: 'movie', rid: 'abc' });
    expect(refOfKey('src_x|series|7|e|101')).toBeUndefined();
    expect(refOfKey('garbage')).toBeUndefined();
  });
});
