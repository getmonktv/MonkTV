// Worker seam (DESIGN §2.7, §5.8): the classic data worker, the in-thread fallback (the same data-worker.js bundle
// loaded as a classic script on the UI thread, so the UI bundle never carries a sync client) and the UI-thread hot
// read straight from IndexedDB at start.
import { readHotDirect, type Backend, type SectionImpl } from '@monktv/catalog-store';
import { createIdbBackend } from '@monktv/catalog-store/idb';
import type { MediaKind, SourceId } from '@monktv/source-core';
import type { PortLike } from '../data/rpc';
import { loadClassicScript } from './dom';

export const DATA_WORKER_URL = './data-worker.js';

/** What data-worker.js exposes as the global `MonkTVDataWorker` when it runs as a classic script on the UI thread. */
export interface MonkTVDataWorkerGlobal { startInThread(): PortLike }

/** `new Worker('./data-worker.js')` (classic). Throws where workers are unavailable (file:// without access, CSP). */
export function spawnDataWorker(url = DATA_WORKER_URL): PortLike & { terminate(): void } {
  if (typeof Worker === 'undefined') throw Object.assign(new Error('Worker is not available'), { name: 'NoWorker' });
  return new Worker(url) as unknown as PortLike & { terminate(): void };
}

/** The no-worker fallback: runs the data host on this thread and returns the UI side of a local port pair. */
export async function startInThreadHost(url = DATA_WORKER_URL): Promise<PortLike> {
  const g = globalThis as unknown as { MonkTVDataWorker?: MonkTVDataWorkerGlobal };
  if (!g.MonkTVDataWorker) await loadClassicScript(url);
  if (!g.MonkTVDataWorker) throw new Error('data-worker.js did not define MonkTVDataWorker');
  return g.MonkTVDataWorker.startInThread();
}

/** UI-thread IDB reader for the start path (§5.8 step 2a); undefined when IDB is unavailable. */
export function idbHotReader(): ((source: SourceId, kind: MediaKind) => Promise<SectionImpl | undefined>) | undefined {
  let backend: Promise<Backend | undefined> | undefined;
  return (source, kind) => {
    if (!backend) backend = typeof indexedDB === 'undefined' ? Promise.resolve(undefined) : createIdbBackend().catch(() => undefined);
    return backend.then((b) => (b ? readHotDirect(b, source, kind) : undefined));
  };
}
