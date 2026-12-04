// The device's profiles, kept in kv 'app:profiles' (only on the device). Each profile has its own user data (progress,
// watched, favourites, Continue watching) and recent searches under its own kv keys; sources and settings belong to the device. A device
// that had no profiles has one, 'main', whose data is the single user's 'app:user' as it was: nothing is copied.
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Kv } from '@monktv/platform/types';

export interface Profile {
  /** 'main' for the first one; else 'p-' + base36 time + 4 random characters. */
  id: string;
  /** '' until the user names it: shown as the app's default name. */
  name: string;
  /** Index into AVATAR_COLORS. */
  color: number;
  /** Digits, asked before the profile opens (and before it is edited from another profile). */
  pin?: string;
  /** No adult content, no sources and no settings but switching profile. */
  kids?: boolean;
}

export interface ProfilesState {
  list: readonly Profile[];
  /** The profile in use. */
  current: string;
  /** The picker shows: at start with more than one profile, or asked from Settings (`closable`). */
  picking: false | 'start' | 'closable';
  loaded: boolean;
}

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

/** The kv key of a profile's recent searches, kept the same way. */
export const recentKey = (id: string): string => (id === MAIN ? 'app:search:recent' : `app:search:recent:${id}`);

const first = (): Profile => ({ id: MAIN, name: '', color: 0 });

/** The profile in use. */
export const currentOf = (s: ProfilesState): Profile => s.list.find((p) => p.id === s.current) ?? s.list[0]!;

export interface ProfilesStore extends StoreApi<ProfilesState> {
  load(): Promise<void>;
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
    async load() {
      let saved: { list?: Profile[]; current?: string } | undefined;
      try {
        saved = await kv.get(KEY);
      } catch {
        /* storage blocked: the main profile */
      }
      const list = (saved?.list ?? []).filter((p) => p && typeof p.id === 'string');
      if (!list.length) list.push(first());
      const current = list.some((p) => p.id === saved?.current) ? saved!.current! : list[0]!.id;
      store.setState({ list, current, picking: list.length > 1 ? 'start' : false, loaded: true });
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
      await Promise.all([kv.del(userKey(id)), kv.del(recentKey(id))]).catch(() => undefined);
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
