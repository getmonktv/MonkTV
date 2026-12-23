import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Channel, Guide, GuideHit, Programme, Source } from '@monktv/sources';
import type { Title } from '@monktv/catalog';
import { listOf } from '@monktv/sources/testing';
import { testKv } from '../../../test/kv';
import { liveIndex, type SourceLive } from '../../live/model';
import {
  DEBOUNCE_MS,
  PROGRAMME_AHEAD,
  createRecent,
  createRecentRule,
  createSearchRunner,
  libraryMatches,
  matchTier,
  rankTitles,
  programmeQuery,
  searchProgrammes,
  type Outcome,
} from './model';

describe('ranking', () => {
  const title = (name: string, n: number) => ({ id: `tmdb:movie:${n}`, type: 'movie' as const, name });
  it('puts exact titles first, then without an article (English or Italian), then by word, keeping the order in a tier', () => {
    expect(matchTier('Matrix', 'The Matrix')).toBe(1);
    expect(matchTier('amica geniale', "L'amica geniale")).toBe(1);
    expect(matchTier('pianista', 'Il pianista')).toBe(1);
    expect(matchTier('fast & furious', 'Fast and Furious')).toBe(0);
    expect(matchTier('Amélie', 'amelie')).toBe(0);
    expect(matchTier('star', 'Star Wars')).toBe(2);
    expect(matchTier('wars', 'Star Wars')).toBe(3);
    expect(matchTier('wars star', 'Star Wars')).toBe(4);
    expect(matchTier('sta', 'Star Wars')).toBe(5);
    expect(matchTier('tar', 'Star Wars')).toBe(6);
    expect(matchTier('zzz', 'Star Wars')).toBe(7);
    const ranked = rankTitles('dune', [
      title('Dune: Part Two', 1),
      title('Children of Dune', 2),
      title('Dune', 3),
      title('Dunes', 4),
      title('Dune', 3),
      title('Jodorowsky’s Dune', 5),
    ]);
    expect(ranked.map((x) => x.id)).toEqual([
      'tmdb:movie:3',
      'tmdb:movie:1',
      'tmdb:movie:2',
      'tmdb:movie:5',
      'tmdb:movie:4',
    ]);
  });

  it('ranks a title by its original name too: typed as it was released, the translated film comes first', () => {
    const film = { ...title('Le ali della libertà', 1), originalName: 'The Shawshank Redemption' };
    const about = title('The Shawshank Redemption: Behind the Scenes', 2);
    expect(rankTitles('The Shawshank Redemption', [film, about])).toEqual([film, about]);
    expect(rankTitles('le ali della liberta', [about, film])).toEqual([film, about]);
  });
});

describe('My library', () => {
  const t = (name: string, type: 'movie' | 'series', originalName?: string): Title => ({
    id: `id-${name}`,
    type,
    name,
    ...(originalName ? { originalName } : {}),
  });
  const list = [
    t('Zebra', 'movie'),
    t('Amélie', 'movie', 'Le Fabuleux Destin d’Amélie Poulain'),
    t('breaking Bad', 'series'),
    t('Alien', 'movie'),
  ];
  const names = (q: string): string[] => libraryMatches(q, list).map((x) => x.name);

  it('finds every word typed in the name or the original name, without case or accents, in the list’s order', () => {
    expect(names('POULAIN destin')).toEqual(['Amélie']);
    expect(names('amelie')).toEqual(['Amélie']);
    expect(names('a')).toEqual(['Zebra', 'Amélie', 'breaking Bad', 'Alien']);
    expect(names('ali')).toEqual(['Alien']);
    expect(names('  ')).toEqual(['Zebra', 'Amélie', 'breaking Bad', 'Alien']);
  });

  it('takes a curly apostrophe and a straight one as the same; punctuation alone finds nothing', () => {
    const own = [t("L'amica geniale", 'series'), t('Ocean’s Eleven', 'movie')];
    expect(libraryMatches('l’amica', own)).toEqual([own[0]]);
    expect(libraryMatches("ocean's", own)).toEqual([own[1]]);
    expect(libraryMatches('!!', own)).toEqual([]);
  });
});

describe('recent searches rule', () => {
  it('keeps a query only once it found something, on submit or when a result opens; never one letter', () => {
    const kept: string[] = [];
    const r = createRecentRule((q) => kept.push(q));
    r.remember('dune', 0);
    r.remember('d', 5);
    expect(kept).toEqual([]);
    r.remember(' dune ', 3);
    expect(kept).toEqual(['dune']);
    // Submitted before the answer: kept when it finds something, not when another query answers.
    r.remember('matrix', undefined);
    r.answered('matri', 4);
    r.answered('Matrix', 2);
    r.answered('matrix', 2);
    expect(kept).toEqual(['dune', 'Matrix']);
    r.remember('zzz', undefined);
    r.answered('zzz', 0);
    expect(kept).toEqual(['dune', 'Matrix']);
  });
});

describe('search runner', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function setup() {
    const calls: Array<{ q: string; signal: AbortSignal; resolve(v: string[]): void; reject(e: unknown): void }> = [];
    const queries: string[] = [];
    const results: Array<[string, Outcome<string[]>]> = [];
    const runner = createSearchRunner<string[]>({
      run: (q, signal) =>
        new Promise((resolve, reject) => {
          calls.push({ q, signal, resolve, reject });
        }),
      onQuery: (q) => queries.push(q),
      onResult: (q, o) => results.push([q, o]),
    });
    return { calls, queries, results, runner };
  }

  it('waits 260 ms of rest and sends one request for a burst of keys', () => {
    const { calls, queries, runner } = setup();
    runner.input('m');
    vi.advanceTimersByTime(200);
    runner.input('ma');
    vi.advanceTimersByTime(200);
    runner.input('mat');
    expect(calls).toHaveLength(0);
    vi.advanceTimersByTime(DEBOUNCE_MS - 1);
    expect(calls).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(calls.map((c) => c.q)).toEqual(['mat']);
    expect(queries).toEqual(['mat']);
  });

  it('aborts the previous request as soon as the user types again, and drops its late answer', async () => {
    const { calls, results, runner } = setup();
    runner.input('matrix');
    vi.advanceTimersByTime(DEBOUNCE_MS);
    runner.input('matrix r');
    expect(calls[0]!.signal.aborted).toBe(true);
    calls[0]!.resolve(['old']);
    vi.advanceTimersByTime(DEBOUNCE_MS);
    calls[1]!.resolve(['new']);
    await vi.runAllTimersAsync();
    expect(results).toEqual([['matrix r', { value: ['new'] }]]);
  });

  it('commits an empty field at once without a request', () => {
    const { calls, queries, runner } = setup();
    runner.input('ab');
    vi.advanceTimersByTime(DEBOUNCE_MS);
    runner.input('  ');
    expect(calls[0]!.signal.aborted).toBe(true);
    expect(queries).toEqual(['ab', '']);
    expect(calls).toHaveLength(1);
  });

  it('keeps the running request when only spaces change, and reports failures', async () => {
    const { calls, results, runner } = setup();
    runner.now('dune');
    runner.input('dune ');
    vi.advanceTimersByTime(DEBOUNCE_MS);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.signal.aborted).toBe(false);
    calls[0]!.reject(new Error('offline'));
    await vi.runAllTimersAsync();
    expect(results).toEqual([['dune', { failed: true }]]);
  });

  it('aborts on dispose', () => {
    const { calls, runner } = setup();
    runner.now('x');
    runner.dispose();
    expect(calls[0]!.signal.aborted).toBe(true);
  });
});

describe('programme search', () => {
  const now = 1_800_000_000;
  const src = (id: string): Source => ({
    entry: { id, kind: 'xtream', name: id, enabled: true },
    find: async () => [],
    stream: async () => {
      throw new Error('no');
    },
  });
  const a = src('a'),
    b = src('b');
  const ch = (id: string, more: Partial<Channel> = {}): Channel => ({ id, name: `Channel ${id}`, ...more });
  const p = (start: number, title: string): Programme => ({ start, end: start + 1800, title });
  /** A guide that answers `hits` and remembers the queries. */
  const guide = (hits: GuideHit[], asked: string[] = []): Guide => ({
    load: async () => undefined,
    nowNext: () => [undefined, undefined],
    window: () => [],
    description: async () => undefined,
    search: async (text, from, to) => {
      asked.push(`${text}|${from}|${to}`);
      return hits;
    },
  });
  const quiz = p(now - 600, 'Quiz della Sera');
  const later = p(now + 3600, 'Quiz della Notte');

  it('maps each hit to the first visible channel, counts the others, skips adult and hidden rows', async () => {
    const asked: string[] = [];
    const data: SourceLive[] = [
      {
        source: a,
        list: listOf([ch('1', { adult: true }), ch('2', { group: 'Hidden' }), ch('3'), ch('4')]),
        guide: guide(
          [
            { channelIds: ['1', '2', '3', '4'], programme: quiz, rank: 1 },
            { channelIds: ['1'], programme: p(now - 300, 'Quiz per adulti'), rank: 1 },
            { channelIds: ['4'], programme: later, rank: 1 },
          ],
          asked,
        ),
      },
    ];
    const all = liveIndex(data, false, { a: { hidden: ['Hidden'] } });
    const r = await searchProgrammes(data, all, 'quiz', now, new AbortController().signal);
    expect(asked).toEqual([`quiz|${now}|${now + PROGRAMME_AHEAD}`]);
    expect(r.onNow.map((x) => [x.row.channel.id, x.also, x.onAir])).toEqual([['3', 1, true]]);
    expect(r.later.map((x) => [x.row.channel.id, x.programme.title, x.onAir])).toEqual([
      ['4', 'Quiz della Notte', false],
    ]);
  });

  it('shows a programme once across sources, best rank first, on air before later', async () => {
    const data: SourceLive[] = [
      {
        source: a,
        list: listOf([ch('1', { name: 'IT| Aurora' })]),
        guide: guide([{ channelIds: ['1'], programme: quiz, rank: 2 }]),
      },
      {
        source: b,
        list: listOf([ch('9', { name: 'Aurora' }), ch('8', { name: 'Borea' })]),
        guide: guide([
          { channelIds: ['9'], programme: quiz, rank: 2 },
          { channelIds: ['8'], programme: p(now - 900, 'Quiz'), rank: 0 },
        ]),
      },
      { source: src('c'), list: listOf([ch('7')]), guide: null },
    ];
    const r = await searchProgrammes(data, liveIndex(data, false), 'quiz', now, new AbortController().signal);
    expect(r.onNow.map((x) => [x.row.source.entry.id, x.row.channel.id, x.rank])).toEqual([
      ['b', '8', 0],
      ['a', '1', 2],
    ]);
  });

  it('hidden channels take no place among the results: the guide is asked for more until the visible ones show', async () => {
    // 130 channels of hidden categories rank before the one that shows.
    const abroad = Array.from({ length: 130 }, (_, i) => ch(`h${i}`, { group: 'Hidden' }));
    const hits = abroad
      .map((c): GuideHit => ({ channelIds: [c.id], programme: quiz, rank: 1 }))
      .concat([{ channelIds: ['it'], programme: p(now - 600, 'Il Quiz della Sera'), rank: 2 }]);
    const limits: number[] = [];
    const g: Guide = {
      ...guide([]),
      search: async (_text, _from, _to, limit) => {
        limits.push(limit);
        return hits.slice(0, limit);
      },
    };
    const data: SourceLive[] = [{ source: a, list: listOf([...abroad, ch('it')]), guide: g }];
    const all = liveIndex(data, false, { a: { hidden: ['Hidden'] } });
    const r = await searchProgrammes(data, all, 'quiz', now, new AbortController().signal);
    expect(r.onNow.map((x) => x.row.channel.id)).toEqual(['it']);
    expect(limits).toEqual([120, 480]);
  });

  it('needs two characters, and a query of digits is a channel number', async () => {
    const asked: string[] = [];
    const data: SourceLive[] = [{ source: a, list: listOf([ch('1')]), guide: guide([], asked) }];
    const all = liveIndex(data, false);
    const signal = new AbortController().signal;
    expect(await searchProgrammes(data, all, 'q', now, signal)).toEqual({ onNow: [], later: [] });
    expect(await searchProgrammes(data, all, '12', now, signal)).toEqual({ onNow: [], later: [] });
    expect(asked).toEqual([]);
    await searchProgrammes(data, all, 'tg', now, signal);
    expect(asked).toHaveLength(1);
    expect(programmeQuery('T G')).toBe(true);
    expect(programmeQuery(' 1 2 ')).toBe(false);
  });
});

describe('recent searches', () => {
  it('keeps the newest first, without duplicates, at most 8, and saves them', async () => {
    const kv = testKv();
    const r = createRecent(kv);
    await r.load();
    for (let i = 0; i < 10; i++) r.add(`q${i}`);
    r.add('Q3');
    r.add('  ');
    expect(r.getState().list).toEqual(['Q3', 'q9', 'q8', 'q7', 'q6', 'q5', 'q4', 'q2']);
    const again = createRecent(kv);
    await again.load();
    expect(again.getState().list).toEqual(r.getState().list);
    again.clear();
    expect(again.getState().list).toEqual([]);
  });

  it('keeps a search made while loading', async () => {
    const kv = testKv();
    await kv.set('app:search:recent', ['old']);
    const r = createRecent(kv);
    const loading = r.load();
    r.add('new');
    await loading;
    expect(r.getState().list).toEqual(['new', 'old']);
  });
});
