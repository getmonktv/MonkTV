// App state: settings, sources, user data and the catalog. Hooks select a slice, so a screen re-renders only when it changes.
import { useStore } from 'zustand';
import { settings, sources, user } from './app';
import type { Settings } from './settings';
import type { SourcesState } from './sources';
import type { UserState } from './user';

export {
  settings,
  sources,
  user,
  getCatalog,
  useCatalog,
  startApp,
  openTitle,
  openedTitle,
  recentHeroes,
  rememberHero,
  getStartedDone,
  endGetStarted,
} from './app';
export {
  DEFAULT_SETTINGS,
  MAX_CUSTOM,
  groupHidden,
  moveName,
  orderNames,
  type CustomRow,
  type GroupPrefs,
  type HomePrefs,
  type Settings,
} from './settings';
export {
  channelKey,
  minutesLeft,
  titleKey,
  type ChannelSnap,
  type ContinueEntry,
  type LastUsed,
  type NextRef,
  type UserEntry,
} from './user';
export type { SourcesState } from './sources';

export function useSettings<T>(selector: (s: Settings) => T): T {
  return useStore(settings, selector);
}
export function useSources<T>(selector: (s: SourcesState) => T): T {
  return useStore(sources, selector);
}
/** Re-renders when the user data changes; read it with `user.*` inside the selector or after. */
export function useUser<T>(selector: (s: UserState) => T): T {
  return useStore(user, selector);
}
