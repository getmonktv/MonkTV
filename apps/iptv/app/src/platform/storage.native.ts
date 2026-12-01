// Native preferences: expo-sqlite's synchronous key-value store. Credentials never go here (expo-secure-store has them).
import Storage from 'expo-sqlite/kv-store';
import type { KvSyncLike } from '@monktv/source-core';
import type { PrefStore } from '../data/client';

export function createPrefs(prefix = 'tuo:'): PrefStore & KvSyncLike {
  // A value that could not be saved is still right for this session.
  const mem = new Map<string, string>();
  return {
    get(k) {
      const m = mem.get(k);
      if (m !== undefined) return m;
      try { return Storage.getItemSync(prefix + k) ?? undefined; } catch (_e) { return undefined; }
    },
    set(k, v) {
      try { Storage.setItemSync(prefix + k, v); mem.delete(k); } catch (_e) { mem.set(k, v); }
    },
    del(k) {
      mem.delete(k);
      try { Storage.removeItemSync(prefix + k); } catch (_e) { /* ignore */ }
    },
  };
}

/** Test builds only (EXPO_PUBLIC_MONKTV_MUTED=1, inlined at build time): the player starts muted. */
export function wantsMuted(): boolean { return process.env.EXPO_PUBLIC_MONKTV_MUTED === '1'; }
export function listProbeParam(): string | undefined { return undefined; }
export function pageProtocol(): string | undefined { return undefined; }
/** Test builds only (EXPO_PUBLIC_MONKTV_META_BASE). */
export function metaBase(): string {
  const base = process.env.EXPO_PUBLIC_MONKTV_META_BASE;
  return base ? `?metaBase=${encodeURIComponent(base)}` : '';
}
