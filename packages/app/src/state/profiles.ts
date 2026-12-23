// The device's profiles, kept in kv 'app:profiles' (only on the device). Everything is per profile (progress, watched,
// favourites, Continue watching, recent searches, settings, Home's rows, the theme, personal sources) under its own kv
// keys; only global sources are shared. A device that had no profiles has one, 'main', whose data is the single
// user's as it was: nothing is copied. A new device, and every profile added later, starts with its first run (`setup`:
// Name, Avatar, List) instead of the sections.
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Kv, SecretStore } from '@monktv/platform/types';

export interface Profile {
  /** 'main' for the first one; else 'p-' + base36 time + 4 random characters. */
  id: string;
  /** '' until the user names it: shown as the app's default name. */
  name: string;
  /** Index into AVATAR_COLORS: the initial's background when the profile has no avatar. */
  color: number;
  /** One of the avatars (`AVATAR_IDS`, drawn by ui/avatars); none: the name's initial on its colour. */
  avatar?: AvatarId;
  /** The profile's own photo (kv `photoKey(id)`), drawn over its avatar: when it was chosen, so a new one is read. */
  photo?: number;
  /** Digits, asked before the profile opens (and before it is edited from another profile). */
  pin?: string;
  /** No adult content, no sources and no settings but switching profile. */
  kids?: boolean;
  /** The step its first run is on (screens/settings/Setup.tsx), shown instead of the sections; absent once done. */
  setup?: SetupStep;
}

/** The first run's questions, in order: a name, a picture, a first source (optional). */
export type SetupStep = 'name' | 'avatar' | 'list';
const SETUP_STEPS: readonly SetupStep[] = ['name', 'avatar', 'list'];
/** The steps of a profile's first run: a kids profile adds no sources. */
export const stepsOf = (p: Pick<Profile, 'kids'>): readonly SetupStep[] =>
  p.kids ? SETUP_STEPS.filter((x) => x !== 'list') : SETUP_STEPS;

export interface ProfilesState {
  list: readonly Profile[];
  /** The profile in use. */
  current: string;
  /** The picker shows: at start with more than one profile, or asked from Settings (`closable`). */
  picking: false | 'start' | 'closable';
  loaded: boolean;
}

/** The avatars (ui/avatars: the app's own brush drawings), by category in the picker's order. */
export const AVATAR_GROUPS = {
  animals: ['cat', 'dog', 'rabbit', 'bird', 'koi', 'bear'],
  media: ['popcorn', 'clapper', 'reel', 'ticket', 'tv', 'star'],
  nature: ['bamboo', 'wave', 'mountain', 'blossom', 'leaf', 'bonsai'],
} as const;
export type AvatarId = (typeof AVATAR_GROUPS)[keyof typeof AVATAR_GROUPS][number];
export const AVATAR_IDS: readonly AvatarId[] = [
  ...AVATAR_GROUPS.animals,
  ...AVATAR_GROUPS.media,
  ...AVATAR_GROUPS.nature,
];

/** A profile as stored, in today's shape: an avatar that is not one of today's ids is dropped (the profile shows its
 *  initial). A setup of before (`true`: its sources were next) is on List once named, else on Name. */
export function migrateProfile(p: Profile): Profile {
  const a: unknown = p.avatar;
  const step: unknown = p.setup;
  const avatarOk = a === undefined || (typeof a === 'string' && (AVATAR_IDS as readonly string[]).indexOf(a) >= 0);
  const stepOk = step === undefined || (SETUP_STEPS as readonly unknown[]).indexOf(step) >= 0;
  if (avatarOk && stepOk) return p;
  const out: Profile = { ...p };
  if (!avatarOk) delete out.avatar;
  if (!stepOk) {
    if (step === true) out.setup = p.name.trim() ? 'list' : 'name';
    else delete out.setup;
  }
  return out;
}

/** An initial's tiles (docs/design.md › Avatars): the avatars' own grounds, fixed in every theme, the letter in Ink on a
 *  light ground and in the avatars' body colour on a dark one. Alternating, so profiles side by side differ. */
export const AVATAR_COLORS: readonly { ground: string; letter: string }[] = [
  { ground: '#E0B9A2', letter: '#1B1713' },
  { ground: '#1A2231', letter: '#FAF5EA' },
  { ground: '#C7D2BC', letter: '#1B1713' },
  { ground: '#38231C', letter: '#FAF5EA' },
  { ground: '#CAD3DF', letter: '#1B1713' },
  { ground: '#1C271F', letter: '#FAF5EA' },
  { ground: '#E4CD9C', letter: '#1B1713' },
  { ground: '#211C17', letter: '#FAF5EA' },
];

export const MAIN = 'main';
/** How many profiles there can be at most. */
export const MAX_PROFILES = 6;
/** Whether "Who's watching?" offers Add profile. Not when there is a kids profile and a PIN keeps every other one: a new
 *  profile is neither, so a child would get everything there. Settings › Profiles, which a kids profile does not have,
 *  still adds. */
export const pickerAdds = (list: readonly Profile[]): boolean => {
  const others = list.filter((p) => !p.kids);
  const guarded = others.length > 0 && others.length < list.length && others.every((p) => p.pin);
  return list.length < MAX_PROFILES && !guarded;
};
/** How long a profile's name can be, in characters. */
export const PROFILE_NAME_MAX = 40;
const KEY = 'app:profiles';

/** The kv key of a profile's own photo: a small square JPEG as a data URL. */
export const photoKey = (id: string): string => `app:photo:${id}`;

/** The kv key of a profile's user data: the main profile keeps the one the app had before profiles. */
export const userKey = (id: string): string => (id === MAIN ? 'app:user' : `app:user:${id}`);

/** The kv key of a profile's settings (Home's rows and the theme among them), kept the same way. */
export const settingsKey = (id: string): string => (id === MAIN ? 'app:settings' : `app:settings:${id}`);

/** The kv key of a profile's own lists (Favourites and the user's), kept the same way. */
export const listsKey = (id: string): string => (id === MAIN ? 'app:lists' : `app:lists:${id}`);

/** The kv key of a profile's recent searches, kept the same way. */
export const recentKey = (id: string): string => (id === MAIN ? 'app:search:recent' : `app:search:recent:${id}`);

/** Earlier builds linked a profile to accounts elsewhere: kv 'app:accounts<scope>' named each one, its token was in the
 *  secret store ('account<scope>:<name>') and its last sync in kv ('app:accounts<scope>:<name>'); the scope is '' for
 *  the main profile, ':<id>' for another. The app no longer owns these keys: at start every profile's are deleted, its
 *  record last, so a start cut short finds them again. The names come from the record (the secret store cannot list its
 *  keys). */
export async function dropOldAccounts(kv: Kv, secrets: SecretStore, ids: readonly string[]): Promise<void> {
  const quiet = (p: Promise<void>): Promise<void> => p.catch(() => undefined);
  await Promise.all(
    ids.map(async (id) => {
      const scope = id === MAIN ? '' : `:${id}`;
      const record = await kv.get<Record<string, unknown>>(`app:accounts${scope}`).catch(() => undefined);
      if (record === undefined) return;
      const names = record && typeof record === 'object' ? Object.keys(record) : [];
      await Promise.all(
        names.flatMap((n) => [quiet(secrets.del(`account${scope}:${n}`)), quiet(kv.del(`app:accounts${scope}:${n}`))]),
      );
      await quiet(kv.del(`app:accounts${scope}`));
    }),
  );
}
/** Search's scopes other than everything keep their recent searches under `recentKey` + `:<scope>`
 *  (shell/scope.ts `recentSuffix`). */
const RECENT_SCOPES = ['movie', 'series', 'channels', 'library'] as const;

const first = (): Profile => ({ id: MAIN, name: '', color: 0 });

/** A profile not named yet: on its first run's Name step (a new device's, or one just added). */
export const isDraft = (p: Profile): boolean => !!p.setup && !p.name.trim();

/** A new profile beside `list`, before its name: a colour no other has, and an avatar of another category than the last
 *  one's (7 apart), so each looks different; its first run starts at Name. */
export function draftOf(list: readonly Profile[]): Omit<Profile, 'id'> {
  const used = new Set(list.map((p) => p.color));
  const free = AVATAR_COLORS.findIndex((_, i) => !used.has(i));
  return {
    name: '',
    color: Math.max(0, free),
    avatar: AVATAR_IDS[(list.length * 7) % AVATAR_IDS.length]!,
    setup: 'name',
  };
}

/** The profile in use. */
export const currentOf = (s: ProfilesState): Profile => s.list.find((p) => p.id === s.current) ?? s.list[0]!;

export interface ProfilesStore extends StoreApi<ProfilesState> {
  /** `fresh`: nothing was saved on this device (no profiles, settings or sources): the first profile starts with its
   *  first run, and no picker shows. A profile added and left unnamed (the app closed on its Name step) goes, with its
   *  keys, when others remain. */
  load(fresh?: () => Promise<boolean>): Promise<void>;
  /** The profile in use. */
  now(): Profile;
  add(p: Omit<Profile, 'id'>): Profile | undefined;
  edit(id: string, patch: Partial<Omit<Profile, 'id'>>): void;
  /** Gives a profile its own photo (a data URL), or takes it away (undefined). */
  setPhoto(id: string, photo: string | undefined): Promise<void>;
  /** A profile's own photo (a data URL), if it has one. */
  photo(id: string): Promise<string | undefined>;
  /** Removes a profile and its user data; never the one in use or the last one. */
  remove(id: string): Promise<void>;
  /** Marks `id` as the profile in use and closes the picker, or keeps it up (`picking`) in the same update, so nothing of
   *  that profile draws before one is chosen (the caller loads its data first). */
  use(id: string, picking?: ProfilesState['picking']): void;
  pick(how: 'start' | 'closable' | false): void;
}

/** Opens what comes from outside the app (an add-on site's link, a launcher card) in the profile in use. While "Who's
 *  watching?" asks, the newest one waits for the choice, as the pages start over for another profile; it is dropped when
 *  the profile chosen is on its first run, or a kids one that `kids` does not let see it (it was in use when it came:
 *  `own`). */
export function openOncePicked(
  profiles: ProfilesStore,
  open: (what: string) => void,
  kids: (own: boolean) => boolean = () => false,
): { give(what: string): void; stop(): void } {
  let waiting: { what: string; from: string } | undefined;
  const stop = profiles.subscribe((s) => {
    if (s.picking || !waiting) return;
    const { what, from } = waiting;
    waiting = undefined;
    const p = currentOf(s);
    if (!p.setup && (!p.kids || kids(p.id === from))) open(what);
  });
  return {
    give(what) {
      const { picking, current } = profiles.getState();
      if (picking) waiting = { what, from: current };
      else open(what);
    },
    stop,
  };
}

export function createProfiles(kv: Kv): ProfilesStore {
  const store = createStore<ProfilesState>(() => ({ list: [first()], current: MAIN, picking: false, loaded: false }));
  const save = (): void => {
    const { list, current } = store.getState();
    void kv.set(KEY, { list, current }).catch(() => undefined);
  };
  /** A profile's own keys, deleted. */
  const dropData = (id: string): Promise<unknown> =>
    Promise.all([
      kv.del(userKey(id)),
      kv.del(recentKey(id)),
      ...RECENT_SCOPES.map((k) => kv.del(`${recentKey(id)}:${k}`)),
      kv.del(settingsKey(id)),
      kv.del(listsKey(id)),
      kv.del(photoKey(id)),
    ]).catch(() => undefined);
  const api: ProfilesStore = Object.assign(store, {
    async load(fresh) {
      // Storage blocked: the main profile.
      const saved = await kv.get<{ list?: Profile[]; current?: string }>(KEY).catch(() => undefined);
      const stored = (saved?.list ?? []).filter((p) => p && typeof p.id === 'string').map(migrateProfile);
      const isNew = !stored.length && !saved && !!fresh && (await fresh());
      if (!stored.length) stored.push(isNew ? { id: MAIN, ...draftOf([]) } : first());
      // Nothing of an added profile is kept before its name: one left unnamed goes.
      const named = stored.filter((p) => !isDraft(p));
      const drafts = stored.length > 1 && named.length ? stored.filter(isDraft) : [];
      const list = drafts.length ? named : stored;
      const current = list.some((p) => p.id === saved?.current) ? saved!.current! : list[0]!.id;
      // "Who's watching?" first when there is a choice. One profile opens by itself (a new device's on its
      // first run).
      store.setState({ list, current, picking: list.length > 1 ? 'start' : false, loaded: true });
      // Kept at once: a start that ends before the first run is done (the app killed, data written meanwhile) resumes.
      if (isNew || drafts.length) save();
      await Promise.all(drafts.map((d) => dropData(d.id)));
    },
    now: () => currentOf(store.getState()),
    add(p) {
      const list = store.getState().list;
      if (list.length >= MAX_PROFILES) return undefined;
      const made: Profile = { ...p, id: `p-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` };
      store.setState({ list: list.concat([made]) });
      save();
      return made;
    },
    edit(id, patch) {
      store.setState((s) => ({
        list: s.list.map((p) => {
          if (p.id !== id) return p;
          const out: Profile = { ...p, ...patch };
          for (const k of ['pin', 'kids', 'setup', 'avatar', 'photo'] as const) if (!out[k]) delete out[k];
          return out;
        }),
      }));
      save();
    },
    async setPhoto(id, photo) {
      try {
        await (photo ? kv.set(photoKey(id), photo) : kv.del(photoKey(id)));
      } catch {
        return;
      }
      api.edit(id, { photo: photo ? Date.now() : 0 });
    },
    async photo(id) {
      const v = await kv.get<unknown>(photoKey(id));
      return typeof v === 'string' ? v : undefined;
    },
    async remove(id) {
      const s = store.getState();
      if (id === s.current || s.list.length < 2 || !s.list.some((p) => p.id === id)) return;
      store.setState({ list: s.list.filter((p) => p.id !== id) });
      save();
      await dropData(id);
    },
    use(id, picking = false) {
      store.setState({ current: id, picking });
      save();
    },
    pick(how) {
      store.setState({ picking: how });
    },
  } satisfies Omit<ProfilesStore, keyof StoreApi<ProfilesState>>);
  return api;
}
