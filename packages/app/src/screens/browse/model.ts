// Pure parts of Movies / Series: the first screen's rows, the grid's filters and their TMDB query, how many posters fit
// a row, and how a loaded page joins a list.
import type { MediaType, RowDef, Title } from '@monktv/catalog';

/** Pages a list may load (20 titles each). */
export const MAX_PAGES = 30;

export interface ListData {
  titles: readonly Title[];
  /** Last page loaded. */
  page: number;
  /** No more pages. */
  done: boolean;
  /** Page 1 did not load: choosing the list again loads it again. */
  failed?: boolean;
}

/** Columns of at least `min` px in `area` px with `gap` between them, and the width that fills the area. */
export function gridFit(area: number, min: number, gap: number): { cols: number; cell: number } {
  const cols = Math.max(1, Math.floor((area + gap) / (min + gap)));
  return { cols, cell: Math.floor((area - gap * (cols - 1)) / cols) };
}

/** `old` with page `page` added. Titles already in the list are skipped; a page with nothing new ends it. A ranked list
 *  (`single`) has one page. */
export function addPage(old: ListData | undefined, titles: readonly Title[], page: number, single: boolean): ListData {
  const seen = new Set(old ? old.titles.map((x) => x.id) : []);
  const add = titles.filter((x) => !seen.has(x.id) && (seen.add(x.id), true));
  return {
    titles: old && old.titles.length ? old.titles.concat(add) : add,
    page,
    done: single || !add.length || page >= MAX_PAGES,
  };
}

/** A page that did not load: a list with titles keeps them and stops; an empty one is marked failed. */
export function failPage(old: ListData | undefined, page: number): ListData {
  return old && old.titles.length ? { ...old, done: true } : { titles: [], page, done: true, failed: true };
}

// ── Discover: the grid's filters (as ARVIO's DiscoverFilterSpecs: genre, sort, years, minimum rating) ──

export type Sort = 'popular' | 'rated' | 'newest' | 'oldest';
export const SORTS: readonly Sort[] = ['popular', 'rated', 'newest', 'oldest'];
/** Minimum TMDB scores offered. */
export const RATINGS: readonly number[] = [5, 6, 7, 8];

export interface Filters {
  sort: Sort;
  /** TMDB genre id. */
  genre?: number;
  /** Inclusive years: a decade, its start alone for the current one, its end alone for "older". */
  from?: number;
  to?: number;
  /** Lowest TMDB score. */
  rating?: number;
}
export const DEFAULT_FILTERS: Filters = { sort: 'popular' };

export const isDefault = (f: Filters): boolean => f.sort === 'popular' && !f.genre && !f.from && !f.to && !f.rating;

/** The year ranges offered, newest first: the decade of `year` (from its start on), the five before it, and older. */
export function decades(year: number): { from?: number; to?: number }[] {
  const now = Math.floor(year / 10) * 10;
  const out: { from?: number; to?: number }[] = [{ from: now }];
  for (let d = now - 10; d >= now - 50; d -= 10) out.push({ from: d, to: d + 9 });
  out.push({ to: now - 51 });
  return out;
}

/** The filters as TMDB's discover row of `type`. */
export function filterDef(type: MediaType, f: Filters): Extract<RowDef, { kind: 'discover' }> {
  return {
    kind: 'discover',
    type,
    sort: f.sort,
    ...(f.genre ? { genre: f.genre } : {}),
    ...(f.from || f.to ? { years: { ...(f.from ? { from: f.from } : {}), ...(f.to ? { to: f.to } : {}) } } : {}),
    ...(f.rating ? { rating: f.rating } : {}),
  };
}

/** One id per type and filters: a row of the first screen and its grid share their kept first page. */
export const filterId = (type: MediaType, f: Filters): string =>
  `browse-${type}-${f.sort}-${f.genre ?? ''}-${f.from ?? ''}-${f.to ?? ''}-${f.rating ?? ''}`;

/** Filters read back from a nav entry's params (or saved state); anything unknown is left out. */
export function filtersOf(p: Readonly<Record<string, unknown>>): Filters {
  const n = (k: string): number | undefined =>
    typeof p[k] === 'number' && (p[k] as number) > 0 ? (p[k] as number) : undefined;
  const sort = SORTS.indexOf(p.sort as Sort) >= 0 ? (p.sort as Sort) : 'popular';
  const out: Filters = { sort };
  const genre = n('genre'),
    from = n('from'),
    to = n('to'),
    rating = n('rating');
  if (genre) out.genre = genre;
  if (from) out.from = from;
  if (to) out.to = to;
  if (rating) out.rating = rating;
  return out;
}

// ── The first screen's rows (as ARVIO's service page: what is hot, then a few genres) ──

/** TMDB genres of the genre rows: ARVIO's service page's first six (action, comedy, crime, drama, sci-fi, thriller;
 *  series have their own ids, and mystery for thriller). */
export const GENRE_ROWS: Readonly<Record<MediaType, readonly number[]>> = {
  movie: [28, 35, 80, 18, 878, 53],
  series: [10759, 35, 80, 18, 10765, 9648],
};

/** A row of the first screen: a catalog row (`row`: its id in `Catalog.rows`) or a discover filter. */
export type RowSpec = { key: string; row: string } | { key: string; filters: Filters };

/** The first screen's rows on TMDB: Trending, Popular, New releases (series: Airing), Top rated, six genres. */
export function rowSpecs(type: MediaType): RowSpec[] {
  return [
    { key: 'trending', row: `trending-${type}` },
    { key: 'popular', filters: { sort: 'popular' } },
    type === 'movie' ? { key: 'new', filters: { sort: 'newest' } } : { key: 'airing', row: 'on-the-air' },
    { key: 'rated', filters: { sort: 'rated' } },
    ...GENRE_ROWS[type].map((genre): RowSpec => ({ key: `genre-${genre}`, filters: { sort: 'popular', genre } })),
  ];
}
