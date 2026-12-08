// The rows of the player's Audio and Subtitles panels (docs/design.md › Audio, Subtitles), as ARVIO's phone panels:
// each row names its language in the app's language, then says its kind and where it comes from ("In the file", the
// add-on's name, the release). Audio keeps the stream's order. Subtitles: Off, each language once (the profile's in
// order of preference, the tracks with no language, then Other languages by name); a language with several versions
// opens its own page of them (the file's first, then the add-ons', best timed to the source first), each saying what
// release it was made for. Pure: the panels draw what it returns.
import { languageKey, type Track } from '@monktv/player/types';
import { releaseOf, releaseWords } from '@monktv/sources';
import type { Lang } from '../../i18n';

export interface TrackWords {
  audio: string;
  subtitles: string;
  off: string;
  track: string;
  inFile: string;
  forced: string;
  sdh: string;
  commentary: string;
  mono: string;
  stereo: string;
  file: string;
  matches: string;
  otherLanguages: string;
  subtitlesOff: string;
}

// ── Language names ──

/** The names of the languages add-ons answer most, for engines without Intl.DisplayNames (Hermes, older TVs). */
const NAMES: Record<string, [en: string, it: string]> = {
  ar: ['Arabic', 'Arabo'],
  bg: ['Bulgarian', 'Bulgaro'],
  bn: ['Bangla', 'Bengalese'],
  bs: ['Bosnian', 'Bosniaco'],
  ca: ['Catalan', 'Catalano'],
  cs: ['Czech', 'Ceco'],
  da: ['Danish', 'Danese'],
  de: ['German', 'Tedesco'],
  el: ['Greek', 'Greco'],
  en: ['English', 'Inglese'],
  es: ['Spanish', 'Spagnolo'],
  et: ['Estonian', 'Estone'],
  eu: ['Basque', 'Basco'],
  fa: ['Persian', 'Persiano'],
  fi: ['Finnish', 'Finlandese'],
  fr: ['French', 'Francese'],
  he: ['Hebrew', 'Ebraico'],
  hi: ['Hindi', 'Hindi'],
  hr: ['Croatian', 'Croato'],
  hu: ['Hungarian', 'Ungherese'],
  id: ['Indonesian', 'Indonesiano'],
  is: ['Icelandic', 'Islandese'],
  it: ['Italian', 'Italiano'],
  ja: ['Japanese', 'Giapponese'],
  ko: ['Korean', 'Coreano'],
  lt: ['Lithuanian', 'Lituano'],
  lv: ['Latvian', 'Lettone'],
  mk: ['Macedonian', 'Macedone'],
  ms: ['Malay', 'Malese'],
  nl: ['Dutch', 'Olandese'],
  no: ['Norwegian', 'Norvegese'],
  pl: ['Polish', 'Polacco'],
  pt: ['Portuguese', 'Portoghese'],
  ro: ['Romanian', 'Rumeno'],
  ru: ['Russian', 'Russo'],
  sk: ['Slovak', 'Slovacco'],
  sl: ['Slovenian', 'Sloveno'],
  sq: ['Albanian', 'Albanese'],
  sr: ['Serbian', 'Serbo'],
  sv: ['Swedish', 'Svedese'],
  th: ['Thai', 'Thailandese'],
  tr: ['Turkish', 'Turco'],
  uk: ['Ukrainian', 'Ucraino'],
  vi: ['Vietnamese', 'Vietnamita'],
  zh: ['Chinese', 'Cinese'],
};

type Names = { of(code: string): string | undefined };
const displayNames = new Map<string, Names | null>();
function namesIn(lang: string): Names | null {
  let n = displayNames.get(lang);
  if (n === undefined) {
    const DN = (Intl as unknown as { DisplayNames?: new (l: string[], o: { type: string }) => Names }).DisplayNames;
    try {
      n = DN ? new DN([lang], { type: 'language' }) : null;
    } catch {
      n = null; // no locale data
    }
    displayNames.set(lang, n);
  }
  return n;
}

/** A language's name in the app's language (or another), capitalised ("Italiano", "Inglese"); undefined when
 *  unknown. */
export function languageName(code: string | undefined, lang: Lang | string): string | undefined {
  const key = languageKey(code);
  if (!/^[a-z]{2}$/.test(key) || key === 'un') return undefined;
  let n: string | undefined;
  try {
    n = namesIn(lang)?.of(key);
  } catch {
    /* not a code it knows */
  }
  if (!n || n.toLowerCase() === key)
    n = lang === 'it' || lang === 'en' ? NAMES[key]?.[lang === 'it' ? 1 : 0] : undefined;
  return n ? n.charAt(0).toUpperCase() + n.slice(1) : undefined;
}

// ── What a track is ──

const FORCED = /\b(forced|forzat[io]|forc[ée]s?|erzwungen|forzados?|signs?)\b/i;
const SDH =
  /\b(sdh|cc|hi|hearing[ -]impaired|non ?udenti|sordi|closed captions?|captions|sourds|malentendants|hörgeschädigte)\b/i;
const COMMENTARY = /\b(commentary|commento|commentaire|kommentar|comentarios?|audio ?description|ad)\b/i;
/** Words that say a track is the usual one: they tell nothing. */
const PLAIN =
  /\b(regolari|full|complete|normal|standard|default|subs?|subtitles?|sottotitoli|audio|track|traccia|stereo|mono|dialogue?)\b/gi;

export interface Kind {
  forced: boolean;
  sdh: boolean;
  commentary: boolean;
}
/** The engine's flags, else what the track's own title says ("FORCED", "NON UDENTI", "English SDH"). */
export const kindOf = (t: Track): Kind => ({
  forced: !!t.forced || FORCED.test(t.label),
  sdh: !!t.sdh || SDH.test(t.label),
  commentary: !!t.commentary || COMMENTARY.test(t.label),
});

/** The track's own title when it says more than its language and kind ("Signs & Songs", a release); else ''. */
export function detailOf(t: Track, lang: Lang): string {
  const label = t.label.trim();
  if (!label) return '';
  let rest = label
    .replace(FORCED, ' ')
    .replace(SDH, ' ')
    .replace(COMMENTARY, ' ')
    .replace(PLAIN, ' ')
    .replace(/\b\d(\.\d)?\b/g, ' ')
    .replace(/\b(e-?ac-?3|ac-?3|aac|dts(-hd)?|truehd|atmos|opus|flac|mp3|dd\+?)\b/gi, ' ');
  // Its name here, in English, in its own language ("Italiano"), its code.
  const own = languageKey(t.language);
  for (const name of [
    languageName(t.language, lang),
    languageName(t.language, 'en'),
    languageName(own, own),
    t.language,
  ])
    if (name) rest = rest.replace(new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), ' ');
  rest = rest.replace(/[\s()[\]{}\-–—_.,:;/|·•]+/g, ' ').trim();
  // A language code alone ("ita", "eng"), or nothing left: the row's name says it already.
  if (!rest || (/^[a-z]{2,3}$/i.test(rest) && languageName(rest, lang))) return '';
  return label;
}

/** ARVIO's names for an audio codec, from the engine's ('eac3', 'ec-3', 'mp4a.40.2', 'A_TRUEHD'). */
export function codecName(codec: string | undefined, label = ''): string | undefined {
  const h = `${codec ?? ''} ${label}`.toLowerCase();
  if (/dts[:\s-]?x/.test(h)) return 'DTS:X';
  if (/dts[\s-]?hd|dca-(ma|hd)/.test(h)) return 'DTS-HD';
  if (/truehd/.test(h)) return /atmos/.test(h) ? 'TrueHD Atmos' : 'TrueHD';
  if (/e-?ac-?3|ec-3|dd\+/.test(h)) return 'E-AC3';
  if (/\bac-?3\b/.test(h)) return 'AC3';
  if (/dts|dca/.test(h)) return 'DTS';
  if (/mp4a\.40\.34|mp3|mpga/.test(h)) return 'MP3';
  if (/aac|mp4a/.test(h)) return 'AAC';
  if (/opus/.test(h)) return 'Opus';
  if (/flac/.test(h)) return 'FLAC';
  return undefined;
}

function channelsName(n: number | undefined, w: TrackWords): string | undefined {
  if (!n || n < 1) return undefined;
  if (n === 1) return w.mono;
  if (n === 2) return w.stereo;
  if (n === 3) return '2.1';
  if (n === 6) return '5.1';
  if (n === 8) return '7.1';
  return `${n} ch`;
}

// ── Rows ──

export interface Row {
  /** Unique in its list: a track's id; 'off'; a language's code ('en') or '#<id>' for a track with no language. */
  key: string;
  title: string;
  note: string;
  /** It plays (a language: one of its versions plays). */
  selected: boolean;
  /** A language's versions: more than one opens its page. */
  count: number;
  /** What a press selects when it is one track: its id; null: subtitles off. */
  id: string | null;
  /** A heading drawn above the row (a section's first). */
  head?: string;
}

const dot = (parts: (string | undefined | false)[]): string => parts.filter(Boolean).join(' · ');

export interface TrackLists {
  audio: readonly Track[];
  text: readonly Track[];
  audioId?: string | undefined;
  textId?: string | null | undefined;
}

/** Every audio track in the stream's order: its language, then Commentary, channels, codec and its own title. */
export function audioRows(s: TrackLists, lang: Lang, w: TrackWords): Row[] {
  const sel = s.audioId ?? s.audio[0]?.id;
  return s.audio.map((t, i) => {
    const k = kindOf(t);
    return {
      key: t.id,
      id: t.id,
      count: 1,
      title: trackTitle(t, i, lang, w),
      note: dot([
        k.commentary && w.commentary,
        channelsName(t.channels, w),
        codecName(t.codec, t.label),
        languageName(t.language, lang) ? detailOf(t, lang) : '',
      ]),
      selected: t.id === sel,
    };
  });
}

/** The release a file next to the video was made for, in a few words ("BluRay · GalaxyRG"); '' when its name says
 *  neither its cut nor its group. */
const releaseOfTrack = (t: Track): string => (t.release ? releaseWords(releaseOf(t.release)) : '');

/** A subtitle track's version: where it comes from, whether it is timed to the source that plays, its kind, its own
 *  title, else the release it was made for, else its number among the same add-on's unnamed files of its language
 *  (`nth`; 0: the only one). */
function versionNote(t: Track, nth: number, lang: Lang, w: TrackWords): { from: string; rest: string } {
  const k = kindOf(t);
  const detail = (languageName(t.language, lang) ? detailOf(t, lang) : '') || releaseOfTrack(t);
  return {
    from: t.from === undefined ? w.inFile : t.from,
    rest: dot([
      t.matches && w.matches,
      k.forced && w.forced,
      k.sdh && w.sdh,
      detail,
      !detail && nth > 0 && w.file.replace('{n}', String(nth)),
    ]),
  };
}

/** The subtitle tracks by language ('' for none), each language's the file's first, then the add-ons' as listed (best
 *  timed first: play/controller.ts timedFirst); and each track's number among its add-on's unnamed files of that
 *  language. */
function byLanguage(text: readonly Track[], lang: Lang): { groups: Map<string, number[]>; nth: number[] } {
  const groups = new Map<string, number[]>();
  const order = text.map((_, i) => i).sort((a, b) => +(text[a]!.from !== undefined) - +(text[b]!.from !== undefined));
  for (const i of order) {
    const t = text[i]!;
    const key = languageName(t.language, lang) ? languageKey(t.language) : '';
    groups.set(key, (groups.get(key) ?? []).concat(i));
  }
  const nth = text.map(() => 0);
  for (const [key, idx] of groups) {
    if (!key) continue;
    const untitled = new Map<string, number[]>();
    for (const i of idx) {
      const t = text[i]!;
      if (t.from !== undefined && !t.label.trim() && !releaseOfTrack(t))
        untitled.set(t.from, (untitled.get(t.from) ?? []).concat(i));
    }
    for (const list of untitled.values()) if (list.length > 1) list.forEach((i, n) => (nth[i] = n + 1));
  }
  return { groups, nth };
}

/** The language a profile asks for first comes first. */
const keysOf = (langs: readonly string[]): string[] =>
  langs.map(languageKey).filter((k, i, a) => /^[a-z]{2}$/.test(k) && a.indexOf(k) === i);

/** The Subtitles panel's rows: Off; each language once (`langs`: the profile's, in order of preference, first; then
 *  each track with no language; then Other languages by name). A language with one version is that track; one with
 *  several says how many and, when one of them plays, which. */
export function subtitleRows(s: TrackLists, langs: readonly string[], lang: Lang, w: TrackWords): Row[] {
  const out: Row[] = [{ key: 'off', id: null, count: 1, title: w.off, note: '', selected: !s.textId }];
  const { groups, nth } = byLanguage(s.text, lang);
  const wanted = keysOf(langs).filter((k) => groups.has(k));
  const others = [...groups.keys()]
    .filter((k) => k && !wanted.includes(k))
    .sort((a, b) => languageName(a, lang)!.localeCompare(languageName(b, lang)!, lang));
  const language = (key: string, head?: string): void => {
    const idx = groups.get(key)!;
    const playing = idx.find((i) => s.text[i]!.id === s.textId);
    const one = idx.length === 1 ? idx[0]! : undefined;
    const shown = one ?? playing;
    const v = shown === undefined ? undefined : versionNote(s.text[shown]!, nth[shown]!, lang, w);
    out.push({
      key,
      id: one === undefined ? null : s.text[one]!.id,
      count: idx.length,
      title: languageName(key, lang)!,
      note: v ? dot([v.from, v.rest]) : '',
      selected: playing !== undefined,
      ...(head ? { head } : {}),
    });
  };
  for (const k of wanted) language(k);
  for (const i of groups.get('') ?? []) {
    const t = s.text[i]!;
    out.push({
      key: `#${t.id}`,
      id: t.id,
      count: 1,
      title: trackTitle(t, i, lang, w),
      note: versionNote(t, 0, lang, w).from,
      selected: t.id === s.textId,
    });
  }
  others.forEach((k, i) => language(k, i ? undefined : w.otherLanguages));
  return out;
}

/** A language's page: its versions, the file's first, then the add-ons' (best timed to the source first). Each is
 *  named by where it comes from; its note says Matches this source, its kind, its own title or release, else
 *  "File 2". */
export function versionRows(s: TrackLists, key: string, lang: Lang, w: TrackWords): Row[] {
  const { groups, nth } = byLanguage(s.text, lang);
  return (groups.get(key) ?? []).map((i) => {
    const t = s.text[i]!;
    const v = versionNote(t, nth[i]!, lang, w);
    return { key: t.id, id: t.id, count: 1, title: v.from, note: v.rest, selected: t.id === s.textId };
  });
}

/** How many tracks of `live` a frozen list lacks; -1: freeze again (it was empty: nothing on screen moves; or one of
 *  its own is gone: another stream). */
export function newTracks(frozen: readonly Track[], live: readonly Track[]): number {
  if (frozen === live) return 0;
  if (!frozen.length) return live.length ? -1 : 0;
  const ids = new Set(live.map((t) => t.id));
  if (frozen.some((t) => !ids.has(t.id))) return -1;
  const had = new Set(frozen.map((t) => t.id));
  return live.filter((t) => !had.has(t.id)).length;
}

/** A track's name alone: its language's, else its title, else "Track 2". */
export const trackTitle = (t: Track, i: number, lang: Lang, w: Pick<TrackWords, 'track'>): string =>
  languageName(t.language, lang) ?? (t.label || w.track.replace('{n}', String(i + 1)));

/** The phone's audio chip: the playing track's name and channels ("Italiano 5.1"); undefined: no audio known. */
export function audioLabel(s: TrackLists, lang: Lang, w: TrackWords): string | undefined {
  const i = Math.max(
    0,
    s.audio.findIndex((a) => a.id === s.audioId),
  );
  const t = s.audio[i];
  return t ? [trackTitle(t, i, lang, w), channelsName(t.channels, w)].filter(Boolean).join(' ') : undefined;
}

/** The phone's subtitles chip: the playing subtitle's name, else "Subtitles off". */
export function subtitleLabel(s: TrackLists, lang: Lang, w: TrackWords): string {
  const i = s.text.findIndex((t) => t.id === s.textId);
  return i >= 0 ? trackTitle(s.text[i]!, i, lang, w) : w.subtitlesOff;
}
