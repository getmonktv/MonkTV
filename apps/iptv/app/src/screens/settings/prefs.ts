// Settings persistence seam. The §5.18 contracts give screens no prefs/secrets API, so Settings and Onboarding read an
// optional `settings: SettingsBackend` extension from AppServices (the shell wires it to kv + the secrets store, §5.7)
// and fall back to an in-memory backend for the session (README "Deviations"). Keys are listed in PREF so the shell and
// the data layer can read them (per-source settings, EPG URLs and offsets, metadata toggles, player preferences).
import type { AppServices, SourceId } from '../../contracts';

export interface SettingsBackend {
  get<T = unknown>(key: string): T | undefined;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
  /** Secret values (TMDB key, …): write-only from the UI; the UI only learns whether one is stored. */
  secrets: { has(key: string): boolean; set(key: string, value: string): Promise<void>; del(key: string): Promise<void> };
  /** Told the key of every public value or secret that changes; also of each saved secret, once it has been read. */
  on(cb: (key: string) => void): () => void;
}

export const PREF = {
  locale: 'app:locale',
  onboarded: 'app:onboarded',
  metaEnabled: (id: string) => `meta:${id}:enabled`,
  metaAccepted: (id: string) => `meta:${id}:accepted`,
  metaSecret: (id: string, key: string) => `meta:${id}:${key}`,
  sourceSettings: (id: SourceId) => `source:${id}:settings`,
  sourceAccount: (id: SourceId) => `source:${id}:account`,
  epgUrls: 'epg:urls',
  epgOffsetSource: (id: SourceId) => `epg:offset:${id}`,
  /** Per-channel offsets of a source: Record<rid, minutes>. */
  epgOffsetChannels: (id: SourceId) => `epg:offset:${id}:channels`,
  /** Public lists, search and title pages wait for the PIN too (when a PIN is set). Default: yes. */
  publicNeedsPin: 'parental:publicNeedsPin',
  /** AddonInfo[] (addons/saved.ts): never a URL. */
  addons: 'addons:list',
  /** The user read what add-ons receive. Nothing is asked before. */
  addonsAccepted: 'addons:accepted',
  /** Title pages search without a press. Default: no. */
  addonsAuto: 'addons:auto',
  /** A secret: the whole URL of an add-on. */
  addonUrl: (id: string) => `addon:${id}:url`,
  previews: 'player:previews',
  audioLang: 'player:audioLang',
  subLang: 'player:subLang',
} as const;

/** Every public key that belongs to one source (deleted with it). */
export const sourceKeys = (id: SourceId): string[] => [PREF.sourceSettings(id), PREF.sourceAccount(id), PREF.epgOffsetSource(id), PREF.epgOffsetChannels(id)];

export function createMemorySettingsBackend(): SettingsBackend {
  const kv = new Map<string, unknown>();
  const sec = new Map<string, string>();
  const subs = new Set<(key: string) => void>();
  const changed = (k: string): Promise<void> => { subs.forEach((cb) => cb(k)); return Promise.resolve(); };
  return {
    get: <T>(k: string) => kv.get(k) as T | undefined,
    set: (k, v) => { kv.set(k, v); return changed(k); },
    del: (k) => { kv.delete(k); return changed(k); },
    secrets: {
      has: (k) => sec.has(k),
      set: (k, v) => { sec.set(k, v); return changed(k); },
      del: (k) => { sec.delete(k); return changed(k); },
    },
    on: (cb) => { subs.add(cb); return () => { subs.delete(cb); }; },
  };
}

const fallbacks = new WeakMap<object, SettingsBackend>();
/** The shell's backend when provided, else one in-memory backend per AppServices object. */
export function settingsBackendOf(services: AppServices): SettingsBackend {
  const ext = (services as AppServices & { settings?: SettingsBackend }).settings;
  if (ext) return ext;
  let b = fallbacks.get(services);
  if (!b) { b = createMemorySettingsBackend(); fallbacks.set(services, b); }
  return b;
}

// Secret values typed during this session, used only to mask them out of the diagnostics view and export (the log is
// already redacted by the data layer; this is a second, local line of defence). Held in memory, never persisted.
const sessionSecrets = new Set<string>();
export function rememberSecrets(values: readonly string[]): void {
  for (const v of values) if (v && v.length >= 3) sessionSecrets.add(v);
}
export function knownSecrets(): string[] { return Array.from(sessionSecrets); }

/** Diagnostics whose log lives in the worker: `load` reads it (already redacted there). */
export interface LoadedDiagnostics { log(): readonly string[]; load(): Promise<readonly string[]> }
