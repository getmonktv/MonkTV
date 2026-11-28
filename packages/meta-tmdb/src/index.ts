// @tuo/meta-tmdb: TMDB v3 MetaProvider over plain GETs with the user's key (DESIGN §4.1, §4.3, §4.4).
// No bundled key. `api_key` is a query parameter and no header is sent, so web/TV requests stay simple (no preflight).
// Every request goes through MetaContext.http (the app's HttpRouter) behind a priority dispatcher (immediate 2 /
// deferred 1 / background 1, 429 Retry-After honoured). Failures are non-fatal: `[]` / `{}` marked with failedResult.
// The TMDB typings package is a root devDependency for type tests only and is never imported here.
import { createPriorityDispatcher, failedResult, parseMetaId, scoreMatch, tmdbId } from '@tuo/meta-core';
import type {
  ImageRef, MetaContext, MetaField, MetaId, MetaMatch, MetaProvider, MetaProviderDescriptor, MetaProviderEntry, MetaQuery, MetaRecord,
  PriorityDispatcher,
} from '@tuo/meta-core';
import type { TmdbFindResult, TmdbImage, TmdbMovieDetails, TmdbMovieResult, TmdbSearch, TmdbTvDetails, TmdbTvResult } from './wire';

export type * from './wire';

export const TMDB_BASE_URL = 'https://api.themoviedb.org/3';
/** Notice required by the TMDB terms; shown on About and on detail screens that display TMDB data. */
export const TMDB_ATTRIBUTION = 'This product uses the TMDB API but is not endorsed or certified by TMDB.';

export interface TmdbOptions {
  /** v3 API key. Omitted: `ctx.secrets.apiKey` is used per call. */
  apiKey?: string;
  baseUrl?: string;
  /** Shared dispatcher; default: a private one with lanes immediate 2 / deferred 1 / background 1. */
  dispatcher?: PriorityDispatcher;
  timeoutMs?: number;
}

type Params = Record<string, string | number | undefined>;
type Got<T> = { ok: true; json: T } | { ok: false };

const PROVIDES: readonly MetaField[] = ['title', 'plot', 'cast', 'images', 'logo', 'ratings.tmdb', 'trailer', 'genres'];
const MAX_BYTES = 2 * 1024 * 1024;
const CAST_MAX = 20;
const SEARCH_MAX = 10;

/** lang → lang-REGION → en, deduplicated ('it-IT' → ['it', 'it-IT', 'en']). */
export function languageChain(lang: string): string[] {
  const parts = (lang || 'en').trim().split(/[-_]/);
  const primary = (parts[0] || 'en').toLowerCase();
  const out = [primary];
  if (parts[1]) out.push(`${primary}-${parts[1].toUpperCase()}`);
  if (primary !== 'en') out.push('en');
  return out;
}

const yearOf = (d: string | undefined): number | undefined => {
  const m = d ? /^(\d{4})/.exec(d) : null;
  return m ? Number(m[1]) : undefined;
};
const img = (p: string | null | undefined): ImageRef | undefined => (p ? { host: 'tmdb', path: p } : undefined);

function pickLogo(logos: readonly TmdbImage[] | undefined, primary: string): ImageRef | undefined {
  if (!logos || !logos.length) return undefined;
  const by = (l: string | null): TmdbImage | undefined => logos.find((x) => (x.iso_639_1 || null) === l && !!x.file_path);
  return img((by(primary) || by('en') || by(null) || logos[0] as TmdbImage).file_path);
}

function mapDetails(j: TmdbMovieDetails & TmdbTvDetails, kind: 'movie' | 'series', primary: string): Partial<MetaRecord> {
  const r: Partial<MetaRecord> = { id: tmdbId(kind, j.id), tmdb: j.id };
  const title = kind === 'movie' ? j.title : j.name;
  if (title) r.title = title;
  if (j.overview) r.overview = j.overview;
  const y = yearOf(kind === 'movie' ? j.release_date : j.first_air_date);
  if (y) r.year = y;
  const rt = kind === 'movie' ? j.runtime : j.episode_run_time && j.episode_run_time[0];
  if (rt) r.runtimeMin = rt;
  if (j.genres && j.genres.length) r.genres = j.genres.map((g) => g.name || '').filter(Boolean);
  const cast = j.credits && j.credits.cast;
  if (cast && cast.length) {
    r.cast = cast.slice().sort((a, b) => (a.order || 0) - (b.order || 0)).slice(0, CAST_MAX).filter((c) => !!c.name).map((c) => {
      const o: { name: string; role?: string; photo?: ImageRef } = { name: c.name as string };
      if (c.character) o.role = c.character;
      const ph = img(c.profile_path);
      if (ph) o.photo = ph;
      return o;
    });
  }
  const dir = kind === 'movie'
    ? (j.credits && j.credits.crew || []).filter((c) => c.job === 'Director').map((c) => c.name || '')
    : (j.created_by || []).map((c) => c.name || '');
  const d = dir.filter(Boolean);
  if (d.length) r.director = d;
  const poster = img(j.poster_path), backdrop = img(j.backdrop_path), logo = pickLogo(j.images && j.images.logos, primary);
  if (poster) r.poster = poster;
  if (backdrop) r.backdrop = backdrop;
  if (logo) r.logo = logo;
  if (j.vote_count && typeof j.vote_average === 'number') r.ratings = { tmdb: j.vote_average };
  const vids = (j.videos && j.videos.results || []).filter((v) => v.site === 'YouTube' && !!v.key);
  const trailer = vids.find((v) => v.type === 'Trailer' && v.iso_639_1 === primary) || vids.find((v) => v.type === 'Trailer') || vids.find((v) => v.type === 'Teaser');
  if (trailer) r.trailerYt = trailer.key as string;
  const imdb = (j.external_ids && j.external_ids.imdb_id) || j.imdb_id;
  if (imdb) r.imdb = imdb;
  return r;
}

export function createTmdb(o: TmdbOptions = {}): MetaProvider {
  const dispatcher = o.dispatcher || createPriorityDispatcher({ lanes: { immediate: 2, deferred: 1, background: 1 } });
  const kinds = new Map<string, 'movie' | 'series'>();

  async function req<T>(ctx: MetaContext, path: string, params: Params): Promise<Got<T>> {
    const key = o.apiKey || (ctx.secrets && ctx.secrets.apiKey);
    if (!key) return { ok: false };
    let url = `${(o.baseUrl || ctx.baseUrl || TMDB_BASE_URL).replace(/\/+$/, '')}/${path}?api_key=${encodeURIComponent(key)}`;
    for (const k of Object.keys(params)) {
      const v = params[k];
      if (v !== undefined && v !== '') url += `&${k}=${encodeURIComponent(String(v))}`;
    }
    const lane = ctx.priority || 'immediate';
    try {
      const res = await dispatcher.run(lane, () => ctx.http.for(url).get(url, {
        as: 'json', lane: lane === 'background' ? 'background' : 'foreground', signal: ctx.signal, timeoutMs: o.timeoutMs || 15_000, maxBytes: MAX_BYTES,
      }), { signal: ctx.signal });
      if (res.status < 200 || res.status >= 300 || !res.json || typeof res.json !== 'object') return { ok: false };
      return { ok: true, json: res.json as T };
    } catch (_e) {
      return { ok: false };
    }
  }

  async function search(ctx: MetaContext, q: MetaQuery, year: number | undefined): Promise<Got<TmdbSearch<TmdbMovieResult & TmdbTvResult>>> {
    const movie = q.kind === 'movie';
    const p: Params = { query: q.title.title, include_adult: 'false', language: languageChain(ctx.lang)[0] };
    if (year) p[movie ? 'year' : 'first_air_date_year'] = year;
    return req(ctx, movie ? 'search/movie' : 'search/tv', p);
  }

  async function lookup(q: MetaQuery, ctx: MetaContext): Promise<MetaMatch[]> {
    const movie = q.kind === 'movie';
    if (q.ids.tmdb) return [{ id: tmdbId(q.kind, q.ids.tmdb), score: 100, via: 'provider-id' }];
    if (q.ids.imdb) {
      const r = await req<TmdbFindResult>(ctx, `find/${encodeURIComponent(q.ids.imdb)}`, { external_source: 'imdb_id' });
      if (!r.ok) return failedResult([]);
      const hit = ((movie ? r.json.movie_results : r.json.tv_results) || [])[0];
      if (hit) return [{ id: tmdbId(q.kind, hit.id), score: 100, via: 'external-id' }];
    }
    if (!q.title.title) return [];
    const year = q.year || q.title.year;
    let r = await search(ctx, q, year);
    // TMDB's year filter is exact; one retry without it lets the ±1 year case score (+8) instead of vanishing.
    if (r.ok && year && !(r.json.results && r.json.results.length)) r = await search(ctx, q, undefined);
    if (!r.ok) return failedResult([]);
    const out: MetaMatch[] = [];
    for (const c of (r.json.results || []).slice(0, SEARCH_MAX)) {
      if (typeof c.id !== 'number') continue;
      const y = yearOf(movie ? c.release_date : c.first_air_date);
      const names = movie ? [c.title, c.original_title] : [c.name, c.original_name];
      let score = 0;
      for (const n of names) if (n) score = Math.max(score, scoreMatch(y ? { title: n, year: y } : { title: n }, q));
      out.push({ id: tmdbId(q.kind, c.id), score, via: 'title-year' });
    }
    return out.sort((a, b) => b.score - a.score);
  }

  async function fetchRecord(id: MetaId, want: readonly MetaField[], ctx: MetaContext): Promise<Partial<MetaRecord>> {
    const pid = parseMetaId(id);
    if (!pid) return {};
    let kind: 'movie' | 'series', num: number;
    if (pid.space === 'imdb') {
      const r = await req<TmdbFindResult>(ctx, `find/${pid.imdb}`, { external_source: 'imdb_id' });
      if (!r.ok) return failedResult({});
      const m = r.json.movie_results && r.json.movie_results[0], t = r.json.tv_results && r.json.tv_results[0];
      const hint = kinds.get(pid.imdb);
      const hit = hint === 'series' ? t || m : m || t;
      if (!hit) return {};
      kind = hit === m ? 'movie' : 'series';
      num = hit.id;
    } else { kind = pid.kind; num = pid.tmdb; }
    const wants = (f: MetaField): boolean => !want.length || want.indexOf(f) >= 0;
    const chain = languageChain(ctx.lang);
    const primary = chain[0] as string;
    const append: string[] = [];
    if (wants('cast')) append.push('credits');
    if (wants('images') || wants('logo')) append.push('images');
    append.push('external_ids'); // always: the IMDb id links Cinemeta
    if (wants('trailer')) append.push('videos');
    const path = `${kind === 'movie' ? 'movie' : 'tv'}/${num}`;
    const main = await req<TmdbMovieDetails & TmdbTvDetails>(ctx, path, {
      language: primary, append_to_response: append.join(','), include_image_language: primary === 'en' ? 'en,null' : `${primary},en,null`,
    });
    if (!main.ok) return failedResult({});
    const rec = mapDetails(main.json, kind, primary);
    let lang = primary;
    if ((wants('plot') && !rec.overview) || (wants('title') && !rec.title)) {
      for (const l of chain.slice(1)) {
        const r = await req<TmdbMovieDetails & TmdbTvDetails>(ctx, path, { language: l });
        if (!r.ok) break;
        const t = kind === 'movie' ? r.json.title : r.json.name;
        if (!rec.title && t) rec.title = t;
        if (!rec.overview && r.json.overview) { rec.overview = r.json.overview; lang = l; }
        if (rec.overview) break;
      }
    }
    rec.lang = lang;
    if (rec.imdb) { if (kinds.size >= 512) kinds.clear(); kinds.set(rec.imdb, kind); }
    return rec;
  }

  return { id: 'tmdb', apiVersion: 1, needsKey: true, languages: 'any', provides: PROVIDES, ids: ['tmdb'], lookup, fetch: fetchRecord };
}

export const tmdbDescriptor: MetaProviderDescriptor = {
  label: 'TMDB', needsKey: true, settings: [{ key: 'apiKey', kind: 'secret', label: 'TMDB API key (v3)', required: true }], secrets: ['apiKey'],
  attribution: TMDB_ATTRIBUTION,
};

/** Registry entry: the provider reads the key from `ctx.secrets.apiKey` (the app fills it from the secure store). */
export const tmdbEntry: MetaProviderEntry = {
  id: 'tmdb',
  descriptor: tmdbDescriptor,
  load: () => Promise.resolve(createTmdb()),
};
