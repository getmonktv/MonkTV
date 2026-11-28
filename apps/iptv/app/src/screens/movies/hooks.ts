// Subscriptions to the DataClient's change feeds, shared by the VOD screens.
import { useCallback, useSyncExternalStore } from 'react';
import type { DataClient, PlaybackController, SyncStatus, UserState } from '../../contracts';

// UserState has no version number; a counter bumped by its own `on` listener gives useSyncExternalStore a snapshot.
// The counter's listener is registered before React's, so it has been bumped when React re-reads the snapshot.
const versions = new WeakMap<UserState, { v: number }>();
function userVersion(user: UserState): number {
  let rec = versions.get(user);
  if (!rec) {
    const r = { v: 0 };
    user.on(() => { r.v++; });
    versions.set(user, r);
    rec = r;
  }
  return rec.v;
}

/** Re-renders when user state (progress, marks, favorites, groups) changes; returns a change counter. */
export function useUserTick(user: UserState): number {
  const sub = useCallback((cb: () => void) => user.on(cb), [user]);
  const snap = useCallback(() => userVersion(user), [user]);
  return useSyncExternalStore(sub, snap, snap);
}

/** Re-renders when the sync status changes (a new generation may have been committed). */
export function useSyncStatus(data: DataClient): SyncStatus {
  const sub = useCallback((cb: () => void) => data.sync.on(() => cb()), [data]);
  const snap = useCallback(() => data.sync.status(), [data]);
  return useSyncExternalStore(sub, snap, snap);
}

/**
 * canPlay answers 'unknown' until the build's verdicts are known; controllers that compute them asynchronously expose a
 * `verdictRev()` counter and notify through `on`. Returns that counter, so a grid context or the versions picker that
 * depends on it re-reads canPlay once (only the counter's change re-renders, not every playback event).
 */
export function useVerdictRev(playback: PlaybackController): number {
  const rev = (playback as PlaybackController & { verdictRev?(): number }).verdictRev;
  const sub = useCallback((cb: () => void) => playback.on(() => cb()), [playback]);
  const snap = useCallback(() => (typeof rev === 'function' ? rev.call(playback) : 0), [playback, rev]);
  return useSyncExternalStore(sub, snap, snap);
}
