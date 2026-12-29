// App state: settings, sources, user data and the catalog. Hooks select a slice, so a screen re-renders only when it changes.
import { useCallback, useEffect, useState } from 'react';
import { useLatest } from '../nav/keys';
import { useStore } from 'zustand';
import type { Title } from '@monktv/catalog';
import { lru } from '../platform';
import { getCatalog, lists, openGroups, profiles, settings, sources, update, user } from './app';
import { currentOf, type Profile, type ProfilesState } from './profiles';
import type { OpenGroups, Settings } from './settings';
import type { SourcesState } from './sources';
import type { UserState } from './user';
import type { ListsState } from './lists';
import type { UpdateState } from './update';

export {
  settings,
  sources,
  user,
  lists,
  profiles,
  update,
  adultShown,
  onAdultShown,
  openGroups,
  openGroup,
  closeGroup,
  switchProfile,
  removeProfile,
  getCatalog,
  useCatalog,
  perCatalog,
  savedPages,
  startApp,
  openTitle,
  openedTitle,
  warmTitle,
  coolTitle,
  warmCards,
  recentHeroes,
  rememberHero,
  finishSetup,
  startProfile,
  cancelProfile,
  isAdding,
} from './app';
export {
  MAX_CUSTOM,
  moveName,
  rowHidden,
  toggleRow,
  type CustomRow,
  type HomePrefs,
  type OpenGroups,
  type Settings,
} from './settings';
export { minutesLeft, stillToAir, titleKey, type ContinueEntry, type UserEntry } from './user';
export { RELEASE_PAGE, type UpdateState } from './update';
export { FAVOURITES, WATCHLIST, type ListInfo } from './lists';
export { canPlay, playable } from './sources';
export { countHas, knownHas, lookupHas, shownList, useAvailable } from './available';
export type { Entry as SourceItem } from './sources';
export {
  AVATAR_COLORS,
  AVATAR_GROUPS,
  AVATAR_IDS,
  MAX_PROFILES,
  PROFILE_NAME_MAX,
  type AvatarId,
  openOncePicked,
  pickerAdds,
  stepsOf,
  type SetupStep,
  recentKey,
  type Profile,
} from './profiles';

export function useSettings<T>(selector: (s: Settings) => T): T {
  return useStore(settings, selector);
}
/** Whether the one-time hint `id` is still to show to this profile, and the call that marks it seen. */
export function useHint(id: string): [boolean, () => void] {
  const due = useStore(settings, (s) => s.loaded && s.hints.indexOf(id) < 0);
  const seen = useCallback(() => {
    const h = settings.getState().hints;
    if (h.indexOf(id) < 0) settings.update({ hints: h.concat(id) });
  }, [id]);
  return [due, seen];
}
export function useSources<T>(selector: (s: SourcesState) => T): T {
  return useStore(sources, selector);
}
/** Re-renders when the user data changes; read it with `user.*` inside the selector or after. */
export function useUser<T>(selector: (s: UserState) => T): T {
  return useStore(user, selector);
}
/** Re-renders when the user's lists change; read them with `lists.*` inside the selector or after (the Watchlist also
 *  needs `useUser`). */
export function useLists<T>(selector: (s: ListsState) => T): T {
  return useStore(lists, selector);
}
export function useProfiles<T>(selector: (s: ProfilesState) => T): T {
  return useStore(profiles, selector);
}
export function useUpdate<T>(selector: (s: UpdateState) => T): T {
  return useStore(update, selector);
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
/** The locked live groups opened this session, by source id. */
export function useOpenGroups(): OpenGroups {
  return useStore(openGroups);
}

/** IMDb scores of the last titles asked for, by title id (null: IMDb has none). */
const imdbScores = lru<string, number | null>(300);
/** The title's IMDb score, asked once the title has stayed `wait` ms (never during a held key).
 *  Undefined until known, null when IMDb has none or the request failed. Asked once per title (a detail that comes
 *  later does not ask again), so a score never goes away and comes back. */
export function useImdbRating(t: Title | undefined, wait = 400): number | null | undefined {
  const key = t ? t.id : '';
  const [score, setScore] = useState<number | null | undefined>(() => imdbScores.get(key));
  const latest = useLatest(t);
  useEffect(() => {
    const title = latest.current;
    if (!title) return setScore(undefined);
    const kept = imdbScores.get(key);
    if (kept !== undefined) return setScore(kept);
    setScore(undefined);
    const ctl = new AbortController();
    const go = setTimeout(() => {
      // The latest: a detail that came meanwhile brings the IMDb id.
      getCatalog()
        .imdbRating(latest.current ?? title, ctl.signal)
        .then(
          (v) => {
            imdbScores.set(key, v ?? null);
            if (!ctl.signal.aborted) setScore(v ?? null);
          },
          () => {
            if (!ctl.signal.aborted) setScore(null);
          },
        );
    }, wait);
    return () => {
      clearTimeout(go);
      ctl.abort();
    };
  }, [key, wait]);
  return score;
}
