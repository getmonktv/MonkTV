// @tuo/catalog-store/idb: IndexedDB Backend over idb@8.0.4 (DESIGN §2.2, §5.7). DB 'tuo-catalog' v1 with the stores
// chunks, manifests, cache, user, secrets. idb is imported only by this entry, never by the root. idb opens through
// the global `indexedDB` (tests in Node load `fake-indexeddb/auto`, its documented setup).
import { openDB, type IDBPDatabase } from 'idb';
import { StoreError, type Backend, type Manifest } from './types';

export const IDB_NAME = 'tuo-catalog';
export const IDB_VERSION = 1;
const STORES = ['chunks', 'manifests', 'cache', 'user', 'secrets'] as const;

function refs(m: Manifest): string[] {
  const out: string[] = [];
  for (const s of Object.values(m.sections)) if (s) for (const keys of Object.values(s.chunks)) out.push(...keys);
  return out;
}

/** Maps QuotaExceededError (also when it surfaces as a transaction abort) to StoreError('STORAGE_QUOTA'). */
function mapErr(e: unknown): unknown {
  const n = (e as { name?: string } | null)?.name;
  if (n === 'QuotaExceededError' || n === 'NS_ERROR_DOM_QUOTA_REACHED') return new StoreError('STORAGE_QUOTA', 'storage quota exceeded', e);
  return e;
}
async function guard<T>(p: Promise<T>): Promise<T> {
  try { return await p; } catch (e) { throw mapErr(e); }
}

export interface IdbBackend extends Backend { close(): void }

export async function createIdbBackend(o: { name?: string } = {}): Promise<IdbBackend> {
  let db: IDBPDatabase | undefined;
  db = await openDB(o.name ?? IDB_NAME, IDB_VERSION, {
    upgrade(d) { for (const s of STORES) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s); },
    blocking() { db?.close(); },
  });
  const d = db;
  const kvStore = (k: string): 'user' | 'cache' => (k === 'user' || k.indexOf('user:') === 0 ? 'user' : 'cache');
  return {
    kind: 'idb',
    close: () => d.close(),
    async getChunks(keys) {
      const tx = d.transaction('chunks', 'readonly');
      const out = await Promise.all(keys.map((k) => tx.store.get(k) as Promise<ArrayBuffer | undefined>));
      await tx.done;
      return out;
    },
    async putGeneration(source, manifest, chunks) {
      const tx = d.transaction(['chunks', 'manifests'], 'readwrite');
      const cs = tx.objectStore('chunks'), ms = tx.objectStore('manifests');
      const work = (async (): Promise<void> => {
        const old = (await ms.get(source)) as Manifest | undefined;
        const puts: Promise<unknown>[] = [];
        chunks.forEach((buf, k) => { puts.push(cs.put(buf, k)); });
        if (old) {
          const keep = new Set(refs(manifest));
          for (const k of refs(old)) if (!keep.has(k)) puts.push(cs.delete(k));
        }
        puts.push(ms.put(manifest, source));
        await Promise.all(puts);
      })();
      await guard(Promise.all([work, tx.done]).then(() => undefined));
    },
    async deleteOrphans() {
      const tx = d.transaction(['chunks', 'manifests'], 'readwrite');
      const keep = new Set<string>();
      for (const m of (await tx.objectStore('manifests').getAll()) as Manifest[]) for (const k of refs(m)) keep.add(k);
      const dels: Promise<unknown>[] = [];
      for (const k of await tx.objectStore('chunks').getAllKeys()) if (!keep.has(String(k))) dels.push(tx.objectStore('chunks').delete(k));
      await Promise.all(dels);
      await tx.done;
      return dels.length;
    },
    async manifests() { return (await d.getAll('manifests')) as Manifest[]; },
    async deleteSource(source) {
      const tx = d.transaction(['chunks', 'manifests'], 'readwrite');
      await Promise.all([
        tx.objectStore('manifests').delete(source),
        tx.objectStore('chunks').delete(IDBKeyRange.bound(`${source}:`, `${source}:￿`)),
        tx.done,
      ]).catch((e: unknown) => { throw mapErr(e); });
    },
    kv: {
      get: (k) => d.get(kvStore(k), k),
      set: (k, v) => guard(d.put(kvStore(k), v, k).then(() => undefined)),
      del: (k) => d.delete(kvStore(k), k),
    },
    secrets: {
      get: (k) => d.get('secrets', k) as Promise<string | undefined>,
      set: (k, v) => guard(d.put('secrets', v, k).then(() => undefined)),
      del: (k) => d.delete('secrets', k),
    },
  };
}
