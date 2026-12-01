import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Channel, Source } from '@monktv/sources';
import { testKv } from '../../../test/kv';
import {
  DEBOUNCE_MS,
  createRecent,
  createSearchRunner,
  fold,
  indexChannels,
  matchChannels,
  type Outcome,
} from './model';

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

  it('waits 300 ms of rest and sends one request for a burst of keys', () => {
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

describe('channel matching', () => {
  const src = (id: string): Source => ({
    entry: { id, kind: 'm3u', name: id, enabled: true },
    find: async () => [],
    stream: async () => {
      throw new Error('no');
    },
  });
  const a = src('a'),
    b = src('b');
  const ch = (id: string, name: string, more: Partial<Channel> = {}): Channel => ({ id, name, ...more });

  it('folds case, accents and punctuation', () => {
    expect(fold('IT| Rai 1 HD')).toBe('it rai 1 hd');
    expect(fold('Télé-Québec')).toBe('tele quebec');
    // Other scripts stay (marks go on both sides of the match).
    expect(fold('ПЕРВЫЙ  Канал')).toBe(fold('первый канал'));
    expect(fold('Первый канал')).toMatch(/^перв.+ канал$/);
  });

  it('needs every word, ranks number, then prefix, then word start, keeping the source order', () => {
    const all = indexChannels(
      a,
      [ch('1', 'IT: Rai 1 HD', { number: 1 }), ch('2', 'Rai Sport'), ch('3', 'Sport Italia'), ch('4', 'Grai 1')],
      false,
    ).concat(indexChannels(b, [ch('5', 'RAI 1'), ch('6', 'Canale 5')], false));
    expect(matchChannels(all, 'rai 1').map((h) => h.channel.id)).toEqual(['5', '1', '4']);
    expect(matchChannels(all, 'rai').map((h) => h.channel.id)).toEqual(['2', '5', '1', '4']);
    expect(matchChannels(all, '1').map((h) => h.channel.id)[0]).toBe('1');
    expect(matchChannels(all, 'sport')[0]!.source).toBe(a);
    expect(matchChannels(all, '')).toEqual([]);
    expect(matchChannels(all, 'rai', 2)).toHaveLength(2);
  });

  it('leaves adult channels out unless they are allowed', () => {
    const list = [ch('1', 'Night', { adult: true }), ch('2', 'Night news')];
    expect(indexChannels(a, list, false).map((c) => c.channel.id)).toEqual(['2']);
    expect(indexChannels(a, list, true)).toHaveLength(2);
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
