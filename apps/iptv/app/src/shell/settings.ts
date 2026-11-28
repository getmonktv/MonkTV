// SettingsBackend for web/TV (the seam Settings/Onboarding read from `services.settings`, screens/settings/prefs.ts).
// Public prefs are JSON values in the synchronous prefs store (localStorage with an in-memory fallback, DESIGN §5.7).
// Secret values (e.g. a TMDB key) never go to localStorage: the DataClient has no RPC to the worker's IDB secrets store
// yet, so they are held in memory for this session only (documented in the web README).
import type { SettingsBackend } from '../screens/settings/prefs';

export interface PrefLike { get(k: string): string | undefined; set(k: string, v: string): void; del?(k: string): void }

export interface ShellSettings extends SettingsBackend {
  /** Change listener for public keys (the shell re-applies the locale when `app:locale` changes). */
  on(cb: (key: string) => void): () => void;
}

const PREFIX = 'set:';

export function createSettingsBackend(prefs: PrefLike): ShellSettings {
  const cache = new Map<string, unknown>();
  const secrets = new Map<string, string>();
  const subs = new Set<(key: string) => void>();
  const emit = (k: string): void => { subs.forEach((cb) => { try { cb(k); } catch (_e) { /* listener */ } }); };
  return {
    get<T = unknown>(key: string): T | undefined {
      if (cache.has(key)) return cache.get(key) as T | undefined;
      const raw = prefs.get(PREFIX + key);
      let v: unknown;
      if (raw !== undefined) { try { v = JSON.parse(raw); } catch (_e) { v = undefined; } }
      cache.set(key, v);
      return v as T | undefined;
    },
    set(key, value) {
      cache.set(key, value);
      prefs.set(PREFIX + key, JSON.stringify(value));
      emit(key);
      return Promise.resolve();
    },
    del(key) {
      cache.delete(key);
      if (prefs.del) prefs.del(PREFIX + key); else prefs.set(PREFIX + key, 'null');
      emit(key);
      return Promise.resolve();
    },
    secrets: {
      has: (k) => secrets.has(k),
      set: (k, v) => { secrets.set(k, v); return Promise.resolve(); },
      del: (k) => { secrets.delete(k); return Promise.resolve(); },
    },
    on(cb) { subs.add(cb); return () => { subs.delete(cb); }; },
  };
}
