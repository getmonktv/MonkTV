// The stored guide: compact JSON (one block of parallel arrays per XMLTV channel), loaded with one JSON value and
// searched by binary search. No parser is needed to read it.
import type { Guide, Programme } from '../types';

export interface GuideData {
  v: 1;
  /** Channel ids, with their block and guide shift (seconds) at the same index. */
  ids: string[];
  blocks: number[];
  shifts: number[];
  /** Per XMLTV channel: starts and ends (epoch seconds, sorted, not overlapping), titles, descriptions ('' = none). */
  b: Array<[number[], number[], string[], string[]]>;
}

export class CompactGuide implements Guide {
  private readonly at = new Map<string, number>();

  constructor(private readonly data: GuideData) {
    data.ids.forEach((id, i) => this.at.set(id, i));
  }

  private block(channelId: string): { b: GuideData['b'][number]; shift: number } | undefined {
    const i = this.at.get(channelId);
    if (i === undefined) return undefined;
    const b = this.data.b[this.data.blocks[i]!];
    return b ? { b, shift: this.data.shifts[i] || 0 } : undefined;
  }

  private programme(b: GuideData['b'][number], i: number, shift: number): Programme {
    const p: Programme = { start: b[0][i]! + shift, end: b[1][i]! + shift, title: b[2][i]! };
    if (b[3][i]) p.description = b[3][i];
    return p;
  }

  /** Index of the first programme that ends after `t`. */
  private static after(ends: number[], t: number): number {
    let lo = 0,
      hi = ends.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ends[mid]! <= t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  nowNext(channelId: string, at: number): [Programme | undefined, Programme | undefined] {
    const x = this.block(channelId);
    if (!x) return [undefined, undefined];
    const t = at - x.shift,
      b = x.b;
    const i = CompactGuide.after(b[1], t);
    if (i >= b[0].length) return [undefined, undefined];
    if (b[0][i]! <= t)
      return [this.programme(b, i, x.shift), i + 1 < b[0].length ? this.programme(b, i + 1, x.shift) : undefined];
    return [undefined, this.programme(b, i, x.shift)];
  }

  window(channelId: string, from: number, to: number): Programme[] {
    const x = this.block(channelId);
    if (!x) return [];
    const out: Programme[] = [];
    const b = x.b;
    for (let i = CompactGuide.after(b[1], from - x.shift); i < b[0].length && b[0][i]! < to - x.shift; i++)
      out.push(this.programme(b, i, x.shift));
    return out;
  }
}
