// SettingsBackend for web/TV (the seam Settings/Onboarding read from `services.settings`, screens/settings/prefs.ts).
// Public prefs are JSON values in the synchronous prefs store (localStorage with an in-memory fallback, DESIGN §5.7).
// Secret values (e.g. a TMDB key) never go to localStorage or the logs: they are saved in the data worker's secrets store
// (SecretStore below, an RPC) and mirrored in memory, so `has` stays synchronous. `hydrate` reads the saved ones at
// startup; listeners are told when a secret is loaded or changes. A value set or deleted before that read answers is kept.
import type { SettingsBackend } from '../screens/settings/prefs';

export interface PrefLike { get(k: string): string | undefined; set(k: string, v: string): void; del?(k: string): void }

/** Where secrets are saved. It cannot list its keys, so the reader names them. */
export interface SecretStore {
  read(keys: readonly string[]): Promise<Readonly<Record<string, string>>>;
  /** No value = delete. */
  write(key: string, value?: string): Promise<void>;
}

export interface ShellSettings extends SettingsBackend {
  /** `get` is for services only: screens see SettingsBackend, where secrets are write-only. */
  readonly secrets: SettingsBackend['secrets'] & { get(key: string): string | undefined };
  /** Change listener for public and secret keys (the shell re-applies the locale when `app:locale` changes). */
  on(cb: (key: string) => void): () => void;
  /** Loads the saved secrets among `keys` (once, at startup). */
  hydrate(keys: readonly string[]): Promise<void>;
}

const PREFIX = 'set:';

export function createSettingsBackend(prefs: PrefLike, store: SecretStore): ShellSettings {
  const cache = new Map<string, unknown>();
  const secrets = new Map<string, string>();
  /** Secrets set or deleted in this session: newer than whatever hydrate reads. */
  const touched = new Set<string>();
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
      get: (k) => secrets.get(k),
      // The value counts for this session at once; the promise is rejected when it could not be saved (or deleted).
      set(k, v) {
        touched.add(k);
        secrets.set(k, v);
        const saved = store.write(k, v);
        emit(k);
        return saved;
      },
      del(k) {
        touched.add(k);
        secrets.delete(k);
        const saved = store.write(k);
        emit(k);
        return saved;
      },
    },
    async hydrate(keys) {
      const saved = await store.read(keys);
      for (const k of keys) {
        const v = saved[k];
        if (v === undefined || touched.has(k)) continue;
        secrets.set(k, v);
        emit(k);
      }
    },
    on(cb) { subs.add(cb); return () => { subs.delete(cb); }; },
  };
}
