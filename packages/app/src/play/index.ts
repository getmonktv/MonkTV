// The app's play controller, wired to this build's player and sources. Screens call it; nothing else opens a stream.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useStore } from 'zustand';
import type { PlaybackState } from '@monktv/player/types';
import { playback, support } from '@monktv/player';
import { findAll } from '@monktv/sources';
import { getCatalog, settings, sources, user } from '../state/app';
import { createPlayController, type PlayState } from './controller';

export * from './controller';
export { playStrings } from './strings';

export const player = createPlayController({
  playback,
  support,
  sources: () => sources.enabled(),
  findAll,
  user,
  beforeOpen: () => sources.stopSync(),
  catalog: getCatalog,
  checkInUse: () => settings.getState().checkInUse,
});

export function usePlay<T>(selector: (s: PlayState) => T): T {
  return useStore(player, selector);
}

/** The player's own state (status, position, tracks), for the player screen. */
export { playback };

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
