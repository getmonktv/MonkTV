// Screen-level remote keys (DESIGN §5.14) shared by the Live, Player and Guide screens.
// norigin handles arrows/OK for focus; screens additionally need digits, CH±, Back, colour and info keys. The listener sits on
// the ownerDocument of the screen's host node (react-native-web refs are DOM elements), so no browser global is referenced and a
// native build simply gets no listener here (its key events arrive through the TV event handler of the native shell).
// The document listener runs before norigin's window listener in the bubble phase: a handled key is stopped there.
import { useEffect, useRef, type RefObject } from 'react';
import type { KeyAction, KeyMap } from '../../contracts';

export interface KeyInfo { action: KeyAction | undefined; digit: number | undefined; repeat: boolean; at: number }
/** Returns true when the key was consumed (default action and propagation are stopped). */
export type KeyHandler = (k: KeyInfo) => boolean;

interface KeyEventLike { keyCode?: number; key?: string; repeat?: boolean; timeStamp?: number; preventDefault(): void; stopPropagation(): void }
interface KeyTarget { addEventListener(t: 'keydown', cb: (e: KeyEventLike) => void): void; removeEventListener(t: 'keydown', cb: (e: KeyEventLike) => void): void }

function ownerDocumentOf(node: unknown): KeyTarget | undefined {
  const doc = (node as { ownerDocument?: unknown } | null)?.ownerDocument as Partial<KeyTarget> | undefined;
  return doc && typeof doc.addEventListener === 'function' ? (doc as KeyTarget) : undefined;
}

/** Calls `handler` for every keydown while the screen is mounted. The latest handler is always used (no re-subscribe). */
export function useScreenKeys(host: RefObject<unknown>, keys: KeyMap, handler: KeyHandler, enabled = true): void {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    if (!enabled) return undefined;
    const target = ownerDocumentOf(host.current);
    if (!target) return undefined;
    const onKey = (e: KeyEventLike) => {
      const info: KeyInfo = { action: keys.action(e), digit: keys.digit(e), repeat: !!e.repeat, at: Date.now() };
      if (latest.current(info)) { e.preventDefault(); e.stopPropagation(); }
    };
    target.addEventListener('keydown', onKey);
    return () => target.removeEventListener('keydown', onKey);
  }, [host, keys, enabled]);
}
