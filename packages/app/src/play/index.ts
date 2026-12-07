// The app's play controller, wired to this build's player and sources. Screens call it; nothing else opens a stream.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useStore } from 'zustand';
import type { PlaybackState } from '@monktv/player/types';
import { browser, controls, pip, playback, support } from '@monktv/player';
import { findAll, type TitleQuery } from '@monktv/sources';
import { platform } from '../platform';
import { getAccounts, getCatalog, setPlaying, settings, sources, user } from '../state/app';
import { scrobbler } from '../state/accounts';
import { createPlayController, pickSubtitles, type PlayState } from './controller';

export * from './controller';
export { playStrings } from './strings';

export const player = createPlayController({
  playback,
  support,
  browser,
  sources: () => sources.enabled(),
  findAll,
  subtitles: async (q: TitleQuery, signal: AbortSignal) => {
    const list = await sources.withAddons();
    const all = await Promise.all(list.map((s) => s.subtitles?.(q, signal).catch(() => []) ?? []));
    // The subtitle languages chosen, the audio ones, the device's, then English.
    const s = settings.getState();
    const langs = (s.textLanguages === 'off' ? [] : s.textLanguages).concat(s.audioLanguages, [platform.locale, 'en']);
    return pickSubtitles(([] as Parameters<typeof pickSubtitles>[0]).concat(...all), langs);
  },
  user,
  beforeOpen: () => sources.stopSync(),
  catalog: getCatalog,
  checkInUse: () => settings.getState().checkInUse,
});

// What plays reaches the Trakt and SIMKL accounts (scrobbles); their syncs wait while a title plays.
const scrobble = scrobbler((action, w, progress) => getAccounts().scrobble(action, w, progress));
const watching = () => {
  const p = player.getState().playing;
  return p && p.kind === 'title' ? p : undefined;
};
setPlaying(() => !!watching());
const report = (): void => {
  const p = watching();
  const s = playback.state();
  scrobble(
    p && !s.live
      ? {
          key: p.userKey,
          title: p.title,
          ...(p.season !== undefined && p.episode !== undefined ? { season: p.season, episode: p.episode } : {}),
        }
      : undefined,
    s.status,
    s.position,
    s.duration,
  );
};
playback.subscribe(report);
player.subscribe(report);

export function usePlay<T>(selector: (s: PlayState) => T): T {
  return useStore(player, selector);
}

/** The player's own state (status, position, tracks), for the player screen. */
export { controls, pip, playback };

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
