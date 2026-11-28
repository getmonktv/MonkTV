// @tuo/meta-cinemeta: keyless Cinemeta MetaProvider, opt-in (DESIGN §4.1, §4.3, §4.4, R-libs (d)). English only.
// Endpoints: /meta/{movie|series}/{imdb}.json and /catalog/{movie|series}/top/search={q}.json. 2 requests in flight,
// responses kept in memory for their Cache-Control max-age (10800 s on the real service), identical requests in flight
// shared. Failures are non-fatal: `[]` / `{}` marked with failedResult so nothing caches them.
import { createPriorityDispatcher, failedResult, parseMetaId, pickMatch, scoreMatch } from '@tuo/meta-core';
import type {
  ImageRef, MetaContext, MetaEpisode, MetaField, MetaId, MetaMatch, MetaProvider, MetaProviderDescriptor, MetaProviderEntry, MetaQuery,
  MetaRecord, PriorityDispatcher,
} from '@tuo/meta-core';

export const CINEMETA_BASE_URL = 'https://v3-cinemeta.strem.io';
export const CINEMETA_DISCLOSURE = 'Cinemeta is a free community service run for Stremio. When it is on, the IMDb ids of the titles you open ' +
  'are sent to it. It has no service guarantee and its data is in English only.';

export interface CinemetaOptions {
  baseUrl?: string;
  dispatcher?: PriorityDispatcher;
  timeoutMs?: number;
  /** Clock for the max-age cache (tests). */
  now?: () => number;
  /** In-memory response cache entries (default 128). */
  cacheEntries?: number;
}

/** Cinemeta wire shapes: only the fields we read. */
export interface CinemetaVideo { id?: string; season?: number; episode?: number; number?: number; name?: string; title?: string;
  overview?: string; description?: string; released?: string; firstAired?: string; thumbnail?: string }
export interface CinemetaMeta { id?: string; imdb_id?: string; type?: string; name?: string; year?: string | number; releaseInfo?: string;
  description?: string; runtime?: string; genres?: string[]; cast?: string[]; director?: string[] | string; imdbRating?: string | number;
  moviedb_id?: number | string; poster?: string; background?: string; logo?: string; trailers?: { source?: string; type?: string }[];
  videos?: CinemetaVideo[] }

type Kind = 'movie' | 'series';
type Got<T> = { ok: true; json: T } | { ok: false };
const PROVIDES: readonly MetaField[] = ['title', 'plot', 'cast', 'images', 'logo', 'ratings.imdb', 'trailer', 'episodes', 'genres'];
const IMDB_RE = /^tt\d+$/;

const yearOf = (v: unknown): number | undefined => {
  const m = /(\d{4})/.exec(String(v || ''));
  return m ? Number(m[1]) : undefined;
};
const pic = (u: unknown): ImageRef | undefined => (typeof u === 'string' && /^https?:\/\//.test(u) ? { host: 'metahub', path: u } : undefined);

function maxAgeMs(cc: string | null): number {
  if (!cc || /(?:^|[,\s])(?:no-store|no-cache|private)\b/i.test(cc)) return 0;
  const m = /max-age\s*=\s*(\d+)/i.exec(cc);
  return m ? Number(m[1]) * 1000 : 0;
}

function mapMeta(m: CinemetaMeta, imdb: string): Partial<MetaRecord> {
  const r: Partial<MetaRecord> = { id: `imdb:${imdb}`, imdb, lang: 'en' };
  if (m.name) r.title = m.name;
  if (m.description) r.overview = m.description;
  const y = yearOf(m.year || m.releaseInfo);
  if (y) r.year = y;
  const rt = /(\d+)\s*min/.exec(m.runtime || '');
  if (rt) r.runtimeMin = Number(rt[1]);
  if (m.genres && m.genres.length) r.genres = m.genres.slice();
  if (m.cast && m.cast.length) r.cast = m.cast.filter(Boolean).map((name) => ({ name }));
  const dir = typeof m.director === 'string' ? [m.director] : m.director;
  if (dir && dir.length) r.director = dir.filter(Boolean);
  const poster = pic(m.poster), backdrop = pic(m.background), logo = pic(m.logo);
  if (poster) r.poster = poster;
  if (backdrop) r.backdrop = backdrop;
  if (logo) r.logo = logo;
  const rating = parseFloat(String(m.imdbRating || ''));
  if (isFinite(rating) && rating > 0) r.ratings = { imdb: rating };
  const tr = (m.trailers || []).find((t) => !!t.source && (!t.type || t.type === 'Trailer'));
  if (tr) r.trailerYt = tr.source as string;
  const tmdb = Number(m.moviedb_id);
  if (m.moviedb_id !== undefined && isFinite(tmdb) && tmdb > 0) r.tmdb = tmdb;
  if (m.videos && m.videos.length) {
    const eps: MetaEpisode[] = [];
    for (const v of m.videos) {
      const ep = typeof v.episode === 'number' ? v.episode : v.number;
      if (typeof v.season !== 'number' || typeof ep !== 'number') continue;
      const e: MetaEpisode = { season: v.season, ep };
      const t = v.name || v.title, p = v.overview || v.description, d = v.released || v.firstAired, s = pic(v.thumbnail);
      if (t) e.title = t;
      if (p) e.plot = p;
      if (d) e.airDate = d.slice(0, 10);
      if (s) e.still = s;
      eps.push(e);
    }
    if (eps.length) r.episodes = eps;
  }
  return r;
}

export function createCinemeta(o: CinemetaOptions = {}): MetaProvider {
  const dispatcher = o.dispatcher || createPriorityDispatcher({ lanes: { immediate: 2, deferred: 1, background: 1 }, max: 2 });
  const now = o.now || (() => Date.now());
  const cap = o.cacheEntries || 128;
  const cache = new Map<string, { exp: number; json: unknown }>();
  const inflight = new Map<string, Promise<Got<unknown>>>();
  const kinds = new Map<string, Kind>();

  function get<T>(ctx: MetaContext, path: string): Promise<Got<T>> {
    const url = `${(o.baseUrl || ctx.baseUrl || CINEMETA_BASE_URL).replace(/\/+$/, '')}/${path}`;
    const c = cache.get(url);
    if (c) {
      if (c.exp > now()) { cache.delete(url); cache.set(url, c); return Promise.resolve({ ok: true, json: c.json as T }); }
      cache.delete(url);
    }
    const pending = inflight.get(url);
    if (pending) return pending as Promise<Got<T>>;
    const lane = ctx.priority || 'immediate';
    const p = dispatcher.run(lane, () => ctx.http.for(url).get(url, {
      as: 'json', lane: lane === 'background' ? 'background' : 'foreground', signal: ctx.signal, timeoutMs: o.timeoutMs || 15_000, maxBytes: 4 * 1024 * 1024,
    }), { signal: ctx.signal }).then((res): Got<unknown> => {
      if (res.status < 200 || res.status >= 300 || !res.json || typeof res.json !== 'object') return { ok: false };
      const age = maxAgeMs(res.headers('cache-control'));
      if (age > 0) {
        if (cache.size >= cap) { const first = cache.keys().next(); if (!first.done) cache.delete(first.value); }
        cache.set(url, { exp: now() + age, json: res.json });
      }
      return { ok: true, json: res.json };
    }, (): Got<unknown> => ({ ok: false }));
    inflight.set(url, p);
    const clear = (): void => { inflight.delete(url); };
    p.then(clear, clear);
    return p as Promise<Got<T>>;
  }

  function note(imdb: string, kind: Kind): void {
    if (kinds.size >= 512) kinds.clear();
    kinds.set(imdb, kind);
  }

  const metaPath = (kind: Kind, imdb: string): string => `meta/${kind}/${imdb}.json`;

  async function lookup(q: MetaQuery, ctx: MetaContext): Promise<MetaMatch[]> {
    const kind: Kind = q.kind;
    if (q.ids.imdb && IMDB_RE.test(q.ids.imdb)) { note(q.ids.imdb, kind); return [{ id: `imdb:${q.ids.imdb}`, score: 100, via: 'provider-id' }]; }
    if (!q.title.title) return [];
    const r = await get<{ metas?: CinemetaMeta[] }>(ctx, `catalog/${kind}/top/search=${encodeURIComponent(q.title.title)}.json`);
    if (!r.ok) return failedResult([]);
    const cands: MetaMatch[] = [];
    for (const m of r.json.metas || []) {
      const imdb = m.imdb_id || m.id;
      if (!imdb || !IMDB_RE.test(imdb) || !m.name) continue;
      const y = yearOf(m.releaseInfo || m.year);
      cands.push({ id: `imdb:${imdb}`, score: scoreMatch(y ? { title: m.name, year: y } : { title: m.name }, q), via: 'title-year' });
    }
    if (!cands.length) return [];
    cands.sort((a, b) => b.score - a.score);
    const top = cands[0] as MetaMatch;
    const topImdb = top.id.slice(5);
    note(topImdb, kind);
    if (q.ids.tmdb) {
      // The provider gave a TMDB id: the top candidate counts only when its moviedb_id agrees.
      const meta = await get<{ meta?: CinemetaMeta }>(ctx, metaPath(kind, topImdb));
      if (!meta.ok) return failedResult([]);
      const mid = meta.json.meta ? Number(meta.json.meta.moviedb_id) : NaN;
      return mid === q.ids.tmdb ? [{ id: top.id, score: Math.max(top.score, 100), via: 'external-id' }] : [];
    }
    // Accepted on title + year: fetch the top candidate's meta now, so the detail fetch that follows hits the cache.
    if (pickMatch(cands) === top) await get(ctx, metaPath(kind, topImdb));
    return cands;
  }

  async function fetchRecord(id: MetaId, _want: readonly MetaField[], ctx: MetaContext): Promise<Partial<MetaRecord>> {
    const pid = parseMetaId(id);
    if (!pid || pid.space !== 'imdb') return {};
    const hint = kinds.get(pid.imdb);
    const tries: Kind[] = hint ? [hint] : ['movie', 'series'];
    for (const kind of tries) {
      const r = await get<{ meta?: CinemetaMeta | null }>(ctx, metaPath(kind, pid.imdb));
      if (!r.ok) return failedResult({});
      const m = r.json.meta;
      if (m && m.name) return mapMeta(m, pid.imdb);
    }
    return {};
  }

  return { id: 'cinemeta', apiVersion: 1, needsKey: false, languages: ['en'], provides: PROVIDES, ids: ['imdb'], lookup, fetch: fetchRecord };
}

export const cinemetaDescriptor: MetaProviderDescriptor = {
  label: 'Cinemeta', needsKey: false, settings: [], secrets: [], optIn: true, disclosure: CINEMETA_DISCLOSURE,
};

export const cinemetaEntry: MetaProviderEntry = {
  id: 'cinemeta',
  descriptor: cinemetaDescriptor,
  load: () => Promise.resolve(createCinemeta()),
};
