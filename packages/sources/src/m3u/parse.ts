// Streaming M3U / M3U_plus parser: text pieces in, library rows out, one pass. Entries are classified by their Xtream
// path (/live/, /movie/, /series/), else by name (SxxEyy → episode, "(2019)" or a file extension → movie, else live).
// Every URL is sealed: its credentials go to the secret table, never to kv.
import type { Format } from '@monktv/player/types';
import { get, statusError } from '../core/http';
import type { Meter } from '../core/progress';
import type { EpisodeRow, LiveRow, MovieRow, SeriesRow } from '../core/library';
import { titleFields } from '../core/library';
import { formatOfExt, isSeparator } from '../core/match';
import { fnv1a, parseXtreamPath, ridOf, seal, sealValue, urlHash } from '../core/url';
import { own, pacer } from '../core/util';

/** Group or channel names that say adult content. */
export const ADULT_RE =
  /(^|[^a-z0-9])(xxx|adults?(?!\s*swim)|adulti|erotic[ao]?s?|porn[oa]?|for adults|18\+|\+18)([^a-z0-9]|$)/i;
const MAX_LINE = 65536;
const SE_RE = /\bS(\d{1,3})\s*[._-]?\s*E(\d{1,4})\b|\b(\d{1,2})x(\d{2,3})\b/i;
const YEAR_RE = /\(((?:19|20)\d\d)\)/;
const FILE_EXT_RE = /\.(mp4|mkv|avi|mov|m4v|webm)$/i;

// ── #EXTINF scanner ──
// One left-to-right pass: handles double and single quotes, unquoted values, attributes without spaces between them,
// raw quotes and commas inside values, and commas in the name.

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

/** A quote closes a value only before the end, a comma, or another key=. */
function canClose(s: string, j: number): boolean {
  let k = j + 1;
  if (k >= s.length || s.charCodeAt(k) === 44 || keyEnd(s, k) >= 0) return true;
  if (!isSpace(s.charCodeAt(k))) return false;
  while (k < s.length && isSpace(s.charCodeAt(k))) k++;
  return k >= s.length || s.charCodeAt(k) === 44 || keyEnd(s, k) >= 0;
}

/** Attributes (lowercased keys) and the display name after the first comma outside a value. */
export function scanLine(
  s: string,
  start: number,
  skipDuration: boolean,
): { name: string; attrs: Record<string, string> } {
  const n = s.length,
    attrs: Record<string, string> = {};
  let i = start;
  if (skipDuration) {
    while (i < n && isSpace(s.charCodeAt(i))) i++;
    while (i < n && !isSpace(s.charCodeAt(i)) && s.charCodeAt(i) !== 44) i++;
  }
  while (i < n) {
    const c = s.charCodeAt(i);
    if (c === 44) return { name: s.slice(i + 1).trim(), attrs };
    const ke = isSpace(c) ? -1 : keyEnd(s, i);
    if (ke < 0) {
      i++;
      continue;
    }
    const key = s.slice(i, ke - 1).toLowerCase();
    let v: string;
    const q = s.charAt(ke);
    if (q === '"' || q === "'") {
      let j = s.indexOf(q, ke + 1);
      const first = j;
      while (j >= 0 && !canClose(s, j)) j = s.indexOf(q, j + 1);
      if (j < 0) j = first;
      v = j < 0 ? s.slice(ke + 1) : s.slice(ke + 1, j);
      i = j < 0 ? n : j + 1;
    } else {
      // Unquoted: up to a comma, or a space followed by another key=.
      let j = ke;
      while (j < n && s.charCodeAt(j) !== 44) {
        if (isSpace(s.charCodeAt(j))) {
          let k = j;
          while (k < n && isSpace(s.charCodeAt(k))) k++;
          if (k >= n || s.charCodeAt(k) === 44 || keyEnd(s, k) >= 0) break;
          j = k;
        } else j++;
      }
      v = s.slice(ke, j).trim();
      i = j;
    }
    if (!(key in attrs)) attrs[key] = v;
  }
  return { name: '', attrs };
}

/** Resolves a relative entry against the playlist URL. */
function resolveUrl(u: string, base: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return u;
  const m = /^([a-z][a-z0-9+.-]*:)\/\/([^/?#]*)([^?#]*)/i.exec(base);
  if (!m) return u;
  if (u.slice(0, 2) === '//') return `${m[1]}${u}`;
  if (u.charAt(0) === '/') return `${m[1]}//${m[2]}${u}`;
  const out: string[] = [];
  for (const seg of `${(m[3] ?? '').replace(/[^/]*$/, '') || '/'}${u}`.split('/')) {
    if (seg === '..') {
      if (out.length > 1) out.pop();
    } else if (seg !== '.') out.push(seg);
  }
  return `${m[1]}//${m[2]}${out.join('/')}`;
}

const intOf = (v: string | undefined): number | undefined => {
  const n = v ? parseInt(v, 10) : NaN;
  return n > 0 ? n : undefined;
};

const SECRET_HEADER_RE = /auth|cookie|token|key/i;
const CATCHUP_TYPE: Record<string, 'default' | 'append' | 'shift'> = {
  default: 'default',
  append: 'append',
  shift: 'shift',
  timeshift: 'shift',
};

export interface Parsed {
  live: LiveRow[];
  movies: MovieRow[];
  series: SeriesRow[];
  /** url-tvg / x-tvg-url of the header. */
  epg: string[];
}

export function createParser(
  playlistUrl: string,
  table: Map<string, number>,
): { text(piece: string): void; end(): Parsed; size(): number } {
  const out: Parsed = { live: [], movies: [], series: [], epg: [] };
  /** Rows waiting for their id, whether an id repeats being known only at the end: the row, its raw id and its URL's
   *  hash when the id is a tvg-id. A film's or an episode's key holds its suffix until then. */
  const rows: Array<LiveRow | MovieRow | EpisodeRow> = [],
    rids: string[] = [],
    hashes: string[] = [];
  const seriesByName = new Map<string, SeriesRow>();
  /** One copy of each group name. */
  const groups = new Map<string, string>();
  let carry = '',
    skipping = false,
    started = false;
  let inf: string | null = null,
    grp: string | undefined;
  let headers: Record<string, string> | undefined;

  const setHeader = (k: string, v: string): void => {
    if (!v) return;
    (headers || (headers = {}))[k] = SECRET_HEADER_RE.test(k) ? sealValue(v, table) : v;
  };

  /** Known credentials inside free text (a catch-up template) become references too. One regex pass, so the
   *  digits of an existing reference are never taken for a password. */
  const sealKnown = (text: string): string => {
    const s = /^[a-z]+:\/\//i.test(text) ? seal(text, table) : text;
    const vals: string[] = [];
    table.forEach((_i, v) => {
      if (v.length >= 3) vals.push(v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    });
    vals.sort((a, b) => b.length - a.length);
    return s.replace(new RegExp(['\u0001\\d+\u0001'].concat(vals).join('|'), 'g'), (m) =>
      m.charAt(0) === '\u0001' ? m : sealValue(m, table),
    );
  };

  function entry(rawUrl: string): void {
    const line = inf;
    inf = null;
    if (line === null) return;
    // What a row keeps of its lines is copied (own): never parts of the body's pieces.
    let url = own(rawUrl);
    const bar = url.indexOf('|');
    if (bar > 0 && bar < url.length - 1) {
      for (const part of url.slice(bar + 1).split('&')) {
        const eq = part.indexOf('=');
        if (eq <= 0) continue;
        let v = part.slice(eq + 1);
        try {
          v = decodeURIComponent(v);
        } catch (_e) {
          /* raw */
        }
        setHeader(part.slice(0, eq).trim(), v.trim());
      }
    }
    if (bar >= 0) url = url.slice(0, bar);
    url = resolveUrl(url.trim(), playlistUrl);
    const { name: n, attrs: a } = scanLine(line, 8, true);
    const name = own(n || a['tvg-name'] || '');
    const x = parseXtreamPath(url);
    const path = url.split(/[?#]/)[0] ?? '';
    const ext = x ? x.ext : (/\.([a-z0-9]{2,4})$/i.exec(path) || [])[1];
    const http = /^https?:/i.test(url);
    const se = SE_RE.exec(name);
    const kind =
      x && x.kind ? x.kind : se ? 'series' : YEAR_RE.test(name) || (http && FILE_EXT_RE.test(path)) ? 'movie' : 'live';
    let group = a['group-title'] || grp;
    if (group) {
      const g = groups.get(group);
      if (g) group = g;
      else groups.set(group, (group = own(group)));
    }
    const sealed = seal(url, table);
    const format: Format = !http ? 'other' : x && !x.ext && kind === 'live' ? 'ts' : formatOfExt(ext);
    const suffix = x && ext ? `.${ext}` : '';
    const extra = headers;
    headers = undefined;
    const { rid: r, tvg } = ridOf(url, a['tvg-id']);
    const rid = own(r);
    const later = (row: LiveRow | MovieRow | EpisodeRow): void => {
      rows.push(row);
      rids.push(rid);
      hashes.push(tvg ? urlHash(url) : '');
    };

    if (kind === 'live') {
      if (isSeparator(name)) return;
      const row: LiveRow = { id: '', name, url: sealed, format };
      later(row);
      const num = intOf(a['tvg-chno']);
      if (num) row.number = num;
      if (a['tvg-logo']) row.logo = own(a['tvg-logo']);
      if (group) row.group = group;
      // Playlists have no adult flag: a group or a channel named so is taken as one (conservative: names only).
      if (ADULT_RE.test(group || '') || ADULT_RE.test(name) || /^(1|true|yes)$/i.test(a['tvg-adult'] || a.adult || ''))
        row.adult = true;
      if (a['tvg-id'] && a['tvg-id'].trim()) row.epg = own(a['tvg-id'].trim().toLowerCase());
      const shift = parseFloat(a['tvg-shift'] || '');
      if (shift) row.shift = Math.round(shift * 60);
      const type = CATCHUP_TYPE[(a.catchup || (a.timeshift ? 'shift' : '')).toLowerCase()];
      const days = intOf(a['catchup-days']) ?? intOf(a['tvg-rec']) ?? intOf(a.timeshift);
      const source = a['catchup-source'];
      if (type && days && (type === 'shift' || source)) {
        row.catchupDays = days;
        row.catchup = source ? { type, source: own(sealKnown(source)) } : { type };
      }
      if (extra) row.headers = extra;
      out.live.push(row);
    } else if (kind === 'movie') {
      const row: MovieRow = { key: suffix, name, format, url: sealed, ...titleFields(name) };
      later(row);
      if (extra) row.headers = extra;
      out.movies.push(row);
    } else {
      const sname = (se ? name.slice(0, se.index) : name).replace(/[\s\-–—:|.,_]+$/, '') || name;
      const skey = sname.replace(/\s+/g, ' ').trim().toLowerCase();
      let s = seriesByName.get(skey);
      if (!s) {
        s = { key: `s:${fnv1a(skey).toString(36)}`, name: sname, ...titleFields(sname), episodes: [] };
        seriesByName.set(skey, s);
        out.series.push(s);
      }
      const ep: EpisodeRow = {
        key: suffix,
        name,
        format,
        url: sealed,
        season: se ? Number(se[1] ?? se[3]) : 0,
        episode: se ? Number(se[2] ?? se[4]) : 0,
      };
      later(ep);
      if (extra) ep.headers = extra;
      s.episodes!.push(ep);
    }
  }

  function line(l: string): void {
    const s = l.trim();
    if (!s) return;
    if (s.charCodeAt(0) !== 35) {
      entry(s);
      grp = undefined;
      return;
    }
    if (s.startsWith('#EXTINF:')) {
      inf = s;
      return;
    }
    if (s.startsWith('#EXTGRP:')) {
      grp = s.slice(8).trim();
      return;
    }
    if (s.startsWith('#EXTVLCOPT:')) {
      const m = /^http-(user-agent|referrer|referer|origin)=(.*)$/i.exec(s.slice(11).trim());
      if (m)
        setHeader(
          m[1]!.toLowerCase() === 'user-agent' ? 'User-Agent' : m[1]!.toLowerCase() === 'origin' ? 'Origin' : 'Referer',
          m[2]!.trim(),
        );
      return;
    }
    if (s.startsWith('#EXTHTTP:')) {
      try {
        const j = JSON.parse(s.slice(9)) as Record<string, unknown>;
        for (const k of Object.keys(j)) if (typeof j[k] === 'string') setHeader(k, j[k] as string);
      } catch (_e) {
        /* not JSON */
      }
      return;
    }
    if (s.startsWith('#EXTM3U')) {
      const a = scanLine(s, 7, false).attrs;
      for (const v of [a['url-tvg'], a['x-tvg-url']]) {
        for (const u of (v || '').split(',')) if (u.trim() && out.epg.indexOf(u.trim()) < 0) out.epg.push(u.trim());
      }
    }
  }

  const BREAK = /[\r\n]/g;
  return {
    /** Entries found so far. */
    size: () => rows.length,
    text(piece) {
      let s = piece;
      if (!started && s) {
        started = true;
        if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
      }
      BREAK.lastIndex = 0;
      let from = 0;
      for (let m = BREAK.exec(s); m; m = BREAK.exec(s)) {
        if (skipping) skipping = false;
        else {
          const l = carry + s.slice(from, m.index);
          carry = '';
          if (l.length <= MAX_LINE) line(l);
        }
        from = m.index + 1;
      }
      if (from < s.length && !skipping) {
        carry += s.slice(from);
        // A line this long is junk (a base64 blob): drop it without holding it.
        if (carry.length > MAX_LINE) {
          carry = '';
          skipping = true;
        }
      }
    },
    end() {
      if (carry && !skipping) line(carry);
      carry = '';
      // A repeated tvg-id takes the URL's hash, whatever the order; what still repeats (the same stream listed twice)
      // takes #2, #3.
      const ns = (r: LiveRow | MovieRow | EpisodeRow): string => ('id' in r ? 'l' : 'season' in r ? 'e' : 'm');
      const count = new Map<string, number>(),
        seen = new Map<string, number>();
      for (let i = 0; i < rows.length; i++) {
        const k = `${ns(rows[i]!)}|${rids[i]}`;
        count.set(k, (count.get(k) ?? 0) + 1);
      }
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i]!,
          n = ns(r);
        const rid = hashes[i] && count.get(`${n}|${rids[i]}`)! > 1 ? `${rids[i]}#${hashes[i]}` : rids[i]!;
        const k = (seen.get(`${n}|${rid}`) ?? 0) + 1;
        seen.set(`${n}|${rid}`, k);
        const v = k === 1 ? rid : `${rid}#${k}`;
        if (n === 'l') (r as LiveRow).id = v;
        else (r as MovieRow).key = `${n}:${v}${(r as MovieRow).key}`;
      }
      rows.length = rids.length = hashes.length = 0;
      return out;
    },
  };
}

/** Downloads and parses a playlist. `table` maps credential values to their references (seeded with earlier ones). */
export async function fetchPlaylist(
  url: string,
  signal: AbortSignal,
  scope: string,
  table: Map<string, number>,
  m?: Meter,
): Promise<Parsed> {
  const onBytes = m ? (n: number, size?: number): void => m.bytes(n, size) : undefined;
  const res = await get(url, { signal, scope, timeout: 30_000, onBytes });
  if (!res.ok) throw statusError(res.status);
  const parser = createParser(url, table);
  const dec = new TextDecoder('utf-8');
  const tick = pacer(signal);
  try {
    for (let c = await res.body.read(); c; c = await res.body.read()) {
      parser.text(dec.decode(c, { stream: true }));
      if (m) m.count(parser.size());
      await tick();
    }
  } finally {
    res.body.cancel();
  }
  parser.text(dec.decode());
  return parser.end();
}
