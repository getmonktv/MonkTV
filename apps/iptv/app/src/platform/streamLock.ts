// One tab at a time plays (player/controller.ts): each tab is a player of its own, so two would be two connections. Web
// Locks (Chrome 69, Firefox 96, Safari 15.4; secure contexts only) are granted as soon as they are free, and the browser frees the lock of a tab
// that is closed or crashes. Undefined where they are missing: then another tab cannot be seen.
interface LockManagerLike { request(name: string, o: { signal: AbortSignal }, cb: (lock: unknown) => Promise<void>): Promise<unknown> }

/** The longest wait for another tab that is just closing its stream (a switch of tabs, the old page of a reload). A free
 *  lock never waits. */
export const LOCK_WAIT_MS = 1500;

export function createStreamLock(
  locks = (typeof navigator !== 'undefined' ? (navigator as unknown as { locks?: LockManagerLike }).locks : undefined),
): (() => Promise<(() => void) | undefined>) | undefined {
  if (!locks) return undefined;
  // Our own release is finished before the next request, or a channel change would find the lock still taken.
  let last: Promise<unknown> = Promise.resolve();
  return () => {
    const before = last;
    return new Promise((resolve) => {
      last = before
        .then(() => {
          const limit = new AbortController();
          const timer = setTimeout(() => limit.abort(), LOCK_WAIT_MS);
          return locks.request('tuo-stream', { signal: limit.signal }, () => {
            clearTimeout(timer);
            return new Promise<void>((release) => resolve(release));
          }).catch(() => {
            clearTimeout(timer);
            // Still taken: another tab plays. Any other failure: the browser refuses locks here, as if they were missing.
            resolve(limit.signal.aborted ? undefined : () => undefined);
          });
        })
        .catch(() => resolve(() => undefined));
    });
  };
}
