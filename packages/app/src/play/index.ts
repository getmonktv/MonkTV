// The app's play controller, wired to this build's player and sources. Screens call it; nothing else opens a stream.
import { useCallback, useRef, useSyncExternalStore } from 'react';
import { useLatest } from '../nav/keys';
import { useStore } from 'zustand';
import type { Playback, PlaybackState } from '@monktv/player/types';
import { browser, controls, pip, playback as own, support } from '@monktv/player';
import { findAll, type TitleQuery } from '@monktv/sources';
import { platform } from '../platform';
import { useAfter } from '../ui/motion';
import { adultShown, getCatalog, onAdultShown, openGroups, profiles, settings, sources, user } from '../state/app';
import { groupHidden, groupShut } from '../state/settings';
import { createPlayController, orderSubtitles, type PlayMessage, type PlayState } from './controller';

export * from './controller';
export { cannotPlay, playStrings } from './strings';

/** The profile's subtitle languages in order of preference: the subtitle ones chosen, the audio ones, the device's,
 *  then English. */
export const subtitleLanguages = (s: {
  textLanguages: readonly string[] | 'off';
  audioLanguages: readonly string[];
}): string[] => (s.textLanguages === 'off' ? [] : s.textLanguages).concat(s.audioLanguages, [platform.locale, 'en']);

export const player = createPlayController({
  playback: own,
  support,
  browser,
  sources: () => sources.enabled(),
  findAll,
  subtitles: async (q: TitleQuery, signal: AbortSignal) => {
    const list = await sources.withAddons();
    const all = await Promise.all(
      list.map((s) =>
        (s.subtitles?.(q, signal) ?? Promise.resolve([])).then(
          (l) => l.map((x) => ({ ...x, from: s.entry.name })),
          () => [],
        ),
      ),
    );
    return orderSubtitles(all.flat(), subtitleLanguages(settings.getState()));
  },
  user,
  beforeOpen: () => sources.stopSync(),
  catalog: getCatalog,
  checkInUse: () => settings.getState().checkInUse,
  pick: () => settings.getState(),
});

// The channel watched before is not offered to another profile, nor once it no longer shows.
profiles.subscribe((s, was) => {
  if (s.current !== was.current) player.forget();
});
const forgetHidden = (): void =>
  player.forget((id, c) => {
    const groups = settings.getState().groups[id];
    return (
      (!!c.adult && !adultShown()) ||
      groupHidden(c.group, groups) ||
      groupShut(c.group, groups, openGroups.getState()[id])
    );
  });
onAdultShown(forgetHidden);
settings.subscribe((s, was) => {
  if (s.groups !== was.groups) forgetHidden();
});

export function usePlay<T>(selector: (s: PlayState) => T): T {
  return useStore(player, selector);
}

/** The player's own state (status, position, tracks) and what changes how the open stream plays, for the player
 *  screen. Without open or lend: `player` alone opens a stream (oxlint's monktv/no-playback keeps it so). */
export const playback: Omit<Playback, 'open' | 'lend'> = own;
export { controls, pip };

/** The device stays awake while a stream opens or plays, wherever it shows (the player, Live's preview). */
let awake = false;
const wake = (): void => {
  const s = own.state().status;
  const on = player.getState().working || s === 'opening' || s === 'playing' || s === 'buffering';
  if (on === awake) return;
  awake = on;
  platform.keepAwake(on);
};
player.subscribe(wake);
own.subscribe(wake);
player.subscribe((s, was) => {
  if (s.working !== was.working) sources.setPlayWorking(s.working);
});

const subscribe = (cb: () => void): (() => void) => playback.subscribe(() => cb());

/** A slice of the player's state, without re-rendering on every time update: only when `same` says it changed. */
export function usePlayback<T>(select: (s: PlaybackState) => T, same: (a: T, b: T) => boolean = Object.is): T {
  const sel = useLatest(select);
  const eq = useLatest(same);
  const last = useRef<{ v: T } | undefined>(undefined);
  const get = useCallback((): T => {
    const v = sel.current(playback.state());
    if (last.current && eq.current(last.current.v, v)) return last.current.v;
    last.current = { v };
    return v;
  }, []);
  return useSyncExternalStore(subscribe, get, get);
}

const WAIT_MS = 3000;
/** True once `buffering` has lasted 3 s: the player and the preview then say they wait for the stream. */
export function useWaiting(buffering: boolean): boolean {
  return useAfter(buffering, WAIT_MS);
}

/** How a toast says why nothing played: nothing to play is no error (Still, the red Play); the rest is One eye open
 *  (docs/design.md › Moods and states). */
export const messageTone = (m: PlayMessage): 'still' | 'error' =>
  m === 'no-sources' || m === 'nothing-found' ? 'still' : 'error';
