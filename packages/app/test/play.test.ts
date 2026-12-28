import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Catalog, Episode, Title } from '@monktv/catalog';
import { NO_ADJUSTMENTS, StreamError } from '@monktv/player/types';
import type { FailReason, OpenResult, Playback, PlaybackState, Stream, Subtitle } from '@monktv/player/types';
import type {
  Candidate,
  Channel,
  FindListener,
  FindResult,
  InUse,
  Source,
  SourceEntry,
  TitleQuery,
} from '@monktv/sources';
import { SourceError } from '@monktv/sources';
import {
  createPlayController,
  orderSubtitles,
  timedFirst,
  type PlayDeps,
  type SavedFile,
} from '../src/play/controller';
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

/** A source; with `counts`, an IPTV account whose `inUse()` answers them in turn (then the last one again). */
function source(id: string, counts?: Array<InUse | undefined>): Source & { streamed: string[]; checks: number } {
  const entry: SourceEntry = { id, kind: 'xtream', name: `Source ${id}`, enabled: true };
  const streamed: string[] = [];
  const s: Source & { streamed: string[]; checks: number } = {
    entry,
    streamed,
    checks: 0,
    find: async () => [],
    stream: async (key: string): Promise<Stream> => {
      streamed.push(`${id}/${key}`);
      return { url: `${id}/${key}`, format: 'hls', live: false };
    },
  };
  if (counts) {
    Object.assign(s, { limited: true });
    s.inUse = async () => counts[Math.min(s.checks++, counts.length - 1)];
  }
  return s;
}
const FULL: InUse = { active: 1, max: 1 };
const FREE: InUse = { active: 0, max: 1 };

/** A playback that runs `resolve` like the real gate: the newest call wins, the old stream is closed before the next
 *  one opens, a throwing `resolve` ends the open with its StreamError reason (else 'network'). Answers per stream url.
 *  `openMs`: how long an open takes. */
function fakePlayback(answers: Record<string, FailReason | 'superseded'> = {}, openMs = 0) {
  const opened: Stream[] = [];
  const subs = new Set<(s: PlaybackState) => void>();
  let state: PlaybackState = {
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
  let calls = 0;
  const pb: Pick<Playback, 'open' | 'close' | 'state' | 'subscribe'> & {
    opened: Stream[];
    emit(p: Partial<PlaybackState>): void;
    closes: number;
    /** Streams held now, and at most. */
    held: number;
    maxHeld: number;
    /** The last open's `reopen`: what the gate calls once the app shows after hiding closed the stream. */
    reopen?: (at: number | undefined) => void;
  } = {
    opened,
    closes: 0,
    held: 0,
    maxHeld: 0,
    async open(resolve, reopen): Promise<OpenResult> {
      const me = ++calls;
      pb.reopen = reopen;
      pb.held = 0;
      if (openMs) await new Promise((r) => setTimeout(r, openMs));
      if (me !== calls) return { ok: false, superseded: true };
      let stream: Stream;
      try {
        stream = await resolve(new AbortController().signal);
      } catch (e) {
        return { ok: false, failure: { reason: e instanceof StreamError ? e.reason : 'network', detail: String(e) } };
      }
      if (me !== calls) return { ok: false, superseded: true };
      opened.push(stream);
      const a = answers[stream.url];
      if (a === 'superseded') return { ok: false, superseded: true };
      if (a) return { ok: false, failure: { reason: a, detail: a } };
      pb.maxHeld = Math.max(pb.maxHeld, ++pb.held);
      return { ok: true };
    },
    async close() {
      pb.closes++;
      pb.held = 0;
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

/** findAll whose answers arrive when the test releases them, in any order. As the real one, nothing is reported after
 *  its signal aborts, and it ends then. */
function scriptedFind(results: Record<string, FindResult>) {
  const release = new Map<string, () => void>();
  const queries: TitleQuery[] = [];
  const findAll = (
    sources: Source[],
    query: TitleQuery,
    signal: AbortSignal,
    onResult: FindListener,
  ): Promise<void> => {
    queries.push(query);
    return Promise.all(
      sources.map(
        (s) =>
          new Promise<void>((done) => {
            signal.addEventListener('abort', () => done());
            release.set(s.entry.id, () => {
              if (!signal.aborted) onResult(s, results[s.entry.id] ?? { candidates: [] });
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

  it("the add-ons' subtitles in the user's languages follow the stream's own; a slow add-on never holds the video", async () => {
    const a = source('a');
    const vtt = (language: string, n = 1) =>
      Array.from({ length: n }, (_, i) => ({
        url: `https://subs/${language}/${i}`,
        label: '',
        language,
        format: 'srt' as const,
      }));
    const asked: TitleQuery[] = [];
    const { ctl, playback, find } = setup(
      [a],
      { a: { candidates: [cand('a1')] } },
      {},
      {
        subtitles: async (q) => {
          asked.push(q);
          return orderSubtitles(vtt('deu', 2).concat(vtt('ita', 5), vtt('eng'), vtt('ita', 1)), ['it-IT', 'en']);
        },
      },
    );
    const done = ctl.playTitle(movie);
    await tick();
    find.release('a');
    await done;
    expect(asked).toHaveLength(1);
    // Every language kept, each file once: the profile's first, in its order, then the rest as the add-ons gave them.
    expect(playback.opened[0]!.subtitles!.map((s) => s.url)).toEqual([
      'https://subs/ita/0',
      'https://subs/ita/1',
      'https://subs/ita/2',
      'https://subs/ita/3',
      'https://subs/ita/4',
      'https://subs/eng/0',
      'https://subs/deu/0',
      'https://subs/deu/1',
    ]);
    // An add-on that does not answer: the video opens 4 s after it was asked, with none of its subtitles.
    vi.useFakeTimers();
    const slow = setup([a], { a: { candidates: [cand('a1')] } }, {}, { subtitles: () => new Promise(() => undefined) });
    const late = slow.ctl.playTitle(movie);
    await vi.advanceTimersByTimeAsync(0);
    slow.find.release('a');
    await vi.advanceTimersByTimeAsync(3999);
    expect(slow.playback.opened).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    await late;
    expect(slow.playback.opened[0]!.subtitles).toBeUndefined();
  });

  it('the stream carries the codecs its candidate names, so the player picks its engine before opening', async () => {
    const a = source('a');
    const { ctl, playback, find } = setup(
      [a],
      { a: { candidates: [cand('a1', { videoCodec: 'VP9', audio: 'TrueHD Atmos' }), cand('a2')] } },
      {},
    );
    const done = ctl.playTitle(movie);
    await tick();
    find.release('a');
    await done;
    expect(playback.opened[0]!.codecs).toEqual({ video: 'VP9', audio: 'TrueHD Atmos' });
  });

  it("lists each language's add-on versions timed to the candidate that plays first, the best noted; else as given", async () => {
    const sub = (url: string, language: string, release?: string, sdh = false) => ({
      url,
      label: '',
      language,
      format: 'srt' as const,
      ...(release ? { release } : {}),
      ...(sdh ? { sdh } : {}),
    });
    // OpenSubtitles' English for a film, in its order, with Italian around it.
    const given = [
      sub('it0', 'ita', 'Sintel.2010.1080p.WEB-DL.H.264-GROUPC'),
      sub('it1', 'ita', 'Sintel.2010.1080p.BluRay.x264-GROUPA'),
      sub('en0', 'eng', 'Sintel.2010.1080p.MA.WEB-DL.DDP5.1.Atmos.H.264 (SDH)', true),
      sub('en1', 'eng', 'Sintel.2010.720p.BluRay.x264-GROUPB.Sdh', true),
      sub('en2', 'eng', 'Sintel.2010.720p.BluRay.x264-GROUPB'),
      sub('en3', 'eng', 'Sintel.2010.1080p.MA.WEB-DL.DDP5.1.Atmos.H.264'),
      sub('en4', 'eng', 'Sintel.2010.1080p.BluRay.x264-GROUPA-HI', true),
      sub('en5', 'eng', 'Sintel.2010.1080p.BluRay.x264-GROUPA'),
      sub('en6', 'eng'),
    ];
    const order = (label: string, more: Partial<Candidate> = {}) =>
      timedFirst(given, cand('x', { label, ...more })).map((x) => `${x.url}${x.matches ? '*' : ''}`);
    // The same group and cut first, the plain before SDH; then the same cut; languages keep their places.
    expect(order('Sintel.2010.1080p.BluRay.x264-GROUPA')).toEqual([
      'it1*',
      'it0',
      'en5*',
      'en4*',
      'en2',
      'en1',
      'en0',
      'en3',
      'en6',
    ]);
    // A WEB-DL video: the service's cut first; the label says no cut but the source's details do.
    expect(order('Sintel 💾 3 GB', { release: 'WEB-DL', resolution: 1080 })).toEqual([
      'it0*',
      'it1',
      'en3*',
      'en0*',
      'en1',
      'en2',
      'en4',
      'en5',
      'en6',
    ]);
    // Nothing known: the add-ons' order, nothing noted.
    expect(order('Mock answer 1')).toEqual(given.map((x) => x.url));
    expect(given.some((x) => 'matches' in x)).toBe(false);
    // Through Play: the stream carries them so, after its own.
    const a = source('a');
    const { ctl, playback, find } = setup(
      [a],
      { a: { candidates: [cand('a1', { label: 'Sintel.2010.1080p.BluRay.x264-GROUPA' })] } },
      {},
      { subtitles: async () => given },
    );
    const done = ctl.playTitle(movie);
    await tick();
    find.release('a');
    await done;
    expect(playback.opened[0]!.subtitles!.map((x) => x.url).slice(0, 3)).toEqual(['it1', 'it0', 'en5']);
    expect(playback.opened[0]!.subtitles![2]!.matches).toBe(true);
  });

  it("asks again by the file's hash when its add-on gave it: those made for the file come first", async () => {
    const a = source('a');
    const asked: Array<TitleQuery['video']> = [];
    const sub = (url: string, more: Partial<Subtitle> = {}): Subtitle => ({
      url,
      label: '',
      language: 'eng',
      format: 'srt',
      ...more,
    });
    const { ctl, playback, find } = setup(
      [a],
      {
        a: {
          candidates: [
            cand('a1', { label: 'Sintel.2010.1080p.BluRay.x264-GROUPA', videoHash: '0123456789abcdef', sizeBytes: 42 }),
          ],
        },
      },
      {},
      {
        subtitles: async (q) => {
          asked.push(q.video);
          return q.video
            ? [sub('hash', { exact: true }), sub('timed', { release: 'Sintel.2010.1080p.BluRay.x264-GROUPA' })]
            : [sub('plain'), sub('timed', { release: 'Sintel.2010.1080p.BluRay.x264-GROUPA' })];
        },
      },
    );
    const done = ctl.playTitle(movie);
    await tick();
    find.release('a');
    await done;
    expect(asked).toEqual([undefined, { hash: '0123456789abcdef', size: 42 }]);
    expect(playback.opened[0]!.subtitles!.map((x) => `${x.url}${x.matches ? '*' : ''}`)).toEqual([
      'hash*',
      'timed',
      'plain',
    ]);
  });

  it('plays only sure candidates this device can play, never one that would start a download', async () => {
    const a = source('a');
    const { ctl, playback, find } = setup([a], {
      a: {
        candidates: [
          cand('unsure', { sure: false }),
          cand('mkv', { format: 'mkv' }),
          cand('download', { waits: true }),
          cand('ok'),
        ],
      },
    });
    const done = ctl.playTitle(movie);
    await tick();
    find.release('a');
    await done;
    expect(playback.opened.map((s) => s.url)).toEqual(['a/ok']);
  });

  it('tries a format the device only may play (a TV MKV) after the others, and goes on when it fails', async () => {
    const a = source('a'),
      b = source('b');
    const { ctl, playback, find } = setup(
      [a, b],
      {
        a: { candidates: [cand('mkv', { format: 'mkv' }), cand('mp4', { format: 'mp4' })] },
        b: { candidates: [cand('b1')] },
      },
      { 'a/mp4': 'not-found', 'a/mkv': 'unsupported' },
      { support: (f) => (f === 'mkv' ? 'maybe' : 'yes') },
    );
    const done = ctl.playTitle(movie);
    await tick();
    find.release('a');
    find.release('b');
    expect(await done).toEqual({ ok: true });
    expect(playback.opened.map((s) => s.url)).toEqual(['a/mp4', 'a/mkv', 'b/b1']);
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

  it('stops at a failure the player cannot explain (it may be a refusal) and says the format or the account', async () => {
    const a = Object.assign(source('a'), { limited: true }),
      b = source('b');
    const results = { a: { candidates: [cand('a1'), cand('a2')] }, b: { candidates: [cand('b1'), cand('b2')] } };
    const iptv = setup([a], results, { 'a/a1': 'unknown' });
    const done = iptv.ctl.playTitle(movie);
    await tick();
    iptv.find.release('a');
    expect(await done).toEqual({ ok: false, message: 'unknown-shared' });
    expect(iptv.playback.opened.map((s) => s.url)).toEqual(['a/a1']);
    // A source with no stream limit: no account to name.
    const plain = setup([b], results, { 'b/b1': 'unknown' });
    const other = plain.ctl.playTitle(movie);
    await tick();
    plain.find.release('b');
    expect(await other).toEqual({ ok: false, message: 'unknown' });
    expect(plain.playback.opened.map((s) => s.url)).toEqual(['b/b1']);
  });

  it('says which candidate did not play while the next one opens, and forgets it once one plays', async () => {
    const a = source('a'),
      b = source('b');
    const { ctl, find } = setup(
      [a, b],
      { a: { candidates: [cand('gone'), cand('slow')] }, b: { candidates: [cand('b1')] } },
      { 'a/gone': 'not-found', 'a/slow': 'network' },
    );
    const seen: string[] = [];
    const off = ctl.subscribe((s) => {
      if (s.retry && s.playing?.kind === 'title')
        seen.push(`${(s.retry.from as { candidate: { key: string } }).candidate.key}>${s.playing.candidate.key}`);
    });
    const done = ctl.playTitle(movie);
    await tick();
    find.release('a');
    find.release('b');
    await done;
    off();
    // While a/slow opens, a/gone is the one that did not play; while b/b1 opens, a/slow.
    expect([...new Set(seen)]).toEqual(['gone>slow', 'slow>b1']);
    expect(ctl.getState().retry).toBeUndefined();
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
    const a = source('a'),
      b = source('b');
    const { ctl, find, playback } = setup([a, b], { a: { candidates: [] }, b: { candidates: [] } });
    const done = ctl.playTitle(movie);
    await tick();
    find.release('a');
    find.release('b');
    expect(await done).toEqual({ ok: false, message: 'nothing-found' });
    expect(playback.opened).toHaveLength(0);
  });

  it.each<[string, FindResult]>([
    ['unsure', { candidates: [cand('x', { sure: false })] }],
    ['unsupported', { candidates: [cand('x', { format: 'mkv' })] }],
    ['not-ready', { error: new SourceError('not-ready', 'x') }],
    ['not-searched', { error: new SourceError('unreachable', 'x') }],
  ])('never says nothing-found when a source answered %s', async (message, answer) => {
    const a = source('a'),
      b = source('b');
    const { ctl, find, playback } = setup([a, b], { a: answer, b: { candidates: [] } });
    const done = ctl.playTitle(movie);
    await tick();
    find.release('a');
    find.release('b');
    expect(await done).toEqual({ ok: false, message });
    // An uncertain match is never played by itself.
    expect(playback.opened).toHaveLength(0);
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

  it('the next episode: in the season, else the first of the next one, with its name and still; none after the last', async () => {
    const a = source('a');
    const seasons: Record<number, Episode[]> = {
      1: [
        { season: 1, episode: 1, name: 'Pilot' },
        { season: 1, episode: 2, name: 'Second', still: 'https://img/s2.jpg' },
      ],
      2: [
        { season: 2, episode: 0, name: 'Special' },
        { season: 2, episode: 1, name: 'Back' },
      ],
    };
    const catalog = { episodes: async (_id: string, n: number) => seasons[n] ?? [] } as unknown as Catalog;
    const { ctl } = setup([a], {}, {}, { catalog: () => catalog });
    const series: Title = { id: 'tmdb:tv:1', type: 'series', name: 'Show', tmdb: 1 };
    await ctl.playCandidate(a, cand('e1'), series, { season: 1, episode: 1 });
    expect(await ctl.nextEpisode()).toEqual({ season: 1, episode: 2, name: 'Second', still: 'https://img/s2.jpg' });
    await ctl.playCandidate(a, cand('e2'), series, { season: 1, episode: 2 });
    expect(await ctl.nextEpisode()).toEqual({ season: 2, episode: 1, name: 'Back' });
    await ctl.playCandidate(a, cand('e3'), series, { season: 2, episode: 1 });
    expect(await ctl.nextEpisode()).toBeUndefined();
    // Nothing follows the last special.
    seasons[0] = [{ season: 0, episode: 1, name: 'Making of' }];
    await ctl.playCandidate(a, cand('s1'), series, { season: 0, episode: 1 });
    expect(await ctl.nextEpisode()).toBeUndefined();
  });

  it('an episode still to air is not offered nor played, but Continue watching keeps it for its day', async () => {
    const a = source('a');
    const eps: Episode[] = [
      { season: 1, episode: 1, name: 'Pilot' },
      { season: 1, episode: 2, name: 'Second', airDate: '2099-01-01' },
    ];
    const catalog = { episodes: async (_id: string, n: number) => (n === 1 ? eps : []) } as unknown as Catalog;
    const { ctl, playback, user } = setup([a], {}, {}, { catalog: () => catalog });
    const series: Title = { id: 'tmdb:tv:1', type: 'series', name: 'Show', tmdb: 1 };
    await ctl.playCandidate(a, cand('e1'), series, { season: 1, episode: 1 });
    playback.emit({ status: 'playing', position: 100, duration: 3000 });
    playback.emit({ status: 'ended' });
    expect(await ctl.nextEpisode()).toBeUndefined();
    await ctl.playNext();
    expect(playback.opened).toHaveLength(1);
    expect(user.get('tmdb:tv:1:1:1')!.next).toEqual({ season: 1, episode: 2, airDate: '2099-01-01' });
  });

  it('Next episode over the credits leaves the episode watched, also while it plays on until the next one opens', async () => {
    vi.useFakeTimers();
    const a = source('a');
    const eps: Episode[] = [1, 2].map((episode) => ({ season: 1, episode, name: `${episode}`, airDate: '2020-01-01' }));
    const catalog = { episodes: async () => eps } as unknown as Catalog;
    const { ctl, playback, find, user } = setup(
      [a],
      { a: { candidates: [cand('e2')] } },
      {},
      { catalog: () => catalog },
    );
    const series: Title = { id: 'tmdb:tv:1', type: 'series', name: 'Show', tmdb: 1 };
    await ctl.playCandidate(a, cand('e1'), series, { season: 1, episode: 1 });
    playback.emit({ status: 'playing', position: 2300, duration: 2500 });
    const done = ctl.playNext(true);
    await vi.advanceTimersByTimeAsync(15_000);
    const watched = { watched: true, next: { season: 1, episode: 2 } };
    expect(user.get('tmdb:tv:1:1:1')).toMatchObject(watched);
    find.release('a');
    await done;
    await ctl.stop();
    expect(user.get('tmdb:tv:1:1:1')).toMatchObject(watched);
    expect(user.continueWatching().map((e) => e.key)).toEqual(['tmdb:tv:1:1:2']);
  });

  it('a finished episode keeps the next one from the catalog, at its end or past 95 %; a film asks nothing', async () => {
    vi.useFakeTimers();
    const a = source('a');
    const asked: number[] = [];
    const seasons: Record<number, Episode[]> = {
      1: [
        { season: 1, episode: 1, name: 'Pilot' },
        { season: 1, episode: 2, name: 'Second', airDate: '2020-01-08' },
      ],
      2: [{ season: 2, episode: 1, name: 'Back' }],
    };
    const catalog = {
      episodes: async (_id: string, n: number) => {
        asked.push(n);
        return seasons[n] ?? [];
      },
    } as unknown as Catalog;
    const { ctl, playback, user } = setup([a], {}, {}, { catalog: () => catalog });
    const series: Title = { id: 'tmdb:tv:1', type: 'series', name: 'Show', tmdb: 1 };
    // The end of S1 E1.
    await ctl.playCandidate(a, cand('e1'), series, { season: 1, episode: 1 });
    playback.emit({ status: 'playing', position: 100, duration: 3000 });
    playback.emit({ status: 'ended' });
    await vi.advanceTimersByTimeAsync(0);
    expect(user.get('tmdb:tv:1:1:1')).toMatchObject({
      watched: true,
      next: { season: 1, episode: 2, airDate: '2020-01-08' },
    });
    // Past 95 % of S1 E2 (the credits): the next season's first episode, looked up once while the credits play.
    await ctl.playCandidate(a, cand('e2'), series, { season: 1, episode: 2 });
    playback.emit({ status: 'playing', position: 2900, duration: 3000 });
    asked.length = 0;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(user.get('tmdb:tv:1:1:2')).toMatchObject({ watched: true, next: { season: 2, episode: 1 } });
    expect(user.get('tmdb:tv:1:1:2')!.next!.airDate).toBeUndefined();
    expect(asked).toEqual([1, 2]);
    // The last episode, paused on its credits past 95 %: one lookup (no season 3), not one per progress tick; its end
    // asks nothing more.
    await ctl.playCandidate(a, cand('e3'), series, { season: 2, episode: 1 });
    asked.length = 0;
    playback.emit({ status: 'paused', position: 2900, duration: 3000 });
    await vi.advanceTimersByTimeAsync(60_000);
    playback.emit({ status: 'ended' });
    await vi.advanceTimersByTimeAsync(0);
    expect(user.get('tmdb:tv:1:2:1')).toMatchObject({ watched: true });
    expect(user.get('tmdb:tv:1:2:1')!.next).toBeUndefined();
    expect(asked).toEqual([2, 3]);
    // A film: nothing to look up.
    await ctl.playCandidate(a, cand('m'), movie);
    asked.length = 0;
    playback.emit({ status: 'playing', position: 5900, duration: 6000 });
    playback.emit({ status: 'ended' });
    await vi.advanceTimersByTimeAsync(0);
    expect(user.get(movie.id)).toMatchObject({ watched: true });
    expect(user.get(movie.id)!.next).toBeUndefined();
    expect(asked).toEqual([]);
  });

  it('the search goes on after the walk opened: the Sources panel lists every source; another source of the same episode keeps it, resumes and holds one stream', async () => {
    const a = source('a'),
      b = source('b');
    const { ctl, playback, find } = setup([a, b], {
      a: { candidates: [cand('a1')] },
      b: { candidates: [cand('b1')] },
    });
    const series: Title = { id: 'tmdb:tv:1', type: 'series', name: 'Show', tmdb: 1 };
    const done = ctl.playTitle(series, { season: 1, episode: 2 });
    await tick();
    find.release('a');
    expect(await done).toEqual({ ok: true });
    expect(ctl.getState().found).toMatchObject({
      userKey: 'tmdb:tv:1:1:2',
      results: { a: { candidates: [{ key: 'a1' }] } },
    });
    find.release('b');
    expect(Object.keys(ctl.getState().found!.results)).toEqual(['a', 'b']);
    // The user picks b's candidate in the player: where a1 was is kept, and b1 opens from there.
    playback.emit({ status: 'playing', position: 300, duration: 2000 });
    expect(await ctl.playCandidate(b, cand('b1'), series, { season: 1, episode: 2 })).toEqual({ ok: true });
    expect(playback.opened.map((s) => [s.url, s.startAt])).toEqual([
      ['a/a1', undefined],
      ['b/b1', 300],
    ]);
    expect(playback.maxHeld).toBe(1);
    expect(find.queries).toHaveLength(1);
    expect(Object.keys(ctl.getState().found!.results)).toEqual(['a', 'b']);
    // Another episode searches again, for that episode only.
    const other = ctl.playTitle(series, { season: 1, episode: 3 });
    expect(ctl.getState().found).toBeUndefined();
    await tick();
    expect(ctl.getState().found).toMatchObject({ userKey: 'tmdb:tv:1:1:3', results: {} });
    find.release('a');
    await other;
    await ctl.stop();
    expect(ctl.getState().found).toBeUndefined();
  });

  it("a search asked while another episode's walk searches leaves that walk alone", async () => {
    const a = source('a');
    const { ctl, playback, find } = setup([a], { a: { candidates: [cand('a1')] } });
    const series: Title = { id: 'tmdb:tv:1', type: 'series', name: 'Show', tmdb: 1 };
    const first = ctl.playTitle(series, { season: 1, episode: 1 });
    await tick();
    find.release('a');
    expect(await first).toEqual({ ok: true });
    // Episodes › S1 E2: while it searches, the Sources panel opens and asks for the episode that played.
    const next = ctl.playTitle(series, { season: 1, episode: 2 });
    await tick();
    expect(ctl.getState().asked).toMatchObject({ season: 1, episode: 2 });
    await ctl.search(series, { season: 1, episode: 1 });
    expect(find.queries).toHaveLength(2);
    expect(ctl.getState().found?.userKey).toBe('tmdb:tv:1:1:2');
    find.release('a');
    expect(await next).toEqual({ ok: true });
    expect(ctl.getState().playing).toMatchObject({ season: 1, episode: 2 });
    expect(playback.maxHeld).toBe(1);
    await ctl.stop();
    expect(ctl.getState().asked).toBeUndefined();
  });

  it("the title page's search: shown while its sheet is, kept for what it plays", async () => {
    const a = source('a');
    const { ctl, find } = setup([a], { a: { candidates: [cand('a1')] } });
    void ctl.search(movie);
    await tick();
    find.release('a');
    expect(ctl.getState().found).toMatchObject({ userKey: movie.id, results: { a: { candidates: [{ key: 'a1' }] } } });
    // Closed without a pick: it ends.
    ctl.endSearch(movie.id);
    expect(ctl.getState().found).toBeUndefined();
    void ctl.search(movie);
    await tick();
    find.release('a');
    // Picked: the player keeps what the sheet found.
    void ctl.playCandidate(a, cand('a1'), movie);
    ctl.endSearch(movie.id);
    expect(ctl.getState().found).toMatchObject({ userKey: movie.id });
    expect(find.queries).toHaveLength(2);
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
    await ctl.playChannel(a, channels[0]!, { zap: channels.map((channel) => ({ source: a, channel })) });
    expect(playback.opened.map((s) => s.url)).toEqual(['a/1']);
    expect(ctl.zap(1)).toBe(true);
    await vi.advanceTimersByTimeAsync(100);
    ctl.zap(1);
    await vi.advanceTimersByTimeAsync(100);
    ctl.zap(1);
    expect(ctl.getState().zapping?.channel.name).toBe('One');
    // Back where it started: nothing opens, and the target goes away.
    await vi.advanceTimersByTimeAsync(350);
    expect(playback.opened.map((s) => s.url)).toEqual(['a/1']);
    expect(ctl.getState().zapping).toBeUndefined();
    ctl.zap(1);
    await vi.advanceTimersByTimeAsync(100);
    ctl.zap(-1);
    await vi.advanceTimersByTimeAsync(350);
    expect(playback.opened.map((s) => s.url)).toEqual(['a/1']);
    ctl.zap(-1);
    await vi.advanceTimersByTimeAsync(349);
    expect(playback.opened).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(playback.opened.map((s) => s.url)).toEqual(['a/1', 'a/3']);
    expect(ctl.getState().playing).toMatchObject({ kind: 'channel', channel: { id: '3' } });
  });

  it('taps in a burst: the newest wins and never two streams', async () => {
    vi.useFakeTimers();
    const a = source('a');
    const playback = fakePlayback({}, 50);
    const ctl = createPlayController({
      playback,
      support: () => 'yes',
      sources: async () => [a],
      findAll: async () => undefined,
      user: createUser(testKv()),
    });
    const outcomes: Array<Promise<{ ok: boolean }>> = [];
    for (const i of [0, 1, 2, 1]) {
      outcomes.push(ctl.playChannel(a, channels[i]!));
      await vi.advanceTimersByTimeAsync(20);
    }
    await vi.advanceTimersByTimeAsync(500);
    const res = await Promise.all(outcomes);
    expect(res.filter((r) => r.ok)).toHaveLength(1);
    expect(res[3]).toEqual({ ok: true });
    expect(playback.opened.map((s) => s.url)).toEqual(['a/2']);
    expect(playback.maxHeld).toBe(1);
    expect(ctl.getState()).toMatchObject({ working: false, playing: { channel: { id: '2' } } });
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

  it('a channel opened without a list never walks the list another screen left behind; Try again keeps it', async () => {
    vi.useFakeTimers();
    const a = source('a');
    const { ctl, playback } = setup([a], {});
    await ctl.playChannel(a, channels[0]!, { zap: channels.slice(0, 2).map((channel) => ({ source: a, channel })) });
    await ctl.playChannel(a, channels[0]!);
    expect(ctl.zap(1)).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(ctl.getState().playing).toMatchObject({ channel: { id: '2' } });
    await ctl.playChannel(a, channels[2]!);
    expect(ctl.zap(1)).toBe(false);
    expect(playback.opened.map((s) => s.url)).toEqual(['a/1', 'a/1', 'a/2', 'a/3']);
  });

  it('keeps what failed: the channel a refused zap opened, and the title asked for', async () => {
    vi.useFakeTimers();
    const a = source('a');
    const { ctl } = setup([a], {}, { 'a/2': 'refused' });
    await ctl.playChannel(a, channels[0]!, { zap: channels.map((channel) => ({ source: a, channel })) });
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

  it('hidden, the stream closes and the position just reached is kept, not the last tick', async () => {
    const a = source('a');
    const { ctl, playback, user } = setup([a], {});
    await ctl.playCandidate(a, cand('a1'), movie);
    playback.emit({ status: 'playing', position: 1200, duration: 6000 });
    playback.emit({ position: 3000 });
    playback.emit({ status: 'idle', position: 0, duration: 0 }); // the gate's state is blank once closed
    expect(user.get(movie.id)).toMatchObject({ position: 3000, duration: 6000 });
  });

  it('a film of unknown length that ended stays watched after the player leaves', async () => {
    const a = source('a');
    const { ctl, playback, user } = setup([a], {});
    await ctl.playCandidate(a, cand('a1'), movie);
    playback.emit({ status: 'playing', position: 5390, duration: 0 });
    playback.emit({ status: 'ended', position: 5400 });
    await ctl.stop();
    expect(user.get(movie.id)).toMatchObject({ watched: true });
    expect(user.resumeAt(movie.id)).toBeUndefined();
  });

  it('leaving while a resumed title opens, or after it could not, changes nothing', async () => {
    const a = source('a');
    const { ctl, playback, user } = setup([a], {});
    user.setProgress(movie.id, 1200, 6000, { title: movie });
    const kept = { position: 1200, duration: 6000 };
    await ctl.playCandidate(a, cand('a1'), movie);
    playback.emit({ status: 'opening', position: 1200, duration: 0 });
    await ctl.stop();
    expect(user.get(movie.id)).toMatchObject(kept);
    await ctl.playCandidate(a, cand('a1'), movie);
    playback.emit({ status: 'opening', position: 1200, duration: 0 });
    playback.emit({ status: 'failed' });
    await ctl.stop();
    expect(user.get(movie.id)).toMatchObject(kept);
  });

  it('a list a sync replaced: a press it cannot read keeps no name; the new list is walked from the same channel', async () => {
    vi.useFakeTimers();
    const a = source('a');
    const { ctl, playback } = setup([a], {});
    // The old list: only the pages in memory answer.
    const rows = channels.map((channel) => ({ source: a, channel }));
    const old = {
      length: 3,
      at: (i: number) => (i < 2 ? rows[i] : undefined),
      get: async () => undefined,
      indexOf: (_: string, c: Channel) => channels.indexOf(c),
    };
    await ctl.playChannel(a, channels[0]!, { zap: old });
    ctl.zap(1);
    expect(ctl.getState().zapping?.channel.id).toBe('2');
    ctl.zap(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(ctl.getState().zapping).toBeUndefined();
    expect(playback.opened).toHaveLength(1);
    expect(ctl.zapList()).toBe(old);
    ctl.setZapList(rows.slice().reverse());
    ctl.zap(-1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(ctl.getState().playing).toMatchObject({ channel: { id: '2' } });
  });
});

describe('play controller: the account in use', () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  const channels: Channel[] = [
    { id: '1', name: 'One' },
    { id: '2', name: 'Two' },
    { id: '3', name: 'Three' },
  ];
  /** A channel play that is now asking. */
  const asking = async (counts: Array<InUse | undefined>, more: Partial<PlayDeps> = {}) => {
    const a = source('a', counts);
    const t = setup([a], {}, {}, more);
    const done = t.ctl.playChannel(a, channels[0]!, { zap: channels.map((channel) => ({ source: a, channel })) });
    await vi.advanceTimersByTimeAsync(0);
    return { ...t, a, done };
  };

  it('a full account asks first and opens nothing', async () => {
    vi.useFakeTimers();
    const { ctl, a, playback } = await asking([FULL]);
    expect(ctl.getState().ask).toMatchObject({ active: 1, max: 1, recent: false, item: { channel: { id: '1' } } });
    expect(a.streamed).toEqual([]);
    expect(playback.opened).toEqual([]);
    expect(ctl.getState().working).toBe(true);
  });

  it('Open anyway: one open without another check', async () => {
    vi.useFakeTimers();
    const { ctl, a, playback, done } = await asking([FULL]);
    ctl.answer('open');
    expect(await done).toEqual({ ok: true });
    expect(a.checks).toBe(1);
    expect(a.streamed).toEqual(['a/1']);
    expect(playback.opened).toHaveLength(1);
    expect(ctl.getState().ask).toBeUndefined();
  });

  it('Retry checks again: asks again with the new counts, then opens when free', async () => {
    vi.useFakeTimers();
    const { ctl, a, playback, done } = await asking([FULL, { active: 2, max: 2 }, FREE]);
    ctl.answer('retry');
    await vi.advanceTimersByTimeAsync(0);
    expect(a.checks).toBe(2);
    expect(ctl.getState().ask).toMatchObject({ active: 2, max: 2 });
    expect(playback.opened).toEqual([]);
    ctl.answer('retry');
    expect(await done).toEqual({ ok: true });
    expect(a.checks).toBe(3);
    expect(playback.opened.map((s) => s.url)).toEqual(['a/1']);
  });

  it('Cancel ends as in-use, where the item is, with nothing opened', async () => {
    vi.useFakeTimers();
    const { ctl, playback, done } = await asking([FULL]);
    ctl.answer('cancel');
    expect(await done).toEqual({ ok: false, message: 'in-use' });
    expect(ctl.getState()).toMatchObject({
      working: false,
      failure: { message: 'in-use', item: { channel: { id: '1' } } },
    });
    expect(ctl.getState().ask).toBeUndefined();
    expect(playback.opened).toEqual([]);
    // Answers after the question are ignored.
    ctl.answer('open');
    await vi.advanceTimersByTimeAsync(0);
    expect(playback.opened).toEqual([]);
  });

  it('a sync stops first: the account is asked nothing until it has, and a newer open wins', async () => {
    vi.useFakeTimers();
    const stops: Array<() => void> = [];
    const beforeOpen = vi.fn(() => new Promise<void>((r) => stops.push(r)));
    const { ctl, a, playback, done } = await asking([FREE], { beforeOpen });
    await vi.advanceTimersByTimeAsync(1000);
    expect(a.checks).toBe(0);
    expect(playback.opened).toEqual([]);
    const next = ctl.playChannel(a, channels[1]!);
    await vi.advanceTimersByTimeAsync(0);
    expect(beforeOpen).toHaveBeenCalledTimes(2);
    for (const stopped of stops) stopped();
    expect(await done).toMatchObject({ ok: false });
    expect(await next).toEqual({ ok: true });
    expect(playback.opened.map((s) => s.url)).toEqual(['a/2']);
  });

  it('with the check off, the account is never asked', async () => {
    vi.useFakeTimers();
    const { ctl, a, done } = await asking([FULL], { checkInUse: () => false });
    expect(await done).toEqual({ ok: true });
    expect(a.checks).toBe(0);
    expect(ctl.getState().ask).toBeUndefined();
  });

  it('CH± while asking: the question goes at once, one open of the next channel after the rest', async () => {
    vi.useFakeTimers();
    const { ctl, a, playback, done } = await asking([FULL, FREE]);
    expect(ctl.zap(1)).toBe(true);
    expect(ctl.getState().ask).toBeUndefined();
    expect(ctl.getState().working).toBe(true);
    expect(await done).toEqual({ ok: false, superseded: true });
    expect(ctl.getState().working).toBe(true);
    await vi.advanceTimersByTimeAsync(350);
    expect(playback.opened.map((s) => s.url)).toEqual(['a/2']);
    expect(a.checks).toBe(2);
  });

  it('stop while asking: the question goes and nothing opens', async () => {
    vi.useFakeTimers();
    const { ctl, playback, done } = await asking([FULL]);
    await ctl.stop();
    expect(ctl.getState().ask).toBeUndefined();
    expect(await done).toEqual({ ok: false, superseded: true });
    await vi.advanceTimersByTimeAsync(1000);
    expect(playback.opened).toEqual([]);
  });

  it('a title: after Open anyway, the next candidate of that source opens without asking again', async () => {
    vi.useFakeTimers();
    const a = source('a', [FULL]);
    const { ctl, playback, find } = setup(
      [a],
      { a: { candidates: [cand('a1'), cand('a2')] } },
      { 'a/a1': 'not-found' },
    );
    const done = ctl.playTitle(movie);
    await vi.advanceTimersByTimeAsync(0);
    find.release('a');
    await vi.advanceTimersByTimeAsync(0);
    expect(ctl.getState().ask).toBeDefined();
    ctl.answer('open');
    expect(await done).toEqual({ ok: true });
    expect(playback.opened.map((s) => s.url)).toEqual(['a/a1', 'a/a2']);
    expect(a.checks).toBe(1);
  });

  it('recent: our own stream from that source played less than 30 s ago', async () => {
    vi.useFakeTimers();
    let t = 1_000_000;
    const a = source('a', [FREE, FULL]),
      b = source('b', [FULL]);
    const { ctl, playback } = setup([a, b], {}, {}, { now: () => t });
    await ctl.playChannel(a, channels[0]!);
    playback.emit({ status: 'playing' });
    t += 20_000;
    playback.emit({ status: 'idle' });
    t += 5_000;
    void ctl.playChannel(a, channels[1]!);
    // Asked again quietly 3 times, a second apart, before the user is.
    await vi.advanceTimersByTimeAsync(2999);
    expect(ctl.getState().ask).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(ctl.getState().ask?.recent).toBe(true);
    expect(a.checks).toBe(5);
    void ctl.playChannel(b, channels[0]!);
    await vi.advanceTimersByTimeAsync(0);
    expect(ctl.getState().ask?.recent).toBe(false);
    t += 30_000;
    void ctl.playChannel(a, channels[1]!);
    await vi.advanceTimersByTimeAsync(0);
    expect(ctl.getState().ask?.recent).toBe(false);
    await ctl.stop();
  });

  it('our own stream still counted: asked again each second, it opens once freed, the user never asked', async () => {
    vi.useFakeTimers();
    const a = source('a', [FREE, FULL, FULL, FREE]);
    const { ctl, playback } = setup([a], {});
    await ctl.playChannel(a, channels[0]!);
    const done = ctl.playChannel(a, channels[1]!);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await done).toEqual({ ok: true });
    expect(ctl.getState().ask).toBeUndefined();
    expect(playback.opened.map((s) => s.url)).toEqual(['a/1', 'a/2']);
    expect(a.checks).toBe(4);
    expect(playback.maxHeld).toBe(1);
  });

  it('still counted after 3 s: the dialog asks, and goes by itself once it frees', async () => {
    vi.useFakeTimers();
    const a = source('a', [FREE, FULL, FULL, FULL, FULL, FULL, FREE]);
    const { ctl, playback } = setup([a], {});
    await ctl.playChannel(a, channels[0]!);
    const done = ctl.playChannel(a, channels[1]!);
    await vi.advanceTimersByTimeAsync(3000);
    expect(ctl.getState().ask?.recent).toBe(true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(ctl.getState().ask).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1000);
    expect(await done).toEqual({ ok: true });
    expect(playback.opened.map((s) => s.url)).toEqual(['a/1', 'a/2']);
    expect(playback.maxHeld).toBe(1);
  });

  it('still counted 30 s after our stream: the dialog stops waiting and offers Try again', async () => {
    vi.useFakeTimers();
    let t = 1_000_000;
    const a = source('a', [FREE, FULL]);
    const { ctl, playback } = setup([a], {}, {}, { now: () => t });
    await ctl.playChannel(a, channels[0]!);
    const done = ctl.playChannel(a, channels[1]!);
    await vi.advanceTimersByTimeAsync(3000);
    expect(ctl.getState().ask?.recent).toBe(true);
    t += 30_000;
    await vi.advanceTimersByTimeAsync(1000);
    expect(ctl.getState().ask).toMatchObject({ recent: false, active: 1, max: 1 });
    const checks = a.checks;
    await vi.advanceTimersByTimeAsync(5000);
    expect(a.checks).toBe(checks);
    expect(playback.opened.map((s) => s.url)).toEqual(['a/1']);
    ctl.answer('cancel');
    expect(await done).toEqual({ ok: false, message: 'in-use' });
  });

  it('the account call fails under the dialog: it stops waiting and offers Try again', async () => {
    vi.useFakeTimers();
    const a = source('a', [FREE, FULL]);
    const counted = a.inUse!;
    a.inUse = (signal) => (a.checks >= 5 ? Promise.reject(new Error('offline')) : counted(signal));
    const { ctl, playback } = setup([a], {});
    await ctl.playChannel(a, channels[0]!);
    const done = ctl.playChannel(a, channels[1]!);
    await vi.advanceTimersByTimeAsync(3000);
    expect(ctl.getState().ask?.recent).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(ctl.getState().ask).toMatchObject({ recent: false });
    expect(playback.opened.map((s) => s.url)).toEqual(['a/1']);
    ctl.answer('cancel');
    expect(await done).toEqual({ ok: false, message: 'in-use' });
  });

  it('back from the background: the same film opens again where it was, through the check (asked when full)', async () => {
    vi.useFakeTimers();
    let t = 1_000_000;
    const a = source('a', [FREE, FULL]);
    const { ctl, playback, find } = setup([a], { a: { candidates: [cand('k1')] } }, {}, { now: () => t });
    const done = ctl.playTitle(movie);
    await vi.advanceTimersByTimeAsync(0);
    find.release('a');
    await vi.advanceTimersByTimeAsync(0);
    expect(await done).toEqual({ ok: true });
    playback.emit({ status: 'playing', position: 42 });
    t += 1000;
    playback.emit({ status: 'idle' }); // hidden: the gate closed it
    playback.reopen!(42); // shown again
    await vi.advanceTimersByTimeAsync(3000);
    // The provider still counts the stream that just closed: the user is asked, nothing opens by itself.
    expect(ctl.getState().ask).toMatchObject({ recent: true, item: { kind: 'title', title: movie } });
    expect(playback.opened).toHaveLength(1);
    ctl.answer('open');
    await vi.advanceTimersByTimeAsync(0);
    expect(playback.opened.map((s) => [s.url, s.startAt])).toEqual([
      ['a/k1', undefined],
      ['a/k1', 42],
    ]);
    expect(ctl.getState()).toMatchObject({ working: false, playing: { kind: 'title' } });
    expect(playback.maxHeld).toBe(1);
  });

  it('a downloaded film plays from the device, also one that was downloaded while the app was away', async () => {
    const a = source('a', [FREE]);
    let whole = false;
    const film: SavedFile = {
      source: { id: 'a', name: 'a' },
      candidate: cand('k1'),
      stream: async () => ({ url: 'file:///k1', format: 'mp4', live: false }),
    };
    const { ctl, playback, find } = setup(
      [a],
      { a: { candidates: [cand('k1')] } },
      {},
      { saved: () => (whole ? film : undefined) },
    );
    const done = ctl.playTitle(movie);
    await tick();
    find.release('a');
    await done;
    whole = true;
    playback.reopen!(42);
    await tick();
    await ctl.playTitle(movie);
    expect(playback.opened.map((s) => [s.url, s.startAt])).toEqual([
      ['a/k1', undefined],
      ['file:///k1', 42],
      ['file:///k1', undefined],
    ]);
    expect(ctl.getState().playing).toMatchObject({ saved: true, sourceId: 'a' });
    // Another file, chosen in Sources, streams.
    await ctl.playCandidate(a, cand('k2'), movie);
    expect(playback.opened[3]!.url).toBe('a/k2');
  });

  it('a refusal the player saw by itself says the account may be in use only for IPTV', async () => {
    const iptv = source('a', [FREE]);
    const t = setup([iptv], {});
    await t.ctl.playChannel(iptv, channels[0]!);
    expect(t.ctl.message('refused')).toBe('refused-shared');
    expect(t.ctl.message('unknown')).toBe('unknown-shared');
    // A format the device cannot read never names the account.
    expect(t.ctl.message('unsupported')).toBe('unsupported');
    expect(t.ctl.message('network')).toBe('network');
    const plain = source('b');
    const u = setup([plain], {});
    await u.ctl.playChannel(plain, channels[0]!);
    expect(u.ctl.message('refused')).toBe('refused');
    expect(u.ctl.message('unknown')).toBe('unknown');
  });
});

describe('play controller: previous channel', () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  const channels: Channel[] = [
    { id: '1', name: 'One' },
    { id: '2', name: 'Two' },
    { id: '3', name: 'Three' },
  ];

  it('recall opens the channel before, once, after the rest; then the previous is the one left', async () => {
    vi.useFakeTimers();
    const a = source('a');
    const { ctl, playback } = setup([a], {});
    await ctl.playChannel(a, channels[0]!);
    expect(ctl.getState().previous).toBeUndefined();
    await ctl.playChannel(a, channels[1]!);
    expect(ctl.getState().previous).toMatchObject({ channel: { id: '1' }, sourceName: 'Source a' });
    expect(ctl.recall()).toBe(true);
    expect(ctl.getState().zapping?.channel.id).toBe('1');
    await vi.advanceTimersByTimeAsync(349);
    expect(playback.opened).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(playback.opened.map((s) => s.url)).toEqual(['a/1', 'a/2', 'a/1']);
    expect(ctl.getState().previous?.channel.id).toBe('2');
  });

  it('recall twice inside the rest goes back where it was: nothing opens', async () => {
    vi.useFakeTimers();
    const a = source('a');
    const { ctl, playback } = setup([a], {});
    await ctl.playChannel(a, channels[0]!);
    await ctl.playChannel(a, channels[1]!);
    ctl.recall();
    await vi.advanceTimersByTimeAsync(100);
    ctl.recall();
    expect(ctl.getState().zapping?.channel.id).toBe('2');
    await vi.advanceTimersByTimeAsync(1000);
    expect(playback.opened).toHaveLength(2);
    expect(ctl.getState().zapping).toBeUndefined();
  });

  it('CH+ then CH− inside the rest: nothing opens', async () => {
    vi.useFakeTimers();
    const a = source('a');
    const { ctl, playback } = setup([a], {});
    await ctl.playChannel(a, channels[1]!, { zap: channels.map((channel) => ({ source: a, channel })) });
    ctl.zap(1);
    ctl.zap(-1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(playback.opened).toHaveLength(1);
    expect(ctl.getState().zapping).toBeUndefined();
  });

  it('no recall without a previous channel, over a film or over catch-up', async () => {
    vi.useFakeTimers();
    const a = source('a');
    const { ctl, playback, find } = setup([a], { a: { candidates: [cand('m')] } });
    expect(ctl.recall()).toBe(false);
    await ctl.playChannel(a, channels[0]!);
    expect(ctl.recall()).toBe(false);
    await ctl.playChannel(a, channels[1]!);
    const done = ctl.playTitle(movie);
    await vi.advanceTimersByTimeAsync(0);
    find.release('a');
    await done;
    expect(ctl.recall()).toBe(false);
    await ctl.playChannel(a, channels[2]!, { catchup: { start: 0, end: 60, title: 'p' } });
    expect(ctl.recall()).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(playback.opened.map((s) => s.url)).toEqual(['a/1', 'a/2', 'a/m', 'a/3']);
    // A film or catch-up does not change it: back on a live channel, recall works again.
    await ctl.playChannel(a, channels[2]!);
    expect(ctl.getState().previous?.channel.id).toBe('2');
  });

  it("a channel's stream is asked as MPEG-TS only where the device plays it", async () => {
    const a = source('a');
    const asked = vi.spyOn(a, 'stream');
    const catchup = { start: 0, end: 60, title: 'p' };
    await setup([a], {}).ctl.playChannel(a, channels[0]!, { catchup });
    await setup([a], {}, {}, { support: (f) => (f === 'ts' ? 'maybe' : 'yes') }).ctl.playChannel(a, channels[1]!);
    expect(asked.mock.calls.map((c) => c[2])).toEqual([{ ts: true, catchup }, { ts: false }]);
  });

  it('forgets the previous channel: another profile is not offered it', async () => {
    vi.useFakeTimers();
    const a = source('a');
    const { ctl, playback } = setup([a], {});
    await ctl.playChannel(a, channels[0]!);
    await ctl.playChannel(a, channels[1]!);
    await ctl.stop();
    ctl.forget();
    await ctl.playChannel(a, channels[2]!);
    expect(ctl.getState().previous).toBeUndefined();
    expect(ctl.recall()).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(playback.opened).toHaveLength(3);
  });

  it('forgets only a previous channel that no longer shows', async () => {
    const a = source('a');
    const { ctl } = setup([a], {});
    await ctl.playChannel(a, channels[0]!);
    await ctl.playChannel(a, channels[1]!);
    ctl.forget((id, c) => id === 'a' && c.id === '3');
    expect(ctl.getState().previous?.channel.id).toBe('1');
    ctl.forget((_id, c) => c.id === '1');
    expect(ctl.getState().previous).toBeUndefined();
    expect(ctl.recall()).toBe(false);
  });

  it('a refused open does not change the previous channel', async () => {
    vi.useFakeTimers();
    const a = source('a');
    const { ctl } = setup([a], {}, { 'a/3': 'refused' });
    await ctl.playChannel(a, channels[0]!);
    await ctl.playChannel(a, channels[1]!);
    await ctl.playChannel(a, channels[2]!);
    expect(ctl.getState().previous?.channel.id).toBe('1');
  });

  it('recall while asking: the question goes at once, one open after the rest', async () => {
    vi.useFakeTimers();
    const a = source('a', [FREE, FREE, FULL, FULL, FULL, FULL, FREE]);
    const { ctl, playback } = setup([a], {});
    await ctl.playChannel(a, channels[0]!);
    await ctl.playChannel(a, channels[1]!);
    void ctl.playChannel(a, channels[2]!);
    await vi.advanceTimersByTimeAsync(3000);
    expect(ctl.getState().ask).toBeDefined();
    expect(ctl.recall()).toBe(true);
    expect(ctl.getState().ask).toBeUndefined();
    await vi.advanceTimersByTimeAsync(350);
    expect(playback.opened.map((s) => s.url)).toEqual(['a/1', 'a/2', 'a/1']);
    expect(a.checks).toBe(7);
  });
});
