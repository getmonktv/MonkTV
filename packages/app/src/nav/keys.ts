// Screen keys. Handlers run before norigin, newest first: an overlay that mounts later sees Back before its screen, and
// a screen sees it before the shell's Back ladder (registered first, at startup).
import { useEffect, useRef } from 'react';
import { platform } from '../platform';
import type { KeyEvent } from '@monktv/platform/types';

/** Every key event while mounted and `enabled`. Return true to consume it. The latest handler is always used. */
export function useKey(handler: (e: KeyEvent) => boolean | void, enabled = true): void {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => (enabled ? platform.onKey((e) => latest.current(e)) : undefined), [enabled]);
}

/** Back while mounted and `enabled`: `handler` runs on the press (not its repeats) and Back goes no further, unless the
 *  handler returns false. */
export function useBack(handler: () => boolean | void, enabled = true): void {
  useKey((e) => {
    if (e.key !== 'back') return false;
    if (e.type !== 'down' || e.repeat) return true;
    return handler() !== false;
  }, enabled);
}
