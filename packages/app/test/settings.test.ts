import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SUBTITLE_STYLE,
  NO_ADJUSTMENTS,
  type PlaybackState,
  type Preferences,
  type Status,
} from '@monktv/player/types';
import type { Kv } from '@monktv/platform/types';
import { SourceError } from '@monktv/sources';
import type { Source, SourceEntry, SourceInput } from '@monktv/sources';
import {
  createSettings,
  groupHidden,
  groupShut,
  moveName,
  orderNames,
  resetGroups,
  toggleHidden,
} from '../src/state/settings';
import { createSources } from '../src/state/sources';
import { configure } from '../src/config';
import { testKv } from './kv';

/** `trials`: sources whose next sync runs in the page while syncs run in a worker (as @monktv/sources says). */
type Place = { place?: 'worker' | 'page'; trials?: Set<string> };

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
      theme: 'warm',
      accent: 'vermilion',
      mode: 'auto',
      oled: false,
      motion: true,
      trailers: true,
      home: {},
    });
    const home = { order: ['top10-movie', 'continue'], custom: [] };
    s.update({ theme: 'moss', accent: 'pine', mode: 'light', motion: false, trailers: false, home });
    const again = createSettings(kv);
    await again.open('app:settings');
    expect(again.getState()).toMatchObject({
      theme: 'moss',
      accent: 'pine',
      mode: 'light',
      motion: false,
      trailers: false,
      home,
    });
  });

  it('a theme saved as one of the three old palettes becomes Indigo in its mode', async () => {
    for (const [old, want] of [
      ['blue', { mode: 'dark', oled: false }],
      ['oled', { mode: 'dark', oled: true }],
      ['light', { mode: 'light', oled: false }],
    ] as const) {
      const kv = testKv();
      await kv.set('app:settings', { theme: old, accent: 'rose' });
      const s = createSettings(kv);
      await s.open('app:settings');
      expect(s.getState()).toMatchObject({ theme: 'indigo', accent: 'vermilion', ...want });
    }
  });

  it('families and accents saved before Ink & seal become grounds and pigments without a prompt', async () => {
    const families = { navy: 'indigo', graphite: 'graphite', nord: 'graphite', forest: 'moss', ocean: 'moss' };
    const more = { ember: 'warm', rose: 'warm', nope: 'warm' };
    const accents = { gold: 'ochre', green: 'pine', blue: 'cobalt', violet: 'cobalt', rose: 'vermilion' };
    const pairs = Object.entries({ ...families, ...more });
    const tones = Object.entries({ ...accents, orange: 'vermilion', nope: 'vermilion' });
    for (let i = 0; i < Math.max(pairs.length, tones.length); i++) {
      const [theme, ground] = pairs[i % pairs.length]!;
      const [accent, pigment] = tones[i % tones.length]!;
      const kv = testKv();
      await kv.set('app:settings', { theme, accent, mode: 'light' });
      const s = createSettings(kv);
      await s.open('app:settings');
      expect(s.getState()).toMatchObject({ theme: ground, accent: pigment, mode: 'light' });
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

  it('hides a group, or shows it again, keeping the other prefs', () => {
    expect(toggleHidden(undefined, 'Sport')).toEqual({ hidden: ['Sport'] });
    expect(toggleHidden({ order: ['A'], hidden: ['Sport', 'B'] }, 'Sport')).toEqual({ order: ['A'], hidden: ['B'] });
  });

  it('resets the order and the hidden groups; a locked one stays locked', () => {
    expect(resetGroups({ order: ['B', 'A'], hidden: ['A'], locked: ['Adult'] })).toEqual({ locked: ['Adult'] });
    expect(resetGroups({ order: ['B', 'A'] })).toEqual({});
    expect(resetGroups(undefined)).toEqual({});
  });

  it("edits one source's groups and keeps the others'", async () => {
    const kv = testKv();
    const s = createSettings(kv);
    await s.open('settings');
    s.update({ groups: { a: { hidden: ['Kids'] }, b: { order: ['News'] } } });
    s.editGroups('a', (p) => ({ ...p, locked: ['Adult'] }));
    s.editGroups('c', (p) => ({ ...p, hidden: ['Sport'] }));
    expect(s.getState().groups).toEqual({
      a: { hidden: ['Kids'], locked: ['Adult'] },
      b: { order: ['News'] },
      c: { hidden: ['Sport'] },
    });
    expect(await kv.get('settings')).toMatchObject({ groups: s.getState().groups });
  });

  it('tells a locked group still shut: opened this session, it is not', () => {
    expect(groupShut('Adult', { locked: ['Adult'] })).toBe(true);
    expect(groupShut('Adult', { locked: ['Adult'] }, ['Adult'])).toBe(false);
    expect(groupShut('News', { locked: ['Adult'] })).toBe(false);
    expect(groupShut(undefined, { locked: [''] })).toBe(false);
  });
});

describe('sources store', () => {
  const idle: PlaybackState = {
    status: 'idle',
    behind: 0,
    back: 0,
    ahead: 0,
    full: false,
    pip: false,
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
    await sources.add({ url: 'Home' }, signal, { replace: 's1' });
    expect(sources.getState().entries.map((e) => e.name)).toEqual(['Home', 'Home 2', 'Home 3', 'Other']);
  });

  it('a new source asks about the one it repeats; keeping both or replacing does not', async () => {
    let n = 0;
    const sources = createSources(
      testKv(),
      {
        addSource: async (input: SourceInput, _signal, replaceId, twins) => {
          const twin = twins?.find((e) => e.key === input.url);
          if (twin) return { twin };
          const id = replaceId ?? `s${++n}`;
          return { entry: { id, kind: 'stremio', name: 'Add-on', enabled: true, key: input.url } };
        },
        removeSource: async () => undefined,
        openSource: async (entry) => ({ entry, find: async () => [] }) as unknown as Source,
      },
      {
        playback: { state: () => idle, subscribe: () => () => undefined },
        visible: () => false,
        onVisibility: () => () => undefined,
      },
    );
    await sources.add({ url: 'a' }, signal);
    const twin = sources.getState().entries[0];
    expect(await sources.add({ url: 'a' }, signal)).toEqual({ twin });
    expect(sources.getState().entries).toHaveLength(1);
    await sources.add({ url: 'a' }, signal, { both: true });
    expect(sources.getState().entries.map((e) => e.name)).toEqual(['Add-on', 'Add-on 2']);
    await sources.add({ url: 'a' }, signal, { replace: twin!.id });
    expect(sources.getState().entries).toHaveLength(2);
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
    // 'old' synced two days ago, 'new' never did; the app is shown and nothing plays (`status`: what plays).
    // `where.place`: where syncs run. `kv`: the device's storage, kept from an earlier run.
    const start = async (
      sync: (signal: AbortSignal, id: string) => Promise<void> = async () => undefined,
      { where = {}, status = 'idle', kv = testKv() }: { where?: Place; status?: Status; kv?: Kv } = {},
    ) => {
      vi.useFakeTimers();
      const entry = (id: string) => ({ id, kind: 'm3u', name: id, enabled: true }) as SourceEntry;
      await kv.set('app:sources', [entry('old'), entry('new')]);
      await kv.set('app:sync', { old: Date.now() - 2 * 24 * 3600 * 1000 });
      const synced: string[] = [];
      let shown: (v: boolean) => void = () => undefined;
      let state: PlaybackState = { ...idle, status };
      const subs = new Set<(s: PlaybackState) => void>();
      const sources = createSources(
        kv,
        {
          addSource: async () => ({ entry: entry('added') }),
          removeSource: async () => undefined,
          openSource: async (e) =>
            ({
              entry: e,
              sync: (signal: AbortSignal) => {
                synced.push(e.id);
                return sync(signal, e.id);
              },
            }) as unknown as Source,
          syncPlace: (id) => (where.place === 'worker' && id && where.trials?.has(id) ? 'page' : where.place),
        },
        {
          playback: {
            state: () => state,
            subscribe: (l) => {
              subs.add(l);
              return () => void subs.delete(l);
            },
          },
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
      const play = async (st: Status): Promise<void> => {
        state = { ...state, status: st };
        subs.forEach((l) => l(state));
        await vi.advanceTimersByTimeAsync(0);
      };
      return { sources, synced, stop, kv, play, shown: (v: boolean) => shown(v) };
    };
    /** A sync that runs until it is stopped. */
    const hang = (signal: AbortSignal): Promise<void> =>
      new Promise((_, no) => signal.addEventListener('abort', () => no(new DOMException('Stopped', 'AbortError'))));
    const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

    it('at start a source that never synced syncs at once, one with lists waits 6 minutes, even if shown again', async () => {
      const { sources, synced, stop, shown } = await start();
      expect(synced).toEqual(['new']);
      // Each sync's time is in the store: the one read at load, the one that just ran.
      expect(sources.getState().lastSync.old).toBeLessThan(Date.now() - 24 * 3600 * 1000);
      expect(sources.getState().lastSync.new).toBe(Date.now());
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

    it('stopSync resolves once the running sync has stopped, and never rejects', async () => {
      let end = (): void => undefined;
      const { sources, stop } = await start(
        (signal) =>
          new Promise((_, no) => {
            signal.addEventListener('abort', () => (end = () => no(new DOMException('Stopped', 'AbortError'))));
          }),
      );
      expect(sources.getState().syncing).toBe('new');
      let stopped = false;
      void sources.stopSync().then(() => (stopped = true));
      await vi.advanceTimersByTimeAsync(0);
      expect(stopped).toBe(false);
      end();
      await vi.advanceTimersByTimeAsync(0);
      expect(stopped).toBe(true);
      expect(sources.getState().syncing).toBeUndefined();
      stop();
    });

    it('while Play works no sync starts, though its video failed: Play opens another candidate, or asks', async () => {
      const { sources, synced, stop, play } = await start(undefined, { status: 'playing' });
      sources.setPlayWorking(true);
      await play('failed');
      await wait(60_000);
      expect(synced).toEqual([]);
      sources.setPlayWorking(false);
      await wait(0);
      expect(synced).toEqual(['new']);
      stop();
    });

    it('in a worker a sync starts beside a video after 30 s of steady play, and a stream opening stops it', async () => {
      const { sources, synced, stop, play } = await start(hang, { where: { place: 'worker' }, status: 'playing' });
      await wait(29_000);
      expect(synced).toEqual([]);
      await wait(1_000);
      expect(sources.getState().syncing).toBe('new');
      await play('paused');
      expect(sources.getState().syncing).toBe('new');
      await play('opening');
      expect(sources.getState().syncing).toBeUndefined();
      await play('playing');
      await wait(30_000);
      expect(synced).toEqual(['new', 'new']);
      stop();
    });

    it('in the page, or in a worker during a stall, it never runs beside a video', async () => {
      const page = await start(hang, { where: { place: 'page' }, status: 'playing' });
      await wait(3600_000);
      expect(page.synced).toEqual([]);
      expect(page.sources.refresh('old')).toBe(false);
      page.stop();
      // A stall beside a sync stops it, and no sync runs beside the video for an hour.
      const { sources, synced, stop, play } = await start(hang, { where: { place: 'worker' }, status: 'playing' });
      await wait(30_000);
      await play('buffering');
      expect(sources.getState().syncing).toBeUndefined();
      await play('playing');
      expect(sources.refresh('new')).toBe(false);
      // The hourly round an hour after the stall syncs again (the source due first: 'old', past its first minutes).
      await wait(3600_000);
      expect(synced).toEqual(['new']);
      await wait(3600_000);
      expect(synced).toEqual(['new', 'old']);
      stop();
    });

    it('in a worker a refresh while a video plays runs at once', async () => {
      const { sources, synced, stop } = await start(undefined, { where: { place: 'worker' }, status: 'playing' });
      expect(sources.refresh('old')).toBe(true);
      await wait(0);
      expect(synced).toEqual(['old']);
      stop();
    });

    it('a worker that fails moves the sync to the page: due again, run once nothing plays, no failure shown', async () => {
      const where: Place = { place: 'worker' };
      const { sources, synced, stop, play } = await start(
        async () => {
          if (where.place === 'page') return;
          where.place = 'page';
          throw new DOMException('Moved', 'AbortError');
        },
        { where, status: 'playing' },
      );
      await wait(30_000);
      expect(synced).toEqual(['new']);
      expect(sources.getState().failed).toEqual({});
      await wait(3600_000);
      expect(synced).toEqual(['new']);
      await play('ended');
      expect(synced.filter((id) => id === 'new')).toEqual(['new', 'new']);
      expect(sources.getState().lastSync.new).toBe(Date.now());
      stop();
    });

    it('a worker that reached no server: that source is tried in the page only once nothing plays, and the trial decides', async () => {
      const where: Place = { place: 'worker', trials: new Set() };
      const ran: string[] = [];
      /** The page's trial meets an outage, or gets the lists. */
      let outage = true;
      const { sources, stop, play } = await start(
        async (_signal, id) => {
          const trial = where.trials!.has(id);
          ran.push(`${id} in the ${trial ? 'page' : 'worker'}`);
          if (id !== 'new') return;
          if (!trial) {
            where.trials!.add(id);
            throw new DOMException('Moved', 'AbortError');
          }
          where.trials!.delete(id);
          if (outage) throw new SourceError('blocked-here', 'The server could not be reached.');
          where.place = 'page';
        },
        { where, status: 'playing' },
      );
      await wait(30_000);
      expect(ran).toEqual(['new in the worker']);
      expect(sources.getState().failed).toEqual({});
      // An hour of play: 'old' syncs beside it in its worker, 'new' never in the page, asked or not.
      await wait(3600_000);
      expect(ran).toEqual(['new in the worker', 'old in the worker']);
      expect(sources.refresh('new')).toBe(false);
      await play('ended');
      expect(ran.slice(2)).toEqual(['new in the page']);
      // An outage: the server's failure, and its next sync, an hour later, is in its worker beside a video again.
      expect(sources.getState().failed).toEqual({ new: 'blocked-here' });
      await play('playing');
      await wait(2 * 3600_000);
      expect(ran.slice(3)).toEqual(['new in the worker']);
      // This time the page's trial gets the lists: syncs run in the page, never beside a video.
      outage = false;
      await play('ended');
      expect(ran.slice(4)).toEqual(['new in the page']);
      expect(sources.getState().failed).toEqual({});
      expect(sources.getState().lastSync.new).toBe(Date.now());
      await play('playing');
      expect(sources.refresh('old')).toBe(false);
      stop();
    });

    it('after two runs in a row that died during a sync beside a video, none runs beside one until the version changes', async () => {
      const kv = testKv();
      const run = async (version: string) => {
        configure({ version });
        const r = await start(hang, { where: { place: 'worker' }, status: 'playing', kv });
        await wait(30_000);
        return r;
      };
      try {
        // Each run dies while its sync runs: its mark stays.
        expect((await run('1')).sources.getState().syncing).toBe('new');
        expect(await kv.get('app:sync:beside')).toEqual({ v: '1', deaths: 0, on: true });
        expect((await run('1')).sources.getState().syncing).toBe('new');
        const third = await run('1');
        expect(third.sources.getState().syncing).toBeUndefined();
        expect(third.sources.refresh('new')).toBe(false);
        // Nothing plays: it syncs as always.
        await third.play('ended');
        expect(third.sources.getState().syncing).toBe('new');
        third.stop();
        // A new version tries again, and a sync beside a video that ends clears the count.
        const next = await run('2');
        expect(next.sources.getState().syncing).toBe('new');
        next.stop();
        await wait(0);
        expect(await kv.get('app:sync:beside')).toEqual({ v: '2', deaths: 0 });
      } finally {
        configure({ version: undefined });
      }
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
    await store.add({ url: 'http://b' }, ctl.signal, { owner: 'main' });
    expect(store.getState().entries.map((e) => e.id)).toEqual(['s1', 's2']);
    store.setProfile('p-anna');
    expect(store.getState().entries.map((e) => e.id)).toEqual(['s1']);
    await store.add({ url: 'http://c' }, ctl.signal, { owner: 'p-anna' });
    store.move('s3', 0);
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

describe('sources: what plays and what only adds to it', () => {
  const idle = { status: 'idle' } as PlaybackState;
  const VIDEO = { video: true, films: true };
  const SUBS = { video: false, subtitles: true };
  const ROWS = { video: false, rows: 2 };
  const make = (kv = testKv(), offersOf?: (e: SourceEntry) => Promise<SourceEntry['offers'] & object>) => {
    const queue: SourceEntry[] = [];
    const store = createSources(
      kv,
      {
        addSource: async (_input: SourceInput, _signal, replaceId) => {
          const e = queue.shift()!;
          return { entry: replaceId ? { ...e, id: replaceId } : e };
        },
        removeSource: async () => undefined,
        openSource: async (entry) =>
          ({ entry, find: async () => [], update: async () => ({ video: true, films: true }) }) as unknown as Source,
        builtinAddons: () => [{ id: 'builtin-os', kind: 'stremio', name: 'OS', enabled: true, offers: SUBS }],
        ...(offersOf ? { offersOf } : {}),
      },
      {
        playback: { state: () => idle, subscribe: () => () => undefined },
        visible: () => false,
        onVisibility: () => () => undefined,
      },
    );
    const add = async (e: Omit<SourceEntry, 'enabled'> & { enabled?: boolean }, replaceId?: string) => {
      queue.push({ enabled: true, ...e } as SourceEntry);
      await store.add({ url: 'http://x' }, new AbortController().signal, { replace: replaceId });
    };
    return { store, add, kv };
  };
  const ids = (list: { entry: SourceEntry }[]) => list.map((s) => s.entry.id);

  it('Play uses only what gives video; subtitles come from video sources, subtitle extras and built-ins', async () => {
    const { store, add } = make();
    await store.load();
    store.setProfile('main');
    await add({ id: 'subs', kind: 'stremio', name: 'Subs', offers: SUBS });
    await add({ id: 'rows', kind: 'stremio', name: 'Rows', offers: ROWS });
    // Only extras: nothing plays, so Play says there are no sources.
    expect(ids(await store.enabled())).toEqual([]);
    await add({ id: 'iptv', kind: 'xtream', name: 'IPTV', offers: VIDEO });
    await add({ id: 'old', kind: 'm3u', name: 'Old' });
    // An entry whose offers are not known yet plays, as before.
    expect(ids(await store.enabled())).toEqual(['iptv', 'old']);
    expect(ids(await store.withAddons())).toEqual(['iptv', 'old', 'subs', 'builtin-os']);
    store.setEnabled('subs', false);
    store.setEnabled('builtin-os', false);
    expect(ids(await store.withAddons())).toEqual(['iptv', 'old']);
  });

  it('move(id, to) puts a source at a place of Play order; extras keep theirs; one write', async () => {
    const { store, add, kv } = make();
    await store.load();
    store.setProfile('main');
    await add({ id: 'a', kind: 'xtream', name: 'A', offers: VIDEO });
    await add({ id: 'x', kind: 'stremio', name: 'X', offers: SUBS });
    await add({ id: 'b', kind: 'm3u', name: 'B', offers: VIDEO });
    await add({ id: 'c', kind: 'jellyfin', name: 'C', offers: VIDEO });
    const writes = vi.spyOn(kv, 'set');
    store.move('c', 0);
    expect(store.getState().entries.map((e) => e.id)).toEqual(['c', 'x', 'a', 'b']);
    expect(writes).toHaveBeenCalledTimes(1);
    store.move('c', 9);
    expect(ids(await store.enabled())).toEqual(['a', 'b', 'c']);
    store.move('x', 0);
    expect(store.getState().entries.map((e) => e.id)).toEqual(['a', 'x', 'b', 'c']);
    expect(await kv.get('app:sources:order')).toEqual({ main: ['a', 'x', 'b', 'c'] });
  });

  it('an add-on set up with a new link turns on; one switched off by the user stays off', async () => {
    const { store, add } = make();
    await store.load();
    store.setProfile('main');
    await add({ id: 'cfg', kind: 'stremio', name: 'Cfg', enabled: false, offers: { video: true, setup: true } });
    await add({ id: 'cfg2', kind: 'stremio', name: 'Cfg2', offers: VIDEO });
    store.setEnabled('cfg2', false);
    await add({ id: 'n', kind: 'stremio', name: 'New name', offers: VIDEO }, 'cfg');
    await add({ id: 'n', kind: 'stremio', name: 'New name', offers: VIDEO }, 'cfg2');
    const e = store.getState().entries;
    expect(e.map((x) => [x.id, x.name, x.enabled, x.offers])).toEqual([
      ['cfg', 'Cfg', true, VIDEO],
      ['cfg2', 'Cfg2', false, VIDEO],
    ]);
  });

  it('Update keeps what an add-on gives now, and turns on one that no longer needs setup', async () => {
    const { store, add } = make();
    await store.load();
    store.setProfile('main');
    await add({ id: 'a', kind: 'stremio', name: 'A', enabled: false, offers: { video: true, setup: true } });
    expect(await store.update('a', new AbortController().signal)).toBe(true);
    expect(store.getState().entries[0]).toMatchObject({ enabled: true, offers: { video: true, films: true } });
  });

  it('entries saved before offers learn them once at load, and are saved with them', async () => {
    const kv = testKv();
    await kv.set('app:sources', [
      { id: 'a', kind: 'xtream', name: 'A', enabled: true },
      { id: 's', kind: 'stremio', name: 'S', enabled: true },
      { id: 'k', kind: 'm3u', name: 'K', enabled: true, offers: VIDEO },
    ]);
    const asked: string[] = [];
    const { store } = make(kv, async (e) => {
      asked.push(e.id);
      return e.kind === 'stremio' ? SUBS : { video: true, channels: true };
    });
    await store.load();
    store.setProfile('main');
    expect(asked).toEqual(['a', 's']);
    expect(ids(await store.enabled())).toEqual(['a', 'k']);
    expect(((await kv.get('app:sources')) as SourceEntry[]).map((e) => e.offers)).toEqual([
      { video: true, channels: true },
      SUBS,
      VIDEO,
    ]);
  });
});
