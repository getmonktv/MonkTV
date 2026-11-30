// Screen-level remote keys (DESIGN §5.14) shared by the Live, Player and Guide screens.
// norigin handles arrows/OK for focus; screens additionally need digits, CH±, Back, colour and info keys. They get every key
// before norigin and the shell (platform/screenKeys.ts); a key they use goes no further.
import { useEffect, useRef, type RefObject } from 'react';
import type { KeyAction, KeyMap } from '../../contracts';
import { listenScreenKeys } from '../../platform/screenKeys';

export interface KeyInfo { action: KeyAction | undefined; digit: number | undefined; repeat: boolean; at: number }
/** Returns true when the key was consumed (default action and propagation are stopped). */
export type KeyHandler = (k: KeyInfo) => boolean;

/** Calls `handler` for every keydown while the screen is mounted. The latest handler is always used (no re-subscribe). */
export function useScreenKeys(host: RefObject<unknown>, keys: KeyMap, handler: KeyHandler, enabled = true): void {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    if (!enabled) return undefined;
    return listenScreenKeys(host.current, {
      down: (e) => latest.current({ action: keys.action(e), digit: keys.digit(e), repeat: !!e.repeat, at: Date.now() }),
    });
  }, [host, keys, enabled]);
}
