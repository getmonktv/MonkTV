// The audio and subtitle sheet's rows (docs/design.md › Audio and subtitles), as ARVIO's menu: each row names its
// language in the app's language, then says its kind and where it comes from ("In the file", the add-on's name, the
// release). Audio keeps the stream's order. Subtitles: Off, the profile's languages in order of preference (the file's
// tracks, then the add-ons'), the tracks with no language, then Other languages by name. A long language shows a few
// rows and "Show all". Pure: the sheet draws what it returns.
import { languageKey, type Track } from '@monktv/player/types';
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
  otherLanguages: string;
  showAll: string;
}

/** Rows of one language past which it collapses to the first SHOWN (and the one playing). */
export const SHOWN = 3;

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

export function channelsName(n: number | undefined, w: TrackWords): string | undefined {
  if (!n || n < 1) return undefined;
  if (n === 1) return w.mono;
  if (n === 2) return w.stereo;
  if (n === 3) return '2.1';
  if (n === 6) return '5.1';
  if (n === 8) return '7.1';
  return `${n} ch`;
}

// ── Rows ──

export type Item =
  | {
      type: 'track';
      kind: 'audio' | 'text';
      /** The track's id; null: subtitles off. */
      id: string | null;
      title: string;
      note: string;
      selected: boolean;
      /** A heading drawn above the row (a section's first). */
      head?: string;
    }
  | { type: 'more'; group: string; title: string; note: string; head?: string };

const dot = (parts: (string | undefined | false)[]): string => parts.filter(Boolean).join(' · ');

export function audioItem(t: Track, i: number, selected: boolean, lang: Lang, w: TrackWords): Item {
  const k = kindOf(t);
  return {
    type: 'track',
    kind: 'audio',
    id: t.id,
    title: trackTitle(t, i, lang, w),
    note: dot([
      k.commentary && w.commentary,
      channelsName(t.channels, w),
      codecName(t.codec, t.label),
      languageName(t.language, lang) ? detailOf(t, lang) : '',
    ]),
    selected,
  };
}

/** A subtitle row. `nth`: its number among the same add-on's untitled files of its language (0: the only one). */
function textItem(t: Track, i: number, nth: number, selected: boolean, lang: Lang, w: TrackWords): Item {
  const k = kindOf(t);
  const name = languageName(t.language, lang);
  const detail = name ? detailOf(t, lang) : '';
  return {
    type: 'track',
    kind: 'text',
    id: t.id,
    title: trackTitle(t, i, lang, w),
    note: dot([
      t.from === undefined ? w.inFile : t.from,
      k.forced && w.forced,
      k.sdh && w.sdh,
      detail,
      !detail && nth > 0 && w.file.replace('{n}', String(nth)),
    ]),
    selected,
  };
}

/** The language a profile asks for first comes first. */
const keysOf = (langs: readonly string[]): string[] =>
  langs.map(languageKey).filter((k, i, a) => /^[a-z]{2}$/.test(k) && a.indexOf(k) === i);

export interface TrackLists {
  audio: readonly Track[];
  text: readonly Track[];
  audioId?: string | undefined;
  textId?: string | null | undefined;
}

/** The sheet's rows. `langs`: the profile's languages, in order of preference; `open`: the languages shown whole. */
export function trackItems(
  s: TrackLists,
  langs: readonly string[],
  lang: Lang,
  w: TrackWords,
  open: ReadonlySet<string>,
): Item[] {
  const out: Item[] = [];
  const audioSel = s.audioId ?? s.audio[0]?.id;
  if (s.audio.length > 1)
    s.audio.forEach((a, i) => {
      const it = audioItem(a, i, a.id === audioSel, lang, w);
      out.push(i ? it : { ...it, head: w.audio });
    });
  out.push({ type: 'track', kind: 'text', id: null, title: w.off, note: '', selected: !s.textId, head: w.subtitles });

  // By language, the file's tracks first, then each add-on's in its order. No language: their own group.
  const groups = new Map<string, number[]>();
  const order = s.text
    .map((t, i) => i)
    .sort((a, b) => +(s.text[a]!.from !== undefined) - +(s.text[b]!.from !== undefined));
  for (const i of order) {
    const t = s.text[i]!;
    const name = languageName(t.language, lang);
    const key = name ? languageKey(t.language) : '';
    groups.set(key, (groups.get(key) ?? []).concat(i));
  }
  const wanted = keysOf(langs).filter((k) => groups.has(k));
  const others = [...groups.keys()]
    .filter((k) => k && !wanted.includes(k))
    .sort((a, b) => languageName(a, lang)!.localeCompare(languageName(b, lang)!, lang));

  const emit = (key: string, head?: string): void => {
    const idx = groups.get(key)!;
    const whole = open.has(key) || idx.length <= SHOWN + 1;
    const seen = new Map<string, number>();
    const untitled = new Map<string, number>();
    for (const i of idx) {
      const t = s.text[i]!;
      if (t.from !== undefined && !t.label.trim()) untitled.set(t.from, (untitled.get(t.from) ?? 0) + 1);
    }
    let shown = 0;
    idx.forEach((i, n) => {
      const t = s.text[i]!;
      let nth = 0;
      if (t.from !== undefined && !t.label.trim() && untitled.get(t.from)! > 1) {
        nth = (seen.get(t.from) ?? 0) + 1;
        seen.set(t.from, nth);
      }
      const selected = t.id === s.textId;
      if (!whole && n >= SHOWN && !selected) return;
      const it = textItem(t, i, nth, selected, lang, w);
      out.push(shown++ || !head ? it : { ...it, head });
    });
    if (!whole)
      out.push({
        type: 'more',
        group: key,
        title: w.showAll.replace('{n}', String(idx.length)),
        note: languageName(key, lang) ?? '',
      });
  };
  for (const k of wanted) emit(k);
  if (groups.has('')) emit('');
  others.forEach((k, i) => emit(k, i ? undefined : w.otherLanguages));
  return out;
}

/** A track's name alone (the phone's chips under the bar): its language's, else its title, else "Track 2". */
export const trackTitle = (t: Track, i: number, lang: Lang, w: Pick<TrackWords, 'track'>): string =>
  languageName(t.language, lang) ?? (t.label || w.track.replace('{n}', String(i + 1)));
