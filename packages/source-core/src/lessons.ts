// LessonStore with TTL (DESIGN §2.3, §2.6): e.g. `nohls:{source}:{rid}` for 7 days, the working catch-up shape for
// 30 days. Backed by any synchronous string KV (an in-memory map mirrored to IDB/SQLite by the app, or localStorage).
import type { LessonStore } from './types';

export interface KvSyncLike {
  get(k: string): string | undefined | null;
  set(k: string, v: string): void;
  del?(k: string): void;
}

/** In-memory KvSyncLike (tests, and the default when the app has nothing persistent). */
export function createMemoryKv(): KvSyncLike & { size(): number } {
  const m = new Map<string, string>();
  return { get: (k) => m.get(k), set: (k, v) => { m.set(k, v); }, del: (k) => { m.delete(k); }, size: () => m.size };
}

const PREFIX = 'lesson:';

/** Values are stored as `<expiresAtMs>|<value>` under `lesson:<key>`; expired entries are dropped on read. */
export function createLessonStore(kv: KvSyncLike, now: () => number = () => Date.now()): LessonStore {
  return {
    get(k) {
      const raw = kv.get(PREFIX + k);
      if (raw === undefined || raw === null) return undefined;
      const bar = raw.indexOf('|');
      const exp = bar > 0 ? Number(raw.slice(0, bar)) : NaN;
      if (!(exp > now())) { if (kv.del) kv.del(PREFIX + k); return undefined; }
      return raw.slice(bar + 1);
    },
    set(k, v, ttlMs) {
      if (!(ttlMs > 0)) { if (kv.del) kv.del(PREFIX + k); return; }
      kv.set(PREFIX + k, `${now() + ttlMs}|${v}`);
    },
  };
}

export const LESSON_TTL = { formatSwap: 7 * 86_400_000, catchupShape: 30 * 86_400_000 } as const;
