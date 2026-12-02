// The app's state instances, wired to this build's platform, player, sources and catalog.
import { useMemo } from 'react';
import { useStore } from 'zustand';
import { platform } from '../platform';
import { playback } from '@monktv/player';
import { addSource, openSource, removeSource } from '@monktv/sources';
import { createCatalog, type Catalog } from '@monktv/catalog';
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

let made: { id: string; catalog: Catalog } | undefined;
/** The catalog for the current settings: the user's TMDB key, else the bundled one, else Cinemeta. */
export function getCatalog(): Catalog {
  const s = settings.getState();
  const key = s.tmdbKey || config.tmdbKey || '';
  const language = localeFor(s.language);
  const id = `${key}|${language}`;
  if (!made || made.id !== id) {
    made = { id, catalog: createCatalog(key ? { tmdbKey: key, language } : { language }) };
  }
  return made.catalog;
}

export function useCatalog(): Catalog {
  const tmdbKey = useStore(settings, (s) => s.tmdbKey);
  const language = useStore(settings, (s) => s.language);
  return useMemo(() => getCatalog(), [tmdbKey, language]);
}

let started: Promise<void> | undefined;
/** Loads the stores and starts the sync schedule. Once per app. */
export function startApp(): Promise<void> {
  if (started) return started;
  started = (async () => {
    await Promise.all([settings.load(), user.load(), sources.load()]);
    platform.onVisibility((v) => {
      if (!v) void user.flush();
    });
    sources.startSync();
  })();
  return started;
}
