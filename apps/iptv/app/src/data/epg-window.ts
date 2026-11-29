// now/next of one channel in the packed answer of data.epg.nowNext (slot = the channel's position in `ch`).
import type { EpgWindow } from '../contracts';

export interface Programme { start: number; stop: number; title: string }

export function nowNextAt(w: EpgWindow, k: number): { now?: Programme; next?: Programme } {
  const a = w.offsets[k] ?? 0, b = w.offsets[k + 1] ?? a;
  const p = (j: number): Programme => ({ start: w.start[j]!, stop: w.stop[j]!, title: w.title[j] ?? '' });
  return { ...(b > a ? { now: p(a) } : {}), ...(b - a > 1 ? { next: p(a + 1) } : {}) };
}

/** Every programme of one channel in a packed answer, in order. */
export function programmesAt(w: EpgWindow, k: number): Programme[] {
  const out: Programme[] = [];
  for (let j = w.offsets[k] ?? 0; j < (w.offsets[k + 1] ?? 0); j++) out.push({ start: w.start[j]!, stop: w.stop[j]!, title: w.title[j] ?? '' });
  return out;
}
