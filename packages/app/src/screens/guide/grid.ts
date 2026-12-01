// The Guide's time axis: a 2 h window snapped to 30 min, the programme at a time by binary search, the now line, and
// what OK does on a programme. Pure functions.
import type { Channel, Programme } from '@monktv/sources';

export const SNAP_SEC = 30 * 60;
export const WIDTH_SEC = 2 * 3600;
/** How far the window moves from now, either way. */
export const RANGE_SEC = 7 * 86400;

export const snap = (t: number): number => Math.floor(t / SNAP_SEC) * SNAP_SEC;

/** The window that opens with now at about a third of its width. */
export const openingStart = (now: number): number => snap(now - WIDTH_SEC / 3);

/** The window moved by `steps` × 30 min, kept within RANGE_SEC of now. */
export function shiftStart(start: number, steps: number, now: number): number {
  const s = snap(start) + steps * SNAP_SEC;
  return Math.max(snap(now - RANGE_SEC), Math.min(snap(now + RANGE_SEC), s));
}

/** Where now is in the window (0..1), or undefined outside it. */
export function nowLine(now: number, start: number): number | undefined {
  const f = (now - start) / WIDTH_SEC;
  return f >= 0 && f <= 1 ? f : undefined;
}

/** A programme's box in the window, as fractions of its width (clipped). */
export function cellBox(p: Programme, start: number): { left: number; width: number } {
  const l = Math.max(p.start, start),
    r = Math.min(p.end, start + WIDTH_SEC);
  return { left: (l - start) / WIDTH_SEC, width: Math.max(0, r - l) / WIDTH_SEC };
}

/** Index of the programme on at `t` in a sorted list, else the nearest one after it, else the last; -1 when empty. */
export function programmeAt(list: readonly Programme[], t: number): number {
  if (!list.length) return -1;
  let lo = 0,
    hi = list.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (list[m]!.end > t) hi = m;
    else lo = m + 1;
  }
  return Math.min(lo, list.length - 1);
}

/** What OK on a programme does: play live (on air), play its catch-up (past and kept), or why it cannot. */
export type OkAction = { play: 'live' } | { play: 'catchup' } | { cannot: 'future' | 'no-catchup' };

export function okAction(channel: Channel, p: Programme | undefined, now: number): OkAction {
  if (!p || (p.start <= now && p.end > now)) return { play: 'live' };
  if (p.start > now) return { cannot: 'future' };
  const days = channel.catchupDays ?? 0;
  return days > 0 && p.start >= now - days * 86400 ? { play: 'catchup' } : { cannot: 'no-catchup' };
}

/** 'today' | 'tomorrow' | 'yesterday', or undefined for another day (local time). */
export function nearDay(t: number, now: number): 'today' | 'tomorrow' | 'yesterday' | undefined {
  const day = (x: number): number => {
    const d = new Date(x * 1000);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  const diff = Math.round((day(t) - day(now)) / 86400000);
  return diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : diff === -1 ? 'yesterday' : undefined;
}
