// Channel list views for a rail entry, numbering modes and number lookup (DESIGN §5.3 Live row, §5.5).
// The list `data` is the SectionView index view itself; `listData` selects a Uint32Array or an Array.from copy (w4 measures both).
import { RowFlag } from '../../contracts';
import type { DataClient, ItemKey, SectionView, SourceId } from '../../contracts';
import { indexOfKey, rememberKey, resolveRow } from './session';
import { liveKeyPrefix, sectionStats, type RailEntry } from './rail';

export type NumberingMode = 'provider' | 'group' | 'sequential';
export type ListDataMode = 'array' | 'typed';
export type ListData = readonly number[] | Uint32Array;

/** Row indexes of a rail entry (separators kept: they render as headers); rows behind the parental PIN are left out. */
export function entryIndexes(s: SectionView, e: RailEntry | undefined, keys?: { favorites: readonly ItemKey[]; history: readonly ItemKey[] }, blocked?: Uint8Array): Uint32Array {
  const all = rawIndexes(s, e, keys);
  if (!blocked) return all;
  let n = 0;
  for (let k = 0; k < all.length; k++) if (!blocked[all[k]!]) n++;
  if (n === all.length) return all;
  const out = new Uint32Array(n);
  for (let k = 0, p = 0; k < all.length; k++) if (!blocked[all[k]!]) out[p++] = all[k]!;
  return out;
}

function rawIndexes(s: SectionView, e: RailEntry | undefined, keys?: { favorites: readonly ItemKey[]; history: readonly ItemKey[] }): Uint32Array {
  if (!e) return new Uint32Array(0);
  switch (e.kind) {
    case 'locked': return new Uint32Array(0);
    case 'all': return s.order('provider');
    case 'group': return s.members(e.cat);
    case 'catchup': return sectionStats(s).archive;
    case 'run': {
      const parts = e.cats.map((c) => s.members(c));
      const out = new Uint32Array(parts.reduce((n, p) => n + p.length, 0));
      let o = 0;
      for (const p of parts) { out.set(p, o); o += p.length; }
      return out;
    }
    case 'favorites':
    case 'history': {
      const list = (e.kind === 'favorites' ? keys?.favorites : keys?.history) ?? [];
      const idx: number[] = [];
      for (const k of list) { const i = indexOfKey(k); if (i !== undefined && i < s.count) idx.push(i); }
      return Uint32Array.from(idx);
    }
  }
}

/** The list `data` prop: the typed view itself or a plain array copy. */
export function toListData(u: Uint32Array, mode: ListDataMode): ListData {
  return mode === 'typed' ? u : Array.from(u);
}

/** Per-position numbers of a list in 'group' mode (separators get 0); O(list) once per list build. */
export function groupNumbers(s: SectionView, list: ListData): Uint32Array {
  const out = new Uint32Array(list.length);
  for (let p = 0, n = 0; p < list.length; p++) if (!(s.flags[list[p]!]! & RowFlag.separator)) out[p] = ++n;
  return out;
}

/** Channel number shown for row `list[pos]`; O(1) (`groupNums` from groupNumbers() in 'group' mode). */
export function channelNumber(mode: NumberingMode, s: SectionView, list: ListData, pos: number, groupNums?: Uint32Array): number | undefined {
  const i = list[pos]!;
  if (s.flags[i]! & RowFlag.separator) return undefined;
  const n = mode === 'provider' ? s.num?.[i] : mode === 'sequential' ? numbering(s).seq[i] : groupNums?.[pos];
  return n ? n : undefined;
}

const seqCache = new WeakMap<SectionView, { rev: number; seq: Uint32Array; bySeq: Uint32Array; byNum: Map<number, number> }>();
/** 1..n in provider (file) order, separators skipped, its reverse, and a provider-number → index map. Once per revision. */
export function numbering(s: SectionView): { seq: Uint32Array; bySeq: Uint32Array; byNum: Map<number, number> } {
  const hit = seqCache.get(s);
  if (hit && hit.rev === s.rev) return hit;
  const seq = new Uint32Array(s.count);
  const bySeq = new Uint32Array(s.count + 1);
  const byNum = new Map<number, number>();
  const order = s.order('provider');
  let n = 0;
  for (let k = 0; k < order.length; k++) {
    const i = order[k]!;
    if (s.flags[i]! & RowFlag.separator) continue;
    seq[i] = ++n;
    bySeq[n] = i;
    const pn = s.num?.[i];
    if (pn && !byNum.has(pn)) byNum.set(pn, i);
  }
  const v = { rev: s.rev, seq, bySeq: bySeq.subarray(0, n + 1), byNum };
  seqCache.set(s, v);
  return v;
}

/** Row index for a typed channel number under a numbering mode, or undefined. */
export function findByNumber(mode: NumberingMode, n: number, s: SectionView, list: ListData): number | undefined {
  if (!(n > 0)) return undefined;
  if (mode === 'provider') return numbering(s).byNum.get(n);
  if (mode === 'sequential') { const b = numbering(s).bySeq; return n < b.length ? b[n] : undefined; }
  let k = 0;
  for (let p = 0; p < list.length; p++) {
    const i = list[p]!;
    if (s.flags[i]! & RowFlag.separator) continue;
    if (++k === n) return i;
  }
  return undefined;
}

/** Initials placeholder for a logo ("IT: Rai 1" → "R1"). */
export function initials(name: string): string {
  const core = name.replace(/^\s*[A-Za-z]{2,5}\s*[:|]\s*/, '');
  const words = core.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  return words.slice(0, 2).map((w) => w.replace(/[^\p{L}\p{N}]/gu, '').charAt(0)).join('').toUpperCase() || '·';
}

/** Non-separator neighbour of list position `pos` in direction `d`, or -1. */
export function stepChannel(s: SectionView, list: ListData, pos: number, d: 1 | -1): number {
  for (let p = pos + d; p >= 0 && p < list.length; p += d) if (!(s.flags[list[p]!]! & RowFlag.separator)) return p;
  return -1;
}

/**
 * Favorites/History keys whose index this session has not learnt yet: resolved by a bounded background scan of
 * data.row in chunks (SectionView has no rid column, §5.18). Stops as soon as every key is found.
 */
export async function learnKeys(data: DataClient, source: SourceId, s: SectionView, keys: readonly ItemKey[], signal: { aborted: boolean }, chunk = 128): Promise<boolean> {
  const p = liveKeyPrefix(source);
  const missing = new Set(keys.filter((k) => k.startsWith(p) && indexOfKey(k) === undefined));
  if (!missing.size) return false;
  // Clients with a rid lookup (the worker's rid → index map) answer each key directly; otherwise scan rows in chunks.
  const lookup = (data as DataClient & { indexOf?: (ref: { source: SourceId; kind: 'live'; rid: string }) => number | Promise<number> }).indexOf;
  if (typeof lookup === 'function') {
    await Promise.all(Array.from(missing).map(async (k) => {
      const i = await lookup.call(data, { source, kind: 'live', rid: k.slice(p.length) });
      if (i >= 0 && i < s.count) rememberKey(k, i);
    }));
    return true;
  }
  for (let start = 0; start < s.count && missing.size && !signal.aborted; start += chunk) {
    const idx: number[] = [];
    for (let i = start; i < Math.min(s.count, start + chunk); i++) if (!(s.flags[i]! & RowFlag.separator)) idx.push(i);
    const rows = await Promise.all(idx.map((i) => resolveRow(data, source, i)));
    for (const r of rows) missing.delete(`${source}|live|${String(r.ref.rid)}` as ItemKey);
  }
  return true;
}
