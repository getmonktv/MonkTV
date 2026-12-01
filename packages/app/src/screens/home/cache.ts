// The catalog rows Home has loaded, per catalog: Back to Home shows them at once, and Search shows the trending titles
// from them while its field is empty.
import type { Catalog, Title } from '@monktv/catalog';

export interface RowData {
  titles: Title[];
  page: number;
  done: boolean;
  failed?: boolean;
}

export const loadedRows = new WeakMap<Catalog, Readonly<Record<string, RowData>>>();

/** The loaded rows without the failed ones (those load again). */
export function cachedRows(catalog: Catalog): Readonly<Record<string, RowData>> {
  const all = loadedRows.get(catalog) ?? {};
  const out: Record<string, RowData> = {};
  for (const k of Object.keys(all)) if (!all[k]!.failed) out[k] = all[k]!;
  return out;
}
