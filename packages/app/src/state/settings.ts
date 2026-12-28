// The profile's settings, kept in kv under its settingsKey (Home's rows and the theme among them). Playback preferences go
// to the player whenever they change.
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { RowDef } from '@monktv/catalog';
import type { Kv } from '@monktv/platform/types';
import { DEFAULT_SUBTITLE_STYLE, type Preferences, type SubtitleStyle } from '@monktv/player/types';
import type { PickPrefs } from '../play/pick';
import type { Lang } from '../i18n';

/** Settings › Playback's limits of Play's automatic pick and its quality filters (play/pick.ts). */
export interface Settings extends PickPrefs {
  /** 'auto' follows the device. */
  language: Lang | 'auto';
  /** The user's own TMDB key; the bundled one when empty. */
  tmdbKey: string;
  showAdult: boolean;
  /** Parental PIN (digits); '' for none. With one, adult content shows only after it was typed, until the app restarts. */
  pin: string;
  autoplayNext: boolean;
  /** Intros and recaps whose times are known are skipped without a press (credits never: Next episode or Skip credits). */
  autoSkip: boolean;
  /** BCP 47, in order of preference. Empty: the device language. */
  audioLanguages: string[];
  /** BCP 47 in order of preference, or 'off': Settings sets the first and a second one. */
  textLanguages: string[] | 'off';
  /** The Subtitles panel shows only the subtitles in `textLanguages` (and the file's own, and what plays), all of them
   *  when none is in those languages (on by default). */
  subtitleFilter: boolean;
  /** Shows the second subtitle language as a second line, above the first, where the player can. */
  bothSubtitles: boolean;
  /** How text subtitles look (the player's Playback sheet), on every stream. */
  subtitleStyle: SubtitleStyle;
  /** IPTV accounts with a stream limit: when the provider counts every stream in use, ask before opening. Off: open at
   *  once and let the provider decide (a refusal is shown, never retried). */
  checkInUse: boolean;
  /** Downloads also go over mobile data. Off: they wait for Wi-Fi. */
  downloadMobileData: boolean;
  /** Settings › Sources › Hide unavailable: catalog lists leave out the titles the device knows none of the sources has
   *  (state/available.ts `useAvailable`); never the user's own lists or Continue watching. */
  hideMissing: boolean;
  /** Settings › Sources › TorrServer: its address, which plays add-ons' torrents ('' : torrents off). */
  torrServer: string;
  /** Each source's live groups as the user arranged them, by source id. */
  groups: Record<string, GroupPrefs>;
  /** The ground (ui/theme.ts GROUND): its Paper and Night tones. A family saved before Ink & seal maps to one. */
  theme: 'warm' | 'indigo' | 'moss' | 'graphite';
  /** 'auto' follows the device's appearance where it reports one (TVs: Night); 'light' is Day, 'dark' Night. */
  mode: 'auto' | 'dark' | 'light';
  /** Night on a true black page (Pure black, OLED screens). */
  oled: boolean;
  /** The pigment of the accent role (Play, pressed, live). An accent saved before Ink & seal maps to one. */
  accent: 'vermilion' | 'ochre' | 'pine' | 'cobalt';
  /** Wide screens: 'monktv', the side rail and posters; 'cards', the menu along the top and Home's large landscape
   *  cards, the focused one growing at rest and playing its trailer inside. Phones keep their bar either way. An
   *  unknown stored value draws MonkTV. */
  layout: 'monktv' | 'cards';
  /** Animations (fades, slides, the skeleton pulse). Slow devices have none whatever this says. */
  motion: boolean;
  /** Title pages play the trailer by themselves (muted), where the device shows trailers. */
  trailers: boolean;
  /** Home's rows as the user arranged them, and the rows of their own. */
  home: HomePrefs;
  /** The teams followed on Sport, by team key (screens/sports/model.ts `teamKey`): their games come first. */
  teams: string[];
  /** The competitions followed on Sport, by the catalog's id: after the teams, before the others. */
  leagues: string[];
  /** The one-time hints this profile has seen (a gesture or a held press it could not guess), by id. */
  hints: string[];
}

/** A Home row the user made. */
export interface CustomRow {
  /** 'c-' + base36 time + 4 random characters; a new id on every edit (the kept first page is per id). */
  id: string;
  /** Shown on Home. */
  name: string;
  def: RowDef;
  style: 'poster' | 'wide';
}

export interface HomePrefs {
  /** Every row id as the user last arranged them; absent until the user moves or adds one. */
  order?: string[];
  custom?: CustomRow[];
  /** Rows the user hid from Home (built-in ones and add-ons' lists). */
  hidden?: string[];
  /** Rows off until asked for (`OFF_ROWS`) that the user turned on. */
  shown?: string[];
}

/** Home's rows that show only once turned on in Settings: Sport has its own section. */
const OFF_ROWS: readonly string[] = ['sports'];

export const rowHidden = (home: HomePrefs, id: string): boolean =>
  OFF_ROWS.includes(id) ? !home.shown?.includes(id) : !!home.hidden?.includes(id);

/** Home's prefs once a row is hidden, or shown again. */
export function toggleRow(home: HomePrefs, id: string): HomePrefs {
  const key = OFF_ROWS.includes(id) ? 'shown' : 'hidden';
  const { [key]: was = [], ...rest } = home;
  const now = was.includes(id) ? was.filter((x) => x !== id) : was.concat(id);
  return now.length ? { ...rest, [key]: now } : rest;
}

/** Rows of the user's own, at most. */
export const MAX_CUSTOM = 20;

/** A source's live groups as the user arranged them, by the group name the provider sends (stable across syncs). */
export interface GroupPrefs {
  /** Groups in the user's order; the others follow in the provider's order. */
  order?: string[];
  hidden?: string[];
  /** Groups behind the profile's PIN (locked groups): left out everywhere until opened this session. */
  locked?: string[];
}

/** The locked groups opened with the PIN this session, by source id (forgotten at restart and on another profile). */
export type OpenGroups = Readonly<Record<string, readonly string[]>>;

const DEFAULT_SETTINGS: Settings = {
  language: 'auto',
  tmdbKey: '',
  showAdult: false,
  pin: '',
  autoplayNext: true,
  autoSkip: false,
  audioLanguages: [],
  textLanguages: 'off',
  subtitleFilter: true,
  bothSubtitles: false,
  subtitleStyle: DEFAULT_SUBTITLE_STYLE,
  checkInUse: true,
  downloadMobileData: false,
  hideMissing: false,
  torrServer: '',
  // By default: no limit, no filter.
  autoMinQuality: 0,
  autoMaxQuality: 0,
  autoMaxSizeGb: 0,
  qualityFilters: [],
  groups: {},
  theme: 'warm',
  // Phones, tablets, web and desktop follow the system; TVs, which report none, start in Night.
  mode: 'auto',
  oled: false,
  accent: 'vermilion',
  layout: 'monktv',
  motion: true,
  trailers: true,
  home: {},
  teams: [],
  leagues: [],
  hints: [],
};

/** Names in the user's order, then the others in their default order; names that no longer exist are ignored. Live
 *  groups and Home rows share it. */
export function orderNames(names: readonly string[], order: readonly string[] | undefined): string[] {
  if (!order?.length) return names.slice();
  const sent = new Set(names);
  const first = order.filter((n, i) => sent.has(n) && order.indexOf(n) === i);
  const listed = new Set(first);
  return first.concat(names.filter((n) => !listed.has(n)));
}

/** Whether the user hid this group of a source. Channels with no group are never hidden. */
export const groupHidden = (name: string | undefined, p: GroupPrefs | undefined): boolean =>
  !!name && !!p?.hidden && p.hidden.indexOf(name) >= 0;

/** Whether this group of a source is locked and not opened this session: its channels are left out as if hidden. */
export const groupShut = (name: string | undefined, p: GroupPrefs | undefined, open: readonly string[] = []): boolean =>
  !!name && !!p?.locked && p.locked.indexOf(name) >= 0 && open.indexOf(name) < 0;

/** The prefs after showing or hiding `name`. */
export function toggleHidden(p: GroupPrefs | undefined, name: string): GroupPrefs {
  const hidden = p?.hidden ?? [];
  const next = hidden.indexOf(name) >= 0 ? hidden.filter((n) => n !== name) : hidden.concat([name]);
  return { ...p, hidden: next };
}

/** The prefs once the groups' order and the hidden ones go back to the provider's: a lock stays, only its PIN opens it. */
export const resetGroups = (p: GroupPrefs | undefined): GroupPrefs => (p?.locked ? { locked: p.locked } : {});

/** The order after moving `name` to the top or one step, as the whole list to save (`order`: every name, as shown). */
export function moveName(order: readonly string[], name: string, to: 'top' | 1 | -1): string[] {
  const out = order.slice();
  const i = out.indexOf(name);
  if (i < 0) return out;
  const j = to === 'top' ? 0 : Math.max(0, Math.min(out.length - 1, i + to));
  out.splice(i, 1);
  out.splice(j, 0, name);
  return out;
}

/** Rows saved before a row could show any TMDB page: `{ kind: 'tmdb-list', id }` is a TMDB list. */
function upgradeHome(home: HomePrefs): HomePrefs {
  if (!home.custom) return home;
  return {
    ...home,
    custom: home.custom.map((c) => {
      const old = c.def as RowDef | { kind: 'tmdb-list'; id: number };
      return old.kind === 'tmdb-list' ? { ...c, def: { kind: 'tmdb', of: 'list', id: old.id } } : c;
    }),
  };
}

/** Settings saved when a theme was one of three palettes: Navy dark, the same on black, Navy light. */
const OLD_THEMES: Record<string, Pick<Settings, 'theme' | 'mode' | 'oled'>> = {
  blue: { theme: 'indigo', mode: 'dark', oled: false },
  oled: { theme: 'indigo', mode: 'dark', oled: true },
  light: { theme: 'indigo', mode: 'light', oled: false },
};
/** Families and accents saved before Ink & seal, as grounds and pigments, without a prompt (docs/design.md › Grounds
 *  and pigments); an unknown one is the default. */
const GROUNDS: Record<string, Settings['theme']> = {
  warm: 'warm',
  indigo: 'indigo',
  moss: 'moss',
  graphite: 'graphite',
  navy: 'indigo',
  nord: 'graphite',
  forest: 'moss',
  ocean: 'moss',
  ember: 'warm',
  rose: 'warm',
};
const PIGMENTS: Record<string, Settings['accent']> = {
  vermilion: 'vermilion',
  ochre: 'ochre',
  pine: 'pine',
  cobalt: 'cobalt',
  gold: 'ochre',
  green: 'pine',
  blue: 'cobalt',
  violet: 'cobalt',
  rose: 'vermilion',
  orange: 'vermilion',
};
/** The look of saved settings in today's grounds and pigments. */
function upgradeLook(saved: Partial<Settings>): Pick<Settings, 'theme' | 'accent'> & Partial<Settings> {
  const old = saved.theme ? OLD_THEMES[saved.theme] : undefined;
  const theme = String(old?.theme ?? saved.theme ?? '');
  return {
    ...old,
    theme: GROUNDS[theme] ?? DEFAULT_SETTINGS.theme,
    accent: PIGMENTS[String(saved.accent ?? '')] ?? DEFAULT_SETTINGS.accent,
  };
}

export interface SettingsStore extends StoreApi<Settings & { loaded: boolean }> {
  /** Reads the settings kept under `key` (a profile's settingsKey); later updates are written there. */
  open(key: string): Promise<void>;
  update(patch: Partial<Settings>): void;
  /** Changes how a source's channel groups show (hidden, order, locked). */
  editGroups(sourceId: string, f: (p: GroupPrefs | undefined) => GroupPrefs): void;
  /** Drops what the user set for a source that was removed. */
  forgetSource(id: string): void;
}

export function createSettings(kv: Kv, onPreferences?: (p: Preferences) => void, deviceLocale = 'en'): SettingsStore {
  const store = createStore<Settings & { loaded: boolean }>(() => ({ ...DEFAULT_SETTINGS, loaded: false }));
  const prefs = (s: Settings): Preferences => ({
    audio: s.audioLanguages.length ? s.audioLanguages : [deviceLocale.split('-')[0] || 'en'],
    text: s.textLanguages,
    both: s.bothSubtitles,
    subtitles: { ...DEFAULT_SUBTITLE_STYLE, ...s.subtitleStyle },
  });
  let last = '';
  let key = '';
  const apply = (s: Settings): void => {
    const p = prefs(s);
    const k = JSON.stringify(p);
    if (k !== last) {
      last = k;
      onPreferences?.(p);
    }
  };
  function update(patch: Partial<Settings>): void {
    store.setState(patch);
    const { loaded: _l, ...s } = store.getState();
    apply(s);
    if (key) void kv.set(key, s).catch(() => undefined);
  }
  return Object.assign(store, {
    async open(k) {
      key = k;
      // Storage blocked: the defaults.
      const saved = await kv.get<Partial<Settings>>(k).catch(() => undefined);
      // Overtaken by another profile's read.
      if (key !== k) return;
      store.setState({
        ...DEFAULT_SETTINGS,
        ...saved,
        ...(saved && saved.home ? { home: upgradeHome(saved.home) } : {}),
        ...(saved ? upgradeLook(saved) : undefined),
        loaded: true,
      });
      // Locked again at every start while a PIN is set.
      if (store.getState().pin) store.setState({ showAdult: false });
      apply(store.getState());
    },
    update,
    editGroups(sourceId, f) {
      const groups = store.getState().groups;
      update({ groups: { ...groups, [sourceId]: f(groups[sourceId]) } });
    },
    forgetSource(id) {
      const { [id]: gone, ...rest } = store.getState().groups;
      if (gone) update({ groups: rest });
    },
  } satisfies Omit<SettingsStore, keyof StoreApi<Settings>>);
}
