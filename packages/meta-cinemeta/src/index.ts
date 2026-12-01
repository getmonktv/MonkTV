// @monktv/meta-cinemeta: keyless Cinemeta MetaProvider, opt-in (DESIGN §4.1, §4.3, §4.4, R-libs (d)). English only.
// Endpoints: /meta/{movie|series}/{imdb}.json, /catalog/{movie|series}/top/search={q}.json, and the manifest's "Popular" (top)
// and "Featured" (imdbRating) catalogues, /catalog/{movie|series}/{id}.json. 2 requests in flight,
// responses kept in memory for their Cache-Control max-age (10800 s on the real service), identical requests in flight
// shared. Failures are non-fatal: `[]` / `{}` marked with failedResult so nothing caches them.
import { createPriorityDispatcher, failedResult, parseMetaId, pickMatch, scoreMatch } from '@monktv/meta-core';
import type {
  ContentCard, ContentListId, ImageRef, MetaContent, MetaContext, MetaEpisode, MetaField, MetaId, MetaMatch, MetaProvider, MetaQuery, MetaRecord, PriorityDispatcher,
} from '@monktv/meta-core';

export const CINEMETA_BASE_URL = 'https://v3-cinemeta.strem.io';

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
const PROVIDES: readonly MetaField[] = ['title', 'plot', 'cast', 'images', 'logo', 'ratings.imdb', 'trailer', 'episodes', 'genres'];
/** Catalogue ids of the service's manifest. It has no "trending" one. */
const LISTS: Partial<Record<ContentListId, string>> = { popular: 'top', featured: 'imdbRating' };
/** Rows per page of its catalogues (`skip` steps). */
const PAGE = 50;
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

const ratingOf = (m: CinemetaMeta): number | undefined => {
  const v = parseFloat(String(m.imdbRating || ''));
  return v > 0 ? v : undefined; // NaN: no rating
};
const imdbOf = (m: CinemetaMeta): string | undefined => {
  const id = m.imdb_id || m.id;
  return id && IMDB_RE.test(id) ? id : undefined;
};

/** Fields that records and catalogue rows share. */
function common(m: CinemetaMeta, imdb: string) {
  const r: Pick<MetaRecord, 'id' | 'imdb' | 'title' | 'overview' | 'year' | 'poster' | 'backdrop' | 'tmdb'> = { id: `imdb:${imdb}`, imdb };
  if (m.name) r.title = m.name;
  if (m.description) r.overview = m.description;
  const y = yearOf(m.year || m.releaseInfo), tmdb = Number(m.moviedb_id), poster = pic(m.poster), backdrop = pic(m.background);
  if (y) r.year = y;
  if (poster) r.poster = poster;
  if (backdrop) r.backdrop = backdrop;
  if (tmdb > 0) r.tmdb = tmdb;
  return r;
}

/** A catalogue or search row; undefined without an IMDb id or a name. */
function cardOf(m: CinemetaMeta, kind: Kind): ContentCard | undefined {
  const imdb = imdbOf(m);
  if (!imdb || !m.name) return undefined;
  const c = Object.assign(common(m, imdb), { kind }) as ContentCard;
  const rating = ratingOf(m);
  if (rating) c.rating = rating;
  return c;
}

function mapMeta(m: CinemetaMeta, imdb: string): Partial<MetaRecord> {
  const r: Partial<MetaRecord> = Object.assign(common(m, imdb), { lang: 'en' });
  if (m.name) r.titles = [m.name];
  const rt = /(\d+)\s*min/.exec(m.runtime || '');
  if (rt) r.runtimeMin = Number(rt[1]);
  if (m.genres && m.genres.length) r.genres = m.genres.slice();
  if (m.cast && m.cast.length) r.cast = m.cast.filter(Boolean).map((name) => ({ name }));
  const dir = typeof m.director === 'string' ? [m.director] : m.director;
  if (dir && dir.length) r.director = dir.filter(Boolean);
  const logo = pic(m.logo);
  if (logo) r.logo = logo;
  const rating = ratingOf(m);
  if (rating) r.ratings = { imdb: rating };
  const tr = (m.trailers || []).find((t) => !!t.source && (!t.type || t.type === 'Trailer'));
  if (tr) r.trailerYt = tr.source as string;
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
  const inflight = new Map<string, Promise<unknown>>();
  const kinds = new Map<string, Kind>();

  /** The JSON answer, or undefined on any failure. */
  function get<T>(ctx: MetaContext, path: string): Promise<T | undefined> {
    const url = `${(o.baseUrl || ctx.baseUrl || CINEMETA_BASE_URL).replace(/\/+$/, '')}/${path}`;
    const c = cache.get(url);
    if (c) {
      if (c.exp > now()) { cache.delete(url); cache.set(url, c); return Promise.resolve(c.json as T); }
      cache.delete(url);
    }
    const pending = inflight.get(url);
    if (pending) return pending as Promise<T | undefined>;
    const lane = ctx.priority || 'immediate';
    const p = dispatcher.run(lane, () => ctx.http.for(url).get(url, {
      as: 'json', lane: lane === 'background' ? 'background' : 'foreground', signal: ctx.signal, timeoutMs: o.timeoutMs || 15_000, maxBytes: 4 * 1024 * 1024,
    }), { signal: ctx.signal }).then((res) => {
      if (res.status < 200 || res.status >= 300 || !res.json || typeof res.json !== 'object') return undefined;
      const age = maxAgeMs(res.headers('cache-control'));
      if (age > 0) {
        if (cache.size >= cap) { const first = cache.keys().next(); if (!first.done) cache.delete(first.value); }
        cache.set(url, { exp: now() + age, json: res.json });
      }
      return res.json;
    }, () => undefined);
    inflight.set(url, p);
    const clear = (): void => { inflight.delete(url); };
    p.then(clear, clear);
    return p as Promise<T | undefined>;
  }

  function note(imdb: string, kind: Kind): void {
    if (kinds.size >= 512) kinds.clear();
    kinds.set(imdb, kind);
  }

  const searchPath = (kind: Kind, q: string): string => `catalog/${kind}/top/search=${encodeURIComponent(q)}.json`;
  const metaPath = (kind: Kind, imdb: string): string => `meta/${kind}/${imdb}.json`;

  async function lookup(q: MetaQuery, ctx: MetaContext): Promise<MetaMatch[]> {
    const kind: Kind = q.kind;
    if (q.ids.imdb && IMDB_RE.test(q.ids.imdb)) { note(q.ids.imdb, kind); return [{ id: `imdb:${q.ids.imdb}`, score: 100, via: 'provider-id' }]; }
    if (!q.title.title) return [];
    const r = await get<{ metas?: CinemetaMeta[] }>(ctx, searchPath(kind, q.title.title));
    if (!r) return failedResult([]);
    const cands: MetaMatch[] = [];
    for (const m of r.metas || []) {
      const imdb = imdbOf(m);
      if (!imdb || !m.name) continue;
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
      if (!meta) return failedResult([]);
      const mid = meta.meta ? Number(meta.meta.moviedb_id) : NaN;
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
      if (!r) return failedResult({});
      const m = r.meta;
      if (m && m.name) return mapMeta(m, pid.imdb);
    }
    return {};
  }

  async function cards(kind: Kind, path: string, ctx: MetaContext): Promise<ContentCard[]> {
    const r = await get<{ metas?: CinemetaMeta[] | null }>(ctx, path);
    if (!r) return failedResult([]);
    const out: ContentCard[] = [];
    for (const m of r.metas || []) {
      const c = cardOf(m, kind);
      if (c) { note(c.imdb as string, kind); out.push(c); }
    }
    return out;
  }
  const content: MetaContent = {
    lists: { movie: Object.keys(LISTS) as ContentListId[], series: Object.keys(LISTS) as ContentListId[] },
    list(kind, id, page, ctx) {
      const cat = LISTS[id];
      if (!cat) return Promise.resolve([]);
      return cards(kind, `catalog/${kind}/${cat}${page > 1 ? `/skip=${(page - 1) * PAGE}` : ''}.json`, ctx);
    },
    search(kind, q, ctx) {
      const query = q.trim();
      return query ? cards(kind, searchPath(kind, query), ctx) : Promise.resolve([]);
    },
  };

  return { id: 'cinemeta', apiVersion: 1, needsKey: false, languages: ['en'], provides: PROVIDES, ids: ['imdb'], lookup, fetch: fetchRecord, content };
}

// The registry entry and descriptor live in ./descriptor (pure, lazy load()); re-exported for the root entry.
export { CINEMETA_DISCLOSURE, cinemetaDescriptor, cinemetaEntry } from './descriptor';
