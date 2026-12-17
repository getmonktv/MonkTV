// Settings logic without React: the add-source form (each kind's fields, what to send, which sign-in fields to show,
// error keys), a source row's state, the guide's status and time shift, the Sources value on the root, a source's
// channel groups, the language choices, the custom row form's year choices and default name, and About's sync line.
import {
  foldText,
  type Account,
  type ChannelList,
  type GuideError,
  type GuideFrom,
  type GuideStatus,
  type SourceEntry,
  type SourceInput,
  type SourceKind,
} from '@monktv/sources';
import type { RowDef } from '@monktv/catalog';
import { groupHidden, orderNames, type GroupPrefs, type Settings } from '../../state/settings';
import type { SyncFailure } from '../../state/sources';
import { groupMatch } from '../../live/model';
import { formatRuntime, type Lang } from '../../i18n';
import { strings, type SettingsStrings } from './strings';

export type AddErrorKey = SyncFailure | 'empty' | 'missing';
/** Sign-in fields; 'playlist' is a question, not a field. */
export type Need = 'user' | 'pass' | 'mac';

export interface AddForm {
  url: string;
  user: string;
  pass: string;
  mac: string;
  epg: string;
}

/** What the source asked for, and for which link (trimmed). */
export interface Asked {
  url: string;
  needs: readonly Need[];
}

/** The sign-in fields to show: only while the link is the one they were asked for. */
export function visibleNeeds(asked: Asked | undefined, url: string): readonly Need[] {
  return asked && asked.url === url.trim() ? asked.needs : [];
}

/** A kind of source the Add page offers, or any link (detected). */
export type AddKind = SourceKind | 'link';
/** The chooser's section of each kind (any link has none). */
export type AddGroup = 'iptv' | 'server' | 'addons';
/** The chooser: any link first, alone (MonkTV works out what it is), then each group's kinds under its name. */
export const ADD_BLOCKS: readonly { group?: AddGroup; kinds: readonly AddKind[] }[] = [
  { kinds: ['link'] },
  { group: 'iptv', kinds: ['xtream', 'm3u', 'stalker'] },
  { group: 'server', kinds: ['jellyfin'] },
  { group: 'addons', kinds: ['stremio'] },
];

interface KindForm {
  /** What the link field is (its label). */
  url: 'server' | 'playlist' | 'portal' | 'addon' | 'link';
  /** Fields shown at once, in this order: these, then `optional` ("(optional)"). */
  fields: readonly Need[];
  optional?: readonly Need[];
  /** It can take a guide link of the user's own. */
  guide: boolean;
  placeholder: string;
}

/** Each kind's form. 'link' is one field: the sign-in fields come only when the source asks for them. */
export const KIND_FORM: Readonly<Record<AddKind, KindForm>> = {
  xtream: { url: 'server', fields: ['user', 'pass'], guide: true, placeholder: 'http://example.com:8080' },
  m3u: { url: 'playlist', fields: [], guide: true, placeholder: 'http://…/playlist.m3u' },
  stalker: { url: 'portal', fields: ['mac'], optional: ['user', 'pass'], guide: false, placeholder: 'http://…/c/' },
  jellyfin: {
    url: 'server',
    fields: ['user'],
    optional: ['pass'],
    guide: false,
    placeholder: 'http://192.168.1.10:8096',
  },
  stremio: { url: 'addon', fields: [], guide: false, placeholder: 'https://…/manifest.json' },
  link: { url: 'link', fields: [], guide: true, placeholder: 'http://' },
};
export const isAddKind = (v: unknown): v is AddKind =>
  typeof v === 'string' && Object.prototype.hasOwnProperty.call(KIND_FORM, v);

/** The input for addSource, or what is still missing. A chosen kind sends itself (a playlist says it is one) and those
 *  of its fields that are filled: an empty one the source needs comes back as `needs` (the link may carry it, as a
 *  panel's get.php does). Any link sends only the fields shown (`needs`), so a field asked for another link never
 *  overrides what this link carries; `playlist` is the user's answer to "is this a playlist?". */
export function addInput(
  f: AddForm,
  kind: AddKind,
  needs: readonly Need[],
  playlist?: boolean,
): SourceInput | AddErrorKey {
  const url = f.url.trim();
  if (!url) return 'empty';
  const input: SourceInput = { url };
  const epg = f.epg.trim();
  if (epg && KIND_FORM[kind].guide) input.epg = epg;
  const value = (n: Need): string => (n === 'pass' ? f.pass : f[n].trim());
  if (kind !== 'link') {
    input.kind = kind;
    if (kind === 'm3u') input.playlist = true;
    const form = KIND_FORM[kind];
    for (const n of form.fields.concat(form.optional ?? [])) if (value(n)) input[n] = value(n);
    return input;
  }
  if (playlist !== undefined) input.playlist = playlist;
  for (const n of needs) {
    if (!value(n)) return 'missing';
    input[n] = value(n);
  }
  return input;
}

/** What a source row says after its kind, the first that applies. */
type RowKey = 'off' | 'syncing' | 'failed' | 'expired' | 'expires' | 'none';

export function rowState(
  entry: Pick<SourceEntry, 'enabled'>,
  s: { syncing: boolean; failed: boolean; account: Account | undefined },
  now: number,
): { key: RowKey; date?: number; tone: 'ash' | 'bone' } {
  if (!entry.enabled) return { key: 'off', tone: 'ash' };
  if (s.syncing) return { key: 'syncing', tone: 'ash' };
  if (s.failed) return { key: 'failed', tone: 'bone' };
  const end = s.account?.expires;
  if (end && end * 1000 < now) return { key: 'expired', date: end, tone: 'bone' };
  if (end) return { key: 'expires', date: end, tone: 'ash' };
  return { key: 'none', tone: 'ash' };
}

/** The account lines of a source page: its end date, whether it has passed, and the streams it allows. */
export function accountLine(
  a: Account | undefined,
  now: number,
): { expires?: number; expired: boolean; connections?: number } | undefined {
  if (!a || (!a.expires && !a.connections)) return undefined;
  return { expires: a.expires, expired: !!a.expires && a.expires * 1000 < now, connections: a.connections };
}

/** What a source's Guide section says from its last sync: the guide in use (where it came from, its channels with
 *  programmes, the day most of them reach), no guide at all, or why its links gave none (`kept`: when the guide still
 *  in use was stored). Undefined before a sync said. */
export type GuideLine =
  | { key: 'ok'; from: Exclude<GuideFrom, 'none'>; matched: number; channels: number; until: number }
  | { key: 'none' }
  | { key: 'failed'; from: Exclude<GuideFrom, 'none'>; error: GuideError; kept?: number };

export function guideLine(s: GuideStatus | undefined): GuideLine | undefined {
  if (!s) return undefined;
  if (s.from === 'none') return { key: 'none' };
  if (s.error) return { key: 'failed', from: s.from, error: s.error, kept: s.guide?.at };
  if (!s.guide) return { key: 'none' };
  const { matched, channels, until } = s.guide;
  return { key: 'ok', from: s.from, matched, channels, until };
}

/** About's line on where sources update; none in a build whose syncs have no worker (native, the dev server). */
export const syncLine = (
  place: 'worker' | 'page' | undefined,
  t: Pick<SettingsStrings, 'syncWhere' | 'syncInBackground' | 'syncInPage'>,
): string | undefined =>
  place && t.syncWhere.replace('{where}', place === 'worker' ? t.syncInBackground : t.syncInPage);

/** Whose guide link a source uses: the user's, the source's own, or none (unknown before a sync said). */
export function guideLink(s: GuideStatus | undefined): 'user' | 'own' | 'none' | undefined {
  if (!s) return undefined;
  return s.from === 'user' ? 'user' : s.own ? 'own' : 'none';
}

/** No guide in use after a sync: a source row says so. */
export const noGuide = (s: GuideStatus | undefined): boolean => !!s && !s.guide;

/** The guide time shifts offered, in minutes: −12 h to +12 h in steps of 30 minutes. */
export const SHIFT_STEPS: readonly number[] = Array.from({ length: 49 }, (_, i) => (i - 24) * 30);

/** "+1 h 30 min", "-30 min", "+2 h"; `none` for 0. */
export function shiftLabel(minutes: number, none: string): string {
  return minutes ? (minutes < 0 ? '-' : '+') + formatRuntime(Math.abs(minutes)) : none;
}

/** Focus key and test id of "Add a source". */
export const ADD_KEY = 'settings-add';

/** The focus to give back on the Sources page: a Play order row (`src-i`) or an Extras row (`ext-i`) that is gone
 *  (removed) gives way to the last one of its list, then to Add. */
export function sourcesFocus(focus: string | undefined, plays: number, extras = Infinity): string {
  const m = focus ? /^(src|ext)-(\d+)/.exec(focus) : null;
  if (!focus || !m) return focus ?? ADD_KEY;
  const count = m[1] === 'src' ? plays : extras;
  return Number(m[2]) < count ? focus : count ? `${m[1]}-${count - 1}` : ADD_KEY;
}

/** The Sources value on the root: how many sources, and how many enabled ones need a look (their last sync failed, or
 *  their account has expired). */
export function sourcesValue(
  entries: readonly Pick<SourceEntry, 'id' | 'enabled'>[],
  failed: Readonly<Record<string, unknown>>,
  accounts: Readonly<Record<string, Account | undefined>>,
  now: number,
): { count: number; check: number } {
  let check = 0;
  for (const e of entries) {
    const end = accounts[e.id]?.expires;
    if (e.enabled && (failed[e.id] || (end && end * 1000 < now))) check++;
  }
  return { count: entries.length, check };
}

export interface GroupRow {
  name: string;
  /** Its channels. */
  count: number;
  hidden: boolean;
}

/** A source's channel groups in the user's order (then the provider's), with their channel counts. Channels without a
 *  group belong to none; adult ones count only while adult content shows. */
export function groupRows(
  list: Pick<ChannelList, 'groups' | 'buckets'> | undefined,
  p: GroupPrefs | undefined,
  showAdult: boolean,
): GroupRow[] {
  if (!list) return [];
  const { count, first } = list.buckets;
  // In the order of each group's first channel counted, from the list's header (no channel is read).
  const found: Array<{ name: string; n: number; at: number }> = [];
  list.groups.forEach((name, gi) => {
    if (!name) return;
    const plain = count[gi * 2]!,
      adult = showAdult ? count[gi * 2 + 1]! : 0;
    if (!plain && !adult) return;
    const at = Math.min(plain ? first[gi * 2]! : Infinity, adult ? first[gi * 2 + 1]! : Infinity);
    found.push({ name, n: plain + adult, at });
  });
  found.sort((x, y) => x.at - y.at);
  const n = new Map(found.map((x) => [x.name, x.n]));
  return orderNames(
    found.map((x) => x.name),
    p?.order,
  ).map((name) => ({
    name,
    count: n.get(name) ?? 0,
    hidden: groupHidden(name, p),
  }));
}

/** The groups that match `q` as Live's category filter does (every word, no case, accents or punctuation), in the
 *  user's order. */
export function filterGroups(rows: readonly GroupRow[], q: string): readonly GroupRow[] {
  const f = foldText(q);
  return f ? rows.filter((r) => groupMatch(r.name, f) >= 0) : rows;
}

/** Languages offered for audio and subtitles (BCP 47 primary tags). */
export const MEDIA_LANGS = ['en', 'it', 'es', 'fr', 'de', 'pt'] as const;

/** '' is the device language. */
export const audioChoice = (s: Pick<Settings, 'audioLanguages'>): string => s.audioLanguages[0] ?? '';
export const audioPatch = (v: string): Pick<Settings, 'audioLanguages'> => ({ audioLanguages: v ? [v] : [] });

/** 'off' or a language. */
export const textChoice = (s: Pick<Settings, 'textLanguages'>): string =>
  s.textLanguages === 'off' ? 'off' : (s.textLanguages[0] ?? 'off');

/** The second subtitle language, the one used when the first is missing; '' for none, as always with subtitles off. */
export const secondChoice = ({ textLanguages }: Pick<Settings, 'textLanguages'>): string =>
  (textLanguages === 'off' ? undefined : textLanguages[1]) ?? '';

/** The stored list for a first and a second language: a second that is empty or repeats the first is not kept, and
 *  nothing beyond the second survives. */
const firstAndSecond = (first: string, second: string): string[] =>
  second && second !== first ? [first, second] : [first];

/** Picks the first subtitle language, or 'off', which drops the second as well. */
export function textPatch(v: string, s: Pick<Settings, 'textLanguages'>): Pick<Settings, 'textLanguages'> {
  return { textLanguages: v === 'off' ? 'off' : firstAndSecond(v, secondChoice(s)) };
}

/** Picks the second subtitle language ('' for none). With subtitles off there is no first for it to follow, so they
 *  stay off. */
export function secondPatch(v: string, s: Pick<Settings, 'textLanguages'>): Pick<Settings, 'textLanguages'> {
  const first = textChoice(s);
  return { textLanguages: first === 'off' ? 'off' : firstAndSecond(first, v) };
}

/** A choice list that also shows a saved value we do not offer (set elsewhere). */
export function withCurrent(options: readonly string[], current: string): string[] {
  return options.indexOf(current) >= 0 ? options.slice() : options.concat([current]);
}

export type Years = NonNullable<Extract<RowDef, { kind: 'discover' }>['years']>;

/** The row form's year choices: this year, last year, the decades back to the 1980s, then "before 1980". */
export function yearChoices(thisYear: number): Years[] {
  const out: Years[] = [
    { from: thisYear, to: thisYear },
    { from: thisYear - 1, to: thisYear - 1 },
  ];
  for (let d = Math.floor(thisYear / 10) * 10; d >= 1980; d -= 10) out.push({ from: d, to: d + 9 });
  out.push({ to: 1979 });
  return out;
}

/** "2026", "2020s", "Before 1980", else the span. */
export function yearsLabel(y: Years, lang: Lang): string {
  const t = strings[lang];
  if (y.from !== undefined && y.from === y.to) return String(y.from);
  if (y.from !== undefined && y.from % 10 === 0 && y.to === y.from + 9) return t.decade.replace('{d}', String(y.from));
  if (y.from === undefined && y.to === 1979) return t.before1980;
  return `${y.from ?? ''}–${y.to ?? ''}`;
}

/** The name a new row gets until the user types one: its choices joined (service · genre · years · language), else
 *  "Most popular series"; a TMDB page's own name, or an MDBList slug in sentence case. */
export function defaultRowName(
  def: RowDef,
  names: { genre?: string; provider?: string; list?: string },
  lang: Lang,
): string {
  if (def.kind === 'tmdb') return names.list || String(def.id);
  if (def.kind === 'mdblist') {
    if (names.list) return names.list;
    const slug = (def.path.split('/')[1] || def.path).replace(/[-_]+/g, ' ').trim();
    return slug.charAt(0).toUpperCase() + slug.slice(1);
  }
  const langs: Record<string, string> = strings[lang].langNames;
  const parts = [
    names.provider,
    names.genre,
    def.years ? yearsLabel(def.years, lang) : undefined,
    def.language ? (langs[def.language] ?? def.language) : undefined,
  ].filter((x): x is string => !!x);
  return parts.length ? parts.join(' · ') : strings[lang].sortedRow[def.type][def.sort];
}
