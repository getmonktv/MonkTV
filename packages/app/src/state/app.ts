// The app's state instances, wired to this build's platform, player, sources and catalog.
import { useMemo } from 'react';
import { useStore } from 'zustand';
import { platform } from '../platform';
import { playback } from '@monktv/player';
import { addSource, openSource, removeSource } from '@monktv/sources';
import { createCatalog, type Catalog, type CatalogStore, type Row, type Title } from '@monktv/catalog';
import { config } from '../config';
import { createProfiles, userKey } from './profiles';
import { createSettings, orderNames } from './settings';
import { createSources } from './sources';
import { syncLauncher } from './launcher';
import { createUser } from './user';
import { createAccounts, STALE, type Accounts } from './accounts';
import { simkl, trakt, type Tracker } from './trackers';
import { episodeAfter } from '../play/controller';

export const settings = createSettings(platform.kv, (p) => playback.setPreferences(p), platform.locale);
export const profiles = createProfiles(platform.kv);
export const user = createUser(platform.kv);
/** Adult content shows: the user turned it on (behind the PIN) and the profile is not a kids one. */
export const adultShown = (): boolean => settings.getState().showAdult && !profiles.now().kids;
export const sources = createSources(
  platform.kv,
  { addSource, openSource, removeSource },
  {
    playback,
    visible: () => platform.visible,
    onVisibility: (h) => platform.onVisibility(h),
    hideAdult: () => !adultShown(),
    removed: (id) => settings.forgetSource(id),
  },
);

/** The accounts this build has keys for (config.ts): none, and Settings shows no Accounts. */
function trackers(): Tracker[] {
  const out: Tracker[] = [];
  const f = platform.fetch;
  if (config.trakt?.clientId && config.trakt.clientSecret)
    out.push(trakt(config.trakt.clientId, config.trakt.clientSecret, { fetch: f }));
  if (config.simklClientId) out.push(simkl(config.simklClientId, config.version ?? '', { fetch: f }));
  return out;
}
/** Made at the first use: the shell configures the keys before the app mounts, after this module loads. */
let accountsMade: Accounts | undefined;
let playingNow: () => boolean = () => false;
export function getAccounts(): Accounts {
  accountsMade ??= createAccounts({
    trackers: trackers(),
    kv: platform.kv,
    secrets: platform.secrets,
    user,
    catalog: () => getCatalog(),
    nextOf: (id, ep) => episodeAfter(getCatalog(), id, ep),
    playing: () => playingNow(),
  });
  return accountsMade;
}
/** The player says whether a title plays (play/index.ts). */
export function setPlaying(f: () => boolean): void {
  playingNow = f;
}

function localeFor(language: 'auto' | 'en' | 'it'): string {
  if (language === 'auto') return platform.locale || 'en';
  return (platform.locale || '').toLowerCase().indexOf(language) === 0 ? platform.locale : language;
}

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
      catalog: createCatalog(key ? { tmdbKey: key, language, store: catalogStore } : { language, store: catalogStore }),
    };
  }
  return made.catalog;
}

export function useCatalog(): Catalog {
  const tmdbKey = useStore(settings, (s) => s.tmdbKey);
  const language = useStore(settings, (s) => s.language);
  return useMemo(() => getCatalog(), [tmdbKey, language]);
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

/** Home's Get started card is done with (kv 'app:home:started'): the user said "Not now", or a source existed once. It
 *  never comes back, even when every source is removed later. */
const GET_STARTED = 'app:home:started';
let getStarted = false;
export const getStartedDone = (): boolean => getStarted;
export function endGetStarted(): void {
  if (getStarted) return;
  getStarted = true;
  void platform.kv.set(GET_STARTED, true).catch(() => undefined);
}
async function loadGetStarted(): Promise<void> {
  getStarted = (await platform.kv.get<unknown>(GET_STARTED).catch(() => undefined)) === true;
}

let started: Promise<void> | undefined;
/** Loads the stores (the catalog's first pages among them), starts Home's first requests, the sync schedule and the
 *  launcher's Continue watching row (where the device has one). Once per app. */
export function startApp(): Promise<void> {
  if (started) return started;
  started = (async () => {
    preread = platform.kv.get('catalog').catch(() => undefined);
    await Promise.all([
      settings.load(),
      profiles.load().then(() => {
        const id = profiles.getState().current;
        return Promise.all([getAccounts().open(id), user.open(userKey(id))]);
      }),
      sources.load(),
      loadHeroes(),
      loadGetStarted(),
    ]);
    const hasSource = (n: number): void => {
      if (n) endGetStarted();
    };
    hasSource(sources.getState().entries.length);
    sources.subscribe((s) => hasSource(s.entries.length));
    const catalog = getCatalog();
    await catalog.ready();
    warmHome(catalog);
    // Trakt and SIMKL once the profile's data is read and when shown again (at most every STALE).
    platform.onVisibility((v) => {
      if (!v) void user.flush();
      else getAccounts().later(2000, STALE);
    });
    if (platform.launcher) syncLauncher(user, platform.launcher, (h) => platform.onVisibility(h));
    sources.startSync();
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

/** Another profile becomes the one in use: its data is read, and adult content locks again behind its PIN. `restart`
 *  (the screens starting over) runs once the data is in, before the picker closes. */
export async function switchProfile(id: string, restart?: () => void): Promise<void> {
  if (!profiles.getState().list.some((p) => p.id === id)) return;
  if (id !== profiles.getState().current && settings.getState().pin && settings.getState().showAdult)
    settings.update({ showAdult: false });
  // The accounts first: a sync of the old profile's stops before its data leaves the store.
  await Promise.all([getAccounts().open(id), user.open(userKey(id))]);
  restart?.();
  profiles.use(id);
}

/** Removes a profile and its data: progress, searches and its Trakt and SIMKL accounts (never the one in use). */
export async function removeProfile(id: string): Promise<void> {
  await profiles.remove(id);
  if (!profiles.getState().list.some((p) => p.id === id)) await getAccounts().forget(id);
}

const opened = new Map<string, Title>();
/** Before pushing the title page: it draws its header from this until the detail arrives, and its art starts now (one
 *  press, never a held key). */
export function openTitle(t: Title): void {
  opened.delete(t.id);
  opened.set(t.id, t);
  if (opened.size > 100) opened.delete(opened.keys().next().value as string);
  const art = t.backdrop ?? t.poster;
  if (art) platform.prefetchImages([art]);
}
/** A title the user opened this session, as the card showed it. */
export function openedTitle(id: string): Title | undefined {
  return opened.get(id);
}
