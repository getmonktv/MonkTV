// A sync's progress: shares of the stages, reports at most every 250 ms, and when a download's length is trusted.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { byteMeter, Meter, REPORT_MS } from '../src/core/progress';
import type { Stage } from '../src/core/progress';
import type { SyncProgress } from '../src/types';

const PLAN: Stage[] = [
  ['account', false, 10],
  ['live', false, 40],
  ['live', true, 10],
  ['guide', false, 40],
];

describe('Meter', () => {
  let t = 0;
  let seen: SyncProgress[];
  let m: Meter;
  beforeEach(() => {
    vi.useFakeTimers();
    t = 1000;
    seen = [];
    m = new Meter(
      PLAN,
      (p) => seen.push(p),
      () => t,
    );
  });
  afterEach(() => vi.useRealTimers());
  const later = (ms: number): void => {
    t += ms;
    vi.advanceTimersByTime(ms);
  };

  it('weighs each stage and goes finer inside one when a total is known', () => {
    m.stage('account', false);
    expect(seen.pop()).toMatchObject({ list: 'account', ratio: 0 });
    later(REPORT_MS);
    m.stage('live', false);
    // Bytes of a trusted length: half of the live download.
    m.bytes(500, 1000);
    m.count(1234);
    later(REPORT_MS);
    expect(seen.pop()).toMatchObject({ list: 'live', saving: false, count: 1234, bytes: 500, size: 1000, ratio: 0.3 });
    m.stage('live', true);
    m.count(250, 1000);
    later(REPORT_MS);
    expect(seen.pop()).toMatchObject({ list: 'live', saving: true, count: 250, total: 1000, ratio: 0.525 });
  });

  it('without a total moves only between stages, and never goes back', () => {
    m.stage('live', false);
    m.bytes(5_000_000);
    m.count(90_000);
    later(REPORT_MS);
    expect(seen.pop()!.ratio).toBe(0.1);
    m.stage('live', true);
    m.count(1, 2);
    later(REPORT_MS);
    expect(seen.pop()!.ratio).toBe(0.55);
    // A stage the plan has not (a fallback playlist) keeps the share where it is.
    m.stage('playlist', false);
    later(REPORT_MS);
    expect(seen.pop()).toMatchObject({ list: 'playlist', ratio: 0.55 });
  });

  it('splits a stage into its parts (guide links, categories)', () => {
    m.stage('guide', false);
    m.part(1, 2);
    m.bytes(50, 100);
    later(REPORT_MS);
    // 60 before the guide, then three quarters of its 40.
    expect(seen.pop()!.ratio).toBe(0.9);
  });

  it('moves a download without a length by what the last sync found, never to its end', () => {
    m.guess({ live: 1000 });
    m.stage('live', false);
    m.count(500);
    later(REPORT_MS);
    expect(seen.pop()!.ratio).toBe(0.3);
    m.count(5000);
    later(REPORT_MS);
    expect(seen.pop()!.ratio).toBe(0.48);
    // This sync's counts, for the next one.
    m.stage('live', true);
    expect(m.counts).toEqual({ live: 5000 });
  });

  it('reports at most every 250 ms, with the latest numbers', () => {
    m.stage('live', false);
    expect(seen).toHaveLength(1);
    for (let i = 1; i <= 10_000; i++) m.count(i);
    expect(seen).toHaveLength(1);
    later(REPORT_MS - 1);
    expect(seen).toHaveLength(1);
    later(1);
    expect(seen).toHaveLength(2);
    expect(seen[1]!.count).toBe(10_000);
    // Nothing new, nothing said.
    later(REPORT_MS * 4);
    expect(seen).toHaveLength(2);
  });

  it('says the end at once, and nothing after it or after a stop', () => {
    m.stage('live', false);
    m.count(5);
    m.end();
    expect(seen[seen.length - 1]).toMatchObject({ ratio: 1 });
    const n = seen.length;
    m.count(6);
    later(REPORT_MS);
    expect(seen).toHaveLength(n);
    const s = new Meter(
      PLAN,
      (p) => seen.push(p),
      () => t,
    );
    s.stage('live', false);
    s.count(3);
    s.stop();
    later(REPORT_MS);
    expect(seen).toHaveLength(n + 1);
  });
});

describe('byteMeter', () => {
  const run = (
    len: string | null,
    enc: string | null,
    sees: boolean,
    chunks: number[][],
  ): Array<number | undefined> => {
    const sizes: Array<number | undefined> = [];
    const count = byteMeter(len, enc, sees, (_n, size) => sizes.push(size));
    for (const c of chunks) count(Uint8Array.from(c));
    return sizes;
  };

  it('trusts the length of a body sent as it is', () => {
    expect(
      run('6', null, true, [
        [1, 2, 3],
        [4, 5, 6],
      ]),
    ).toEqual([6, 6]);
    expect(run('6', 'identity', true, [[1, 2, 3]])).toEqual([6]);
  });

  it('never trusts it for a body decoded on the way, seen or hidden', () => {
    // Content-Length counts the gzip bytes; the body arrives larger.
    expect(run('4', 'gzip', true, [[1, 2, 3]])).toEqual([undefined]);
    expect(run('4', 'br', true, [[1, 2, 3]])).toEqual([undefined]);
    // A cross-origin answer hides Content-Encoding: unknown.
    expect(run('4', null, false, [[1, 2, 3]])).toEqual([undefined]);
  });

  it('trusts it for a gzip file, whose bytes arrive as they are', () => {
    expect(
      run('4', null, false, [
        [0x1f, 0x8b],
        [8, 0],
      ]),
    ).toEqual([4, 4]);
  });

  it('drops it once more bytes arrive than it said', () => {
    expect(
      run('3', null, true, [
        [1, 2],
        [3, 4],
      ]),
    ).toEqual([3, undefined]);
    expect(
      run('3', null, false, [
        [0x1f, 0x8b],
        [1, 2],
      ]),
    ).toEqual([3, undefined]);
  });

  it('has none without a usable length', () => {
    expect(run(null, null, true, [[1]])).toEqual([undefined]);
    expect(run('abc', null, true, [[1]])).toEqual([undefined]);
    expect(run('0', null, true, [[1]])).toEqual([undefined]);
  });
});
