// @tuo/catalog-store/idb: IndexedDB Backend over idb@8.0.4 (DESIGN §2.2, §5.7). Skeleton (w0-scaffold).
// idb is imported only by this entry, never by the root.
import type { Backend } from './types';

export function createIdbBackend(o?: { name?: string }): Promise<Backend> {
  void o;
  throw new Error('not implemented: createIdbBackend');
}
