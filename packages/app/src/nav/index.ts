// Navigation: the stack, its hooks and the screen keys.
import { useStore } from 'zustand';
import { nav, type NavEntry, type NavState } from './store';

export {
  nav,
  createNav,
  stackKey,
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
  return useStore(nav, (s) => s.stack[s.stack.length - 1]!);
}
