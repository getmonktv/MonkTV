// One tab at a time plays (player/controller.ts): each tab is a player of its own, so two would be two connections. Web
// Locks (Chrome 69, Firefox 96, Safari 15.4; secure contexts only) answer at once, and the browser frees the lock of a tab
// that is closed or crashes. Undefined where they are missing: then another tab cannot be seen.
interface LockManagerLike { request(name: string, o: { ifAvailable: true }, cb: (lock: unknown) => Promise<void> | undefined): Promise<unknown> }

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
        .then(() => locks.request('tuo-stream', { ifAvailable: true }, (lock) => {
          if (!lock) { resolve(undefined); return undefined; }
          return new Promise<void>((release) => resolve(release));
        }))
        .catch(() => resolve(() => undefined)); // the browser refuses locks here: as if they were missing
    });
  };
}
