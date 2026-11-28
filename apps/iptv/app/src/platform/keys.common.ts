// Shared key-map builder (DESIGN §5.14). Each target file lists its codes; `keyCode` wins over `key`.
import type { KeyAction, KeyMap } from '../contracts';

export type KeyCodes = Readonly<Partial<Record<KeyAction, readonly (number | string)[]>>>;

/** Navigation keys every target shares (arrow key codes and DOM key names). */
export const NAV_CODES: KeyCodes = {
  up: [38, 'ArrowUp'], down: [40, 'ArrowDown'], left: [37, 'ArrowLeft'], right: [39, 'ArrowRight'], ok: [13, 'Enter'],
};

export function makeKeyMap(codes: KeyCodes): KeyMap {
  const byCode = new Map<number, KeyAction>();
  const byKey = new Map<string, KeyAction>();
  for (const a of Object.keys(codes) as KeyAction[]) {
    for (const c of codes[a] ?? []) {
      if (typeof c === 'number') { if (!byCode.has(c)) byCode.set(c, a); } else if (!byKey.has(c)) byKey.set(c, a);
    }
  }
  const digit = (e: { keyCode?: number; key?: string }): number | undefined => {
    if (e.keyCode !== undefined && e.keyCode >= 48 && e.keyCode <= 57) return e.keyCode - 48;
    if (e.keyCode !== undefined && e.keyCode >= 96 && e.keyCode <= 105) return e.keyCode - 96; // numpad
    if (e.key !== undefined && e.key.length === 1 && e.key >= '0' && e.key <= '9') return e.key.charCodeAt(0) - 48;
    return undefined;
  };
  return {
    codes,
    digit,
    action(e) {
      if (digit(e) !== undefined) return 'digit';
      if (e.keyCode !== undefined && e.keyCode !== 0) { const a = byCode.get(e.keyCode); if (a) return a; }
      return e.key !== undefined ? byKey.get(e.key) : undefined;
    },
  };
}
