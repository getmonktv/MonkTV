import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Title } from '@monktv/catalog';
import type { FailReason, OpenResult, Playback, PlaybackState, Stream } from '@monktv/player/types';
import type { Candidate, Channel, FindListener, FindResult, Source, SourceEntry, TitleQuery } from '@monktv/sources';
import { createPlayController, type PlayDeps } from '../src/play/controller';
import { createUser } from '../src/state/user';
import { testKv } from './kv';

const movie: Title = { id: 'tmdb:movie:603', type: 'movie', name: 'The Matrix', tmdb: 603, year: 1999 };
const cand = (key: string, more: Partial<Candidate> = {}): Candidate => ({
  key,
  label: key,
  sure: true,
  format: 'hls',
  ...more,
});

function source(id: string): Source & { streamed: string[] } {
  const entry: SourceEntry = { id, kind: 'xtream', name: `Source ${id}`, enabled: true };
  const streamed: string[] = [];
  return {
    entry,
    streamed,
    find: async () => [],
    stream: async (key: string): Promise<Stream> => {
      streamed.push(`${id}/${key}`);
      return { url: `${id}/${key}`, format: 'hls', live: false };
    },
  };
}

/** A playback that runs `resolve` like the real one and answers per stream url. */
function fakePlayback(answers: Record<string, FailReason | 'superseded'> = {}) {
  const opened: Stream[] = [];
  const subs = new Set<(s: PlaybackState) => void>();
  let state: PlaybackState = { status: 'idle', position: 0, duration: 0, live: false, audio: [], text: [] };
  const pb: Pick<Playback, 'open' | 'close' | 'state' | 'subscribe'> & {
    opened: Stream[];
    emit(p: Partial<PlaybackState>): void;
    closes: number;
  } = {
    opened,
    closes: 0,
    async open(resolve): Promise<OpenResult> {
      const stream = await resolve(new AbortController().signal);
      opened.push(stream);
      const a = answers[stream.url];
      if (a === 'superseded') return { ok: false, superseded: true };
      if (a) return { ok: false, failure: { reason: a, detail: a } };
      return { ok: true };
    },
    async close() {
      pb.closes++;
    },
    state: () => state,
    subscribe(l) {
      subs.add(l);
      return () => {
        subs.delete(l);
      };
    },
    emit(p) {
      state = { ...state, ...p };
      subs.forEach((l) => l(state));
    },
  };
  return pb;
}

/** findAll whose answers arrive when the test releases them, in any order. */
function scriptedFind(results: Record<string, FindResult>) {
  const release = new Map<string, () => void>();
  const queries: TitleQuery[] = [];
  const findAll = (
    sources: Source[],
    query: TitleQuery,
    _signal: AbortSignal,
    onResult: FindListener,
  ): Promise<void> => {
    queries.push(query);
    return Promise.all(
      sources.map(
        (s) =>
          new Promise<void>((done) => {
            release.set(s.entry.id, () => {
              onResult(s, results[s.entry.id] ?? { candidates: [] });
              done();
            });
          }),
      ),
    ).then(() => undefined);
  };
  return { findAll, release: (id: string) => release.get(id)!(), queries };
}

function setup(
  list: Source[],
  results: Record<string, FindResult>,
  answers: Record<string, FailReason | 'superseded'> = {},
  more: Partial<PlayDeps> = {},
) {
  const playback = fakePlayback(answers);
  const find = scriptedFind(results);
  const user = createUser(testKv());
  const beforeOpen = vi.fn();
  const ctl = createPlayController({
    playback,
    support: (f) => (f === 'mkv' ? 'no' : 'yes'),
    sources: async () => list,
    findAll: find.findAll,
    user,
    beforeOpen,
    ...more,
  });
  return { ctl, playback, find, user, beforeOpen };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('play controller: title walk', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('tries sources in the user order and waits for each one to answer', async () => {
    const a = source('a'),
      b = source('b');
    const { ctl, playback, find } = setup([a, b], { a: { candidates: [cand('a1')] }, b: { candidates: [cand('b1')] } });
    const done = ctl.playTitle(movie);
    await tick();
    find.release('b');
    await tick();
    expect(playback.opened).toHaveLength(0);
    find.release('a');
    expect(await done).toEqual({ ok: true });
    expect(playback.opened.map((s) => s.url)).toEqual(['a/a1']);
  });

  it('plays only sure candidates this device can play', async () => {
    const a = source('a');
    const { ctl, playback, find } = setup([a], {
      a: { candidates: [cand('unsure', { sure: false }), cand('mkv', { format: 'mkv' }), cand('ok')] },
    });
    const done = ctl.playTitle(movie);
    await tick();
    find.release('a');
    await done;
    expect(playback.opened.map((s) => s.url)).toEqual(['a/ok']);
  });

  it('after not-found or unsupported tries the next candidate; after network the next source', async () => {
    const a = source('a'),
      b = source('b');
    const { ctl, playback, find } = setup(
      [a, b],
      { a: { candidates: [cand('gone'), cand('bad'), cand('slow'), cand('never')] }, b: { candidates: [cand('b1')] } },
      { 'a/gone': 'not-found', 'a/bad': 'unsupported', 'a/slow': 'network' },
    );
    const done = ctl.playTitle(movie);
    await tick();
    find.release('a');
    find.release('b');
    expect(await done).toEqual({ ok: true });
    expect(playback.opened.map((s) => s.url)).toEqual(['a/gone', 'a/bad', 'a/slow', 'b/b1']);
    expect(ctl.getState()).toMatchObject({ working: false, playing: { sourceId: 'b', candidate: { key: 'b1' } } });
  });

  it.each(['refused', 'busy', 'offline'] as const)('stops on %s and tells the user', async (reason) => {
    const a = source('a'),
      b = source('b');
    const { ctl, playback, find } = setup(
      [a, b],
      { a: { candidates: [cand('a1'), cand('a2')] }, b: { candidates: [cand('b1')] } },
      { 'a/a1': reason },
    );
    const done = ctl.playTitle(movie);
    await tick();
    find.release('a');
    find.release('b');
    expect(await done).toEqual({ ok: false, message: reason });
    expect(playback.opened.map((s) => s.url)).toEqual(['a/a1']);
    expect(ctl.getState()).toMatchObject({ working: false, failure: { message: reason } });
    expect(ctl.getState().playing).toBeUndefined();
  });

  it('stops quietly when superseded', async () => {
    const a = source('a');
    const { ctl, playback, find } = setup(
      [a],
      { a: { candidates: [cand('a1'), cand('a2')] } },
      { 'a/a1': 'superseded' },
    );
    const done = ctl.playTitle(movie);
    await tick();
    find.release('a');
    expect(await done).toEqual({ ok: false, superseded: true });
    expect(playback.opened).toHaveLength(1);
    expect(ctl.getState().failure).toBeUndefined();
  });

  it('a newer request ends the older walk before it opens anything', async () => {
    const a = source('a');
    const { ctl, playback, find } = setup([a], { a: { candidates: [cand('a1')] } });
    const first = ctl.playTitle(movie);
    await tick();
    const second = ctl.playTitle({ ...movie, id: 'tmdb:movie:604', name: 'Reloaded' });
    expect(await first).toEqual({ ok: false, superseded: true });
    await tick();
    find.release('a');
    expect(await second).toEqual({ ok: true });
    expect(playback.opened).toHaveLength(1);
  });

  it('says what is missing: no sources, or no source has the title', async () => {
    expect(await setup([], {}).ctl.playTitle(movie)).toEqual({ ok: false, message: 'no-sources' });
    const a = source('a');
    const { ctl, find } = setup([a], { a: { candidates: [cand('x', { sure: false })] } });
    const done = ctl.playTitle(movie);
    await tick();
    find.release('a');
    expect(await done).toEqual({ ok: false, message: 'nothing-found' });
  });

  it('asks for the episode, resumes where the user stopped and remembers the source', async () => {
    const a = source('a');
    const { ctl, playback, find, user, beforeOpen } = setup([a], { a: { candidates: [cand('e1', { group: 'g1' })] } });
    const series: Title = {
      id: 'tmdb:tv:1399',
      type: 'series',
      name: 'Game of Thrones',
      originalName: 'GoT',
      tmdb: 1399,
    };
    user.setProgress('tmdb:tv:1399:2:5', 600, 3000, { title: series, season: 2, episode: 5 });
    const done = ctl.playTitle(series, { season: 2, episode: 5 });
    await tick();
    find.release('a');
    await done;
    expect(find.queries[0]).toMatchObject({
      type: 'series',
      tmdb: 1399,
      season: 2,
      episode: 5,
      titles: ['Game of Thrones', 'GoT'],
    });
    expect(playback.opened[0]!.startAt).toBe(600);
    expect(beforeOpen).toHaveBeenCalledTimes(1);
    expect(user.get('tmdb:tv:1399:2:5')?.last).toEqual({ sourceId: 'a', key: 'e1', group: 'g1' });
    // Start over: the same episode from 0.
    const again = ctl.playTitle(series, { season: 2, episode: 5 }, undefined, true);
    await tick();
    find.release('a');
    await again;
    expect(playback.opened[1]!.startAt).toBeUndefined();
  });

  it('prefers the last source and release group for the next episode', async () => {
    const a = source('a'),
      b = source('b');
    const { ctl, playback, find } = setup([a, b], {
      a: { candidates: [cand('a1')] },
      b: { candidates: [cand('other', { group: 'x' }), cand('same', { group: 'g' })] },
    });
    const done = ctl.playTitle(movie, undefined, { sourceId: 'b', group: 'g' });
    await tick();
    find.release('b');
    await done;
    expect(playback.opened.map((s) => s.url)).toEqual(['b/same']);
  });
});

describe('play controller: channels and progress', () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  const channels: Channel[] = [
    { id: '1', name: 'One' },
    { id: '2', name: 'Two' },
    { id: '3', name: 'Three' },
  ];

  it('coalesces a burst of CH± into one open after the keys rest', async () => {
    vi.useFakeTimers();
    const a = source('a');
    const { ctl, playback } = setup([a], {});
    ctl.setZapList(channels.map((channel) => ({ source: a, channel })));
    await ctl.playChannel(a, channels[0]!);
    expect(playback.opened.map((s) => s.url)).toEqual(['a/1']);
    expect(ctl.zap(1)).toBe(true);
    await vi.advanceTimersByTimeAsync(100);
    ctl.zap(1);
    await vi.advanceTimersByTimeAsync(100);
    ctl.zap(1);
    expect(ctl.getState().zapping?.channel.name).toBe('One');
    await vi.advanceTimersByTimeAsync(349);
    expect(playback.opened).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(playback.opened.map((s) => s.url)).toEqual(['a/1', 'a/1']);
    ctl.zap(-1);
    await vi.advanceTimersByTimeAsync(350);
    expect(playback.opened.map((s) => s.url)).toEqual(['a/1', 'a/1', 'a/3']);
    expect(ctl.getState().playing).toMatchObject({ kind: 'channel', channel: { id: '3' } });
  });

  it('does not zap without a list', () => {
    expect(setup([], {}).ctl.zap(1)).toBe(false);
  });

  it('zaps only from a live channel: never with nothing playing, over a film or from a list a title play left behind', async () => {
    vi.useFakeTimers();
    const a = source('a');
    const { ctl, playback, find } = setup([a], { a: { candidates: [cand('m')] } });
    ctl.setZapList(channels.map((channel) => ({ source: a, channel })));
    expect(ctl.zap(1)).toBe(false);
    const done = ctl.playTitle(movie);
    await vi.advanceTimersByTimeAsync(0);
    find.release('a');
    await done;
    expect(ctl.zap(1)).toBe(false);
    // The title play cleared the list: a channel opened later has nothing to walk until a screen sets one.
    await ctl.playChannel(a, channels[0]!);
    expect(ctl.zap(1)).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(playback.opened.map((s) => s.url)).toEqual(['a/m', 'a/1']);
  });

  it('keeps what failed: the channel a refused zap opened, and the title asked for', async () => {
    vi.useFakeTimers();
    const a = source('a');
    const { ctl } = setup([a], {}, { 'a/2': 'refused' });
    ctl.setZapList(channels.map((channel) => ({ source: a, channel })));
    await ctl.playChannel(a, channels[0]!);
    ctl.zap(1);
    await vi.advanceTimersByTimeAsync(400);
    expect(ctl.getState()).toMatchObject({
      playing: undefined,
      failure: { message: 'refused', item: { kind: 'channel', channel: { id: '2' } } },
    });
    // CH± goes on from the channel that failed.
    expect(ctl.zap(1)).toBe(true);
    await ctl.stop();
    expect(ctl.getState().failure).toBeUndefined();
    expect(ctl.getState().zapping).toBeUndefined();
    vi.useRealTimers();
    expect(await setup([], {}).ctl.playTitle(movie)).toEqual({ ok: false, message: 'no-sources' });
    // A source whose account allows a fixed number of streams: the refusal says the account may be in use.
    const iptv = Object.assign(source('b'), { limited: true });
    expect(await setup([iptv], {}, { 'b/1': 'refused' }).ctl.playChannel(iptv, channels[0]!)).toEqual({
      ok: false,
      message: 'refused-shared',
    });
    const b = setup([], {});
    await b.ctl.playTitle(movie, { season: 1, episode: 2 });
    expect(b.ctl.getState().failure).toMatchObject({
      message: 'no-sources',
      request: { title: { id: movie.id }, season: 1, episode: 2 },
    });
  });

  it('saves progress every 10 s while playing and marks the title watched at the end', async () => {
    vi.useFakeTimers();
    const a = source('a');
    const { ctl, playback, find, user } = setup([a], { a: { candidates: [cand('a1')] } });
    const done = ctl.playTitle(movie);
    await vi.advanceTimersByTimeAsync(0);
    find.release('a');
    await done;
    playback.emit({ status: 'playing', position: 100, duration: 6000 });
    await vi.advanceTimersByTimeAsync(9999);
    expect(user.get('tmdb:movie:603')?.position).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(user.get('tmdb:movie:603')?.position).toBe(100);
    playback.emit({ position: 200 });
    await vi.advanceTimersByTimeAsync(10000);
    expect(user.get('tmdb:movie:603')?.position).toBe(200);
    playback.emit({ status: 'ended' });
    expect(user.get('tmdb:movie:603')?.watched).toBe(true);
  });

  it('stop closes the stream and keeps the position', async () => {
    const a = source('a');
    const { ctl, playback, find, user } = setup([a], { a: { candidates: [cand('a1')] } });
    const done = ctl.playTitle(movie);
    await tick();
    find.release('a');
    await done;
    playback.emit({ status: 'playing', position: 321, duration: 6000 });
    await ctl.stop();
    expect(playback.closes).toBe(1);
    expect(user.get('tmdb:movie:603')?.position).toBe(321);
    expect(ctl.getState().playing).toBeUndefined();
  });
});
