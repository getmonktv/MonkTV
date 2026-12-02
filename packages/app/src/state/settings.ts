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
  /** IPTV accounts with a stream limit: when the provider counts every stream in use, ask before opening. Off: open at
   *  once and let the provider decide (a refusal is shown, never retried). */
  checkInUse: boolean;
  /** Each source's live groups as the user arranged them, by source id. */
  groups: Record<string, GroupPrefs>;
}

/** A source's live groups as the user arranged them, by the group name the provider sends (stable across syncs). */
export interface GroupPrefs {
  /** Groups in the user's order; the others follow in the provider's order. */
  order?: string[];
  hidden?: string[];
}

export const DEFAULT_SETTINGS: Settings = {
  language: 'auto',
  tmdbKey: '',
  showAdult: false,
  pin: '',
  autoplayNext: true,
  audioLanguages: [],
  textLanguages: 'off',
  checkInUse: true,
  groups: {},
};

/** Names in the user's order, then the others in the provider's order; names no longer sent are ignored. */
export function orderGroups(names: readonly string[], p: GroupPrefs | undefined): string[] {
  const order = p?.order;
  if (!order?.length) return names.slice();
  const sent = new Set(names);
  const first = order.filter((n, i) => sent.has(n) && order.indexOf(n) === i);
  const listed = new Set(first);
  return first.concat(names.filter((n) => !listed.has(n)));
}

/** Whether the user hid this group of a source. Channels with no group are never hidden. */
export const groupHidden = (name: string | undefined, p: GroupPrefs | undefined): boolean =>
  !!name && !!p?.hidden && p.hidden.indexOf(name) >= 0;

/** The order after moving `name` to the top or one step, as the whole list to save (`order`: every name, as shown). */
export function moveGroup(order: readonly string[], name: string, to: 'top' | 1 | -1): string[] {
  const out = order.slice();
  const i = out.indexOf(name);
  if (i < 0) return out;
  const j = to === 'top' ? 0 : Math.max(0, Math.min(out.length - 1, i + to));
  out.splice(i, 1);
  out.splice(j, 0, name);
  return out;
}

const KEY = 'app:settings';

export interface SettingsStore extends StoreApi<Settings & { loaded: boolean }> {
  load(): Promise<void>;
  update(patch: Partial<Settings>): void;
  /** Drops what the user set for a source that was removed. */
  forgetSource(id: string): void;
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
  function update(patch: Partial<Settings>): void {
    store.setState(patch);
    const { loaded: _l, ...s } = store.getState();
    apply(s);
    void kv.set(KEY, s).catch(() => undefined);
  }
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
    update,
    forgetSource(id: string) {
      const groups = store.getState().groups;
      if (!(id in groups)) return;
      const rest = Object.assign({}, groups);
      delete rest[id];
      update({ groups: rest });
    },
  });
}
