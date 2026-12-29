// Title matching between public catalog titles and provider names. Exact equality after one shared cleaner, never a
// similarity score: "Rocky 2" must not match "Rocky 3". Only ES2017 regex features (Chromium 68).
import type { Format } from '@monktv/player/types';
import type { Channel, TitleQuery } from '../types';

// ── Cleaning provider names ──

// Letters that NFD cannot split into a base letter and a mark, so they are spelled out before the marks go.
const SPELLED: Record<string, string> = {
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
const SPELLED_RE = new RegExp(`[${Object.keys(SPELLED).join('')}]`, 'g');
const NON_ASCII_RE = /[^\x00-\x7f]/;
const COMBINING_RE = /[\u0300-\u036f]/g;

/** Latin letters as plain ASCII ("Straße" → "Strasse", "Café" → "Cafe"); case, digits and other scripts are kept. */
function toAscii(s: string): string {
  if (!NON_ASCII_RE.test(s)) return s;
  return s
    .replace(SPELLED_RE, (c) => SPELLED[c] ?? c)
    .normalize('NFD')
    .replace(COMBINING_RE, '');
}

/** The text titles are compared in: lowercase ASCII words split by single spaces. Apostrophes join ("Ocean's" →
 *  "oceans"), and a "+" survives only before a digit, where it is part of the name ("1+1", "Title +1"). */
function normalise(s: string): string {
  const spaced = toAscii(s).toLowerCase().replace(APOSTROPHES_RE, '').replace(NOT_A_WORD_RE, ' ');
  return spaced
    .split(' ')
    .filter((word) => word !== '')
    .join(' ');
}
const APOSTROPHES_RE = /['’`´]/g;
/** What splits words: anything but a letter or a digit, except a "+" that leads a digit. */
const NOT_A_WORD_RE = /\+(?!\d)|[^a-z0-9+]+/g;

// Spellings that mean the same release word share one name, so "FHD" and "Full HD" read alike.
const TAG_NAMES = new Map([
  ['subita', 'SUB ITA'],
  ['fullhd', '1080p'],
  ['fhd', '1080p'],
  ['h265', 'HEVC'],
  ['x265', 'HEVC'],
  ['h264', 'H264'],
  ['x264', 'H264'],
  ['uhd', '4K'],
  ['2160p', '4K'],
  ['hdrplus', 'HDR10+'],
  ['dualaudio', 'DUAL AUDIO'],
  ['webdl', 'WEB-DL'],
  ['multisub', 'MULTI SUB'],
  ['dovi', 'DV'],
]);

/** A release or quality word as it is listed in tags. */
function tagName(word: string): string {
  const known = TAG_NAMES.get(
    word
      .toLowerCase()
      .split(/[\s._-]+/)
      .join(''),
  );
  return (
    known ??
    word
      .toUpperCase()
      .split(/[\s_-]+/)
      .join(' ')
  );
}

/** "|DE|HD| Title": marks of up to six letters or digits, each opened by a bar, the run closed by one more. */
const MARKS_RE = /^\s*((?:\|[A-Za-z0-9]{1,6})+)\|\s*/;
const QUALITY_MARKS = ['HD', 'SD', 'UHD', 'FHD'];

/** Language codes a name may start with before a colon, a bar or a spaced hyphen ("DE: Title", "GER - Title"). */
const LANG_CODES = new Set(
  (
    'de deu ger en eng fr fra fre es esp spa pt por nl ned dut pl pol tr tur ar ara ru rus ro ron rom ita ell gre cz ' +
    'cze hu hun swe nor dan fin bg bul hr hrv srp sk slo slv ua ukr mk mkd vip multi dual'
  ).split(' '),
);
/** Codes that are also words or title starts ("It Follows", "No Country…"): they count only before a bar. */
const LANG_CODES_BAR = new Set('it us uk usa no se ch swiss al ca'.split(' '));
/** A short word at the start, then its separator: a colon or a bar, or a hyphen with a space before it, so that
 *  "GER-Title" keeps its start. */
const PREFIX_RE = /^([a-z]{2,5})(?:\s*([:|])|\s+-)\s*/i;

/** The language prefix at the start of `text`: its code and how many characters it takes. */
function languagePrefix(text: string): { code: string; length: number } | undefined {
  const m = PREFIX_RE.exec(text);
  if (!m) return undefined;
  const code = (m[1] ?? '').toLowerCase();
  const known = LANG_CODES.has(code) || (m[2] === '|' && LANG_CODES_BAR.has(code));
  return known ? { code: code.toUpperCase(), length: m[0].length } : undefined;
}

const BRACKETS_RE = /\[([^\]]*)\]/g;
const PARENS_RE = /\(([^)]*)\)/g;
const YEAR_RE = /^(?:19|20)\d\d$/;

/** The starting year of a group that only dates the title ("2010", "2001-2005", "2001 – "), else undefined. */
function datedGroup(inner: string): number | undefined {
  const text = inner.trim();
  const start = text.slice(0, 4);
  if (!YEAR_RE.test(start)) return undefined;
  const rest = text.slice(4).trim();
  if (rest === '') return Number(start);
  if ('-–/'.indexOf(rest.charAt(0)) < 0) return undefined;
  const end = rest.slice(1).trim();
  return end === '' || YEAR_RE.test(end) ? Number(start) : undefined;
}

const EPISODE_RE = /\bS\d{1,2}\s*E\d{1,3}\b/gi;

/** Two words read as one, with at most one of `gaps` between them. */
const phrase = (a: string, b: string, gaps: string): string => `${a}[${gaps}]?${b}`;
// A release word stands alone: it eats the separator before it and leaves the one after it for the next word.
// Phrases come before their first word, so "multi sub" is one word and not "multi" plus a title word.
const RELEASE_WORDS = [
  phrase('sub', 'ita', '\\s_-'),
  phrase('full', 'hd', '\\s-'),
  phrase('hdr', 'plus', '\\s-'),
  phrase('dual', 'audio', '\\s-'),
  phrase('web', 'dl', '\\s-'),
  phrase('multi', 'sub', '\\s-'),
  '2160p',
  '1080p',
  '720p',
  '480p',
  '4k',
  'uhd',
  'fhd',
  'hdr10',
  'hdr',
  'hevc',
  'h\\.?265',
  'x265',
  'x264',
  'h\\.?264',
  'remux',
  'bluray',
  'bdrip',
  'webrip',
  'proper',
  'repack',
  'multi',
  'dubbed',
  '3d',
  'hd',
  'sd',
  'dovi',
  'dv',
];
const RELEASE_RE = new RegExp(`(?:^|[\\s|/._-])(${RELEASE_WORDS.join('|')})(?=$|[\\s|/._)\\]-])`, 'gi');
/** "Verity - 2026": a year after a final dash. Read after the release words, so "Verity - 2026 FHD" still has it. */
const DASH_YEAR_RE = /\s[–-]\s*(19\d\d|20\d\d)\s*$/;

/** A provider name split into the title it compares by and what it says around it: the year, the language mark
 *  ("|IT|", "DE:") and quality words ("FHD", "[Extended]"). Episode codes are dropped. A name made only of such
 *  words keeps them as its title, so it still has one. */
export function cleanTitle(raw: string): { title: string; year?: number; tags: string[]; lang?: string } {
  const tags: string[] = [];
  let year: number | undefined;
  let lang: string | undefined;
  let text = raw.replace(/┃/g, '|').trim();

  const marks = MARKS_RE.exec(text);
  if (marks) {
    text = text.slice(marks[0].length);
    for (const mark of (marks[1] ?? '').slice(1).split('|')) {
      const upper = mark.toUpperCase();
      if (!lang && /^[A-Z]{2,3}$/.test(upper) && !QUALITY_MARKS.includes(upper)) lang = upper;
      else tags.push(tagName(mark));
    }
  }

  const prefix = languagePrefix(text);
  if (prefix) {
    text = text.slice(prefix.length);
    if (!lang) lang = prefix.code;
  }

  const readGroup = (_: string, inner: string): string => {
    const dated = datedGroup(inner);
    const word = inner.trim();
    if (dated !== undefined) year = year ?? dated;
    else if (word) tags.push(tagName(word));
    return ' ';
  };
  text = text.replace(BRACKETS_RE, readGroup).replace(PARENS_RE, readGroup).replace(EPISODE_RE, ' ');

  const beforeRelease = text;
  text = text.replace(RELEASE_RE, (_: string, word: string) => {
    tags.push(tagName(word));
    return ' ';
  });

  if (!year) {
    const dash = DASH_YEAR_RE.exec(text);
    if (dash && Number(dash[1]) <= new Date().getFullYear() + 1) {
      year = Number(dash[1]);
      text = text.slice(0, dash.index);
    }
  }

  const out: { title: string; year?: number; tags: string[]; lang?: string } = {
    title: normalise(text) || normalise(beforeRelease) || normalise(raw),
    tags,
  };
  if (year) out.year = year;
  if (lang) out.lang = lang;
  return out;
}

/** What cleanTitle drops although it tells titles apart: letters that do not fold to ASCII ("Рокки 2" and "Матрица 2"
 *  both clean to "2") and superscript digits ("Alien³" → "alien"). Such titles never match by name. */
const LOST_RE = /[²³¹À-ÖØ-öø-ʯͰ-῿⁰-⁹Ⰰ-ⷿ぀-퟿\ud840-\udbff豈-﷿ﹰ-ﻼ]/;

/** A provider name as it is compared: '' cannot be compared and equals nothing. */
export function comparable(raw: string): { title: string; year?: number } {
  const c = cleanTitle(raw);
  const out: { title: string; year?: number } = { title: LOST_RE.test(toAscii(raw)) ? '' : c.title };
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

/** An item of the user's own server (0 or absent: unknown): 'sure' on an equal provider id (unless the years are far
 *  apart), else the shared title rule on its names, best answer first. */
export function itemRule(
  q: TitleQuery,
  w: Wanted,
  item: { tmdb: number; imdb?: string; names: ReadonlyArray<string | undefined>; year: number },
): 'sure' | 'possible' | undefined {
  const { tmdb, imdb, year } = item;
  if ((w.tmdb && tmdb === w.tmdb) || (q.imdb && imdb === q.imdb))
    return w.year && year && Math.abs(w.year - year) > 1 ? 'possible' : 'sure';
  const rules = item.names.map((name) => name && matchRule(w, { tmdb, title: comparable(name).title, year }));
  return rules.find((r) => r === 'sure') || rules.find((r) => r === 'possible') || undefined;
}

const FORMATS = new Map<string, Format>([
  ['m3u8', 'hls'],
  ['ts', 'ts'],
  ['mp4', 'mp4'],
  ['m4v', 'mp4'],
  ['mov', 'mp4'],
  ['mkv', 'mkv'],
]);

/** Container extension (Xtream container_extension, URL suffix) → player format. */
export const formatOfExt = (ext: string | undefined): Format => FORMATS.get((ext || '').toLowerCase()) ?? 'other';

// Characters providers draw divider rows with. Dashes of other widths and stars are left out: they appear in names.
const RULE = '[\\-=_*#~•●▬━─═]';
const RULE_ONLY_RE = new RegExp(`^(?:\\s|\\||${RULE})+$`);
const RULE_LONG_RE = new RegExp(`${RULE}{4}`);
const RULE_OPENS_RE = new RegExp(`^[^A-Za-z0-9]*${RULE}{2}`);
const RULE_CLOSES_RE = new RegExp(`${RULE}{2}[^A-Za-z0-9]*$`);

/** A divider row between channels, not a channel: "---Top Italia---", "⭐ ----- AURORA ----- ⭐", "|||". It is drawn
 *  only with rule characters, holds a long rule, or is framed by short rules on both ends. */
export function isSeparator(name: string): boolean {
  const t = name.trim();
  if (!t) return false;
  return RULE_ONLY_RE.test(t) || RULE_LONG_RE.test(t) || (RULE_OPENS_RE.test(t) && RULE_CLOSES_RE.test(t));
}

// ── Channel names ──

/** A channel name as shown: the provider's prefix apart, as a tag. */
/** Quality marks at the end of a channel's name: "FHD", "| UHD", "HEVC", "(4K)". */
const NAME_QUALITY_RE = /\s*(?:[|([-]\s*)?\b(4K|UHD|FHD|HD|SD|HEVC|H\.?265|HDR|[56]0 ?FPS)\b\s*[)\]]?\s*$/i;

/** A channel's name for display only, its trailing quality marks taken out as one chip ("Rai 1 FHD" → "Rai 1", "1080p"):
 *  keys, order and search keep the name as the list gives it, so "Rai 1 HD" and "Rai 1 SD" stay two channels. */
export function nameAndQuality(name: string): { name: string; quality?: string } {
  let rest = name;
  const marks: string[] = [];
  for (let m = NAME_QUALITY_RE.exec(rest); m && m.index > 0; m = NAME_QUALITY_RE.exec(rest)) {
    marks.unshift(tagName(m[1]!.replace(/\s+/g, '')));
    rest = rest.slice(0, m.index);
  }
  rest = rest.replace(/[\s|-]+$/, '');
  // The picture's size says most ("HD HEVC" is HD); a codec or frame rate only when nothing else is said.
  const quality = marks.find((q) => /^(4K|1080p|HD|SD)$/.test(q)) ?? marks[0];
  return rest && quality ? { name: rest, quality } : { name };
}

export interface ChannelLabel {
  name: string;
  /** 'IT', 'ITA', 'EX YU'. */
  tag?: string;
}

/** "EX YU: x", "|IT| x", "IT| x", "IT: x", "ITA| x" (three letters only with a pipe: "AUR: x" is a name). */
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
