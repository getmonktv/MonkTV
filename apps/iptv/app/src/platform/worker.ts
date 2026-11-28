// Worker seam (DESIGN §2.7, §5.8): the classic data worker, the in-thread fallback (the same data-worker.js bundle
// loaded as a classic script on the UI thread, so the UI bundle never carries a sync client) and the UI-thread hot
// read straight from IndexedDB at start.
import { readHotDirect, type Backend, type SectionImpl } from '@tuo/catalog-store';
import { createIdbBackend } from '@tuo/catalog-store/idb';
import type { MediaKind, SourceId } from '@tuo/source-core';
import type { PortLike } from '../data/rpc';

export const DATA_WORKER_URL = './data-worker.js';
export const EPG_ADDON_URL = './epg-addon.js';

/** What data-worker.js exposes as the global `TuoDataWorker` when it runs as a classic script on the UI thread. */
export interface TuoDataWorkerGlobal { startInThread(): PortLike }

/** `new Worker('./data-worker.js')` (classic). Throws where workers are unavailable (file:// without access, CSP). */
export function spawnDataWorker(url = DATA_WORKER_URL): PortLike & { terminate(): void } {
  if (typeof Worker === 'undefined') throw Object.assign(new Error('Worker is not available'), { name: 'NoWorker' });
  return new Worker(url) as unknown as PortLike & { terminate(): void };
}

/** Loads a classic script once (the fallback path for data-worker.js and epg-addon.js). */
export function loadClassicScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined') { reject(new Error('no document')); return; }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`failed to load ${src}`));
    document.head.appendChild(s);
  });
}

/** The no-worker fallback: runs the data host on this thread and returns the UI side of a local port pair. */
export async function startInThreadHost(url = DATA_WORKER_URL): Promise<PortLike> {
  const g = globalThis as unknown as { TuoDataWorker?: TuoDataWorkerGlobal };
  if (!g.TuoDataWorker) await loadClassicScript(url);
  if (!g.TuoDataWorker) throw new Error('data-worker.js did not define TuoDataWorker');
  return g.TuoDataWorker.startInThread();
}

/** UI-thread IDB reader for the start path (§5.8 step 2a); undefined when IDB is unavailable. */
export function idbHotReader(): (source: SourceId, kind: MediaKind) => Promise<SectionImpl | undefined> {
  let backend: Promise<Backend | undefined> | undefined;
  return (source, kind) => {
    if (!backend) backend = typeof indexedDB === 'undefined' ? Promise.resolve(undefined) : createIdbBackend().catch(() => undefined);
    return backend.then((b) => (b ? readHotDirect(b, source, kind) : undefined));
  };
}
