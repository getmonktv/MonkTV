// What the user did, owned by the app: progress, watched, favourites and the last source used, keyed by title
// ('tmdb:movie:603'), episode ('tmdb:tv:1399:2:5') or channel ('live:<source>:<channel>'). Each entry keeps a small
// snapshot so Home renders without catalog requests. A finished episode keeps the one after it (from the catalog), which
// Continue watching shows in its place. Capped; writes to the profile's kv key ('app:user' for the first) are debounced.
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
  /** A watched episode: the episode after it, from the catalog's metadata. */
  next?: NextRef;
}

export interface NextRef {
  season: number;
  episode: number;
  /** ISO date: Continue watching shows the episode from that day. Unknown: not shown (not aired, or not announced). */
  airDate?: string;
}

/** A Continue watching entry. `upNext`: the episode after a finished one (key, season and episode are the next one's,
 *  `last` the finished one's source); it starts from the beginning. */
export interface ContinueEntry extends UserEntry {
  upNext?: true;
}

export interface AccountChange {
  key: string;
  patch: { watched?: boolean; position?: number; duration?: number; fav?: boolean; next?: NextRef };
  about: { title?: Title; season?: number; episode?: number };
  at?: number;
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
/** The local day, as catalogs write air dates. */
function isoDay(d: Date): string {
  const two = (n: number): string => (n < 10 ? '0' : '') + n;
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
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
export function snap(t: Title): Title {
  const out: Title = { id: t.id, type: t.type, name: t.name };
  if (t.tmdb !== undefined) out.tmdb = t.tmdb;
  if (t.imdb) out.imdb = t.imdb;
  if (t.originalName) out.originalName = t.originalName;
  if (t.year) out.year = t.year;
  if (t.released) out.released = t.released;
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

/** A snapshot with those fields of the catalog's newest answer `t`; undefined when nothing changed. */
export function refreshed(old: Title, t: Title): Title | undefined {
  const fresh = snap(t);
  const title: Title = { ...old };
  for (const f of FRESH) if (fresh[f] !== undefined) (title as unknown as Record<string, unknown>)[f] = fresh[f];
  return JSON.stringify(title) === JSON.stringify(old) ? undefined : title;
}

export interface UserStore extends StoreApi<UserState> {
  load(): Promise<void>;
  /** Another profile's data (its kv key): what is pending for the one in use is written first. */
  open(key: string): Promise<void>;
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
  /** A watched episode's next one (`UserEntry.next`). Its time does not change; the title comes back on Continue
   *  watching if the user took it off. Nothing when the episode is no longer watched. */
  setNext(key: string, next: NextRef): void;
  /** One card per title, newest first, from its newest entry in progress and its newest watched one: in progress
   *  resumes when newer, or later in the series; else the episode after the watched one (past those already watched)
   *  shows once aired (`upNext`), or resumes if it has progress; a film or a last episode watched, or a title taken
   *  off by the user, shows nothing. */
  continueWatching(limit?: number): ContinueEntry[];
  /** Takes a title (every episode of a series, a next episode too) off Continue watching until it plays again. Its
   *  progress stays, so the title page still resumes; nothing becomes watched. */
  dismiss(titleId: string): void;
  favouriteChannels(): UserEntry[];
  /** Moves a favourite channel in the Favourites list (to the top, or one step), as ARVIO's channel menu. */
  moveFavouriteChannel(key: string, to: 'top' | 1 | -1): void;
  favouriteTitles(): UserEntry[];
  /** The catalog's newest answer for a title (another language, new art): every snapshot of it follows. Changes no
   *  time; nothing when they are equal. */
  refreshTitle(t: Title): void;
  /** Changes made on an account (Trakt, SIMKL), in one update: the fields as they are there, at their own time
   *  (`at`, epoch ms; absent: now for a new entry, else its own; a favourite's goes to `favAt`). `watched: false` also
   *  drops the next episode. */
  mergeAll(changes: AccountChange[]): void;
  /** Writes now (the app is hidden). */
  flush(): Promise<void>;
}

export function createUser(kv: Kv, opts: { cap?: number; writeMs?: number } = {}): UserStore {
  const cap = opts.cap ?? 500;
  const writeMs = opts.writeMs ?? 1500;
  const store = createStore<UserState>(() => ({ entries: {}, loaded: false }));
  let timer: ReturnType<typeof setTimeout> | undefined;
  let KEY = 'app:user';
  /** A profile's data is being read (open). */
  let reading = false;

  const write = (): Promise<void> => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    // Never over another profile's data before it was read: what changed meanwhile is written once the load merged it.
    if (reading) {
      later();
      return Promise.resolve();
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
  /** Drops entries beyond the cap, never a favourite: first the oldest that only say watched or not (history brought
   *  in from an account, for one), then the oldest of the others (progress, a source, a next episode). */
  const trim = (entries: Record<string, UserEntry>): Record<string, UserEntry> => {
    const keys = Object.keys(entries);
    if (keys.length <= cap) return entries;
    const bare = (e: UserEntry): number => (e.position === undefined && !e.last && !e.next ? 0 : 1);
    const drop = keys
      .filter((k) => !entries[k]!.fav)
      .sort((a, b) => bare(entries[a]!) - bare(entries[b]!) || entries[a]!.at - entries[b]!.at)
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
  /** Rewrites every entry of title `titleId` that `f` changes (undefined: as it is), keeping their times. */
  const eachOf = (titleId: string, f: (e: UserEntry) => UserEntry | undefined): void => {
    const entries = store.getState().entries;
    let next: Record<string, UserEntry> | undefined;
    for (const k of Object.keys(entries)) {
      const e = entries[k]!;
      const changed = e.title?.id === titleId ? f(e) : undefined;
      if (!changed) continue;
      next = next ?? { ...entries };
      next[k] = changed;
    }
    if (!next) return;
    store.setState({ entries: next });
    later();
  };

  /** Each open's number: a read that a later open overtook is dropped. */
  let gen = 0;
  /** The open in progress. */
  let opening: Promise<void> | undefined;
  const read = async (g: number): Promise<void> => {
    const list = await kv.get<UserEntry[]>(KEY).catch(() => undefined);
    if (g !== gen) return;
    const entries: Record<string, UserEntry> = {};
    for (const e of list ?? []) if (e && e.key) entries[e.key] = e;
    // What happened before loading finished wins.
    store.setState((s) => ({ entries: { ...entries, ...s.entries }, loaded: true }));
  };

  return Object.assign(store, {
    load: () => read(gen),
    open(key: string): Promise<void> {
      if (key === KEY && (opening || store.getState().loaded)) return opening ?? Promise.resolve();
      // The pending write goes to the profile it belongs to (write reads the key and the entries at once). While that
      // profile was still being read its data is not in the store: writing would replace it, so the change is dropped.
      if (reading && timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      const pending = timer !== undefined ? write() : undefined;
      const g = ++gen;
      KEY = key;
      reading = true;
      store.setState({ entries: {}, loaded: false });
      const run = (async () => {
        try {
          await pending;
          await read(g);
        } finally {
          if (g === gen) {
            reading = false;
            opening = undefined;
          }
        }
      })();
      opening = run;
      return run;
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
          // Playing brings a dismissed title back; an episode played again is not finished (no next one yet).
          const { dismissed: _, next, ...rest } = e;
          if (duration > 0 && position / duration >= DONE)
            return { ...rest, ...(next ? { next } : {}), watched: true, position: undefined, duration } as UserEntry;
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
          if (!watched) delete out.next;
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
    setNext(key: string, next: NextRef) {
      const entries = store.getState().entries;
      const e = entries[key];
      if (!e || !e.watched) return;
      const { dismissed: _, ...rest } = e;
      const n: NextRef = { season: next.season, episode: next.episode };
      if (next.airDate) n.airDate = next.airDate;
      store.setState({ entries: { ...entries, [key]: { ...rest, next: n } } });
      later();
    },
    continueWatching(limit = 20) {
      const entries = store.getState().entries;
      const today = isoDay(new Date());
      const going = (e: UserEntry): boolean => !e.watched && !!e.position && e.position >= MIN_RESUME_S;
      const order = (e: UserEntry): number => (e.season ?? 0) * 100000 + (e.episode ?? 0);
      // Per title, what the user did last: the newest entry in progress and the newest finished one (under 30 s says
      // nothing about where the user is; taken off by the user: left out).
      const titles = new Map<string, { going?: UserEntry; done?: UserEntry }>();
      for (const k of Object.keys(entries)) {
        const e = entries[k]!;
        const slot = going(e) ? 'going' : e.watched ? 'done' : undefined;
        if (!slot || !e.title || e.dismissed) continue;
        let t = titles.get(e.title.id);
        if (!t) titles.set(e.title.id, (t = {}));
        if (!t[slot] || t[slot]!.at < e.at) t[slot] = e;
      }
      const out: ContinueEntry[] = [];
      titles.forEach(({ going: g, done }) => {
        // In progress wins over a finished episode older than it, or before it in the series (one watched again).
        if (g && (!done || g.at > done.at || order(g) > order(done))) {
          out.push(g);
          return;
        }
        if (!done) return;
        // The episode after the finished one, past those already watched; one with progress resumes.
        let n = done.next;
        for (let i = 0; n && i < 200; i++) {
          const e = entries[titleKey(done.title!, n.season, n.episode)];
          if (e && going(e)) {
            out.push(e);
            return;
          }
          if (!e || !e.watched) break;
          n = e.next;
        }
        if (n && n.airDate && n.airDate <= today)
          out.push({
            key: titleKey(done.title!, n.season, n.episode),
            at: done.at,
            title: done.title,
            season: n.season,
            episode: n.episode,
            ...(done.last ? { last: done.last } : {}),
            upNext: true,
          });
      });
      // Newest first: a title's card goes where the user last did something with it.
      const at = (e: ContinueEntry): number => {
        const t = titles.get(e.title!.id)!;
        return Math.max(t.going?.at ?? 0, t.done?.at ?? 0);
      };
      return out.sort((x, y) => at(y) - at(x)).slice(0, limit);
    },
    dismiss(titleId: string) {
      eachOf(titleId, (e) => ((!e.position && !e.next) || e.dismissed ? undefined : { ...e, dismissed: true }));
    },
    favouriteChannels() {
      const entries = store.getState().entries;
      return Object.keys(entries)
        .map((k) => entries[k]!)
        .filter((e) => e.fav && e.channel)
        .sort((a, b) => (a.favAt ?? a.at) - (b.favAt ?? b.at));
    },
    moveFavouriteChannel(key: string, to: 'top' | 1 | -1) {
      const favs = Object.values(store.getState().entries)
        .filter((e) => e.fav && e.channel)
        .sort((a, b) => (a.favAt ?? a.at) - (b.favAt ?? b.at));
      const i = favs.findIndex((e) => e.key === key);
      if (i < 0) return;
      const j = to === 'top' ? 0 : Math.max(0, Math.min(favs.length - 1, i + to));
      if (j === i) return;
      const order = favs.slice();
      order.splice(j, 0, order.splice(i, 1)[0]!);
      // The list's order is its favAt order: the same times, given out again in the new order.
      const times: number[] = [];
      for (const e of favs) times.push(Math.max(e.favAt ?? e.at, (times[times.length - 1] ?? -Infinity) + 1));
      const next = { ...store.getState().entries };
      order.forEach((e, n) => (next[e.key] = { ...e, favAt: times[n]! }));
      store.setState({ entries: next });
      later();
    },
    favouriteTitles() {
      const entries = store.getState().entries;
      return Object.keys(entries)
        .map((k) => entries[k]!)
        .filter((e) => e.fav && e.title && !e.channel)
        .sort((a, b) => (b.favAt ?? b.at) - (a.favAt ?? a.at));
    },
    refreshTitle(t: Title) {
      eachOf(t.id, (e) => {
        const title = refreshed(e.title!, t);
        return title && { ...e, title };
      });
    },
    mergeAll(changes: AccountChange[]) {
      if (!changes.length) return;
      const entries = { ...store.getState().entries };
      for (const { key, patch, about, at } of changes) {
        const old = entries[key];
        const e: UserEntry = old ? { ...old } : { key, at: at ?? Date.now() };
        // A favourite keeps its time in favAt; watching moves the entry's own.
        if (at !== undefined && (patch.watched !== undefined || patch.position !== undefined)) e.at = at;
        if (about.title) e.title = old?.title ?? snap(about.title);
        if (about.season !== undefined) e.season = about.season;
        if (about.episode !== undefined) e.episode = about.episode;
        if (patch.watched !== undefined) {
          e.watched = patch.watched;
          if (!patch.watched) delete e.next;
          if (patch.watched) delete e.position;
        }
        if (patch.position !== undefined) e.position = patch.position;
        if (patch.duration !== undefined) e.duration = patch.duration;
        if (patch.next && e.watched) e.next = patch.next;
        if (patch.fav !== undefined) {
          e.fav = patch.fav;
          if (patch.fav) e.favAt = at ?? Date.now();
          else delete e.favAt;
        }
        entries[key] = e;
      }
      store.setState({ entries: trim(entries) });
      later();
    },
    flush: write,
  });
}
