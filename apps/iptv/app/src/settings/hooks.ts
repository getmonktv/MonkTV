// Settings values as React state.
import { useCallback, useSyncExternalStore } from 'react';
import type { SettingsBackend } from './prefs';

/** A public setting, read again when its key or its saved value changes. Not for secrets: they are write-only. */
export function useLocal<T>(backend: SettingsBackend, key: string, initial: T): [T, (v: T) => void] {
  const v = useSyncExternalStore(
    useCallback((cb: () => void) => backend.on((k) => { if (k === key) cb(); }), [backend, key]),
    () => backend.get<T | null>(key),
  );
  return [v === undefined || v === null ? initial : v, (n: T) => { void backend.set(key, n); }];
}
/** How many of these secrets are saved. They are read after the app starts, so it can change while the screen is open. */
export function useSavedSecrets(backend: SettingsBackend, keys: readonly string[]): number {
  return useSyncExternalStore(
    useCallback((cb: () => void) => backend.on(cb), [backend]),
    () => keys.filter((k) => backend.secrets.has(k)).length,
  );
}
