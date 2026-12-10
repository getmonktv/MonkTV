import { describe, expect, it } from 'vitest';
import type { Title } from '@monktv/catalog';
import {
  MAX_PAGES,
  NO_FILTERS,
  addPage,
  decadeYears,
  decades,
  discoverRowDef,
  DISCOVER_ROWS,
  failPage,
  filterDef,
  filterId,
  filtersOf,
  filtersSet,
  forKind,
  gridFit,
  listGone,
  rowSpecs,
  SCAN,
  scanStep,
  watchedIds,
  withMax,
  withMin,
  yearsOf,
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
    // One set of ids per list, grown page by page.
    expect(two.ids).toBe(one.ids);
    expect([...two.ids!]).toEqual(['tmdb:movie:1', 'tmdb:movie:2', 'tmdb:movie:3']);
  });

  it('has one page for a ranked list and stops at the page limit', () => {
    expect(addPage(undefined, [t(1)], 1, true).done).toBe(true);
    expect(addPage(undefined, [t(1)], MAX_PAGES, false).done).toBe(true);
  });

  it('keeps the titles when a page fails, and asks for that page again', () => {
    const one = addPage(undefined, [t(1)], 1, false);
    const f = failPage(one, 2);
    expect(f).toEqual({ titles: one.titles, ids: one.ids, page: 1, done: false, failed: true });
    expect(failPage(undefined, 1)).toEqual({ titles: [], page: 0, done: false, failed: true });
    expect(addPage(f, [t(2)], 2, false).failed).toBeUndefined();
  });

  it('maps the filters to a TMDB discover row (the catalog turns it into the query)', () => {
    // Titles out by today, 50 votes at least (Top rated keeps the catalog's floor).
    expect(filterDef('movie', NO_FILTERS)).toEqual({
      kind: 'discover',
      type: 'movie',
      sort: 'popular',
      released: true,
      votes: 50,
    });
    expect(
      filterDef('series', { sort: 'rated', genres: [10759, 35], any: true, min: 6, max: 8, decade: 2010 }),
    ).toEqual({
      kind: 'discover',
      type: 'series',
      sort: 'rated',
      released: true,
      genres: [10759, 35],
      anyGenre: true,
      rating: 6,
      maxRating: 8,
      years: { from: 2010, to: 2019 },
    });
    // An exact year replaces the decade; an age rating needs films and a country; anime asks for series, its genres
    // in the series' numbering.
    const f = {
      sort: 'newest' as const,
      genres: [28],
      votes: 500,
      decade: 1990,
      year: 1994,
      cert: '14+',
      lang: 'ja',
      hide: true,
    };
    expect(filterDef('movie', f, 'IT')).toMatchObject({
      year: 1994,
      votes: 500,
      cert: { country: 'IT', max: '14+' },
      language: 'ja',
    });
    expect(filterDef('movie', f, 'IT').years).toBeUndefined();
    expect(filterDef('movie', f).cert).toBeUndefined();
    expect(filterDef('anime', f, 'IT')).toMatchObject({ type: 'series', anime: true, genres: [10759] });
    expect(filterDef('anime', f, 'IT').cert).toBeUndefined();
  });

  it('remaps genres when the type changes, dropping those without a counterpart; age ratings only for films', () => {
    const f = { ...NO_FILTERS, genres: [28, 12, 878, 10402, 35], cert: 'PG' };
    expect(forKind(f, 'series')).toEqual({ genres: [10759, 10765, 35] });
    expect(forKind({ ...NO_FILTERS, genres: [10759, 10762, 10768] }, 'movie').genres).toEqual([28, 10751, 10752]);
    expect(forKind({ ...NO_FILTERS, genres: [10759, 10751] }, 'anime').genres).toEqual([28]);
  });

  it('drags the other end of the score along, and knows when a filter is set', () => {
    expect(withMin({ ...NO_FILTERS, max: 6 }, 8)).toMatchObject({ min: 8, max: 8 });
    expect(withMax({ ...NO_FILTERS, min: 7 }, 5)).toMatchObject({ min: 5, max: 5 });
    expect(filtersSet(NO_FILTERS)).toBe(false);
    expect(filtersSet({ ...NO_FILTERS, sort: 'rated' })).toBe(true);
    // Popular picked by hand is a choice too: the grid, not the rows (and the same pages as no sort).
    expect(filtersSet({ ...NO_FILTERS, sort: 'popular' })).toBe(true);
    expect(filterId('movie', { ...NO_FILTERS, sort: 'popular' })).toBe(filterId('movie', NO_FILTERS));
    expect(filterDef('movie', NO_FILTERS).sort).toBe('popular');
    expect(filtersSet({ ...NO_FILTERS, hide: true })).toBe(true);
  });

  it('offers five decades and the years before them, then the years of one', () => {
    expect(decades(2026)).toEqual([2020, 2010, 2000, 1990, 1980, 1950]);
    expect(decadeYears(1950, 2026)).toEqual({ from: 1950, to: 1979 });
    expect(decadeYears(2020, 2026)).toEqual({ from: 2020, to: 2026 });
    expect(yearsOf(2020, 2026)).toEqual([2026, 2025, 2024, 2023, 2022, 2021, 2020]);
  });

  it("builds Search's Discover rows", () => {
    expect(DISCOVER_ROWS.map((r) => r.key)).toEqual(['trending', 'year', 'rated', 'new', 'gems']);
    expect(discoverRowDef('anime', DISCOVER_ROWS[3])).toMatchObject({
      type: 'series',
      anime: true,
      votes: 10,
      days: 90,
    });
    expect(discoverRowDef('movie', DISCOVER_ROWS[2])).toMatchObject({ sort: 'rated', votes: 1000 });
  });

  it("reads a row's View all back from params, dropping what it does not know", () => {
    expect(filtersOf({ type: 'movie', sort: 'rated', genre: 28 })).toEqual({ sort: 'rated', genres: [28] });
    expect(filtersOf({ sort: 'loudest', genre: 'x' })).toEqual(NO_FILTERS);
  });

  it('ticks films watched and series started; with films, films watched only', () => {
    const film = { id: 'tmdb:movie:1', type: 'movie' as const, name: 'A' };
    const show = { id: 'tmdb:tv:2', type: 'series' as const, name: 'B' };
    const entries = {
      'tmdb:movie:1': { title: film, watched: true },
      'tmdb:tv:2': { title: show, watched: false },
      'tmdb:tv:2:1:3': { title: show, position: 300 },
      'tmdb:movie:5': { title: { ...film, id: 'tmdb:movie:5' }, position: 30 },
    };
    expect(watchedIds(entries)).toBe('tmdb:movie:1 tmdb:tv:2');
    expect(watchedIds(entries, true)).toBe('tmdb:movie:1');
  });

  it('gives a row and its View all grid the same id, and other filters another', () => {
    const popular = rowSpecs('movie').find((r) => r.key === 'popular')!;
    expect('filters' in popular && filterId('movie', popular.filters)).toBe(filterId('movie', NO_FILTERS));
    expect(filterId('movie', { sort: 'popular', genres: [28] })).not.toBe(
      filterId('series', { sort: 'popular', genres: [28] }),
    );
    expect(filterId('movie', { ...NO_FILTERS, hide: true })).toBe(filterId('movie', NO_FILTERS));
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

  it('a grid that leaves titles out pages until it shows a view, stops at the end, pauses after pages of nothing', () => {
    const s = { id: 'x', need: 12, seen: -1, tries: 0 };
    const open = { done: false };
    // Page 1 shows 4 of its 20: the next page, and the next, while each adds something.
    expect(scanStep(s, 4, open)).toBe('load');
    expect(scanStep(s, 9, open)).toBe('load');
    expect(scanStep(s, 12, open)).toBe('stop');
    // Its end reached (the grid wants a view more): pages of nothing, then Load more.
    s.need = 24;
    const steps: string[] = [];
    for (let i = 0; i <= SCAN; i++) steps.push(scanStep(s, 12, open));
    expect(steps).toEqual([...Array<string>(SCAN).fill('load'), 'pause']);
    // Something new starts the count again; the list's end or a failed page stops it.
    expect(scanStep(s, 13, open)).toBe('load');
    expect(scanStep(s, 13, { done: true })).toBe('stop');
    expect(scanStep(s, 13, { done: false, failed: true })).toBe('stop');
  });

  it('a list with nothing to show goes: ended empty, failed, or all of it hidden once known', () => {
    expect(listGone({ titles: [], page: 1, done: true })).toBe(true);
    expect(listGone({ titles: [], page: 0, done: false, failed: true })).toBe(true);
    expect(listGone({ titles: [], page: 1, done: false })).toBe(false);
    expect(listGone({ titles: [], page: 1, done: false, trimmed: true })).toBe(true);
    expect(listGone({ titles: [], page: 1, done: false, trimmed: true, asking: true })).toBe(false);
    expect(listGone({ titles: [t(1)], page: 1, done: true, trimmed: true })).toBe(false);
  });
});
