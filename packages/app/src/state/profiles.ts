// The device's profiles, kept in kv 'app:profiles' (only on the device). Everything is per profile (progress, watched,
// favourites, Continue watching, recent searches, settings, Home's rows, the theme, accounts, personal sources) under its
// own kv keys; only global sources are shared. A device that had no profiles has one, 'main', whose data is the single
// user's as it was: nothing is copied. A new device starts with the guided setup (`setup`) instead of the sections.
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Kv } from '@monktv/platform/types';

export interface Profile {
  /** 'main' for the first one; else 'p-' + base36 time + 4 random characters. */
  id: string;
  /** '' until the user names it: shown as the app's default name. */
  name: string;
  /** Index into AVATAR_COLORS. */
  color: number;
  /** One of AVATARS (an emoji drawn on the colour); none: the name's initial. */
  avatar?: string;
  /** Digits, asked before the profile opens (and before it is edited from another profile). */
  pin?: string;
  /** No adult content, no sources and no settings but switching profile. */
  kids?: boolean;
  /** The guided setup (name, sources, look) shows instead of the sections until it is done. */
  setup?: boolean;
}

export interface ProfilesState {
  list: readonly Profile[];
  /** The profile in use. */
  current: string;
  /** The picker shows: at start with more than one profile, or asked from Settings (`closable`). */
  picking: false | 'start' | 'closable';
  loaded: boolean;
}

/** Avatars to pick from, as ARVIO's (animals, characters, media, nature): emoji drawn on the profile's colour. */
export const AVATARS: readonly string[] = [
  '🐱',
  '🐶',
  '🦊',
  '🐼',
  '🐨',
  '🦁',
  '🐯',
  '🐸',
  '🐵',
  '🦉',
  '🐧',
  '🐙',
  '🦄',
  '🐲',
  '👽',
  '🤖',
  '👻',
  '🦸',
  '🧙',
  '🥷',
  '🎬',
  '🍿',
  '🎮',
  '🎧',
  '🎸',
  '⚽',
  '🏀',
  '🚀',
  '🌵',
  '🌻',
  '🍄',
  '🌊',
  '🔥',
  '⭐',
  '🌙',
  '🍕',
];

/** Avatar colours (fixed in every theme: white initials on them). */
export const AVATAR_COLORS: readonly string[] = [
  '#2F6FED',
  '#E5484D',
  '#30A46C',
  '#F76B15',
  '#8E4EC6',
  '#D6409F',
  '#12A594',
  '#6E56CF',
];

export const MAIN = 'main';
/** At most, as ARVIO and the big services. */
export const MAX_PROFILES = 6;
const KEY = 'app:profiles';

/** The kv key of a profile's user data: the main profile keeps the one the app had before profiles. */
export const userKey = (id: string): string => (id === MAIN ? 'app:user' : `app:user:${id}`);

/** The kv key of a profile's settings (Home's rows and the theme among them), kept the same way. */
export const settingsKey = (id: string): string => (id === MAIN ? 'app:settings' : `app:settings:${id}`);

/** The kv key of a profile's own lists (Favourites and the user's), kept the same way. */
export const listsKey = (id: string): string => (id === MAIN ? 'app:lists' : `app:lists:${id}`);

/** The kv key of a profile's recent searches, kept the same way. */
export const recentKey = (id: string): string => (id === MAIN ? 'app:search:recent' : `app:search:recent:${id}`);

const first = (): Profile => ({ id: MAIN, name: '', color: 0 });

/** The first profile of a new device until the user makes it ("Who's watching?" shows only Add a profile). */
export const isDraft = (p: Profile): boolean => !!p.setup && !p.name.trim();

/** The profile in use. */
export const currentOf = (s: ProfilesState): Profile => s.list.find((p) => p.id === s.current) ?? s.list[0]!;

export interface ProfilesStore extends StoreApi<ProfilesState> {
  /** `fresh`: nothing was saved on this device (no profiles, settings or sources): the first profile starts with the
   *  guided setup. */
  load(fresh?: () => Promise<boolean>): Promise<void>;
  /** The profile in use. */
  now(): Profile;
  add(p: Omit<Profile, 'id'>): Profile | undefined;
  edit(id: string, patch: Partial<Omit<Profile, 'id'>>): void;
  /** Removes a profile and its user data; never the one in use or the last one. */
  remove(id: string): Promise<void>;
  /** Marks `id` as the profile in use and closes the picker (the caller loads its data first). */
  use(id: string): void;
  pick(how: 'start' | 'closable' | false): void;
}

export function createProfiles(kv: Kv): ProfilesStore {
  const store = createStore<ProfilesState>(() => ({ list: [first()], current: MAIN, picking: false, loaded: false }));
  const save = (): void => {
    const { list, current } = store.getState();
    void kv.set(KEY, { list, current }).catch(() => undefined);
  };
  return Object.assign(store, {
    async load(fresh?: () => Promise<boolean>) {
      let saved: { list?: Profile[]; current?: string } | undefined;
      try {
        saved = await kv.get(KEY);
      } catch {
        /* storage blocked: the main profile */
      }
      const list = (saved?.list ?? []).filter((p) => p && typeof p.id === 'string');
      const isNew = !list.length && !saved && !!fresh && (await fresh());
      if (!list.length) list.push(isNew ? { ...first(), setup: true } : first());
      const current = list.some((p) => p.id === saved?.current) ? saved!.current! : list[0]!.id;
      // As ARVIO: "Who's watching?" first when there is a choice, or a profile to make (a new device). One profile
      // opens by itself.
      const choose = list.length > 1 || list.some(isDraft);
      store.setState({ list, current, picking: choose ? 'start' : false, loaded: true });
      // Kept at once: a start that ends before the setup is done (the app killed, data written meanwhile) asks again.
      if (isNew) save();
    },
    now: () => currentOf(store.getState()),
    add(p: Omit<Profile, 'id'>) {
      const list = store.getState().list;
      if (list.length >= MAX_PROFILES) return undefined;
      const made: Profile = { ...p, id: `p-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` };
      store.setState({ list: list.concat([made]) });
      save();
      return made;
    },
    edit(id: string, patch: Partial<Omit<Profile, 'id'>>) {
      store.setState((s) => ({
        list: s.list.map((p) => {
          if (p.id !== id) return p;
          const out: Profile = { ...p, ...patch };
          if (!out.pin) delete out.pin;
          if (!out.kids) delete out.kids;
          if (!out.setup) delete out.setup;
          if (!out.avatar) delete out.avatar;
          return out;
        }),
      }));
      save();
    },
    async remove(id: string) {
      const s = store.getState();
      if (id === s.current || s.list.length < 2 || !s.list.some((p) => p.id === id)) return;
      store.setState({ list: s.list.filter((p) => p.id !== id) });
      save();
      await Promise.all([
        kv.del(userKey(id)),
        kv.del(recentKey(id)),
        kv.del(settingsKey(id)),
        kv.del(listsKey(id)),
      ]).catch(() => undefined);
    },
    use(id: string) {
      store.setState({ current: id, picking: false });
      save();
    },
    pick(how: 'start' | 'closable' | false) {
      store.setState({ picking: how });
    },
  });
}
