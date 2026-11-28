// EPG arrays per source (DESIGN §2.5, §5.6): programmes sorted by (channel, start) in CSR form; channel idx Uint32,
// start/stop Uint32 (UTC epoch s), title idx into a string table. `desc` is stored apart (cold) and read on demand.
import type { EpgProgram, SourceId } from '@tuo/source-core';
import { Grow } from './bytes';
import type { EpgWindow } from './types';

export interface EpgData {
  v: 1;
  /** Normalized channel ids (trim + lowercase), index = channel idx. */
  ids: string[];
  off: Uint32Array; start: Uint32Array; stop: Uint32Array; title: Uint32Array; titles: string[];
  horizon: number;
}
export interface EpgDesc { v: 1; desc: (string | null)[] }

export const normCh = (s: string): string => s.trim().toLowerCase();

export class EpgBuilder {
  private readonly map = new Map<string, number>();
  private readonly ids: string[] = [];
  private readonly ch = new Grow(Uint32Array, 4096);
  private readonly start = new Grow(Uint32Array, 4096);
  private readonly stop = new Grow(Uint32Array, 4096);
  private readonly title = new Grow(Uint32Array, 4096);
  private readonly titleMap = new Map<string, number>();
  private readonly titles: string[] = [];
  private readonly desc: (string | null)[] = [];
  private hasDesc = false;

  chIdx(id: string): number {
    const k = normCh(id);
    let i = this.map.get(k);
    if (i === undefined) { i = this.ids.length; this.ids.push(k); this.map.set(k, i); }
    return i;
  }
  channel(id: string): void { this.chIdx(id); }
  programmes(batch: readonly EpgProgram[]): void {
    for (const p of batch) {
      this.ch.push(this.chIdx(p.ch));
      this.start.push(p.start); this.stop.push(p.stop);
      let t = this.titleMap.get(p.title);
      if (t === undefined) { t = this.titles.length; this.titles.push(p.title); this.titleMap.set(p.title, t); }
      this.title.push(t);
      this.desc.push(p.desc ?? null);
      if (p.desc) this.hasDesc = true;
    }
  }
  finish(): { data: EpgData; desc?: EpgDesc } {
    const n = this.ch.n, C = this.ids.length;
    const ch = this.ch.a, st = this.start.a;
    const order = new Uint32Array(n);
    for (let i = 0; i < n; i++) order[i] = i;
    order.sort((a, b) => (ch[a]! - ch[b]!) || (st[a]! - st[b]!) || (a - b));
    const off = new Uint32Array(C + 1);
    for (let i = 0; i < n; i++) off[ch[i]! + 1]!++;
    for (let c = 0; c < C; c++) off[c + 1]! += off[c]!;
    const start = new Uint32Array(n), stop = new Uint32Array(n), title = new Uint32Array(n);
    const desc: (string | null)[] = this.hasDesc ? new Array<string | null>(n) : [];
    let horizon = 0;
    for (let k = 0; k < n; k++) {
      const i = order[k]!;
      start[k] = st[i]!; stop[k] = this.stop.a[i]!; title[k] = this.title.a[i]!;
      if (stop[k]! > horizon) horizon = stop[k]!;
      if (this.hasDesc) desc[k] = this.desc[i] ?? null;
    }
    const data: EpgData = { v: 1, ids: this.ids, off, start, stop, title, titles: this.titles, horizon };
    return this.hasDesc ? { data, desc: { v: 1, desc } } : { data };
  }
}

/** First programme index in [lo, hi) whose stop > t (binary search on start/stop sorted by start, non-overlapping). */
export function firstEndingAfter(stop: Uint32Array, lo: number, hi: number, t: number): number {
  while (lo < hi) { const m = (lo + hi) >> 1; if (stop[m]! <= t) lo = m + 1; else hi = m; }
  return lo;
}

/** Builds an EpgWindow: `ranges(i)` yields the [from, to) programme range for requested channel i. */
export function buildWindow(data: EpgData | undefined, rows: readonly number[], chOf: (row: number) => number,
  pick: (data: EpgData, c: number) => [number, number]): EpgWindow {
  const offsets = new Uint32Array(rows.length + 1);
  const idx: number[] = [];
  for (let k = 0; k < rows.length; k++) {
    offsets[k] = idx.length;
    if (!data) continue;
    const c = chOf(rows[k]!);
    if (c < 0) continue;
    const [a, b] = pick(data, c);
    for (let i = a; i < b; i++) idx.push(i);
  }
  offsets[rows.length] = idx.length;
  const start = new Uint32Array(idx.length), stop = new Uint32Array(idx.length), title = new Array<string>(idx.length);
  for (let k = 0; k < idx.length; k++) {
    const i = idx[k]!;
    start[k] = data!.start[i]!; stop[k] = data!.stop[i]!; title[k] = data!.titles[data!.title[i]!] ?? '';
  }
  return { ch: Uint32Array.from(rows), start, stop, title, offsets };
}

export const epgKey = (s: SourceId): string => `epg:${s}`;
export const epgDescKey = (s: SourceId): string => `epgd:${s}`;
export const EPG_INDEX_KEY = 'epg:#';
