import { describe, expect, it } from 'vitest';
import { testKv } from '../../test/kv';
import type { NavEntry, Params, ScreenId } from '../nav';
import { createRecent } from '../screens/search/model';
import {
  ALL,
  alsoIn,
  entryScope,
  inCategory,
  recentSuffix,
  scopeChannels,
  scopeOf,
  scopeParams,
  type Scope,
} from './scope';

const at = (screen: ScreenId, params: Params = {}): NavEntry => ({ screen, params, key: 1 });

describe('search scope', () => {
  it('starts from the page it was opened from: Library, TV, Movies or Series; everything elsewhere', () => {
    expect(entryScope(at('library'))).toEqual({ kind: 'library' });
    expect(entryScope(at('tv'))).toEqual({ kind: 'channels' });
    expect(entryScope(at('browse', { type: 'series' }))).toEqual({ kind: 'series' });
    expect(entryScope(at('browse', { type: 'movie', grid: 'all' }))).toEqual({ kind: 'movie' });
    // A phone's Browse publishes its side; Movies until it does.
    expect(entryScope(at('browse'))).toEqual({ kind: 'movie' });
    for (const s of ['home', 'title', 'person', 'settings', 'service'] as const) expect(entryScope(at(s))).toEqual(ALL);
    // Search keeps its own (the rail's Search pressed again).
    expect(entryScope(at('search', { scope: 'channels' }))).toEqual({ kind: 'channels' });
  });

  it('goes through Search params and back, never as `type` (which names a stack)', () => {
    const scopes: Scope[] = [
      ALL,
      { kind: 'movie' },
      { kind: 'series' },
      { kind: 'library' },
      { kind: 'channels' },
      { kind: 'channels', cat: 'g:src1:Sport', catName: 'Sport' },
    ];
    for (const s of scopes) {
      expect(scopeParams(s).type).toBeUndefined();
      expect(scopeOf(scopeParams(s))).toEqual(s);
    }
    expect(scopeParams(ALL)).toEqual({});
    // A category belongs to channels only; anything unknown searches everything.
    expect(scopeOf({ scope: 'movie', cat: 'g:a:b' })).toEqual({ kind: 'movie' });
    expect(scopeOf({ scope: 'nope' })).toEqual(ALL);
  });

  it('"Also in" lists the other scopes that found something, in a fixed order', () => {
    const counts = { movie: 4, series: 3, channels: 2, library: 0 };
    expect(alsoIn('movie', counts)).toEqual([
      { kind: 'series', n: 3 },
      { kind: 'channels', n: 2 },
    ]);
    expect(alsoIn('channels', { library: 1, movie: 2 })).toEqual([
      { kind: 'movie', n: 2 },
      { kind: 'library', n: 1 },
    ]);
    expect(alsoIn('all', counts)).toEqual([]);
  });

  it('ranks a category: the typed number first, then the category, then the rest', () => {
    const inSport = inCategory('g:src1:Sport:HD')!;
    expect(inSport('src1', 'Sport:HD')).toBe(true);
    expect(inSport('src1', 'Sport')).toBe(false);
    expect(inSport('src2', 'Sport:HD')).toBe(false);
    expect(inCategory('all:src2')!('src2', undefined)).toBe(true);
    expect(inCategory('fav')).toBeUndefined();
    const m = (name: string, rank: number, group: string) => ({ name, rank, group });
    const found = [
      m('A', 1, 'News'),
      m('B', 2, 'Sport:HD'),
      m('C', 0, 'Kids'),
      m('D', 3, 'Sport:HD'),
      m('E', 2, 'News'),
    ];
    expect(scopeChannels(found, (x) => inSport('src1', x.group)).map((x) => x.name)).toEqual(['C', 'B', 'D', 'A', 'E']);
    expect(scopeChannels(found, undefined).map((x) => x.name)).toEqual(['A', 'B', 'C', 'D', 'E']);
  });

  it('keeps recent searches per scope; everything keeps the key it always had', async () => {
    const kv = testKv();
    const base = 'app:search:recent';
    const of = (s: Scope['kind']) => createRecent(kv, () => base + recentSuffix(s));
    const all = of('all');
    const movie = of('movie');
    const channels = of('channels');
    await Promise.all([all.load(), movie.load(), channels.load()]);
    all.add('dune');
    movie.add('matrix');
    channels.add('rai');
    channels.add('sky');
    expect(all.getState().list).toEqual(['dune']);
    expect(movie.getState().list).toEqual(['matrix']);
    expect(channels.getState().list).toEqual(['sky', 'rai']);
    expect([...kv.data.keys()].sort()).toEqual([base, `${base}:channels`, `${base}:movie`]);
    // Read again after a restart: each scope its own list.
    const again = of('channels');
    await again.load();
    expect(again.getState().list).toEqual(['sky', 'rai']);
  });
});
