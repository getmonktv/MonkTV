import { afterEach, describe, expect, it, vi } from 'vitest';
import { lru } from '../src/lru';

afterEach(() => {
  vi.useRealTimers();
});

describe('lru', () => {
  it('keeps the most recently used entries, a read counting as a use', () => {
    const gone: string[] = [];
    const c = lru<string, number>(2, { drop: (k) => gone.push(k) });
    c.set('a', 1);
    c.set('b', 2);
    expect(c.get('a')).toBe(1);
    c.set('c', 3);
    expect(c.get('b')).toBeUndefined();
    expect([c.get('a'), c.get('c'), c.size]).toEqual([1, 3, 2]);
    expect(gone).toEqual(['b']);
    // A write over a key replaces it without telling `drop`.
    c.set('a', 4);
    expect([c.get('a'), c.size, gone]).toEqual([4, 2, ['b']]);
  });

  it('bounds the total weight and always keeps the newest entry', () => {
    const c = lru<string, number[]>(5, { weigh: (v) => v.length });
    c.set('a', [1, 2]);
    c.set('b', [1, 2]);
    c.set('c', [1, 2]);
    expect([c.get('a'), c.size]).toEqual([undefined, 2]);
    c.set('big', [1, 2, 3, 4, 5, 6, 7]);
    expect([c.size, c.get('big')?.length]).toEqual([1, 7]);
  });

  it('forgets expired entries on read and sweeps them on write', () => {
    vi.useFakeTimers();
    const gone: string[] = [];
    const c = lru<string, number>(10, { ttl: 1000, drop: (k) => gone.push(k) });
    c.set('a', 1);
    c.set('b', 2);
    vi.advanceTimersByTime(600);
    c.set('c', 3);
    vi.advanceTimersByTime(600);
    expect(c.get('a')).toBeUndefined();
    c.set('d', 4);
    expect([c.size, gone]).toEqual([2, ['a', 'b']]);
    expect(c.get('c')).toBe(3);
  });
});
