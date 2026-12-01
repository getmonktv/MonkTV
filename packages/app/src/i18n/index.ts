// Strings live next to each screen (screens/<name>/strings.ts) as { en: {...}, it: {...} }. The language comes from
// Settings, else the device; English is the fallback. Numbers, dates and plurals use Intl where the device has it.
import { useStore } from 'zustand';
import { platform } from '../platform';
import { settings } from '../state/app';

export type Lang = 'en' | 'it';
export const LANGS: readonly Lang[] = ['en', 'it'];

/** Every language has every key: a missing translation is a type error. */
export type Dict<T> = { readonly [L in Lang]: T };

export function langOf(locale: string | undefined): Lang {
  const l = (locale || '').toLowerCase().split(/[-_]/)[0];
  return l === 'it' ? 'it' : 'en';
}

/** The app language now (outside React). */
export function currentLang(): Lang {
  const l = settings.getState().language;
  return l === 'auto' ? langOf(platform.locale) : l;
}

/** BCP 47 for Intl and the catalog: the device locale when it matches the language (keeps the region), else the language. */
export function currentLocale(): string {
  const lang = currentLang();
  return langOf(platform.locale) === lang ? platform.locale : lang;
}

export function useLang(): Lang {
  const l = useStore(settings, (s) => s.language);
  return l === 'auto' ? langOf(platform.locale) : l;
}

export function useStrings<T>(dict: Dict<T>): T {
  return dict[useLang()] ?? dict.en;
}

const hasIntl = typeof Intl !== 'undefined';

export function formatNumber(n: number, lang: Lang, digits = 0): string {
  try {
    if (hasIntl)
      return new Intl.NumberFormat(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
  } catch {
    /* no locale data */
  }
  const s = n.toFixed(digits);
  return lang === 'it' ? s.replace('.', ',') : s;
}

/** 'one' or 'other' (the forms English and Italian need). */
export function plural(n: number, lang: Lang, forms: { one: string; other: string }): string {
  let cat = n === 1 ? 'one' : 'other';
  try {
    if (hasIntl && Intl.PluralRules) cat = new Intl.PluralRules(lang).select(n) === 'one' ? 'one' : 'other';
  } catch {
    /* no locale data */
  }
  return (cat === 'one' ? forms.one : forms.other).replace('{n}', formatNumber(n, lang));
}

export function formatTime(epochSeconds: number, lang: Lang): string {
  const d = new Date(epochSeconds * 1000);
  try {
    // 12-hour clocks drop the leading zero ("3:52 PM"); 24-hour clocks keep it ("15:52", "09:05").
    if (hasIntl)
      return new Intl.DateTimeFormat(
        lang,
        lang === 'en' ? { hour: 'numeric', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit', hour12: false },
      ).format(d);
  } catch {
    /* no locale data */
  }
  const two = (x: number): string => (x < 10 ? `0${x}` : String(x));
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

export function formatDate(iso: string | number, lang: Lang): string {
  const d = typeof iso === 'number' ? new Date(iso * 1000) : new Date(iso);
  try {
    if (hasIntl) return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
  } catch {
    /* no locale data */
  }
  return d.toDateString();
}

/** "1 h 58 min" / "58 min". */
export function formatRuntime(minutes: number): string {
  const h = Math.floor(minutes / 60),
    m = minutes % 60;
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}
