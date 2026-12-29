import { describe, expect, it, vi } from 'vitest';
import type { Title } from '@monktv/catalog';
import { createLists, FAVOURITES, WATCHLIST } from '../src/state/lists';
import { createUser } from '../src/state/user';
import { testKv } from './kv';

const matrix: Title = { id: 'tmdb:movie:603', type: 'movie', name: 'The Matrix', poster: 'p', year: 1999 };
const got: Title = { id: 'tmdb:tv:1399', type: 'series', name: 'Game of Thrones' };

async function make() {
  const kv = testKv();
  const user = createUser(kv);
  const lists = createLists(kv, user);
  await Promise.all([user.open('app:user'), lists.open('app:lists')]);
  return { kv, user, lists };
}

describe('lists store', () => {
  it('has the Watchlist and Favourites, which cannot be renamed or deleted', async () => {
    const { lists } = await make();
    expect(lists.all()).toEqual([
      { id: WATCHLIST, name: '', fixed: true },
      { id: FAVOURITES, name: '', fixed: true },
    ]);
    lists.rename(FAVOURITES, 'Mine');
    lists.remove(FAVOURITES);
    lists.remove(WATCHLIST);
    expect(lists.all().map((l) => l.id)).toEqual([WATCHLIST, FAVOURITES]);
    expect(lists.all()[1]!.name).toBe('');
  });

  it('creates, renames and deletes the user lists, after the fixed ones', async () => {
    const { lists } = await make();
    expect(lists.create('   ')).toBeUndefined();
    // Made at the same moment, so the order is the one they were made in, not the last used first.
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    const a = lists.create('  Sunday   films ')!;
    const b = lists.create('x'.repeat(60))!;
    now.mockRestore();
    expect(lists.all().map((l) => [l.name, l.fixed])).toEqual([
      ['', true],
      ['', true],
      ['Sunday films', false],
      ['x'.repeat(40), false],
    ]);
    lists.rename(a, 'Horror');
    lists.rename(b, '');
    expect(lists.all()[2]!.name).toBe('Horror');
    expect(lists.all()[3]!.name).toBe('x'.repeat(40));
    lists.remove(a);
    expect(lists.all().map((l) => l.id)).toEqual([WATCHLIST, FAVOURITES, b]);
  });

  it('gives the user lists by use: the one a title went into last first', async () => {
    const kv = testKv();
    const list = (id: string, at: number[], made?: number) => ({
      id,
      name: id,
      items: at.map((t, i) => ({ title: { ...got, id: `tmdb:tv:${i}` }, at: t })),
      ...(made ? { made } : {}),
    });
    await kv.set('app:lists', [list('old', [10, 5]), list(FAVOURITES, []), list('new', [], 20), list('used', [30, 1])]);
    const lists = createLists(kv, createUser(kv));
    await lists.open('app:lists');
    expect(lists.all().map((l) => l.id)).toEqual([WATCHLIST, FAVOURITES, 'used', 'new', 'old']);
    expect(lists.count('old')).toBe(2);
    expect(lists.titles('old', 1)).toHaveLength(1);
    lists.toggle('old', matrix);
    expect(lists.all()[2]!.id).toBe('old');
  });

  it('toggles titles, newest first, with the Watchlist kept in the user data', async () => {
    const { lists, user } = await make();
    const a = lists.create('Mine')!;
    expect(lists.toggle(a, matrix)).toBe(true);
    expect(lists.toggle(a, got)).toBe(true);
    expect(lists.titles(a).map((t) => t.id)).toEqual([got.id, matrix.id]);
    expect(lists.titles(a)[1]).toEqual({ id: matrix.id, type: 'movie', name: 'The Matrix', poster: 'p', year: 1999 });
    expect(lists.has(a, matrix.id)).toBe(true);
    expect(lists.toggle(a, matrix)).toBe(false);
    expect(lists.titles(a).map((t) => t.id)).toEqual([got.id]);

    expect(lists.toggle(FAVOURITES, matrix)).toBe(true);
    expect(lists.has(FAVOURITES, matrix.id)).toBe(true);
    expect(lists.has(a, matrix.id)).toBe(false);

    expect(lists.toggle(WATCHLIST, got)).toBe(true);
    expect(user.get(got.id)?.fav).toBe(true);
    expect(lists.has(WATCHLIST, got.id)).toBe(true);
    expect(lists.titles(WATCHLIST).map((t) => t.id)).toEqual([got.id]);
    expect(lists.toggle(WATCHLIST, got)).toBe(false);
    expect(user.get(got.id)?.fav).toBe(false);
  });

  it('keeps each profile its own lists on the device', async () => {
    const { kv, user, lists } = await make();
    const a = lists.create('Main list')!;
    lists.toggle(a, matrix);
    lists.toggle(FAVOURITES, got);

    await lists.open('app:lists:p2');
    expect(lists.all().map((l) => l.id)).toEqual([WATCHLIST, FAVOURITES]);
    expect(lists.titles(FAVOURITES)).toEqual([]);
    lists.create('Kids');

    await lists.open('app:lists');
    expect(lists.all().map((l) => l.name)).toEqual(['', '', 'Main list']);
    expect(lists.titles(a).map((t) => t.id)).toEqual([matrix.id]);
    expect(lists.titles(FAVOURITES).map((t) => t.id)).toEqual([got.id]);

    // Read again from storage, as at the next start.
    const again = createLists(kv, user);
    await again.open('app:lists:p2');
    expect(again.all().map((l) => l.name)).toEqual(['', '', 'Kids']);
  });

  it('keeps a change made before the profile was read', async () => {
    const kv = testKv();
    await kv.set('app:lists', [
      { id: FAVOURITES, name: '', items: [] },
      { id: 'old', name: 'Old', items: [] },
    ]);
    const lists = createLists(kv, createUser(kv));
    const opening = lists.open('app:lists');
    const n = lists.create('Early')!;
    await opening;
    expect(lists.all().map((l) => l.name)).toEqual(['', '', 'Early', 'Old']);
    expect(lists.all()[2]!.id).toBe(n);
  });
});
