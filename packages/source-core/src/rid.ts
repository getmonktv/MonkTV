// Stable remote ids (DESIGN §2.1): the same rule in Xtream and M3U mode so ItemKeys survive the fallback.
import { parseXtreamStreamPath } from './input';
import { stripCredentials } from './url';
import type { RemoteId } from './types';

/** FNV-1a 32-bit over the UTF-8 bytes of `s`, as an unsigned integer. */
export function fnv1a32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c < 0x80) { h = Math.imul(h ^ c, 0x01000193); continue; }
    // UTF-8 encode (surrogate pairs → 4 bytes) so hashes match across runtimes.
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) { c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00); i++; }
    }
    const bytes = c < 0x800 ? [0xc0 | (c >> 6), 0x80 | (c & 63)]
      : c < 0x10000 ? [0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)]
        : [0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)];
    for (const b of bytes) h = Math.imul(h ^ b, 0x01000193);
  }
  return h >>> 0;
}

export interface M3uEntryIds { url: string; tvgId?: string | undefined }

/**
 * §2.1 order: id from an Xtream-shaped URL (`/live|movie|series/U/P/ID.ext` or the short `/U/P/ID`, numeric, equal to
 * the Xtream stream_id / episode id) → tvg-id → FNV-1a of the credential-stripped URL. With `seen` (one map per kind and
 * sync), a repeated key gets `#n` (n = 2, 3, ...) so ties stay distinct and stable in file order.
 */
export function ridFromM3uEntry(e: M3uEntryIds, seen?: Map<string, number>): RemoteId {
  let rid: RemoteId;
  const x = parseXtreamStreamPath(e.url);
  if (x) rid = x.id;
  else if (e.tvgId && e.tvgId.trim()) rid = e.tvgId.trim();
  else rid = fnv1a32(stripCredentials(e.url.trim()));
  if (!seen) return rid;
  const key = typeof rid === 'number' ? `n${rid}` : `s${rid}`;
  const n = seen.get(key);
  if (n === undefined) { seen.set(key, 1); return rid; }
  seen.set(key, n + 1);
  return `${rid}#${n + 1}`;
}

/** rid of a series derived from an M3U (no series_id in M3U): FNV-1a of the cleaned series name (documented limit §2.1). */
export function ridFromSeriesName(cleanedName: string): number {
  return fnv1a32(cleanedName);
}
