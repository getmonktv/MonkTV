// @monktv/catalog-store root entry (DESIGN §2.2, §2.5). The root never imports idb or expo-sqlite; backends live in
// ./memory, ./idb and ./sqlite.
export * from './types';
export { createCatalogStore } from './store';
export type { CatalogStoreOptions, CatalogStoreExt, StoreWriter, WriterOptions } from './store';
export { readHotDirect, sectionFromExport, openBackendWithFallback, resolvePrefixes, secretTableKey } from './hot';
export type { HotExport } from './hot';
export { SectionImpl } from './section';
export { KvTtlCache, DAY } from './cache';
export { USER_FORMAT, USER_MIGRATIONS, migrateUser, isWatchedProgress } from './user';
export type { PinCrypto, UserRecord } from './user';
export { splitUrl } from './pack';
export { comparableTitle } from './match';
export { canReuse as canReuseSearchToken, MAX_PER_SECTION } from './search';
export { COLS, CHUNK_ELEMS } from './columns';
