// The rows of the player's Audio and Subtitles panels (docs/design.md › Audio, Subtitles):
// each row names its language in the app's language (with the region or script that reads differently: "Portoghese
// (Brasile)"), then says its kind and where it comes from ("In the file", the add-on's name, the release). Audio keeps
// the stream's order. Subtitles: Off, each language once (the profile's in order of preference, each followed by its
// variants, the tracks with no language, then Other languages by name); a language with several versions opens its own
// page of them (the file's first, then the add-ons', best timed to the source first), each saying what release it was
// made for. Pure: the panels draw what it returns.
import { languageEndonym, languageKey, languageName, languageTag, type Track } from '@monktv/player/types';
import { releaseOf, releaseWords } from '@monktv/sources';
import type { Lang } from '../../i18n';
import type { PlayerStrings } from './strings';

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
    .replace(/\b(e-?ac-?3|ac-?3|aac|dts(-hd)?|true-?hd|atmos|opus|flac|mp[23]|dd\+?)\b/gi, ' ');
  // Its name here, in English, without its region or script, in its own language ("Italiano"), its code.
  const own = languageKey(t.language);
  for (const name of [
    languageName(t.language, lang),
    languageName(t.language, 'en'),
    languageName(own, lang),
    languageName(own, 'en'),
    languageEndonym(own),
    t.language,
  ])
    if (name) rest = rest.replace(new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), ' ');
  rest = rest.replace(/[\s()[\]{}\-–—_.,:;/|·•]+/g, ' ').trim();
  // Its language's code alone ("ita", "eng"), or nothing left: the row's name says it already.
  if (!rest || languageKey(rest) === own) return '';
  return label;
}

/** Audio formats, richest first: a format whose name contains a plainer one's (DTS:X and DTS-HD hold DTS, E-AC3 holds
 *  AC3, mp4a.40.34 is MP3 inside the AAC family's prefix) must be tried before it. */
const AUDIO_FORMATS: readonly (readonly [RegExp, string])[] = [
  [/dts[:\s-]?x/, 'DTS:X'],
  [/dts[.\s-]?hd|dca-ma|dca-hd/, 'DTS-HD'],
  [/true-?hd/, 'TrueHD'],
  [/eac3|e-ac3|eac-3|e-ac-3|ec-3|dd\+/, 'E-AC3'],
  // Only as a word of its own: 'a_ac3' and the like are not plain AC3.
  [/(^|\W)ac-?3(\W|$)/, 'AC3'],
  [/dts|dca/, 'DTS'],
  // Media3 names MPEG audio by its layer: 'mpeg-L2' is broadcast TV's MP2, 'mpeg' MP3.
  [/mpeg-l2|mp2/, 'MP2'],
  [/mp4a\.40\.34|mp3|mpga|^mpeg(\s|$)/, 'MP3'],
  [/aac|mp4a/, 'AAC'],
  [/opus/, 'Opus'],
  [/flac/, 'FLAC'],
  [/(^|\W)ac-?4(\W|$)/, 'AC-4'],
  [/mpegh|mh[am]1/, 'MPEG-H'],
];

/** A short name for an audio track's format. The engine spells codecs many ways ('eac3', 'ec-3', 'mp4a.40.2',
 *  'A_TRUEHD') and a track's title often says more than its codec ('DTS-HD MA 5.1'), so both are read together. */
export function codecName(codec: string | undefined, label = ''): string | undefined {
  const text = `${codec ?? ''} ${label}`.toLowerCase();
  const format = AUDIO_FORMATS.find(([pattern]) => pattern.test(text))?.[1];
  // Atmos only changes how TrueHD is named; other formats keep their plain name.
  if (format === 'TrueHD' && text.indexOf('atmos') >= 0) return 'TrueHD Atmos';
  return format;
}

function channelsName(n: number | undefined, w: PlayerStrings): string | undefined {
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
  /** What a press selects when it is one track: its id; null: subtitles off, or audio this device cannot decode
   *  (nothing to select). */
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
export function audioRows(s: TrackLists, lang: Lang, w: PlayerStrings): Row[] {
  const sel = s.audioId ?? s.audio[0]?.id;
  return s.audio.map((t, i) => {
    const k = kindOf(t);
    return {
      key: t.id,
      id: t.playable === false ? null : t.id,
      count: 1,
      title: trackTitle(s.audio, i, lang, w),
      note: dot([
        t.playable === false && w.cannotDecode,
        k.commentary && w.commentary,
        channelsName(t.channels, w),
        codecName(t.codec, t.label),
        languageName(t.language, lang) ? detailOf(t, lang) : '',
      ]),
      selected: t.id === sel,
    };
  });
}

/** The release a file next to the video was made for, in a few words ("BluRay · EXAMPLE"); '' when its name says
 *  neither its cut nor its group. */
const releaseOfTrack = (t: Track): string => (t.release ? releaseWords(releaseOf(t.release)) : '');

/** A subtitle track's version: where it comes from, whether it is timed to the source that plays, its kind, its own
 *  title, else the release it was made for, else its number among the same add-on's unnamed files of its language
 *  (`nth`; 0: the only one). */
function versionNote(t: Track, nth: number, lang: Lang, w: PlayerStrings): { from: string; rest: string } {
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

/** The subtitle tracks by language tag ('pt', 'pt-BR'; '' for none), each language's the file's first, then the
 *  add-ons' as listed (best timed first: play/controller.ts timedFirst); and each track's number among its add-on's
 *  unnamed files of that language. */
function byLanguage(text: readonly Track[]): { groups: Map<string, number[]>; nth: number[] } {
  const groups = new Map<string, number[]>();
  const order = text.map((_, i) => i).sort((a, b) => +(text[a]!.from !== undefined) - +(text[b]!.from !== undefined));
  for (const i of order) {
    const t = text[i]!;
    const key = languageTag(t.language);
    groups.set(key, (groups.get(key) ?? []).concat(i));
  }
  const nth = text.map(() => 0);
  for (const [key, idx] of groups) {
    if (!key) continue;
    const untitled = new Map<string, number[]>();
    for (const i of idx) {
      const t = text[i]!;
      // One that matches the source is told apart by that, and numbers none.
      if (t.from !== undefined && !t.matches && !t.label.trim() && !releaseOfTrack(t))
        untitled.set(t.from, (untitled.get(t.from) ?? []).concat(i));
    }
    for (const list of untitled.values()) if (list.length > 1) list.forEach((i, n) => (nth[i] = n + 1));
  }
  return { groups, nth };
}

/** The tracks come from more than one place (the file, each add-on), so where each comes from tells them apart. */
const severalOrigins = (text: readonly Track[]): boolean => new Set(text.map((t) => t.from)).size > 1;

/** The language a profile asks for first comes first. */
const keysOf = (langs: readonly string[]): string[] =>
  langs.map(languageKey).filter((k, i, a) => !!k && a.indexOf(k) === i);

/** The Subtitles panel's rows: Off; each language once (`langs`: the profile's, in order of preference, first, each
 *  followed by its regions and scripts by name; then each track with no language; then Other languages by name). A
 *  language with one version is that track; one with several says how many and, when one of them plays, which. */
export function subtitleRows(s: TrackLists, langs: readonly string[], lang: Lang, w: PlayerStrings): Row[] {
  const out: Row[] = [{ key: 'off', id: null, count: 1, title: w.off, note: '', selected: !s.textId }];
  const { groups, nth } = byLanguage(s.text);
  const named = severalOrigins(s.text);
  const byName = (a: string, b: string): number => languageName(a, lang)!.localeCompare(languageName(b, lang)!, lang);
  const tags = [...groups.keys()].filter(Boolean).sort(byName);
  const wanted = keysOf(langs).flatMap((k) => tags.filter((t) => languageKey(t) === k));
  const others = tags.filter((k) => !wanted.includes(k));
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
      note: v ? dot([named && v.from, v.rest]) : '',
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
      title: trackTitle(s.text, i, lang, w),
      note: versionNote(t, 0, lang, w).from,
      selected: t.id === s.textId,
    });
  }
  others.forEach((k, i) => language(k, i ? undefined : w.otherLanguages));
  return out;
}

/** The subtitles the panel lists when the profile keeps to its languages (`langs`: its first and second, each with
 *  every region and script). The video file's own tracks stay, since the device has them anyway, and so does the one
 *  that plays. When no track is in those languages the list is left whole, so the user never faces an empty panel.
 *  An unchanged list comes back as the same array, which the panel reads as "nothing new". */
export function mySubtitles(
  text: readonly Track[],
  langs: readonly string[],
  textId?: string | null,
): readonly Track[] {
  const keys = keysOf(langs);
  const inMyLanguage = (t: Track): boolean => keys.indexOf(languageKey(t.language)) >= 0;
  if (!text.some(inMyLanguage)) return text;
  // Only an add-on's track in another language goes, and never the one that plays.
  const leaves = (t: Track): boolean => !inMyLanguage(t) && t.from !== undefined && t.id !== textId;
  return text.some(leaves) ? text.filter((t) => !leaves(t)) : text;
}

/** A language's page: its versions, the file's first, then the add-ons' (best timed to the source first). Each is
 *  named by what it is: Matches this source, its kind, its own title or release, else (one that does not match)
 *  "File 2", else where it comes from; that is its note when there is more than one place. */
export function versionRows(s: TrackLists, key: string, lang: Lang, w: PlayerStrings): Row[] {
  const { groups, nth } = byLanguage(s.text);
  const named = severalOrigins(s.text);
  return (groups.get(key) ?? []).map((i) => {
    const t = s.text[i]!;
    const v = versionNote(t, nth[i]!, lang, w);
    return {
      key: t.id,
      id: t.id,
      count: 1,
      title: v.rest || v.from,
      note: v.rest && named ? v.from : '',
      selected: t.id === s.textId,
    };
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

/** The name of `list[i]` alone: its language's, else its title, else "Track 2", its number among the tracks of the
 *  list with neither. */
function trackTitle(list: readonly Track[], i: number, lang: Lang, w: PlayerStrings): string {
  const named = (t: Track): string | undefined => languageName(t.language, lang) ?? (t.label.trim() || undefined);
  const name = named(list[i]!);
  if (name) return name;
  let n = 0;
  for (let j = 0; j <= i; j++) if (!named(list[j]!)) n++;
  return w.track.replace('{n}', String(n));
}

/** The phone's audio chip: the playing track's name and channels ("Italiano 5.1"); undefined: no audio known. */
export function audioLabel(s: TrackLists, lang: Lang, w: PlayerStrings): string | undefined {
  const i = Math.max(
    0,
    s.audio.findIndex((a) => a.id === s.audioId),
  );
  const t = s.audio[i];
  return t ? [trackTitle(s.audio, i, lang, w), channelsName(t.channels, w)].filter(Boolean).join(' ') : undefined;
}

/** The phone's subtitles chip: the playing subtitle's name, else "Subtitles off". */
export function subtitleLabel(s: TrackLists, lang: Lang, w: PlayerStrings): string {
  const i = s.text.findIndex((t) => t.id === s.textId);
  return i >= 0 ? trackTitle(s.text, i, lang, w) : w.subtitlesOff;
}
