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
/** Pages in a row that add nothing new before the grid stops and offers Load more: enough to get past a stretch of
 *  watched titles, few enough that a list of nothing but those does not page on alone. */
export const SCAN = 5;

/** What a grid that leaves titles out does next, now that it shows `shown`: load another page while it shows fewer than
 *  it wants, stop at the list's end or after a failed page, and pause for Load more after SCAN pages in a row that
 *  showed nothing new. `s` keeps the count between calls. */
export function scanStep(s: Scan, shown: number, list: Pick<ListData, 'done' | 'failed'>): 'load' | 'pause' | 'stop' {
  // Something new showed: the count of pages that added nothing starts again.
  if (shown > s.seen) Object.assign(s, { seen: shown, tries: 0 });
  const finished = shown >= s.need || list.done || !!list.failed;
  if (finished) return 'stop';
  if (s.tries < SCAN) {
    s.tries += 1;
    return 'load';
  }
  return 'pause';
}

/** Columns of at least `min` px in `area` px with `gap` between them, and the width that fills the area. */
export function gridFit(area: number, min: number, gap: number): { cols: number; cell: number } {
  const cols = Math.max(1, Math.floor((area + gap) / (min + gap)));
  return { cols, cell: Math.floor((area - gap * (cols - 1)) / cols) };
}

/** A grid row's height for cells `h` px tall: the ring's room, the cell, the space under it. */
export const gridRowH = (u: Ui, h: number): number => u.focusRoom + h + (u.stacked ? u.gap : u.px(28));

/** A poster grid across the screen after the rail (Movies / Series, Library, Search): its columns, their width, the
 *  poster's height and a row's (the ring's room, the poster, the space under it). */
export function posterGrid(u: Ui, rail: number) {
  const fit = gridFit(u.width - rail - u.gutter * 2, u.stacked ? u.poster.width : u.px(180), u.gap);
  const posterH = Math.round(fit.cell * 1.5);
  const rowH = gridRowH(u, posterH);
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

/** A page that did not load: the titles stay, and only Retry asks for that page again. */
export function failPage(old: ListData | undefined, page: number): ListData {
  return {
    titles: old ? old.titles : [],
    ...(old && old.ids ? { ids: old.ids } : {}),
    page: page - 1,
    done: false,
    failed: true,
  };
}

// ── Discover filters: one model for Search and the Movies / Series grid ──

/** What Discover lists: films, series, or anime (which TMDB serves as series). */
export type Kind = 'movie' | 'series' | 'anime';
export const KINDS: readonly Kind[] = ['movie', 'series', 'anime'];
export type Sort = 'popular' | 'rated' | 'newest';
export const SORTS: readonly Sort[] = ['popular', 'rated', 'newest'];

/** What the user picked in Discover. Unset fields filter nothing. */
export interface Filters {
  /** Absent: popularity, with the Sort chip unset. 'popular' picked by hand is a choice of its own. */
  sort?: Sort;
  /** TMDB genre ids in the kind's numbering (anime uses the films'). */
  genres: readonly number[];
  /** Titles with at least one of the genres, instead of all of them. */
  any?: boolean;
  /** Whole-point TMDB score bounds. */
  min?: number;
  max?: number;
  /** Fewest votes. */
  votes?: number;
  /** A decade by its first year, or OLDEST for the years before the decades offered. */
  decade?: number;
  /** One year of that decade. */
  year?: number;
  /** Films only: the highest age rating allowed, in the catalog country's scale. */
  cert?: string;
  /** ISO 639-1 original language. */
  lang?: string;
  /** Leave out what the user watched (films) or started (series). Applied to loaded pages, never to the query. */
  hide?: boolean;
}

/** The start and the reset of every filter. Shared, so frozen. */
export const NO_FILTERS: Filters = Object.freeze({ genres: Object.freeze([]) });

/** Whether the user chose anything, a sort included: Browse and Search then show one grid instead of their rows. The
 *  kind is not a filter, and "any genre" means nothing without genres. */
export const filtersSet = (f: Filters): boolean =>
  f.sort !== undefined || f.genres.length > 0 || CHOICES.some((k) => !!f[k]);
/** The filters that count as chosen whenever they hold a value. */
const CHOICES = ['min', 'max', 'votes', 'decade', 'year', 'cert', 'lang', 'hide'] as const;

/** The genres each kind offers, in the order they are shown. */
export const GENRES: Readonly<Record<Kind, readonly number[]>> = {
  movie: [28, 12, 16, 35, 80, 99, 18, 10751, 14, 36, 27, 10402, 9648, 10749, 878, 53, 10752, 37],
  series: [10759, 16, 35, 80, 99, 18, 10751, 10762, 9648, 10765, 10768, 37],
  anime: [28, 12, 35, 18, 14, 27, 10749, 878, 9648],
};

/** Anime is asked from TMDB as series. */
export const genreType = (k: Kind): MediaType => (k === 'movie' ? 'movie' : 'series');

// TMDB merges some film genres into one series genre (Action and Adventure, Fantasy and Science Fiction) and names War
// differently; Kids has no film genre, so Family stands in. Ids missing here are the same on both sides.
const TO_SERIES: Readonly<Record<number, number>> = { 28: 10759, 12: 10759, 14: 10765, 878: 10765, 10752: 10768 };
const TO_FILMS: Readonly<Record<number, number>> = { 10759: 28, 10765: 878, 10768: 10752, 10762: 10751 };

/** A genre id in the numbering `kind` keeps its filters in: anime's are films'. */
const genreFor = (id: number, kind: Kind): number => (kind === 'series' ? TO_SERIES : TO_FILMS)[id] ?? id;

/** The same filters for another kind, so switching keeps the choice: each genre in the new numbering, once, if that
 *  kind offers it; the age rating only for films, the one kind that has it. */
export function forKind(f: Filters, kind: Kind): Filters {
  const genres = [...new Set(f.genres.map((g) => genreFor(g, kind)))].filter((g) => GENRES[kind].includes(g));
  const out: Filters = { ...f, genres };
  if (kind !== 'movie') delete out.cert;
  return out;
}

/** Score choices, highest first. */
export const RATINGS: readonly number[] = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
/** Vote floors offered. */
export const VOTES: readonly number[] = [50, 100, 500, 1000];

/** The lowest score; a max below it moves up with it, so the range never comes out empty. */
export function withMin(f: Filters, min: number | undefined): Filters {
  return min && f.max && min > f.max ? { ...f, min, max: min } : { ...f, min };
}

/** The highest score; a min above it moves down with it. */
export function withMax(f: Filters, max: number | undefined): Filters {
  return max && f.min && max < f.min ? { ...f, max, min: max } : { ...f, max };
}

/** Original languages offered, in the order they are shown. */
export const LANGUAGES: readonly string[] = ['ja', 'ko', 'hi', 'zh', 'it', 'en', 'es', 'fr', 'de', 'pt'];

/** Each country's age ratings, mildest first. A country missing here gets no age-rating filter. */
export const CERTS: Readonly<Record<string, readonly string[]>> = {
  US: ['G', 'PG', 'PG-13', 'R', 'NC-17'],
  DE: ['0', '6', '12', '16', '18'],
  GB: ['U', 'PG', '12A', '15', '18'],
  FR: ['U', '10', '12', '16', '18'],
  NL: ['AL', '6', '9', '12', '16'],
  IT: ['T', '6+', '14+', '18+'],
};

/** The first year the year filter reaches; as a decade, it stands for every year before the decades offered. */
export const OLDEST = 1950;

const decadeOf = (year: number): number => year - (year % 10);

/** The decades offered, newest first: this one, the four before it, then the older years together. */
export function decades(year: number): number[] {
  const latest = decadeOf(year);
  return [0, 1, 2, 3, 4].map((back) => latest - back * 10).concat(OLDEST);
}

/** A decade's years, both ends included: the current one stops at this year, and the older years run up to the
 *  oldest decade offered. */
export function decadeYears(decade: number, year: number): { from: number; to: number } {
  if (decade === OLDEST) return { from: OLDEST, to: decadeOf(year) - 41 };
  return { from: decade, to: Math.min(decade + 9, year) };
}

/** A decade's years, newest first. */
export function yearsOf(decade: number, year: number): number[] {
  const { from, to } = decadeYears(decade, year);
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => to - i);
}

type DiscoverDef = Extract<RowDef, { kind: 'discover' }>;

/** The TMDB discover row the filters ask for; the catalog turns it into the query. Only titles already out; 50 votes
 *  at least unless the user set a floor, except Top rated, which keeps the catalog's own higher one. The age rating
 *  needs films and the country (`region`) whose scale it is in. Hide watched is not here: it filters loaded pages. */
export function filterDef(kind: Kind, f: Filters, region?: string): DiscoverDef {
  const sort = f.sort ?? 'popular';
  // Anime goes to TMDB as series, so its genres take the series' numbering; the user's ids are kept as they are.
  const genres = kind === 'anime' ? f.genres.map((g) => TO_SERIES[g] ?? g) : [...f.genres];
  const votes = f.votes ?? (sort === 'rated' ? undefined : 50);
  const years = f.decade ? decadeYears(f.decade, new Date().getFullYear()) : undefined;
  return {
    kind: 'discover',
    type: genreType(kind),
    sort,
    released: true,
    ...(genres.length ? { genres } : {}),
    ...(f.any && genres.length > 1 ? { anyGenre: true } : {}),
    ...(kind === 'anime' ? { anime: true } : {}),
    ...(f.min ? { rating: f.min } : {}),
    ...(f.max ? { maxRating: f.max } : {}),
    ...(votes ? { votes } : {}),
    // One year wins over its decade.
    ...(f.year ? { year: f.year } : years ? { years } : {}),
    ...(f.cert && kind === 'movie' && region ? { cert: { country: region, max: f.cert } } : {}),
    ...(f.lang ? { language: f.lang } : {}),
  };
}

/** The id a filtered list's pages are kept under. A first-screen row and the grid its View all opens get the same id,
 *  so the grid starts from the row's pages. It reads the values in a fixed order, so how the filters were built does
 *  not matter. Hide watched filters the same pages, and Popular picked by hand loads the same pages as no sort, so
 *  neither changes it. */
export const filterId = (kind: Kind, f: Filters): string => {
  const values = {
    sort: f.sort === 'popular' ? undefined : f.sort,
    genres: f.genres.join('.') || undefined,
    any: f.any || undefined,
    min: f.min,
    max: f.max,
    votes: f.votes,
    decade: f.decade,
    year: f.year,
    cert: f.cert,
    lang: f.lang,
  };
  const parts = Object.entries(values).flatMap(([k, v]) => (v === undefined ? [] : [`${k}=${v}`]));
  return `browse-${kind}-${parts.join(',')}`;
};

/** The filters of a View all grid, from its params: a row passes its sort and first genre. Anything else is not a
 *  filter, and a value it does not know is dropped. */
export function filtersOf(p: Readonly<Record<string, unknown>>): Filters {
  const f: Filters = { genres: typeof p.genre === 'number' && p.genre > 0 ? [p.genre] : [] };
  const sort = SORTS.find((s) => s === p.sort);
  if (sort) f.sort = sort;
  return f;
}

/** Search's Discover rows, in order. `days`: released in the last that many days. `skip`: the row starts that many
 *  pages in (Hidden gems: well rated, past the titles everyone already knows); the caller applies it. */
export const DISCOVER_ROWS = [
  { key: 'trending', sort: 'popular', votes: 50 },
  { key: 'year', sort: 'popular', votes: 20, days: 365 },
  { key: 'rated', sort: 'rated', votes: 1000 },
  { key: 'new', sort: 'popular', votes: 10, days: 90 },
  { key: 'gems', sort: 'rated', votes: 200, skip: 1 },
] as const;
export type DiscoverRowKey = (typeof DISCOVER_ROWS)[number]['key'];

/** One of Search's Discover rows for a kind: the same discover row a filter would ask for, with its own vote floor. */
export function discoverRowDef(kind: Kind, r: (typeof DISCOVER_ROWS)[number]): DiscoverDef {
  const def = filterDef(kind, { sort: r.sort, genres: [], votes: r.votes });
  return 'days' in r ? { ...def, days: r.days } : def;
}

// The first screen's genres: six broad ones, so the screen ends after a few rows. Series have Mystery in place of
// Thriller, which TMDB has no series genre for.
const FIRST_GENRES: Readonly<Record<MediaType, readonly number[]>> = {
  movie: [28, 35, 80, 18, 878, 53],
  series: [10759, 35, 80, 18, 10765, 9648],
};

/** A first-screen row: a catalog row by its id, or a discover filter. */
type RowSpec = { key: string; row: string } | { key: string; filters: Filters };

/** The first screen of Movies or Series on TMDB: four lists, then six genres. Films get new releases where series
 *  get what is on the air. */
export function rowSpecs(type: MediaType): RowSpec[] {
  return [
    { key: 'trending', row: `trending-${type}` },
    { key: 'popular', filters: NO_FILTERS },
    type === 'movie' ? { key: 'new', filters: { sort: 'newest', genres: [] } } : { key: 'airing', row: 'on-the-air' },
    { key: 'rated', filters: { sort: 'rated', genres: [] } },
    ...FIRST_GENRES[type].map((id) => ({ key: `genre-${id}`, filters: { genres: [id] } })),
  ];
}

/** What carries a tick and what Hide watched leaves out: films watched, series started. By title id, from
 *  the user's entries (an episode's entry names its series). `films`: films watched only (Home's and the Library's
 *  tick). */
export function watchedIds(
  entries: Readonly<Record<string, { title?: Title; watched?: boolean; position?: number }>>,
  films = false,
): string {
  const out: string[] = [];
  for (const k of Object.keys(entries)) {
    const e = entries[k]!;
    const t = e.title;
    if (!t) continue;
    if (t.type === 'movie' ? e.watched && k === t.id : !films && k !== t.id && (e.watched || e.position))
      out.push(t.id);
  }
  return out
    .sort()
    .filter((x, i, a) => x !== a[i - 1])
    .join(' ');
}
