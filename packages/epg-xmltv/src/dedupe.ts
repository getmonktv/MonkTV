// Per-channel dedupe/overlap pass (DESIGN §5.6, R-data §7): sort by start, drop exact duplicates, merge same-title
// overlaps, keep-first for different-title overlaps, drop fillers.
import type { EpgProgram } from '@tuo/source-core';

export const DEFAULT_FILLERS: readonly string[] = ['EPG non disponibile', 'No information', 'Nessuna informazione'];

/** A buffered programme: `stop` 0 = missing in the document (resolved to the next start); `i` = document order. */
export interface Prog { start: number; stop: number; title: string; desc: string | undefined; i: number }

export interface DedupeOut {
  /** Programmes to deliver, in start order. */
  kept: EpgProgram[];
  /** Buffered programmes not delivered. */
  removed: number;
  /** Last delivered programme of this channel (the `tail` of the next block). */
  tail: EpgProgram | undefined;
}

/**
 * Dedupes one channel block. `tail` is the channel's last delivered programme from an earlier block (documents that
 * interleave channels): anything starting before its stop is treated as an overlap with it.
 * A same-title overlap (a source shifted by a few minutes) keeps the first entry's times, so it never pushes into the
 * next programme; a missing `desc` is taken from the dropped copy.
 */
export function dedupeChannel(ch: string, buf: Prog[], tail: EpgProgram | undefined, fillers: ReadonlySet<string>,
  w0: number, w1: number): DedupeOut {
  let sorted = true;
  for (let k = 1; k < buf.length; k++) if ((buf[k] as Prog).start < (buf[k - 1] as Prog).start) { sorted = false; break; }
  // Explicit tie-break: Array#sort is not stable before Chrome 70.
  if (!sorted) buf.sort((a, b) => a.start - b.start || a.i - b.i);
  const kept: EpgProgram[] = [];
  let removed = 0;
  let last = tail;
  for (let k = 0; k < buf.length; k++) {
    const p = buf[k] as Prog;
    let stop = p.stop;
    if (!stop) {
      for (let j = k + 1; j < buf.length; j++) { const q = buf[j] as Prog; if (q.start > p.start) { stop = q.start; break; } }
    }
    if (stop <= p.start || stop <= w0 || p.start >= w1 || fillers.has(p.title.toLowerCase())) { removed++; continue; }
    if (last && p.start < last.stop) {
      // Exact duplicate or same-title overlap: one airing. Different title: keep-first.
      if (p.title === last.title && last !== tail && last.desc === undefined && p.desc !== undefined) last.desc = p.desc;
      removed++;
      continue;
    }
    const out: EpgProgram = { ch, start: p.start, stop, title: p.title };
    if (p.desc !== undefined) out.desc = p.desc;
    kept.push(out);
    last = out;
  }
  return { kept, removed, tail: last };
}
