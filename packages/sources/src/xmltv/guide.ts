// The stored guide: compact JSON (one block of parallel arrays per XMLTV channel), stored as a list of pages (its head,
// then the blocks) and read a page at a time: memory keeps the head (an index of channel ids, each one's block and
// shift) and the last pages read, so only the programmes of the rows on screen are in memory. Title search reads the
// whole guide once and keeps the programmes of its window with folded titles while searches come. Descriptions are not
// in it: they are stored apart in text pages (TextPage), and `description()` reads the one page that holds a
// programme's, keeping the last few pages read.
import { lru } from '@monktv/platform';
import { IdIndex } from '../core/channels';
import { pageEnds } from '../core/store';
import { foldText, pacer, raceAbort } from '../core/util';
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

/** A stored guide's head: GuideData without its blocks, and where its pages start. */
export interface GuideHead extends Omit<GuideData, 'b'> {
  /** The stored row each page starts with (row 0 the head, row k + 1 block k). */
  pr?: number[];
  /** The first programme of each block, counted block by block (for descriptions). */
  f?: number[];
}
export type GuideRow = GuideHead | GuideBlock;

const weight = (r: GuideRow): number => (Array.isArray(r) ? r[0].length : r.ids.length);

/** The rows a guide is stored as (kvSetRows with `weight`): its head, with where each page starts, then its blocks. */
export function guideRows(data: GuideData): { rows: GuideRow[]; weight: (r: GuideRow) => number } {
  const { b, ...rest } = data;
  const head: GuideHead = { ...rest, pr: [], f: [] };
  const rows = ([head] as GuideRow[]).concat(b);
  head.pr = [0].concat(pageEnds(rows, weight).slice(0, -1));
  for (let k = 0, n = 0; k < b.length; k++) {
    head.f!.push(n);
    n += b[k]![0].length;
  }
  return { rows, weight };
}

/** Text pages kept by one guide. */
const KEEP = 4;
/** Pages of programmes kept by one guide (about 1000 programmes each): the one just read and the one before. */
const KEEP_PAGES = 2;
/** Channels whose programmes a guide keeps once read, apart from their pages: twice the rows a list draws (ARVIO keeps
 *  512 now-and-next entries; a block here is a channel's whole schedule, days of programmes). */
const KEEP_CHANNELS = 128;
/** How long a search keeps its programmes after the last one. */
const SEARCH_IDLE = 60_000;
/** What a search keeps beyond its window, so the next queries (later by the time typed) reuse it. */
const SEARCH_SLACK = 2 * 3600;

/** Programmes one search keeps, at most: a huge guide is searched in part rather than slowly. */
export const SEARCH_CAP = 300_000;
/** Work between two checks of the pacer (which yields after 12 ms). */
const STEP = 1024;

/** Channels that read one block with one shift, in list order. */
interface Group {
  block: number;
  shift: number;
  channelIds: string[];
}

/** What searches read while they come: per channel group, its programmes in the window (shifted), with title ids. */
interface Found {
  from: number;
  to: number;
  groups: Group[];
  /** Where each group's programmes start in the arrays below; one more at the end. */
  at: Int32Array;
  starts: Int32Array;
  ends: Int32Array;
  ids: Int32Array;
  /** Unique folded titles (each with a leading space), and as written. */
  folded: string[];
  titles: string[];
}

export class PagedGuide implements Guide {
  private readonly ix: IdIndex;
  private readonly blocks: Int32Array;
  private readonly shifts: Int32Array;
  private readonly pr: Int32Array;
  private readonly f: Int32Array;
  private readonly v: GuideHead['v'];
  private readonly s?: number;
  private readonly tp?: number[];
  private readonly loaded = lru<number, GuideRow[]>(KEEP_PAGES);
  /** Channels' blocks by block index, kept apart from their pages. */
  private readonly kept = lru<number, GuideRow>(KEEP_CHANNELS);
  private readonly reading = new Map<number, Promise<GuideRow[] | undefined>>();
  private readonly texts = new Map<number, Promise<TextPage | undefined>>();
  private found?: Promise<Found>;
  private idle?: ReturnType<typeof setTimeout>;

  /** `head` must have `pr` and `f` (PagedGuide.open finds them for a guide stored before them). `read` gives a
   *  stored page; `extra`: seconds added to every channel's shift (the user's guide shift); `text` reads a text page. */
  constructor(
    head: GuideHead,
    private readonly read: (page: number) => Promise<GuideRow[] | undefined>,
    private readonly extra = 0,
    private readonly text?: (page: number) => Promise<TextPage | undefined>,
    ix?: IdIndex,
  ) {
    this.ix = ix ?? IdIndex.now(head.ids);
    this.blocks = Int32Array.from(head.blocks);
    this.shifts = Int32Array.from(head.shifts);
    this.pr = Int32Array.from(head.pr ?? [0]);
    this.f = Int32Array.from(head.f ?? []);
    this.v = head.v;
    if (head.s !== undefined) this.s = head.s;
    if (head.tp) this.tp = head.tp;
  }

  /** A guide from its stored pages, with where they start found by reading them once when it was stored without. */
  static async open(
    read: (page: number) => Promise<GuideRow[] | undefined>,
    extra = 0,
    text?: (page: number) => Promise<TextPage | undefined>,
  ): Promise<PagedGuide | undefined> {
    const first = await read(0);
    const head = first?.[0] as GuideHead | undefined;
    if (!head || Array.isArray(head)) return undefined;
    const tick = pacer(new AbortController().signal);
    // Its channels' index, then the head's ids leave memory with it.
    const ix = await IdIndex.build(head.ids, tick);
    if (!head.pr || !head.f) {
      const pr: number[] = [],
        f: number[] = [];
      for (let i = 0, row = 0, n = 0; ; i++) {
        await tick();
        const rows = i ? await read(i) : first;
        if (!rows || !rows.length) break;
        pr.push(row);
        for (const r of rows)
          if (Array.isArray(r)) {
            f.push(n);
            n += r[0].length;
          }
        row += rows.length;
      }
      return new PagedGuide({ ...head, pr, f }, read, extra, text, ix);
    }
    return new PagedGuide(head, read, extra, text, ix);
  }

  /** A guide held in memory (tests, and a guide stored whole before guides were paged): one page, read already. */
  static of(data: GuideData, extra = 0, text?: (page: number) => Promise<TextPage | undefined>): PagedGuide {
    const { b, ...rest } = data;
    const f: number[] = [];
    for (let k = 0, n = 0; k < b.length; k++) {
      f.push(n);
      n += b[k]![0].length;
    }
    const rows = ([{ ...rest, pr: [0], f }] as GuideRow[]).concat(b);
    const g = new PagedGuide(rows[0] as GuideHead, async (i) => (i ? undefined : rows), extra, text);
    g.loaded.set(0, rows);
    return g;
  }

  private pageOf(row: number): number {
    const pr = this.pr;
    let lo = 0,
      hi = pr.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pr[mid]! <= row) lo = mid + 1;
      else hi = mid;
    }
    return lo - 1;
  }

  /** The channel's block and shift; null when it has none, undefined while its page is not in memory. */
  private block(channelId: string): { b: GuideBlock; k: number; shift: number } | null | undefined {
    const i = this.ix.get(channelId);
    if (i < 0) return null;
    const k = this.blocks[i]!;
    let b = this.kept.get(k);
    if (!b) {
      const p = this.pageOf(k + 1);
      const rows = this.loaded.get(p);
      if (!rows) return undefined;
      b = rows[k + 1 - this.pr[p]!]!;
      this.kept.set(k, b);
    }
    return Array.isArray(b) ? { b, k, shift: (this.shifts[i] || 0) + this.extra } : null;
  }

  private page(p: number): Promise<GuideRow[] | undefined> {
    const got = this.loaded.get(p);
    if (got) return Promise.resolve(got);
    let r = this.reading.get(p);
    if (!r) {
      r = this.read(p).then(
        (rows) => {
          this.reading.delete(p);
          // A page gone (a sync replaced the guide) stays unread: its programmes show as loading until the new guide.
          if (rows) this.loaded.set(p, rows);
          return rows;
        },
        () => {
          this.reading.delete(p);
          return undefined;
        },
      );
      this.reading.set(p, r);
    }
    return r;
  }

  async load(channelIds: readonly string[]): Promise<void> {
    // Per page, the blocks asked: kept as their page arrives (the page itself may leave before the others come).
    const want = new Map<number, number[]>();
    for (const id of channelIds) {
      const i = this.ix.get(id);
      if (i < 0) continue;
      const k = this.blocks[i]!;
      const p = this.pageOf(k + 1);
      const l = want.get(p);
      if (l) l.push(k);
      else want.set(p, [k]);
    }
    await Promise.all(
      Array.from(want, async ([p, ks]) => {
        const rows = await this.page(p);
        if (rows) for (const k of ks) this.kept.set(k, rows[k + 1 - this.pr[p]!]!);
      }),
    );
  }

  private programme(b: GuideBlock, i: number, shift: number): Programme {
    return { start: b[0][i]! + shift, end: b[1][i]! + shift, title: b[2][i]! };
  }

  async description(channelId: string, start: number): Promise<string | undefined> {
    let x = this.block(channelId);
    if (x === undefined) {
      await this.load([channelId]);
      x = this.block(channelId);
    }
    if (!x) return undefined;
    const t = start - x.shift;
    const i = PagedGuide.after(x.b[1], t);
    if (x.b[0][i] !== t) return undefined;
    if (x.b[3]) return x.b[3][i] || undefined;
    const tp = this.tp;
    if (!tp || !tp.length || !this.text || this.v === 1) return undefined;
    const n = this.f[x.k]! + i;
    // The last page that starts at or before programme n.
    let lo = 0,
      hi = tp.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tp[mid]! <= n) lo = mid + 1;
      else hi = mid;
    }
    const at = lo - 1;
    let p = this.texts.get(at);
    if (p) this.texts.delete(at);
    else {
      p = this.text(at).then(undefined, () => undefined);
      p.then((v) => {
        if (!v) this.texts.delete(at);
      });
    }
    this.texts.set(at, p);
    if (this.texts.size > KEEP) this.texts.delete(this.texts.keys().next().value!);
    const page = await p;
    // A page of another sync (this guide was replaced meanwhile): no text rather than a wrong one.
    if (!page || page[0] !== this.s) return undefined;
    const ix = page[2][n - tp[at]!];
    return ix ? page[1][ix - 1] : undefined;
  }

  /** Index of the first programme that ends after `t`. */
  private static after(ends: ArrayLike<number>, t: number): number {
    let lo = 0,
      hi = ends.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ends[mid]! <= t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  nowNext(channelId: string, at: number): [Programme | undefined, Programme | undefined] | undefined {
    const x = this.block(channelId);
    if (x === undefined) return undefined;
    if (!x) return [undefined, undefined];
    const t = at - x.shift,
      b = x.b;
    const i = PagedGuide.after(b[1], t);
    if (i >= b[0].length) return [undefined, undefined];
    if (b[0][i]! <= t)
      return [this.programme(b, i, x.shift), i + 1 < b[0].length ? this.programme(b, i + 1, x.shift) : undefined];
    return [undefined, this.programme(b, i, x.shift)];
  }

  window(channelId: string, from: number, to: number): Programme[] | undefined {
    const x = this.block(channelId);
    if (x === undefined) return undefined;
    if (!x) return [];
    const out: Programme[] = [];
    const b = x.b;
    for (let i = PagedGuide.after(b[1], from - x.shift); i < b[0].length && b[0][i]! < to - x.shift; i++)
      out.push(this.programme(b, i, x.shift));
    return out;
  }

  async search(text: string, from: number, to: number, limit: number, signal: AbortSignal): Promise<GuideHit[]> {
    const q = foldText(text);
    if (q.replace(/ /g, '').length < 2 || limit <= 0) return [];
    const words = q.split(' ');
    let f: Found;
    for (;;) {
      if (!this.found) {
        const p = this.collect(from, to + SEARCH_SLACK);
        this.found = p;
        p.then(undefined, () => {
          if (this.found === p) this.found = undefined;
        });
      }
      const p = this.found;
      f = await raceAbort(p, signal);
      if (f.from <= from && to <= f.to) break;
      // Another window (time went on): read again.
      if (this.found === p) this.found = undefined;
    }
    clearTimeout(this.idle);
    this.idle = setTimeout(() => {
      this.found = undefined;
    }, SEARCH_IDLE);
    const tick = pacer(signal);
    const rank = new Int8Array(f.folded.length);
    const whole = ` ${q}`;
    for (let i = 0; i < f.folded.length; i++) {
      const t = f.folded[i]!;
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
    let n = 0;
    for (let gi = 0; gi < f.groups.length; gi++) {
      const g = f.groups[gi]!;
      for (let i = f.at[gi]!; i < f.at[gi + 1]!; i++) {
        if (!(++n % STEP)) await tick();
        if (f.ends[i]! <= from || f.starts[i]! >= to) continue;
        const r = rank[f.ids[i]!]!;
        if (r < 0) continue;
        const h: GuideHit = {
          channelIds: g.channelIds,
          programme: { start: f.starts[i]!, end: f.ends[i]!, title: f.titles[f.ids[i]!]! },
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

  /** Reads the stored guide once (to the end, whoever asked: typing aborts each query) and keeps, per channel group,
   *  the programmes overlapping [from, to), at most SEARCH_CAP, with each distinct title folded once. */
  private async collect(from: number, to: number): Promise<Found> {
    const tick = pacer(new AbortController().signal);
    const first = await this.read(0);
    const head = first?.[0] as GuideHead | undefined;
    // Channels grouped by (block, shift): one programme found once, with every channel that airs it.
    const by = new Map<string, Group>();
    const groupsOf = new Map<number, Group[]>();
    if (head && !Array.isArray(head))
      head.ids.forEach((id, i) => {
        const block = head.blocks[i]!;
        const shift = (head.shifts[i] || 0) + this.extra;
        const k = `${block}|${shift}`;
        const g = by.get(k);
        if (g) g.channelIds.push(id);
        else {
          const ng = { block, shift, channelIds: [id] };
          by.set(k, ng);
          const l = groupsOf.get(block);
          if (l) l.push(ng);
          else groupsOf.set(block, [ng]);
        }
      });
    const groups = Array.from(by.values());
    // Each group's programmes, block by block as the pages come, then put in group order.
    const per = new Map<Group, number[]>();
    const folded: string[] = [],
      titles: string[] = [];
    const seen = new Map<string, number>();
    let kept = 0,
      n = 0;
    for (let p = 0, row = 0; kept < SEARCH_CAP; p++) {
      const rows = p ? await this.read(p) : first;
      if (!rows || !rows.length) break;
      for (let r = 0; r < rows.length && kept < SEARCH_CAP; r++, row++) {
        const b = rows[r]!;
        if (!Array.isArray(b)) continue;
        for (const g of groupsOf.get(row - 1) ?? []) {
          const out = per.get(g) ?? [];
          per.set(g, out);
          for (let i = PagedGuide.after(b[1], from - g.shift); i < b[0].length && b[0][i]! < to - g.shift; i++) {
            if (kept >= SEARCH_CAP) break;
            if (!(++n % STEP)) await tick();
            const t = b[2][i]!;
            let id = seen.get(t);
            if (id === undefined) {
              id = titles.push(t) - 1;
              folded.push(` ${foldText(t)}`);
              seen.set(t, id);
            }
            out.push(b[0][i]! + g.shift, b[1][i]! + g.shift, id);
            kept++;
          }
        }
      }
    }
    const at = new Int32Array(groups.length + 1);
    const starts = new Int32Array(kept),
      ends = new Int32Array(kept),
      ids = new Int32Array(kept);
    let o = 0;
    groups.forEach((g, gi) => {
      at[gi] = o;
      const l = per.get(g) ?? [];
      for (let i = 0; i < l.length; i += 3) {
        starts[o] = l[i]!;
        ends[o] = l[i + 1]!;
        ids[o++] = l[i + 2]!;
      }
    });
    at[groups.length] = o;
    return { from, to, groups, at, starts, ends, ids, folded, titles };
  }
}
