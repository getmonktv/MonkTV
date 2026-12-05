// Navigation: the stack, its hooks and the screen keys.
import { createContext, useContext } from 'react';
import { useStore } from 'zustand';
import { nav, shownStack, type NavEntry, type NavState } from './store';

export {
  nav,
  createNav,
  stackKey,
  shownStack,
  type Nav,
  type NavEntry,
  type NavState,
  type Params,
  type ScreenId,
  type BackResult,
} from './store';
export { useKey, useBack } from './keys';

export function useNav<T>(selector: (s: NavState) => T): T {
  return useStore(nav, selector);
}

/** The entry on top of the stack. */
export function useTop(): NavEntry {
  return useStore(nav, (s) => {
    const stack = shownStack(s);
    return stack[stack.length - 1]!;
  });
}

/** Set by the stack that draws a screen: whether its entry sits above the root of its own stack. A hidden tab's pages
 *  keep their answer when another section's stack changes (the shown stack's length would not). */
export const PushedContext = createContext(false);
/** The key of the nav entry whose screen this is (0 outside a stack): it outlives the screen's remounts. */
export const EntryContext = createContext(0);
export function usePushed(): boolean {
  return useContext(PushedContext);
}
