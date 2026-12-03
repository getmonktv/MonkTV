import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Title } from '@monktv/catalog';
import { channelKey, createUser, minutesLeft, titleKey } from '../src/state/user';
import { testKv } from './kv';

const movie: Title = {
  id: 'tmdb:movie:603',
  type: 'movie',
  name: 'The Matrix',
  tmdb: 603,
  year: 1999,
  poster: 'p',
  overview: 'o',
};
const series: Title = { id: 'tmdb:tv:1399', type: 'series', name: 'Game of Thrones', tmdb: 1399 };

describe('user store', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keys titles, episodes and channels', () => {
    expect(titleKey(movie)).toBe('tmdb:movie:603');
    expect(titleKey(series, 2, 5)).toBe('tmdb:tv:1399:2:5');
    expect(channelKey('src_a', '42')).toBe('live:src_a:42');
  });

  it('minutes left: whole, at least 1, the same for Home and the title page', () => {
    expect(minutesLeft(1800, 8160)).toBe(106);
    expect(minutesLeft(560, 600)).toBe(1); // a short episode 40 s from its end
    expect(minutesLeft(600, 600)).toBeUndefined();
    expect(minutesLeft(10, undefined)).toBeUndefined();
    expect(minutesLeft(undefined, 600)).toBeUndefined();
  });

  it('resumes only between 30 s and 95 %, and marks the end as watched', () => {
    const user = createUser(testKv());
    user.setProgress(titleKey(movie), 10, 6000, { title: movie });
    expect(user.resumeAt(titleKey(movie))).toBeUndefined();
    user.setProgress(titleKey(movie), 1200, 6000, { title: movie });
    expect(user.resumeAt(titleKey(movie))).toBe(1200);
    user.setProgress(titleKey(movie), 5900, 6000, { title: movie });
    expect(user.resumeAt(titleKey(movie))).toBeUndefined();
    expect(user.get(titleKey(movie))?.watched).toBe(true);
  });

  it('lists continue watching newest first, one entry per series, with a small snapshot', () => {
    const user = createUser(testKv());
    vi.setSystemTime(1000);
    user.setProgress(titleKey(series, 1, 1), 300, 3000, { title: series, season: 1, episode: 1 });
    vi.setSystemTime(2000);
    user.setProgress(titleKey(movie), 600, 6000, { title: { ...movie, genres: ['a', 'b', 'c', 'd'] } });
    vi.setSystemTime(3000);
    user.setProgress(titleKey(series, 1, 2), 400, 3000, { title: series, season: 1, episode: 2 });
    const list = user.continueWatching();
    expect(list.map((e) => e.key)).toEqual(['tmdb:tv:1399:1:2', 'tmdb:movie:603']);
    expect(list[0]).toMatchObject({ season: 1, episode: 2 });
    expect(list[1]!.title!.genres).toEqual(['a', 'b', 'c']);
  });

  it('a title taken off Continue watching stays off after a restart, keeps its progress and comes back when played', async () => {
    const kv = testKv();
    const user = createUser(kv, { writeMs: 10 });
    vi.setSystemTime(1000);
    user.setProgress(titleKey(series, 1, 1), 300, 3000, { title: series, season: 1, episode: 1 });
    vi.setSystemTime(2000);
    user.setProgress(titleKey(movie), 600, 6000, { title: movie });
    vi.setSystemTime(3000);
    user.setProgress(titleKey(series, 1, 2), 400, 3000, { title: series, season: 1, episode: 2 });
    user.dismiss(series.id);
    // Every episode goes: an older one does not take the newest one's place.
    expect(user.continueWatching().map((e) => e.key)).toEqual([titleKey(movie)]);
    expect(user.resumeAt(titleKey(series, 1, 2))).toBe(400);
    expect(user.get(titleKey(series, 1, 2))!.watched).toBeFalsy();
    await vi.advanceTimersByTimeAsync(10);
    const again = createUser(kv);
    await again.load();
    expect(again.continueWatching().map((e) => e.key)).toEqual([titleKey(movie)]);
    vi.setSystemTime(4000);
    again.setProgress(titleKey(series, 1, 2), 450, 3000, { title: series, season: 1, episode: 2 });
    expect(again.continueWatching().map((e) => e.key)).toEqual([titleKey(series, 1, 2), titleKey(movie)]);
  });

  it('keeps channel favourites in the order they were added', () => {
    const user = createUser(testKv());
    vi.setSystemTime(1000);
    user.toggleFavourite(channelKey('s', 'b'), { channel: { sourceId: 's', id: 'b', name: 'B' } });
    vi.setSystemTime(2000);
    user.toggleFavourite(channelKey('s', 'a'), { channel: { sourceId: 's', id: 'a', name: 'A' } });
    vi.setSystemTime(3000);
    user.setLastUsed(channelKey('s', 'b'), { sourceId: 's', key: 'b' });
    expect(user.favouriteChannels().map((e) => e.channel!.name)).toEqual(['B', 'A']);
    expect(user.toggleFavourite(channelKey('s', 'b'), {})).toBe(false);
    expect(user.favouriteChannels().map((e) => e.channel!.name)).toEqual(['A']);
  });

  it('drops the oldest non-favourites past the cap', () => {
    const user = createUser(testKv(), { cap: 3 });
    vi.setSystemTime(1);
    user.toggleFavourite('live:s:fav', { channel: { sourceId: 's', id: 'fav', name: 'F' } });
    for (let i = 0; i < 5; i++) {
      vi.setSystemTime(10 + i);
      user.setWatched(`tmdb:movie:${i}`, true, { title: { ...movie, id: `tmdb:movie:${i}` } });
    }
    expect(Object.keys(user.getState().entries).sort()).toEqual(['live:s:fav', 'tmdb:movie:3', 'tmdb:movie:4']);
  });

  it('writes once after a burst of changes and loads it back', async () => {
    const kv = testKv();
    const set = vi.spyOn(kv, 'set');
    const user = createUser(kv, { writeMs: 1000 });
    user.setProgress(titleKey(movie), 100, 6000, { title: movie });
    user.setProgress(titleKey(movie), 110, 6000, { title: movie });
    user.setLastUsed(titleKey(movie), { sourceId: 's', key: 'k', group: 'g' });
    expect(set).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(set).toHaveBeenCalledTimes(1);
    const again = createUser(kv);
    await again.load();
    expect(again.get(titleKey(movie))).toMatchObject({ position: 110, last: { sourceId: 's', key: 'k', group: 'g' } });
  });

  it('snapshots keep the logo and follow the catalog (another language, new art) without changing a time', () => {
    const user = createUser(testKv());
    user.setProgress(titleKey(movie), 1200, 6000, { title: { ...movie, logo: 'l' } });
    user.toggleFavourite(titleKey(series, 1, 2), { title: movie });
    const at = user.get(titleKey(movie))!.at;
    expect(user.get(titleKey(movie))!.title!.logo).toBe('l');
    const before = user.getState().entries;
    user.refreshTitle({ ...movie });
    expect(user.getState().entries).toBe(before); // equal: nothing changes
    user.refreshTitle({ ...movie, name: 'Matrix', overview: 'Trama', cast: [] } as Title);
    expect(user.get(titleKey(movie))!.title).toMatchObject({
      name: 'Matrix',
      overview: 'Trama',
      logo: 'l',
      year: 1999,
    });
    expect(user.get(titleKey(series, 1, 2))!.title!.name).toBe('Matrix');
    expect(user.get(titleKey(movie))!.at).toBe(at);
    expect('cast' in user.get(titleKey(movie))!.title!).toBe(false);
  });
});
