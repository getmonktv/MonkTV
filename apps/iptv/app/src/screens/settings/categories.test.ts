// The shared order and names of the provider categories (Settings > Groups → every list of categories).
import { describe, expect, it } from 'vitest';
import type { Category } from '../../contracts';
import { categoryList } from './categories';

const cat = (rid: string, order: number): Category => ({ rid, name: `Name ${rid}`, order });
const list = (cats: readonly Category[], prefs?: { order?: readonly string[]; renamed?: Readonly<Record<string, string>> }) =>
  categoryList(cats, prefs).map((x) => `${x.i}:${x.name}`);

describe('categoryList', () => {
  const cats = [cat('a', 3), cat('b', 1), cat('c', 2), cat('d', 2)];
  it('provider order, then the index, without saved choices', () => {
    expect(list(cats)).toEqual(['1:Name b', '2:Name c', '3:Name d', '0:Name a']);
  });
  it('known ordered ids first, once each; unknown ids count for nothing and new categories come after', () => {
    expect(list(cats, { order: ['d', 'gone', 'a', 'd'] })).toEqual(['3:Name d', '0:Name a', '1:Name b', '2:Name c']);
  });
  it('custom names, and every category once even when two have the same id', () => {
    expect(list([cat('a', 0), cat('b', 1), cat('a', 2)], { order: ['b', 'a'], renamed: { a: 'Mine' } })).toEqual(['1:Name b', '0:Mine', '2:Mine']);
  });
});
