// User settings, kept in kv 'app:settings'. Playback preferences go to the player whenever they change.
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Kv } from '@monktv/platform/types';
import type { Preferences } from '@monktv/player/types';

export interface Settings {
  /** 'auto' follows the device. */
  language: 'auto' | 'en' | 'it';
  /** The user's own TMDB key; the bundled one when empty. */
  tmdbKey: string;
  showAdult: boolean;
  /** Parental PIN (digits); '' for none. With one, adult content shows only after it was typed, until the app restarts. */
  pin: string;
  autoplayNext: boolean;
  /** BCP 47, in order of preference. Empty: the device language. */
  audioLanguages: string[];
  /** BCP 47 in order of preference, or 'off'. */
  textLanguages: string[] | 'off';
}

export const DEFAULT_SETTINGS: Settings = {
  language: 'auto',
  tmdbKey: '',
  showAdult: false,
  pin: '',
  autoplayNext: true,
  audioLanguages: [],
  textLanguages: 'off',
};

const KEY = 'app:settings';

export interface SettingsStore extends StoreApi<Settings & { loaded: boolean }> {
  load(): Promise<void>;
  update(patch: Partial<Settings>): void;
}

export function createSettings(kv: Kv, onPreferences?: (p: Preferences) => void, deviceLocale = 'en'): SettingsStore {
  const store = createStore<Settings & { loaded: boolean }>(() => ({ ...DEFAULT_SETTINGS, loaded: false }));
  const prefs = (s: Settings): Preferences => ({
    audio: s.audioLanguages.length ? s.audioLanguages : [deviceLocale.split('-')[0] || 'en'],
    text: s.textLanguages,
  });
  let last = '';
  const apply = (s: Settings): void => {
    const p = prefs(s);
    const k = JSON.stringify(p);
    if (k !== last) {
      last = k;
      onPreferences?.(p);
    }
  };
  return Object.assign(store, {
    async load() {
      let saved: Partial<Settings> | undefined;
      try {
        saved = await kv.get<Partial<Settings>>(KEY);
      } catch {
        /* storage blocked: defaults */
      }
      store.setState({ ...DEFAULT_SETTINGS, ...saved, loaded: true });
      // Locked again at every start while a PIN is set.
      if (store.getState().pin) store.setState({ showAdult: false });
      apply(store.getState());
    },
    update(patch: Partial<Settings>) {
      store.setState(patch);
      const { loaded: _l, ...s } = store.getState();
      apply(s);
      void kv.set(KEY, s).catch(() => undefined);
    },
  });
}
