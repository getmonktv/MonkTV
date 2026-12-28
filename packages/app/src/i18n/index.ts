// Strings live next to each screen (screens/<name>/strings.ts) as { en: {...}, it: {...} }. The language comes from
// Settings, else the device; English is the fallback. Numbers, dates and plurals use Intl where the device has it.
import { useStore } from 'zustand';
import { platform } from '../platform';
import { settings } from '../state/app';
import { isoDay } from '../state/user';

/** The app's languages: each one's own name (Settings › App language) and the tag speech recognizers know. */
export const LANGS = {
  en: { endonym: 'English', speech: 'en-US' },
  it: { endonym: 'Italiano', speech: 'it-IT' },
} as const;
export type Lang = keyof typeof LANGS;
const ALL = Object.keys(LANGS) as Lang[];

/** Every language has every key: a missing translation is a type error. */
export type Dict<T> = { readonly [L in Lang]: T };

function langOf(locale: string | undefined): Lang {
  const l = (locale || '').toLowerCase().split(/[-_]/)[0];
  return ALL.indexOf(l as Lang) >= 0 ? (l as Lang) : 'en';
}
/** The device's language, fixed for the session (platform.locale never changes): not parsed again on every render. */
const DEVICE: Lang = langOf(platform.locale);
/** A language setting: 'auto' is the device's. */
const resolve = (l: Lang | 'auto'): Lang => (l === 'auto' ? DEVICE : l);

/** The app language now (outside React). */
export function currentLang(): Lang {
  return resolve(settings.getState().language);
}

/** BCP 47 for Intl and the catalog: the device locale when it matches the language (keeps the region), else the language. */
export function currentLocale(): string {
  const lang = currentLang();
  return DEVICE === lang ? platform.locale : lang;
}

export function useLang(): Lang {
  return resolve(useStore(settings, (s) => s.language));
}

export function useStrings<T>(dict: Dict<T>): T {
  return dict[useLang()] ?? dict.en;
}

const hasIntl = typeof Intl !== 'undefined';
const formats = new Map<string, unknown>();

/** One Intl object per key (locale and options): building one costs ~19 ms on a fast machine, far more on a TV.
 *  Undefined without Intl or locale data. */
function intl<T>(key: string, make: () => T): T | undefined {
  if (!hasIntl) return undefined;
  let f = formats.get(key) as T | undefined;
  if (f === undefined) {
    try {
      f = make();
    } catch {
      return undefined;
    }
    formats.set(key, f);
  }
  return f;
}

export function formatNumber(n: number, lang: Lang, digits = 0): string {
  const f = intl(
    `n|${lang}|${digits}`,
    () => new Intl.NumberFormat(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits }),
  );
  if (f) return f.format(n);
  // No Intl: grouped by hand, as the language does (Italian from 10.000 on).
  const [int, dec] = n.toFixed(digits).split('.') as [string, string | undefined];
  const grouped =
    lang === 'it' && int.replace('-', '').length < 5
      ? int
      : int.replace(/\B(?=(\d{3})+(?!\d))/g, lang === 'it' ? '.' : ',');
  return dec ? grouped + (lang === 'it' ? ',' : '.') + dec : grouped;
}

/** A source's detail ("4.4 Mbps", "12.3 GB") with the language's own decimals. */
export const localTag = (tag: string, lang: Lang): string =>
  lang === 'it' ? tag.replace(/^(\d+)\.(\d+) (GB|Mbps)$/, '$1,$2 $3') : tag;

/** A file's size: "840 MB", "12.3 GB". */
export const formatSize = (bytes: number, lang: Lang): string =>
  bytes < 999.5e6 ? `${formatNumber(Math.round(bytes / 1e6), lang)} MB` : `${formatNumber(bytes / 1e9, lang, 1)} GB`;

/** 'one' or 'other' (the forms English and Italian need). */
export function plural(n: number, lang: Lang, forms: { one: string; other: string }): string {
  const rules = intl(`p|${lang}`, () => new Intl.PluralRules(lang));
  const cat = rules ? (rules.select(n) === 'one' ? 'one' : 'other') : n === 1 ? 'one' : 'other';
  return (cat === 'one' ? forms.one : forms.other).replace('{n}', formatNumber(n, lang));
}

const two = (x: number): string => (x < 10 ? `0${x}` : String(x));

export function formatTime(epochSeconds: number, lang: Lang): string {
  const d = new Date(epochSeconds * 1000);
  // 12-hour clocks drop the leading zero ("3:52 PM"); 24-hour clocks keep it ("15:52", "09:05").
  const f = intl(
    `t|${lang}`,
    () =>
      new Intl.DateTimeFormat(
        lang,
        lang === 'en' ? { hour: 'numeric', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit', hour12: false },
      ),
  );
  return f ? f.format(d) : `${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** The parts of a date in our own order and spacing ("Wed 2 Dec", "1° aprile 2027"), whatever the locale's order. */
function dateParts(d: Date, lang: Lang, key: string, opts: Intl.DateTimeFormatOptions, order: string[]): string {
  const f = intl(`${key}|${lang}`, () => {
    const x = new Intl.DateTimeFormat(lang, opts);
    if (typeof x.formatToParts !== 'function') throw new Error('no formatToParts');
    return x;
  });
  if (!f) return d.toDateString();
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(d)) if (x.type !== 'literal') p[x.type] = x.value;
  // Italian writes the first day of a month as an ordinal.
  if (lang === 'it' && p.day === '1') p.day = '1°';
  return order
    .map((k) => p[k])
    .filter(Boolean)
    .join(' ');
}

/** A date (epoch seconds, or an ISO string: a day alone is that day in every time zone, so read at noon) with its day,
 *  month and year. */
const fullDate = (iso: string | number, lang: Lang, month: 'long' | 'short'): string =>
  dateParts(
    new Date(typeof iso === 'number' ? iso * 1000 : iso.length === 10 ? `${iso}T12:00:00` : iso),
    lang,
    `d${month}`,
    { day: 'numeric', month, year: 'numeric' },
    ['day', 'month', 'year'],
  );

/** "1° aprile 2027" / "1 April 2027". */
export const formatDate = (iso: string | number, lang: Lang): string => fullDate(iso, lang, 'long');

/** "21 ago 2027" / "21 Aug 2027". */
export const formatShortDate = (iso: string | number, lang: Lang): string => fullDate(iso, lang, 'short');

/** A release still to come, as a card says it: "12 mar", or "12 mar 2027" in another year than this one. The date is
 *  a calendar day ('YYYY-MM-DD', a time after it ignored), never moved by the time zone, and compared with the device's
 *  day. Undefined from that day on, or without a date. */
export function upcomingDate(released: string | undefined, lang: Lang, now: Date = new Date()): string | undefined {
  const m = released ? /^(\d{4})-(\d{2})-(\d{2})/.exec(released) : null;
  if (!m || m[0] <= isoDay(now)) return undefined;
  const y = Number(m[1]);
  // The day itself, written in UTC: neither the device's zone nor a formatter made in another one moves it.
  const d = new Date(Date.UTC(y, Number(m[2]) - 1, Number(m[3]), 12));
  return y === now.getFullYear()
    ? dateParts(d, lang, 'cd', { day: 'numeric', month: 'short', timeZone: 'UTC' }, ['day', 'month'])
    : dateParts(d, lang, 'cy', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }, [
        'day',
        'month',
        'year',
      ]);
}

/** A day: 'day' "mer 2" / "Wed 2"; 'short' "mer 2 dic" / "Wed 2 Dec"; 'long' "mercoledì 2 dicembre" /
 *  "Wednesday 2 December". */
export function formatDay(epochSeconds: number, lang: Lang, size: 'long' | 'short' | 'day' = 'long'): string {
  const d = new Date(epochSeconds * 1000);
  if (size === 'day') return dateParts(d, lang, 'wd', { weekday: 'short', day: 'numeric' }, ['weekday', 'day']);
  return dateParts(d, lang, `w${size}`, { weekday: size, day: 'numeric', month: size }, ['weekday', 'day', 'month']);
}

/** "1 h 58 min" / "58 min". */
export function formatRuntime(minutes: number): string {
  const h = Math.floor(minutes / 60),
    m = minutes % 60;
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

/** What is left to watch: "23 min left" / "ancora 23 min" ("Ancora 23 min" where it `starts` the line). */
export function timeLeft(minutes: number, lang: Lang, starts = false): string {
  const t = formatRuntime(minutes);
  return lang === 'it' ? `${starts ? 'Ancora' : 'ancora'} ${t}` : `${t} left`;
}

/** The hours of a programme: "20:45–21:30". */
export const formatSpan = (start: number, end: number, lang: Lang): string =>
  `${formatTime(start, lang)}–${formatTime(end, lang)}`;

/** A position: "1:02:03" or "2:03". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    r = s % 60;
  return h ? `${h}:${two(m)}:${two(r)}` : `${m}:${two(r)}`;
}

/** "S1 E2": an episode's code, the same in every language. */
export function episodeCode(season: number, episode: number): string {
  return `S${season} E${episode}`;
}
