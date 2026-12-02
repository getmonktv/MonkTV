import { describe, expect, it } from 'vitest';
import type { Catalog, Row, Title } from '@monktv/catalog';
import { WALK, cachedRows, loadedRows, mountedRows } from './model';

const t = (n: number): Title => ({ id: `tmdb:movie:${n}`, type: 'movie', name: `Movie ${n}` });
const sorted = (s: Set<number>): number[] => [...s].sort((a, b) => a - b);

describe('mountedRows', () => {
  const none = (): boolean => false;
  it('while every row loads, the walk stops WALK rows past the view (it used to reach the last row)', () => {
    const keys = mountedRows(none, 20, { from: 0, to: 1 }, { from: 0, to: 1 }, -1, false);
    expect(Math.max(...keys)).toBe(1 + 1 + WALK);
    expect(sorted(keys)).toEqual([0, 1, 2, 4]);
    // Touch: one more row below the rested view.
    const touch = mountedRows(none, 20, { from: 0, to: 1 }, { from: 0, to: 1 }, -1, true);
    expect(sorted(touch)).toEqual([0, 1, 2, 3, 5]);
  });

  it("Down's target past rows that still load is mounted", () => {
    const ready = (i: number): boolean => i !== 2 && i !== 3;
    expect(mountedRows(ready, 20, { from: 0, to: 1 }, { from: 0, to: 1 }, 1, false).has(4)).toBe(true);
    // Up likewise, from further down.
    const up = (i: number): boolean => i < 6 || i > 7;
    expect(mountedRows(up, 20, { from: 9, to: 10 }, { from: 9, to: 10 }, 8, false).has(5)).toBe(true);
  });

  it('a held key moves the view, not the rested rows: only the rows in view are added', () => {
    const all = (): boolean => true;
    const keys = mountedRows(all, 20, { from: 6, to: 7 }, { from: 0, to: 1 }, -1, false);
    expect(sorted(keys)).toEqual([0, 1, 2, 6, 7]);
  });
});

describe('cachedRows', () => {
  const row = (id: string, titles: Title[] | undefined, style?: 'top10'): Row => ({
    id,
    title: id,
    ...(style ? { style } : {}),
    load: () => Promise.resolve([]),
    cached: () => titles,
  });
  it('merges the pages the catalog keeps with the rows loaded this session, without the failed ones', () => {
    const rows = [row('a', [t(1)]), row('b', [t(2)], 'top10'), row('c', undefined), row('d', [t(4)])];
    const catalog = { rows: () => rows } as unknown as Catalog;
    loadedRows.set(catalog, {
      a: { titles: [t(1), t(10)], page: 2, done: false },
      d: { titles: [], page: 1, done: true, failed: true },
    });
    const out = cachedRows(catalog);
    expect(Object.keys(out).sort()).toEqual(['a', 'b', 'd']);
    expect(out.a!.page).toBe(2);
    expect(out.b).toEqual({ titles: [t(2)], page: 1, done: true });
    // A failed row loads again; the device still has its first page.
    expect(out.d).toEqual({ titles: [t(4)], page: 1, done: false });
  });
});
