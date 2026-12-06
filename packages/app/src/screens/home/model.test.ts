import { describe, expect, it } from 'vitest';
import type { Catalog, Row, RowDef, Title } from '@monktv/catalog';
import { moveName, type CustomRow } from '../../state/settings';
import {
  OWN_ROWS,
  WALK,
  cachedRows,
  defaultRowName,
  firstRow,
  heroPages,
  heroPool,
  heroRows,
  homeOrder,
  loadedRows,
  mountedRows,
  onlyRows,
  orderWith,
  pickHero,
  shortOverview,
  yearChoices,
  yearsLabel,
} from './model';

const t = (n: number): Title => ({ id: `tmdb:movie:${n}`, type: 'movie', name: `Movie ${n}` });
const art = (n: number): Title => ({ ...t(n), backdrop: `/b${n}.jpg` });
const own = (id: string, name = id): CustomRow => ({
  id,
  name,
  def: { kind: 'discover', type: 'movie', sort: 'popular' },
  style: 'poster',
});
const ids = (e: { id: string }[]): string[] => e.map((x) => x.id);

describe('homeOrder', () => {
  const built = [...OWN_ROWS, 'trending', 'top10-movie', 'popular-movie'];
  it('default order: the own rows, the catalog rows, then custom rows in creation order', () => {
    expect(ids(homeOrder(built, [own('c-1'), own('c-2')], undefined))).toEqual([
      'continue',
      'list',
      'favs',
      'trending',
      'top10-movie',
      'popular-movie',
      'c-1',
      'c-2',
    ]);
    expect(homeOrder(built, [own('c-1')], undefined)[6]!.custom?.id).toBe('c-1');
  });
  it('the saved order first; a new built-in follows; an unknown saved id is dropped', () => {
    const order = ['top10-movie', 'gone', 'continue', 'c-1', 'favs', 'trending'];
    expect(ids(homeOrder(built, [own('c-1')], order))).toEqual([
      'top10-movie',
      'continue',
      'c-1',
      'favs',
      'trending',
      'list',
      'popular-movie',
    ]);
  });
  it('a new custom row goes right after the own rows; an edit keeps its place', () => {
    const now = ids(homeOrder(built, [own('c-1')], ['trending', 'continue', 'top10-movie', 'favs']));
    const added = orderWith(now, 'c-2');
    expect(added).toEqual(['trending', 'continue', 'top10-movie', 'favs', 'list', 'c-2', 'popular-movie', 'c-1']);
    const edited = added.map((x) => (x === 'c-2' ? 'c-3' : x));
    expect(ids(homeOrder(built, [own('c-1'), own('c-3')], edited))).toEqual(edited);
    // Without a saved order the own rows are first, so the new row comes third.
    expect(orderWith(ids(homeOrder(built, [], undefined)), 'c-9').slice(0, 4)).toEqual([
      'continue',
      'list',
      'favs',
      'c-9',
    ]);
  });
  it('moveName moves Home rows as it moves live groups', () => {
    const now = ids(homeOrder(built, [own('c-1')], undefined));
    expect(moveName(now, 'top10-movie', 'top')[0]).toBe('top10-movie');
    expect(moveName(now, 'c-1', -1).slice(-2)).toEqual(['c-1', 'popular-movie']);
    expect(moveName(now, 'c-1', 1)).toEqual(now);
  });
});

describe('the hero', () => {
  const row = (id: string, style?: 'top10'): Row => ({
    id,
    title: id,
    ...(style ? { style } : {}),
    load: () => Promise.resolve([]),
    cached: () => undefined,
  });
  it('comes from the Top 10 and trending rows, else the first two', () => {
    const rows = [row('popular-movie'), row('trending'), row('top10-movie', 'top10'), row('upcoming')];
    expect(ids(heroRows(rows))).toEqual(['trending', 'top10-movie']);
    expect(ids(heroRows([row('a'), row('b'), row('c')]))).toEqual(['a', 'b']);
  });
  it('heroPool ranks across rows, dedupes and skips titles without a backdrop', () => {
    const a = [art(1), t(2), art(3)];
    const b = [art(1), art(4), art(5), art(6)];
    expect(ids(heroPool([a, b]))).toEqual([
      'tmdb:movie:1',
      'tmdb:movie:4',
      'tmdb:movie:3',
      'tmdb:movie:5',
      'tmdb:movie:6',
    ]);
    expect(heroPool([a, b], 2)).toHaveLength(2);
  });
  it('pickHero never picks a recent one while others exist; the first start gets the #1', () => {
    const pool = [art(1), art(2), art(3), art(4)];
    expect(pickHero(pool, [])).toBe(pool[0]);
    const recent = ['tmdb:movie:1', 'tmdb:movie:2', 'tmdb:movie:3'];
    for (const r of [0, 0.3, 0.99]) expect(pickHero(pool, recent, () => r)).toBe(pool[3]);
    expect(pickHero(pool, ['tmdb:movie:1'], () => 0)).toBe(pool[1]);
    expect(pickHero(pool, ['tmdb:movie:1'], () => 0.999)).toBe(pool[3]);
    // All recent: any of them.
    expect(pool).toContain(pickHero(pool, ids(pool), () => 0.5));
    expect(pickHero([], [])).toBeUndefined();
  });
  it('heroPages starts at the pick and keeps at most 6', () => {
    const pool = [1, 2, 3, 4, 5, 6, 7, 8].map(art);
    expect(ids(heroPages(pool, pool[6]!))).toEqual([7, 8, 1, 2, 3, 4].map((n) => `tmdb:movie:${n}`));
    expect(ids(heroPages(pool.slice(0, 2), pool[1]!))).toEqual(['tmdb:movie:2', 'tmdb:movie:1']);
  });
});

describe('texts', () => {
  it('shortOverview takes the first sentence; "Dr." and "U.S." do not end it; a short one takes the next', () => {
    expect(shortOverview('Dr. Strange meets the U.S. Army in a long and winding tale. Then more happens.')).toBe(
      'Dr. Strange meets the U.S. Army in a long and winding tale.',
    );
    expect(shortOverview('He runs. The city burns while the river floods every street. Later, peace.')).toBe(
      'He runs. The city burns while the river floods every street.',
    );
    expect(shortOverview('  No full stop at all  ')).toBe('No full stop at all');
    const long = `${'word '.repeat(60)}end.`;
    const cut = shortOverview(long, 50);
    expect(cut.length).toBeLessThanOrEqual(50);
    expect(cut.endsWith('word…')).toBe(true);
  });
  it('the year choices and their names', () => {
    const y = yearChoices(2026);
    expect(y.map((x) => yearsLabel(x, 'en'))).toEqual([
      '2026',
      '2025',
      '2020s',
      '2010s',
      '2000s',
      '1990s',
      '1980s',
      'Before 1980',
    ]);
    expect(yearsLabel({ from: 2010, to: 2019 }, 'it')).toBe('Anni 2010');
    expect(yearsLabel({ to: 1979 }, 'it')).toBe('Prima del 1980');
  });
  it('defaultRowName in en and it', () => {
    const d: RowDef = {
      kind: 'discover',
      type: 'series',
      genre: 35,
      years: { from: 2020, to: 2029 },
      language: 'ko',
      provider: { id: 8, region: 'IT' },
      sort: 'rated',
    };
    expect(defaultRowName(d, { provider: 'Netflix', genre: 'Comedy' }, 'en')).toBe('Netflix · Comedy · 2020s · Korean');
    expect(defaultRowName(d, { provider: 'Netflix', genre: 'Commedia' }, 'it')).toBe(
      'Netflix · Commedia · Anni 2020 · coreano',
    );
    const bare: RowDef = { kind: 'discover', type: 'series', sort: 'popular' };
    expect(defaultRowName(bare, {}, 'en')).toBe('Most popular series');
    expect(defaultRowName({ ...bare, type: 'movie', sort: 'newest' }, {}, 'it')).toBe('Film più recenti');
    expect(defaultRowName({ kind: 'tmdb', of: 'list', id: 7001 }, { list: 'Mock list' }, 'en')).toBe('Mock list');
    expect(defaultRowName({ kind: 'mdblist', path: 'u/top-watched-movies' }, {}, 'it')).toBe('Top watched movies');
  });
});
const sorted = (s: Set<number>): number[] => [...s].sort((a, b) => a - b);

describe('firstRow', () => {
  const rows =
    (...r: (number | undefined)[]) =>
    (i: number): readonly unknown[] | undefined =>
      r[i] === undefined ? undefined : Array.from({ length: r[i]! }, () => 0);
  it('waits while a row before the first with cards still loads, instead of taking a later row first', () => {
    expect(firstRow(3, rows(undefined, 5, 5))).toBe(-1);
    expect(firstRow(3, rows(5, undefined, 5))).toBe(0);
  });
  it('skips rows that ended empty, and waits for the row to be drawn', () => {
    expect(firstRow(3, rows(0, 0, 5))).toBe(2);
    expect(firstRow(3, rows(0, 5, 5), new Set([0]))).toBe(-1);
    expect(firstRow(3, rows(0, 5, 5), new Set([0, 1]))).toBe(1);
    expect(firstRow(2, rows(0, 0))).toBe(-1);
  });
});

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

  it('keeps only the rows Home still shows', () => {
    const a = { titles: [t(1)], page: 1, done: false };
    const rows = { a, gone: { titles: [t(2)], page: 3, done: true } };
    expect(onlyRows(rows, new Set(['a', 'b']))).toEqual({ a });
    const kept = { a };
    expect(onlyRows(kept, new Set(['a']))).toBe(kept);
  });
});
