// @tuo/meta-core root entry (DESIGN §4). Skeleton (w0-scaffold): types are final, functions throw.
// Imports only source-core `names` at runtime; never a source or metadata plugin.
import type { DeviceClass, MovieDetail, SeriesDetail } from '@tuo/source-core';
import type { ImageRef, ImageSlot, MergePolicy, MetaQuery, MetaRecord, MetaView } from './types';

export * from './types';
/** The shared title cleaner lives in source-core (needed at ingest); meta-core re-exports it (DESIGN §1.1). */
export { cleanTitle } from '@tuo/source-core';

export function mergeMeta(provider: MovieDetail | SeriesDetail, records: readonly Partial<MetaRecord>[], policy: MergePolicy): MetaView {
  void provider; void records; void policy;
  throw new Error('not implemented: mergeMeta');
}

/** Match score 0-100 of a candidate against a query (DESIGN §4.2 step 4). */
export function scoreMatch(candidate: { title: string; year?: number }, query: MetaQuery): number {
  void candidate; void query;
  throw new Error('not implemented: scoreMatch');
}

/** Image URL for a slot and device class (DESIGN §4.5); never TMDB 'original'. */
export function imageUrl(ref: ImageRef | string, slot: ImageSlot, deviceClass: DeviceClass): string {
  void ref; void slot; void deviceClass;
  throw new Error('not implemented: imageUrl');
}
