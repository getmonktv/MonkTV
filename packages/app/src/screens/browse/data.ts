// What Movies and Series load, shared by the first screen and the grid: the rows, their pages (kept per catalog, so
// Back shows them at once), the genres' names (TMDB) or genre rows (Cinemeta).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Catalog, MediaType, Option, Row as CatalogRow } from '@monktv/catalog';
import { addPage, failPage, filterDef, filterId, rowSpecs, type Filters, type ListData } from './model';

// Loaded pages and genres per catalog. Failed lists are not kept.
const listCache = new WeakMap<Catalog, Map<string, ListData>>();
const genreCache = new WeakMap<Catalog, Partial<Record<MediaType, Genres>>>();

function cacheOf(catalog: Catalog): Map<string, ListData> {
  let m = listCache.get(catalog);
  if (!m) {
    m = new Map();
    listCache.set(catalog, m);
  }
  return m;
}

/** A list's first page as the device keeps it: the rows show posters at once on a warm start. */
const fromStore = (r: CatalogRow): ListData | undefined => {
  const titles = r.cached();
  return titles ? { titles, page: 1, done: r.style === 'top10' } : undefined;
};

/** The pages of every list the screen asks for. `load(row, more)`: its first page, or (`more`) the next one. */
export function useLists(catalog: Catalog): {
  get(r: CatalogRow): ListData | undefined;
  load(r: CatalogRow, more: boolean): void;
  /** Forgets a list (one that failed loads again). */
  drop(id: string): void;
} {
  const [data, setData] = useState<{ catalog: Catalog; lists: ReadonlyMap<string, ListData> }>(() => ({
    catalog,
    lists: new Map(cacheOf(catalog)),
  }));
  const known = data.catalog === catalog ? data.lists : cacheOf(catalog);
  const knownNow = useRef(known);
  knownNow.current = known;
  const loading = useRef(new Map<string, AbortController>());
  useEffect(() => {
    const map = loading.current;
    return () => {
      map.forEach((c) => c.abort());
      map.clear();
    };
  }, [catalog]);
  const put = useCallback(
    (id: string, d: ListData | undefined) => {
      const cache = cacheOf(catalog);
      if (d && !d.failed) cache.set(id, d);
      else cache.delete(id);
      setData((s) => {
        const next = new Map(s.catalog === catalog ? s.lists : cache);
        if (d) next.set(id, d);
        else next.delete(id);
        return { catalog, lists: next };
      });
    },
    [catalog],
  );
  const get = useCallback((r: CatalogRow) => known.get(r.id) ?? fromStore(r), [known]);
  const load = useCallback(
    (r: CatalogRow, more: boolean) => {
      const cur = knownNow.current.get(r.id) ?? fromStore(r);
      if (loading.current.has(r.id) || (cur && (!more || cur.done))) return;
      const page = cur ? cur.page + 1 : 1;
      const ctl = new AbortController();
      loading.current.set(r.id, ctl);
      // What the new page joins: nothing for a first page (the store holds it once it loaded, and joining it to itself
      // would end the list), else the list as known.
      const before = (): ListData | undefined => (page > 1 ? (knownNow.current.get(r.id) ?? cur) : undefined);
      r.load(page, ctl.signal).then(
        (titles) => {
          if (ctl.signal.aborted) return;
          loading.current.delete(r.id);
          put(r.id, addPage(before(), titles, page, r.style === 'top10'));
        },
        () => {
          if (ctl.signal.aborted) return;
          loading.current.delete(r.id);
          put(r.id, failPage(before(), page));
        },
      );
    },
    [put],
  );
  const drop = useCallback((id: string) => put(id, undefined), [put]);
  // One object while nothing changed: the page's rows and their cards are built from it.
  return useMemo(() => ({ get, load, drop }), [get, load, drop]);
}

interface Genres {
  /** TMDB: the genres' names in the catalog's language. */
  names?: readonly Option[];
  /** Cinemeta: a row per genre. */
  rows?: readonly CatalogRow[];
}

/** The genres of a type, asked once per catalog: undefined until they answer ({} when they fail). */
export function useGenres(catalog: Catalog, type: MediaType): Genres | undefined {
  const [got, setGot] = useState(() => ({ catalog, type, genres: genreCache.get(catalog)?.[type] }));
  const genres = got.catalog === catalog && got.type === type ? got.genres : genreCache.get(catalog)?.[type];
  useEffect(() => {
    if (genreCache.get(catalog)?.[type]) return undefined;
    const ctl = new AbortController();
    const done = (g: Genres): void => {
      if (ctl.signal.aborted) return;
      genreCache.set(catalog, { ...genreCache.get(catalog), [type]: g });
      setGot({ catalog, type, genres: g });
    };
    const ask: Promise<Genres> = catalog.supports('discover')
      ? catalog.genres(type, ctl.signal).then((names) => ({ names }))
      : catalog.genreRows(type, ctl.signal).then((rows) => ({ rows }));
    // Without genres the other lists still work.
    ask.then(done, () => done({}));
    return () => ctl.abort();
  }, [catalog, type]);
  return genres;
}

/** A TMDB discover row of these filters (undefined on Cinemeta). */
export const discoverRow = (catalog: Catalog, type: MediaType, f: Filters): CatalogRow | undefined =>
  catalog.customRow(filterId(type, f), filterDef(type, f));

export interface PageRow {
  key: string;
  row: CatalogRow;
  /** TMDB genre of a genre row. */
  genre?: number;
  /** What View all opens: these filters, else the row itself. */
  filters?: Filters;
}

/** The first screen's rows: on TMDB `rowSpecs`, on Cinemeta its lists and its first six genres. */
export function pageRows(catalog: Catalog, type: MediaType, genres: Genres | undefined): PageRow[] {
  const builtIn = catalog.rows(type);
  if (!catalog.supports('discover'))
    return builtIn.concat((genres?.rows ?? []).slice(0, 6)).map((row) => ({ key: row.id, row }));
  const out: PageRow[] = [];
  for (const s of rowSpecs(type)) {
    const row = 'row' in s ? builtIn.find((r) => r.id === s.row) : discoverRow(catalog, type, s.filters);
    if (!row) continue;
    out.push({
      key: s.key,
      row,
      ...('filters' in s ? { filters: s.filters, ...(s.filters.genre ? { genre: s.filters.genre } : {}) } : {}),
    });
  }
  return out;
}

/** A catalog row of a type by id: its lists, then (Cinemeta) its genre rows. */
export const rowById = (
  catalog: Catalog,
  type: MediaType,
  genres: Genres | undefined,
  id: string,
): CatalogRow | undefined =>
  catalog
    .rows(type)
    .concat(genres?.rows ?? [])
    .find((r) => r.id === id);
