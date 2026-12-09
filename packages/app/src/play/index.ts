// The app's play controller, wired to this build's player and sources. Screens call it; nothing else opens a stream.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useStore } from 'zustand';
import type { Playback, PlaybackState } from '@monktv/player/types';
import { browser, controls, pip, playback as own, support } from '@monktv/player';
import { findAll, type TitleQuery } from '@monktv/sources';
import { platform } from '../platform';
import { getCatalog, settings, sources, user } from '../state/app';
import { createPlayController, orderSubtitles, type PlayMessage, type PlayState } from './controller';

export * from './controller';
export { playStrings } from './strings';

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
  // Only where the engine lists subtitle files: elsewhere nothing waits for the add-ons.
  ...(controls.subtitleFiles
    ? {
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
      }
    : {}),
  user,
  beforeOpen: () => sources.stopSync(),
  catalog: getCatalog,
  checkInUse: () => settings.getState().checkInUse,
  pick: () => settings.getState(),
});

export function usePlay<T>(selector: (s: PlayState) => T): T {
  return useStore(player, selector);
}

/** The player's own state (status, position, tracks) and what changes how the open stream plays, for the player
 *  screen. Without open or lend: `player` alone opens a stream (oxlint's monktv/no-playback keeps it so). */
export const playback: Omit<Playback, 'open' | 'lend'> = own;
export { controls, pip };

const subscribe = (cb: () => void): (() => void) => playback.subscribe(() => cb());

/** A slice of the player's state, without re-rendering on every time update: only when `same` says it changed. */
export function usePlayback<T>(select: (s: PlaybackState) => T, same: (a: T, b: T) => boolean = Object.is): T {
  const sel = useRef(select);
  sel.current = select;
  const eq = useRef(same);
  eq.current = same;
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
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!buffering) {
      setWaiting(false);
      return undefined;
    }
    const timer = setTimeout(() => setWaiting(true), WAIT_MS);
    return () => clearTimeout(timer);
  }, [buffering]);
  return waiting;
}

/** How a toast says why nothing played: nothing to play is no error (Still, the red Play); the rest is One eye open
 *  (docs/design.md › Moods and states). */
export const messageTone = (m: PlayMessage): 'still' | 'error' =>
  m === 'no-sources' || m === 'nothing-found' ? 'still' : 'error';
