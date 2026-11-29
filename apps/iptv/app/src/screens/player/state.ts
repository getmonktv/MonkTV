// What the Player reads from the PlaybackController: everything except the clock (it changes about 4 times a second and
// re-renders only the position), and the OK key counted once while it is held.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore, type RefObject } from 'react';
import type { KeyMap, PlaybackController, PlaybackState } from '../../contracts';
import type { KeyInfo } from '../live/keys';

type PlainState = Omit<PlaybackState, 'currentTime' | 'duration'>;

function sameButTime(a: PlaybackState, b: PlaybackState): boolean {
  if (a === b) return true;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof PlaybackState>;
  keys.delete('currentTime');
  keys.delete('duration');
  return Array.from(keys).every((k) => Object.is(a[k], b[k]));
}

/** The playback state without its time. */
export function usePlayback(p: PlaybackController): PlainState {
  const on = useCallback((cb: () => void) => p.on(cb), [p]);
  const get = useMemo(() => {
    let last = p.state();
    return () => {
      const s = p.state();
      if (!sameButTime(last, s)) last = s;
      return last;
    };
  }, [p]);
  return useSyncExternalStore(on, get, get);
}

/** The position and the duration in whole seconds (a duration that is not known yet is NaN). */
export function usePosition(p: PlaybackController): { at: number; duration: number } {
  const on = useCallback((cb: () => void) => p.on(cb), [p]);
  const at = useSyncExternalStore(on, () => Math.floor(p.state().currentTime));
  const duration = useSyncExternalStore(on, () => Math.floor(p.state().duration));
  return { at, duration };
}

/** Longer than the delay before a held key repeats. A release that never arrives blocks OK only for this long. */
const HELD_MS = 1000;
interface KeyupTarget {
  addEventListener(t: 'keyup', cb: (e: { keyCode?: number; key?: string }) => void): void;
  removeEventListener(t: 'keyup', cb: (e: { keyCode?: number; key?: string }) => void): void;
}

/** True for an OK that only repeats the one being held: by its repeat flag, and without one (not every remote sets it)
 *  while no release came since the last one. Call it once for every OK. */
export function useHeldOk(host: RefObject<unknown>, keys: KeyMap): (k: KeyInfo) => boolean {
  const last = useRef(-Infinity);
  useEffect(() => {
    const doc = (host.current as { ownerDocument?: KeyupTarget } | null)?.ownerDocument;
    if (!doc) return undefined;
    const up = (e: { keyCode?: number; key?: string }): void => { if (keys.action(e) === 'ok') last.current = -Infinity; };
    doc.addEventListener('keyup', up);
    return () => doc.removeEventListener('keyup', up);
  }, [host, keys]);
  return useCallback((k) => {
    const held = k.repeat || k.at - last.current < HELD_MS;
    last.current = k.at;
    return held;
  }, []);
}

/** A button of the player, for the remote (the screen moves `focused` between them), the mouse and touch. */
export interface Action { id: string; label: string; press(): void }
/** The button `step` places after the focused one, or undefined past the ends. */
export const neighbour = <T extends Action>(list: readonly T[], id: string | undefined, step: 1 | -1): T | undefined =>
  list[list.findIndex((a) => a.id === id) + step];
