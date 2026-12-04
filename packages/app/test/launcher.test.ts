import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Title } from '@monktv/catalog';
import type { LauncherItem } from '@monktv/platform/types';
import { createNav, shownStack } from '../src/nav/store';
import { openFromLauncher, syncLauncher } from '../src/state/launcher';
import { createUser, titleKey } from '../src/state/user';
import { testKv } from './kv';

const movie: Title = {
  id: 'tmdb:movie:603',
  type: 'movie',
  name: 'The Matrix',
  poster: 'https://img/p.jpg',
  backdrop: 'https://img/b.jpg',
  overview: 'o',
};
const series: Title = { id: 'tmdb:tv:1399', type: 'series', name: 'Game of Thrones', poster: 'https://img/got.jpg' };

function setup(refuse = false) {
  const user = createUser(testKv());
  const published: LauncherItem[][] = [];
  let shown: ((v: boolean) => void) | undefined;
  const stop = syncLauncher(
    user,
    {
      publish: (items) => {
        published.push([...items]);
        return refuse ? Promise.reject(new Error('refused')) : Promise.resolve();
      },
      onOpen: () => () => undefined,
    },
    (h) => {
      shown = h;
      return () => (shown = undefined);
    },
  );
  return { user, published, hide: () => shown?.(false), stop };
}

describe('launcher Continue watching row', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-04T20:00:00'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('publishes Home’s row: a film in progress, the next episode of a series, newest first', () => {
    const { user, published } = setup();
    expect(published).toEqual([[]]);
    user.setProgress(titleKey(movie), 1830, 8160, { title: movie });
    vi.advanceTimersByTime(60_000);
    user.setProgress(titleKey(series, 2, 4), 3000, 3000, { title: series, season: 2, episode: 4 });
    user.setNext(titleKey(series, 2, 4), { season: 2, episode: 5, airDate: '2026-12-01' });
    vi.advanceTimersByTime(3000);
    expect(published).toHaveLength(3);
    expect(published[1]!.map((i) => i.id)).toEqual(['tmdb:movie:603']);
    expect(published[2]).toEqual([
      {
        id: 'tmdb:tv:1399',
        kind: 'episode',
        next: true,
        title: 'Game of Thrones',
        season: 2,
        episode: 5,
        poster: 'https://img/got.jpg',
        at: new Date('2026-12-04T20:01:00').getTime(),
      },
      {
        id: 'tmdb:movie:603',
        kind: 'movie',
        next: false,
        title: 'The Matrix',
        description: 'o',
        backdrop: 'https://img/b.jpg',
        poster: 'https://img/p.jpg',
        position: 1800,
        duration: 8160,
        at: new Date('2026-12-04T20:00:00').getTime(),
      },
    ]);
  });

  it('progress inside the same minute publishes nothing; a new minute, a removed card and hiding the app do', () => {
    const { user, published, hide } = setup();
    user.setProgress(titleKey(movie), 600, 8160, { title: movie });
    vi.advanceTimersByTime(3000);
    expect(published).toHaveLength(2);
    // Ticks while playing: the timer restarts, and the same minute changes no card.
    for (let s = 601; s < 640; s += 5) {
      user.setProgress(titleKey(movie), s, 8160, { title: movie });
      vi.advanceTimersByTime(1000);
    }
    vi.advanceTimersByTime(3000);
    expect(published).toHaveLength(2);
    // The user goes to the launcher a minute later: published at once, no wait.
    vi.advanceTimersByTime(60_000);
    user.setProgress(titleKey(movie), 700, 8160, { title: movie });
    hide();
    expect(published).toHaveLength(3);
    expect(published[2]![0]!.position).toBe(660);
    // Taken off Continue watching on Home: the launcher's card goes too.
    user.dismiss(movie.id);
    vi.advanceTimersByTime(3000);
    expect(published[3]).toEqual([]);
  });

  it('a film watched to its end leaves the row; stop ends the sync', () => {
    const { user, published, stop } = setup();
    user.setProgress(titleKey(movie), 600, 8160, { title: movie });
    vi.advanceTimersByTime(3000);
    user.setProgress(titleKey(movie), 8100, 8160, { title: movie });
    vi.advanceTimersByTime(3000);
    expect(published[published.length - 1]).toEqual([]);
    stop();
    user.setProgress(titleKey(movie), 900, 8160, { title: movie });
    vi.advanceTimersByTime(3000);
    expect(published[published.length - 1]).toEqual([]);
  });

  it('cards the launcher refused are sent again at the next hide', async () => {
    const { published, hide } = setup(true);
    await vi.advanceTimersByTimeAsync(0);
    hide();
    expect(published).toEqual([[], []]);
  });
});

describe('a card opened from the launcher', () => {
  it('stops the player, takes it off every stack and shows the title page on Home: nothing plays', () => {
    const nav = createNav('home');
    const user = createUser(testKv());
    user.setProgress(titleKey(movie), 600, 8160, { title: movie });
    // A channel full screen from Live, then a film's player on Home.
    nav.select('live');
    nav.push('player');
    nav.select('home');
    nav.push('title', { id: 'tmdb:movie:1' });
    nav.push('player');
    const stop = vi.fn();
    const opened = vi.fn();
    openFromLauncher(movie.id, { nav, user, stop, opened });
    expect(stop).toHaveBeenCalledTimes(1);
    expect(opened).toHaveBeenCalledWith(movie);
    expect(nav.getState().section).toBe('home');
    expect(shownStack(nav.getState()).map((e) => e.screen)).toEqual(['home', 'title']);
    expect(nav.top().params).toEqual({ id: movie.id });
    expect(nav.getState().stacks.live!.map((e) => e.screen)).toEqual(['live']);
    // Back returns to Home.
    expect(nav.back()).toBe('popped');
    expect(nav.top().screen).toBe('home');
  });
});
