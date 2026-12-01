// @monktv/meta-tmdb: TMDB v3 MetaProvider over plain GETs with the user's key (DESIGN §4.1, §4.3, §4.4).
// No bundled key. `api_key` is a query parameter and no header is sent, so web/TV requests stay simple (no preflight).
// Every request goes through MetaContext.http (the app's HttpRouter) behind a priority dispatcher (immediate 2 /
// deferred 1 / background 1, one retry after a 429, when the router allows it). Failures are non-fatal: `[]` / `{}`
// marked with failedResult.
// The TMDB typings package is a root devDependency for type tests only and is never imported here.
import { createPriorityDispatcher, failedResult, parseMetaId, scoreMatch, tmdbId } from '@monktv/meta-core';
import type {
  ContentCard, ContentListId, ContentLists, ImageRef, MetaContent, MetaContext, MetaField, MetaId, MetaMatch, MetaProvider, MetaQuery, MetaRecord, PriorityDispatcher,
} from '@monktv/meta-core';
import type { TmdbFindResult, TmdbImage, TmdbMovieDetails, TmdbMovieResult, TmdbSearch, TmdbTvDetails, TmdbTvResult } from './wire';

export type * from './wire';

export const TMDB_BASE_URL = 'https://api.themoviedb.org/3';

export interface TmdbOptions {
  /** v3 API key. Omitted: `ctx.secrets.apiKey` is used per call. */
  apiKey?: string;
  baseUrl?: string;
  /** Shared dispatcher; default: a private one with lanes immediate 2 / deferred 1 / background 1. */
  dispatcher?: PriorityDispatcher;
  timeoutMs?: number;
}

type TmdbRow = TmdbMovieResult & TmdbTvResult;
type Params = Record<string, string | number | undefined>;

const PROVIDES: readonly MetaField[] = ['title', 'plot', 'cast', 'images', 'logo', 'ratings.tmdb', 'trailer', 'genres'];
const MAX_BYTES = 2 * 1024 * 1024;
const CAST_MAX = 20;
const SEARCH_MAX = 10;

/** Documented list endpoints ('$' = movie or tv; trending of the week and of the day). "now" is in cinemas, or on the air for TV. */
const LISTS: Partial<Record<ContentListId, string>> = {
  trending: 'trending/$/week', today: 'trending/$/day', now: '$/now_playing', popular: '$/popular', top: '$/top_rated',
};
/** Where release dates are read (they differ by country). */
const REGIONS: Readonly<Record<string, string>> = { it: 'IT', en: 'US' };
const ANIME = 210024, ANIMATION = 16, DRAMA = 18;
const DAY_MS = 86_400_000;
/** The lists that are a /discover query. */
function discover(id: ContentListId, kind: 'movie' | 'series', lang: string, now: number): Params | undefined {
  const day = (n: number): string => new Date(now + n * DAY_MS).toISOString().slice(0, 10);
  const region = REGIONS[lang] || 'US', sort_by = 'popularity.desc';
  if (kind === 'movie') {
    // Release types: 2 = cinema (limited), 3 = cinema, 4 = digital.
    if (id === 'digital') return { region, with_release_type: 4, 'release_date.gte': day(-60), 'release_date.lte': day(0), sort_by };
    if (id === 'upcoming') return { region, with_release_type: '2|3', 'release_date.gte': day(1), 'release_date.lte': day(120), sort_by };
    return undefined;
  }
  // As ARVIO's anime row: aired in the last 18 months, with a few votes.
  if (id === 'anime') return { with_genres: ANIMATION, with_keywords: ANIME, 'air_date.gte': day(-540), 'vote_count.gte': 10, sort_by };
  if (id === 'kdrama') return { with_genres: DRAMA, with_origin_country: 'KR', 'first_air_date.gte': day(-365), sort_by };
  return undefined;
}
const TMDB_LISTS: ContentLists = {
  movie: ['trending', 'today', 'now', 'popular', 'top', 'digital', 'upcoming'], series: ['trending', 'today', 'now', 'popular', 'top', 'anime', 'kdrama'],
};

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

// Movies have title, original_title and release_date; TV shows have name, original_name and first_air_date instead.
const titleOf = (j: TmdbRow): string | undefined => j.title || j.name;
const originalOf = (j: TmdbRow): string | undefined => j.original_title || j.original_name;
const rowYear = (j: TmdbRow): number | undefined => yearOf(j.release_date || j.first_air_date);

/** Fields that details and list rows share. */
function common(j: TmdbRow, kind: 'movie' | 'series') {
  const r: Pick<MetaRecord, 'id' | 'tmdb' | 'title' | 'overview' | 'year' | 'poster' | 'backdrop'> = { id: tmdbId(kind, j.id), tmdb: j.id };
  const title = titleOf(j), y = rowYear(j);
  if (title) r.title = title;
  if (j.overview) r.overview = j.overview;
  if (y) r.year = y;
  const poster = img(j.poster_path), backdrop = img(j.backdrop_path);
  if (poster) r.poster = poster;
  if (backdrop) r.backdrop = backdrop;
  return r;
}
const ratingOf = (j: TmdbRow): number | undefined => (j.vote_count ? j.vote_average : undefined);

/** A list or search row; undefined for adult rows and rows without an id or a title. */
function cardOf(j: TmdbRow, kind: 'movie' | 'series'): ContentCard | undefined {
  const r = common(j, kind);
  if (j.adult || !(j.id > 0) || !r.title) return undefined;
  const c = Object.assign(r, { kind }) as ContentCard;
  const orig = originalOf(j), rating = ratingOf(j);
  if (orig) c.originalTitle = orig;
  if (rating !== undefined) c.rating = rating;
  return c;
}

/** Every known title once: localized, original, translated and alternative ones. */
function titlesOf(j: TmdbMovieDetails & TmdbTvDetails): string[] {
  const out = [titleOf(j), originalOf(j)];
  for (const t of (j.translations && j.translations.translations) || []) out.push(t.data && (t.data.title || t.data.name));
  const alt = j.alternative_titles;
  for (const t of (alt && (alt.titles || alt.results)) || []) out.push(t.title);
  return Array.from(new Set(out.map((t) => (t || '').trim()).filter(Boolean)));
}

function pickLogo(logos: readonly TmdbImage[] | undefined, primary: string): ImageRef | undefined {
  if (!logos || !logos.length) return undefined;
  const by = (l: string | null): TmdbImage | undefined => logos.find((x) => (x.iso_639_1 || null) === l && !!x.file_path);
  return img((by(primary) || by('en') || by(null) || logos[0] as TmdbImage).file_path);
}

function mapDetails(j: TmdbMovieDetails & TmdbTvDetails, kind: 'movie' | 'series', primary: string): Partial<MetaRecord> {
  const r: Partial<MetaRecord> = common(j, kind);
  const rt = j.runtime || (j.episode_run_time && j.episode_run_time[0]);
  if (rt) r.runtimeMin = rt;
  if (j.number_of_seasons) r.seasons = j.number_of_seasons;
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
  const logo = pickLogo(j.images && j.images.logos, primary);
  if (logo) r.logo = logo;
  const rating = ratingOf(j);
  if (rating !== undefined) r.ratings = { tmdb: rating };
  const vids = (j.videos && j.videos.results || []).filter((v) => v.site === 'YouTube' && !!v.key);
  const trailer = vids.find((v) => v.type === 'Trailer' && v.iso_639_1 === primary) || vids.find((v) => v.type === 'Trailer') || vids.find((v) => v.type === 'Teaser');
  if (trailer) r.trailerYt = trailer.key as string;
  const imdb = (j.external_ids && j.external_ids.imdb_id) || j.imdb_id;
  if (imdb) r.imdb = imdb;
  const titles = titlesOf(j);
  if (titles.length) r.titles = titles;
  return r;
}

export function createTmdb(o: TmdbOptions = {}): MetaProvider {
  const dispatcher = o.dispatcher || createPriorityDispatcher({ lanes: { immediate: 2, deferred: 1, background: 1 } });
  const kinds = new Map<string, 'movie' | 'series'>();

  /** The JSON answer, or undefined on any failure. */
  async function req<T>(ctx: MetaContext, path: string, params: Params): Promise<T | undefined> {
    const key = o.apiKey || (ctx.secrets && ctx.secrets.apiKey);
    if (!key) return undefined;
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
      if (res.status < 200 || res.status >= 300 || !res.json || typeof res.json !== 'object') return undefined;
      return res.json as T;
    } catch (_e) {
      return undefined;
    }
  }

  function search(ctx: MetaContext, kind: 'movie' | 'series', query: string, year?: number): Promise<TmdbSearch<TmdbRow> | undefined> {
    const movie = kind === 'movie';
    const p: Params = { query, include_adult: 'false', language: languageChain(ctx.lang)[0] };
    p[movie ? 'year' : 'first_air_date_year'] = year;
    return req(ctx, movie ? 'search/movie' : 'search/tv', p);
  }

  async function lookup(q: MetaQuery, ctx: MetaContext): Promise<MetaMatch[]> {
    const movie = q.kind === 'movie';
    if (q.ids.tmdb) return [{ id: tmdbId(q.kind, q.ids.tmdb), score: 100, via: 'provider-id' }];
    if (q.ids.imdb) {
      const r = await req<TmdbFindResult>(ctx, `find/${encodeURIComponent(q.ids.imdb)}`, { external_source: 'imdb_id' });
      if (!r) return failedResult([]);
      const hit = ((movie ? r.movie_results : r.tv_results) || [])[0];
      if (hit) return [{ id: tmdbId(q.kind, hit.id), score: 100, via: 'external-id' }];
    }
    if (!q.title.title) return [];
    const year = q.year || q.title.year;
    let r = await search(ctx, q.kind, q.title.title, year);
    // TMDB's year filter is exact; one retry without it lets the ±1 year case score (+8) instead of vanishing.
    if (r && year && !(r.results && r.results.length)) r = await search(ctx, q.kind, q.title.title);
    if (!r) return failedResult([]);
    const out: MetaMatch[] = [];
    for (const c of (r.results || []).slice(0, SEARCH_MAX)) {
      if (typeof c.id !== 'number') continue;
      const y = rowYear(c);
      let score = 0;
      for (const n of [titleOf(c), originalOf(c)]) if (n) score = Math.max(score, scoreMatch(y ? { title: n, year: y } : { title: n }, q));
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
      if (!r) return failedResult({});
      const m = r.movie_results && r.movie_results[0], t = r.tv_results && r.tv_results[0];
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
    if (wants('title')) append.push('translations', 'alternative_titles');
    const path = `${kind === 'movie' ? 'movie' : 'tv'}/${num}`;
    const main = await req<TmdbMovieDetails & TmdbTvDetails>(ctx, path, {
      language: primary, append_to_response: append.join(','), include_image_language: primary === 'en' ? 'en,null' : `${primary},en,null`,
    });
    if (!main) return failedResult({});
    const rec = mapDetails(main, kind, primary);
    let lang = primary;
    if ((wants('plot') && !rec.overview) || (wants('title') && !rec.title)) {
      for (const l of chain.slice(1)) {
        const r = await req<TmdbMovieDetails & TmdbTvDetails>(ctx, path, { language: l });
        if (!r) break;
        const t = titleOf(r);
        if (!rec.title && t) rec.title = t;
        if (!rec.overview && r.overview) { rec.overview = r.overview; lang = l; }
        if (rec.overview) break;
      }
    }
    rec.lang = lang;
    if (rec.imdb) { if (kinds.size >= 512) kinds.clear(); kinds.set(rec.imdb, kind); }
    return rec;
  }

  const cards = (kind: 'movie' | 'series', answer: Promise<TmdbSearch<TmdbRow> | undefined>): Promise<ContentCard[]> => answer.then((r) => (
    r ? (r.results || []).map((x) => cardOf(x, kind)).filter((c): c is ContentCard => !!c) : failedResult([])));
  const content: MetaContent = {
    lists: TMDB_LISTS,
    async list(kind, id, page, ctx) {
      const path = LISTS[id], movie = kind === 'movie', lang = languageChain(ctx.lang)[0] as string;
      const query = discover(id, kind, lang, Date.now());
      if (query) {
        return cards(kind, req(ctx, movie ? 'discover/movie' : 'discover/tv',
          Object.assign({ include_adult: 'false', language: lang, page: page > 1 ? page : undefined }, query)));
      }
      // Only the search endpoints document include_adult: list rows marked adult are dropped by cardOf.
      return path ? cards(kind, req(ctx, !movie && id === 'now' ? 'tv/on_the_air' : path.replace('$', movie ? 'movie' : 'tv'),
        { language: lang, page: page > 1 ? page : undefined })) : [];
    },
    async byTmdb(kind, tmdb, ctx) {
      const r = await req<TmdbRow>(ctx, `${kind === 'movie' ? 'movie' : 'tv'}/${tmdb}`, { language: languageChain(ctx.lang)[0] });
      if (!r) return failedResult([]);
      const c = cardOf(r, kind);
      return c ? [c] : [];
    },
    search: async (kind, q, ctx) => (q.trim() ? cards(kind, search(ctx, kind, q.trim())) : []),
  };

  return { id: 'tmdb', apiVersion: 1, needsKey: true, languages: 'any', provides: PROVIDES, ids: ['tmdb'], lookup, fetch: fetchRecord, content };
}

// The registry entry and descriptor live in ./descriptor (pure, lazy load()); re-exported for the root entry.
export { TMDB_ATTRIBUTION, tmdbDescriptor, tmdbEntry } from './descriptor';
