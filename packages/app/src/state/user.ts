// What the user did, owned by the app: progress, watched, favourites and the last source used, keyed by title
// ('tmdb:movie:603'), episode ('tmdb:tv:1399:2:5') or channel ('live:<source>:<channel>'). Each entry keeps a small
// snapshot so Home renders without catalog requests. Capped; writes to kv 'app:user' are debounced.
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Kv } from '@monktv/platform/types';
import type { Title } from '@monktv/catalog';

export interface LastUsed {
  sourceId: string;
  key: string;
  group?: string;
}

export interface ChannelSnap {
  sourceId: string;
  id: string;
  name: string;
  logo?: string;
  number?: number;
}

export interface UserEntry {
  key: string;
  /** Last change, epoch ms. */
  at: number;
  /** The title (the series for an episode). */
  title?: Title;
  season?: number;
  episode?: number;
  channel?: ChannelSnap;
  /** Seconds. */
  position?: number;
  duration?: number;
  watched?: boolean;
  fav?: boolean;
  /** Taken off Continue watching by the user, until the title plays again. The progress stays. */
  dismissed?: boolean;
  /** When it became a favourite: the order of the favourites row. */
  favAt?: number;
  last?: LastUsed;
}

export interface UserState {
  entries: Readonly<Record<string, UserEntry>>;
  loaded: boolean;
}

/** Below this the start is not worth resuming; above `DONE` the title counts as watched. */
const MIN_RESUME_S = 30;
const DONE = 0.95;

export function titleKey(title: Pick<Title, 'id'>, season?: number, episode?: number): string {
  return season !== undefined && episode !== undefined ? `${title.id}:${season}:${episode}` : title.id;
}
export function channelKey(sourceId: string, channelId: string): string {
  return `live:${sourceId}:${channelId}`;
}

/** Whole minutes left of a started title, at least 1 (Home and the title page say the same). Undefined without a
 *  position or a duration. */
export function minutesLeft(position: number | undefined, duration: number | undefined): number | undefined {
  if (position === undefined || !duration || duration <= position) return undefined;
  return Math.max(1, Math.round((duration - position) / 60));
}

/** Only what Home and the title page need from a title. */
function snap(t: Title): Title {
  const out: Title = { id: t.id, type: t.type, name: t.name };
  if (t.tmdb !== undefined) out.tmdb = t.tmdb;
  if (t.imdb) out.imdb = t.imdb;
  if (t.originalName) out.originalName = t.originalName;
  if (t.year) out.year = t.year;
  if (t.poster) out.poster = t.poster;
  if (t.backdrop) out.backdrop = t.backdrop;
  if (t.overview) out.overview = t.overview;
  if (t.rating) out.rating = t.rating;
  if (t.genres) out.genres = t.genres.slice(0, 3);
  if (t.logo) out.logo = t.logo;
  return out;
}

/** The snapshot fields the catalog may give again in another language or with newer art. */
const FRESH = ['name', 'overview', 'poster', 'backdrop', 'genres', 'logo'] as const;

export interface UserStore extends StoreApi<UserState> {
  load(): Promise<void>;
  get(key: string): UserEntry | undefined;
  /** Where to start: seconds, or undefined from the start. */
  resumeAt(key: string): number | undefined;
  setProgress(
    key: string,
    position: number,
    duration: number,
    about: { title?: Title; season?: number; episode?: number },
  ): void;
  setWatched(key: string, watched: boolean, about?: { title?: Title; season?: number; episode?: number }): void;
  toggleFavourite(key: string, about: { title?: Title; channel?: ChannelSnap }): boolean;
  setLastUsed(
    key: string,
    last: LastUsed,
    about?: { title?: Title; season?: number; episode?: number; channel?: ChannelSnap },
  ): void;
  /** Titles with progress, newest first, one per series, less the ones the user took off. */
  continueWatching(limit?: number): UserEntry[];
  /** Takes a title (every episode of a series) off Continue watching until it plays again. Its progress stays, so the
   *  title page still resumes; nothing becomes watched. */
  dismiss(titleId: string): void;
  favouriteChannels(): UserEntry[];
  favouriteTitles(): UserEntry[];
  /** The catalog's newest answer for a title (another language, new art): every snapshot of it follows. Changes no
   *  time; nothing when they are equal. */
  refreshTitle(t: Title): void;
  /** Writes now (the app is hidden). */
  flush(): Promise<void>;
}

export function createUser(kv: Kv, opts: { cap?: number; writeMs?: number } = {}): UserStore {
  const cap = opts.cap ?? 500;
  const writeMs = opts.writeMs ?? 1500;
  const store = createStore<UserState>(() => ({ entries: {}, loaded: false }));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const KEY = 'app:user';

  const write = (): Promise<void> => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    const list = Object.keys(store.getState().entries).map((k) => store.getState().entries[k]!);
    return kv.set(KEY, list).catch(() => undefined);
  };
  const later = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      void write();
    }, writeMs);
  };
  /** Drops the oldest entries that are not favourites beyond the cap. */
  const trim = (entries: Record<string, UserEntry>): Record<string, UserEntry> => {
    const keys = Object.keys(entries);
    if (keys.length <= cap) return entries;
    const drop = keys
      .filter((k) => !entries[k]!.fav)
      .sort((a, b) => entries[a]!.at - entries[b]!.at)
      .slice(0, keys.length - cap);
    const out = { ...entries };
    for (const k of drop) delete out[k];
    return out;
  };
  const change = (
    key: string,
    f: (e: UserEntry) => UserEntry | undefined,
    about?: { title?: Title; season?: number; episode?: number; channel?: ChannelSnap },
  ): void => {
    const entries = store.getState().entries;
    const base: UserEntry = entries[key] ? { ...entries[key]!, at: Date.now() } : { key, at: Date.now() };
    if (about?.title) base.title = snap(about.title);
    if (about?.season !== undefined) base.season = about.season;
    if (about?.episode !== undefined) base.episode = about.episode;
    if (about?.channel) base.channel = about.channel;
    const next = f(base);
    const all = { ...entries };
    if (next) all[key] = next;
    else delete all[key];
    store.setState({ entries: trim(all) });
    later();
  };

  return Object.assign(store, {
    async load() {
      let list: UserEntry[] | undefined;
      try {
        list = await kv.get<UserEntry[]>(KEY);
      } catch {
        /* storage blocked */
      }
      const entries: Record<string, UserEntry> = {};
      for (const e of list ?? []) if (e && e.key) entries[e.key] = e;
      // What happened before loading finished wins.
      store.setState((s) => ({ entries: { ...entries, ...s.entries }, loaded: true }));
    },
    get: (key: string) => store.getState().entries[key],
    resumeAt(key: string) {
      const e = store.getState().entries[key];
      if (!e || e.watched || !e.position || e.position < MIN_RESUME_S) return undefined;
      if (e.duration && e.position / e.duration >= DONE) return undefined;
      return e.position;
    },
    setProgress(
      key: string,
      position: number,
      duration: number,
      about: { title?: Title; season?: number; episode?: number },
    ) {
      change(
        key,
        (e) => {
          // Playing brings a dismissed title back.
          const { dismissed: _, ...rest } = e;
          if (duration > 0 && position / duration >= DONE)
            return { ...rest, watched: true, position: undefined, duration } as UserEntry;
          return { ...rest, position, duration, watched: false };
        },
        about,
      );
    },
    setWatched(key: string, watched: boolean, about?: { title?: Title; season?: number; episode?: number }) {
      change(
        key,
        (e) => {
          const out = { ...e, watched };
          delete out.position;
          return out;
        },
        about,
      );
    },
    toggleFavourite(key: string, about: { title?: Title; channel?: ChannelSnap }) {
      const on = !store.getState().entries[key]?.fav;
      change(key, (e) => ({ ...e, fav: on, favAt: on ? Date.now() : undefined }) as UserEntry, about);
      return on;
    },
    setLastUsed(
      key: string,
      last: LastUsed,
      about?: { title?: Title; season?: number; episode?: number; channel?: ChannelSnap },
    ) {
      change(key, (e) => ({ ...e, last }), about);
    },
    continueWatching(limit = 20) {
      const entries = store.getState().entries;
      const seen = new Set<string>();
      const out: UserEntry[] = [];
      const list = Object.keys(entries)
        .map((k) => entries[k]!)
        .sort((a, b) => b.at - a.at);
      for (const e of list) {
        if (!e.title || e.watched || e.dismissed || !e.position || e.position < MIN_RESUME_S) continue;
        if (seen.has(e.title.id)) continue;
        seen.add(e.title.id);
        out.push(e);
        if (out.length >= limit) break;
      }
      return out;
    },
    dismiss(titleId: string) {
      const entries = store.getState().entries;
      const next = { ...entries };
      let changed = false;
      for (const k of Object.keys(entries)) {
        const e = entries[k]!;
        if (e.title?.id !== titleId || !e.position || e.dismissed) continue;
        next[k] = { ...e, dismissed: true };
        changed = true;
      }
      if (!changed) return;
      store.setState({ entries: next });
      later();
    },
    favouriteChannels() {
      const entries = store.getState().entries;
      return Object.keys(entries)
        .map((k) => entries[k]!)
        .filter((e) => e.fav && e.channel)
        .sort((a, b) => (a.favAt ?? a.at) - (b.favAt ?? b.at));
    },
    favouriteTitles() {
      const entries = store.getState().entries;
      return Object.keys(entries)
        .map((k) => entries[k]!)
        .filter((e) => e.fav && e.title && !e.channel)
        .sort((a, b) => (b.favAt ?? b.at) - (a.favAt ?? a.at));
    },
    refreshTitle(t: Title) {
      const fresh = snap(t);
      const entries = store.getState().entries;
      let next: Record<string, UserEntry> | undefined;
      for (const k of Object.keys(entries)) {
        const e = entries[k]!;
        if (!e.title || e.title.id !== t.id) continue;
        const title: Title = { ...e.title };
        for (const f of FRESH) if (fresh[f] !== undefined) (title as unknown as Record<string, unknown>)[f] = fresh[f];
        if (JSON.stringify(title) === JSON.stringify(e.title)) continue;
        next = next ?? { ...entries };
        next[k] = { ...e, title };
      }
      if (!next) return;
      store.setState({ entries: next });
      later();
    },
    flush: write,
  });
}
