// Title matching between public catalog titles and provider names. Exact equality after one shared cleaner, never a
// similarity score: "Rocky 2" must not match "Rocky 3". Only ES2017 regex features (Chromium 68).
import type { Format } from '@monktv/player/types';
import type { Channel, TitleQuery } from '../types';

// Letters NFD cannot decompose; then NFD and the combining marks are removed.
const FOLD_MAP: Record<string, string> = {
  ß: 'ss',
  ẞ: 'SS',
  ı: 'i',
  İ: 'I',
  ø: 'o',
  Ø: 'O',
  æ: 'ae',
  Æ: 'AE',
  œ: 'oe',
  Œ: 'OE',
  đ: 'd',
  Đ: 'D',
  ð: 'd',
  Ð: 'D',
  ł: 'l',
  Ł: 'L',
  þ: 'th',
  Þ: 'TH',
};
const FOLD_RE = /[ßẞıİøØæÆœŒđĐðÐłŁþÞ]/g;
const MARKS_RE = /[̀-ͯ]/g;

/** ß → ss, ø → o, é → e. Case and non-letters are kept. */
export function foldAscii(s: string): string {
  if (/^[\x00-\x7f]*$/.test(s)) return s;
  return s
    .replace(FOLD_RE, (c) => FOLD_MAP[c] ?? c)
    .normalize('NFD')
    .replace(MARKS_RE, '');
}

/** Folded, lowercased, punctuation → space. Apostrophes vanish ("Ocean's" → "oceans"). */
function squash(s: string): string {
  return foldAscii(s)
    .toLowerCase()
    .replace(/['’`´]/g, '')
    .replace(/[^a-z0-9+]+/g, ' ')
    .replace(/\+(?![0-9])/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "|DE| Title", "|DE|HD| Title". */
const PIPE_TAGS_RE = /^\s*\|((?:[A-Za-z0-9]{1,6}\|)+)\s*/;
/** "DE: Title", "GER - Title". Codes that are also English words or title starts (it, no, se, us) are left out. */
const LANG_PREFIX_RE = new RegExp(
  '^(de|deu|ger|en|eng|fr|fra|fre|es|esp|spa|pt|por|nl|ned|dut|pl|pol|tr|tur|ar|ara|ru|rus|ro|ron|rom|ita|ell|gre|cz|cze|' +
    'hu|hun|swe|nor|dan|fin|bg|bul|hr|hrv|srp|sk|slo|slv|ua|ukr|mk|mkd|vip|multi|dual)\\s*(?::|\\||\\s-)\\s*',
  'i',
);
/** With a pipe ("IT| Title") the ambiguous codes are safe. */
const LANG_PIPE_RE = /^(it|us|uk|usa|no|se|ch|swiss|al|ca)\s*\|\s*/i;
const BRACKET_RE = /\[([^\]]*)\]/g;
const PAREN_RE = /\(([^)]*)\)/g;
const YEAR_ONLY_RE = /^\s*((?:19|20)\d{2})(?:\s*[-–/]\s*(?:(?:19|20)\d{2})?)?\s*$/;
const EPISODE_RE = /\bS\d{1,2}\s*E\d{1,3}\b/gi;
/** "Verity - 2026": a year after a final dash, when no group gave one. */
const DASH_YEAR_RE = /\s[-–]\s*((?:19|20)\d{2})\s*$/;
const RELEASE_RE = new RegExp(
  '(?:^|[\\s\\-_.|/])(sub[\\s\\-_]?ita|full[\\s\\-]?hd|hdr[\\s\\-]?plus|dual[\\s\\-]?audio|web[\\s\\-]?dl|2160p|1080p|720p|480p|' +
    '4k|uhd|fhd|hdr10|hdr|hevc|h\\.?265|x265|x264|h\\.?264|remux|bluray|bdrip|webrip|proper|repack|multi[\\s\\-]?sub|multi|dubbed|' +
    '3d|hd|sd|dovi|dv)(?=$|[\\s\\-_.|/)\\]])',
  'gi',
);
const CANON_TAG: Record<string, string> = {
  subita: 'SUB ITA',
  fullhd: '1080p',
  fhd: '1080p',
  h265: 'HEVC',
  x265: 'HEVC',
  h264: 'H264',
  x264: 'H264',
  uhd: '4K',
  '2160p': '4K',
  hdrplus: 'HDR10+',
  dualaudio: 'DUAL AUDIO',
  webdl: 'WEB-DL',
  multisub: 'MULTI SUB',
  dovi: 'DV',
};
const canonTag = (t: string): string =>
  CANON_TAG[t.toLowerCase().replace(/[\s\-_.]/g, '')] ?? t.toUpperCase().replace(/[\s\-_]+/g, ' ');

export interface CleanTitle {
  title: string;
  year?: number;
  /** Release and quality chips found in the name. */
  tags: string[];
  /** Language from a prefix ("IT|", "DE:"), upper case. */
  lang?: string;
}

/** Strips language prefixes, [..]/(..) groups (keeping a year), release tags, SxxEyy and a final " - 2026" (kept as the
 *  year); folds and lowercases. */
export function cleanTitle(raw: string): CleanTitle {
  const tags: string[] = [];
  let lang: string | undefined, year: number | undefined;
  let s = raw.replace(/┃/g, '|').trim();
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
  if (lp) {
    lang = lang ?? (lp[1] ?? '').toUpperCase();
    s = s.slice(lp[0].length);
  }
  const group = (_m: string, inner: string): string => {
    const y = YEAR_ONLY_RE.exec(inner),
      t = inner.trim();
    if (y) year = year ?? Number(y[1]);
    else if (t) tags.push(canonTag(t));
    return ' ';
  };
  s = s.replace(BRACKET_RE, group).replace(PAREN_RE, group).replace(EPISODE_RE, ' ');
  const beforeTags = s;
  s = s.replace(RELEASE_RE, (_m, t: string) => {
    tags.push(canonTag(t));
    return ' ';
  });
  const dash = year === undefined ? DASH_YEAR_RE.exec(s) : null;
  if (dash && Number(dash[1]) <= new Date().getFullYear() + 1) {
    year = Number(dash[1]);
    s = s.slice(0, dash.index);
  }
  // A name that is only tags ("Raw (2016)") keeps its text.
  const title = squash(s) || squash(beforeTags) || squash(raw);
  const out: CleanTitle = { title, tags };
  if (year !== undefined) out.year = year;
  if (lang) out.lang = lang;
  return out;
}

/** What cleanTitle drops although it tells titles apart: letters that do not fold to ASCII ("Рокки 2" and "Матрица 2"
 *  both clean to "2") and superscript digits ("Alien³" → "alien"). Such titles never match by name. */
const LOST_RE = /[²³¹À-ÖØ-öø-ʯͰ-῿⁰-⁹Ⰰ-ⷿ぀-퟿\ud840-\udbff豈-﷿ﹰ-ﻼ]/;

/** A provider name as it is compared: '' cannot be compared and equals nothing. */
export function comparable(raw: string): { title: string; year?: number } {
  const c = cleanTitle(raw);
  const out: { title: string; year?: number } = { title: LOST_RE.test(foldAscii(raw)) ? '' : c.title };
  if (c.year) out.year = c.year;
  return out;
}

export interface Wanted {
  tmdb: number;
  titles: Set<string>;
  year: number;
}

export function wanted(q: TitleQuery): Wanted {
  const titles = new Set<string>();
  for (const t of q.titles) {
    const c = comparable(t).title;
    if (c) titles.add(c);
  }
  return { tmdb: q.tmdb || 0, titles, year: q.year || 0 };
}

/**
 * One provider row against a query (0 = unknown id or year):
 * - years more than 1 apart: never sure; equal ids are then only possible (providers mis-tag both);
 * - equal ids: sure with an equal title or an equal year (the panel's id and the year in its name are two signals that
 *   agree), else possible;
 * - different ids: never sure; possible when title and year are equal;
 * - an id missing on either side: an equal title is sure with the same year, possible when a year is missing or off by 1.
 */
export function matchRule(
  q: Wanted,
  row: { tmdb: number; title: string; year: number },
): 'sure' | 'possible' | undefined {
  const bothIds = q.tmdb > 0 && row.tmdb > 0;
  const sameId = bothIds && q.tmdb === row.tmdb;
  const sameTitle = !!row.title && q.titles.has(row.title);
  const gap = q.year && row.year ? Math.abs(q.year - row.year) : undefined;
  if (gap !== undefined && gap > 1) return sameId ? 'possible' : undefined;
  if (sameId) return sameTitle || gap === 0 ? 'sure' : 'possible';
  if (!sameTitle) return undefined;
  if (bothIds) return gap === 0 ? 'possible' : undefined;
  return gap === 0 ? 'sure' : 'possible';
}

/** Display chips of a release name, quality first, language last. */
export function tagsOf(name: string): string[] {
  const c = cleanTitle(name);
  const out: string[] = [];
  for (const t of c.tags) if (out.indexOf(t) < 0 && t.length <= 12) out.push(t);
  if (c.lang && out.indexOf(c.lang) < 0) out.push(c.lang);
  return out;
}

/** Container extension (Xtream container_extension, URL suffix) → player format. */
export function formatOfExt(ext: string | undefined): Format {
  const e = (ext || '').toLowerCase();
  return e === 'm3u8'
    ? 'hls'
    : e === 'ts'
      ? 'ts'
      : e === 'mp4' || e === 'm4v' || e === 'mov'
        ? 'mp4'
        : e === 'mkv'
          ? 'mkv'
          : 'other';
}

const SEP = '\\-=_*#~•●▬━─═';
const SEP_ONLY_RE = new RegExp(`^[\\s${SEP}|]*$`);
const SEP_RUN_RE = new RegExp(`[${SEP}]{4,}`);
const SEP_LEAD_RE = new RegExp(`^[^A-Za-z0-9]*?[${SEP}]{2,}`);
const SEP_TRAIL_RE = new RegExp(`[${SEP}]{2,}[^A-Za-z0-9]*$`);

/** Separator "channels" such as `---Top Italia---` or `⭐ ----- SKY ----- ⭐`. */
export function isSeparator(name: string): boolean {
  const t = name.trim();
  return !!t && (SEP_ONLY_RE.test(t) || SEP_RUN_RE.test(t) || (SEP_LEAD_RE.test(t) && SEP_TRAIL_RE.test(t)));
}

// ── Channel names ──

/** A channel name as shown: the provider's prefix apart, as a tag. */
export interface ChannelLabel {
  name: string;
  /** 'IT', 'ITA', 'EX YU'. */
  tag?: string;
}

/** "EX YU: x", "|IT| x", "IT| x", "IT: x", "ITA| x" (three letters only with a pipe: "SKY: x" is a name). */
const CHANNEL_TAG_RE = /^\s*(?:(ex\s?yu)\s*[|:]|\|([a-z]{2})\||([a-z]{2})\s*[|:]|([a-z]{3})\s*\|)\s*(\S.*)$/i;
const labels = new WeakMap<Channel, ChannelLabel>();

/** The provider's prefix of a channel name, for display only: keys, order and search keep the raw name. Never changes
 *  the case of the name. A Channel's label is computed once. */
export function channelLabel(of: string | Channel): ChannelLabel {
  if (typeof of !== 'string') {
    let l = labels.get(of);
    if (!l) labels.set(of, (l = channelLabel(of.name)));
    return l;
  }
  const m = CHANNEL_TAG_RE.exec(of);
  if (!m) return { name: of };
  const tag = m[1] ? 'EX YU' : (m[2] || m[3] || m[4])!.toUpperCase();
  return { name: m[5]!.trim(), tag };
}
