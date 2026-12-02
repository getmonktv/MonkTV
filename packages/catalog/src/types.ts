// Public contract of @monktv/catalog: posters, lists and details from public catalogs. Knows nothing about sources.
// Entry point: createCatalog(options): Catalog. TMDB when a key is given (the user's, else the one bundled at build
// time), else Cinemeta. Requests go through platform.fetch and carry no credential except the TMDB key.

export type MediaType = 'movie' | 'series';

export interface Title {
  /** 'tmdb:movie:603', 'tmdb:tv:1399', or 'imdb:tt0133093' when only Cinemeta knows it. */
  id: string;
  type: MediaType;
  tmdb?: number;
  imdb?: string;
  name: string;
  originalName?: string;
  year?: number;
  poster?: string;
  backdrop?: string;
  overview?: string;
  /** 0..10. */
  rating?: number;
  genres?: string[];
}

export interface Season {
  number: number;
  name: string;
  episodeCount: number;
  poster?: string;
}

export interface Episode {
  season: number;
  episode: number;
  name: string;
  overview?: string;
  still?: string;
  /** ISO date. */
  airDate?: string;
  /** Minutes. */
  runtime?: number;
}

export interface Person {
  name: string;
  role?: string;
  photo?: string;
}

/** Both `tmdb` and `imdb` are filled whenever the provider knows them. */
export interface TitleDetail extends Title {
  logo?: string;
  /** Other known titles (e.g. English), used to match sources by name. */
  aka?: string[];
  /** Minutes. */
  runtime?: number;
  certification?: string;
  seasons?: Season[];
  cast?: Person[];
  similar?: Title[];
}

export interface Row {
  id: string;
  title: string;
  /** 'top10' shows rank numbers. */
  style?: 'poster' | 'top10';
  /** Pages start at 1. An empty array means the end. */
  load(page: number, signal: AbortSignal): Promise<Title[]>;
  /** The first page as this device last saw it (memory or the store, once `ready`), without a request; undefined
   *  when there is none or it is too old to show. Reading an old page starts its refresh in the background. */
  cached(): Title[] | undefined;
}

export interface Catalog {
  /** Attribution required by the provider's terms, in the catalog's language, shown in Settings. */
  readonly attribution: string;
  /** Resolves once the store was read (at once without a store). Rows answer `cached()` from then on. Never rejects. */
  ready(): Promise<void>;
  /** Rows for Home (no type) or for the Movies / Series screens. Synchronous: rows load lazily. */
  rows(type?: MediaType): Row[];
  /** One row per genre. */
  genreRows(type: MediaType, signal: AbortSignal): Promise<Row[]>;
  /** Accepts every id form either provider produces ('tmdb:movie:603', 'tmdb:tv:1399', 'imdb:tt0133093'). */
  title(id: string, signal: AbortSignal): Promise<TitleDetail>;
  episodes(id: string, season: number, signal: AbortSignal): Promise<Episode[]>;
  search(query: string, signal: AbortSignal): Promise<Title[]>;
}

/** Where the catalog keeps the first pages it loaded, between runs. One value; the catalog owns its format. */
export interface CatalogStore {
  /** The value last saved, or undefined. */
  load(): Promise<unknown>;
  /** Replaces the value. Fire and forget. */
  save(value: unknown): void;
}

export interface CatalogOptions {
  tmdbKey?: string;
  /** BCP 47, e.g. 'it-IT'. */
  language: string;
  /** Keeps first pages between runs. Absent: memory only (tests, a build without storage). */
  store?: CatalogStore;
}
