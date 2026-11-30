// Keys for the open screen, before norigin and the shell. Web: a listener on the ownerDocument of the screen's host node
// (react-native-web refs are DOM elements), so it runs in the bubble phase before norigin's window listener; a key that
// is used is stopped there. Native builds replace this file (screenKeys.native.ts).
import type { ScreenKeyEvent, ScreenKeyListener } from './types';

interface DomKeyEvent extends ScreenKeyEvent { preventDefault(): void; stopPropagation(): void }
interface KeyTarget { addEventListener(t: string, cb: (e: DomKeyEvent) => void): void; removeEventListener(t: string, cb: (e: DomKeyEvent) => void): void }

export function listenScreenKeys(host: unknown, l: ScreenKeyListener): () => void {
  const doc = (host as { ownerDocument?: Partial<KeyTarget> } | null)?.ownerDocument;
  if (!doc || typeof doc.addEventListener !== 'function') return () => undefined;
  const target = doc as KeyTarget;
  const down = (e: DomKeyEvent): void => { if (l.down?.(e)) { e.preventDefault(); e.stopPropagation(); } };
  const up = (e: DomKeyEvent): void => l.up?.(e);
  if (l.down) target.addEventListener('keydown', down);
  if (l.up) target.addEventListener('keyup', up);
  return () => {
    if (l.down) target.removeEventListener('keydown', down);
    if (l.up) target.removeEventListener('keyup', up);
  };
}
