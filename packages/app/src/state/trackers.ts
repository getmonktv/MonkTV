// Trakt and SIMKL behind one small API: device-code login, the user's watchlist, watched history and paused playback,
// writes of the same, and scrobbling. Requests carry catalog ids (TMDB, IMDb, TVDB), season and episode numbers,
// progress and times only: never a stream, a source or a credential of a source. Errors name the service, the path and
// the status, never a token. The client ids come from the build (config.ts); without them a tracker does not exist.

export type TrackerId = 'trakt' | 'simkl';

export interface Ids {
  tmdb?: number;
  imdb?: string;
  tvdb?: number;
}
/** A film, a series (no episode) or one of its episodes. */
export interface Ref {
  kind: 'movie' | 'show';
  ids: Ids;
  season?: number;
  episode?: number;
}
export interface Dated extends Ref {
  /** Epoch ms: when it was watched, listed or paused. */
  at: number;
}
export interface Paused extends Dated {
  /** 0..100 */
  progress: number;
}
/** What the account holds: watchlist (films and series), every film and episode watched, playback paused elsewhere. */
export interface Remote {
  watchlist: Dated[];
  /** SIMKL: titles in the account under another status (watching, completed, on hold). A SIMKL title has one status,
   *  so these are still on the user's list: never added to the watchlist (that would move them), never a removal. */
  library: Dated[];
  watched: Dated[];
  playback: Paused[];
}
/** What a sync keeps of an account: the service's activity times as of its last pull, and what it held then. */
export interface Mirror {
  cursor: unknown;
  remote: Remote;
}

export interface DeviceCode {
  /** What the user types. */
  userCode: string;
  /** Where (shown as text). */
  url: string;
  /** What the QR code opens: the page with the code in it when the service takes one. */
  qr: string;
  /** Seconds between polls. */
  interval: number;
  /** Epoch ms. */
  expiresAt: number;
  /** Opaque, for `poll`. */
  device: string;
}
export interface Token {
  access: string;
  refresh?: string;
  /** Epoch ms. */
  expiresAt?: number;
}
/** `pending`: not yet; `slow`: poll less often. Throws TrackerError 410 (expired) or 418 (denied). */
export type Poll = Token | 'pending' | 'slow';
export type ScrobbleAction = 'start' | 'pause' | 'stop';
export type Write = 'watchlist' | 'unwatchlist' | 'history' | 'unhistory';

export interface Tracker {
  readonly id: TrackerId;
  readonly name: string;
  code(signal: AbortSignal): Promise<DeviceCode>;
  poll(code: DeviceCode, signal: AbortSignal): Promise<Poll>;
  /** A new token from the refresh token (Trakt's expire); undefined when the service has none. */
  refresh?(token: Token): Promise<Token>;
  revoke?(token: Token): Promise<void>;
  /** The account's name. */
  user(token: Token): Promise<string>;
  /** The account as it is now. Asks the service what moved since `prev` first and fetches only that (both services
   *  ask for it; SIMKL suspends apps that pull whole libraries): `prev` itself when nothing moved. */
  pull(token: Token, prev: Mirror | undefined): Promise<Mirror>;
  write(token: Token, op: Write, refs: Dated[]): Promise<void>;
  scrobble(token: Token, action: ScrobbleAction, ref: Ref, progress: number): Promise<void>;
}

export type TrackerError = Error & { status?: number };
function fail(service: string, path: string, status?: number): TrackerError {
  const e: TrackerError = new Error(`${service} ${path.split('?')[0]}: ${status ? `HTTP ${status}` : 'network'}`);
  e.name = 'TrackerError';
  if (status) e.status = status;
  return e;
}

type Fetch = typeof fetch;
type J = Record<string, unknown>;
const TIMEOUT_MS = 20_000;
const MAX_PAGES = 20;

/** One JSON request with a timeout; throws TrackerError on a network error or a status that is not 2xx. */
async function request(
  f: Fetch,
  service: string,
  url: string,
  path: string,
  init: { method?: string; headers: Record<string, string>; body?: unknown; signal?: AbortSignal },
): Promise<{ status: number; body: unknown; headers: Headers }> {
  const ctl = new AbortController();
  const stop = (): void => ctl.abort();
  init.signal?.addEventListener('abort', stop);
  const timer = setTimeout(stop, TIMEOUT_MS);
  try {
    let res: Response;
    try {
      res = await f(url, {
        method: init.method ?? 'GET',
        headers: init.body !== undefined ? { 'Content-Type': 'application/json', ...init.headers } : init.headers,
        ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
        signal: ctl.signal,
      });
    } catch (e) {
      if (init.signal?.aborted) throw e;
      throw fail(service, path);
    }
    const text = await res.text().catch(() => '');
    let body: unknown;
    try {
      body = text ? JSON.parse(text) : undefined;
    } catch {
      body = undefined;
    }
    return { status: res.status, body, headers: res.headers };
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', stop);
  }
}

const num = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && n > 0 && Math.floor(n) === n ? n : undefined;
};
const time = (v: unknown): number => {
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  return t > 0 ? t : 0;
};
function idsOf(v: unknown): Ids {
  const o = (v ?? {}) as J;
  const out: Ids = {};
  const tmdb = num(o.tmdb),
    tvdb = num(o.tvdb);
  if (tmdb) out.tmdb = tmdb;
  if (typeof o.imdb === 'string' && /^tt\d+$/.test(o.imdb)) out.imdb = o.imdb;
  if (tvdb) out.tvdb = tvdb;
  return out;
}
const hasIds = (i: Ids): boolean => !!(i.tmdb || i.imdb || i.tvdb);
/** The same film or series: the same kind and one id in common (a side may lack an id the other has). */
export const sameTitle = (a: Ref, b: Ref): boolean =>
  a.kind === b.kind &&
  ((!!a.ids.tmdb && a.ids.tmdb === b.ids.tmdb) ||
    (!!a.ids.imdb && a.ids.imdb === b.ids.imdb) ||
    (!!a.ids.tvdb && a.ids.tvdb === b.ids.tvdb));
const emptyRemote = (): Remote => ({ watchlist: [], library: [], watched: [], playback: [] });
const arr = (v: unknown): J[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as J[]) : []);

/** Episodes of a show grouped as the services take them: [{ ids, seasons: [{ number, episodes: [{ number }] }] }]. */
function groupShows(refs: Dated[], withTime: boolean): J[] {
  const shows = new Map<string, { ids: Ids; seasons: Map<number, J[]> }>();
  for (const r of refs) {
    if (r.kind !== 'show' || r.season === undefined || r.episode === undefined) continue;
    const k = JSON.stringify(r.ids);
    let s = shows.get(k);
    if (!s) shows.set(k, (s = { ids: r.ids, seasons: new Map() }));
    const list = s.seasons.get(r.season) ?? [];
    list.push(
      withTime && r.at ? { number: r.episode, watched_at: new Date(r.at).toISOString() } : { number: r.episode },
    );
    s.seasons.set(r.season, list);
  }
  const out: J[] = [];
  shows.forEach((s) => {
    const seasons: J[] = [];
    s.seasons.forEach((episodes, number) => seasons.push({ number, episodes }));
    out.push({ ids: s.ids, seasons });
  });
  return out;
}

/** Films and series from items shaped { movie | show: { ids } }. */
function listed(items: J[], at: (i: J) => number): Dated[] {
  const out: Dated[] = [];
  for (const i of items) {
    const kind = i.movie ? 'movie' : i.show ? 'show' : i.anime ? 'show' : undefined;
    if (!kind) continue;
    const ids = idsOf(((i.movie ?? i.show ?? i.anime) as J).ids);
    if (hasIds(ids)) out.push({ kind, ids, at: at(i) });
  }
  return out;
}

/** Paused playback: [{ progress, paused_at, type: 'movie' | 'episode', movie | show + episode }]. */
function paused(items: J[]): Paused[] {
  const out: Paused[] = [];
  for (const i of items) {
    const progress = typeof i.progress === 'number' ? i.progress : Number(i.progress);
    const at = time(i.paused_at);
    if (!(progress > 0) || !at) continue;
    if (i.movie) {
      const ids = idsOf((i.movie as J).ids);
      if (hasIds(ids)) out.push({ kind: 'movie', ids, at, progress });
      continue;
    }
    const show = (i.show ?? i.anime) as J | undefined,
      ep = i.episode as J | undefined;
    const season = num(ep?.season) ?? (ep?.season === 0 ? 0 : undefined),
      episode = num(ep?.number ?? ep?.episode);
    const ids = idsOf(show?.ids);
    if (hasIds(ids) && season !== undefined && episode) out.push({ kind: 'show', ids, season, episode, at, progress });
  }
  return out;
}

/** Shows' watched episodes: [{ show, seasons: [{ number, episodes: [{ number, <stamp> }] }] }]. */
function episodesWatched(items: J[], stamp: string, fallback: (i: J) => number): Dated[] {
  const out: Dated[] = [];
  for (const i of items) {
    const ids = idsOf(((i.show ?? i.anime ?? {}) as J).ids);
    if (!hasIds(ids)) continue;
    for (const s of arr(i.seasons)) {
      const season = typeof s.number === 'number' ? s.number : undefined;
      if (season === undefined) continue;
      for (const e of arr(s.episodes)) {
        const episode = num(e.number);
        if (episode) out.push({ kind: 'show', ids, season, episode, at: time(e[stamp]) || fallback(i) });
      }
    }
  }
  return out;
}

const scrobbleBody = (ref: Ref, progress: number): J => {
  const p = Math.max(0, Math.min(100, Math.round(progress * 100) / 100));
  return ref.kind === 'movie'
    ? { progress: p, movie: { ids: ref.ids } }
    : { progress: p, show: { ids: ref.ids }, episode: { season: ref.season, number: ref.episode } };
};

/** SIMKL's library: one entry per title, its status and the episodes (or the film) watched. */
type Library = Array<Ref & { status: string; at: number; watched: Dated[] }>;
function library(body: unknown): Library {
  const b = (body ?? {}) as J;
  const out: Library = [];
  for (const i of arr(b.movies).concat(arr(b.shows), arr(b.anime))) {
    const kind: Ref['kind'] = i.movie ? 'movie' : 'show';
    const ids = idsOf(((i.movie ?? i.show ?? i.anime ?? {}) as J).ids);
    if (!hasIds(ids)) continue;
    const status = typeof i.status === 'string' ? i.status : '';
    const at = time(i.added_to_watchlist_at) || time(i.last_watched_at);
    const watched =
      kind === 'movie'
        ? status === 'completed'
          ? [{ kind, ids, at: time(i.last_watched_at) }]
          : []
        : episodesWatched([i], 'watched_at', () => time(i.last_watched_at));
    out.push({ kind, ids, status, at, watched });
  }
  return out;
}
/** Plan to watch is the watchlist; dropped and not interesting are off the user's list. */
function toRemote(titles: Library): Omit<Remote, 'playback'> {
  const r = { watchlist: [] as Dated[], library: [] as Dated[], watched: [] as Dated[] };
  for (const t of titles) {
    const ref: Dated = { kind: t.kind, ids: t.ids, at: t.at };
    if (t.status === 'plantowatch') r.watchlist.push(ref);
    else if (t.status !== 'dropped' && t.status !== 'notinteresting') r.library.push(ref);
    r.watched.push(...t.watched);
  }
  return r;
}
function fromRemote(r: Remote): Library {
  const titles: Library = [];
  const by = new Map<string, Library[number]>();
  const keys = (x: Ref): string[] =>
    [x.ids.tmdb && `t${x.ids.tmdb}`, x.ids.imdb, x.ids.tvdb && `v${x.ids.tvdb}`]
      .filter((k): k is string => !!k)
      .map((k) => `${x.kind}:${k}`);
  const add = (x: Dated, status: string): Library[number] => {
    const t = { kind: x.kind, ids: x.ids, at: x.at, status, watched: [] as Dated[] };
    titles.push(t);
    for (const k of keys(x)) if (!by.has(k)) by.set(k, t);
    return t;
  };
  r.watchlist.forEach((x) => add(x, 'plantowatch'));
  r.library.forEach((x) => add(x, 'watching'));
  for (const w of r.watched) {
    const k = keys(w).find((x) => by.has(x));
    (k ? by.get(k)! : add({ kind: w.kind, ids: w.ids, at: w.at }, 'dropped')).watched.push(w);
  }
  return titles;
}

export interface TrackerOptions {
  fetch: Fetch;
  /** Overrides the API's origin (tests). */
  base?: string;
}

/** Trakt (trakt.docs.apiary.io): device code, tokens that expire (refreshed), JSON with trakt-api-* headers. */
export function trakt(clientId: string, clientSecret: string, o: TrackerOptions): Tracker {
  const base = o.base ?? 'https://api.trakt.tv';
  const name = 'Trakt';
  const headers = (token?: Token): Record<string, string> => ({
    'trakt-api-version': '2',
    'trakt-api-key': clientId,
    ...(token ? { Authorization: `Bearer ${token.access}` } : {}),
  });
  const call = async (path: string, token?: Token, body?: unknown, signal?: AbortSignal): Promise<unknown> => {
    const r = await request(o.fetch, name, base + path, path, {
      method: body !== undefined ? 'POST' : 'GET',
      headers: headers(token),
      body,
      ...(signal ? { signal } : {}),
    });
    if (r.status < 200 || r.status > 299) throw fail(name, path, r.status);
    return r.body;
  };
  /** Every page of a list (Trakt pages some of them; the others ignore the parameters). */
  const pages = async (path: string, token: Token): Promise<J[]> => {
    const out: J[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const p = `${path}${path.indexOf('?') >= 0 ? '&' : '?'}page=${page}&limit=1000`;
      const r = await request(o.fetch, name, base + p, p, { headers: headers(token) });
      if (r.status < 200 || r.status > 299) throw fail(name, path, r.status);
      out.push(...arr(r.body));
      const count = Number(r.headers.get('x-pagination-page-count'));
      if (!(count > page)) break;
    }
    return out;
  };
  const tokenOf = (b: J): Token => {
    const created = num(b.created_at),
      expires = num(b.expires_in);
    return {
      access: String(b.access_token),
      ...(typeof b.refresh_token === 'string' ? { refresh: b.refresh_token } : {}),
      ...(expires ? { expiresAt: (created ? created * 1000 : Date.now()) + expires * 1000 } : {}),
    };
  };
  return {
    id: 'trakt',
    name,
    async code(signal) {
      const b = (await call('/oauth/device/code', undefined, { client_id: clientId }, signal)) as J;
      const url = String(b.verification_url || 'https://trakt.tv/activate');
      const userCode = String(b.user_code);
      return {
        userCode,
        url,
        qr: `${url.replace(/\/+$/, '')}/${encodeURIComponent(userCode)}`,
        interval: num(b.interval) ?? 5,
        expiresAt: Date.now() + (num(b.expires_in) ?? 600) * 1000,
        device: String(b.device_code),
      };
    },
    async poll(code, signal) {
      const path = '/oauth/device/token';
      const r = await request(o.fetch, name, base + path, path, {
        method: 'POST',
        headers: headers(),
        body: { code: code.device, client_id: clientId, client_secret: clientSecret },
        signal,
      });
      if (r.status === 200 && r.body && (r.body as J).access_token) return tokenOf(r.body as J);
      if (r.status === 400) return 'pending';
      if (r.status === 429) return 'slow';
      // 404 invalid, 409 used, 410 expired: a new code is needed; 418 the user said no.
      throw fail(name, path, r.status === 418 ? 418 : 410);
    },
    async refresh(token) {
      const b = (await call('/oauth/token', undefined, {
        refresh_token: token.refresh,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: 'urn:ietf:wg:oauth:2.0:oob',
        grant_type: 'refresh_token',
      })) as J;
      return tokenOf(b);
    },
    async revoke(token) {
      await call('/oauth/revoke', undefined, {
        token: token.access,
        client_id: clientId,
        client_secret: clientSecret,
      });
    },
    async user(token) {
      const b = (await call('/users/settings', token)) as J;
      const u = (b?.user ?? {}) as J;
      return String(u.username || u.name || '');
    },
    async pull(token, prev) {
      // /sync/last_activities first; then, one after the other, only the lists whose time moved.
      const acts = ((await call('/sync/last_activities', token)) ?? {}) as J;
      const at = (group: string, field: string): string => String(((acts[group] ?? {}) as J)[field] ?? '');
      const now: Record<string, string> = {
        list: at('movies', 'watchlisted_at') + at('shows', 'watchlisted_at') + at('watchlist', 'updated_at'),
        movies: at('movies', 'watched_at'),
        shows: at('episodes', 'watched_at'),
        playback: at('movies', 'paused_at') + at('episodes', 'paused_at'),
      };
      const was = (prev?.cursor ?? {}) as Record<string, string>;
      const moved = (k: string): boolean => !prev || was[k] !== now[k];
      if (prev && !['list', 'movies', 'shows', 'playback'].some(moved)) return prev;
      const r: Remote = prev ? { ...prev.remote } : emptyRemote();
      if (moved('list'))
        r.watchlist = listed(
          (await pages('/sync/watchlist', token)).filter((i) => i.type === 'movie' || i.type === 'show'),
          (i) => time(i.listed_at),
        );
      if (moved('movies') || moved('shows')) {
        const films = moved('movies')
          ? listed(await pages('/sync/watched/movies', token), (i) => time(i.last_watched_at))
          : r.watched.filter((x) => x.kind === 'movie');
        const eps = moved('shows')
          ? episodesWatched(await pages('/sync/watched/shows', token), 'last_watched_at', (i) =>
              time(i.last_watched_at),
            )
          : r.watched.filter((x) => x.kind === 'show');
        r.watched = films.concat(eps);
      }
      if (moved('playback')) r.playback = paused(await pages('/sync/playback', token));
      return { cursor: now, remote: r };
    },
    async write(token, op, refs) {
      const path = { watchlist: '/sync/watchlist', unwatchlist: '/sync/watchlist/remove' }[op as string] ?? '';
      const history = op === 'history';
      const movies = refs
        .filter((r) => r.kind === 'movie')
        .map((r) => (history && r.at ? { ids: r.ids, watched_at: new Date(r.at).toISOString() } : { ids: r.ids }));
      const shows = path
        ? refs.filter((r) => r.kind === 'show').map((r) => ({ ids: r.ids }))
        : groupShows(refs, history);
      if (!movies.length && !shows.length) return;
      await call(path || (history ? '/sync/history' : '/sync/history/remove'), token, { movies, shows });
    },
    async scrobble(token, action, ref, progress) {
      try {
        await call(`/scrobble/${action}`, token, scrobbleBody(ref, progress));
      } catch (e) {
        // 409: scrobbled a moment ago (a second stop); 422: under 1 %.
        if ((e as TrackerError).status !== 409 && (e as TrackerError).status !== 422) throw e;
      }
    },
  };
}

/** SIMKL (api.simkl.org): PIN login with tokens that do not expire; the client id, app name and version on every
 *  request (query: a browser cannot set User-Agent). */
export function simkl(clientId: string, version: string, o: TrackerOptions): Tracker {
  const base = o.base ?? 'https://api.simkl.com';
  const name = 'SIMKL';
  const app = `client_id=${encodeURIComponent(clientId)}&app-name=monktv&app-version=${encodeURIComponent(version || '0')}`;
  const call = async (path: string, token?: Token, body?: unknown, signal?: AbortSignal): Promise<unknown> => {
    const url = `${base}${path}${path.indexOf('?') >= 0 ? '&' : '?'}${app}`;
    const r = await request(o.fetch, name, url, path, {
      method: body !== undefined ? 'POST' : 'GET',
      headers: token ? { Authorization: `Bearer ${token.access}` } : {},
      body,
      ...(signal ? { signal } : {}),
    });
    if (r.status < 200 || r.status > 299) throw fail(name, path, r.status);
    return r.body;
  };
  return {
    id: 'simkl',
    name,
    async code(signal) {
      const b = (await call('/oauth/pin', undefined, undefined, signal)) as J;
      if (!b || typeof b.user_code !== 'string') throw fail(name, '/oauth/pin', 502);
      const url = String(b.verification_url || 'https://simkl.com/pin');
      return {
        userCode: b.user_code,
        url,
        // The PIN page does not take the code from the link: the user types it.
        qr: url,
        interval: num(b.interval) ?? 5,
        expiresAt: Date.now() + (num(b.expires_in) ?? 900) * 1000,
        device: b.user_code,
      };
    },
    async poll(code, signal) {
      const b = (await call(`/oauth/pin/${encodeURIComponent(code.device)}`, undefined, undefined, signal)) as J;
      if (b && b.result === 'OK' && typeof b.access_token === 'string') return { access: b.access_token };
      // An unknown or used code answers a new one: this one is gone.
      if (b && b.device_code) throw fail(name, '/oauth/pin', 410);
      return 'pending';
    },
    async user(token) {
      const b = (await call('/users/settings', token, {})) as J;
      const u = (b?.user ?? {}) as J;
      return String(u.name || '');
    },
    async pull(token, prev) {
      // SIMKL's sync rules: /sync/activities first, stop when its `all` did not move; the whole library once, one type
      // after the other; then only what changed since the last `all` (date_from), the ids of the library when something
      // was removed, the paused playback when it moved. The new activities are kept only once all of it arrived.
      const acts = ((await call('/sync/activities', token)) ?? {}) as J;
      const was = prev?.cursor as J | undefined;
      const since = typeof was?.all === 'string' ? was.all : '';
      if (prev && since && acts.all === since) return prev;
      const moved = (f: (field: string) => boolean): boolean =>
        !since ||
        ['movies', 'tv_shows', 'anime'].some((b) => {
          const now = (acts[b] ?? {}) as J,
            old = (was![b] ?? {}) as J;
          return Object.keys(now).some((k) => f(k) && now[k] !== old[k]);
        });
      const full = 'extended=full&episode_watched_at=yes&include_all_episodes=yes';
      let titles: Library = [];
      let playback = prev?.remote.playback ?? [];
      if (!since || !prev) {
        for (const type of ['movies', 'shows', 'anime'])
          titles = titles.concat(library(await call(`/sync/all-items/${type}?${full}`, token)));
      } else {
        titles = fromRemote(prev.remote);
        if (moved((k) => !/^(all|playback|removed_from_list|rated_at)$/.test(k))) {
          const delta = library(await call(`/sync/all-items?date_from=${encodeURIComponent(since)}&${full}`, token));
          titles = titles.filter((t) => !delta.some((d) => sameTitle(t, d))).concat(delta);
        }
        if (moved((k) => k === 'removed_from_list')) {
          const left = library(await call('/sync/all-items?extended=ids_only', token));
          titles = titles.filter((t) => left.some((l) => sameTitle(t, l)));
        }
      }
      if (!since || !prev || moved((k) => k === 'playback'))
        playback = paused(arr(await call('/sync/playback', token)));
      return { cursor: acts, remote: { ...toRemote(titles), playback } };
    },
    async write(token, op, refs) {
      const history = op === 'history';
      const movies = refs.filter((r) => r.kind === 'movie');
      const shows = refs.filter((r) => r.kind === 'show');
      if (!refs.length) return;
      if (op === 'watchlist') {
        await call('/sync/add-to-list', token, {
          movies: movies.map((r) => ({ to: 'plantowatch', ids: r.ids })),
          shows: shows.map((r) => ({ to: 'plantowatch', ids: r.ids })),
        });
        return;
      }
      const body =
        op === 'unwatchlist'
          ? { movies: movies.map((r) => ({ ids: r.ids })), shows: shows.map((r) => ({ ids: r.ids })) }
          : {
              movies: movies.map((r) =>
                history && r.at ? { ids: r.ids, watched_at: new Date(r.at).toISOString() } : { ids: r.ids },
              ),
              shows: groupShows(shows, history),
            };
      if (!body.movies.length && !body.shows.length) return;
      await call(history ? '/sync/history' : '/sync/history/remove', token, body);
    },
    async scrobble(token, action, ref, progress) {
      try {
        await call(`/scrobble/${action}`, token, scrobbleBody(ref, progress));
      } catch (e) {
        if ((e as TrackerError).status !== 409 && (e as TrackerError).status !== 422) throw e;
      }
    },
  };
}
