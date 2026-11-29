// Own M3U/M3U_plus line scanner (judges' ruling J1). Pure string code, no regex per attribute: one left-to-right
// pass over an `#EXTINF` (or `#EXTM3U`) line that finds every `key=value` pair and the display name after the first
// comma outside a value. Handles double and single quotes, unquoted values, attributes without spaces between them,
// raw quotes inside a value and commas inside a value or the name (R-libs (a) edge corpus).

export type Attrs = Record<string, string>;

const isSpace = (c: number): boolean => c === 32 || c === 9;
const isKeyStart = (c: number): boolean => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const isKeyChar = (c: number): boolean => isKeyStart(c) || (c >= 48 && c <= 57) || c === 45 || c === 95;

/** Index just after `key=` when one starts at i, else -1. */
function keyEnd(s: string, i: number): number {
  if (i >= s.length || !isKeyStart(s.charCodeAt(i))) return -1;
  let j = i + 1;
  while (j < s.length && isKeyChar(s.charCodeAt(j))) j++;
  return j < s.length && s.charCodeAt(j) === 61 ? j + 1 : -1;
}

/** Whether a quoted value may close at the quote at j: followed by the end, a comma, or (spaces then) another key=. */
function canClose(s: string, j: number): boolean {
  let k = j + 1;
  if (k >= s.length || s.charCodeAt(k) === 44) return true;
  const glued = keyEnd(s, k) >= 0;            // attributes without spaces: tvg-id="a"tvg-name="b"
  if (glued) return true;
  if (!isSpace(s.charCodeAt(k))) return false;
  while (k < s.length && isSpace(s.charCodeAt(k))) k++;
  return k >= s.length || s.charCodeAt(k) === 44 || keyEnd(s, k) >= 0;
}

export interface Scanned { name: string; attrs: Attrs | undefined }

/**
 * Scans `line` from `start` (just after `#EXTINF:` or `#EXTM3U`). With `skipDuration` the leading duration token
 * (`-1`, `0`, `-1.000`) is skipped. `wantAttrs` false only finds the name (cheap classification path).
 */
export function scanLine(line: string, start: number, skipDuration: boolean, wantAttrs: boolean): Scanned {
  const s = line, n = s.length;
  let i = start;
  const attrs: Attrs | undefined = wantAttrs ? {} : undefined;
  if (skipDuration) {
    while (i < n && isSpace(s.charCodeAt(i))) i++;
    while (i < n && !isSpace(s.charCodeAt(i)) && s.charCodeAt(i) !== 44) i++;
  }
  while (i < n) {
    const c = s.charCodeAt(i);
    if (c === 44) return { name: s.slice(i + 1).trim(), attrs };
    if (isSpace(c)) { i++; continue; }
    const ke = keyEnd(s, i);
    if (ke < 0) { i++; continue; }            // junk between attributes: skip one char
    const key = s.slice(i, ke - 1);
    let v: string, next: number;
    const q = ke < n ? s.charCodeAt(ke) : 0;
    if (q === 34 || q === 39) {
      let j = s.indexOf(q === 34 ? '"' : "'", ke + 1), first = j;
      while (j >= 0 && !canClose(s, j)) j = s.indexOf(q === 34 ? '"' : "'", j + 1);
      if (j < 0) j = first;
      if (j < 0) { v = s.slice(ke + 1); next = n; }
      else { v = s.slice(ke + 1, j); next = j + 1; }
    } else {
      // Unquoted: up to a comma, or a space followed by another key=.
      let j = ke;
      while (j < n) {
        const d = s.charCodeAt(j);
        if (d === 44) break;
        if (isSpace(d)) {
          let k = j;
          while (k < n && isSpace(s.charCodeAt(k))) k++;
          if (k >= n || s.charCodeAt(k) === 44 || keyEnd(s, k) >= 0) break;
          j = k;
          continue;
        }
        j++;
      }
      v = s.slice(ke, j).trim();
      next = j;
    }
    if (attrs) { const lk = key.toLowerCase(); if (!(lk in attrs)) attrs[lk] = v; }
    i = next;
  }
  return { name: '', attrs };
}

/** Splits `#EXTVLCOPT:`/`#KODIPROP:` payloads `key=value`. */
export function splitOpt(s: string): [string, string] | null {
  const kv = splitOptRaw(s);
  return kv && [kv[0].toLowerCase(), kv[1]];
}

/** `Name=value&...` pairs in order, duplicates included; a value that cannot be decoded stays raw. */
export function headerPairs(s: string): [string, string][] {
  const out: [string, string][] = [];
  for (const part of s.split('&')) {
    const kv = splitOptRaw(part);
    if (!kv) continue;
    try { kv[1] = decodeURIComponent(kv[1]); } catch (_e) { /* keep raw */ }
    out.push(kv);
  }
  return out;
}

/** `url|User-Agent=a&Referer=b` → [url, headers]. A '|' only splits when something follows it. */
export function splitPipe(url: string): [string, Record<string, string> | undefined] {
  const bar = url.indexOf('|');
  if (bar < 0 || bar === url.length - 1) return [bar < 0 ? url : url.slice(0, bar), undefined];
  const pairs = headerPairs(url.slice(bar + 1));
  const h: Record<string, string> = {};
  for (const [k, v] of pairs) h[k] = v;
  return [url.slice(0, bar), pairs.length ? h : undefined];
}

function splitOptRaw(s: string): [string, string] | null {
  const eq = s.indexOf('=');
  if (eq <= 0) return null;
  return [s.slice(0, eq).trim(), s.slice(eq + 1).trim()];
}
