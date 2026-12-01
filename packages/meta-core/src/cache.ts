// Cache keys, TTLs and LRU caps (DESIGN §4.4), plus the "failed, do not cache" marker plugins use for non-fatal errors.
import type { DeviceClass } from '@monktv/source-core';
import type { MetaId } from './types';

const H = 3_600_000;
/** Positive match results: 30 days. */
export const MATCH_TTL_MS = 30 * 24 * H;
/** Negative match results (no candidate accepted): 24 hours. */
export const MATCH_NEGATIVE_TTL_MS = 24 * H;
/** Metadata records `meta:{MetaId}:{lang}`: 7 days. */
export const RECORD_TTL_MS = 7 * 24 * H;
/** Provider detail (get_vod_info / get_series_info): 7 days. */
export const DETAIL_TTL_MS = 7 * 24 * H;
/** Cinemeta's documented `Cache-Control: max-age=10800`, used when a response carries none. */
export const CINEMETA_MAX_AGE_MS = 3 * H;

/** LRU entry caps of the persisted meta/details caches: TV classes 3k, phone/tablet/desktop 20k. */
export function metaCacheCap(deviceClass: DeviceClass): number {
  return deviceClass === 'tv' || deviceClass === 'tv-low' ? 3000 : 20000;
}

export const matchKey = (itemKey: string): string => `match:${itemKey}`;
export const recordKey = (id: MetaId, lang: string): string => `meta:${id}:${lang}`;
export const detailKey = (itemKey: string): string => `detail:${itemKey}`;

/** MetaId builders/parsers. */
export function tmdbId(kind: 'movie' | 'series', id: number): MetaId {
  return kind === 'movie' ? `tmdb:movie:${id}` : `tmdb:tv:${id}`;
}
export function parseMetaId(id: string): { space: 'tmdb'; kind: 'movie' | 'series'; tmdb: number } | { space: 'imdb'; imdb: string } | null {
  const m = /^tmdb:(movie|tv):(\d+)$/.exec(id);
  if (m) return { space: 'tmdb', kind: m[1] === 'movie' ? 'movie' : 'series', tmdb: Number(m[2]) };
  const i = /^imdb:(tt\d+)$/.exec(id);
  return i ? { space: 'imdb', imdb: i[1] as string } : null;
}

const failed = new WeakSet<object>();
/** Marks a non-fatal plugin result (`[]` or `{}`) as coming from an error: linkMeta and callers must not cache it. */
export function failedResult<T extends object>(v: T): T {
  failed.add(v);
  return v;
}
export function isFailedResult(v: unknown): boolean {
  return !!v && typeof v === 'object' && failed.has(v);
}
