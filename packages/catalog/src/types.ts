// Public contract of @monktv/catalog: posters, lists and details from public catalogs. Knows nothing about sources.
// Entry point: createCatalog(options): Catalog. TMDB when a key is given (the user's, else the one bundled at build
// time), else Cinemeta. Requests go through platform.fetch and carry no credential except the TMDB key.

export type MediaType = 'movie' | 'series';

/** What a catalog request rejects with (an abort is an AbortError). `status`: the server's HTTP status, or 404 for an
 *  id or page the catalog does not know, 501 for what this provider or build cannot do. */
export class CatalogError extends Error {
  readonly status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'CatalogError';
    if (status) this.status = status;
  }
}

export interface Title {
  /** 'tmdb:movie:603', 'tmdb:tv:1399', or 'imdb:tt0133093' when only Cinemeta knows it. */
  id: string;
  type: MediaType;
  tmdb?: number;
  imdb?: string;
  name: string;
  originalName?: string;
  year?: number;
  /** The film's release or the series' first air date, as the list gave it ('YYYY-MM-DD'): a calendar day. */
  released?: string;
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
  /** TMDB's person id: their page (`Catalog.person`). Cinemeta knows only names. */
  id?: number;
  name: string;
  role?: string;
  photo?: string;
  /** The title's director (first in the cast): the app names the role. */
  director?: boolean;
}

/** A title in a person's credits: as whom they appear (a character), or that they directed it. */
export interface Credit extends Title {
  role?: string;
  director?: boolean;
}

/** A person a search found: one row of their best known titles. */
export interface PersonHit {
  id: number;
  name: string;
  knownFor: Title[];
}

/** A person's page (TMDB): who they are and what they made. */
export interface PersonDetail {
  id: number;
  name: string;
  photo?: string;
  /** In the catalog's language, else English. */
  biography?: string;
  /** ISO dates. */
  birthday?: string;
  deathday?: string;
  placeOfBirth?: string;
  /** What they are known for, as TMDB names it: 'Acting', 'Directing', 'Writing', 'Production'… */
  department?: string;
  /** For the words that change with it ('Attrice'). */
  female?: boolean;
  /** Their best known titles (at most 20, most voted first), as an actor, or behind the camera for someone
   *  known for that. */
  knownFor: Credit[];
  /** Every title they acted in or made, newest first (each once; talk shows and news, where they only appear, left
   *  out). */
  credits: Credit[];
}

/** Both `tmdb` and `imdb` are filled whenever the provider knows them. */
export interface TitleDetail extends Title {
  /** Other known titles, used to match sources by name: English, the original, then every translation TMDB has. */
  aka?: string[];
  /** Minutes. */
  runtime?: number;
  certification?: string;
  seasons?: Season[];
  /** The director first (when known), then the cast. */
  cast?: Person[];
  /** The saga a film belongs to (TMDB collection): its films come from `preview` of that TMDB page. */
  collection?: { id: number; name: string };
  /** More like this: TMDB's recommendations, else its similar titles. */
  similar?: Title[];
  /** Where it streams in the catalog's region (`region`), as JustWatch reports it through TMDB: subscriptions, then
   *  free, then with ads, best known first, at most 4. Absent when it streams nowhere there. */
  streams?: Option[];
  /** YouTube video ids of the title's trailers, best first (at most 3): in the catalog's language, then English.
   *  Played only through YouTube's embedded player (`@monktv/player` Trailer). */
  trailers?: string[];
}

/** A part of an episode or a film the user may skip, in seconds from the start of the file. */
export interface Segment {
  kind: 'intro' | 'recap' | 'credits';
  start: number;
  end: number;
}

/** What `findSegments` looks up: public catalog ids only, never a stream, a source or a credential. */
export interface SegmentQuery {
  type: MediaType;
  /** The IMDb id, or how to get it (called only when a database will use it). */
  imdb?: string | (() => Promise<string | undefined>);
  tmdb?: number;
  /** Series only. */
  season?: number;
  episode?: number;
}

export interface Row {
  id: string;
  /** A built-in row's English name, a fallback for an id the app does not name itself; genre and user rows keep the
   *  provider's name. */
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
  /** Whose credit the provider's terms ask the app to show: TMDB's (with JustWatch's, for where titles stream) or
   *  Cinemeta's. The app words it in its own language, in Settings. */
  readonly attribution: 'tmdb' | 'cinemeta';
  /** Resolves once the store was read (at once without a store). Rows answer `cached()` from then on. Never rejects. */
  ready(): Promise<void>;
  /** Rows for Home (no type) or for the Movies / Series screens. Synchronous: rows load lazily. */
  rows(type?: MediaType): Row[];
  /** One row per genre. */
  genreRows(type: MediaType, signal: AbortSignal): Promise<Row[]>;
  /** Accepts every id form either provider produces ('tmdb:movie:603', 'tmdb:tv:1399', 'imdb:tt0133093'). */
  title(id: string, signal: AbortSignal): Promise<TitleDetail>;
  /** The logo `title` would give this id (the same pick, at the same size), from TMDB's light images answer (a few KB,
   *  where a detail is 50-90 KB); undefined when it has none. Cached. */
  logo(id: string, signal: AbortSignal): Promise<string | undefined>;
  /** The title's IMDb score (0..10) from Cinemeta, by its IMDb id; undefined when IMDb has none. Only the
   *  catalog's ids are sent. Not cached here: the caller keeps the scores (the app keeps the last 300). */
  imdbRating(t: Title, signal: AbortSignal): Promise<number | undefined>;
  episodes(id: string, season: number, signal: AbortSignal): Promise<Episode[]>;
  /** What `title` answered for this id in the last 30 minutes (about the 30 most recent titles), without a request: a
   *  page Back returns to shows at once. Every caller shares it, so details are asked once. */
  knownTitle(id: string): TitleDetail | undefined;
  /** The same for `episodes`: the 30 most recent seasons. */
  knownEpisodes(id: string, season: number): Episode[] | undefined;
  /** The logo `logo` or `title` found for this id in the last 30 minutes (the 300 most recent), without a request. */
  knownLogo(id: string): string | undefined;
  /** A person by TMDB id (`Person.id`), in one request. Rejects with 404 on Cinemeta, which has no people. */
  person(id: number, signal: AbortSignal): Promise<PersonDetail>;
  /** Titles of one type when `type` is given, else of both. */
  search(query: string, signal: AbortSignal, type?: MediaType): Promise<Title[]>;
  /** People the same search found (the same request as `search` without a type): the 3 best known, each
   *  with the titles they are known for (most voted first; none for some: `person` has them). [] on Cinemeta. */
  searchPeople(query: string, signal: AbortSignal): Promise<PersonHit[]>;
  /** A row the user made. undefined: this provider cannot make it (Cinemeta: none; MDBList where browser rules
   *  apply). Synchronous; loads lazily, a page at a time; its first page is kept like the built-in rows, under `id`. */
  customRow(id: string, def: RowDef): Row | undefined;
  /** Whether rows of this kind work in this build: false for every kind on Cinemeta (TMDB pages and MDBList lists
   *  are TMDB titles); 'mdblist' false where `platform.webSecurity` (MDBList sends no CORS headers). */
  supports(kind: RowDef['kind']): boolean;
  /** The row form's check and preview (also a film's saga on its page): the page's own name in the catalog's language (a TMDB page: the list, the
   *  collection, the person, the company…) and its first page. Throws CatalogError (404: no such page, or a private
   *  list). Metadata requests with the catalog's own key: never a stream, never a key of the user's. */
  preview(def: RowDef, signal: AbortSignal): Promise<{ name?: string; titles: Title[] }>;
  /** The row form's choices, localized: genres of a type. [] when the provider has none. */
  genres(type: MediaType, signal: AbortSignal): Promise<Option[]>;
  /** The streaming services of the catalog's region, best known there first (at most 30). [] when the provider has
   *  none. */
  providers(type: MediaType, signal: AbortSignal): Promise<Option[]>;
  /** Home's Services row: the well-known subscription services (Netflix, Disney+, Prime Video…) that the
   *  region lists, best known there first, with their logos. [] when the provider has none. */
  services(signal: AbortSignal): Promise<Option[]>;
  /** Where streaming services are looked up ('IT'): the language's country, else the device's, else 'US'. undefined
   *  when the provider has no services (Cinemeta). */
  readonly region: string | undefined;
}

/** What a custom row shows. Public ids and codes only: never a credential or a source link. */
export type RowDef =
  | {
      kind: 'discover';
      type: MediaType;
      /** TMDB genre id. */
      genre?: number;
      /** Several TMDB genre ids (instead of `genre`): titles with every one, or (`anyGenre`) with at least one. */
      genres?: number[];
      anyGenre?: boolean;
      /** Series only: anime (TMDB's animation genre and its "anime" keyword). */
      anime?: boolean;
      /** Inclusive years; either end may be absent ("before 1980": { to: 1979 }). */
      years?: { from?: number; to?: number };
      /** One year exactly (instead of `years`). */
      year?: number;
      /** Released in the last `days` days. */
      days?: number;
      /** Only titles out by today. */
      released?: boolean;
      /** ISO 639-1 original language. */
      language?: string;
      /** TMDB watch provider id, with the region it was picked for. */
      provider?: { id: number; region: string };
      /** Lowest TMDB score (0..10). */
      rating?: number;
      /** Highest TMDB score. */
      maxRating?: number;
      /** Fewest votes (instead of the sort's own floor). */
      votes?: number;
      /** Films only: at most this age rating of that country ('IT', '14+'). */
      cert?: { country: string; max: string };
      sort: 'popular' | 'rated' | 'newest' | 'oldest';
    }
  | {
      kind: 'tmdb';
      /** Which TMDB page: themoviedb.org/<of>/<id>. */
      of: TmdbPage;
      id: number;
      /** A company's, keyword's, genre's or person's /movie or /tv: only that type. Absent: both (a list: its own
       *  mix; a network: series; a collection: films). */
      type?: MediaType;
    }
  | {
      kind: 'mdblist';
      /** 'user/slug' as in mdblist.com/lists/user/slug */
      path: string;
    };

/** TMDB pages a row can show: a user's list, a collection (a saga), a person's films and series, and what a company
 *  made, a network aired, a keyword or a genre has (most popular first). */
export type TmdbPage = 'list' | 'collection' | 'company' | 'network' | 'person' | 'keyword' | 'genre';

/** What a pasted link is (`parseListLink`): a row this app can make, or the list site it comes from when it cannot
 *  (TMDB or MDBList: a page that is not a list; IMDb and Letterboxd have no public API). Any other site: not a list
 *  link. */
export type ListLink =
  | { def: Exclude<RowDef, { kind: 'discover' }> }
  | { site: 'TMDB' | 'MDBList' | 'IMDb' | 'Letterboxd' };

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
