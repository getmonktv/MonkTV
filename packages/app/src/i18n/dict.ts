// The app's languages. English is written beside the screen it belongs to (`dict`); every other language is one file
// (langs/), read when the app first shows it, so a device keeps only the one it uses.
import { createStore } from 'zustand/vanilla';
import { loadLanguageNames } from '@monktv/player/types';
import { platform } from '../platform';
import type { Words } from './words';

/** Each one's own name (Settings › App language) and its full tag (speech recognizers, the page's language). */
export const LANGS = {
  en: { endonym: 'English', speech: 'en-US' },
  it: { endonym: 'Italiano', speech: 'it-IT' },
  fr: { endonym: 'Français', speech: 'fr-FR' },
  es: { endonym: 'Español', speech: 'es-ES' },
  de: { endonym: 'Deutsch', speech: 'de-DE' },
  pt: { endonym: 'Português (Brasil)', speech: 'pt-BR' },
  zh: { endonym: '简体中文', speech: 'zh-CN' },
  ja: { endonym: '日本語', speech: 'ja-JP' },
  ko: { endonym: '한국어', speech: 'ko-KR' },
} as const;
export type Lang = keyof typeof LANGS;
type Other = Exclude<Lang, 'en'>;

const FILES: Record<Other, () => Promise<{ default: Words }>> = {
  it: () => import('./langs/it'),
  fr: () => import('./langs/fr'),
  es: () => import('./langs/es'),
  de: () => import('./langs/de'),
  pt: () => import('./langs/pt'),
  zh: () => import('./langs/zh'),
  ja: () => import('./langs/ja'),
  ko: () => import('./langs/ko'),
};
const read: Partial<Record<Lang, Words>> = {};

/** A screen's texts by language: English until the other's file was read. */
export type Dict<T> = { readonly [L in Lang]: T };
export function dict<T>(id: keyof Words, en: T): Dict<T> {
  const d = { en };
  for (const l of Object.keys(FILES) as Other[])
    Object.defineProperty(d, l, { get: () => (read[l]?.[id] as T | undefined) ?? en });
  return d as Dict<T>;
}

/** The language the app shows. */
export const shown = createStore<{ lang: Lang }>(() => ({ lang: 'en' }));

export async function loadLang(l: Lang): Promise<void> {
  if (l === 'en' || read[l]) return;
  const [file] = await Promise.all([FILES[l](), loadLanguageNames(l)]);
  read[l] = file.default;
}

const languageOf = (locale: string): string => locale.toLowerCase().split(/[-_]/)[0]!;
/** The app's language for a setting: 'auto' is the device's, English when the app does not speak it. */
const langOf = (setting: Lang | 'auto'): Lang => {
  const l = setting === 'auto' ? languageOf(platform.locale || '') : setting;
  return l in LANGS ? (l as Lang) : 'en';
};
/** BCP 47 for Intl and the catalog: the device's own when it is that language (it names the region), else the language. */
export const localeFor = (setting: Lang | 'auto'): string => {
  const device = platform.locale || 'en';
  return setting === 'auto' || languageOf(device) === setting ? device : setting;
};

let wanted: Lang = 'en';
/** Shows the language of a setting, once its file is read: until then, and when it cannot be read, the one before. */
export async function showLang(setting: Lang | 'auto'): Promise<void> {
  const l = (wanted = langOf(setting));
  if (l !== 'en' && !read[l]) await loadLang(l).catch(() => undefined);
  if (wanted !== l || (l !== 'en' && !read[l])) return;
  platform.setLanguage?.(LANGS[l].speech);
  if (shown.getState().lang !== l) shown.setState({ lang: l });
}
