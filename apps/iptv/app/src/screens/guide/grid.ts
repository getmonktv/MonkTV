// EPG grid model (DESIGN §5.5, §5.6 Guide row): a horizontal window snapped to 30 min (2 h wide on TV), programmes per row
// found by binary search over the EpgWindow arrays, the now-line at about 1/3 of the width. No nested horizontal scroller:
// the window start moves instead. Pure functions.
import type { EpgWindow } from '../../contracts';

export const SNAP_SEC = 30 * 60;
export const TV_WIDTH_SEC = 2 * 3600;

export const snap = (t: number, step = SNAP_SEC): number => Math.floor(t / step) * step;

/** Window start that puts `now` at ~1/3 of the width, snapped down to 30 min. */
export function openingStart(nowSec: number, widthSec = TV_WIDTH_SEC): number {
  return snap(nowSec - widthSec / 3);
}
/** Shifted window start (±30 min per step), never past `minStart` when given. */
export function shiftStart(start: number, steps: number, minStart?: number): number {
  const s = snap(start) + steps * SNAP_SEC;
  return minStart !== undefined ? Math.max(snap(minStart), s) : s;
}
/** Now-line position as a fraction of the window width, or undefined when now is outside it. */
export function nowLine(nowSec: number, start: number, widthSec = TV_WIDTH_SEC): number | undefined {
  const f = (nowSec - start) / widthSec;
  return f >= 0 && f <= 1 ? f : undefined;
}

/** Index of channel `ch` in an EpgWindow (its `ch` array is in request order, so a Map is built once per window). */
export function channelSlots(w: EpgWindow): Map<number, number> {
  const m = new Map<number, number>();
  for (let k = 0; k < w.ch.length; k++) m.set(w.ch[k]!, k);
  return m;
}

/**
 * Programmes of window slot `k` overlapping [from, to): returns the half-open index range [a, b) into start/stop/title.
 * O(log n) per row: binary search on `stop` (programmes are sorted and non-overlapping after the ingest dedupe pass).
 */
export function programmesIn(w: EpgWindow, k: number, from: number, to: number): [number, number] {
  const lo0 = w.offsets[k] ?? 0, hi0 = w.offsets[k + 1] ?? lo0;
  // first programme whose stop > from
  let lo = lo0, hi = hi0;
  while (lo < hi) { const m = (lo + hi) >> 1; if (w.stop[m]! > from) hi = m; else lo = m + 1; }
  const a = lo;
  // first programme whose start >= to
  lo = a; hi = hi0;
  while (lo < hi) { const m = (lo + hi) >> 1; if (w.start[m]! < to) lo = m + 1; else hi = m; }
  return [a, lo];
}

/** Programme index in [a, b) that contains time `t`, else the nearest one, else -1. */
export function programmeAt(w: EpgWindow, a: number, b: number, t: number): number {
  if (a >= b) return -1;
  let lo = a, hi = b;
  while (lo < hi) { const m = (lo + hi) >> 1; if (w.stop[m]! > t) hi = m; else lo = m + 1; }
  return Math.min(lo, b - 1);
}

/** Cell geometry inside the window, as fractions of the width (clipped). */
export function cellBox(start: number, stop: number, from: number, widthSec = TV_WIDTH_SEC): { left: number; width: number } {
  const l = Math.max(start, from), r = Math.min(stop, from + widthSec);
  return { left: (l - from) / widthSec, width: Math.max(0, r - l) / widthSec };
}

/** A separator row as a header, with Live's rule: the name without its decoration, or as it is when nothing is left. */
export const separatorLabel = (name: string): string => name.replace(/^[\s\-=_*~#.•★⭐]+|[\s\-=_*~#.•★⭐]+$/gu, '') || name;
