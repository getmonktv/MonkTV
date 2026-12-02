// The app's state instances, wired to this build's platform, player, sources and catalog.
import { useMemo } from 'react';
import { useStore } from 'zustand';
import { platform } from '../platform';
import { playback } from '@monktv/player';
import { addSource, openSource, removeSource } from '@monktv/sources';
import { createCatalog, type Catalog, type CatalogStore, type Title } from '@monktv/catalog';
import { config } from '../config';
import { createSettings } from './settings';
import { createSources } from './sources';
import { createUser } from './user';

export const settings = createSettings(platform.kv, (p) => playback.setPreferences(p), platform.locale);
export const user = createUser(platform.kv);
export const sources = createSources(
  platform.kv,
  { addSource, openSource, removeSource },
  {
    playback,
    visible: () => platform.visible,
    onVisibility: (h) => platform.onVisibility(h),
    hideAdult: () => !settings.getState().showAdult,
    removed: (id) => settings.forgetSource(id),
  },
);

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

let started: Promise<void> | undefined;
/** Loads the stores (the catalog's first pages among them), starts Home's first requests and the sync schedule. Once
 *  per app. */
export function startApp(): Promise<void> {
  if (started) return started;
  started = (async () => {
    preread = platform.kv.get('catalog').catch(() => undefined);
    await Promise.all([settings.load(), user.load(), sources.load()]);
    const catalog = getCatalog();
    await catalog.ready();
    warmHome(catalog);
    platform.onVisibility((v) => {
      if (!v) void user.flush();
    });
    sources.startSync();
  })();
  return started;
}

/** Before the first frame: the first rows of Home the device does not have start now (Home's own requests join them
 *  in the catalog's in-flight map), the hero's detail starts, and the hero's art and the first row's posters are
 *  prefetched. Nothing here is awaited or cancelled; nothing here is a stream. */
function warmHome(catalog: Catalog): void {
  const rows = catalog.rows().slice(0, 4);
  const never = new AbortController().signal;
  for (const r of rows) if (!r.cached()) r.load(1, never).catch(() => undefined);
  const first = rows.map((r) => r.cached()).find((t) => !!t && t.length > 0);
  if (!first) return;
  const hero = first[0]!;
  catalog.title(hero.id, never).catch(() => undefined);
  const art = [hero.backdrop ?? hero.poster, ...first.slice(0, 8).map((t) => t.poster)];
  platform.prefetchImages(art.filter((x): x is string => !!x));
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
