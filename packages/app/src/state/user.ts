// What the user did, owned by the app: progress, watched, favourites and the last source used, keyed by title
// ('tmdb:movie:603'), episode ('tmdb:tv:1399:2:5') or channel ('live:<source>:<channel>'). Each entry keeps a small
// snapshot so Home renders without catalog requests. A finished episode keeps the one after it (from the catalog), which
// Continue watching shows in its place. Capped; writes to the profile's kv key ('app:user' for the first) are debounced.
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Kv } from '@monktv/platform/types';
import type { Title } from '@monktv/catalog';
import type { Channel } from '@monktv/sources';
import { moveName } from './settings';

export interface LastUsed {
  sourceId: string;
  key: string;
  group?: string;
}

interface ChannelSnap {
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

interface NextRef {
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

/** What an entry is about: the title (the series for an episode), the episode or the channel. */
interface About {
  title?: Title;
  season?: number;
  episode?: number;
  channel?: ChannelSnap;
}

export interface UserState {
  entries: Readonly<Record<string, UserEntry>>;
  loaded: boolean;
}

/** Below this the start is not worth resuming; above `DONE` the title counts as watched. */
const MIN_RESUME_S = 30;
const DONE = 0.95;

/** In progress: far enough to say where the user is. */
const going = (e: UserEntry): boolean => !e.watched && !!e.position && e.position >= MIN_RESUME_S;

/** Where the title `id` goes on, from its entries in progress or watched (`mine`), for Continue watching and its page's
 *  Play: the newest one in progress when it is newer than the watched one, or later in the series (an older one was
 *  watched again); else the first episode after the watched one (`done`) that is not watched: in progress it resumes, or
 *  it is `next` (none after the last). Specials are outside the series' order: a watched one counts only while no
 *  regular episode is. `guess`: the episode after one that stored no `next`. Undefined when nothing was watched. */
export function goesOn(
  id: string,
  mine: readonly UserEntry[],
  entries: Readonly<Record<string, UserEntry>>,
  guess?: (e: UserEntry) => NextRef | undefined,
): { going: UserEntry } | { done: UserEntry; next?: NextRef } | undefined {
  const order = (e: UserEntry): number => (e.season ?? 0) * 100000 + (e.episode ?? 0);
  const newest = (list: readonly UserEntry[]): UserEntry | undefined =>
    list.reduce<UserEntry | undefined>((a, e) => (a && a.at >= e.at ? a : e), undefined);
  const watched = mine.filter((e) => e.watched);
  const g = newest(mine.filter(going));
  const done = newest(watched.filter((e) => e.season !== 0)) ?? newest(watched);
  if (g && (!done || g.at > done.at || order(g) > order(done))) return { going: g };
  if (!done) return undefined;
  const after = (e: UserEntry): NextRef | undefined => e.next ?? guess?.(e);
  let next = after(done);
  for (let i = 0; next && i < 200; i++) {
    const e = entries[titleKey({ id }, next.season, next.episode)];
    if (e && going(e)) return { going: e };
    if (!e || !e.watched) break;
    next = after(e);
  }
  return { done, next };
}

const RECENT_CHANNELS = 30;
/** Recent: the keys of the channels that opened, newest first. */
export function recentKeys(entries: Readonly<Record<string, UserEntry>>): string[] {
  return Object.keys(entries)
    .map((k) => entries[k]!)
    .filter((e) => e.channel && e.last)
    .sort((a, b) => b.at - a.at)
    .slice(0, RECENT_CHANNELS)
    .map((e) => e.key);
}

export function titleKey(title: Pick<Title, 'id'>, season?: number, episode?: number): string {
  return season !== undefined && episode !== undefined ? `${title.id}:${season}:${episode}` : title.id;
}
/** The local day, as catalogs write air dates. */
export function isoDay(d: Date): string {
  const two = (n: number): string => (n < 10 ? '0' : '') + n;
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}
/** An episode's air date (as catalogs write it) is still to come. No date: it may be out. */
export const stillToAir = (airDate: string | undefined, now = new Date()): boolean =>
  !!airDate && airDate > isoDay(now);
const LIVE = 'live:';
/** A channel's key in Favourites, Recent and last used (kept in kv): `live:<source id>:<channel id>`. */
export function channelKey(sourceId: string, channelId: string): string {
  return LIVE + sourceId + ':' + channelId;
}
/** A channel key's source id and channel id; undefined for any other key. */
export function channelKeyParts(key: string): { sourceId: string; id: string } | undefined {
  const i = key.indexOf(':', LIVE.length);
  return key.startsWith(LIVE) && i > LIVE.length
    ? { sourceId: key.slice(LIVE.length, i), id: key.slice(i + 1) }
    : undefined;
}

/** Only what Favourites and Recent need from a channel of the source `sourceId`. */
export function channelSnapshot(sourceId: string, c: Channel): ChannelSnap {
  const out: ChannelSnap = { sourceId, id: c.id, name: c.name };
  if (c.logo) out.logo = c.logo;
  if (c.number !== undefined) out.number = c.number;
  return out;
}

/** Whole minutes left of a started title, at least 1 (Home and the title page say the same). Undefined without a
 *  position or a duration. */
export function minutesLeft(position: number | undefined, duration: number | undefined): number | undefined {
  if (position === undefined || !duration || duration <= position) return undefined;
  return Math.max(1, Math.round((duration - position) / 60));
}

/** Only what Home and the title page need from a title. */
export function titleSnapshot(t: Title): Title {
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
  const fresh = titleSnapshot(t);
  const title: Title = { ...old };
  for (const f of FRESH) if (fresh[f] !== undefined) (title as unknown as Record<string, unknown>)[f] = fresh[f];
  return JSON.stringify(title) === JSON.stringify(old) ? undefined : title;
}

export interface UserStore extends StoreApi<UserState> {
  /** Another profile's data (its kv key): what is pending for the one in use is written first. */
  open(key: string): Promise<void>;
  get(key: string): UserEntry | undefined;
  /** Where to start: seconds, or undefined from the start. */
  resumeAt(key: string): number | undefined;
  setProgress(key: string, position: number, duration: number, about: About): void;
  setWatched(key: string, watched: boolean, about?: About): void;
  toggleFavourite(key: string, about: About): boolean;
  setLastUsed(key: string, last: LastUsed, about?: About): void;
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
  /** Moves a favourite channel in the Favourites list (to the top, or one step). */
  moveFavouriteChannel(key: string, to: 'top' | 1 | -1): void;
  favouriteTitles(): UserEntry[];
  /** The catalog's newest answer for a title (another language, new art): every snapshot of it follows. Changes no
   *  time; nothing when they are equal. */
  refreshTitle(t: Title): void;
  /** Writes what is not written yet (the app is hidden). Nothing changed here: nothing is written, since another tab
   *  may have saved more since this one read. */
  flush(): Promise<void>;
  /** The app shows again: what another tab saved meanwhile replaces what this one read. Never over a change made here. */
  reread(): Promise<void>;
}

export function createUser(kv: Kv, opts: { cap?: number; writeMs?: number } = {}): UserStore {
  const cap = opts.cap ?? 500;
  const writeMs = opts.writeMs ?? 1500;
  const store = createStore<UserState>(() => ({ entries: {}, loaded: false }));
  let timer: ReturnType<typeof setTimeout> | undefined;
  let KEY = 'app:user';
  /** A profile's data is being read (open). */
  let reading = false;
  /** Something changed here since the last write, or that write failed. */
  let dirty = false;
  let writing = Promise.resolve();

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
    dirty = false;
    const key = KEY;
    writing = kv.set(key, list).catch(() => {
      if (key === KEY) dirty = true;
    });
    return writing;
  };
  const later = (): void => {
    dirty = true;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      void write();
    }, writeMs);
  };
  /** Drops entries beyond the cap, never a favourite nor the one that just changed: first the channels Recent no longer
   *  shows, then the oldest that only say watched or not, then the oldest of the others (progress, a source, a next
   *  episode). */
  const trim = (entries: Record<string, UserEntry>, changed: string): Record<string, UserEntry> => {
    const keys = Object.keys(entries);
    if (keys.length <= cap) return entries;
    const recent = new Set(recentKeys(entries));
    const worth = (e: UserEntry): number => {
      if (e.channel) return recent.has(e.key) ? 2 : 0;
      return e.position === undefined && !e.last && !e.next ? 1 : 2;
    };
    const drop = keys
      .filter((k) => !entries[k]!.fav && k !== changed)
      .sort((a, b) => worth(entries[a]!) - worth(entries[b]!) || entries[a]!.at - entries[b]!.at)
      .slice(0, keys.length - cap);
    const out = { ...entries };
    for (const k of drop) delete out[k];
    return out;
  };
  const change = (key: string, f: (e: UserEntry) => UserEntry | undefined, about?: About): void => {
    const entries = store.getState().entries;
    const base: UserEntry = entries[key] ? { ...entries[key]!, at: Date.now() } : { key, at: Date.now() };
    if (about?.title) base.title = titleSnapshot(about.title);
    if (about?.season !== undefined) base.season = about.season;
    if (about?.episode !== undefined) base.episode = about.episode;
    if (about?.channel) base.channel = about.channel;
    const next = f(base);
    const all = { ...entries };
    if (next) all[key] = next;
    else delete all[key];
    store.setState({ entries: trim(all, key) });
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

  const favouriteChannels = (): UserEntry[] => {
    const entries = store.getState().entries;
    return Object.keys(entries)
      .map((k) => entries[k]!)
      .filter((e) => e.fav && e.channel)
      .sort((a, b) => (a.favAt ?? a.at) - (b.favAt ?? b.at));
  };

  const byKey = (list: readonly UserEntry[]): Record<string, UserEntry> => {
    const entries: Record<string, UserEntry> = {};
    for (const e of list) if (e && e.key) entries[e.key] = e;
    return entries;
  };
  /** Each open's number: a read that a later open overtook is dropped. */
  let gen = 0;
  /** The open in progress. */
  let opening: Promise<void> | undefined;
  const read = async (g: number): Promise<void> => {
    const list = await kv.get<UserEntry[]>(KEY).catch(() => undefined);
    if (g !== gen) return;
    const entries = byKey(list ?? []);
    // What happened before loading finished wins.
    store.setState((s) => ({ entries: { ...entries, ...s.entries }, loaded: true }));
  };

  return Object.assign(store, {
    open(key) {
      if (key === KEY && (opening || store.getState().loaded)) return opening ?? Promise.resolve();
      // The pending write goes to the profile it belongs to (write reads the key and the entries at once). While that
      // profile was still being read its data is not in the store: writing would replace it, so the change is dropped.
      if (reading && timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
        dirty = false;
      }
      const pending = dirty ? write() : undefined;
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
    get: (key) => store.getState().entries[key],
    resumeAt(key) {
      const e = store.getState().entries[key];
      if (!e || e.watched || !e.position || e.position < MIN_RESUME_S) return undefined;
      if (e.duration && e.position / e.duration >= DONE) return undefined;
      return e.position;
    },
    setProgress(key, position, duration, about) {
      change(
        key,
        (e) => {
          // Watched, then opened for a moment: still watched.
          if (e.watched && position < MIN_RESUME_S) return e;
          // Playing brings a dismissed title back; an episode played again is not finished (no next one yet).
          const { dismissed: _, next, ...rest } = e;
          if (duration > 0 && position / duration >= DONE)
            return { ...rest, ...(next ? { next } : {}), watched: true, position: undefined, duration } as UserEntry;
          return { ...rest, position, duration, watched: false };
        },
        about,
      );
    },
    setWatched(key, watched, about) {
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
    toggleFavourite(key, about) {
      const was = store.getState().entries[key];
      const on = !was?.fav;
      change(
        key,
        (e) => {
          const out = { ...e, fav: on, favAt: on ? Date.now() : undefined } as UserEntry;
          // Recent is in the order the channels opened: a favourite does not move one.
          return was && e.channel ? { ...out, at: was.at } : out;
        },
        about,
      );
      return on;
    },
    setLastUsed(key, last, about) {
      change(key, (e) => ({ ...e, last }), about);
    },
    setNext(key, next) {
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
      // Per title, what is in progress or finished (taken off by the user: left out).
      const titles = new Map<string, UserEntry[]>();
      for (const k of Object.keys(entries)) {
        const e = entries[k]!;
        if (!(going(e) || e.watched) || !e.title || e.dismissed) continue;
        const mine = titles.get(e.title.id);
        if (mine) mine.push(e);
        else titles.set(e.title.id, [e]);
      }
      const out: Array<{ card: ContinueEntry; at: number }> = [];
      titles.forEach((mine, id) => {
        const on = goesOn(id, mine, entries);
        if (!on) return;
        // Newest first: a title's card goes where the user last did something with it.
        const at = Math.max(...mine.map((e) => e.at));
        if ('going' in on) {
          out.push({ card: on.going, at });
          return;
        }
        const { done, next: n } = on;
        if (n?.airDate && n.airDate <= today)
          out.push({
            at,
            card: {
              key: titleKey(done.title!, n.season, n.episode),
              at: done.at,
              title: done.title,
              season: n.season,
              episode: n.episode,
              ...(done.last ? { last: done.last } : {}),
              upNext: true,
            },
          });
      });
      return out
        .sort((x, y) => y.at - x.at)
        .slice(0, limit)
        .map((x) => x.card);
    },
    dismiss(titleId) {
      eachOf(titleId, (e) => ((!e.position && !e.next) || e.dismissed ? undefined : { ...e, dismissed: true }));
    },
    favouriteChannels,
    moveFavouriteChannel(key, to) {
      const favs = favouriteChannels();
      const keys = moveName(
        favs.map((e) => e.key),
        key,
        to,
      );
      if (keys.every((k, n) => k === favs[n]!.key)) return;
      // The list's order is its favAt order: the same times, given out again in the new order.
      const times: number[] = [];
      for (const e of favs) times.push(Math.max(e.favAt ?? e.at, (times[times.length - 1] ?? -Infinity) + 1));
      const next = { ...store.getState().entries };
      keys.forEach((k, n) => (next[k] = { ...next[k]!, favAt: times[n]! }));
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
    refreshTitle(t) {
      eachOf(t.id, (e) => {
        const title = refreshed(e.title!, t);
        return title && { ...e, title };
      });
    },
    flush: () => (dirty ? write() : Promise.resolve()),
    async reread() {
      await writing;
      const { entries: was, loaded } = store.getState();
      if (dirty || reading || !loaded) return;
      const g = gen;
      const list = await kv.get<UserEntry[]>(KEY).catch(() => undefined);
      if (!list || g !== gen || store.getState().entries !== was) return;
      const entries = byKey(list);
      if (JSON.stringify(entries) !== JSON.stringify(was)) store.setState({ entries });
    },
  } satisfies Omit<UserStore, keyof StoreApi<UserState>>);
}
