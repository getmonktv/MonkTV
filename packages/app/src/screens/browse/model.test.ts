import { describe, expect, it } from 'vitest';
import type { Title } from '@monktv/catalog';
import {
  DEFAULT_FILTERS,
  MAX_PAGES,
  addPage,
  decades,
  failPage,
  filterDef,
  filterId,
  filtersOf,
  gridFit,
  isDefault,
  rowSpecs,
} from './model';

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

  it('maps the filters to a TMDB discover row (the catalog turns it into the query)', () => {
    expect(filterDef('movie', DEFAULT_FILTERS)).toEqual({ kind: 'discover', type: 'movie', sort: 'popular' });
    expect(filterDef('series', { sort: 'rated', genre: 10759, from: 2010, to: 2019, rating: 7 })).toEqual({
      kind: 'discover',
      type: 'series',
      sort: 'rated',
      genre: 10759,
      years: { from: 2010, to: 2019 },
      rating: 7,
    });
    // "Older": only an end; the current decade: only a start.
    expect(filterDef('movie', { sort: 'oldest', to: 1969 }).years).toEqual({ to: 1969 });
    expect(filterDef('movie', { sort: 'newest', from: 2020 }).years).toEqual({ from: 2020 });
  });

  it('offers the current decade, the five before it and older', () => {
    expect(decades(2026)).toEqual([
      { from: 2020 },
      { from: 2010, to: 2019 },
      { from: 2000, to: 2009 },
      { from: 1990, to: 1999 },
      { from: 1980, to: 1989 },
      { from: 1970, to: 1979 },
      { to: 1969 },
    ]);
  });

  it('reads filters back from params, dropping what it does not know', () => {
    const f = { sort: 'oldest' as const, genre: 28, from: 1990, to: 1999, rating: 6 };
    expect(filtersOf({ type: 'movie', ...f })).toEqual(f);
    expect(filtersOf({ sort: 'loudest', genre: 'x', rating: -1 })).toEqual(DEFAULT_FILTERS);
    expect(isDefault(filtersOf({}))).toBe(true);
    expect(isDefault({ sort: 'popular', rating: 7 })).toBe(false);
  });

  it('gives a row and its View all grid the same id, and other filters another', () => {
    const popular = rowSpecs('movie').find((r) => r.key === 'popular')!;
    expect('filters' in popular && filterId('movie', popular.filters)).toBe(filterId('movie', DEFAULT_FILTERS));
    expect(filterId('movie', { sort: 'popular', genre: 28 })).not.toBe(
      filterId('series', { sort: 'popular', genre: 28 }),
    );
  });

  it('has a finite first screen: four lists, then six genres', () => {
    expect(rowSpecs('movie').map((r) => r.key)).toEqual([
      'trending',
      'popular',
      'new',
      'rated',
      'genre-28',
      'genre-35',
      'genre-80',
      'genre-18',
      'genre-878',
      'genre-53',
    ]);
    expect(rowSpecs('series')[2]).toEqual({ key: 'airing', row: 'on-the-air' });
  });
});
