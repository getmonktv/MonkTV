// @monktv/meta-core root entry (DESIGN §4): metadata contract, match scoring, linking, merge policy, image sizing,
// priority dispatcher, cache keys/TTLs and the SubtitleProvider contract. Imports only source-core `names` at runtime;
// never a source or metadata plugin. No host globals are touched at import time.
export * from './types';
/** The shared title cleaner lives in source-core (needed at ingest); meta-core re-exports it (DESIGN §1.1). */
export { cleanTitle } from '@monktv/source-core';
export { scoreMatch, pickMatch, MATCH_ACCEPT, MATCH_LEAD } from './score';
export { linkMeta } from './link';
export type { LinkCaches, MatchCacheLike } from './link';
export { mergeMeta } from './merge';
export { imageUrl, imageWidth, TMDB_IMAGE_BASE, TMDB_POSTER_WIDTHS, TMDB_BACKDROP_WIDTHS } from './image';
export type { ImageSizeHints } from './image';
export { createPriorityDispatcher } from './dispatch';
export type { DispatcherOptions, PriorityDispatcher } from './dispatch';
export {
  MATCH_TTL_MS, MATCH_NEGATIVE_TTL_MS, RECORD_TTL_MS, DETAIL_TTL_MS, CINEMETA_MAX_AGE_MS, metaCacheCap, matchKey, recordKey, detailKey,
  tmdbId, parseMetaId, failedResult, isFailedResult,
} from './cache';
