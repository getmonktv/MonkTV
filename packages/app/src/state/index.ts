// App state: settings, sources, user data and the catalog. Hooks select a slice, so a screen re-renders only when it changes.
import { useStore } from 'zustand';
import { getAccounts, profiles, settings, sources, user } from './app';
import { currentOf, type Profile, type ProfilesState } from './profiles';
import type { Settings } from './settings';
import type { SourcesState } from './sources';
import type { UserState } from './user';
import type { AccountsState } from './accounts';

export {
  settings,
  sources,
  user,
  profiles,
  adultShown,
  switchProfile,
  removeProfile,
  getCatalog,
  useCatalog,
  startApp,
  openTitle,
  openedTitle,
  recentHeroes,
  rememberHero,
  finishSetup,
  getAccounts,
  setPlaying,
} from './app';
export { scrobbler, type Account, type Accounts, type AccountsState, type Login, type TrackerId } from './accounts';
export type { DeviceCode } from './trackers';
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
export type { Entry as SourceItem, SourcesState } from './sources';
export { AVATAR_COLORS, MAX_PROFILES, recentKey, type Profile, type ProfilesState } from './profiles';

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
export function useProfiles<T>(selector: (s: ProfilesState) => T): T {
  return useStore(profiles, selector);
}
/** The profile in use. */
export function useProfile(): Profile {
  return useStore(profiles, currentOf);
}
/** The profile in use is a kids one. */
export function useKids(): boolean {
  return useStore(profiles, (s) => !!currentOf(s).kids);
}
/** Adult content shows (`adultShown`), re-rendering when it changes. */
export function useAdultShown(): boolean {
  const on = useStore(settings, (s) => s.showAdult);
  const kids = useKids();
  return on && !kids;
}
/** The Trakt and SIMKL accounts (none: the build has no keys for them). */
export function useAccounts<T>(selector: (s: AccountsState) => T): T {
  return useStore(getAccounts(), selector);
}
