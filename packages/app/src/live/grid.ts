// The TV guide's time axis: one continuous timeline a week either way of now, seen through a window as wide as the
// screen leaves it at a fixed scale (4 dp a minute on TVs, 3.2 on phones) that a finger drags and the remote's focus
// pushes; the rows render only the programmes of a span around the window. The programme at a time by binary search,
// the now line, the days a guide covers, and what OK does on a programme. Pure functions; times in epoch s, `win` is
// the window's width in seconds.
import type { Channel, Guide, Programme } from '@monktv/sources';

export const SNAP_SEC = 30 * 60;
/** How far the window moves from now, either way. */
export const RANGE_SEC = 7 * 86400;

export const snapTime = (t: number): number => Math.floor(t / SNAP_SEC) * SNAP_SEC;
const snapUp = (t: number): number => Math.ceil(t / SNAP_SEC) * SNAP_SEC;

/** The window's width (s) for `px` of timeline at `ppm` px a minute; at least half an hour. */
export const windowSec = (px: number, ppm: number): number => Math.max(SNAP_SEC, Math.round((px / ppm) * 60));

/** The window that opens with now `lead` s into it (the now line 30 dp after the left edge). */
export const openingStart = (now: number, lead: number): number => now - lead;

/** The start of a window that follows the clock: the same while it shows now, then opened at now again. */
export const followStart = (start: number, now: number, win: number, lead: number): number =>
  nowLine(now, start, win) === undefined ? openingStart(now, lead) : start;

/** A window start kept within RANGE_SEC of now. */
export const clampStart = (start: number, now: number, win: number): number =>
  Math.max(snapTime(now - RANGE_SEC), Math.min(snapTime(now + RANGE_SEC - win), start));

/** `t` kept inside the window [start, start + win). */
export const inWindow = (t: number, start: number, win: number): number =>
  Math.max(start, Math.min(start + win - 1, t));

/** The window moved by `steps` × 30 min from the half hour it starts in (or after, going back), kept in range. */
export function shiftStart(start: number, steps: number, now: number, win: number): number {
  return clampStart((steps > 0 ? snapTime(start) : snapUp(start)) + steps * SNAP_SEC, now, win);
}

/** The span the rows render: the window and half a window on each side, on whole hours. It changes only once the window
 *  leaves it (`inSpan`), so a drag renders the rows' programmes again about once an hour of time, not on each frame. */
export function spanOf(start: number, win: number): { from: number; to: number } {
  return { from: Math.floor((start - win / 2) / 3600) * 3600, to: Math.ceil((start + win * 1.5) / 3600) * 3600 };
}
export const inSpan = (start: number, win: number, from: number, to: number): boolean =>
  start >= from && start + win <= to;

/** Where now is in the window (0..1), or undefined outside it. */
export function nowLine(now: number, start: number, win: number): number | undefined {
  const f = (now - start) / win;
  return f >= 0 && f <= 1 ? f : undefined;
}

/** The part of `p` inside the window [l, r) in s (r <= l: none). */
export const clipped = (p: Programme, start: number, win: number): [number, number] => [
  Math.max(p.start, start),
  Math.min(p.end, start + win),
];

/** The window start that shows `p` (the remote's focus moved to it): unchanged when it is whole in the window, or a
 *  third of a longer one is; else the least move that shows it whole (its start when it is longer than the window), on
 *  half hours. */
export function revealStart(p: Programme, start: number, now: number, win: number): number {
  const [l, r] = clipped(p, start, win);
  const len = p.end - p.start;
  if (len <= win ? l === p.start && r === p.end : r - l >= win / 3) return start;
  let s: number;
  if (len > win) s = snapTime(p.start);
  else if (p.start < start) s = snapTime(p.start);
  else s = Math.min(snapUp(p.end - win), p.start);
  return clampStart(s, now, win);
}

/** The speed (px/ms) a fling keeps after `ms` more ms (iOS's normal deceleration); below `GLIDE_STOP` it stops. */
export const glide = (v: number, ms: number): number => v * Math.pow(0.998, ms);
export const GLIDE_STOP = 0.02;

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

/** The programme the ring is on at `t`, when the window shows some of it: not in a hole that goes past its edges. */
export function programmeShown(
  list: readonly Programme[],
  t: number,
  start: number,
  win: number,
): Programme | undefined {
  const p = list[programmeAt(list, inWindow(t, start, win))];
  if (!p) return undefined;
  const [l, r] = clipped(p, start, win);
  return l < r ? p : undefined;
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

/** A channel's programmes on the day that starts at `day` (a local midnight); [] without a guide or while its page
 *  is not read. */
export const dayProgrammes = (g: Guide | null | undefined, id: string, day: number): Programme[] =>
  (g && g.window(id, day, dayStart(day, 1))) || [];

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
