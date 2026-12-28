// The user's own lists, per profile, kept on the device: two fixed ones, the Watchlist (a title's `fav` in the user
// data) and Favourites, then the lists the user makes, renames and deletes. Only to keep titles in order: none of them
// is a Home row. A list holds title snapshots, newest first.
// Every change is written at once to the profile's kv key ('app:lists' for the first).
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Kv } from '@monktv/platform/types';
import type { Title } from '@monktv/catalog';
import { refreshed, titleSnapshot, type UserStore } from './user';

export const WATCHLIST = 'watchlist';
export const FAVOURITES = 'favourites';
/** A list's name, at most. */
const MAX_NAME = 40;

interface ListItem {
  title: Title;
  /** When it was added, epoch ms. */
  at: number;
}

/** Favourites and the user's lists (the Watchlist lives in the user data). Favourites has no name of its own. */
interface StoredList {
  id: string;
  name: string;
  items: readonly ListItem[];
  /** When it was made, epoch ms (not in the first versions' lists). */
  made?: number;
}

export interface ListsState {
  /** Favourites first, then the user's lists in the order they were made. */
  lists: readonly StoredList[];
  loaded: boolean;
}

/** A list as the screens show it. `fixed`: the Watchlist and Favourites, which keep their names (the app's words). */
export interface ListInfo {
  id: string;
  name: string;
  fixed: boolean;
}

export interface ListsStore extends StoreApi<ListsState> {
  /** Another profile's lists (its kv key). */
  open(key: string): Promise<void>;
  /** Every list: the Watchlist, Favourites, then the user's, the one a title went into last (or made last) first. */
  all(): ListInfo[];
  /** A list's titles, newest first; at most `limit`. */
  titles(id: string, limit?: number): Title[];
  /** How many titles it has. */
  count(id: string): number;
  has(id: string, titleId: string): boolean;
  /** Adds the title or takes it off; true when it is in the list now. */
  toggle(id: string, title: Title): boolean;
  /** A new list (the name trimmed and cut to MAX_NAME); its id, or undefined for an empty name. */
  create(name: string): string | undefined;
  /** Not the fixed ones. */
  rename(id: string, name: string): void;
  /** Not the fixed ones. */
  remove(id: string): void;
  /** The catalog's newest answer for a title: its snapshots in every list follow. */
  refreshTitle(t: Title): void;
}

const fixedList = (): StoredList => ({ id: FAVOURITES, name: '', items: [] });
/** When a list was last used. */
const used = (l: StoredList): number => Math.max(l.made ?? 0, l.items[0]?.at ?? 0);
const clean = (name: string): string => name.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME);

export function createLists(kv: Kv, user: UserStore): ListsStore {
  const store = createStore<ListsState>(() => ({ lists: [fixedList()], loaded: false }));
  let KEY = 'app:lists';
  let gen = 0;
  /** Changed before the profile's lists were read: written once they are merged. */
  let pending = false;

  const write = (): void => {
    if (!store.getState().loaded) {
      pending = true;
      return;
    }
    void kv.set(KEY, store.getState().lists).catch(() => undefined);
  };
  const set = (lists: readonly StoredList[]): void => {
    store.setState({ lists });
    write();
  };
  const edit = (id: string, f: (l: StoredList) => StoredList | undefined): void => {
    const lists = store.getState().lists;
    let changed = false;
    const next: StoredList[] = [];
    for (const l of lists) {
      const out = l.id === id ? f(l) : l;
      if (out !== l) changed = true;
      if (out) next.push(out);
    }
    if (changed) set(next);
  };
  const read = async (g: number): Promise<void> => {
    const saved = await kv.get<unknown>(KEY).catch(() => undefined);
    if (g !== gen) return;
    const stored = (Array.isArray(saved) ? (saved as StoredList[]) : []).filter(
      (l) => l && typeof l.id === 'string' && Array.isArray(l.items),
    );
    // What changed before the read wins; Favourites is always there, first.
    const now = store.getState().lists;
    const byId = new Map(stored.map((l) => [l.id, l]));
    if (pending) for (const l of now) byId.set(l.id, l);
    const lists = [byId.get(FAVOURITES) ?? fixedList()].concat([...byId.values()].filter((l) => l.id !== FAVOURITES));
    store.setState({ lists, loaded: true });
    if (pending) {
      pending = false;
      write();
    }
  };
  const fixed = (id: string): boolean => id === WATCHLIST || id === FAVOURITES;

  return Object.assign(store, {
    async open(key) {
      if (key === KEY && store.getState().loaded) return;
      const g = ++gen;
      KEY = key;
      pending = false;
      store.setState({ lists: [fixedList()], loaded: false });
      await read(g);
    },
    all() {
      return [{ id: WATCHLIST, name: '', fixed: true }].concat(
        store
          .getState()
          .lists.map((l, i) => ({ l, i }))
          .sort((a, b) => Number(fixed(b.l.id)) - Number(fixed(a.l.id)) || used(b.l) - used(a.l) || a.i - b.i)
          .map(({ l }) => ({ id: l.id, name: l.name, fixed: fixed(l.id) })),
      );
    },
    titles(id, limit = Infinity) {
      if (id === WATCHLIST)
        return user
          .favouriteTitles()
          .slice(0, limit)
          .map((e) => e.title!);
      const l = store.getState().lists.find((x) => x.id === id);
      return l ? l.items.slice(0, limit).map((x) => x.title) : [];
    },
    count(id) {
      if (id === WATCHLIST) return user.favouriteTitles().length;
      return store.getState().lists.find((x) => x.id === id)?.items.length ?? 0;
    },
    has(id, titleId) {
      if (id === WATCHLIST) return !!user.get(titleId)?.fav;
      const l = store.getState().lists.find((x) => x.id === id);
      return !!l && l.items.some((x) => x.title.id === titleId);
    },
    toggle(id, title) {
      if (id === WATCHLIST) return user.toggleFavourite(title.id, { title });
      let on = false;
      edit(id, (l) => {
        const at = l.items.findIndex((x) => x.title.id === title.id);
        on = at < 0;
        return {
          ...l,
          items: on
            ? [{ title: titleSnapshot(title), at: Date.now() }].concat(l.items)
            : l.items.filter((_, i) => i !== at),
        };
      });
      return on;
    },
    create(name) {
      const n = clean(name);
      if (!n) return undefined;
      const id = `l${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
      set(store.getState().lists.concat([{ id, name: n, items: [], made: Date.now() }]));
      return id;
    },
    rename(id, name) {
      const n = clean(name);
      if (!n || fixed(id)) return;
      edit(id, (l) => (l.name === n ? l : { ...l, name: n }));
    },
    remove(id) {
      if (fixed(id)) return;
      edit(id, () => undefined);
    },
    refreshTitle(t) {
      let changed = false;
      const next = store.getState().lists.map((l) => {
        const items = l.items.map((x) => {
          const title = x.title.id === t.id ? refreshed(x.title, t) : undefined;
          return title ? { ...x, title } : x;
        });
        if (items.every((x, i) => x === l.items[i])) return l;
        changed = true;
        return { ...l, items };
      });
      if (changed) set(next);
    },
  } satisfies Omit<ListsStore, keyof StoreApi<ListsState>>);
}
