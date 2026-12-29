// The app's state instances, wired to this build's platform, player, sources and catalog.
import { useMemo } from 'react';
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { lru, platform } from '../platform';
import { browser, playback, youtube } from '@monktv/player';
import {
  addSource,
  builtinAddons,
  offersOf,
  openSource,
  removeSource,
  setAudioLanguages,
  setTorrServer,
  setYouTube,
  syncPlace,
} from '@monktv/sources';
import {
  createCatalog,
  type Catalog,
  type CatalogStore,
  type Row,
  type Title,
  type TitleDetail,
} from '@monktv/catalog';
import { config } from '../config';
// The palette alone (a leaf module): whether logos show.
import { color } from '../ui/theme';
import { localeFor, showLang } from '../i18n/dict';
import { createProfiles, draftOf, dropOldAccounts, listsKey, settingsKey, userKey } from './profiles';
import { createLists } from './lists';
import { createSettings, orderNames, type OpenGroups } from './settings';
import { createSources } from './sources';
import { withAddonTitles } from './addon-titles';
import { createSavedPages, withSavedPages } from './saved';
import { syncLauncher } from './launcher';
import { createUpdate } from './update';
import { createUser } from './user';

// The audio languages start the player's tracks and put the releases that state them first (sources' best).
export const settings = createSettings(
  platform.kv,
  (p) => {
    playback.setPreferences(p);
    setAudioLanguages(p.audio);
  },
  platform.locale,
);
export const profiles = createProfiles(platform.kv);
export const user = createUser(platform.kv);
export const lists = createLists(platform.kv, user);
/** Adult content shows: the user turned it on (behind the PIN) and the profile is not a kids one. */
// Add-ons' torrents play through the TorrServer set in Settings › Sources (none: no torrents).
setTorrServer(settings.getState().torrServer);
setYouTube(youtube);
settings.subscribe((s, was) => {
  if (s.torrServer !== was.torrServer) setTorrServer(s.torrServer);
  if (s.language !== was.language) void showLang(s.language);
});
// The device's language, most often the one wanted: read while the stores are.
void showLang(settings.getState().language);
export const adultShown = (): boolean => settings.getState().showAdult && !profiles.now().kids;
/** Calls `f` when adult content starts or stops showing (the switch, a kids profile). */
export function onAdultShown(f: (shown: boolean) => void): void {
  let last = adultShown();
  const check = (): void => {
    if (adultShown() !== last) f((last = !last));
  };
  settings.subscribe(check);
  profiles.subscribe(check);
}
/** The locked live groups the profile's PIN opened this session (`GroupPrefs.locked`), by source id. */
export const openGroups = createStore<OpenGroups>(() => ({}));
/** Opens a locked group until the app restarts or another profile is used. */
export function openGroup(sourceId: string, name: string): void {
  const was = openGroups.getState()[sourceId] ?? [];
  if (was.indexOf(name) < 0) openGroups.setState({ [sourceId]: was.concat([name]) });
}
/** Locks a group again at once (a lock just set), or forgets it was opened. */
export function closeGroup(sourceId: string, name: string): void {
  const was = openGroups.getState()[sourceId];
  if (was && was.indexOf(name) >= 0) openGroups.setState({ [sourceId]: was.filter((n) => n !== name) });
}
export const sources = createSources(
  platform.kv,
  { addSource, openSource, removeSource, builtinAddons, offersOf, syncPlace },
  {
    playback,
    visible: () => platform.visible,
    onVisibility: (h) => platform.onVisibility(h),
    hideAdult: () => !adultShown(),
    removed: (id) => settings.forgetSource(id),
  },
);

/** Whether a newer release is out: asked where `config.updates`, as the app opens or comes back, never beside a stream. */
export const update = createUpdate(platform.kv, platform.fetch, () => config.version ?? '');
const checkUpdate = (): void => {
  if (config.updates && playback.state().status === 'idle') void update.check();
};

/** The catalog's first pages, kept between runs (one kv value; the catalog owns its format). Read at boot beside the
 *  other stores, so the catalog made after the settings finds it in memory. */
let preread: Promise<unknown> | undefined;
const catalogStore: CatalogStore = {
  load: () => {
    const p = preread ?? platform.kv.get('catalog');
    preread = undefined;
    return p.catch(() => undefined);
  },
  save: (v) => void platform.kv.set('catalog', v).catch(() => undefined),
};

/** The pages of the titles kept on the device. */
export const savedPages = createSavedPages(platform.kv, platform.fetch);

let made: { id: string; catalog: Catalog } | undefined;
/** The catalog for the current settings: the user's TMDB key, else the bundled one, else Cinemeta. */
export function getCatalog(): Catalog {
  const s = settings.getState();
  const key = s.tmdbKey || config.tmdbKey || '';
  const language = localeFor(s.language);
  const id = `${key}|${language}`;
  if (!made || made.id !== id) {
    made = {
      id,
      // Add-ons' own titles have their pages from the add-on; those kept on the device open with no network.
      catalog: withSavedPages(
        withAddonTitles(
          createCatalog(key ? { tmdbKey: key, language, store: catalogStore } : { language, store: catalogStore }),
          (sourceId) => sources.get(sourceId),
        ),
        savedPages,
      ),
    };
  }
  return made.catalog;
}

export function useCatalog(): Catalog {
  const tmdbKey = useStore(settings, (s) => s.tmdbKey);
  const language = useStore(settings, (s) => s.language);
  return useMemo(() => getCatalog(), [tmdbKey, language]);
}

/** A value kept per catalog, made on first use: another catalog (key, language) starts with its own. */
export function perCatalog<V>(make: () => V): (catalog: Catalog) => V {
  const of = new WeakMap<Catalog, V>();
  return (c) => {
    let v = of.get(c);
    if (v === undefined) of.set(c, (v = make()));
    return v;
  };
}

/** The last heroes Home showed, newest first (kv 'app:home:heroes'): the next visit picks another one. */
const HEROES = 'app:home:heroes';
const MAX_HEROES = 5;
let heroes: string[] = [];
export const recentHeroes = (): readonly string[] => heroes;
/** When Home has picked a visit's hero (again on each Home mount: only a new one is written). */
export function rememberHero(id: string): void {
  if (heroes[0] === id) return;
  heroes = [id].concat(heroes.filter((x) => x !== id)).slice(0, MAX_HEROES);
  void platform.kv.set(HEROES, heroes).catch(() => undefined);
}
async function loadHeroes(): Promise<void> {
  const v = await platform.kv.get<unknown>(HEROES).catch(() => undefined);
  heroes = Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, MAX_HEROES) : [];
}

/** Nothing of the app was ever saved here: the first profile starts with its first run. */
async function freshDevice(): Promise<boolean> {
  const kv = platform.kv;
  const saved = await Promise.all(['app:settings', 'app:sources', 'app:user'].map((k) => kv.get(k).catch(() => 1)));
  return saved.every((v) => v === undefined || v === null);
}

/** A profile's stores, and the texts in its language. */
const openProfile = (id: string): Promise<unknown> =>
  Promise.all([
    settings.open(settingsKey(id)).then(() => showLang(settings.getState().language)),
    user.open(userKey(id)),
    lists.open(listsKey(id)),
  ]);

let started: Promise<void> | undefined;
/** Loads the stores (the catalog's first pages among them), starts Home's first requests, the sync schedule and the
 *  launcher's Continue watching row (where the device has one). Once per app. */
export function startApp(): Promise<void> {
  if (started) return started;
  started = (async () => {
    preread = platform.kv.get('catalog').catch(() => undefined);
    await Promise.all([
      Promise.all([profiles.load(freshDevice), sources.load()]).then(() => {
        const ids = profiles.getState().list.map((p) => p.id);
        void dropOldAccounts(platform.kv, platform.secrets, ids);
        const id = profiles.getState().current;
        sources.setProfile(id);
        return openProfile(id);
      }),
      loadHeroes(),
    ]);
    const catalog = getCatalog();
    await catalog.ready();
    warmHome(catalog);
    platform.onVisibility((v) => {
      if (!v) void user.flush();
      else if (browser) void user.reread(); // another tab may have written it
    });
    if (platform.launcher) syncLauncher(user, platform.launcher, (h) => platform.onVisibility(h));
    sources.startSync();
    checkUpdate();
    platform.onVisibility((v) => v && checkUpdate());
  })();
  return started;
}

/** Before the first frame: the first catalog rows of Home in the user's order (their own rows among them) that the
 *  device does not have start now (Home's own requests join them in the catalog's in-flight map), and the first row's
 *  posters are prefetched. Nothing here is awaited or cancelled; nothing here is a stream. */
function warmHome(catalog: Catalog): void {
  const home = settings.getState().home;
  const mine = new Map((home.custom ?? []).map((c) => [c.id, c]));
  const builtIn = new Map(catalog.rows().map((r) => [r.id, r]));
  const rows = orderNames([...builtIn.keys(), ...mine.keys()], home.order)
    .map((id) => builtIn.get(id) ?? catalog.customRow(id, mine.get(id)!.def))
    .filter((r): r is Row => !!r)
    .slice(0, 4);
  const never = new AbortController().signal;
  for (const r of rows) if (!r.cached()) r.load(1, never).catch(() => undefined);
  const first = rows.map((r) => r.cached()).find((t) => !!t && t.length > 0);
  if (first) platform.prefetchImages(first.slice(0, 8).flatMap((t) => (t.poster ? [t.poster] : [])));
}

/** Another profile becomes the one in use: its data is read, and adult content and locked groups lock again. `restart`
 *  (the screens starting over) runs once the data is in, in the same tick as the picker closes, or stays up with
 *  `picking` (nothing of the profile draws until one is chosen there). */
export async function switchProfile(id: string, restart?: () => void, picking?: 'start' | 'closable'): Promise<void> {
  if (!profiles.getState().list.some((p) => p.id === id)) return;
  if (id !== profiles.getState().current) {
    if (settings.getState().pin && settings.getState().showAdult) settings.update({ showAdult: false });
    openGroups.setState(() => ({}), true);
  }
  await openProfile(id);
  sources.setProfile(id);
  restart?.();
  profiles.use(id, picking);
}

/** Removes a profile and all its data: progress, searches, settings and its own sources (never the one in use). */
export async function removeProfile(id: string): Promise<void> {
  await profiles.remove(id);
  if (!profiles.getState().list.some((p) => p.id === id)) await sources.removeOwned(id);
}

/** The first run of the profile in use is done: the sections show. */
export function finishSetup(): void {
  adding = undefined;
  profiles.edit(profiles.getState().current, { setup: undefined });
}

/** Where Add profile was pressed: "Who's watching?" at start or from Settings, or Settings › Profiles. */
export type AddedFrom = 'start' | 'closable' | 'settings';
/** The profile being added and what was in use before it, while its first run lasts (memory only: a draft left unnamed
 *  is dropped at the next start). */
let adding: { id: string; back: string; from: AddedFrom; restore: (() => void) | undefined } | undefined;
/** A draft made and its data still loading (it is not the profile in use yet). */
let starting = false;

/** Add profile: a draft (no name yet: a free colour, another avatar) is made and becomes the profile in use with its
 *  empty data, so its first run shows at Name and a source added there is its own. `restart`: the screens start over
 *  (as a pick's); `restore`: puts them back as they were, for a cancel (Settings › Profiles). One at a time: false
 *  while another is being added (a second press while the draft's data loads), and when there is no room for another. */
export async function startProfile(from: AddedFrom, restart?: () => void, restore?: () => void): Promise<boolean> {
  if (starting || isAdding()) return false;
  const s = profiles.getState();
  const draft = profiles.add(draftOf(s.list));
  if (!draft) return false;
  adding = { id: draft.id, back: s.current, from, restore };
  starting = true;
  try {
    await switchProfile(draft.id, restart);
  } finally {
    starting = false;
  }
  return true;
}

/** The profile in use is one being added (Back on its Name step cancels it). */
export const isAdding = (): boolean => adding?.id === profiles.getState().current;

/** Back on the Name step of a profile being added: the profile in use before comes back (no PIN: it was just in use)
 *  and the new one goes with its data; "Who's watching?" shows again where Add was pressed there. Gives where that was. */
export async function cancelProfile(restart?: () => void): Promise<AddedFrom | undefined> {
  const a = adding;
  if (!a || !isAdding()) return undefined;
  adding = undefined;
  // The picker comes back in the same update as the one before (whose PIN is asked there at start): its Home never
  // draws in between, while the draft's keys go.
  await switchProfile(a.back, a.restore ?? restart, a.from === 'settings' ? undefined : a.from);
  await removeProfile(a.id);
  return a.from;
}

const opened = lru<string, Title>(100);
/** Before pushing the title page: it draws its header from this until the detail arrives, and its detail and art
 *  start now (`warmTitle`; one press, never a held key). */
export function openTitle(t: Title): void {
  opened.set(t.id, t);
  warmUp(t, true);
}

let warm: { id: string; ctl: AbortController; opened: boolean } | undefined;
/** The title the user rests on (a TV card focused at rest, a card a finger holds) or opens: its detail starts now (the
 *  catalog keeps it: the title page's `knownTitle`), its backdrop at once and its logo once the detail names it, at
 *  the title page's sizes, into the device's image cache, so the page opens with them. One title at a time: the next
 *  one gives the last up unless it was opened. Never a stream, never a source. */
export function warmTitle(t: Title): void {
  warmUp(t, false);
}
function warmUp(t: Title, open: boolean): void {
  if (warm?.id === t.id) {
    if (open) warm.opened = true;
    return;
  }
  if (warm && !warm.opened) warm.ctl.abort();
  const w = (warm = { id: t.id, ctl: new AbortController(), opened: open });
  const catalog = getCatalog();
  const known = catalog.knownTitle(t.id);
  // The title page's art (the list's backdrop is the detail's URL): at once when the card knows it.
  if (!known && t.backdrop) platform.prefetchImages([t.backdrop]);
  const images = (d: TitleDetail): void => {
    if (w.ctl.signal.aborted) return;
    // A logo shows only by night (ui/Logo.tsx). Once the title is opened its page asks for the logo itself: asked twice
    // at once, a logo that fails would be requested twice.
    const logo = color.dark && !w.opened ? d.logo : undefined;
    const urls = [d.backdrop ?? d.poster, logo].filter((u): u is string => !!u);
    if (urls.length) platform.prefetchImages(urls);
  };
  if (known) images(known);
  else catalog.title(t.id, w.ctl.signal).then(images, () => undefined);
}
/** The focus or the finger left `id` before it opened: its warm-up stops (the detail's request with it). */
export function coolTitle(id: string): void {
  if (warm?.id !== id || warm.opened) return;
  warm.ctl.abort();
  warm = undefined;
}
let cards = new Map<string, AbortController>();
/** The titles of the cards in view once the view rests (touch and mouse: `ui/Poster.tsx` `showInView`): the backdrop
 *  their page shows first (the card's) and, by night, their logo (`catalog.logo`, TMDB's light images answer, kept by
 *  the catalog) start into the device's image cache, so a tap opens the page with them.
 *  A title no longer given stops (its request with it). Never a detail, a stream or a source. */
export function warmCards(titles: readonly Title[]): void {
  const next = new Map<string, AbortController>();
  const art: string[] = [];
  const catalog = getCatalog();
  for (const t of titles) {
    if (next.has(t.id)) continue;
    const had = cards.get(t.id);
    if (had) {
      next.set(t.id, had);
      continue;
    }
    const ctl = new AbortController();
    next.set(t.id, ctl);
    if (t.backdrop) art.push(t.backdrop);
    // A logo shows only by night (ui/Logo.tsx).
    if (color.dark)
      catalog.logo(t.id, ctl.signal).then(
        (u) => u && !ctl.signal.aborted && platform.prefetchImages([u]),
        () => undefined,
      );
  }
  for (const [id, ctl] of cards) if (!next.has(id)) ctl.abort();
  cards = next;
  if (art.length) platform.prefetchImages(art);
}
/** A title the user opened this session, as the card showed it. */
export function openedTitle(id: string): Title | undefined {
  return opened.get(id);
}
