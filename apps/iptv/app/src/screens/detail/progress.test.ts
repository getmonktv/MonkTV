import { describe, expect, it } from 'vitest';
import type { Episode, ItemRef, ProgressEntry } from '../../contracts';
import { isWatchedProgress } from '@tuo/catalog-store';
import { episodeKeyOf } from '../../data/item-key';
import { clock, nextEpisode, nextUp, playTarget } from './progress';
import { strings, fmt } from './strings';

const p = (pos: number, dur: number, at = 0): ProgressEntry => ({ pos, dur, at });
const ref: ItemRef = { source: 'src_x', kind: 'series', rid: 7 };
const eps: Episode[] = [
  { rid: 203, season: 2, ep: 3 }, { rid: 101, season: 1, ep: 1 }, { rid: 102, season: 1, ep: 2 },
  { rid: 201, season: 2, ep: 1 }, { rid: 202, season: 2, ep: 2 },
];
function userOf(prog: Record<number, ProgressEntry>, marks: Record<number, boolean> = {}) {
  const byKey = new Map<string, ProgressEntry>(Object.entries(prog).map(([rid, e]) => [episodeKeyOf(ref, Number(rid)), e]));
  const markBy = new Map<string, boolean>(Object.entries(marks).map(([rid, w]) => [episodeKeyOf(ref, Number(rid)), w]));
  return {
    progress: (k: string) => byKey.get(k),
    isWatched: (k: string) => markBy.get(k) ?? isWatchedProgress(byKey.get(k)),
  };
}

describe('next episode', () => {
  it('follows (season, ep) order regardless of input order', () => {
    expect(nextEpisode(eps, { season: 1, ep: 1 })!.rid).toBe(102);
    expect(nextEpisode(eps, { season: 1, ep: 2 })!.rid).toBe(201);
    expect(nextEpisode(eps, { season: 2, ep: 3 })).toBeUndefined();
  });

  it('next-up starts at the most recent progress: in progress → itself, watched → the next unwatched', () => {
    expect(nextUp(ref, eps, userOf({}))).toBeUndefined();
    expect(nextUp(ref, eps, userOf({ 102: p(300, 1500, 10) }))!.episode.rid).toBe(102);
    const up = nextUp(ref, eps, userOf({ 101: p(1500, 1500, 5), 102: p(1490, 1500, 20), 201: p(100, 1500, 1) }));
    expect(up!.episode.rid).toBe(201);
    expect(up!.at).toBe(20);
    // a marked-watched episode is skipped too
    expect(nextUp(ref, eps, userOf({ 102: p(1500, 1500, 20) }, { 201: true }))!.episode.rid).toBe(202);
    // everything after it watched → nothing to continue
    expect(nextUp(ref, eps, userOf({ 203: p(1500, 1500, 30) }))).toBeUndefined();
  });

  it('the detail button falls back to the first unwatched, then the first episode', () => {
    expect(playTarget(ref, eps, userOf({}))!.rid).toBe(101);
    expect(playTarget(ref, eps, userOf({}, { 101: true, 102: true }))!.rid).toBe(201);
  });
});

describe('clock', () => {
  it('formats clocks', () => {
    expect(clock(65)).toBe('1:05');
    expect(clock(3725)).toBe('1:02:05');
  });
});

describe('strings', () => {
  it('both locales have the same non-empty keys and the same placeholders', () => {
    expect(Object.keys(strings.it).sort()).toEqual(Object.keys(strings.en).sort());
    for (const k of Object.keys(strings.en) as (keyof typeof strings.en)[]) {
      expect(strings.it[k].length).toBeGreaterThan(0);
      const ph = (x: string) => (x.match(/\{\w+\}/g) ?? []).sort();
      expect(ph(strings.it[k])).toEqual(ph(strings.en[k]));
    }
    expect(fmt(strings.en.resumeFrom, { t: '1:05' })).toBe('Resume from 1:05');
  });
});
