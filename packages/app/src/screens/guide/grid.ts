// The Guide's time axis: a window (90 min on phones, 2 h elsewhere) snapped to 30 min, the programme at a time by
// binary search, the now line, the days a guide covers, and what OK does on a programme. Pure functions; `win` is the
// window's width in seconds.
import type { Channel, Programme } from '@monktv/sources';

export const SNAP_SEC = 30 * 60;
/** How far the window moves from now, either way. */
export const RANGE_SEC = 7 * 86400;

export const snap = (t: number): number => Math.floor(t / SNAP_SEC) * SNAP_SEC;

/** The window's width: 90 min on stacked (phone) screens, 2 h elsewhere. */
export const windowSec = (stacked: boolean): number => (stacked ? 90 : 120) * 60;

/** The window that opens with now 10 to 40 min into it. */
export const openingStart = (now: number): number => snap(now - 600);

/** The window moved by `steps` × 30 min, kept within RANGE_SEC of now. */
export function shiftStart(start: number, steps: number, now: number, win: number): number {
  const s = snap(start) + steps * SNAP_SEC;
  return Math.max(snap(now - RANGE_SEC), Math.min(snap(now + RANGE_SEC - win), s));
}

/** Where now is in the window (0..1), or undefined outside it. */
export function nowLine(now: number, start: number, win: number): number | undefined {
  const f = (now - start) / win;
  return f >= 0 && f <= 1 ? f : undefined;
}

/** A programme's box in the window, as fractions of its width (clipped). */
export function cellBox(p: Programme, start: number, win: number): { left: number; width: number } {
  const l = Math.max(p.start, start),
    r = Math.min(p.end, start + win);
  return { left: (l - start) / win, width: Math.max(0, r - l) / win };
}

/** The window start that shows `p` well enough: unchanged when a third of it (or of the window) is visible; else the
 *  window moves 30 min at a time until it shows whole, or starts at the window's edge. */
export function revealStart(p: Programme, start: number, now: number, win: number): number {
  const seen = (s: number): number => Math.max(0, Math.min(p.end, s + win) - Math.max(p.start, s));
  const enough = Math.min(p.end - p.start, win) / 3;
  if (seen(start) >= enough) return start;
  let s = start;
  for (let i = 0; i < 48; i++) {
    const dir = p.start >= s + win || (p.end > s + win && p.start > s) ? 1 : p.start < s ? -1 : 0;
    if (!dir) break;
    const next = shiftStart(s, dir, now, win);
    if (next === s) break;
    s = next;
    if (seen(s) >= Math.min(p.end - p.start, win) || (dir > 0 && p.start <= s + SNAP_SEC && p.start >= s)) break;
  }
  return s;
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

/** Whether the channel keeps `p` for catch-up (it ended, within its catch-up days). */
export const kept = (channel: Channel, p: Programme, now: number): boolean =>
  p.end <= now && (channel.catchupDays ?? 0) > 0 && p.start >= now - (channel.catchupDays ?? 0) * 86400;

/** What OK (or a tap) on a programme does: play live (on air, or no programme), play its catch-up (past and kept), or
 *  show the channel's schedule at it. */
export type OkAction = { play: 'live' } | { play: 'catchup' } | { info: true };

export function okAction(channel: Channel, p: Programme | undefined, now: number): OkAction {
  if (!p || (p.start <= now && p.end > now)) return { play: 'live' };
  return kept(channel, p, now) ? { play: 'catchup' } : { info: true };
}

/** Local midnight (epoch s) of the day `offset` days from the day of `t`. */
export function dayStart(t: number, offset = 0): number {
  const d = new Date(t * 1000);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset).getTime() / 1000;
}

/** The local midnights from `back` days before the day of `now` to `ahead` days after it (DST-safe). */
export function days(now: number, back: number, ahead: number): number[] {
  const out: number[] = [];
  for (let k = -back; k <= ahead; k++) out.push(dayStart(now, k));
  return out;
}

/** `hour`:00 local time on the day that starts at `midnight` (DST-safe). */
export function atHour(midnight: number, hour: number): number {
  const d = new Date(midnight * 1000);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour).getTime() / 1000;
}

/** 'today' | 'tomorrow' | 'yesterday', or undefined for another day (local time). */
export function nearDay(t: number, now: number): 'today' | 'tomorrow' | 'yesterday' | undefined {
  const diff = Math.round((dayStart(t) - dayStart(now)) / 86400);
  return diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : diff === -1 ? 'yesterday' : undefined;
}
