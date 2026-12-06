// Optional Trakt and SIMKL accounts: device-code login, a two-way sync of the watchlist (the user's favourite titles)
// and of what was watched, playback paused elsewhere brought to Continue watching, and scrobbling of what plays here.
// Accounts belong to a profile, like its user data. Tokens stay in the device's secret store (`account<scope>:<id>`); kv
// 'app:accounts<scope>' keeps each account's name, and 'app:accounts<scope>:<id>' what both sides held after its last
// sync (so a removal on one side is told from an addition on the other) with the account as the service last said it
// (so a sync asks only what moved). The scope is '' for the main profile, ':<profile id>' for another. Only catalog ids,
// season and episode numbers, progress and times leave the device: never a source, a stream or a credential of one.
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Catalog, Title, TitleDetail } from '@monktv/catalog';
import type { Kv, SecretStore } from '@monktv/platform/types';
import type { AccountChange, NextRef, UserEntry, UserStore } from './user';
import { titleKey } from './user';
import { MAIN } from './profiles';
import { sameTitle } from './trackers';
import type {
  Dated,
  DeviceCode,
  Ids,
  Mirror,
  Ref,
  ScrobbleAction,
  Token,
  Tracker,
  TrackerError,
  TrackerId,
} from './trackers';

export type { TrackerId } from './trackers';

export interface Account {
  /** The account's name on the service. */
  user: string;
  /** Epoch ms of the last sync that ended well. */
  syncedAt?: number;
  /** 'expired': the service no longer takes the token (sign in again); 'failed': the last sync did not finish. */
  problem?: 'expired' | 'failed';
}

/** The login under way: the code to show, then how it ended when it did not. */
export interface Login {
  id: TrackerId;
  code?: DeviceCode;
  error?: 'expired' | 'denied' | 'failed';
}

export interface AccountsState {
  /** The trackers this build has client ids for, in display order. Empty: the feature is hidden. */
  available: TrackerId[];
  accounts: Partial<Record<TrackerId, Account>>;
  login?: Login;
  syncing: boolean;
}

/** What a playback says to the accounts. */
export interface Watching {
  title: Title;
  season?: number;
  episode?: number;
}

export interface Accounts extends StoreApi<AccountsState> {
  name(id: TrackerId): string;
  /** The accounts of a profile become the ones in use (before its user data opens): the previous profile's login stops,
   *  and its sync, refreshes and scrobbles end on its own keys without touching this one's data. */
  open(profile: string): Promise<void>;
  /** Deletes a removed profile's accounts from the device (and asks the services to revoke their tokens). */
  forget(profile: string): Promise<void>;
  /** Shows a code and polls until the user enters it on their phone or computer (or `cancelLogin`). */
  connect(id: TrackerId): void;
  cancelLogin(): void;
  /** Forgets the token on the device (and asks the service to revoke it). What the app holds stays. */
  disconnect(id: TrackerId): Promise<void>;
  /** Syncs every connected account now; at most one sync at a time. */
  sync(): Promise<void>;
  /** A sync soon (a change of the user's, the app shown again); never while something plays. `stale`: only when an
   *  account last synced longer ago than that (ms). */
  later(ms?: number, stale?: number): void;
  scrobble(action: ScrobbleAction, w: Watching, progress: number): void;
}

export interface AccountsDeps {
  trackers: Tracker[];
  kv: Kv;
  secrets: SecretStore;
  user: UserStore;
  catalog(): Catalog;
  /** The episode after one, from the catalog (Continue watching's next episode). */
  nextOf(titleId: string, ep: { season: number; episode: number }): Promise<NextRef | undefined>;
  /** True while a title plays: syncs wait for the end (its scrobble marks it watched there first). */
  playing(): boolean;
  /** One second of the service's poll interval, ms (tests shorten it). */
  secondMs?: number;
}

const KV = 'app:accounts';
const ALL: TrackerId[] = ['trakt', 'simkl'];
const scopeOf = (profile: string): string => (profile === MAIN ? '' : `:${profile}`);
const secretKey = (scope: string, id: TrackerId): string => `account${scope}:${id}`;
/** Per account, kv 'app:accounts<scope>:<id>': what both sides held after the last sync (each thing as the ids it is
 *  known by, space-separated), and the account as it was then with the service's activity times. Written once a sync
 *  ended well. */
const syncKey = (scope: string, id: TrackerId): string => `${KV}${scope}:${id}`;
interface Base {
  watchlist: string[];
  watched: string[];
}
interface SyncState {
  base: Base;
  mirror?: Mirror;
}
type Saved = Partial<Record<TrackerId, Account>>;

/** Favourite titles the watchlist may bring (with the device's own); watched films and episodes brought in per sync,
 *  newest first; paused ones; next episodes looked up. */
const LIST_MAX = 200;
const IMPORT_MAX = 300;
const PLAYBACK_MAX = 50;
const NEXT_MAX = 20;
const DONE = 95;
const DAY = 86_400_000;
/** At start, when the app is shown again or a profile opens, accounts sync at most this often (SIMKL's rule; a change of
 *  the user's and the end of a playback also sync). */
export const STALE = 15 * 60_000;

/** A sync stopped: a title started playing (it runs again after), or its profile is no longer in use or not read yet. */
class Busy extends Error {}

/** Every id of a film, series or episode, one token each ('movie:tmdb603', 'movie:tt0133093', 'show:tmdb1399:1:2'). */
function tokens(kind: Ref['kind'], ids: Ids, season?: number, episode?: number): string[] {
  const ep = season !== undefined && episode !== undefined ? `:${season}:${episode}` : '';
  const out: string[] = [];
  if (ids.tmdb) out.push(`${kind}:tmdb${ids.tmdb}${ep}`);
  if (ids.imdb) out.push(`${kind}:${ids.imdb}${ep}`);
  if (ids.tvdb) out.push(`${kind}:tvdb${ids.tvdb}${ep}`);
  return out;
}
const refTokens = (r: Ref): string[] => tokens(r.kind, r.ids, r.season, r.episode);

/** One thing (a film, a series or an episode) as both sides and the last sync know it. */
interface Thing<R> {
  tokens: Set<string>;
  remote?: R;
  local?: UserEntry & { ref: Ref };
  /** SIMKL: in the account under another status. */
  kept?: boolean;
  base?: boolean;
  gone?: boolean;
}
/** Groups refs that share any id: one side may know a title by IMDb only and the other by TMDB and IMDb. */
function grouper<R>(): { all: Thing<R>[]; add(toks: string[]): Thing<R> | undefined } {
  const by = new Map<string, Thing<R>>();
  const all: Thing<R>[] = [];
  return {
    all,
    add(toks) {
      if (!toks.length) return undefined;
      let t: Thing<R> | undefined;
      for (const k of toks) {
        const o = by.get(k);
        if (!o || o === t) continue;
        if (!t) {
          t = o;
          continue;
        }
        const into: Thing<R> = t;
        o.tokens.forEach((x) => {
          into.tokens.add(x);
          by.set(x, into);
        });
        into.remote ??= o.remote;
        into.local ??= o.local;
        into.kept ||= o.kept;
        into.base ||= o.base;
        o.gone = true;
      }
      if (!t) all.push((t = { tokens: new Set() }));
      for (const k of toks) {
        t.tokens.add(k);
        by.set(k, t);
      }
      return t;
    },
  };
}

const idsOfTitle = (t: Title): Ids => ({ ...(t.tmdb ? { tmdb: t.tmdb } : {}), ...(t.imdb ? { imdb: t.imdb } : {}) });
const kindOf = (t: Title): Ref['kind'] => (t.type === 'movie' ? 'movie' : 'show');
/** The ref of a film, a series or (with both numbers) one of its episodes; undefined without a catalog id. */
function refFor(t: Title, season?: number, episode?: number): Ref | undefined {
  const ids = idsOfTitle(t);
  if (!ids.tmdb && !ids.imdb) return undefined;
  return {
    kind: kindOf(t),
    ids,
    ...(season !== undefined && episode !== undefined ? { season, episode } : {}),
  };
}
/** The ref of a user entry, or undefined (a channel, no catalog id). */
const refOf = (e: UserEntry): Ref | undefined =>
  e.title && !e.channel ? (e.key !== e.title.id ? refFor(e.title, e.season, e.episode) : refFor(e.title)) : undefined;

/** Says what a playback did, as the services want it: start when it plays, pause when paused or stopped before the
 *  end, stop at the end (95 %, where the app marks it watched too: a stop under it would mark it watched there). */
export function scrobbler(
  send: (action: ScrobbleAction, w: Watching, progress: number) => void,
): (w: (Watching & { key: string }) | undefined, status: string, position: number, duration: number) => void {
  let cur: { w: Watching & { key: string }; progress: number; playing: boolean } | undefined;
  const finish = (): void => {
    if (!cur) return;
    send(cur.progress >= DONE ? 'stop' : 'pause', cur.w, cur.progress);
    cur = undefined;
  };
  return (w, status, position, duration) => {
    if (cur && (!w || w.key !== cur.w.key)) finish();
    if (!w) return;
    const progress = duration > 0 && position >= 0 ? Math.min(100, (position / duration) * 100) : undefined;
    if (status === 'ended') {
      if (cur) cur.progress = 100;
      finish();
      return;
    }
    if (status === 'idle' || status === 'failed') {
      finish();
      return;
    }
    if (progress === undefined) return;
    if (status === 'playing' && !cur?.playing) {
      send('start', w, progress);
      cur = { w, progress, playing: true };
      return;
    }
    if (!cur) return;
    cur.progress = progress;
    if (status === 'paused' && cur.playing) {
      cur.playing = false;
      send('pause', w, progress);
    }
  };
}

export function createAccounts(d: AccountsDeps): Accounts {
  const byId = new Map(d.trackers.map((t) => [t.id, t]));
  const store = createStore<AccountsState>(() => ({
    available: d.trackers.map((t) => t.id),
    accounts: {},
    syncing: false,
  }));
  /** One profile's accounts: its keys, what it saved, its tokens and the work under way. A profile switch makes another;
   *  what the old one still runs ends on its own keys. */
  interface Session {
    scope: string;
    saved: Saved;
    tokens: Map<TrackerId, Token>;
    refreshing: Map<TrackerId, Promise<Token>>;
    /** Each account's scrobbles, one after the other: a pause must not reach the service before its start. */
    scrobbles: Map<TrackerId, Promise<void>>;
    running?: Promise<void>;
    again: boolean;
  }
  const session = (profile: string): Session => ({
    scope: scopeOf(profile),
    saved: {},
    tokens: new Map(),
    refreshing: new Map(),
    scrobbles: new Map(),
    again: false,
  });
  let cur = session(MAIN);
  /** The scope `open` last opened. */
  let opened: string | undefined;
  let loginCtl: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const persist = (p: Session): void => {
    void d.kv.set(KV + p.scope, p.saved).catch(() => undefined);
    if (p === cur) store.setState({ accounts: { ...p.saved } });
  };
  const setAccount = (p: Session, id: TrackerId, patch: Partial<Account>): void => {
    const a = p.saved[id];
    if (!a) return;
    p.saved = { ...p.saved, [id]: { ...a, ...patch } };
    if (patch.problem === undefined && 'problem' in patch) delete p.saved[id]!.problem;
    persist(p);
  };

  /** Deletes an account's token and sync state from the device, and asks the service to revoke the token. */
  const drop = async (p: Session, id: TrackerId): Promise<void> => {
    const t = await tokenOf(p, id);
    p.tokens.delete(id);
    await d.secrets.del(secretKey(p.scope, id)).catch(() => undefined);
    await d.kv.del(syncKey(p.scope, id)).catch(() => undefined);
    const tr = byId.get(id);
    if (t && tr?.revoke) void tr.revoke(t).catch(() => undefined);
  };
  const tokenOf = async (p: Session, id: TrackerId): Promise<Token | undefined> => {
    const have = p.tokens.get(id);
    if (have) return have;
    const raw = await d.secrets.get(secretKey(p.scope, id)).catch(() => undefined);
    if (!raw) return undefined;
    try {
      const t = JSON.parse(raw) as Token;
      p.tokens.set(id, t);
      return t;
    } catch {
      return undefined;
    }
  };
  const saveToken = async (p: Session, id: TrackerId, t: Token): Promise<void> => {
    p.tokens.set(id, t);
    await d.secrets.set(secretKey(p.scope, id), JSON.stringify(t));
  };
  /** One refresh at a time per account: a refresh token works once. */
  const refresh = (p: Session, id: TrackerId, t: Token): Promise<Token> => {
    const tr = byId.get(id)!;
    let r = p.refreshing.get(id);
    if (!r) {
      r = (async () => {
        try {
          const n = await tr.refresh!(t);
          await saveToken(p, id, n);
          return n;
        } catch (e) {
          const s = (e as TrackerError).status;
          if (s === 400 || s === 401) setAccount(p, id, { problem: 'expired' });
          throw e;
        } finally {
          p.refreshing.delete(id);
        }
      })();
      p.refreshing.set(id, r);
    }
    return r;
  };
  /** Runs `f` with a fresh token: refreshed a day before it expires, or once after a 401. */
  const authed = async <T>(p: Session, id: TrackerId, f: (t: Token) => Promise<T>): Promise<T> => {
    const tr = byId.get(id)!;
    let t = await tokenOf(p, id);
    if (!t) throw new Error('not connected');
    if (tr.refresh && t.refresh && t.expiresAt && t.expiresAt - Date.now() < DAY) t = await refresh(p, id, t);
    try {
      return await f(t);
    } catch (e) {
      if ((e as TrackerError).status !== 401) throw e;
      if (!tr.refresh || !t.refresh) {
        setAccount(p, id, { problem: 'expired' });
        throw e;
      }
      return f(await refresh(p, id, t));
    }
  };

  // ── Sync ──
  /** A sync goes on only while nothing plays, its profile is in use and that profile's data is read. */
  const stopIfPlaying = (p: Session): void => {
    if (d.playing() || p !== cur || !d.user.getState().loaded) throw new Busy();
  };
  /** The catalog's title for a remote film or series: its TMDB id, else its IMDb id. */
  const resolve = async (kind: Ref['kind'], ids: Ids): Promise<TitleDetail | undefined> => {
    const catalog = d.catalog();
    const signal = new AbortController().signal;
    const tries = [
      ...(ids.tmdb ? [`tmdb:${kind === 'movie' ? 'movie' : 'tv'}:${ids.tmdb}`] : []),
      ...(ids.imdb ? [`imdb:${ids.imdb}`] : []),
    ];
    for (const id of tries) {
      try {
        const t = await catalog.title(id, signal);
        if (t && t.type === (kind === 'movie' ? 'movie' : 'series')) return t;
      } catch {
        /* next id */
      }
    }
    return undefined;
  };

  async function syncOne(p: Session, id: TrackerId): Promise<void> {
    const tr = byId.get(id)!;
    const state = (await d.kv.get<SyncState>(syncKey(p.scope, id)).catch(() => undefined)) ?? {
      base: { watchlist: [], watched: [] },
    };
    const mirror = await authed(p, id, (t) => tr.pull(t, state.mirror));
    const remote = mirror.remote;
    // Nothing moved there: only what changed here goes out (what is only there was weighed by an earlier sync).
    const moved = mirror !== state.mirror;
    stopIfPlaying(p);
    const entries = d.user.getState().entries;
    const local: Array<UserEntry & { ref: Ref }> = [];
    /** Titles known here, by every id. */
    const titles = new Map<string, Title>();
    for (const k of Object.keys(entries)) {
      const e = entries[k]!;
      const ref = refOf(e);
      if (!ref) continue;
      local.push({ ...e, ref });
      for (const tk of tokens(ref.kind, ref.ids)) if (!titles.has(tk)) titles.set(tk, e.title!);
    }
    const titleFor = async (r: Ref): Promise<Title | undefined> => {
      const own = tokens(r.kind, r.ids);
      for (const tk of own) if (titles.has(tk)) return titles.get(tk);
      const t = await resolve(r.kind, r.ids);
      stopIfPlaying(p);
      if (t) for (const tk of own.concat(tokens(r.kind, idsOfTitle(t)))) titles.set(tk, t);
      return t;
    };
    const changes: AccountChange[] = [];

    // Watchlist ↔ favourite titles, matched by any id they share.
    const L = grouper<Dated>();
    for (const r of remote.watchlist) {
      const t = L.add(refTokens(r));
      if (t) t.remote ??= r;
    }
    for (const r of remote.library) {
      const t = L.add(refTokens(r));
      if (t) t.kept = true;
    }
    for (const b of state.base.watchlist) {
      const t = L.add(b.split(' '));
      if (t) t.base = true;
    }
    let favs = 0;
    for (const e of local)
      if (e.fav && e.ref.season === undefined) {
        favs++;
        const t = L.add(refTokens(e.ref));
        if (t) t.local ??= e;
      }
    const listAdd: Dated[] = [],
      listRemove: Dated[] = [];
    const listBase: Thing<Dated>[] = [],
      listNew: Thing<Dated>[] = [];
    for (const t of L.all) {
      if (t.gone) continue;
      const onList = !!t.remote || !!t.kept;
      if (t.base) {
        if (t.remote && !t.local) listRemove.push(t.remote);
        else if (!onList && t.local) changes.push({ key: t.local.key, patch: { fav: false }, about: {} });
        else if (onList && t.local) listBase.push(t);
      } else if (t.local) {
        // A SIMKL title already there under another status stays as it is (adding it would move it).
        if (!onList) listAdd.push({ ...t.local.ref, at: 0 });
        listBase.push(t);
      } else if (t.remote && moved) listNew.push(t);
    }
    // The newest of the account's watchlist, up to LIST_MAX favourites in all: the rest waits (not in the base).
    listNew.sort((a, b) => b.remote!.at - a.remote!.at);
    for (const t of listNew.slice(0, Math.max(0, LIST_MAX - favs))) {
      const title = await titleFor(t.remote!);
      if (!title) continue;
      changes.push({ key: title.id, patch: { fav: true }, about: { title }, at: t.remote!.at || undefined });
      for (const k of tokens(kindOf(title), idsOfTitle(title))) t.tokens.add(k);
      listBase.push(t);
    }

    // Watched films and episodes.
    const W = grouper<Dated>();
    for (const r of remote.watched) {
      const t = W.add(refTokens(r));
      if (t && (!t.remote || t.remote.at < r.at)) t.remote = r;
    }
    for (const b of state.base.watched) {
      const t = W.add(b.split(' '));
      if (t) t.base = true;
    }
    for (const e of local)
      if (e.ref.kind === 'movie' || e.ref.season !== undefined) {
        const t = W.add(refTokens(e.ref));
        if (t) t.local ??= e;
      }
    const histAdd: Dated[] = [],
      histRemove: Dated[] = [];
    const watchedBase = new Set<Thing<Dated>>();
    const imports: Thing<Dated>[] = [];
    for (const t of W.all) {
      if (t.gone) continue;
      const r = t.remote,
        e = t.local;
      const seen = !!e?.watched;
      // Unwatched here on purpose (not a rewatch, which has a position).
      const unseen = !!e && e.watched === false && e.position === undefined;
      if (t.base) {
        if (r && unseen) histRemove.push(r);
        else if (!r && seen) changes.push({ key: e!.key, patch: { watched: false }, about: {} });
        else if (r) watchedBase.add(t);
      } else if (r) {
        if (seen) watchedBase.add(t);
        else if (!e) {
          // Past the newest IMPORT_MAX it stays the account's history only: known, never brought in later.
          watchedBase.add(t);
          if (moved) imports.push(t);
        } else if (moved && r.at > e.at) imports.push(t);
      } else if (seen) {
        histAdd.push({ ...e!.ref, at: e!.at });
        watchedBase.add(t);
      }
    }
    imports.sort((a, b) => b.remote!.at - a.remote!.at);
    const newest = new Map<string, { key: string; season: number; episode: number; change: AccountChange }>();
    for (const t of imports.slice(0, IMPORT_MAX)) {
      const r = t.remote!;
      const title = await titleFor(r);
      if (!title) continue;
      const ep = r.season !== undefined && r.episode !== undefined;
      const key = titleKey(title, r.season, r.episode);
      const change: AccountChange = {
        key,
        patch: { watched: true },
        about: { title, ...(ep ? { season: r.season, episode: r.episode } : {}) },
        ...(r.at ? { at: r.at } : {}),
      };
      changes.push(change);
      for (const k of tokens(r.kind, idsOfTitle(title), r.season, r.episode)) t.tokens.add(k);
      watchedBase.add(t);
      if (ep && !newest.has(title.id)) newest.set(title.id, { key, season: r.season!, episode: r.episode!, change });
    }
    // The episode after each series' newest one brought in (Continue watching), from the catalog.
    let n = 0;
    for (const [titleId, s] of newest) {
      if (n++ >= NEXT_MAX) break;
      if (entries[s.key]?.next) continue;
      const next = await d.nextOf(titleId, { season: s.season, episode: s.episode });
      stopIfPlaying(p);
      if (next) s.change.patch.next = next;
    }

    // Playback paused elsewhere, newer than what the device has: Continue watching resumes there.
    if (moved) {
      const at = new Map<string, number>();
      for (const e of local) for (const k of refTokens(e.ref)) at.set(k, Math.max(at.get(k) ?? 0, e.at));
      const paused = remote.playback
        .slice()
        .sort((a, b) => b.at - a.at)
        .slice(0, PLAYBACK_MAX);
      for (const pb of paused) {
        if (refTokens(pb).some((k) => (at.get(k) ?? 0) >= pb.at)) continue;
        const title = await titleFor(pb);
        if (!title) continue;
        const minutes = await runtime(title, pb.season, pb.episode);
        stopIfPlaying(p);
        if (!minutes) continue;
        const duration = minutes * 60;
        changes.push({
          key: titleKey(title, pb.season, pb.episode),
          patch: { watched: false, position: Math.round((pb.progress / 100) * duration), duration },
          about: { title, ...(pb.season !== undefined ? { season: pb.season, episode: pb.episode } : {}) },
          at: pb.at,
        });
      }
    }

    stopIfPlaying(p);
    await authed(p, id, async (t) => {
      await tr.write(t, 'watchlist', listAdd);
      await tr.write(t, 'unwatchlist', listRemove);
      await tr.write(t, 'history', histAdd);
      await tr.write(t, 'unhistory', histRemove);
    });
    // Everything brought in, in one update (one render of Home), only into the profile it was read from.
    if (p !== cur || !d.user.getState().loaded) throw new Busy();
    d.user.mergeAll(changes);
    const join = (t: Thing<Dated>): string => [...t.tokens].join(' ');
    const next: SyncState = {
      base: { watchlist: listBase.map(join), watched: [...watchedBase].map(join) },
      mirror: wrote(mirror, listAdd, listRemove, histAdd, histRemove),
    };
    await d.kv.set(syncKey(p.scope, id), next).catch(() => undefined);
    setAccount(p, id, { syncedAt: Date.now(), problem: undefined });
  }

  /** Minutes of a film, or of one episode (the series' when the episode has none). */
  async function runtime(t: Title, season?: number, episode?: number): Promise<number | undefined> {
    const catalog = d.catalog();
    const signal = new AbortController().signal;
    try {
      if (season !== undefined) {
        const eps = await catalog.episodes(t.id, season, signal);
        const m = eps.find((x) => x.episode === episode)?.runtime;
        if (m) return m;
      }
      return (await catalog.title(t.id, signal)).runtime;
    } catch {
      return undefined;
    }
  }

  const sync = (): Promise<void> => {
    const p = cur;
    if (p.running) {
      p.again = true;
      return p.running;
    }
    store.setState({ syncing: true });
    const run = async (): Promise<void> => {
      do {
        p.again = false;
        for (const id of Object.keys(p.saved) as TrackerId[]) {
          if (!byId.has(id) || p.saved[id]?.problem === 'expired') continue;
          if (d.playing() || p !== cur) break;
          try {
            await syncOne(p, id);
          } catch (e) {
            // A title started playing (the sync runs again once it ends: its scrobble asks for one), or another
            // profile opened (its own sync follows).
            if (e instanceof Busy) break;
            // A refused token was marked expired meanwhile (refresh, 401): that stays.
            const now = p.saved[id];
            if (now && now.problem !== 'expired') setAccount(p, id, { problem: 'failed' });
          }
        }
      } while (p.again && !d.playing() && p === cur);
    };
    // Cleared after the run settles, even when it ends without waiting for anything.
    p.running = run().finally(() => {
      p.running = undefined;
      if (p === cur) store.setState({ syncing: false });
    });
    return p.running;
  };

  const later = (ms = 2000, stale?: number): void => {
    const saved = cur.saved;
    const ids = Object.keys(saved) as TrackerId[];
    if (!ids.length) return;
    if (stale !== undefined && ids.every((id) => Date.now() - (saved[id]!.syncedAt ?? 0) < stale)) return;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      if (!d.playing()) void sync();
    }, ms);
  };

  // A change of the user's (a favourite, watched or not) syncs soon; the sync's own changes do not.
  const sig = (): string => {
    const entries = d.user.getState().entries;
    let s = '';
    for (const k of Object.keys(entries)) {
      const e = entries[k]!;
      if (e.channel || !e.title) continue;
      if (e.fav) s += `f${k};`;
      if (e.watched !== undefined) s += `${e.watched ? 'w' : 'u'}${k};`;
    }
    return s;
  };
  /** undefined until the profile's data is read: then its accounts sync when they are stale. */
  let lastSig: string | undefined;
  d.user.subscribe(() => {
    if (!Object.keys(cur.saved).length || !d.user.getState().loaded) return;
    const now = sig();
    if (lastSig === undefined) later(2000, STALE);
    else if (!cur.running && now !== lastSig) later();
    lastSig = now;
  });

  async function login(p: Session, id: TrackerId, ctl: AbortController): Promise<void> {
    const tr = byId.get(id)!;
    const set = (l: Partial<Login>): void => {
      if (!ctl.signal.aborted) store.setState({ login: { id, ...l } });
    };
    let code: DeviceCode;
    try {
      code = await tr.code(ctl.signal);
    } catch {
      set({ error: 'failed' });
      return;
    }
    set({ code });
    const second = d.secondMs ?? 1000;
    let wait = code.interval * second;
    while (!ctl.signal.aborted) {
      await new Promise<void>((done) => {
        const t = setTimeout(done, wait);
        ctl.signal.addEventListener('abort', () => {
          clearTimeout(t);
          done();
        });
      });
      if (ctl.signal.aborted) return;
      if (Date.now() > code.expiresAt) {
        set({ code, error: 'expired' });
        return;
      }
      let r: Awaited<ReturnType<Tracker['poll']>>;
      try {
        r = await tr.poll(code, ctl.signal);
      } catch (e) {
        if (ctl.signal.aborted) return;
        const s = (e as TrackerError).status;
        if (s === 410 || s === 418) {
          set({ code, error: s === 418 ? 'denied' : 'expired' });
          return;
        }
        continue; // the network: try again at the next interval
      }
      if (r === 'pending') continue;
      if (r === 'slow') {
        wait += second;
        continue;
      }
      const token = r;
      let name = '';
      try {
        name = await tr.user(token);
      } catch {
        /* the name is only shown */
      }
      if (ctl.signal.aborted) return;
      await saveToken(p, id, token).catch(() => undefined);
      // Signing in again to the same account keeps what both sides held; another account starts with nothing in
      // common (its first sync merges both sides, it never removes anything).
      if (p.saved[id]?.user !== name) await d.kv.del(syncKey(p.scope, id)).catch(() => undefined);
      p.saved = { ...p.saved, [id]: { user: name } };
      persist(p);
      if (p !== cur) return;
      store.setState({ login: undefined });
      if (d.user.getState().loaded) lastSig = sig();
      void sync();
      return;
    }
  }

  return Object.assign(store, {
    name: (id: TrackerId) => byId.get(id)?.name ?? id,
    async open(profile: string) {
      if (opened === scopeOf(profile)) return;
      opened = scopeOf(profile);
      loginCtl?.abort();
      loginCtl = undefined;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      const p = session(profile);
      cur = p;
      lastSig = undefined;
      store.setState({ accounts: {}, login: undefined, syncing: false });
      if (!d.trackers.length) return;
      const v = await d.kv.get<Saved>(KV + p.scope).catch(() => undefined);
      if (p !== cur) return;
      for (const id of Object.keys(v ?? {}) as TrackerId[]) if (byId.has(id) && v![id]) p.saved[id] = v![id]!;
      store.setState({ accounts: { ...p.saved } });
      if (d.user.getState().loaded) {
        lastSig = sig();
        later(2000, STALE);
      }
    },
    async forget(profile: string) {
      const p = session(profile);
      if (p.scope === cur.scope) return;
      for (const id of ALL) await drop(p, id);
      await d.kv.del(KV + p.scope).catch(() => undefined);
    },
    connect(id: TrackerId) {
      loginCtl?.abort();
      if (!byId.has(id)) return;
      const ctl = new AbortController();
      loginCtl = ctl;
      store.setState({ login: { id } });
      void login(cur, id, ctl);
    },
    cancelLogin() {
      loginCtl?.abort();
      loginCtl = undefined;
      store.setState({ login: undefined });
    },
    async disconnect(id: TrackerId) {
      const p = cur;
      const { [id]: _, ...rest } = p.saved;
      p.saved = rest;
      persist(p);
      await drop(p, id);
    },
    sync,
    later,
    scrobble(action: ScrobbleAction, w: Watching, progress: number) {
      const ref = refFor(w.title, w.season, w.episode);
      if (!ref || (ref.kind === 'show' && ref.season === undefined)) return;
      // The profile in use's accounts; one queued before a switch still goes out with its own profile's token.
      const p = cur;
      for (const id of Object.keys(p.saved) as TrackerId[]) {
        const tr = byId.get(id);
        if (!tr || p.saved[id]?.problem === 'expired') continue;
        const sent = (p.scrobbles.get(id) ?? Promise.resolve())
          .then(() => authed(p, id, (t) => tr.scrobble(t, action, ref, progress)))
          .catch(() => undefined);
        p.scrobbles.set(id, sent);
      }
      // What ended here reaches the accounts' lists once it is watched (or not) on both sides.
      if (action !== 'start') later();
    },
  });
}

/** The account after this sync's writes, as the service now holds it (its next activities say so too). */
function wrote(m: Mirror, listAdd: Dated[], listRemove: Dated[], histAdd: Dated[], histRemove: Dated[]): Mirror {
  if (!listAdd.length && !listRemove.length && !histAdd.length && !histRemove.length) return m;
  const same = (a: Ref, b: Ref): boolean => sameTitle(a, b) && a.season === b.season && a.episode === b.episode;
  const r = m.remote;
  return {
    cursor: m.cursor,
    remote: {
      ...r,
      watchlist: r.watchlist.filter((x) => !listRemove.some((y) => same(x, y))).concat(listAdd),
      watched: r.watched.filter((x) => !histRemove.some((y) => same(x, y))).concat(histAdd),
    },
  };
}
