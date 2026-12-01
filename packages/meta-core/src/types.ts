// Contract types of @monktv/meta-core, transcribed from docs/design/iptv-app.md §4.3 and §2.3 (SubtitleProvider).
// `mergeMeta` is transcribed in src/index.ts. No DOM lib.
import type { AbortSignalLike, SubtitleInput } from '@monktv/player-core';
import type { CleanTitle, DeviceClass, HttpRouter, MovieDetail, SeriesDetail, SettingField } from '@monktv/source-core';

export type { CleanTitle, DeviceClass };

// ── §4.3 Contract ───────────────────────────────────────────────────────────

export type MetaField = 'title' | 'plot' | 'cast' | 'images' | 'logo' | 'ratings.imdb' | 'ratings.tmdb' | 'trailer' | 'episodes' | 'genres';
export type MetaId = `tmdb:movie:${number}` | `tmdb:tv:${number}` | `imdb:${string}`;
export interface MetaQuery { kind: 'movie' | 'series'; ids: { tmdb?: number; imdb?: string }; title: CleanTitle; year?: number; lang: string }
export interface MetaMatch { id: MetaId; score: number; via: 'provider-id' | 'external-id' | 'title-year' }
export interface ImageRef { host: 'tmdb' | 'metahub' | 'provider'; path: string }  // size chosen at render (§4.5)
export interface MetaRecord { id: MetaId; lang: string; title?: string; overview?: string; year?: number; runtimeMin?: number;
  genres?: string[]; cast?: { name: string; role?: string; photo?: ImageRef }[]; director?: string[]; poster?: ImageRef;
  backdrop?: ImageRef; logo?: ImageRef; ratings?: { imdb?: number; tmdb?: number }; trailerYt?: string; imdb?: string; tmdb?: number;
  /** Additive (w2-meta): episode titles/stills of a series (Cinemeta `videos`). */
  episodes?: MetaEpisode[];
  /** Additive: how many seasons a series has. */
  seasons?: number;
  /** Additive: every known title (localized, original, other languages), used to match library items exactly. */
  titles?: string[] }

// ── Public catalogue (content is separate from the sources that can play it) ─

/** Public lists a provider can fill. Labels are honest: 'trending' (this week) and 'today' are not "most watched". 'digital' = recent digital
 *  releases, 'imdb' = popular on IMDb, 'watched' = a list whose author calls it the most watched of the week. */
export type ContentListId = 'trending' | 'today' | 'popular' | 'now' | 'top' | 'featured' | 'digital' | 'upcoming' | 'anime' | 'kdrama' | 'imdb' | 'watched';
export type ContentLists = Readonly<Record<'movie' | 'series', readonly ContentListId[]>>;
/** One title of a public list or search. */
export interface ContentCard { id: MetaId; kind: 'movie' | 'series'; title: string; originalTitle?: string; year?: number; overview?: string;
  poster?: ImageRef; backdrop?: ImageRef; rating?: number; tmdb?: number; imdb?: string }
/** Optional part of a MetaProvider. Failures are non-fatal: `[]` marked with failedResult. */
export interface MetaContent {
  readonly lists: ContentLists;
  list(kind: 'movie' | 'series', id: ContentListId, page: number, ctx: MetaContext): Promise<ContentCard[]>;
  search(kind: 'movie' | 'series', q: string, ctx: MetaContext): Promise<ContentCard[]>;
  /** The card of a TMDB id: `[]` when there is none to show. For the lists of a ListSource. */
  byTmdb?(kind: 'movie' | 'series', tmdb: number, ctx: MetaContext): Promise<ContentCard[]>;
}

/** A service that only says which titles are in a list, as TMDB ids in order. A provider with `byTmdb` supplies the cards. */
export interface ListSource {
  readonly id: string; readonly apiVersion: 1;
  /** Undefined on any failure: the caller stops asking for a while. */
  ids(kind: 'movie' | 'series', list: ContentListId, ctx: MetaContext): Promise<readonly number[] | undefined>;
}
/** Lazy registry entry. Only a build that can read the service has it (a browser needs its CORS permission). */
export interface ListSourceEntry { id: string; label: string; lists: ContentLists; load(): Promise<ListSource> }

export interface MetaProvider {
  readonly id: string; readonly apiVersion: 1; readonly needsKey: boolean; readonly languages: 'any' | readonly string[];
  readonly provides: readonly MetaField[];
  /** Additive (w2-meta): id spaces whose MetaIds this provider fetches directly (linkMeta step 1/2). */
  readonly ids?: readonly MetaIdSpace[];
  lookup(q: MetaQuery, ctx: MetaContext): Promise<MetaMatch[]>;       // ids first, search last
  fetch(id: MetaId, want: readonly MetaField[], ctx: MetaContext): Promise<Partial<MetaRecord>>;
  /** Additive: public lists and search. */
  readonly content?: MetaContent;
}
export interface MetaContext { http: HttpRouter; signal: AbortSignalLike; lang: string; deviceClass: DeviceClass; baseUrl?: string /* tests */;
  /** Additive (w2-meta): dispatcher lane of this call (default 'immediate'; 'background' uses the router's background lane). */
  priority?: DispatchLane;
  /** Additive (w2-meta): values of the entry's declared `secrets` (e.g. `{ apiKey }`), read from the secure store by the app. */
  secrets?: Readonly<Record<string, string>> }
export interface MergePolicy { order: readonly ('provider' | string /* provider id */)[]; preferProviderPlotWhenLang: string }
export interface MetaView extends MetaRecord { sources: Partial<Record<MetaField, string>> /* which layer won each field */ }
export interface MetaProviderEntry { id: string; descriptor: MetaProviderDescriptor;
                                     load(): Promise<MetaProvider> }   // lazy, so a disabled provider costs no bytes
/** `MetaProviderEntry.descriptor`; the optional fields are additive (w2-meta) and drive Settings/About (§4.1). */
export interface MetaProviderDescriptor { label: string; needsKey: boolean; settings: readonly SettingField[]; secrets: readonly string[];
  /** Notice the About and detail screens must show when this provider's data is displayed (TMDB terms). */
  attribution?: string;
  /** Off until the user accepts `disclosure` (Cinemeta, U8). */
  optIn?: boolean;
  disclosure?: string }

// ── §2.3 Subtitle providers (contract in @monktv/meta-core; first plugin later) ──

export interface SubtitleProvider { readonly id: string; readonly apiVersion: 1; readonly needsKey: boolean;
  readonly settings: readonly SettingField[]; readonly secrets: readonly string[];
  /** Id lookups only: no moviehash, which needs range reads of the provider stream = an extra connection. */
  search(q: { kind: 'movie' | 'series'; imdb?: string; tmdb?: number; season?: number; episode?: number; langs: readonly string[] },
         ctx: MetaContext): Promise<SubtitleHit[]>;
  fetch(hit: SubtitleHit, ctx: MetaContext): Promise<SubtitleInput>;   // prefer server-side VTT; SRT → §1.5 where needed
}
export interface SubtitleHit { id: string; lang: string; format: 'vtt' | 'srt' | 'ass'; label: string; hearingImpaired?: boolean; score?: number }

// ── Helper types (named by DESIGN, shapes chosen by w0-scaffold) ────────────

/** Lazy registry entry for a subtitle provider (AppPluginsUi.subtitles), same pattern as MetaProviderEntry. */
export interface SubtitleProviderEntry { id: string; descriptor: { label: string; needsKey: boolean; settings: readonly SettingField[]; secrets: readonly string[] };
                                         load(): Promise<SubtitleProvider> }

/** Provider detail as mergeMeta's first argument. */
export type ProviderDetail = MovieDetail | SeriesDetail;

/** Id spaces of MetaId (`tmdb:…`, `imdb:…`). */
export type MetaIdSpace = 'tmdb' | 'imdb';

/** One episode of a MetaRecord (season/episode numbers as the provider gives them). */
export interface MetaEpisode { season: number; ep: number; title?: string; plot?: string; airDate?: string; still?: ImageRef }

/** Request priority lanes of the metadata dispatcher (DESIGN §4.4, after ARVIO TmdbPriorityDispatcher). */
export type DispatchLane = 'immediate' | 'deferred' | 'background';

/** Image slots of the §4.5 table. */
export type ImageSlot = 'poster' | 'poster-focused' | 'backdrop' | 'cast' | 'still' | 'logo';
