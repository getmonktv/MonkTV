// The contract between the shell and a screen. A screen module (screens/<id>/index.tsx) default-exports a component
// that takes ScreenProps. Only the top screen is mounted (edge-swipe devices also keep the one below, hidden, with its
// effects off); what it needs to come back to (focus, scroll, a selection) it saves in its own nav entry with `save`
// before it pushes another screen, and gets back as `saved`.
import { useEffect, useMemo, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { setFocus, doesFocusableExist, getCurrentFocusKey } from '@noriginmedia/norigin-spatial-navigation';
import { createStore } from 'zustand/vanilla';
import type { Title } from '@monktv/catalog';
import { nav, shownStack, useNav, type Params } from '../nav';
import { openTitle, useSettings } from '../state';
import { userMoves } from '../ui/keyRest';
import { tabsBottom, useChrome, useUi, type Ui } from '../ui/theme';
import { menuOn } from './routes';

/** Focus key of the container every screen is mounted in (it restores its last focused child). */
export const SCREEN_FOCUS = 'screen';

export interface ScreenProps<P extends Params = Params, S = unknown> {
  params: P;
  /** What this screen saved before it was left, when Back returns to it. Undefined on a fresh visit. */
  saved: S | undefined;
  /** Saves restore state in this screen's nav entry. Call it right before nav.push. */
  save(state: S): void;
  /** The page is the top entry of the section shown. False for the page an edge-swipe device keeps below (hidden, or
   *  peeking during a swipe) and for the pages of a tab kept hidden: it must start nothing (a trailer) while false. */
  top: boolean;
}

/** Where a screen's content may go: the section menu and the system bars take the rest. */
export interface Frame {
  u: Ui;
  /** The collapsed section rail on the left (wide viewports with the menu, MonkTV layout). The screen's box already
   *  starts after it, so that the remote can leave the screen to the left; art that should run under the rail starts
   *  at `-rail`. */
  rail: number;
  /** Status bar / notch. */
  top: number;
  /** The Cards layout's top bar (wide viewports with the menu). The screen's box already starts below it, so that the
   *  remote can leave the screen upwards; art that should run under the bar starts at `-bar`. */
  bar: number;
  /** The Cards layout on a wide viewport: the menu is the top bar, Home shows large cards. */
  cards: boolean;
  /** Bottom tabs (phones with the menu) plus the home indicator: where the content ends (the system's glass bar lets
   *  it run under itself, and this is above the bar). Inside a system tab bar the safe area already holds the bar. */
  bottom: number;
  /** The sides a notch, the Dynamic Island or rounded corners take in landscape (the full-screen player); 0 otherwise. */
  left: number;
  right: number;
}

export function useFrame(): Frame {
  const u = useUi();
  const c = useChrome();
  const insets = useSafeAreaInsets();
  // Only whether the top page has the menu: a push, a save or a pop that keeps it re-renders nothing.
  const menu = useNav((s) => {
    const stack = shownStack(s);
    return menuOn(stack[stack.length - 1]!);
  });
  const cards = useCards();
  return useMemo(
    () => ({
      u,
      rail: menu && !u.stacked && !cards ? u.rail : 0,
      top: insets.top,
      bar: menu && cards && !u.stacked ? topBarHeight(u) : 0,
      cards,
      bottom: menu && u.stacked ? tabsBottom(c, insets.bottom) : insets.bottom,
      left: insets.left,
      right: insets.right,
    }),
    [u, c, menu, cards, insets.top, insets.bottom, insets.left, insets.right],
  );
}

/** Epoch seconds, updated just after each minute turns (a clock, the programme on air): 50 ms late, so that a timer
 *  firing a little early still lands in the new minute. */
export function useMinute(): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const arm = (): void => {
      timer = setTimeout(
        () => {
          setNow(Math.floor(Date.now() / 1000));
          arm();
        },
        60000 - (Date.now() % 60000) + 50,
      );
    };
    arm();
    return () => clearTimeout(timer);
  }, []);
  return now;
}

/** Settings › Appearance › Layout is Cards, on every device: Home's large cards with no billboard everywhere; the menu
 *  along the top only on wide screens (a phone keeps its bar at the bottom, where the thumb is). */
export function useCards(): boolean {
  return useSettings((s) => s.layout === 'cards');
}

/** The Cards layout's top bar (the menu). */
export const topBarHeight = (u: Ui): number => u.px(124);

/** Where the section shown ends at the bottom (its `Frame.bottom`, published by its Stack from inside its tab): the
 *  shell's toasts and prompt sit above it, clear of a system tab bar the shell cannot measure from outside. */
export const shownFrame = createStore<{ bottom: number }>(() => ({ bottom: 0 }));

/** The way into Home after a first run (shell/App.tsx SetupHandoff): where the monk was on its last step, in the
 *  window (x, y, size), and a number for each hand-off. Undefined when none runs. */
export const setupHandoff = createStore<{ at?: { x: number; y: number; size: number; n: number } }>(() => ({}));

/** Focuses `key` once it exists, unless the user moved the focus meanwhile (what had it when the screen opened, such as
 *  the menu item that opened it, does not count, nor a focus code moved with no key since: norigin gives the focus of
 *  the card that opened the page, gone with the old page, to the new page's first child, its Back button). Once: a
 *  later key moves the focus only if what has it is gone. So a screen passes its real first focus, or undefined until
 *  it knows it: a provisional one (the first row that answered, then Play once the hero is known) would move the focus
 *  twice, under keys the user already pressed. */
export function useInitialFocus(key: string | undefined, ready = true): void {
  const [s] = useState(() => ({ before: getCurrentFocusKey(), moves: userMoves(), done: false }));
  useEffect(() => {
    if (!key || !ready) return undefined;
    if (s.done) {
      const cur = getCurrentFocusKey();
      if (cur && doesFocusableExist(cur)) return undefined;
    }
    let frames = 0;
    let raf = 0;
    const tick = (): void => {
      const cur = getCurrentFocusKey();
      if (userMoves() !== s.moves && cur && cur !== s.before && cur !== SCREEN_FOCUS && doesFocusableExist(cur)) {
        s.done = true;
        return;
      }
      if (doesFocusableExist(key)) {
        s.done = true;
        void setFocus(key);
        return;
      }
      if (++frames < 300) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [key, ready]);
}

/** Once the overlay `id` (its keys start with it) has left and given the focus back: a focus left on nothing, since what
 *  opened it is gone, goes to `to()`'s key. Nothing when the focus is on something of the page. */
export function refocus(id: string, to: () => string): void {
  let frames = 0;
  const tick = (): void => {
    const cur = getCurrentFocusKey();
    const on = !!cur && doesFocusableExist(cur);
    if (on && cur.indexOf(id) !== 0) return;
    const key = on ? undefined : to();
    if (key && doesFocusableExist(key)) void setFocus(key);
    else if (++frames < 60) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** Pushes a screen after saving this one's restore state. */
export function pushFrom<S>(save: (s: S) => void, state: S, ...to: Parameters<typeof nav.push>): void {
  save(state);
  nav.push(...to);
}

/** Opens a title's page, a series' on `season`: it draws its header from `t` at once and its detail and art start now
 *  (`openTitle`). */
export function showTitle(t: Title, season?: number): void {
  openTitle(t);
  nav.push('title', season !== undefined ? { id: t.id, season } : { id: t.id });
}
