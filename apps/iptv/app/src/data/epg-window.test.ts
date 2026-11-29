import { describe, expect, it } from 'vitest';
import type { EpgWindow } from '../contracts';
import { nowNextAt, programmesAt } from './epg-window';

/** Channels 4, 7, 9 and 12 with 0, 1, 2 and 3 programmes. */
const w: EpgWindow = {
  ch: Uint32Array.of(4, 7, 9, 12), start: Uint32Array.of(10, 20, 30, 40, 50, 60), stop: Uint32Array.of(11, 21, 31, 41, 51, 61),
  title: ['a', 'b', 'c', 'd', 'e', 'f'], offsets: Uint32Array.of(0, 0, 1, 3, 6),
};

describe('programmesAt', () => {
  it('reads every programme of the slot and no other', () => {
    expect(programmesAt(w, 0)).toEqual([]);
    expect(programmesAt(w, 3).map((p) => [p.start, p.stop, p.title])).toEqual([[40, 41, 'd'], [50, 51, 'e'], [60, 61, 'f']]);
    expect(programmesAt(w, 4)).toEqual([]);
  });
});

describe('nowNextAt', () => {
  it('reads only the programmes of the slot', () => {
    expect(nowNextAt(w, 0)).toEqual({});
    expect(nowNextAt(w, 1)).toEqual({ now: { start: 10, stop: 11, title: 'a' } });   // not the next channel's 'b'
    expect(nowNextAt(w, 2)).toEqual({ now: { start: 20, stop: 21, title: 'b' }, next: { start: 30, stop: 31, title: 'c' } });
    expect(nowNextAt(w, 3)).toEqual({ now: { start: 40, stop: 41, title: 'd' }, next: { start: 50, stop: 51, title: 'e' } });
    expect(Object.keys(nowNextAt(w, 0))).toEqual([]);
    expect(Object.keys(nowNextAt(w, 1))).toEqual(['now']);
  });

  it('a slot that is not in the answer has none; a missing title is empty', () => {
    expect(nowNextAt(w, 4)).toEqual({});
    expect(nowNextAt({ ...w, offsets: new Uint32Array(0) }, 0)).toEqual({});
    expect(nowNextAt({ ...w, title: [] }, 1)).toEqual({ now: { start: 10, stop: 11, title: '' } });
  });
});
