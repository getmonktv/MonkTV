// The parental rule of the public catalogue, in one place. While a PIN is set, the session is locked and
// PREF.publicNeedsPin is not off, screens get no ContentService: nothing public is shown and nothing is asked.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { AppServices, ContentService, DataClient } from '../contracts';
import { isUnlocked, useAccess } from '../data/access';
import { useUserTick } from '../screens/movies/hooks';
import { PREF, settingsBackendOf, type SettingsBackend } from '../screens/settings/prefs';

/** Clients whose user data (the PIN too) is here. */
const known = new WeakSet<DataClient>();
/** The real client reads its user data after it starts (`ready`, not in §5.18): until then a PIN could be set. */
const readyOf = (data: DataClient): Promise<unknown> | undefined => (known.has(data) ? undefined : (data as DataClient & { ready?: Promise<unknown> }).ready);

/** `content` is undefined while public content is locked or not yet known to be open. `locked`: a provider is on and the
 *  PIN opens it. */
export interface PublicAccess { content: ContentService | undefined; locked: boolean }

function stateOf(services: AppServices): 'open' | 'locked' | 'unknown' {
  if (readyOf(services.data)) return 'unknown';
  return !isUnlocked() && services.data.user.pin.isSet() && settingsBackendOf(services).get(PREF.publicNeedsPin) !== false ? 'locked' : 'open';
}

/** Follows the lock, the PIN and the setting. The same `content` object while nothing changes. */
export function usePublicAccess(services: AppServices): PublicAccess {
  const { data, content } = services;
  useAccess((a) => a.unlocked);
  useUserTick(data.user);
  const settings = settingsBackendOf(services) as SettingsBackend & { on?(cb: (key: string) => void): () => void };
  useSyncExternalStore(
    useCallback((cb: () => void) => settings.on?.((k) => { if (k === PREF.publicNeedsPin) cb(); }) ?? (() => undefined), [settings]),
    () => settings.get(PREF.publicNeedsPin) !== false,
  );
  const provider = useSyncExternalStore(
    useCallback((cb: () => void) => content?.on(cb) ?? (() => undefined), [content]),
    () => content?.provider(),
  );
  const [, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    // A start that fails leaves it unknown: closed.
    readyOf(data)?.then(() => { known.add(data); if (live) setReady(true); }, () => undefined);
    return () => { live = false; };
  }, [data]);
  const state = stateOf(services);
  return { content: state === 'open' ? content : undefined, locked: state === 'locked' && !!provider };
}
