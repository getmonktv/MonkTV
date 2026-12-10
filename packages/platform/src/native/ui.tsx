// Remote input and Root of the native builds (Android, iOS, Vega: input.tsx is what differs).
// Keys go to the onKey handlers first; only what none consumed reaches norigin, through a layout adapter fed by the
// remote. Not norigin's React Native adapter: it never reports a key as released (pressedKeys only grows and every OK
// after the first is refused), sends a held arrow once, and moves Android's own focus too, which presses a button twice.
import { type ReactNode } from 'react';
import { AppState, BackHandler, Dimensions, Keyboard, Platform as RN, TVEventControl } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { init } from '@noriginmedia/norigin-spatial-navigation';
import { keyHub } from '../common';
import type { KeyEvent, Platform, RootComponent } from '../types';
import { createRemote } from './remote';
import { exitApp, KeyCatcher, listenRemote } from './input';

type NavKey = 'left' | 'right' | 'up' | 'down' | 'enter';
const NAV: Partial<Record<string, NavKey>> = { left: 'left', right: 'right', up: 'up', down: 'down', ok: 'enter' };
const toFocus = new Set<(e: KeyEvent) => void>();
let backLeaves = false;

const keys = keyHub((e) => {
  if (e.key === 'back') {
    // tvOS: Menu leaves through the system once setBackLeaves turned the app's Menu handling off.
    if (e.type === 'down' && backLeaves) exitApp?.();
    return;
  }
  toFocus.forEach((l) => l(e));
});
const remote = createRemote(keys.dispatch);

/** iOS `major.minor` or later (`Platform.Version` is the system's version text there, '26.1'); false elsewhere. */
export function iosAtLeast(major: number, minor = 0): boolean {
  if (RN.OS !== 'ios') return false;
  const [a = 0, b = 0] = String(RN.Version).split('.').map(Number);
  return a > major || (a === major && b >= minor);
}

/** A phone (not a tablet, not a TV): the screen's short side is under 600 pt. */
export function isPhone(): boolean {
  const { width, height } = Dimensions.get('screen');
  return !RN.isTV && Math.min(width, height) < 600;
}

/** tvOS decides whether Menu leaves before the press reaches JavaScript, so there no handler can consume Back while
 *  this is on: the app must turn it off while anything on the root screen wants Back. */
export function setBackLeaves(on: boolean): void {
  backLeaves = on;
  if (RN.isTV && RN.OS === 'ios') {
    if (on) TVEventControl.disableTVMenuKey();
    else TVEventControl.enableTVMenuKey();
  }
}

let started = false;
/** Once per app, at the first onKey or Root. */
function startInput(): void {
  if (started) return;
  started = true;
  setBackLeaves(backLeaves);
  listenRemote((e) => {
    // The on-screen keyboard has the remote while it is open.
    if (Keyboard.isVisible()) remote.release();
    else remote.event(e);
  });
  // Back is always the app's: unconsumed, it leaves only when setBackLeaves says so.
  BackHandler.addEventListener('hardwareBackPress', () => {
    remote.press('back');
    return true;
  });
  // Android closes the keyboard with Back but leaves the text field its focus: an arrow would then move that focus to
  // another field, beside norigin's. dismiss() takes it away; KeyCatcher takes it back.
  Keyboard.addListener('keyboardDidHide', () => Keyboard.dismiss());
  AppState.addEventListener('change', (s) => {
    if (s !== 'active') remote.release();
  });
}

interface HostNode {
  measureInWindow(cb: (x: number, y: number, width: number, height: number) => void): void;
}
interface Listeners {
  keyDown?: (key: NavKey, event: Event) => void;
  keyUp?: (key: NavKey) => void;
}

class NativeLayoutAdapter {
  private off: (() => void) | undefined;
  addEventListeners = ({ keyDown, keyUp }: Listeners): void => {
    this.removeEventListeners();
    const l = (e: KeyEvent): void => {
      const k = NAV[e.key];
      if (!k) return;
      // There is no DOM event; norigin only passes it on.
      if (e.type === 'down') keyDown?.(k, undefined as unknown as Event);
      else keyUp?.(k);
    };
    toFocus.add(l);
    this.off = () => {
      toFocus.delete(l);
    };
  };
  removeEventListeners = (): void => {
    this.off?.();
    this.off = undefined;
  };
  measureLayout = ({ node }: { node: unknown }) =>
    new Promise((resolve) => {
      const n = node as HostNode | null;
      const box = (x: number, y: number, width: number, height: number) =>
        resolve({ x, y, left: x, top: y, width, height, right: x + width, bottom: y + height, node });
      if (n && typeof n.measureInWindow === 'function') n.measureInWindow(box);
      else box(0, 0, 0, 0);
    });
  // The focus is drawn from norigin's state: there is no native focus to move.
  focusNode = (): void => undefined;
  blurNode = (): void => undefined;
}

let focusReady = false;
/** The platform's onKey and watchKeys: the remote starts with the first handler. */
export const onKey: Platform['onKey'] = (h, opts) => {
  startInput();
  return keys.onKey(h, opts);
};
export const watchKeys: Platform['watchKeys'] = (w) => {
  startInput();
  return keys.watchKeys(w);
};

export function nativeRoot(lowEnd: boolean, onStart: () => void): RootComponent {
  return function Root(props: { children: ReactNode }): ReactNode {
    // During the first render: children register focusables in their effects, which run before ours.
    if (!focusReady) {
      focusReady = true;
      startInput();
      onStart();
      init({
        ...(lowEnd ? { throttle: 100, throttleKeypresses: true } : {}),
        layoutAdapter: NativeLayoutAdapter as never,
      });
    }
    return (
      <SafeAreaProvider style={{ flex: 1 }}>
        {props.children}
        <KeyCatcher />
      </SafeAreaProvider>
    );
  };
}
