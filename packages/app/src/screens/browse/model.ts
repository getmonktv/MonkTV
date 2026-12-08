// Pure parts of Movies / Series: the first screen's rows, the grid's filters and their TMDB query, how many posters fit
// a row, and how a loaded page joins a list.
import type { MediaType, RowDef, Title } from '@monktv/catalog';
import type { Ui } from '../../ui';

/** Pages a list may load (20 titles each): TMDB serves no discover page past 500. */
export const MAX_PAGES = 500;

export interface ListData {
  titles: readonly Title[];
  /** The ids of `titles`, grown in place by `addPage` (only a list's newest data is ever extended), so a page costs
   *  its own titles, not the whole list's. */
  ids?: Set<string>;
  /** Last page loaded. */
  page: number;
  /** No more pages. */
  done: boolean;
  /** The next page did not load: Retry asks for it again. */
  failed?: boolean;
  /** Hide unavailable may have left titles out (state `shownList`); `asking`: some are still being asked. */
  trimmed?: boolean;
  asking?: boolean;
}

/** A list with nothing to show: it ended empty, failed, or Hide unavailable left out all it holds. */
export const listGone = (d: ListData): boolean =>
  !d.titles.length && (d.done || !!d.failed || (!!d.trimmed && !d.asking));

/** Where a grid that leaves titles out (Hide watched, Hide unavailable) is in its paging: the titles it wants to show
 *  (`need`), the most it showed, and pages loaded since that grew. */
export interface Scan {
  id: string;
  need: number;
  seen: number;
  tries: number;
}
/** Pages in a row that add nothing to show before the grid waits for Load more (as ARVIO's Discover). */
export const SCAN = 5;

/** The next step of such a grid showing `shown` titles: the next page until it shows `need` (a view's worth, or more
 *  once its end was reached), none at the list's end or after a failed page, a pause (Load more) after SCAN pages in
 *  a row that showed nothing new. */
export function scanStep(s: Scan, shown: number, list: Pick<ListData, 'done' | 'failed'>): 'load' | 'pause' | 'stop' {
  if (shown > s.seen) {
    s.seen = shown;
    s.tries = 0;
  }
  if (shown >= s.need || list.done || list.failed) return 'stop';
  if (s.tries >= SCAN) return 'pause';
  s.tries++;
  return 'load';
}

/** Columns of at least `min` px in `area` px with `gap` between them, and the width that fills the area. */
export function gridFit(area: number, min: number, gap: number): { cols: number; cell: number } {
  const cols = Math.max(1, Math.floor((area + gap) / (min + gap)));
  return { cols, cell: Math.floor((area - gap * (cols - 1)) / cols) };
}

/** A poster grid across the screen after the rail (Movies / Series, Library, Search): its columns, their width, the
 *  poster's height and a row's (the ring's room, the poster, the space under it). */
export function posterGrid(u: Ui, rail: number) {
  const fit = gridFit(u.width - rail - u.gutter * 2, u.stacked ? u.poster.width : u.px(180), u.gap);
  const posterH = Math.round(fit.cell * 1.5);
  const rowH = u.ring + u.ringGap + u.lift + posterH + (u.stacked ? u.gap : u.px(28));
  /** Titles that fill the view and a row more: what a grid that leaves titles out pages for. */
  const fill = fit.cols * (Math.ceil(u.height / rowH) + 1);
  return { ...fit, posterH, rowH, fill };
}

/** `old` with page `page` added. Titles already in the list are skipped; a page with nothing new ends it. A ranked list
 *  (`single`) has one page. */
export function addPage(old: ListData | undefined, titles: readonly Title[], page: number, single: boolean): ListData {
  const ids = (old && old.ids) || new Set(old ? old.titles.map((x) => x.id) : []);
  const add = titles.filter((x) => !ids.has(x.id) && (ids.add(x.id), true));
  return {
    titles: old && old.titles.length ? old.titles.concat(add) : add,
    ids,
    page,
    done: single || !add.length || page >= MAX_PAGES,
  };
}

/** A page that did not load: the titles stay, and only Retry asks for that page again (as ARVIO). */
export function failPage(old: ListData | undefined, page: number): ListData {
  return {
    titles: old ? old.titles : [],
    ...(old && old.ids ? { ids: old.ids } : {}),
    page: page - 1,
    done: false,
    failed: true,
  };
}

// ── Discover filters (as ARVIO's DiscoverFilters): one model for Search and the Movies / Series grid ──

/** What Discover lists: films, series, or anime (series of TMDB's animation genre and "anime" keyword). */
export type Kind = 'movie' | 'series' | 'anime';
export const KINDS: readonly Kind[] = ['movie', 'series', 'anime'];
export type Sort = 'popular' | 'rated' | 'newest';
export const SORTS: readonly Sort[] = ['popular', 'rated', 'newest'];

export interface Filters {
  /** Unset: TMDB's popularity, and the chip reads "Sort". An explicit choice (Popular too) is a filter. */
  sort?: Sort;
  /** TMDB genre ids in the kind's numbering (anime: the films', as ARVIO). */
  genres: readonly number[];
  /** Titles with at least one of the genres (OR), instead of every one (AND). */
  any?: boolean;
  /** TMDB score range (whole points) and the fewest votes. */
  min?: number;
  max?: number;
  votes?: number;
  /** A decade by its first year (OLDEST: the years before the five decades offered). */
  decade?: number;
  /** One year of that decade. */
  year?: number;
  /** Films: at most this age rating of the catalog's country. */
  cert?: string;
  /** ISO 639-1 original language. */
  lang?: string;
  /** Titles the user watched (films) or started (series) are left out, after loading. */
  hide?: boolean;
}
export const NO_FILTERS: Filters = { genres: [] };

/** Whether any filter or sort is chosen (the kind is always set: it is not one). Browse and Search show their
 *  endless grid then, and their rows only when none is. */
export const filtersSet = (f: Filters): boolean =>
  !!f.sort || f.genres.length > 0 || !!(f.min || f.max || f.votes || f.decade || f.year || f.cert || f.lang || f.hide);

/** The genres offered per kind, in ARVIO's order (their names come from the catalog). */
export const GENRES: Readonly<Record<Kind, readonly number[]>> = {
  movie: [28, 12, 16, 35, 80, 99, 18, 10751, 14, 36, 27, 10402, 9648, 10749, 878, 53, 10752, 37],
  series: [10759, 16, 35, 80, 99, 18, 10751, 10762, 9648, 10765, 10768, 37],
  anime: [28, 12, 35, 18, 14, 27, 10749, 878, 9648],
};
/** TMDB's numbering of a kind's genres: anime asks TMDB for series. */
export const genreType = (k: Kind): MediaType => (k === 'movie' ? 'movie' : 'series');

/** A genre id in the numbering of `kind`: films and series name some genres differently (Action → Action & Adventure). */
function remapGenre(id: number, kind: Kind): number {
  const tv: Record<number, number> = { 28: 10759, 12: 10759, 14: 10765, 878: 10765, 10752: 10768 };
  const film: Record<number, number> = { 10759: 28, 10765: 878, 10768: 10752, 10762: 10751 };
  return (kind === 'series' ? tv[id] : film[id]) ?? id;
}

/** The filters for another kind: genres remapped (those without a counterpart dropped), age ratings only for films. */
export function forKind(f: Filters, kind: Kind): Filters {
  const genres: number[] = [];
  for (const g of f.genres) {
    const id = remapGenre(g, kind);
    if (GENRES[kind].indexOf(id) >= 0 && genres.indexOf(id) < 0) genres.push(id);
  }
  const out: Filters = { ...f, genres };
  if (kind !== 'movie') delete out.cert;
  return out;
}

export const RATINGS: readonly number[] = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
export const VOTES: readonly number[] = [50, 100, 500, 1000];
/** The lower end of the score; past the upper end it drags it along. */
export function withMin(f: Filters, min: number | undefined): Filters {
  const out = { ...f, min };
  if (min && f.max && min > f.max) out.max = min;
  return out;
}
export function withMax(f: Filters, max: number | undefined): Filters {
  const out = { ...f, max };
  if (max && f.min && max < f.min) out.min = max;
  return out;
}

/** Original languages offered: ARVIO's three, then the app's own languages and two big ones. */
export const LANGUAGES: readonly string[] = ['ja', 'ko', 'hi', 'it', 'en', 'es', 'fr'];

/** Age ratings by country (TMDB filters them for films only), mildest first; elsewhere the filter is off. */
export const CERTS: Readonly<Record<string, readonly string[]>> = {
  US: ['G', 'PG', 'PG-13', 'R', 'NC-17'],
  DE: ['0', '6', '12', '16', '18'],
  GB: ['U', 'PG', '12A', '15', '18'],
  FR: ['U', '10', '12', '16', '18'],
  NL: ['AL', '6', '9', '12', '16'],
  IT: ['T', '6+', '14+', '18+'],
};

/** The first year the year filter reaches. */
export const OLDEST = 1950;
/** The decades offered, newest first: five, then the years before them down to OLDEST (by first year). */
export function decades(year: number): number[] {
  const now = Math.floor(year / 10) * 10;
  return [now, now - 10, now - 20, now - 30, now - 40, OLDEST];
}
/** A decade's inclusive years (OLDEST: up to the oldest full decade offered). */
export const decadeYears = (decade: number, year: number): { from: number; to: number } =>
  decade === OLDEST
    ? { from: OLDEST, to: Math.floor(year / 10) * 10 - 41 }
    : { from: decade, to: Math.min(decade + 9, year) };
/** The years of a decade, newest first. */
export function yearsOf(decade: number, year: number): number[] {
  const r = decadeYears(decade, year);
  const out: number[] = [];
  for (let y = r.to; y >= r.from; y--) out.push(y);
  return out;
}

/** The filters as TMDB's discover row (as ARVIO's grid: only titles out by today, at least 50 votes unless chosen;
 *  Top rated keeps the catalog's higher floor). `region`: the catalog's country, for age ratings. */
export function filterDef(kind: Kind, f: Filters, region?: string): Extract<RowDef, { kind: 'discover' }> {
  const def: Extract<RowDef, { kind: 'discover' }> = {
    kind: 'discover',
    type: genreType(kind),
    sort: f.sort ?? 'popular',
    released: true,
  };
  const genres = kind === 'anime' ? f.genres.map((g) => remapGenre(g, 'series')) : f.genres.slice();
  if (genres.length) def.genres = genres;
  if (genres.length > 1 && f.any) def.anyGenre = true;
  if (kind === 'anime') def.anime = true;
  if (f.min) def.rating = f.min;
  if (f.max) def.maxRating = f.max;
  const votes = f.votes ?? (f.sort === 'rated' ? undefined : 50);
  if (votes) def.votes = votes;
  if (f.year) def.year = f.year;
  else if (f.decade) def.years = decadeYears(f.decade, new Date().getFullYear());
  if (f.cert && kind === 'movie' && region) def.cert = { country: region, max: f.cert };
  if (f.lang) def.language = f.lang;
  return def;
}

/** One id per kind and filters: a row of the first screen and its grid share their kept first page. Hide watched
 *  filters after loading: the same pages. */
export const filterId = (kind: Kind, f: Filters): string => {
  const x: Filters = { ...f };
  delete x.hide;
  // Popular chosen asks for the same pages as no sort.
  if (x.sort === 'popular') delete x.sort;
  return `browse-${kind}-${JSON.stringify(x)}`;
};

/** Filters read back from a nav entry's params (a row's View all: its sort and genre); anything unknown is left out. */
export function filtersOf(p: Readonly<Record<string, unknown>>): Filters {
  const g = typeof p.genre === 'number' && p.genre > 0 ? p.genre : 0;
  const out: Filters = { genres: g ? [g] : [] };
  if (SORTS.indexOf(p.sort as Sort) >= 0) out.sort = p.sort as Sort;
  return out;
}

/** Search's Discover rows while no filter is set (as ARVIO): sort, vote floor, how recent; Hidden gems is page 2. */
export const DISCOVER_ROWS = [
  { key: 'trending', sort: 'popular', votes: 50 },
  { key: 'year', sort: 'popular', votes: 20, days: 365 },
  { key: 'rated', sort: 'rated', votes: 1000 },
  { key: 'new', sort: 'popular', votes: 10, days: 90 },
  { key: 'gems', sort: 'rated', votes: 200, skip: 1 },
] as const;
export type DiscoverRowKey = (typeof DISCOVER_ROWS)[number]['key'];

export function discoverRowDef(kind: Kind, r: (typeof DISCOVER_ROWS)[number]): Extract<RowDef, { kind: 'discover' }> {
  return {
    ...filterDef(kind, { sort: r.sort, genres: [], votes: r.votes }),
    ...('days' in r ? { days: r.days } : {}),
  };
}

// ── The first screen's rows (as ARVIO's service page: what is hot, then a few genres) ──

/** TMDB genres of the genre rows: ARVIO's service page's first six (action, comedy, crime, drama, sci-fi, thriller;
 *  series have their own ids, and mystery for thriller). */
const GENRE_ROWS: Readonly<Record<MediaType, readonly number[]>> = {
  movie: [28, 35, 80, 18, 878, 53],
  series: [10759, 35, 80, 18, 10765, 9648],
};

/** A row of the first screen: a catalog row (`row`: its id in `Catalog.rows`) or a discover filter. */
type RowSpec = { key: string; row: string } | { key: string; filters: Filters };

/** The first screen's rows on TMDB: Trending, Popular, New releases (series: Airing), Top rated, six genres. */
export function rowSpecs(type: MediaType): RowSpec[] {
  return [
    { key: 'trending', row: `trending-${type}` },
    { key: 'popular', filters: NO_FILTERS },
    type === 'movie' ? { key: 'new', filters: { sort: 'newest', genres: [] } } : { key: 'airing', row: 'on-the-air' },
    { key: 'rated', filters: { sort: 'rated', genres: [] } },
    ...GENRE_ROWS[type].map((genre): RowSpec => ({
      key: `genre-${genre}`,
      filters: { genres: [genre] },
    })),
  ];
}

/** What carries a tick and what Hide watched leaves out (as ARVIO): films watched, series started. By title id, from
 *  the user's entries (an episode's entry names its series). */
export function watchedIds(
  entries: Readonly<Record<string, { title?: Title; watched?: boolean; position?: number }>>,
): string {
  const out: string[] = [];
  for (const k of Object.keys(entries)) {
    const e = entries[k]!;
    const t = e.title;
    if (!t) continue;
    if (t.type === 'movie' ? e.watched && k === t.id : k !== t.id && (e.watched || e.position)) out.push(t.id);
  }
  return out
    .sort()
    .filter((x, i, a) => x !== a[i - 1])
    .join(' ');
}
