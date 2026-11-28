// @tuo/catalog-store root entry (DESIGN §2.2, §2.5). Skeleton (w0-scaffold): types are final, functions throw.
// The root never imports idb or expo-sqlite; backends live in ./memory, ./idb (and ./sqlite later).
import type { DeviceClass } from '@tuo/source-core';
import type { Backend, CatalogStore } from './types';

export * from './types';

export interface CatalogStoreOptions { deviceClass: DeviceClass; now(): number }

export function createCatalogStore<MetaRec extends object = object>(backend: Backend, o: CatalogStoreOptions): CatalogStore<MetaRec> {
  void backend; void o;
  throw new Error('not implemented: createCatalogStore');
}
