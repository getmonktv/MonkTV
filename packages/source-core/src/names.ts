// Shared name helpers (DESIGN §1.1 `names`, §4.2 step 3). Used at ingest (version/variant grouping, separator rows,
// EPG name matching) and by metadata matching. Port of the rules in ARVIO IptvTitleNormalizer (IR:207-336), extended
// with the R-data §4 patterns. Only ES2017 regex features (no lookbehind, no \p{..}, no named groups).
import type { CleanTitle } from './types';

// Letters NFD cannot decompose (ARVIO foldLetters): mapped first, then NFD + combining marks removed.
const FOLD_MAP: Record<string, string> = {
  'ß': 'ss', 'ẞ': 'SS', 'ı': 'i', 'İ': 'I', 'ø': 'o', 'Ø': 'O', 'æ': 'ae', 'Æ': 'AE', 'œ': 'oe', 'Œ': 'OE',
  'đ': 'd', 'Đ': 'D', 'ð': 'd', 'Ð': 'D', 'ł': 'l', 'Ł': 'L', 'þ': 'th', 'Þ': 'TH',
};
const FOLD_RE = /[ßẞıİøØæÆœŒđĐðÐłŁþÞ]/g;
const MARKS_RE = /[̀-ͯ]/g;
const ASCII_RE = /^[\x00-\x7f]*$/;

/** Maps non-ASCII letters to their ASCII base (ß → ss, ø → o, é → e). Case and non-letters are kept. */
export function foldAscii(s: string): string {
  if (ASCII_RE.test(s)) return s;
  return s.replace(FOLD_RE, (c) => FOLD_MAP[c] ?? c).normalize('NFD').replace(MARKS_RE, '');
}

/** Folded, lowercased, punctuation → space, collapsed. Apostrophes are dropped without a space ("Ocean's" → "oceans"). */
function squash(s: string): string {
  return foldAscii(s).toLowerCase().replace(/['’`´]/g, '').replace(/[^a-z0-9+]+/g, ' ').replace(/\+(?![0-9])/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

const BOX_BAR_RE = /┃/g;
/** "|DE| Title", "|DE|HD| Title": one opening bar, then repeated "TAG|" groups (ARVIO LEADING_PIPE_TAG_REGEX). */
const PIPE_TAGS_RE = /^\s*\|((?:[A-Za-z0-9]{1,6}\|)+)\s*/;
/** "DE: Title", "GER - Title", "EN| Title". Explicit list: "IT: Chapter Two", "SAS: ...", "DOA: ..." are titles, and
 *  codes that double as English words (it, no, se, us) are left out. */
const LANG_PREFIX_RE = new RegExp(
  '^(de|deu|ger|en|eng|fr|fra|fre|es|esp|spa|pt|por|nl|ned|dut|pl|pol|tr|tur|ar|ara|ru|rus|ro|ron|rom|ita|ell|gre|cz|cze|' +
  'hu|hun|swe|nor|dan|fin|bg|bul|hr|hrv|srp|sk|slo|slv|ua|ukr|mk|mkd|vip|multi|dual)\\s*(?::|\\||\\s-)\\s*', 'i');
/** With a pipe separator ("IT| Rai 1") the ambiguous codes are safe: no title is written that way. */
const LANG_PIPE_RE = /^(it|us|uk|usa|no|se|ch|swiss|al|ca)\s*\|\s*/i;
const BRACKET_RE = /\[([^\]]*)\]/g;
const PAREN_RE = /\(([^)]*)\)/g;
const YEAR_ONLY_RE = /^\s*((?:19|20)\d{2})(?:\s*[-–/]\s*(?:(?:19|20)\d{2})?)?\s*$/;
const EPISODE_RE = /\bS\d{1,2}\s*E\d{1,3}\b/gi;
/** Release / quality tokens (R-data §4 + ARVIO RELEASE_TAG_REGEX). Longest alternatives first. */
const RELEASE_RE = new RegExp(
  '(?:^|[\\s\\-_.|/])(sub[\\s\\-_]?ita|full[\\s\\-]?hd|hdr[\\s\\-]?plus|dual[\\s\\-]?audio|web[\\s\\-]?dl|2160p|1080p|720p|480p|' +
  '4k|uhd|fhd|hdr10|hdr|hevc|h\\.?265|x265|x264|h\\.?264|remux|bluray|bdrip|webrip|proper|repack|multi[\\s\\-]?sub|multi|dubbed|' +
  '3d|hd|sd|dovi|dv)(?=$|[\\s\\-_.|/)\\]])', 'gi');
const CANON_TAG: Record<string, string> = {
  'subita': 'SUB ITA', 'fullhd': 'FHD', 'h265': 'HEVC', 'x265': 'HEVC', 'h264': 'H264', 'x264': 'H264', 'uhd': '4K',
  '2160p': '4K', '1080p': 'FHD', 'hdrplus': 'HDR PLUS', 'dualaudio': 'DUAL AUDIO', 'webdl': 'WEB-DL', 'multisub': 'MULTI SUB',
};
function canonTag(t: string): string {
  const k = t.toLowerCase().replace(/[\s\-_.]/g, '');
  return CANON_TAG[k] ?? t.toUpperCase().replace(/[\s\-_]+/g, ' ');
}

/**
 * Shared title cleaner (§4.2 step 3): pipe tags, explicit language prefixes, [..] and (..) groups with year extraction,
 * release tags, SxxEyy tokens, Unicode folding, lowercase, collapsed spaces. Never returns an empty title for a
 * non-empty input: when everything would be stripped ("Raw (2016)"), the folded original is kept.
 */
export function cleanTitle(raw: string): CleanTitle {
  const tags: string[] = [];
  let lang: string | undefined;
  let year: number | undefined;
  let s = raw.replace(BOX_BAR_RE, '|').trim();
  const pipe = PIPE_TAGS_RE.exec(s);
  if (pipe) {
    s = s.slice(pipe[0].length);
    for (const t of (pipe[1] ?? '').split('|')) {
      if (!t) continue;
      if (!lang && /^[A-Za-z]{2,3}$/.test(t) && !/^(hd|sd|uhd|fhd|4k)$/i.test(t)) lang = t.toUpperCase();
      else tags.push(canonTag(t));
    }
  }
  const lp = LANG_PREFIX_RE.exec(s) ?? LANG_PIPE_RE.exec(s);
  if (lp) { lang = lang ?? (lp[1] ?? '').toUpperCase(); s = s.slice(lp[0].length); }
  s = s.replace(BRACKET_RE, (_m, inner: string) => { pushGroup(inner, tags, (y) => { year = year ?? y; }); return ' '; });
  s = s.replace(PAREN_RE, (_m, inner: string) => { pushGroup(inner, tags, (y) => { year = year ?? y; }); return ' '; });
  s = s.replace(EPISODE_RE, ' ');
  const beforeTags = s;
  s = s.replace(RELEASE_RE, (_m, t: string) => { tags.push(canonTag(t)); return ' '; });
  let title = squash(s);
  if (!title) title = squash(beforeTags) || squash(raw);
  const out: { title: string; year?: number; tags: string[]; lang?: string } = { title, tags };
  if (year !== undefined) out.year = year;
  if (lang) out.lang = lang;
  return out;
}

function pushGroup(inner: string, tags: string[], onYear: (y: number) => void): void {
  const y = YEAR_ONLY_RE.exec(inner);
  if (y) { onYear(Number(y[1])); return; }
  const t = inner.trim();
  if (t) tags.push(canonTag(t));
}

// ── Live channel names ────────────────────────────────────────────────────

const SEP_CHARS = '\\-=_*#~•●▬━─═';
const SEP_RUN4_RE = new RegExp(`[${SEP_CHARS}]{4,}`);
const SEP_LEAD_RE = new RegExp(`^[^A-Za-z0-9]*?[${SEP_CHARS}]{2,}`);
const SEP_TRAIL_RE = new RegExp(`[${SEP_CHARS}]{2,}[^A-Za-z0-9]*$`);
const SEP_ONLY_RE = new RegExp(`^[\\s${SEP_CHARS}|]*$`);

/** Separator "channels" such as `---Top Italia---` or `⭐ ----- SKY BAMBINI ----- ⭐` (161 rows in R-data §4). */
export function isSeparatorName(s: string): boolean {
  const t = s.trim();
  if (!t) return false;
  if (SEP_ONLY_RE.test(t)) return true;
  if (SEP_RUN4_RE.test(t)) return true;
  return SEP_LEAD_RE.test(t) && SEP_TRAIL_RE.test(t);
}

/** Country/feed prefix of a live name: "US: CNN", "IT| Rai 1", "EX YU: ...". */
const COUNTRY_PREFIX_RE = /^\s*([A-Za-z]{2,5}(?: [A-Za-z]{2})?)\s*[:|]\s*/;
const CHANNEL_QUALITY_RE = /(?:^|\s)(full\s?hd|hdr\s?plus|uhd|fhd|hd|sd|4k|8k|hevc|h\.?265|h\.?264|raw|hdr|50fps|60fps|1080p|720p|backup|alt)(?=\s|$)/g;

/** Folded name for EPG display-name matching: no country prefix, no [..]/(..) feed tags, no quality tokens. `+1` kept. */
export function normalizeChannelName(s: string): string {
  return channelCore(s).name;
}

function channelCore(s: string): { prefix: string; name: string } {
  let t = s.replace(BOX_BAR_RE, '|').trim();
  let prefix = '';
  const pipe = PIPE_TAGS_RE.exec(t);
  if (pipe) { prefix = (pipe[1] ?? '').split('|')[0] ?? ''; t = t.slice(pipe[0].length); }
  const cp = COUNTRY_PREFIX_RE.exec(t);
  if (cp) { prefix = prefix || (cp[1] ?? ''); t = t.slice(cp[0].length); }
  t = t.replace(BRACKET_RE, ' ').replace(PAREN_RE, ' ');
  let name = squash(t);
  for (let i = 0; i < 3; i++) {
    const next = name.replace(CHANNEL_QUALITY_RE, ' ').replace(/\s+/g, ' ').trim();
    if (next === name) break;
    name = next;
  }
  name = name.replace(/\s*\+\s*(\d)/g, ' +$1').trim();
  if (!name) name = squash(t);
  return { prefix: squash(prefix), name };
}

/**
 * Live variant group key: "IT: Rai 1 FHD", "IT: Rai 1 RAW" and "[DVS] IT: Rai 1 HEVC" share one key. The country
 * prefix stays in the key (US vs AU feeds differ) and `+1`/`+2` timeshift channels keep their own group (other content).
 * Separator rows and empty names return ''.
 */
export function variantKey(name: string): string {
  if (isSeparatorName(name)) return '';
  let t = name.trim();
  // A leading feed tag before the country prefix: "[DVS] IT: Rai 1".
  t = t.replace(/^(?:\s*\[[^\]]*\])+\s*/, '');
  const { prefix, name: core } = channelCore(t);
  if (!core) return '';
  return prefix ? `${prefix}:${core}` : core;
}

// ── Similarity ────────────────────────────────────────────────────────────

/** Jaro-Winkler similarity in [0, 1] (prefix scale 0.1, max prefix 4). */
export function jaroWinkler(a: string, b: string): number {
  if (a === b) return 1;
  const la = a.length, lb = b.length;
  if (!la || !lb) return 0;
  const range = Math.max(0, (Math.max(la, lb) >> 1) - 1);
  const ma = new Uint8Array(la), mb = new Uint8Array(lb);
  let m = 0;
  for (let i = 0; i < la; i++) {
    const lo = Math.max(0, i - range), hi = Math.min(lb - 1, i + range);
    for (let j = lo; j <= hi; j++) {
      if (!mb[j] && a.charCodeAt(i) === b.charCodeAt(j)) { ma[i] = 1; mb[j] = 1; m++; break; }
    }
  }
  if (!m) return 0;
  let t = 0;
  for (let i = 0, k = 0; i < la; i++) {
    if (!ma[i]) continue;
    while (!mb[k]) k++;
    if (a.charCodeAt(i) !== b.charCodeAt(k)) t++;
    k++;
  }
  const jaro = (m / la + m / lb + (m - t / 2) / m) / 3;
  let p = 0;
  while (p < 4 && p < la && p < lb && a.charCodeAt(p) === b.charCodeAt(p)) p++;
  return jaro + p * 0.1 * (1 - jaro);
}

/** Dice coefficient over the sets of space-separated tokens, in [0, 1]. */
export function tokenDice(a: string, b: string): number {
  const ta = tokens(a), tb = tokens(b);
  if (!ta.size && !tb.size) return 1;
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  ta.forEach((t) => { if (tb.has(t)) inter++; });
  return (2 * inter) / (ta.size + tb.size);
}

function tokens(s: string): Set<string> {
  const out = new Set<string>();
  for (const t of s.split(' ')) if (t) out.add(t);
  return out;
}

/** Version-grouping guard on cleaned titles (`cleanTitle().title`): token Dice ≥ 0.8 or Jaro-Winkler ≥ 0.92. */
export function titlesAgree(a: string, b: string): boolean {
  return tokenDice(a, b) >= 0.8 || jaroWinkler(a, b) >= 0.92;
}
