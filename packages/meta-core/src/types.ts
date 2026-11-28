// Contract types of @tuo/meta-core, transcribed from pkg-design/w3/DESIGN.md §4.3 and §2.3 (SubtitleProvider).
// `mergeMeta` is transcribed in src/index.ts. No DOM lib.
import type { AbortSignalLike, SubtitleInput } from '@tuo/player-core';
import type { CleanTitle, DeviceClass, HttpRouter, MovieDetail, SeriesDetail, SettingField } from '@tuo/source-core';

export type { CleanTitle, DeviceClass };

// ── §4.3 Contract ───────────────────────────────────────────────────────────

export type MetaField = 'title' | 'plot' | 'cast' | 'images' | 'logo' | 'ratings.imdb' | 'ratings.tmdb' | 'trailer' | 'episodes' | 'genres';
export type MetaId = `tmdb:movie:${number}` | `tmdb:tv:${number}` | `imdb:${string}`;
export interface MetaQuery { kind: 'movie' | 'series'; ids: { tmdb?: number; imdb?: string }; title: CleanTitle; year?: number; lang: string }
export interface MetaMatch { id: MetaId; score: number; via: 'provider-id' | 'external-id' | 'title-year' }
export interface ImageRef { host: 'tmdb' | 'metahub' | 'provider'; path: string }  // size chosen at render (§4.5)
export interface MetaRecord { id: MetaId; lang: string; title?: string; overview?: string; year?: number; runtimeMin?: number;
  genres?: string[]; cast?: { name: string; role?: string; photo?: ImageRef }[]; director?: string[]; poster?: ImageRef;
  backdrop?: ImageRef; logo?: ImageRef; ratings?: { imdb?: number; tmdb?: number }; trailerYt?: string; imdb?: string; tmdb?: number }
export interface MetaProvider {
  readonly id: string; readonly apiVersion: 1; readonly needsKey: boolean; readonly languages: 'any' | readonly string[];
  readonly provides: readonly MetaField[];
  lookup(q: MetaQuery, ctx: MetaContext): Promise<MetaMatch[]>;       // ids first, search last
  fetch(id: MetaId, want: readonly MetaField[], ctx: MetaContext): Promise<Partial<MetaRecord>>;
}
export interface MetaContext { http: HttpRouter; signal: AbortSignalLike; lang: string; deviceClass: DeviceClass; baseUrl?: string /* tests */ }
export interface MergePolicy { order: readonly ('provider' | string /* provider id */)[]; preferProviderPlotWhenLang: string }
export interface MetaView extends MetaRecord { sources: Partial<Record<MetaField, string>> /* which layer won each field */ }
export interface MetaProviderEntry { id: string; descriptor: { label: string; needsKey: boolean; settings: readonly SettingField[]; secrets: readonly string[] };
                                     load(): Promise<MetaProvider> }   // lazy, so a disabled provider costs no bytes

// ── §2.3 Subtitle providers (contract in @tuo/meta-core; first plugin later) ──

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

/** Image slots of the §4.5 table. */
export type ImageSlot = 'poster' | 'poster-focused' | 'backdrop' | 'cast' | 'still' | 'logo';
