// Home's rows: their order (the user's), the ones loaded this session and the first pages the catalog keeps on the
// device (Back to Home and the first frame show them at once; Search shows the trending titles from them while its field
// is empty), which rows mount their cards, the hero of a visit, and the short synopsis Home shows.
import type { Catalog, Row, Title } from '@monktv/catalog';
import { orderNames, type CustomRow } from '../../state/settings';

/** The user's own rows (Sport: today's games, those on the user's channels first), first in the default order; the
 *  catalog's follow. */
export const OWN_ROWS = ['continue', 'list', 'favs', 'sports'] as const;
/** The streaming services row, where the catalog has services. */
export const SERVICES_ROW = 'services';

/** Every built-in row id in the default order: the user's own, then the catalog's, with the services after its first
 *  three (the lead catalogs). */
export function builtInRows(catalog: Catalog): string[] {
  const rows = catalog.rows().map((r) => r.id);
  return [...OWN_ROWS, ...rows.slice(0, 3), ...(catalog.region ? [SERVICES_ROW] : []), ...rows.slice(3)];
}

interface HomeEntry {
  id: string;
  custom?: CustomRow;
}

/** Every row in the user's order: the saved order first, every other id after it in default order (built-ins, then
 *  custom rows in creation order), saved ids that no longer exist dropped. */
export function homeOrder(
  builtIns: readonly string[],
  custom: readonly CustomRow[],
  order: readonly string[] | undefined,
): HomeEntry[] {
  const mine = new Map(custom.map((c) => [c.id, c]));
  return orderNames(builtIns.concat(custom.map((c) => c.id)), order).map((id) => {
    const c = mine.get(id);
    return c ? { id, custom: c } : { id };
  });
}

/** The order to save once `id` (a new row) joins `ids` (every row as shown): right after the user's own rows. */
export function orderWith(ids: readonly string[], id: string): string[] {
  const out = ids.filter((x) => x !== id);
  let at = 0;
  out.forEach((x, i) => {
    if ((OWN_ROWS as readonly string[]).indexOf(x) >= 0) at = i + 1;
  });
  out.splice(at, 0, id);
  return out;
}

export interface RowData {
  titles: readonly Title[];
  page: number;
  done: boolean;
  failed?: boolean;
  /** Hide unavailable may have left titles out (state `shownList`); `asking`: some are still being asked. */
  trimmed?: boolean;
  asking?: boolean;
  /** The row that loaded it (`fromTheseRows`). */
  by?: Row;
}

/** A row's titles are all known: it ended, or Hide unavailable has the answers of every title it holds. */
export const rowSettled = (d: RowData): boolean => d.done || (!!d.trimmed && !d.asking);

type Rows = Readonly<Record<string, RowData>>;
export const loadedRows = new WeakMap<Catalog, Rows>();

/** The rows `keep` accepts: the same object when it accepts them all. */
function filterRows(rows: Rows, keep: (id: string) => boolean): Rows {
  const keys = Object.keys(rows);
  if (keys.every(keep)) return rows;
  const out: Record<string, RowData> = {};
  for (const k of keys) if (keep(k)) out[k] = rows[k]!;
  return out;
}

/** The loaded rows Home still holds (`ids`, those Hide unavailable leaves empty too): a list removed, an add-on gone or
 *  a row hidden leaves memory. */
export const onlyRows = (rows: Rows, ids: ReadonlySet<string>): Rows => filterRows(rows, (k) => ids.has(k));

/** The loaded rows without the failed ones: those load again. */
export const withoutFailed = (rows: Rows): Rows => filterRows(rows, (k) => !rows[k]!.failed);

/** The loaded rows without what another row of the same id loaded: an add-on replaced or updated keeps its rows' ids (and
 *  so their places), and its lists load again. */
export const fromTheseRows = (rows: Rows, addons: ReadonlyMap<string, Row>): Rows =>
  filterRows(rows, (k) => !addons.has(k) || rows[k]!.by === addons.get(k));

/** Loaded rows without the failed ones, plus the first pages the catalog has on this device, of its
 *  rows and of `extra` (the user's own rows). */
export function cachedRows(catalog: Catalog, extra: readonly Row[] = []): Rows {
  const out: Record<string, RowData> = { ...withoutFailed(loadedRows.get(catalog) ?? {}) };
  for (const row of catalog.rows().concat(extra)) {
    if (out[row.id]) continue;
    const titles = row.cached();
    if (titles) out[row.id] = { titles, page: 1, done: row.style === 'top10' };
  }
  return out;
}

interface Span {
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

/** The row the remote's first focus goes to: the first, in order, with cards (`items(i)`: undefined while row i loads)
 *  and drawn (`mounted`, when rows are windowed). -1 while a row before it still loads, so that the focus waits instead
 *  of landing on a later row first. */
export function firstRow(
  count: number,
  items: (i: number) => readonly unknown[] | undefined,
  mounted?: ReadonlySet<number>,
): number {
  for (let i = 0; i < count; i++) {
    const it = items(i);
    if (!it) return -1;
    if (it.length) return !mounted || mounted.has(i) ? i : -1;
  }
  return -1;
}

// ── The hero ──

/** The rows the hero comes from: Top 10 and trending ones, else the first two. */
export function heroRows(rows: readonly Row[]): Row[] {
  const ranked = rows.filter((r) => r.style === 'top10' || r.id.indexOf('trending') === 0);
  return ranked.length ? ranked : rows.slice(0, 2);
}

/** Hero candidates: ranked across rows (#1 of each, then #2 …), deduped by id, only titles with a backdrop. */
export function heroPool(rows: readonly (readonly Title[])[], size = 10): Title[] {
  const out: Title[] = [];
  const seen = new Set<string>();
  const n = rows.reduce((m, r) => Math.max(m, r.length), 0);
  for (let i = 0; i < n; i++)
    for (const r of rows) {
      const t = r[i];
      if (!t || !t.backdrop || seen.has(t.id)) continue;
      seen.add(t.id);
      out.push(t);
      if (out.length >= size) return out;
    }
  return out;
}

/** A random title of the pool that is not among `recent` (the last heroes shown); a recent one only when all are. With
 *  no history at all (the first start) the pool's first: the catalogue's #1. */
export function pickHero(
  pool: readonly Title[],
  recent: readonly string[],
  rnd: () => number = Math.random,
): Title | undefined {
  if (!pool.length) return undefined;
  if (!recent.length) return pool[0];
  const fresh = pool.filter((t) => recent.indexOf(t.id) < 0);
  const from = fresh.length ? fresh : pool;
  return from[Math.min(from.length - 1, Math.floor(rnd() * from.length))];
}

/** The pool turned so that the pick comes first, at most `max` pages (the phone hero's pager). */
export function heroPages(pool: readonly Title[], pick: Title, max = 6): Title[] {
  const at = pool.findIndex((t) => t.id === pick.id);
  const out = at < 0 ? [pick].concat(pool) : pool.slice(at).concat(pool.slice(0, at));
  return out.slice(0, max);
}

/** The hero pages of a visit (one app start), per catalog: picked once, so neither a re-render, Back nor a tab switch
 *  changes them. */
export const visitHeroes = new WeakMap<Catalog, Title[]>();

// ── Texts ──

/** A first sentence shorter than this takes the next one too. */
const SHORT = 40;
/** A dot after these does not end a sentence ("Dr.", "St.", "U.S.", an initial). */
const ABBR = /(?:\b(?:Dr|Mr|Mrs|Ms|Mt|St|Jr|Sr|Prof|Gen|Capt|Lt|Col|Sgt|vs)|\b[A-Z](?:\.[A-Z])*)\.$/;

/** A short synopsis: the first sentence (a very short one takes the next too), cut at a word with "…" past
 *  `max`. */
export function shortOverview(text: string, max = 180): string {
  const s = text.trim().replace(/\s+/g, ' ');
  const re = /[.!?…]+["'”’»)]*(?=\s|$)/g;
  let end = 0;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m[0][0] === '.' && ABBR.test(s.slice(0, m.index + 1))) continue;
    end = m.index + m[0].length;
    if (end >= SHORT) break;
  }
  const out = end ? s.slice(0, end) : s;
  if (out.length <= max) return out;
  const cut = out.lastIndexOf(' ', max - 1);
  return `${out.slice(0, cut > 0 ? cut : max - 1).replace(/[\s,;:.–—-]+$/, '')}…`;
}
