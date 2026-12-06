// The stored guide: compact JSON (one block of parallel arrays per XMLTV channel), loaded with one JSON value and
// searched by binary search. No parser is needed to read it. Title search builds a small index on its first use.
// Descriptions are not in it: they are stored apart in text pages (TextPage), and `description()` reads the one page
// that holds a programme's, keeping the last few pages read.
import { foldText, isAbort, pacer } from '../core/util';
import type { Guide, GuideHit, Programme } from '../types';

/** Per XMLTV channel: starts and ends (epoch seconds, sorted, not overlapping), titles; a v1 guide also descriptions
 *  ('' = none). */
export type GuideBlock = [number[], number[], string[], string[]?];

export interface GuideData {
  /** 1: descriptions inside the blocks (stored before text pages; read until the next sync replaces it). 2: in text
   *  pages. */
  v: 1 | 2;
  /** Channel ids, with their block and guide shift (seconds) at the same index. */
  ids: string[];
  blocks: number[];
  shifts: number[];
  /** v2: the stamp its text pages carry, and the first programme of each page (programmes counted block by block). */
  s?: number;
  tp?: number[];
  b: GuideBlock[];
}

/** The descriptions of the programmes from one `GuideData.tp` start to the next: the guide's stamp, the page's distinct
 *  texts, and per programme 0 (none) or 1 + the index of its text (empty when the page has no text at all). */
export type TextPage = [s: number, texts: string[], ix: number[]];

/** Text pages hold about this many characters of distinct text, or this many programmes. */
const PAGE_CHARS = 32_000;
const PAGE_ROWS = 2000;

/** Builds the text pages, one programme at a time in guide order. */
export class TextPages {
  readonly starts: number[] = [];
  readonly pages: TextPage[] = [];
  private n = 0;
  private chars = 0;
  private seen = new Map<string, number>();
  private cur?: TextPage;

  constructor(readonly stamp: number) {}

  add(desc: string): void {
    let c = this.cur;
    if (!c || this.chars >= PAGE_CHARS || c[2].length >= PAGE_ROWS) {
      this.end();
      this.cur = c = [this.stamp, [], []];
      this.pages.push(c);
      this.starts.push(this.n);
      this.seen.clear();
      this.chars = 0;
    }
    this.n++;
    let k = desc ? this.seen.get(desc) : 0;
    if (k === undefined) {
      k = c[1].push(desc);
      this.seen.set(desc, k);
      this.chars += desc.length;
    }
    c[2].push(k);
  }

  /** The pages, once every programme was added. */
  done(): TextPage[] {
    this.end();
    return this.pages;
  }

  private end(): void {
    if (this.cur && !this.cur[1].length) this.cur[2] = [];
  }
}

/** Text pages kept by one guide. */
const KEEP = 4;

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
  /** v2: the first programme of each block, counted block by block. */
  private firsts?: Int32Array;
  private readonly pages = new Map<number, Promise<TextPage | undefined>>();

  /** `extra`: seconds added to every channel's shift (the user's guide shift). `text` reads a text page. */
  constructor(
    private readonly data: GuideData,
    private readonly extra = 0,
    private readonly text?: (page: number) => Promise<TextPage | undefined>,
  ) {
    data.ids.forEach((id, i) => this.at.set(id, i));
  }

  private block(channelId: string): { b: GuideBlock; k: number; shift: number } | undefined {
    const i = this.at.get(channelId);
    if (i === undefined) return undefined;
    const k = this.data.blocks[i]!;
    const b = this.data.b[k];
    return b ? { b, k, shift: (this.data.shifts[i] || 0) + this.extra } : undefined;
  }

  private programme(b: GuideBlock, i: number, shift: number): Programme {
    return { start: b[0][i]! + shift, end: b[1][i]! + shift, title: b[2][i]! };
  }

  async description(channelId: string, start: number): Promise<string | undefined> {
    const x = this.block(channelId);
    if (!x) return undefined;
    const t = start - x.shift;
    const i = CompactGuide.after(x.b[1], t);
    if (x.b[0][i] !== t) return undefined;
    if (x.b[3]) return x.b[3][i] || undefined;
    const tp = this.data.tp;
    if (!tp || !tp.length || !this.text) return undefined;
    if (!this.firsts) {
      const f = new Int32Array(this.data.b.length);
      for (let k = 1; k < f.length; k++) f[k] = f[k - 1]! + this.data.b[k - 1]![0].length;
      this.firsts = f;
    }
    const n = this.firsts[x.k]! + i;
    // The last page that starts at or before programme n.
    let lo = 0,
      hi = tp.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tp[mid]! <= n) lo = mid + 1;
      else hi = mid;
    }
    const at = lo - 1;
    let p = this.pages.get(at);
    if (p) this.pages.delete(at);
    else {
      p = this.text(at).then(undefined, () => undefined);
      p.then((v) => {
        if (!v) this.pages.delete(at);
      });
    }
    this.pages.set(at, p);
    if (this.pages.size > KEEP) this.pages.delete(this.pages.keys().next().value!);
    const page = await p;
    // A page of another sync (this guide was replaced meanwhile): no text rather than a wrong one.
    if (!page || page[0] !== this.data.s) return undefined;
    const ix = page[2][n - tp[at]!];
    return ix ? page[1][ix - 1] : undefined;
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
