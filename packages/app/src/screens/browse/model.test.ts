import { describe, expect, it } from 'vitest';
import type { Title } from '@monktv/catalog';
import { MAX_PAGES, addPage, failPage, gridFit } from './model';

const t = (n: number): Title => ({ id: `tmdb:movie:${n}`, type: 'movie', name: `Movie ${n}` });

describe('browse model', () => {
  it('fits posters of at least the token width and fills the area', () => {
    expect(gridFit(1340, 200, 20)).toEqual({ cols: 6, cell: 206 });
    expect(gridFit(358, 108, 10)).toEqual({ cols: 3, cell: 112 });
    expect(gridFit(50, 108, 10)).toEqual({ cols: 1, cell: 50 });
  });

  it('adds pages without duplicates and ends on a page with nothing new', () => {
    const one = addPage(undefined, [t(1), t(2), t(2)], 1, false);
    expect(one.titles.map((x) => x.id)).toEqual(['tmdb:movie:1', 'tmdb:movie:2']);
    expect(one.done).toBe(false);
    const two = addPage(one, [t(2), t(3)], 2, false);
    expect(two.titles).toHaveLength(3);
    expect(two.page).toBe(2);
    expect(addPage(two, [t(1), t(3)], 3, false).done).toBe(true);
    expect(addPage(two, [], 3, false).done).toBe(true);
  });

  it('has one page for a ranked list and stops at the page limit', () => {
    expect(addPage(undefined, [t(1)], 1, true).done).toBe(true);
    expect(addPage(undefined, [t(1)], MAX_PAGES, false).done).toBe(true);
  });

  it('keeps titles when a later page fails and marks an empty list failed', () => {
    const one = addPage(undefined, [t(1)], 1, false);
    expect(failPage(one, 2)).toEqual({ ...one, done: true });
    expect(failPage(undefined, 1)).toEqual({ titles: [], page: 1, done: true, failed: true });
  });
});
