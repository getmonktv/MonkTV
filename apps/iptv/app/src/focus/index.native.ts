// Native focus seam: the same norigin engine as on the web, with its documented `layoutAdapter` option. norigin alone
// decides where the focus is: no Pressable takes Android's own focus (ui/Pressable.native.tsx), so one OK is one press.
// Why not norigin's own React Native adapter (-react-native-tvos 4.0.0): it never reports a key as released, so
// `pressedKeys` only grows (usePress would take the first OK and refuse every later one); it sends a held arrow once
// (a list would not scroll); and it moves Android's focus too, which clicks the same button a second time.
import { init as initNorigin } from '@noriginmedia/norigin-spatial-navigation';
import { remote, startRemote } from '../platform/remote-source.native';

export { useFocusable, FocusContext, setFocus, getCurrentFocusKey, doesFocusableExist } from '@noriginmedia/norigin-spatial-navigation';

interface HostNode { measureInWindow(cb: (x: number, y: number, width: number, height: number) => void): void }
type NavKey = 'left' | 'right' | 'up' | 'down' | 'enter';
interface Listeners { keyDown?: (key: NavKey, event: Event) => void; keyUp?: (key: NavKey) => void }
const NAV: Readonly<Record<string, NavKey>> = { left: 'left', right: 'right', up: 'up', down: 'down', select: 'enter' };
const EMPTY = { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };

class NativeLayoutAdapter {
  private off: (() => void) | undefined;
  addEventListeners = ({ keyDown, keyUp }: Listeners): void => {
    this.removeEventListeners();
    startRemote();
    this.off = remote.onRest({
      // There is no DOM event; norigin only passes it on.
      down: ({ key }) => { const k = NAV[key]; if (k) keyDown?.(k, undefined as unknown as Event); },
      up: (key) => { const k = NAV[key]; if (k) keyUp?.(k); },
    });
  };
  removeEventListeners = (): void => { this.off?.(); this.off = undefined; };
  measureLayout = ({ node }: { node: unknown }) => new Promise((resolve) => {
    const n = node as HostNode | null;
    if (!n || typeof n.measureInWindow !== 'function') { resolve({ ...EMPTY, node }); return; }
    n.measureInWindow((x, y, width, height) => resolve({ x, y, left: x, top: y, width, height, right: x + width, bottom: y + height, node }));
  });
  // The focus is drawn from norigin's state: there is no native focus to move.
  focusNode = (): void => undefined;
  blurNode = (): void => undefined;
}

export function init(o: Parameters<typeof initNorigin>[0] = {}): void {
  initNorigin({ ...o, layoutAdapter: NativeLayoutAdapter as never });
}
