// What Movies and Series load, shared by the first screen and the grid: the rows, their pages (the recent lists kept
// per catalog, so Back shows them at once), the genres' names (TMDB) or genre rows (Cinemeta).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLatest } from '../../nav';
import { lru } from '../../platform';
import { perCatalog, shownList, useAvailable, useUser } from '../../state';
import type { Catalog, MediaType, Option, Row as CatalogRow, Title } from '@monktv/catalog';
import {
  addPage,
  failPage,
  filterDef,
  filterId,
  rowSpecs,
  scanStep,
  watchedIds,
  type Filters,
  type Kind,
  type ListData,
  type Scan,
} from './model';

/** Titles kept per catalog (about 1 KB each), newest list first: a screen of rows, or a grid paged about 100 deep. The
 *  newest list stays whole however deep, since it is the one shown or the one Back returns to; older lists go whole,
 *  and their first page still shows at once from the catalog's store. */
const KEPT_TITLES = 2000;

// Loaded pages and genres per catalog. Lists that failed before any title are not kept.
const cacheOf = perCatalog(() => lru<string, ListData>(KEPT_TITLES, { weigh: (d) => d.titles.length }));
const genresOf = perCatalog((): Partial<Record<MediaType, Genres>> => ({}));

/** A list's first page as the device keeps it: the rows show posters at once on a warm start. One object per kept page,
 *  so the list keeps its identity across renders (the grid's effects and `shownList`'s views key on it). */
const storeView = new WeakMap<readonly Title[], ListData>();
const fromStore = (r: CatalogRow): ListData | undefined => {
  const titles = r.cached();
  if (!titles) return undefined;
  let d = storeView.get(titles);
  if (!d) storeView.set(titles, (d = { titles, page: 1, done: r.style === 'top10' }));
  return d;
};

const NONE: ReadonlyMap<string, ListData> = new Map();

/** The pages of every list the screen asks for. `get`: a list as it shows, without what Hide unavailable leaves out
 *  (undefined while its titles are asked). `load(row, more)`: its first page, or (`more`) the next one. */
export function useRowPages(catalog: Catalog): {
  get(r: CatalogRow): ListData | undefined;
  load(r: CatalogRow, more: boolean): void;
  /** Asks again for the page that failed. */
  retry(r: CatalogRow): void;
} {
  // The kept lists live in the catalog's cache; this screen holds only the lists that failed before any title (their
  // Retry), and a new state object after each change, so it renders again.
  const [data, setData] = useState<{ catalog: Catalog; failed: ReadonlyMap<string, ListData> }>(() => ({
    catalog,
    failed: NONE,
  }));
  const failed = data.catalog === catalog ? data.failed : NONE;
  const failedNow = useLatest(failed);
  const known = useCallback(
    (id: string): ListData | undefined => failedNow.current.get(id) ?? cacheOf(catalog).get(id),
    [catalog],
  );
  const loading = useRef(new Map<string, AbortController>());
  useEffect(() => {
    const map = loading.current;
    return () => {
      map.forEach((c) => c.abort());
      map.clear();
      // An iPhone's tab bar keeps this page mounted: what failed loads again when it shows, as on a new visit.
      setData((s) => (s.failed.size ? { ...s, failed: NONE } : s));
    };
  }, [catalog]);
  const put = useCallback(
    (id: string, d: ListData) => {
      const cache = cacheOf(catalog);
      if (d.titles.length) cache.set(id, d);
      else cache.delete(id);
      setData((s) => {
        const next = new Map(s.catalog === catalog ? s.failed : NONE);
        if (d.titles.length) next.delete(id);
        else next.set(id, d);
        return { catalog, failed: next };
      });
    },
    [catalog],
  );
  const avail = useAvailable();
  const get = useCallback(
    (r: CatalogRow) => {
      const d = known(r.id) ?? fromStore(r);
      return d && shownList(d, avail);
    },
    [known, data, avail],
  );
  const load = useCallback(
    (r: CatalogRow, more: boolean, retry = false) => {
      const cur = known(r.id) ?? fromStore(r);
      if (loading.current.has(r.id) || (cur && (!more || cur.done || (cur.failed && !retry)))) return;
      const page = cur ? cur.page + 1 : 1;
      const ctl = new AbortController();
      loading.current.set(r.id, ctl);
      // What the new page joins: nothing for a first page (the store holds it once it loaded, and joining it to itself
      // would end the list), else the list as known.
      const before = (): ListData | undefined => (page > 1 || cur?.failed ? (known(r.id) ?? cur) : undefined);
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
    [known, put],
  );
  const retry = useCallback(
    (r: CatalogRow) => {
      load(r, true, true);
      // Nothing of it shows yet: it waits as a new list does, not as one that failed.
      setData((s) => {
        if (!s.failed.has(r.id)) return s;
        const next = new Map(s.failed);
        next.delete(r.id);
        return { ...s, failed: next };
      });
    },
    [load],
  );
  // One object while nothing changed: the page's rows and their cards are built from it.
  return useMemo(() => ({ get, load, retry }), [get, load, retry]);
}

interface Genres {
  /** TMDB: the genres' names in the catalog's language. */
  names?: readonly Option[];
  /** Cinemeta: a row per genre. */
  rows?: readonly CatalogRow[];
}

/** The genres of a type, asked once per catalog: undefined until they answer, {} when they fail (the other lists still
 *  work; the next page asks again, or `again` changing: a Retry). */
export function useGenres(catalog: Catalog, type: MediaType, again = 0): Genres | undefined {
  const [got, setGot] = useState(() => ({ catalog, type, genres: genresOf(catalog)[type] }));
  const genres = got.catalog === catalog && got.type === type ? got.genres : genresOf(catalog)[type];
  useEffect(() => {
    if (genresOf(catalog)[type]) return undefined;
    const ctl = new AbortController();
    const ask: Promise<Genres> = catalog.supports('discover')
      ? catalog.genres(type, ctl.signal).then((names) => ({ names }))
      : catalog.genreRows(type, ctl.signal).then((rows) => ({ rows }));
    ask.then(
      (g) => {
        if (ctl.signal.aborted) return;
        genresOf(catalog)[type] = g;
        setGot({ catalog, type, genres: g });
      },
      () => {
        if (!ctl.signal.aborted) setGot({ catalog, type, genres: {} });
      },
    );
    return () => ctl.abort();
  }, [catalog, type, again]);
  return genres;
}

/** A TMDB discover row of these filters (undefined on Cinemeta). */
export const discoverRow = (catalog: Catalog, kind: Kind, f: Filters): CatalogRow | undefined =>
  catalog.customRow(filterId(kind, f), filterDef(kind, f, catalog.region));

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
    const filters = 'filters' in s ? s.filters : undefined;
    out.push({ key: s.key, row, filters, genre: filters?.genres[0] });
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

/** The ids of the titles the user watched (films) or started (series; not with `films`): a set that changes only when
 *  they do. */
export function useWatched(films = false): ReadonlySet<string> {
  const key = useUser((s) => watchedIds(s.entries, films));
  return useMemo(() => new Set(key ? key.split(' ') : []), [key]);
}

/** A grid's list: its first page loads at once, the next ones near its end. Hide watched leaves out what `watched`
 *  holds, Hide unavailable what none of the sources has (`useRowPages`); while either is on, pages load until the grid
 *  shows enough (`scanStep`: something new for Hide watched; `fill`, a view's worth, for Hide unavailable)
 *  or the list ends, and pages that show nothing wait for Load more. `more`: what the end of the grid offers (Retry a
 *  failed page, Load more). `failed`: the first page did not load. */
export function useGridList(
  lists: ReturnType<typeof useRowPages>,
  row: CatalogRow | undefined,
  hide: boolean,
  watched: ReadonlySet<string>,
  fill: number,
): {
  titles: readonly Title[] | undefined;
  failed: boolean;
  more: 'retry' | 'more' | undefined;
  onEndReached(): void;
  onMore(): void;
} {
  const { load, retry } = lists;
  const list = row ? lists.get(row) : undefined;
  useEffect(() => {
    if (row && !list) load(row, false);
  }, [row, list, load]);
  const all = list?.titles;
  const titles = useMemo(() => (all && hide ? all.filter((x) => !watched.has(x.id)) : all), [all, hide, watched]);
  const trims = useAvailable().on;
  const filtering = hide || trims;
  const step = trims ? fill : 1;
  const scan = useRef<Scan>({ id: '', need: 0, seen: -1, tries: 0 });
  const [paused, setPaused] = useState('');
  useEffect(() => {
    // Titles still asked: their answers come first.
    if (!row || !list || !titles || !filtering || list.asking) return;
    const s = scan.current;
    if (s.id !== row.id) Object.assign(s, { id: row.id, need: step, seen: -1, tries: 0 });
    const next = scanStep(s, titles.length, list);
    if (next === 'pause') setPaused(row.id);
    else if (next === 'load') load(row, true);
  }, [row, list, titles, filtering, step, load]);
  const shown = titles ? titles.length : 0;
  const onEndReached = useCallback(() => {
    if (!row) return;
    const s = scan.current;
    if (s.id === row.id) s.need = Math.max(s.need, shown + step);
    load(row, true);
  }, [row, load, shown, step]);
  const onMore = useCallback(() => {
    if (!row) return;
    if (list?.failed) retry(row);
    else {
      const s = scan.current;
      s.tries = 0;
      if (s.id === row.id) s.need = Math.max(s.need, shown + step);
      setPaused('');
      load(row, true);
    }
  }, [row, list, retry, load, shown, step]);
  const failed = !!list?.failed && !list.titles.length;
  return {
    titles: failed ? [] : titles,
    failed,
    more: list?.failed ? 'retry' : filtering && row && paused === row.id && !list?.done ? 'more' : undefined,
    onEndReached,
    onMore,
  };
}
