// Home's rows: the ones loaded this session and the first pages the catalog keeps on the device (Back to Home and the
// first frame show them at once; Search shows the trending titles from them while its field is empty), and which rows
// mount their cards.
import type { Catalog, Title } from '@monktv/catalog';

export interface RowData {
  titles: Title[];
  page: number;
  done: boolean;
  failed?: boolean;
}

export const loadedRows = new WeakMap<Catalog, Readonly<Record<string, RowData>>>();

/** Loaded rows without the failed ones (those load again), plus the first pages the catalog has on this device. */
export function cachedRows(catalog: Catalog): Readonly<Record<string, RowData>> {
  const all = loadedRows.get(catalog) ?? {};
  const out: Record<string, RowData> = {};
  for (const k of Object.keys(all)) if (!all[k]!.failed) out[k] = all[k]!;
  for (const row of catalog.rows()) {
    if (out[row.id]) continue;
    const titles = row.cached();
    if (titles) out[row.id] = { titles, page: 1, done: row.style === 'top10' };
  }
  return out;
}

export interface Span {
  from: number;
  to: number;
}

/** How far past the view the walk to the next row that can take the focus goes. */
export const WALK = 2;

/**
 * Rows with cards: the rows in view; around the rested view, the rows a remote step needs next (two above, one below;
 * on touch one more below); the focused row's neighbours. A row that still loads cannot take the focus, so the next
 * ready row is mounted too, at most WALK rows past the edge (the old unbounded walk mounted, and loaded, the last row
 * at boot).
 */
export function mountedRows(
  ready: (i: number) => boolean,
  count: number,
  seen: Span,
  rested: Span,
  focusedAt: number,
  touch: boolean,
): Set<number> {
  const out = new Set<number>();
  const around = (from: number, to: number): void => {
    for (let i = from - 1; i <= to + 1; i++) if (i >= 0 && i < count) out.add(i);
    let up = from - 1,
      down = to + 1;
    while (up > Math.max(0, from - 1 - WALK) && !ready(up)) up--;
    while (down < Math.min(count - 1, to + 1 + WALK) && !ready(down)) down++;
    if (up >= 0) out.add(up);
    if (down < count) out.add(down);
  };
  for (let i = seen.from; i <= seen.to; i++) out.add(i);
  around(rested.from - 1, rested.to + (touch ? 1 : 0));
  if (focusedAt >= 0) around(focusedAt, focusedAt);
  return out;
}
