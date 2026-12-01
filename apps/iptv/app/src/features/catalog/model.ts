// Pure grid model shared by Movies, Series and Home (DESIGN §2.2, §4.5, §5.5): index views over the SectionView,
// rows of N posters, image URLs and cell sizes per device class. No React, no I/O.
import { imageUrl } from '@monktv/meta-core';
import type { BuildTarget, DeviceClass, MediaKind, RowView, SectionView, SortKey, SourceId } from '../../contracts';
import { LIST_PROBE } from '../../listProbe';
import type { Ui } from '../../ui/theme';

/** Rail id of the synthetic "All" category (every representative of the section). */
export const ALL = -1;
/** Rail ids of the parental entries: the PIN for what is hidden, and "lock again" while it is open. */
export const LOCKED = -2, RELOCK = -3;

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
  let cache = viewCache.get(section);
  if (!cache) { cache = new Map(); viewCache.set(section, cache); }
  const key = `${cat}:${s}`;
  let v = cache.get(key);
  if (!v) {
    if (cat !== ALL && s === 'provider') v = section.reps(cat); // a new object at each call: cached for its identity
    else {
      const mark = repMark(section, cat);
      v = (cat === ALL ? section.order(s) : section.order(s, cat)).filter((i) => mark[i] === 1);
    }
    if (cache.size > MAX_VIEWS) cache.clear();
    cache.set(key, v);
  }
  return v;
}

/** LegendList data for a grid: one entry per row of `cols` posters, holding the row's start offset into the view. */
export function gridRows(viewLength: number, cols: number, typed = LIST_PROBE.gridData === 'typed'): readonly number[] {
  const n = Math.ceil(viewLength / Math.max(1, cols));
  const rows = new Uint32Array(n);
  for (let r = 0; r < n; r++) rows[r] = r * cols;
  // LegendList types `data` as an array; a Uint32Array behaves like one for indexing and length (w4 measures both).
  return typed ? (rows as unknown as readonly number[]) : Array.from(rows);
}

export interface CellSize {
  width: number; posterHeight: number; gap: number;
  /** Above and beside the posters: room for the focus ring and scale (the list clips its content). */
  pad: number;
  titleGap: number;
  /** The exact height of a row: pad, poster, the title line, the year line and the space below them. */
  rowHeight: number;
}

/** Widest small-screen poster, before the columns share the width left over. */
const STACKED_MIN = 98, STACKED_GAP = 11;

/** Poster cell geometry in layout pixels (2:3 posters; TOKENS §4: 6 of 210 beside the categories at 1920). */
export function cellSize(u: Pick<Ui, 'stacked' | 'width' | 'gutter' | 'px' | 'type'>): CellSize {
  const pad = u.stacked ? 4 : u.px(18), gap = u.stacked ? STACKED_GAP : u.px(24), titleGap = u.stacked ? 8 : u.px(14);
  let width = u.px(210);
  if (u.stacked) {
    const room = u.width - u.gutter * 2;
    const cols = Math.max(2, Math.floor((room + gap) / (STACKED_MIN + gap)));
    width = Math.floor((room - gap * (cols - 1)) / cols);
  }
  const posterHeight = Math.round(width * 1.5);
  const rowHeight = pad + posterHeight + titleGap + u.type.title.lineHeight + u.type.meta.lineHeight + (u.stacked ? 12 : u.px(9));
  return { width, posterHeight, gap, pad, titleGap, rowHeight };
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

/** "12.408" / "12,408". */
export function countText(n: number, locale: 'it' | 'en'): string {
  return String(n).replace(/\B(?=(\d{3})+$)/g, locale === 'it' ? '.' : ',');
}
