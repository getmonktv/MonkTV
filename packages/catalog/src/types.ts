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
  /** The title's logo (art with its name). Providers fill it in details; snapshots keep it. */
  logo?: string;
}

export interface Season {
  number: number;
  /** '' when the provider has none: the app names it. */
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
  /** Other known titles, used to match sources by name: English, the original, then every translation TMDB has. */
  aka?: string[];
  /** Minutes. */
  runtime?: number;
  certification?: string;
  seasons?: Season[];
  cast?: Person[];
  similar?: Title[];
  /** YouTube video ids of the title's trailers, best first (at most 3): in the catalog's language, then English.
   *  Played only through YouTube's embedded player (`@monktv/player` Trailer). */
  trailers?: string[];
}

export interface Row {
  id: string;
  title: string;
  /** 'top10' shows rank numbers; 'wide' 16:9 cards (backdrops). */
  style?: 'poster' | 'top10' | 'wide';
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
  /** Titles of one type when `type` is given, else of both. */
  search(query: string, signal: AbortSignal, type?: MediaType): Promise<Title[]>;
  /** A row the user made. undefined: this provider cannot make it (Cinemeta: none; MDBList where browser rules
   *  apply). Synchronous; loads lazily, a page at a time; its first page is kept like the built-in rows, under `id`. */
  customRow(id: string, def: RowDef): Row | undefined;
  /** Whether rows of this kind work in this build: false for every kind on Cinemeta; 'mdblist' false where
   *  `platform.webSecurity` (MDBList sends no CORS headers). */
  supports(kind: RowDef['kind']): boolean;
  /** The row form's check and preview: the list's own name (TMDB list) and its first page. Throws CatalogError
   *  (404: no such list, or a private one). A metadata request: never a stream. */
  preview(def: RowDef, signal: AbortSignal): Promise<{ name?: string; titles: Title[] }>;
  /** The row form's choices, localized: genres of a type. [] when the provider has none. */
  genres(type: MediaType, signal: AbortSignal): Promise<Option[]>;
  /** The streaming services of the catalog's region, best known there first (at most 30). [] when the provider has
   *  none or there is no region. */
  providers(type: MediaType, signal: AbortSignal): Promise<Option[]>;
  /** The region custom rows filter streaming services by ('IT'), or undefined (no region in the language). */
  readonly region: string | undefined;
}

/** What a custom row shows. Public ids and codes only: never a credential or a source link. */
export type RowDef =
  | {
      kind: 'discover';
      type: MediaType;
      /** TMDB genre id. */
      genre?: number;
      /** Inclusive years; either end may be absent ("before 1980": { to: 1979 }). */
      years?: { from?: number; to?: number };
      /** ISO 639-1 original language. */
      language?: string;
      /** TMDB watch provider id, with the region it was picked for. */
      provider?: { id: number; region: string };
      sort: 'popular' | 'rated' | 'newest';
    }
  | { kind: 'tmdb-list'; id: number }
  | {
      kind: 'mdblist';
      /** 'user/slug' as in mdblist.com/lists/user/slug */
      path: string;
    };

/** A choice of the row form (a genre, a streaming service). */
export interface Option {
  id: number;
  name: string;
  logo?: string;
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
