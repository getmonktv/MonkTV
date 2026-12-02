// The stored guide: compact JSON (one block of parallel arrays per XMLTV channel), loaded with one JSON value and
// searched by binary search. No parser is needed to read it. Title search builds a small index on its first use.
import { foldText, isAbort, pacer } from '../core/util';
import type { Guide, GuideHit, Programme } from '../types';

export interface GuideData {
  v: 1;
  /** Channel ids, with their block and guide shift (seconds) at the same index. */
  ids: string[];
  blocks: number[];
  shifts: number[];
  /** Per XMLTV channel: starts and ends (epoch seconds, sorted, not overlapping), titles, descriptions ('' = none). */
  b: Array<[number[], number[], string[], string[]]>;
}

/** Programmes one search looks at, at most: a huge guide is searched in part rather than slowly. */
export const SEARCH_CAP = 300_000;
/** Work between two checks of the pacer (which yields after 12 ms). */
const STEP = 1024;

/** Unique folded titles (each with a leading space), and per block the title id of each programme. */
interface TitleIndex {
  titles: string[];
  ids: Int32Array[];
}

/** Channels that read one block with one shift, in list order. */
interface Group {
  block: number;
  shift: number;
  channelIds: string[];
}

export class CompactGuide implements Guide {
  private readonly at = new Map<string, number>();
  private index?: Promise<TitleIndex>;
  private groups?: Group[];

  /** `extra`: seconds added to every channel's shift (the user's guide shift). */
  constructor(
    private readonly data: GuideData,
    private readonly extra = 0,
  ) {
    data.ids.forEach((id, i) => this.at.set(id, i));
  }

  private block(channelId: string): { b: GuideData['b'][number]; shift: number } | undefined {
    const i = this.at.get(channelId);
    if (i === undefined) return undefined;
    const b = this.data.b[this.data.blocks[i]!];
    return b ? { b, shift: (this.data.shifts[i] || 0) + this.extra } : undefined;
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

  async search(text: string, from: number, to: number, limit: number, signal: AbortSignal): Promise<GuideHit[]> {
    const q = foldText(text);
    if (q.replace(/ /g, '').length < 2 || limit <= 0) return [];
    const words = q.split(' ');
    let idx: TitleIndex;
    for (;;) {
      try {
        idx = await (this.index || (this.index = this.buildIndex(signal)));
        break;
      } catch (e) {
        // A build aborted by another call is redone for this one.
        if (!isAbort(e) || signal.aborted) throw e;
      }
    }
    const tick = pacer(signal);
    const rank = new Int8Array(idx.titles.length);
    const whole = ` ${q}`;
    for (let i = 0; i < idx.titles.length; i++) {
      const t = idx.titles[i]!;
      let r = t === whole ? 0 : t.startsWith(whole) ? 1 : 2;
      for (let w = 0; r >= 0 && w < words.length; w++)
        if (t.indexOf(` ${words[w]}`) < 0) r = t.indexOf(words[w]!) < 0 ? -1 : 3;
      rank[i] = r;
      if (!(i % STEP)) await tick();
    }
    // The best `limit` so far, in order: (rank, on air at `from` first, start), then the order found.
    const kept: GuideHit[] = [];
    const air = (p: Programme): number => (p.start <= from && from < p.end ? 0 : 1);
    const order = (a: GuideHit, b: GuideHit): number =>
      a.rank - b.rank || air(a.programme) - air(b.programme) || a.programme.start - b.programme.start;
    let scanned = 0;
    for (const g of this.channelGroups()) {
      const b = this.data.b[g.block]!,
        ids = idx.ids[g.block]!;
      const end = to - g.shift;
      for (let i = CompactGuide.after(b[1], from - g.shift); i < b[0].length && b[0][i]! < end; i++) {
        if (scanned >= SEARCH_CAP) return kept;
        if (!(++scanned % STEP)) await tick();
        const r = rank[ids[i]!]!;
        if (r < 0) continue;
        const h: GuideHit = {
          channelIds: g.channelIds,
          programme: this.programme(b, i, g.shift),
          rank: r as GuideHit['rank'],
        };
        if (kept.length === limit && order(h, kept[limit - 1]!) >= 0) continue;
        let lo = 0,
          hi = kept.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (order(kept[mid]!, h) <= 0) lo = mid + 1;
          else hi = mid;
        }
        kept.splice(lo, 0, h);
        if (kept.length > limit) kept.pop();
      }
    }
    return kept;
  }

  /** Folds each distinct title once. A build aborted half way is forgotten, so the next search builds again. */
  private async buildIndex(signal: AbortSignal): Promise<TitleIndex> {
    try {
      const tick = pacer(signal);
      const titles: string[] = [];
      const seen = new Map<string, number>();
      const ids: Int32Array[] = [];
      let n = 0;
      for (const b of this.data.b) {
        const raw = b[2];
        const out = new Int32Array(raw.length);
        for (let i = 0; i < raw.length; i++) {
          const t = raw[i]!;
          let id = seen.get(t);
          if (id === undefined) {
            id = titles.length;
            seen.set(t, id);
            titles.push(` ${foldText(t)}`);
          }
          out[i] = id;
          if (!(++n % STEP)) await tick();
        }
        ids.push(out);
      }
      return { titles, ids };
    } catch (e) {
      this.index = undefined;
      throw e;
    }
  }

  /** Channels grouped by (block, shift): one programme found once, with every channel that airs it. */
  private channelGroups(): Group[] {
    if (this.groups) return this.groups;
    const by = new Map<string, Group>();
    const d = this.data;
    d.ids.forEach((id, i) => {
      const block = d.blocks[i]!;
      if (!d.b[block]) return;
      const shift = (d.shifts[i] || 0) + this.extra;
      const k = `${block}|${shift}`;
      const g = by.get(k);
      if (g) g.channelIds.push(id);
      else by.set(k, { block, shift, channelIds: [id] });
    });
    return (this.groups = Array.from(by.values()));
  }
}
