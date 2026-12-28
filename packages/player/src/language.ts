// What a track's language is and its name, the same on every engine: Hermes and old TVs have no Intl.DisplayNames, so
// both come from CLDR's data (cldr.ts and names/, written by scripts/languages.ts), read once on first use.
import { ALIASES, EN, ENDONYMS, LANGUAGES, REGIONS, SCRIPTS, SCRIPT_OF } from './cldr';

/** OpenSubtitles' own codes (opensubtitles.org/addons/export_languages.php: its three- and two-letter columns) and
 *  fansubs' chs/cht, as the tags they mean. Some are other languages' ISO 639-3 codes ('pob', 'spl'): add-ons mean
 *  these. */
const EXTRA: Record<string, string> = {
  pob: 'pt-BR',
  pb: 'pt-BR',
  pom: 'pt-MZ',
  pm: 'pt-MZ',
  spl: 'es-419',
  ea: 'es-419',
  spn: 'es-ES',
  sp: 'es-ES',
  zht: 'zh-Hant',
  zt: 'zh-Hant',
  cht: 'zh-Hant',
  chs: 'zh-Hans',
  // Chinese and Japanese bilingual: the language alone.
  zhe: 'zh',
  ze: 'zh',
  jpe: 'ja',
  je: 'ja',
  zhc: 'yue',
  zc: 'yue',
  mne: 'cnr',
  me: 'cnr',
  at: 'ast',
  aj: 'azb',
  ex: 'ext',
  iv: 'isv',
  ma: 'mni',
  pr: 'prs',
  rk: 'rki',
  sx: 'sat',
  sy: 'syr',
  tm: 'tet',
  tp: 'tok',
  sb: 'wen',
  zg: 'zgh',
};
/** Codes that name no language: undetermined, several, none, uncoded. */
const NONE = new Set(['und', 'mul', 'zxx', 'mis']);
/** Languages whose regions read differently (Brazilian Portuguese, Latin American Spanish, Canadian French), with
 *  their unmarked region: 'spa' and 'spn' are one Spanish. Every other language's region is the language itself. */
const REGIONAL: Record<string, string> = { es: 'ES', pt: 'PT', fr: 'FR' };

const pairs = (s: string): Map<string, string> => new Map(s.split(' ').map((p) => p.split('=') as [string, string]));
const zip = (codes: string, names: string): Map<string, string> => {
  const n = names.split('|');
  return new Map(codes.split(' ').map((c, i) => [c, n[i] ?? '']));
};
type Names = Record<'languages' | 'scripts' | 'regions', Map<string, string>>;
interface Data {
  alias: Map<string, string>;
  script: Map<string, string>;
  byName: Map<string, string>;
  own: Map<string, string>;
  names: Record<string, Names>;
}
let data: Data | undefined;
type Packed = typeof EN;
/** The names in the app's other languages: each read when the app shows it. */
const FILES: Record<string, () => Promise<{ default: Packed }>> = {
  it: () => import('./names/it'),
  fr: () => import('./names/fr'),
  es: () => import('./names/es'),
  de: () => import('./names/de'),
  pt: () => import('./names/pt'),
  zh: () => import('./names/zh'),
  ja: () => import('./names/ja'),
  ko: () => import('./names/ko'),
};
const unpack = (n: Packed): Names => ({
  languages: zip(LANGUAGES, n.languages),
  scripts: zip(SCRIPTS, n.scripts),
  regions: zip(REGIONS, n.regions),
});
/** A language written as its name ("English", "Italiano", "Deutsch"). */
const known = (byName: Map<string, string>, map: Map<string, string>): void =>
  map.forEach((n, c) => {
    if (n && !byName.has(n.toLowerCase())) byName.set(n.toLowerCase(), c);
  });

/** Reads the languages' names in `lang`: `languageName` answers in English before. */
export async function loadLanguageNames(lang: string): Promise<void> {
  const file = FILES[lang];
  const d = cldr();
  if (!file || d.names[lang]) return;
  const n = (d.names[lang] = unpack((await file()).default));
  known(d.byName, n.languages);
}

function cldr(): Data {
  if (data) return data;
  const names = { en: unpack(EN) };
  const own = new Map(ENDONYMS.split('|').map((p) => p.split('=') as [string, string]));
  const byName = new Map<string, string>();
  known(byName, names.en.languages);
  known(byName, own);
  data = { alias: pairs(ALIASES), script: pairs(SCRIPT_OF), byName, own, names };
  return data;
}

/** A language as one canonical tag, whatever way it is written ('ita', 'it-IT', 'ger', 'ces', 'pob', 'es-419',
 *  'zh-TW', 'Italiano'): its ISO 639-1 code, else its ISO 639-3 one ('sin' → 'si', 'ast'); a script only when it is not
 *  the language's usual one ('zh-Hant', 'sr-Latn'); a region only for a language whose regions read differently
 *  ('pt-BR', 'es-419'; 'en-US' is 'en'). '' when it names no language ('und', '', a word that is no language's name). */
export function languageTag(l: string | undefined): string {
  const raw = (l ?? '').trim().toLowerCase().replace(/_/g, '-');
  const d = cldr();
  // A name only when it is no code ('ga' is Irish, not Ga).
  const parts = (EXTRA[raw] ?? (/^[a-z]{2,3}(-|$)/.test(raw) ? raw : (d.byName.get(raw) ?? raw))).split('-');
  let lang = EXTRA[parts[0]!] ?? parts[0]!;
  if (!/^[a-z]{2,3}$/.test(lang) || NONE.has(lang)) return '';
  let script = '';
  let region = '';
  for (const p of parts.slice(1)) {
    if (p.length === 4 && /^[a-z]+$/i.test(p) && !script && !region)
      script = p[0]!.toUpperCase() + p.slice(1).toLowerCase();
    else if (/^([a-z]{2}|\d{3})$/i.test(p) && !region) region = p.toUpperCase();
    else break;
  }
  const alias = d.alias.get(lang);
  if (alias) {
    const [a, ...rest] = alias.split('-');
    lang = a!;
    for (const p of rest)
      if (p.length === 4) script ||= p;
      else region ||= p;
  }
  // Chinese: a region says its script (Taiwan, Hong Kong and Macau write Traditional), never more.
  if (lang === 'zh' && region && !script) script = /^(TW|HK|MO)$/.test(region) ? 'Hant' : 'Hans';
  if (script === (d.script.get(lang) ?? 'Latn')) script = '';
  if (REGIONAL[lang] === region || !REGIONAL[lang]) region = '';
  return [lang, script, region].filter(Boolean).join('-');
}

/** A language's key: its tag's language alone. Two are the same language when their keys are ('pob' and 'por': 'pt');
 *  '' when it names none. */
export const languageKey = (l: string | undefined): string => languageTag(l).split('-')[0]!;

/** A language's name in `lang` (one read by `loadLanguageNames`; English for others), capitalised, with its script or region
 *  when its tag has one: "Italiano", "Portoghese (Brasile)", "Cinese (tradizionale)". A code CLDR has no name for is
 *  itself in capitals ("ISV"). Undefined when it names no language. */
export function languageName(code: string | undefined, lang: string): string | undefined {
  const tag = languageTag(code);
  if (!tag) return undefined;
  const d = cldr();
  const local = d.names[lang] ?? d.names.en!;
  const en = d.names.en!;
  const [l, ...rest] = tag.split('-');
  const of = (kind: 'languages' | 'scripts' | 'regions', c: string): string =>
    local[kind].get(c) || en[kind].get(c) || c.toUpperCase();
  const quals = rest.map((p) => of(p.length === 4 ? 'scripts' : 'regions', p));
  const n = of('languages', l!) + (quals.length ? ` (${quals.join(', ')})` : '');
  return n.charAt(0).toUpperCase() + n.slice(1);
}

/** A country's name in `lang` from its English one ("Germany": "Germania"), when both are known. */
export function countryName(english: string, lang: string): string | undefined {
  const { names } = cldr();
  for (const [code, n] of names.en!.regions) if (n === english) return names[lang]?.regions.get(code) || undefined;
  return undefined;
}

/** A language's name in itself ("Deutsch", "Italiano"), when CLDR has it. */
export function languageEndonym(code: string | undefined): string | undefined {
  const n = cldr().own.get(languageKey(code));
  return n ? n.charAt(0).toUpperCase() + n.slice(1) : undefined;
}
