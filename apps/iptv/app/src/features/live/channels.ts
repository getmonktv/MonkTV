// Channel list views for a rail entry, numbering modes and number lookup (DESIGN §5.3 Live row, §5.5).
// The list `data` is the SectionView index view itself; `listData` selects a Uint32Array or an Array.from copy (w4 measures both).
import { RowFlag } from '../../contracts';
import type { ItemKey, SectionView } from '../../contracts';
import { allowedOf } from '../../data/access';
import { perSection } from '../../data/section-memo';
import { indexOfKey } from './session';
import { sectionStats, type RailEntry } from './rail';

export type NumberingMode = 'provider' | 'group' | 'sequential';
export type ListDataMode = 'array' | 'typed';
export type ListData = readonly number[] | Uint32Array;

/** Row indexes of a rail entry (separators kept: they render as headers); rows behind the parental PIN are left out. */
export function entryIndexes(s: SectionView, e: RailEntry | undefined, keys?: { favorites: readonly ItemKey[]; history: readonly ItemKey[] }, blocked?: Uint8Array): Uint32Array {
  return allowedOf(rawIndexes(s, e, keys), blocked);
}

function rawIndexes(s: SectionView, e: RailEntry | undefined, keys?: { favorites: readonly ItemKey[]; history: readonly ItemKey[] }): Uint32Array {
  if (!e) return new Uint32Array(0);
  switch (e.kind) {
    case 'locked': case 'relock': return new Uint32Array(0);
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
      for (const k of list) { const i = indexOfKey(k, s); if (i !== undefined) idx.push(i); }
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

/** 1..n in provider (file) order, separators skipped, its reverse, and a provider-number → index map. Once per section. */
export const numbering = perSection((s) => {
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
  return { seq, bySeq: bySeq.subarray(0, n + 1), byNum };
});

/** Row index for a typed channel number under a numbering mode, or undefined. A blocked row has no number: another row
 *  with the same provider number answers for it. `list` (group mode) has no blocked rows. */
export function findByNumber(mode: NumberingMode, n: number, s: SectionView, list: ListData, blocked?: Uint8Array): number | undefined {
  if (!(n > 0)) return undefined;
  if (mode === 'provider') {
    const i = numbering(s).byNum.get(n);
    if (i === undefined || !blocked || !blocked[i]) return i;
    return s.order('provider').find((x) => s.num![x] === n && !blocked[x] && !(s.flags[x]! & RowFlag.separator));
  }
  if (mode === 'sequential') {
    const b = numbering(s).bySeq, i = n < b.length ? b[n] : undefined;
    return i !== undefined && blocked && blocked[i] ? undefined : i;
  }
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
