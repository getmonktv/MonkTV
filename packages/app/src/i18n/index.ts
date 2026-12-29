// Texts live next to each screen (screens/<name>/strings.ts) in English, and in langs/<language>.ts in every other one
// (dict.ts). The language comes from Settings, else the device; English is the fallback. Numbers, dates and plurals use
// Intl where the device has it.
import { useStore } from 'zustand';
import { isoDay } from '../state/user';
import { dict, localeFor, shown, type Dict, type Lang } from './dict';

export { LANGS, type Lang } from './dict';

/** The app language now (outside React). */
export const currentLang = (): Lang => shown.getState().lang;
/** The same, as Intl and the catalog want it. */
export const currentLocale = (): string => localeFor(currentLang());

export const useLang = (): Lang => useStore(shown, (s) => s.lang);
export const useStrings = <T>(d: Dict<T>): T => d[useLang()];

/** Units, and durations as the catalog and the player say them. */
export const units = dict('units', {
  kb: '{n} KB',
  mb: '{n} MB',
  gb: '{n} GB',
  h: '{h} h',
  hm: '{h} h {m} min',
  m: '{m} min',
  left: '{t} left',
  /** The same where it starts the line. */
  leftStarts: '{t} left',
});
/** The languages that write decimals with a comma. */
const COMMA: readonly Lang[] = ['it', 'fr', 'es', 'de', 'pt'];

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
  // No Intl: grouped by hand, as the language does (Italian and Spanish from 10.000 on).
  const [int, dec] = n.toFixed(digits).split('.') as [string, string | undefined];
  const comma = COMMA.indexOf(lang) >= 0;
  const grouped =
    (lang === 'it' || lang === 'es') && int.replace('-', '').length < 5
      ? int
      : int.replace(/\B(?=(\d{3})+(?!\d))/g, lang === 'fr' ? '\u202f' : comma ? '.' : ',');
  return dec ? grouped + (comma ? ',' : '.') + dec : grouped;
}

/** A source's detail ("4.4 Mbps", "12.3 GB") with the language's own decimals and unit. */
export const localTag = (tag: string, lang: Lang): string => {
  const m = COMMA.indexOf(lang) >= 0 ? /^(\d+)\.(\d+) (GB|MB|Mbps)$/.exec(tag) : null;
  return m ? `${m[1]},${m[2]} ${lang === 'fr' ? m[3]!.replace(/B$/, 'o') : m[3]}` : tag;
};

/** A file's size: "840 MB", "12.3 GB". */
export const formatSize = (bytes: number, lang: Lang): string => {
  const { mb, gb } = units[lang];
  return bytes < 999.5e6
    ? mb.replace('{n}', formatNumber(Math.round(bytes / 1e6), lang))
    : gb.replace('{n}', formatNumber(bytes / 1e9, lang, 1));
};

/** 'one' or 'other' (the forms the app's languages need). */
export function plural(n: number, lang: Lang, forms: { one: string; other: string }): string {
  const rules = intl(`p|${lang}`, () => new Intl.PluralRules(lang));
  const cat = rules ? rules.select(n) : n === 1 || (n === 0 && lang === 'fr') ? 'one' : 'other';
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

/** A date in English and Italian in our own order and spacing ("Wed 2 Dec", "1° aprile 2027"); in the other languages
 *  as each writes it ("1er avril 2027", "2027年4月1日"), except Portuguese's short ones, which would fill a card
 *  ("12 mar 2027", not "12 de mar. de 2027"). */
function dateParts(d: Date, lang: Lang, key: string, opts: Intl.DateTimeFormatOptions, order: string[]): string {
  const own = lang === 'en' || lang === 'it';
  const f = intl(`${key}|${lang}`, () => new Intl.DateTimeFormat(lang, opts));
  if (!f) return d.toDateString();
  if (!own)
    return lang === 'pt' && opts.month !== 'long'
      ? f.format(d).replace(/ de /g, ' ').replace(/[.,]/g, '')
      : f.format(d);
  const p: Record<string, string> = {};
  if (typeof f.formatToParts === 'function') {
    for (const x of f.formatToParts(d)) if (x.type !== 'literal') p[x.type] = x.value;
  } else {
    // Old TV engines (Chromium 38–56: webOS 3) have no formatToParts: each part is formatted alone. A month or a
    // weekday alone is its standalone form, which Italian capitalises ("Agosto"); in a date it is lowercase.
    for (const k of order) {
      const v = opts[k as keyof Intl.DateTimeFormatOptions];
      const one = intl(`${key}.${k}|${lang}`, () => new Intl.DateTimeFormat(lang, { [k]: v, timeZone: opts.timeZone }));
      if (one) p[k] = lang === 'it' ? one.format(d).toLowerCase() : one.format(d);
    }
  }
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
export function formatRuntime(minutes: number, lang: Lang): string {
  const h = Math.floor(minutes / 60),
    m = minutes % 60;
  const u = units[lang];
  return (h ? (m ? u.hm : u.h) : u.m).replace('{h}', String(h)).replace('{m}', String(m));
}

/** What is left to watch: "23 min left" / "ancora 23 min" ("Ancora 23 min" where it `starts` the line). */
export function timeLeft(minutes: number, lang: Lang, starts = false): string {
  return units[lang][starts ? 'leftStarts' : 'left'].replace('{t}', formatRuntime(minutes, lang));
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
