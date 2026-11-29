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
  previews: 'player:previews',
  audioLang: 'player:audioLang',
  subLang: 'player:subLang',
} as const;

/** Every public key that belongs to one source (deleted with it). */
export const sourceKeys = (id: SourceId): string[] => [PREF.sourceSettings(id), PREF.sourceAccount(id), PREF.epgOffsetSource(id), PREF.epgOffsetChannels(id)];

export function createMemorySettingsBackend(): SettingsBackend {
  const kv = new Map<string, unknown>();
  const sec = new Map<string, string>();
  return {
    get: <T>(k: string) => kv.get(k) as T | undefined,
    set: (k, v) => { kv.set(k, v); return Promise.resolve(); },
    del: (k) => { kv.delete(k); return Promise.resolve(); },
    secrets: {
      has: (k) => sec.has(k),
      set: (k, v) => { sec.set(k, v); return Promise.resolve(); },
      del: (k) => { sec.delete(k); return Promise.resolve(); },
    },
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
