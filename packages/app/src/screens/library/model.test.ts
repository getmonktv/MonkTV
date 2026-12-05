import { describe, expect, it } from 'vitest';
import type { Title } from '@monktv/catalog';
import { DEFAULT_VIEW, isDefault, matches, viewTitles } from './model';

const t = (name: string, type: 'movie' | 'series', year?: number, rating?: number, originalName?: string): Title => ({
  id: `id-${name}`,
  type,
  name,
  ...(year ? { year } : {}),
  ...(rating ? { rating } : {}),
  ...(originalName ? { originalName } : {}),
});
// The Watchlist's order: newest added first.
const list = [
  t('Zebra', 'movie', 2010, 6.1),
  t('Amélie', 'movie', 2001, 7.9, 'Le Fabuleux Destin d’Amélie Poulain'),
  t('breaking Bad', 'series', 2008, 9.5),
  t('No year', 'series'),
  t('Alien', 'movie', 1979, 8.5),
];
const names = (xs: Title[]): string[] => xs.map((x) => x.name);

describe('Library view', () => {
  it('Recently added keeps the list’s order; the default is that and All', () => {
    expect(names(viewTitles(list, DEFAULT_VIEW, '', 'en'))).toEqual(names(list));
    expect(isDefault(DEFAULT_VIEW)).toBe(true);
    expect(isDefault({ sort: 'title', kind: 'all' })).toBe(false);
    expect(isDefault({ sort: 'added', kind: 'movie' })).toBe(false);
  });
  it('Title A–Z ignores case and accents', () => {
    expect(names(viewTitles(list, { sort: 'title', kind: 'all' }, '', 'en'))).toEqual([
      'Alien',
      'Amélie',
      'breaking Bad',
      'No year',
      'Zebra',
    ]);
  });
  it('rating and release year, those without one last', () => {
    expect(names(viewTitles(list, { sort: 'rating', kind: 'all' }, '', 'en'))).toEqual([
      'breaking Bad',
      'Alien',
      'Amélie',
      'Zebra',
      'No year',
    ]);
    expect(names(viewTitles(list, { sort: 'newest', kind: 'all' }, '', 'en'))).toEqual([
      'Zebra',
      'breaking Bad',
      'Amélie',
      'Alien',
      'No year',
    ]);
    expect(names(viewTitles(list, { sort: 'oldest', kind: 'all' }, '', 'en'))).toEqual([
      'Alien',
      'Amélie',
      'breaking Bad',
      'Zebra',
      'No year',
    ]);
  });
  it('Movies or Series only, and the search on the name or the original name, every word', () => {
    expect(names(viewTitles(list, { sort: 'added', kind: 'series' }, '', 'en'))).toEqual(['breaking Bad', 'No year']);
    expect(names(viewTitles(list, { sort: 'added', kind: 'movie' }, 'ali', 'en'))).toEqual(['Alien']);
    expect(names(viewTitles(list, DEFAULT_VIEW, 'POULAIN destin', 'en'))).toEqual(['Amélie']);
    expect(names(viewTitles(list, DEFAULT_VIEW, 'amelie', 'en'))).toEqual(['Amélie']);
    expect(matches(['x'], '  ')).toBe(true);
  });
});
