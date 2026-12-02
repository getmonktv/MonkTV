// TMDB v3. The key travels as the api_key query parameter, never a header, so web and TV requests stay simple
// (no CORS preflight).
import { platform } from '@monktv/platform';
import { createGet, fail, interleave, notKept } from './http';
import type { Catalog, Episode, MediaType, Row, Season, Title, TitleDetail } from './types';

/** TMDB's terms ask for this notice; in Italian for Italian, else in English. */
const ATTRIBUTION = {
  en: 'This product uses the TMDB API but is not endorsed or certified by TMDB.',
  it: "Questo prodotto usa l'API di TMDB ma non è approvato né certificato da TMDB.",
};
const API = 'https://api.themoviedb.org/3/';
const IMG = 'https://image.tmdb.org/t/p/';
const MAX_PAGE = 500; // TMDB answers 400 above it
const CAST_MAX = 20;

type Kind = 'movie' | 'tv';
type Path = string | null | undefined;

interface Item {
  id: number;
  media_type?: string;
  adult?: boolean;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  release_date?: string;
  first_air_date?: string;
  poster_path?: Path;
  backdrop_path?: Path;
  overview?: string;
  vote_average?: number;
  vote_count?: number;
  genre_ids?: number[];
  genres?: { id: number; name?: string }[];
}
interface Page {
  results?: Item[];
  total_pages?: number;
}
interface Detail extends Item {
  imdb_id?: string | null;
  runtime?: number | null;
  episode_run_time?: number[];
  last_episode_to_air?: { runtime?: number | null } | null;
  external_ids?: { imdb_id?: string | null };
  credits?: { cast?: { name?: string; character?: string; profile_path?: Path }[] };
  similar?: Page;
  images?: { logos?: { file_path?: string; iso_639_1?: string | null }[] };
  translations?: {
    translations?: {
      iso_639_1?: string;
      iso_3166_1?: string;
      data?: { title?: string; name?: string; overview?: string };
    }[];
  };
  release_dates?: { results?: { iso_3166_1?: string; release_dates?: { certification?: string }[] }[] };
  content_ratings?: { results?: { iso_3166_1?: string; rating?: string }[] };
  seasons?: { season_number: number; name?: string; episode_count?: number; poster_path?: Path }[];
}
interface SeasonDetail {
  episodes?: {
    episode_number: number;
    name?: string;
    overview?: string;
    still_path?: Path;
    air_date?: string;
    runtime?: number | null;
  }[];
}
interface Find {
  movie_results?: Item[];
  tv_results?: Item[];
}

const typeOf = (k: Kind): MediaType => (k === 'movie' ? 'movie' : 'series');
const kindOf = (t: MediaType): Kind => (t === 'movie' ? 'movie' : 'tv');
const isTitle = (t: Title | undefined): t is Title => !!t;

export function createTmdb(key: string, language: string): Catalog {
  const get = createGet('TMDB', API, `api_key=${encodeURIComponent(key)}`);
  // BCP 47 may carry a script or a numeric region ('zh-Hant-TW', 'es-419'); TMDB takes only ISO 639-1 + ISO 3166-1.
  const parts = language.split(/[-_]/);
  const lang = (parts[0] || 'en').toLowerCase();
  const cc = parts.slice(1).filter((x) => /^[A-Za-z]{2}$/.test(x))[0];
  const country = cc ? cc.toUpperCase() : lang === 'zh' && /-hant/i.test(language) ? 'TW' : '';
  const lp = `language=${country ? `${lang}-${country}` : lang}`;
  const region = country ? `&region=${country}` : '';
  const small = platform.lowEnd;
  const size = {
    poster: small ? 'w185' : 'w342',
    backdrop: small ? 'w780' : 'w1280',
    logo: small ? 'w300' : 'w500',
    still: 'w300',
    profile: 'w185',
  };
  const img = (p: Path, s: string): string | undefined => (p ? IMG + s + p : undefined);

  function toTitle(r: Item, fallback: MediaType | undefined, genres: Record<number, string>): Title | undefined {
    // Mixed lists (trending/all, search/multi) carry media_type, and also return people.
    const type = r.media_type
      ? r.media_type === 'movie' || r.media_type === 'tv'
        ? typeOf(r.media_type)
        : undefined
      : fallback;
    const name = r.title || r.name;
    if (!type || r.adult || !(r.id > 0) || !name) return undefined;
    const orig = r.original_title || r.original_name;
    const year = /^\d{4}/.exec(r.release_date || r.first_air_date || '');
    const g = r.genres ? r.genres.map((x) => x.name) : (r.genre_ids || []).map((id) => genres[id]);
    return {
      id: `tmdb:${kindOf(type)}:${r.id}`,
      type,
      tmdb: r.id,
      name,
      originalName: orig && orig !== name ? orig : undefined,
      year: year ? Number(year[0]) : undefined,
      poster: img(r.poster_path, size.poster),
      backdrop: img(r.backdrop_path, size.backdrop),
      overview: r.overview || undefined,
      rating: r.vote_count ? r.vote_average : undefined,
      genres: g.filter((x): x is string => !!x),
    };
  }

  /** Movie and TV genre names by id (TMDB shares the ids), once known. A page asks for both lists beside its own
   *  request, once, in the background: a page never waits for them, and titles mapped before they arrive have no genre
   *  names (the title page's detail has its own). A failed list is asked again by the next page. */
  type G = { id: number; name?: string };
  let genres: Record<number, string> | undefined;
  let asking = false;
  function askGenres(): void {
    if (genres || asking) return;
    asking = true;
    // A public list for everyone: never cancelled with a screen.
    const signal = new AbortController().signal;
    const one = (k: Kind) => get<{ genres?: G[] }>(`genre/${k}/list?${lp}`, signal).then((r) => r.genres || []);
    Promise.all([one('movie'), one('tv')]).then(
      ([a, b]) => {
        const out: Record<number, string> = {};
        for (const g of a.concat(b)) if (g.name) out[g.id] = g.name;
        genres = out;
      },
      () => {
        asking = false;
      },
    );
  }

  async function page(
    path: string,
    params: string,
    p: number,
    signal: AbortSignal,
    type?: MediaType,
  ): Promise<Title[]> {
    if (p > MAX_PAGE) return [];
    askGenres();
    const r = await get<Page>(`${path}?${lp}&page=${p}${params}`, signal);
    if (r.total_pages !== undefined && p > r.total_pages) return [];
    return (r.results || []).map((x) => toTitle(x, type, genres || {})).filter(isTitle);
  }

  const row = (id: string, title: string, path: string, type?: MediaType, params = ''): Row => ({
    id,
    title,
    load: (p, s) => page(path, params, p, s, type),
    cached: notKept,
  });
  const top10 = (id: string, title: string, type: MediaType): Row => ({
    id,
    title,
    style: 'top10',
    load: async (p, s) => (p > 1 ? [] : (await page(`trending/${kindOf(type)}/day`, '', 1, s, type)).slice(0, 10)),
    cached: notKept,
  });

  async function resolve(id: string, signal: AbortSignal): Promise<[Kind, number]> {
    const t = /^tmdb:(movie|tv):(\d+)$/.exec(id);
    if (t) return [t[1] as Kind, Number(t[2])];
    const i = /^imdb:(tt\d+)$/.exec(id);
    if (i) {
      const r = await get<Find>(`find/${i[1]}?external_source=imdb_id`, signal);
      const m = (r.movie_results || [])[0],
        tv = (r.tv_results || [])[0];
      if (m) return ['movie', m.id];
      if (tv) return ['tv', tv.id];
    }
    throw fail(`TMDB: no title for ${id}`, 404);
  }

  async function title(id: string, signal: AbortSignal): Promise<TitleDetail> {
    const [kind, n] = await resolve(id, signal);
    const type = typeOf(kind);
    const d = await get<Detail>(
      `${kind}/${n}?${lp}&append_to_response=external_ids,credits,similar,images,translations,` +
        `${kind === 'movie' ? 'release_dates' : 'content_ratings'}&include_image_language=${lang},en,null`,
      signal,
    );
    const t = toTitle(d, type, {});
    if (!t) throw fail(`TMDB: no title for ${id}`, 404);
    const tr = (d.translations && d.translations.translations) || [];
    const ens = tr.filter((x) => x.iso_639_1 === 'en' && x.data);
    const en = ens.find((x) => x.iso_3166_1 === 'US') || ens[0];
    const enData = (en && en.data) || {};
    const enName = enData.title || enData.name;
    const logos = (d.images && d.images.logos) || [];
    const logo = [lang, 'en', null]
      .map((l) => logos.find((x) => (x.iso_639_1 || null) === l && x.file_path))
      .filter((x) => !!x)[0];
    const seasons: Season[] = (d.seasons || [])
      .filter((s) => s.episode_count)
      .map((s) => ({
        number: s.season_number,
        name: s.name || `Season ${s.season_number}`,
        episodeCount: s.episode_count as number,
        poster: img(s.poster_path, size.poster),
      }));
    const numbered = seasons.filter((s) => s.number > 0);
    return {
      ...t,
      overview: t.overview || enData.overview || undefined,
      imdb: (d.external_ids && d.external_ids.imdb_id) || d.imdb_id || undefined,
      logo: logo ? img(logo.file_path, size.logo) : undefined,
      aka: [enName, d.original_title || d.original_name].filter(
        (x, i, a): x is string => !!x && x !== t.name && a.indexOf(x) === i,
      ),
      runtime:
        d.runtime ||
        (d.episode_run_time || [])[0] ||
        (d.last_episode_to_air && d.last_episode_to_air.runtime) ||
        undefined,
      certification: certification(d, country),
      seasons: kind === 'tv' ? (numbered.length ? numbered : seasons) : undefined,
      cast: ((d.credits && d.credits.cast) || [])
        .slice(0, CAST_MAX)
        .filter((c) => c.name)
        .map((c) => ({
          name: c.name as string,
          role: c.character || undefined,
          photo: img(c.profile_path, size.profile),
        })),
      similar: ((d.similar && d.similar.results) || []).map((x) => toTitle(x, type, {})).filter(isTitle),
    };
  }

  return {
    attribution: lang === 'it' ? ATTRIBUTION.it : ATTRIBUTION.en,
    ready: () => Promise.resolve(),
    rows(type) {
      if (type === 'movie')
        return [
          row('trending-movie', 'Trending movies', 'trending/movie/week', 'movie'),
          top10('top10-movie', 'Top 10 movies today', 'movie'),
          row('popular-movie', 'Popular movies', 'movie/popular', 'movie', region),
          row('top-rated-movie', 'Top rated movies', 'movie/top_rated', 'movie', region),
          row('now-playing', 'Now playing', 'movie/now_playing', 'movie', region),
          row('upcoming', 'Upcoming', 'movie/upcoming', 'movie', region),
        ];
      if (type === 'series')
        return [
          row('trending-series', 'Trending series', 'trending/tv/week', 'series'),
          top10('top10-series', 'Top 10 series today', 'series'),
          row('popular-series', 'Popular series', 'tv/popular', 'series'),
          row('top-rated-series', 'Top rated series', 'tv/top_rated', 'series'),
          row('on-the-air', 'On the air', 'tv/on_the_air', 'series'),
          row('airing-today', 'Airing today', 'tv/airing_today', 'series'),
        ];
      return [
        row('trending', 'Trending today', 'trending/all/day'),
        top10('top10-movie', 'Top 10 movies today', 'movie'),
        top10('top10-series', 'Top 10 series today', 'series'),
        row('popular-movie', 'Popular movies', 'movie/popular', 'movie', region),
        row('popular-series', 'Popular series', 'tv/popular', 'series'),
        {
          id: 'top-rated',
          title: 'Top rated',
          load: async (p, s) => {
            const [m, tv] = await Promise.all([
              page('movie/top_rated', region, p, s, 'movie'),
              page('tv/top_rated', '', p, s, 'series'),
            ]);
            return interleave(m, tv);
          },
          cached: notKept,
        },
        row('now-playing', 'Now playing', 'movie/now_playing', 'movie', region),
        row('on-the-air', 'On the air', 'tv/on_the_air', 'series'),
        row('upcoming', 'Upcoming', 'movie/upcoming', 'movie', region),
      ];
    },
    async genreRows(type, signal) {
      const k = kindOf(type);
      const r = await get<{ genres?: { id: number; name?: string }[] }>(`genre/${k}/list?${lp}`, signal);
      return (r.genres || [])
        .filter((g) => g.name)
        .map((g) =>
          row(
            `genre-${k}-${g.id}`,
            g.name as string,
            `discover/${k}`,
            type,
            `&with_genres=${g.id}&sort_by=popularity.desc&include_adult=false&vote_count.gte=50`,
          ),
        );
    },
    title,
    async episodes(id, season, signal) {
      const [kind, n] = await resolve(id, signal);
      if (kind !== 'tv') return [];
      const r = await get<SeasonDetail>(`tv/${n}/season/${season}?${lp}`, signal);
      return (r.episodes || []).map((e): Episode => ({
        season,
        episode: e.episode_number,
        name: e.name || '',
        overview: e.overview || undefined,
        still: img(e.still_path, size.still),
        airDate: e.air_date || undefined,
        runtime: e.runtime || undefined,
      }));
    },
    async search(query, signal) {
      const q = query.trim();
      if (!q) return [];
      askGenres();
      const r = await get<Page>(`search/multi?query=${encodeURIComponent(q)}&include_adult=false&${lp}&page=1`, signal);
      return (r.results || []).map((x) => toTitle(x, undefined, genres || {})).filter(isTitle);
    },
  };
}

/** The rating for the UI country, else the US one. */
function certification(d: Detail, country: string): string | undefined {
  for (const c of country && country !== 'US' ? [country, 'US'] : ['US']) {
    const rd = ((d.release_dates && d.release_dates.results) || []).filter((x) => x.iso_3166_1 === c)[0];
    const fromMovie = rd && (rd.release_dates || []).map((x) => x.certification).filter((x) => !!x)[0];
    const cr = ((d.content_ratings && d.content_ratings.results) || []).filter((x) => x.iso_3166_1 === c)[0];
    const found = fromMovie || (cr && cr.rating);
    if (found) return found;
  }
  return undefined;
}
