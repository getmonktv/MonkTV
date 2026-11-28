// Pure grid model shared by Movies, Series and Home (DESIGN §2.2, §4.5, §5.5): index views over the SectionView,
// rows of N posters, image URLs and cell sizes per device class. No React, no I/O.
import { imageUrl } from '@tuo/meta-core';
import type { BuildTarget, DeviceClass, MediaKind, RowView, SectionView, SortKey, SourceId } from '../../contracts';
import { LIST_PROBE } from '../../listProbe';

/** Rail id of the synthetic "All" category (every representative of the section). */
export const ALL = -1;

/**
 * Knobs the perf harness measures (§5.5): a Uint32Array as LegendList `data` vs an Array copy, category swap as a keyed
 * remount vs a data change, recycleItems on/off. A view over the app-wide LIST_PROBE knobs (`?listprobe=`, set at start).
 */
export const GRID_OPTIONS: { typedData: boolean; swap: 'remount' | 'data'; recycleItems: boolean } = {
  get typedData() { return LIST_PROBE.gridData === 'typed'; },
  set typedData(v: boolean) { LIST_PROBE.gridData = v ? 'typed' : 'array'; },
  get swap() { return LIST_PROBE.swap; },
  set swap(v: 'remount' | 'data') { LIST_PROBE.swap = v; },
  get recycleItems() { return LIST_PROBE.recycle; },
  set recycleItems(v: boolean) { LIST_PROBE.recycle = v; },
};

/** Sorts offered for a section: 'name' only exists from gen x.1 (rev ≥ 1). */
export function sortsFor(section: Pick<SectionView, 'rev'>): readonly SortKey[] {
  return section.rev >= 1 ? ['provider', 'added', 'name', 'rating'] : ['provider', 'added', 'rating'];
}

/** Clamps a requested sort to what the section offers. */
export function validSort(section: Pick<SectionView, 'rev'>, sort: SortKey): SortKey {
  return sortsFor(section).indexOf(sort) >= 0 ? sort : 'provider';
}

// Per-section caches: views are recomputed only when the section object changes (a new generation).
const viewCache = new WeakMap<SectionView, Map<string, Uint32Array>>();
const repMarkCache = new WeakMap<SectionView, Map<number, Uint8Array>>();
const MAX_VIEWS = 24;

/** 1 for every row that is a representative of `cat` (ALL = of any category). */
function repMark(section: SectionView, cat: number): Uint8Array {
  let m = repMarkCache.get(section);
  if (!m) { m = new Map(); repMarkCache.set(section, m); }
  let mark = m.get(cat);
  if (!mark) {
    mark = new Uint8Array(section.count);
    if (cat === ALL) {
      for (let c = 0; c < section.categories.length; c++) {
        const r = section.reps(c);
        for (let k = 0; k < r.length; k++) mark[r[k]!] = 1;
      }
    } else {
      const r = section.reps(cat);
      for (let k = 0; k < r.length; k++) mark[r[k]!] = 1;
    }
    if (m.size > MAX_VIEWS) m.clear();
    m.set(cat, mark);
  }
  return mark;
}

/**
 * The grid's index view: one representative per version group (never the other members), in the requested order.
 * `provider` order within a category is `reps(cat)` itself; other orders are `order(sort, cat)` restricted to the reps.
 * O(rows of the category) once per (section, cat, sort), then cached.
 */
export function gridView(section: SectionView, cat: number, sort: SortKey): Uint32Array {
  const s = validSort(section, sort);
  if (cat !== ALL && s === 'provider') return section.reps(cat);
  let cache = viewCache.get(section);
  if (!cache) { cache = new Map(); viewCache.set(section, cache); }
  const key = `${cat}:${s}`;
  let v = cache.get(key);
  if (!v) {
    const mark = repMark(section, cat);
    const src = cat === ALL ? section.order(s) : section.order(s, cat);
    v = src.filter((i) => mark[i] === 1);
    if (cache.size > MAX_VIEWS) cache.clear();
    cache.set(key, v);
  }
  return v;
}

/** Number of representatives per rail entry (ALL first). */
export function railCounts(section: SectionView): number[] {
  const out = [gridView(section, ALL, 'provider').length];
  for (let c = 0; c < section.categories.length; c++) out.push(section.reps(c).length);
  return out;
}

/** LegendList data for a grid: one entry per row of `cols` posters, holding the row's start offset into the view. */
export function gridRows(viewLength: number, cols: number, typed = GRID_OPTIONS.typedData): readonly number[] {
  const n = Math.ceil(viewLength / Math.max(1, cols));
  const rows = new Uint32Array(n);
  for (let r = 0; r < n; r++) rows[r] = r * cols;
  // LegendList types `data` as an array; a Uint32Array behaves like one for indexing and length (w4 measures both).
  return typed ? (rows as unknown as readonly number[]) : Array.from(rows);
}

export interface CellSize { width: number; posterHeight: number; rowHeight: number; gap: number }

/** Poster cell geometry per device class, in layout pixels (2:3 posters). */
export function cellSize(deviceClass: DeviceClass): CellSize {
  switch (deviceClass) {
    case 'tv-low':
    case 'tv': return { width: 150, posterHeight: 225, rowHeight: 290, gap: 16 };
    case 'phone': return { width: 104, posterHeight: 156, rowHeight: 206, gap: 8 };
    case 'tablet': return { width: 132, posterHeight: 198, rowHeight: 252, gap: 12 };
    default: return { width: 160, posterHeight: 240, rowHeight: 304, gap: 16 };
  }
}

/** Columns that fit `width` layout pixels. */
export function columnsFor(width: number, cell: CellSize): number {
  return Math.max(1, Math.floor((width + cell.gap) / (cell.width + cell.gap)));
}

export const isTv = (target: Pick<BuildTarget, 'deviceClass'>) => target.deviceClass === 'tv' || target.deviceClass === 'tv-low';

/** Provider art sized for the grid slot (w185 on tv-low, §4.5); non-TMDB hosts are used as-is. */
export function posterUrl(icon: string | undefined, deviceClass: DeviceClass, slotWidth?: number, pixelRatio?: number): string | undefined {
  if (!icon) return undefined;
  return imageUrl(icon, 'poster', deviceClass, slotWidth ? { slotWidth, ...(pixelRatio ? { pixelRatio } : {}) } : undefined);
}

/**
 * A RowView built from the hot columns only (name, ext), for the grid's canPlay badge: the verdict depends on the
 * container, and fetching the cold row per visible cell would be one RPC per poster. The rid is not a hot column, so the
 * ref carries the row index; the detail screen uses the real row from data.row().
 */
export function hotRow(source: SourceId, kind: MediaKind, section: SectionView, i: number): RowView {
  const ext = section.ext[i] ?? 0;
  return { ref: { source, kind, rid: i }, name: section.name(i), ext, ...(kind === 'movie' ? { containerExt: ext } : {}) };
}

/** Two-letter initials for a placeholder tile. */
export function initials(name: string): string {
  const w = name.replace(/\(.*?\)|\[.*?\]/g, ' ').trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.charAt(0) ?? '') + (w[1]?.charAt(0) ?? '')).toUpperCase() || '?';
}
