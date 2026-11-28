// Web keep-awake (DESIGN §5.13): Screen Wake Lock API, secure contexts only, feature-detected; released on pause/stop.
export interface KeepAwake { on(): void; off(): void }

interface WakeLockSentinelLike { release(): Promise<void> }
interface WakeLockLike { request(type: 'screen'): Promise<WakeLockSentinelLike> }

export function createWebKeepAwake(
  nav: { wakeLock?: WakeLockLike } | undefined = typeof navigator !== 'undefined' ? navigator as unknown as { wakeLock?: WakeLockLike } : undefined,
): KeepAwake {
  let lock: Promise<WakeLockSentinelLike | undefined> | undefined;
  return {
    on() {
      if (lock || !nav || !nav.wakeLock) return;
      lock = nav.wakeLock.request('screen').catch(() => undefined);
    },
    off() {
      const l = lock;
      lock = undefined;
      if (l) void l.then((s) => s && s.release()).catch(() => undefined);
    },
  };
}
