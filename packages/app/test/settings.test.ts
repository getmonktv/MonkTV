import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SUBTITLE_STYLE, NO_ADJUSTMENTS, type PlaybackState, type Preferences } from '@monktv/player/types';
import type { Source, SourceEntry, SourceInput } from '@monktv/sources';
import { createSettings, groupHidden, moveName, orderNames } from '../src/state/settings';
import { createSources } from '../src/state/sources';
import { testKv } from './kv';

describe('settings', () => {
  it('a blob saved before checkInUse and groups loads them with their defaults', async () => {
    const kv = testKv();
    await kv.set('app:settings', { language: 'it', autoplayNext: false });
    const s = createSettings(kv);
    await s.open('app:settings');
    expect(s.getState()).toMatchObject({ language: 'it', autoplayNext: false, checkInUse: true, groups: {} });
  });

  it('theme, animations, trailers and Home rows: defaults for an old value, saved and loaded again', async () => {
    const kv = testKv();
    await kv.set('app:settings', { language: 'it' });
    const s = createSettings(kv);
    await s.open('app:settings');
    expect(s.getState()).toMatchObject({
      theme: 'navy',
      mode: 'dark',
      oled: false,
      motion: true,
      trailers: true,
      home: {},
    });
    const home = { order: ['top10-movie', 'continue'], custom: [] };
    s.update({ theme: 'nord', mode: 'light', motion: false, trailers: false, home });
    const again = createSettings(kv);
    await again.open('app:settings');
    expect(again.getState()).toMatchObject({ theme: 'nord', mode: 'light', motion: false, trailers: false, home });
  });

  it('a theme saved as one of the three old palettes becomes Navy in its mode', async () => {
    for (const [old, want] of [
      ['blue', { mode: 'dark', oled: false }],
      ['oled', { mode: 'dark', oled: true }],
      ['light', { mode: 'light', oled: false }],
    ] as const) {
      const kv = testKv();
      await kv.set('app:settings', { theme: old, accent: 'rose' });
      const s = createSettings(kv);
      await s.open('app:settings');
      expect(s.getState()).toMatchObject({ theme: 'navy', accent: 'rose', ...want });
    }
  });

  it('the subtitles look: the default for an old blob, kept on the device and given to the player', async () => {
    const kv = testKv();
    await kv.set('app:settings', { language: 'it' });
    const sent: Preferences[] = [];
    const s = createSettings(kv, (p) => sent.push(p));
    await s.open('app:settings');
    expect(sent[sent.length - 1]?.subtitles).toEqual(DEFAULT_SUBTITLE_STYLE);
    const look = { size: 150, position: 10, color: 'yellow' as const, background: 'box' as const };
    s.update({ subtitleStyle: look });
    expect(sent[sent.length - 1]?.subtitles).toEqual(look);
    const again = createSettings(kv, (p) => sent.push(p));
    await again.open('app:settings');
    expect(again.getState().subtitleStyle).toEqual(look);
    expect(sent[sent.length - 1]?.subtitles).toEqual(look);
  });

  it('a TMDB list row saved before rows could show any TMDB page loads as a TMDB list', async () => {
    const kv = testKv();
    const list = { id: 'c-1', name: 'Mine', style: 'poster', def: { kind: 'tmdb-list', id: 7001 } };
    const mdb = { id: 'c-2', name: 'Top', style: 'wide', def: { kind: 'mdblist', path: 'u/s' } };
    await kv.set('app:settings', { home: { order: ['c-2', 'c-1'], custom: [list, mdb] } });
    const s = createSettings(kv);
    await s.open('app:settings');
    expect(s.getState().home).toEqual({
      order: ['c-2', 'c-1'],
      custom: [{ ...list, def: { kind: 'tmdb', of: 'list', id: 7001 } }, mdb],
    });
  });

  it('orders groups: the user order first, then the provider order; names no longer sent are dropped', () => {
    const names = ['News', 'Sport', 'Kids', 'Movies'];
    expect(orderNames(names, undefined)).toEqual(names);
    expect(orderNames(names, ['Kids', 'Gone', 'News'])).toEqual(['Kids', 'News', 'Sport', 'Movies']);
    expect(orderNames(names, [])).toEqual(names);
  });

  it('moves a group to the top or one step, and stops at the edges', () => {
    const o = ['A', 'B', 'C'];
    expect(moveName(o, 'C', 'top')).toEqual(['C', 'A', 'B']);
    expect(moveName(o, 'B', -1)).toEqual(['B', 'A', 'C']);
    expect(moveName(o, 'B', 1)).toEqual(['A', 'C', 'B']);
    expect(moveName(o, 'A', -1)).toEqual(o);
    expect(moveName(o, 'C', 1)).toEqual(o);
    expect(moveName(o, 'Z', 1)).toEqual(o);
    expect(o).toEqual(['A', 'B', 'C']);
  });

  it('tells a hidden group; a channel with no group is never hidden', () => {
    expect(groupHidden('Kids', { hidden: ['Kids'] })).toBe(true);
    expect(groupHidden('News', { hidden: ['Kids'] })).toBe(false);
    expect(groupHidden(undefined, { hidden: [''] })).toBe(false);
    expect(groupHidden('Kids', undefined)).toBe(false);
  });
});

describe('sources store', () => {
  const idle: PlaybackState = {
    status: 'idle',
    position: 0,
    duration: 0,
    live: false,
    audio: [],
    text: [],
    adjustments: NO_ADJUSTMENTS,
  };
  const setup = () => {
    const settings = createSettings(testKv());
    let n = 0;
    const removed: string[] = [];
    const shifts: number[] = [];
    const sources = createSources(
      testKv(),
      {
        addSource: async (input: SourceInput, _signal, replaceId) => ({
          entry: { id: replaceId ?? `s${++n}`, kind: 'm3u', name: input.url, enabled: true } as SourceEntry,
        }),
        removeSource: async (id) => {
          removed.push(id);
        },
        openSource: async (entry) =>
          ({
            entry,
            find: async () => [],
            stream: async () => ({ url: '', format: 'hls', live: true }),
            setGuideShift: async (m: number) => {
              shifts.push(m);
            },
          }) as Source,
      },
      {
        playback: { state: () => idle, subscribe: () => () => undefined },
        visible: () => false,
        onVisibility: () => () => undefined,
        removed: (id) => settings.forgetSource(id),
      },
    );
    return { settings, sources, removed, shifts };
  };
  const signal = new AbortController().signal;

  it('gives a name that is taken a number', async () => {
    const { sources } = setup();
    await sources.add({ url: 'Home' }, signal);
    await sources.add({ url: 'Home' }, signal);
    await sources.add({ url: 'Home' }, signal);
    await sources.add({ url: 'Other' }, signal);
    expect(sources.getState().entries.map((e) => e.name)).toEqual(['Home', 'Home 2', 'Home 3', 'Other']);
    // A replaced source keeps its name.
    await sources.add({ url: 'Home' }, signal, 's1');
    expect(sources.getState().entries.map((e) => e.name)).toEqual(['Home', 'Home 2', 'Home 3', 'Other']);
  });

  it("removing a source drops its group settings and nothing else's", async () => {
    const { settings, sources, removed } = setup();
    await sources.add({ url: 'A' }, signal);
    await sources.add({ url: 'B' }, signal);
    settings.update({ groups: { s1: { hidden: ['Kids'] }, s2: { order: ['News'] } } });
    await sources.remove('s1');
    expect(removed).toEqual(['s1']);
    expect(settings.getState().groups).toEqual({ s2: { order: ['News'] } });
  });

  it('a guide shift goes to the source, and screens are told the guide changed', async () => {
    const { sources, shifts } = setup();
    await sources.add({ url: 'A' }, signal);
    expect(sources.getState().guides).toBe(0);
    await sources.setGuideShift('s1', 60);
    expect(shifts).toEqual([60]);
    expect(sources.getState().guides).toBe(1);
    await sources.setGuideShift('missing', 60);
    expect(sources.getState().guides).toBe(1);
  });

  describe('sync schedule', () => {
    afterEach(() => {
      vi.useRealTimers();
    });
    // 'old' synced two days ago, 'new' never did; the app is shown and nothing plays.
    const start = async () => {
      vi.useFakeTimers();
      const kv = testKv();
      const entry = (id: string) => ({ id, kind: 'm3u', name: id, enabled: true }) as SourceEntry;
      await kv.set('app:sources', [entry('old'), entry('new')]);
      await kv.set('app:sync', { old: Date.now() - 2 * 24 * 3600 * 1000 });
      const synced: string[] = [];
      let shown: (v: boolean) => void = () => undefined;
      const sources = createSources(
        kv,
        {
          addSource: async () => ({ entry: entry('added') }),
          removeSource: async () => undefined,
          openSource: async (e) =>
            ({
              entry: e,
              sync: async () => {
                synced.push(e.id);
              },
            }) as unknown as Source,
        },
        {
          playback: { state: () => idle, subscribe: () => () => undefined },
          visible: () => true,
          onVisibility: (h) => {
            shown = h;
            return () => undefined;
          },
        },
      );
      await sources.load();
      const stop = sources.startSync();
      await vi.advanceTimersByTimeAsync(0);
      return { sources, synced, stop, shown: (v: boolean) => shown(v) };
    };

    it('at start a source that never synced syncs at once, one with lists waits 6 minutes, even if shown again', async () => {
      const { synced, stop, shown } = await start();
      expect(synced).toEqual(['new']);
      await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
      shown(false);
      shown(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(synced).toEqual(['new']);
      await vi.advanceTimersByTimeAsync(4 * 60 * 1000);
      expect(synced).toEqual(['new', 'old']);
      // Synced now: not again within 24 h.
      await vi.advanceTimersByTimeAsync(3 * 3600 * 1000);
      expect(synced).toEqual(['new', 'old']);
      stop();
    });

    it('during the first minutes a refresh or a new source syncs at once', async () => {
      const { sources, synced, stop } = await start();
      expect(sources.refresh('old')).toBe(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(synced).toEqual(['new', 'old']);
      await sources.add({ url: 'x' }, signal);
      await vi.advanceTimersByTimeAsync(0);
      expect(synced).toEqual(['new', 'old', 'added']);
      stop();
    });
  });
});

describe('sources store › global and personal', () => {
  it('a profile sees global sources and its own; another profile never sees them; removing a profile removes its own', async () => {
    const kv = testKv();
    let n = 0;
    const removed: string[] = [];
    const store = createSources(
      kv,
      {
        addSource: async () => ({ entry: { id: `s${++n}`, kind: 'm3u', name: 'List', enabled: true } }),
        removeSource: async (id) => void removed.push(id),
        openSource: async () => ({}) as never,
      },
      {
        playback: { state: () => ({ status: 'idle' }) as never, subscribe: () => () => undefined },
        visible: () => false,
        onVisibility: () => () => undefined,
      },
    );
    await store.load();
    store.setProfile('main');
    const ctl = new AbortController();
    await store.add({ url: 'http://a' }, ctl.signal);
    await store.add({ url: 'http://b' }, ctl.signal, undefined, 'main');
    expect(store.getState().entries.map((e) => e.id)).toEqual(['s1', 's2']);
    store.setProfile('p-anna');
    expect(store.getState().entries.map((e) => e.id)).toEqual(['s1']);
    await store.add({ url: 'http://c' }, ctl.signal, undefined, 'p-anna');
    store.move('s3', -1);
    store.setProfile('main');
    // Each profile has its own order: Anna's move left main's as it was.
    expect(store.getState().entries.map((e) => e.id)).toEqual(['s1', 's2']);
    store.setOwner('s2', undefined);
    store.setProfile('p-anna');
    expect(store.getState().entries.map((e) => e.id)).toEqual(['s3', 's1', 's2']);
    await store.removeOwned('p-anna');
    expect(removed).toEqual(['s3']);
    expect(((await kv.get('app:sources')) as { id: string }[]).map((e) => e.id)).toEqual(['s1', 's2']);
  });
});
