import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Title } from '@monktv/catalog';
import { channelKey, channelKeyParts, createUser, minutesLeft, recentKeys, titleKey } from '../src/state/user';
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

  it('reads a channel key back, and nothing else', () => {
    expect(channelKeyParts(channelKey('src_a', '42'))).toEqual({ sourceId: 'src_a', id: '42' });
    expect(channelKeyParts(channelKey('s', 'a:b'))).toEqual({ sourceId: 's', id: 'a:b' });
    expect(channelKeyParts(titleKey(movie))).toBeUndefined();
    expect(channelKeyParts('live::42')).toBeUndefined();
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
    await again.open('app:user');
    expect(again.continueWatching().map((e) => e.key)).toEqual([titleKey(movie)]);
    vi.setSystemTime(4000);
    again.setProgress(titleKey(series, 1, 2), 450, 3000, { title: series, season: 1, episode: 2 });
    expect(again.continueWatching().map((e) => e.key)).toEqual([titleKey(series, 1, 2), titleKey(movie)]);
  });

  it('a finished episode shows the next one, from its start and once aired; none after the last; one per series', () => {
    const user = createUser(testKv());
    vi.setSystemTime(new Date(2026, 11, 4, 12).getTime());
    const ep = (s: number, e: number) => ({ title: series, season: s, episode: e });
    user.setProgress(titleKey(series, 1, 1), 300, 3000, ep(1, 1));
    vi.advanceTimersByTime(1000);
    user.setProgress(titleKey(series, 2, 4), 2900, 3000, ep(2, 4)); // past 95 %: watched
    // No next known yet (or none): the series leaves the row; the older S1 E1 does not come back.
    expect(user.continueWatching()).toEqual([]);
    user.setNext(titleKey(series, 2, 4), { season: 2, episode: 5, airDate: '2026-12-04', name: 'x' } as never);
    const [next] = user.continueWatching();
    expect(next).toMatchObject({ key: titleKey(series, 2, 5), season: 2, episode: 5, upNext: true });
    expect(next!.position).toBeUndefined();
    expect(next!.title!.name).toBe('Game of Thrones');
    expect(user.get(titleKey(series, 2, 4))!.next).toEqual({ season: 2, episode: 5, airDate: '2026-12-04' });
    // Not aired yet, or no date: not shown, and nothing older of the series either.
    user.setNext(titleKey(series, 2, 4), { season: 2, episode: 5, airDate: '2026-12-05' });
    expect(user.continueWatching()).toEqual([]);
    user.setNext(titleKey(series, 2, 4), { season: 2, episode: 5 });
    expect(user.continueWatching()).toEqual([]);
    vi.setSystemTime(new Date(2026, 11, 5, 9).getTime());
    user.setNext(titleKey(series, 2, 4), { season: 2, episode: 5, airDate: '2026-12-05' });
    expect(user.continueWatching().map((e) => e.key)).toEqual([titleKey(series, 2, 5)]);
    // Ten seconds of it say nothing; past 30 s it is resumed like any episode.
    user.setProgress(titleKey(series, 2, 5), 10, 3000, ep(2, 5));
    expect(user.continueWatching()[0]).toMatchObject({ key: titleKey(series, 2, 5), upNext: true });
    user.setProgress(titleKey(series, 2, 5), 60, 3000, ep(2, 5));
    expect(user.continueWatching()[0]).toMatchObject({ key: titleKey(series, 2, 5), position: 60 });
    expect(user.continueWatching()[0]!.upNext).toBeUndefined();
    // Played again, or marked unwatched, an episode forgets its next one.
    user.setProgress(titleKey(series, 2, 4), 100, 3000, ep(2, 4));
    expect(user.get(titleKey(series, 2, 4))!.next).toBeUndefined();
    user.setWatched(titleKey(series, 2, 4), true, ep(2, 4));
    user.setNext(titleKey(series, 2, 4), { season: 2, episode: 5, airDate: '2026-12-05' });
    user.setWatched(titleKey(series, 2, 4), false, ep(2, 4));
    expect(user.get(titleKey(series, 2, 4))!.next).toBeUndefined();
    // Only a watched episode takes a next one (the lookup may answer after the user unmarked it).
    user.setNext(titleKey(series, 2, 4), { season: 2, episode: 5, airDate: '2026-12-05' });
    expect(user.get(titleKey(series, 2, 4))!.next).toBeUndefined();
  });

  it('a next episode taken off Continue watching stays off until the series finishes another episode', () => {
    const user = createUser(testKv());
    vi.setSystemTime(new Date(2026, 11, 4, 12).getTime());
    user.setWatched(titleKey(series, 1, 1), true, { title: series, season: 1, episode: 1 });
    user.setNext(titleKey(series, 1, 1), { season: 1, episode: 2, airDate: '2020-01-01' });
    vi.advanceTimersByTime(1000);
    user.setProgress(titleKey(movie), 600, 6000, { title: movie });
    expect(user.continueWatching().map((e) => e.key)).toEqual([titleKey(movie), titleKey(series, 1, 2)]);
    user.dismiss(series.id);
    expect(user.continueWatching().map((e) => e.key)).toEqual([titleKey(movie)]);
    expect(user.get(titleKey(series, 1, 1))).toMatchObject({ watched: true, next: { season: 1, episode: 2 } });
    vi.advanceTimersByTime(1000);
    user.setWatched(titleKey(series, 1, 2), true, { title: series, season: 1, episode: 2 });
    user.setNext(titleKey(series, 1, 2), { season: 1, episode: 3, airDate: '2020-01-08' });
    expect(user.continueWatching().map((e) => e.key)).toEqual([titleKey(series, 1, 3), titleKey(movie)]);
  });

  it('an episode in progress later in the series stays when an older one is watched again or marked watched', () => {
    const user = createUser(testKv());
    vi.setSystemTime(new Date(2026, 11, 4, 12).getTime());
    const ep = (s: number, e: number) => ({ title: series, season: s, episode: e });
    user.setProgress(titleKey(series, 1, 6), 600, 3000, ep(1, 6));
    vi.advanceTimersByTime(1000);
    user.setProgress(titleKey(series, 1, 2), 2950, 3000, ep(1, 2));
    user.setNext(titleKey(series, 1, 2), { season: 1, episode: 3, airDate: '2020-01-01' });
    expect(user.continueWatching()).toEqual([expect.objectContaining({ key: titleKey(series, 1, 6), position: 600 })]);
    vi.advanceTimersByTime(1000);
    user.setWatched(titleKey(series, 1, 1), true, ep(1, 1));
    user.setNext(titleKey(series, 1, 1), { season: 1, episode: 2, airDate: '2020-01-01' });
    expect(user.continueWatching().map((e) => e.key)).toEqual([titleKey(series, 1, 6)]);
    expect(user.continueWatching()[0]!.upNext).toBeUndefined();
  });

  it('the next episode skips those already watched, and resumes one with progress instead of starting it again', () => {
    const user = createUser(testKv());
    vi.setSystemTime(new Date(2026, 11, 4, 12).getTime());
    const ep = (s: number, e: number) => ({ title: series, season: s, episode: e });
    const watch = (e: number) => {
      vi.advanceTimersByTime(1000);
      user.setWatched(titleKey(series, 1, e), true, ep(1, e));
      user.setNext(titleKey(series, 1, e), { season: 1, episode: e + 1, airDate: '2020-01-01' });
    };
    watch(1);
    watch(2);
    watch(3);
    // S1 E1 seen again: E2 and E3 are watched, so E4.
    watch(1);
    expect(user.continueWatching()).toEqual([
      expect.objectContaining({ key: titleKey(series, 1, 4), season: 1, episode: 4, upNext: true }),
    ]);
    // E4 already has resumable progress (older than E2 seen again): it resumes from there.
    user.setProgress(titleKey(series, 1, 4), 90, 3000, ep(1, 4));
    vi.advanceTimersByTime(1000);
    user.setProgress(titleKey(series, 1, 1), 60, 3000, ep(1, 1));
    watch(2);
    const [e4] = user.continueWatching();
    expect(e4).toMatchObject({ key: titleKey(series, 1, 4), position: 90 });
    expect(e4!.upNext).toBeUndefined();
  });

  it('a watched title opened for a few seconds stays watched, with its next episode; from 30 s it is started again', () => {
    const user = createUser(testKv());
    const key = titleKey(series, 1, 1);
    const about = { title: series, season: 1, episode: 1 };
    user.setWatched(key, true, about);
    user.setNext(key, { season: 1, episode: 2, airDate: '2020-01-01' });
    user.setProgress(key, 4, 3000, about);
    expect(user.get(key)).toMatchObject({ watched: true, next: { season: 1, episode: 2 } });
    expect(user.get(key)!.position).toBeUndefined();
    expect(user.continueWatching().map((e) => e.key)).toEqual([titleKey(series, 1, 2)]);
    user.setProgress(key, 40, 3000, about);
    expect(user.get(key)).toMatchObject({ watched: false, position: 40 });
  });

  it('after a special the series resumes its own order; a special counts only while no episode is watched', () => {
    const user = createUser(testKv());
    vi.setSystemTime(new Date(2026, 11, 4, 12).getTime());
    const watch = (s: number, e: number, next?: [number, number]) => {
      vi.advanceTimersByTime(1000);
      user.setWatched(titleKey(series, s, e), true, { title: series, season: s, episode: e });
      if (next) user.setNext(titleKey(series, s, e), { season: next[0], episode: next[1], airDate: '2020-01-01' });
    };
    watch(0, 1, [0, 2]);
    expect(user.continueWatching().map((e) => e.key)).toEqual([titleKey(series, 0, 2)]);
    watch(5, 3, [5, 4]);
    user.setProgress(titleKey(movie), 600, 6000, { title: movie });
    watch(0, 2);
    // Its card is first: the special is what the user watched last.
    expect(user.continueWatching().map((e) => e.key)).toEqual([titleKey(series, 5, 4), titleKey(movie)]);
  });

  it('Recent keeps the order the channels opened when one becomes a favourite', () => {
    const user = createUser(testKv());
    const open = (id: string) =>
      user.setLastUsed(channelKey('s', id), { sourceId: 's', key: id }, { channel: { sourceId: 's', id, name: id } });
    vi.setSystemTime(1000);
    open('a');
    vi.setSystemTime(2000);
    open('b');
    vi.setSystemTime(3000);
    user.toggleFavourite(channelKey('s', 'a'), {});
    expect(recentKeys(user.getState().entries)).toEqual([channelKey('s', 'b'), channelKey('s', 'a')]);
    expect(user.favouriteChannels().map((e) => e.channel!.id)).toEqual(['a']);
  });

  it('past the cap, channels Recent no longer shows go first and the title just marked stays', () => {
    const user = createUser(testKv(), { cap: 40 });
    const mark = (id: string) => user.setWatched(id, true, { title: { ...movie, id } });
    vi.setSystemTime(1);
    mark('tmdb:movie:1');
    for (let i = 0; i < 60; i++) {
      vi.setSystemTime(10 + i);
      user.setLastUsed(
        channelKey('s', `${i}`),
        { sourceId: 's', key: `${i}` },
        { channel: { sourceId: 's', id: `${i}`, name: 'C' } },
      );
    }
    vi.setSystemTime(100);
    mark('tmdb:movie:2');
    expect(user.get('tmdb:movie:1')?.watched).toBe(true);
    expect(user.get('tmdb:movie:2')?.watched).toBe(true);
    expect(recentKeys(user.getState().entries)).toHaveLength(30);
    // Nothing but resume points: the mark just made is still there.
    const full = createUser(testKv(), { cap: 2 });
    for (const id of ['a', 'b']) full.setProgress(id, 600, 6000, { title: { ...movie, id } });
    full.setWatched('c', true, { title: { ...movie, id: 'c' } });
    expect(full.get('c')?.watched).toBe(true);
  });

  it('a tab where nothing changed writes nothing, and takes what another one saved once it shows', async () => {
    const kv = testKv();
    const [a, b] = [createUser(kv), createUser(kv)];
    await a.open('app:user');
    await b.open('app:user');
    b.setProgress(titleKey(movie), 3000, 6000, { title: movie });
    await b.flush();
    await a.flush();
    const saved = createUser(kv);
    await saved.open('app:user');
    expect(saved.resumeAt(titleKey(movie))).toBe(3000);
    await a.reread();
    expect(a.resumeAt(titleKey(movie))).toBe(3000);
    b.setProgress(titleKey(movie), 4000, 6000, { title: movie });
    await b.flush();
    // A change of its own is not replaced.
    a.setProgress(titleKey(movie), 3100, 6000, { title: movie });
    await a.reread();
    expect(a.resumeAt(titleKey(movie))).toBe(3100);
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

  it('past the cap drops entries that only say watched before older resume points and last sources', () => {
    const user = createUser(testKv(), { cap: 3 });
    vi.setSystemTime(1);
    user.setProgress('tmdb:movie:p', 600, 6000, { title: { ...movie, id: 'tmdb:movie:p' } });
    user.setLastUsed(titleKey(series, 1, 1), { sourceId: 's', key: 'k' }, { title: series, season: 1, episode: 1 });
    for (let i = 0; i < 4; i++) {
      vi.setSystemTime(10 + i);
      user.setWatched(`tmdb:movie:${i}`, true, { title: { ...movie, id: `tmdb:movie:${i}` } });
    }
    const entries = user.getState().entries;
    expect(Object.keys(entries).sort()).toEqual(['tmdb:movie:3', 'tmdb:movie:p', titleKey(series, 1, 1)].sort());
    expect(entries['tmdb:movie:p']!.position).toBe(600);
    expect(entries[titleKey(series, 1, 1)]!.last?.sourceId).toBe('s');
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
    await again.open('app:user');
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

describe('favourite channels: their order', () => {
  it('moves one to the top or a step, keeping the others in order', async () => {
    const { createUser } = await import('../src/state/user');
    const { testKv } = await import('./kv');
    const u = createUser(testKv());
    const ch = (id: string) => ({ channel: { id, name: id, sourceId: 's' } as never });
    for (const k of ['a', 'b', 'c']) u.toggleFavourite(`live:s:${k}`, ch(k));
    const order = () => u.favouriteChannels().map((e) => e.key.slice(7));
    expect(order()).toEqual(['a', 'b', 'c']);
    u.moveFavouriteChannel('live:s:c', 'top');
    expect(order()).toEqual(['c', 'a', 'b']);
    u.moveFavouriteChannel('live:s:c', 1);
    expect(order()).toEqual(['a', 'c', 'b']);
    u.moveFavouriteChannel('live:s:a', -1);
    expect(order()).toEqual(['a', 'c', 'b']);
  });
});
