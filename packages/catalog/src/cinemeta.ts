// Cinemeta: Stremio's public catalog. No key, English only. Titles keep their IMDb id; moviedb_id fills `tmdb`.
import { platform } from '@monktv/platform';
import { createGet, fail, interleave, notKept, type Provider } from './http';
import type { Episode, MediaType, Person, Row, Season, Title, TitleDetail } from './types';

/** The credit for Stremio's service: in Italian for Italian, else in English. */
const ATTRIBUTION = {
  en: 'Data from Cinemeta, a free community service run for Stremio, in English only.',
  it: 'Dati da Cinemeta, un servizio gratuito della comunità di Stremio, solo in inglese.',
};
const API = 'https://v3-cinemeta.strem.io/';
const PAGE = 50; // catalogs page with skip=50

interface Video {
  season?: number;
  episode?: number;
  number?: number;
  name?: string;
  title?: string;
  overview?: string;
  description?: string;
  released?: string;
  firstAired?: string;
  thumbnail?: string;
}
interface Meta {
  id?: string;
  imdb_id?: string;
  name?: string;
  year?: string | number;
  releaseInfo?: string;
  /** ISO date and time of the release (a day at 00:00 UTC). */
  released?: string;
  description?: string;
  runtime?: string;
  genres?: string[];
  genre?: string[];
  cast?: string[];
  director?: string[];
  imdbRating?: string | number;
  moviedb_id?: string | number;
  poster?: string;
  background?: string;
  logo?: string;
  videos?: Video[];
  trailerStreams?: { ytId?: string; title?: string }[];
}
interface Manifest {
  catalogs?: { type?: string; id?: string; genres?: string[]; extra?: { name?: string; options?: string[] }[] }[];
}

const isTitle = (t: Title | undefined): t is Title => !!t;
const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const TRAILERS_MAX = 3;
const imdbOf = (id: string): string | undefined => (/^imdb:(tt\d+)$/.exec(id) || [])[1];
const episodeOf = (v: Video): number | undefined => (typeof v.episode === 'number' ? v.episode : v.number);

function minutes(s: string | undefined): number | undefined {
  const h = /(\d+)\s*h/.exec(s || ''),
    m = /(\d+)\s*min/.exec(s || '');
  return (h ? Number(h[1]) * 60 : 0) + (m ? Number(m[1]) : 0) || undefined;
}

export function createCinemeta(language: string): Provider {
  const get = createGet('Cinemeta', API);
  const posterSize = platform.lowEnd ? 'small' : 'medium';
  // IMDb id → type seen in a list, so title() asks for the right meta first.
  const kinds = new Map<string, MediaType>();

  function toTitle(m: Meta, type: MediaType): Title | undefined {
    const imdb = m.imdb_id || m.id;
    if (!imdb || !/^tt\d+$/.test(imdb) || !m.name) return undefined;
    if (kinds.size > 2000) kinds.clear();
    kinds.set(imdb, type);
    const tmdb = Number(m.moviedb_id),
      year = /\d{4}/.exec(String(m.year || m.releaseInfo || '')),
      rating = parseFloat(String(m.imdbRating)),
      day = /^\d{4}-\d{2}-\d{2}/.exec(m.released || '');
    return {
      id: `imdb:${imdb}`,
      type,
      imdb,
      tmdb: tmdb > 0 ? tmdb : undefined,
      name: m.name,
      year: year ? Number(year[0]) : undefined,
      released: day ? day[0] : undefined,
      poster: m.poster && m.poster.replace(/\/poster\/(small|medium|large)\//, `/poster/${posterSize}/`),
      backdrop: m.background,
      overview: m.description || undefined,
      rating: rating > 0 ? rating : undefined,
      genres: m.genres || m.genre,
    };
  }

  async function list(path: string, type: MediaType, signal: AbortSignal): Promise<Title[]> {
    const r = await get<{ metas?: Meta[] }>(path, signal);
    return (r.metas || []).map((m) => toTitle(m, type)).filter(isTitle);
  }
  const catalog = (type: MediaType, id: string, extra: string[], page: number): string => {
    const parts = page > 1 ? extra.concat(`skip=${(page - 1) * PAGE}`) : extra;
    return `catalog/${type}/${id}${parts.length ? `/${parts.join('&')}` : ''}.json`;
  };
  const row = (id: string, title: string, type: MediaType, cat: string, extra: string[] = []): Row => ({
    id,
    title,
    load: (p, s) => list(catalog(type, cat, extra, p), type, s),
    cached: notKept,
  });
  const top10 = (id: string, title: string, type: MediaType): Row => ({
    id,
    title,
    style: 'top10',
    load: async (p, s) => (p > 1 ? [] : (await list(catalog(type, 'top', [], 1), type, s)).slice(0, 10)),
    cached: notKept,
  });
  const screen = (type: MediaType, name: string): Row[] => {
    const year = [`genre=${new Date().getFullYear()}`];
    return [
      row(`popular-${type}`, `Popular ${name}`, type, 'top'),
      top10(`top10-${type}`, `Top 10 ${name}`, type),
      row(`featured-${type}`, `Featured ${name}`, type, 'imdbRating'),
      row(`new-${type}`, `New ${name}`, type, 'year', year),
    ];
  };

  async function meta(type: MediaType, imdb: string, signal: AbortSignal): Promise<Meta | undefined> {
    type R = { meta?: Meta | null };
    const r = await get<R>(`meta/${type}/${imdb}.json`, signal).catch((e: { status?: number }): R | Promise<R> =>
      e.status === 404 ? {} : Promise.reject(e),
    );
    return r.meta && r.meta.name ? r.meta : undefined;
  }

  async function title(id: string, signal: AbortSignal): Promise<TitleDetail> {
    // A TMDB id cannot be looked up here without a name; callers keep the IMDb id for that.
    const imdb = imdbOf(id);
    // Series first when unsure: meta/series answers empty for a movie, but meta/movie answers a series with a bare
    // movie meta (no videos), which would hide every episode.
    const order: MediaType[] = kinds.get(imdb || '') === 'movie' ? ['movie', 'series'] : ['series', 'movie'];
    for (const type of imdb ? order : []) {
      const m = await meta(type, imdb as string, signal);
      const t = m && toTitle(m, type);
      if (!m || !t) continue;
      const counts: Record<number, number> = {};
      for (const v of m.videos || [])
        if (typeof v.season === 'number' && episodeOf(v) !== undefined) counts[v.season] = (counts[v.season] || 0) + 1;
      const all = Object.keys(counts)
        .map(Number)
        .sort((a, b) => a - b);
      const numbered = all.filter((n) => n > 0);
      // English YouTube trailers, as Cinemeta lists them.
      const trailers = (m.trailerStreams || [])
        .map((x) => x.ytId || '')
        .filter((k, i, a) => YT_ID.test(k) && a.indexOf(k) === i)
        .slice(0, TRAILERS_MAX);
      const seasons = (numbered.length ? numbered : all).map((n): Season => ({
        number: n,
        name: '',
        episodeCount: counts[n] as number,
      }));
      return {
        ...t,
        logo: m.logo,
        runtime: minutes(m.runtime),
        // The director first, as on TMDB.
        cast: ((m.director || []).filter((n) => !!n).slice(0, 1) as string[])
          .map((name): Person => ({ name, director: true }))
          .concat((m.cast || []).filter((n) => !!n).map((name) => ({ name }))),
        seasons: type === 'series' ? seasons : undefined,
        ...(trailers.length ? { trailers } : {}),
      };
    }
    throw fail(`Cinemeta: no title for ${id}`, 404);
  }

  return {
    // A Cinemeta title's rating is IMDb's.
    imdbRating: (t: Title) => Promise.resolve(t.rating),
    attribution: /^it([-_]|$)/i.test(language) ? ATTRIBUTION.it : ATTRIBUTION.en,
    ready: () => Promise.resolve(),
    rows(type) {
      if (type) return screen(type, type === 'movie' ? 'movies' : 'series');
      const m = screen('movie', 'movies'),
        s = screen('series', 'series');
      return [m[1], s[1], m[0], s[0], m[2], s[2], m[3], s[3]] as Row[];
    },
    async genreRows(type, signal) {
      const r = await get<Manifest>('manifest.json', signal);
      const c = (r.catalogs || []).find((x) => x.type === type && x.id === 'top');
      const g = c && c.extra && c.extra.find((e) => e.name === 'genre');
      return ((g && g.options) || (c && c.genres) || []).map((name) =>
        row(`genre-${type}-${name}`, name, type, 'top', [`genre=${encodeURIComponent(name)}`]),
      );
    },
    title,
    services: () => Promise.resolve([]),
    searchPeople: () => Promise.resolve([]),
    person: (id) => Promise.reject(fail(`Cinemeta: no person ${id}`, 404)),
    async episodes(id, season, signal) {
      const imdb = imdbOf(id);
      const m = imdb ? await meta('series', imdb, signal) : undefined;
      if (!m) throw fail(`Cinemeta: no series for ${id}`, 404);
      return (m.videos || [])
        .filter((v) => v.season === season && episodeOf(v) !== undefined)
        .map((v): Episode => {
          const date = v.released || v.firstAired;
          return {
            season,
            episode: episodeOf(v) as number,
            name: v.name || v.title || '',
            overview: v.overview || v.description || undefined,
            still: v.thumbnail,
            airDate: date ? date.slice(0, 10) : undefined,
          };
        })
        .sort((a, b) => a.episode - b.episode);
    },
    async search(query, signal, type) {
      const q = encodeURIComponent(query.trim());
      if (!q) return [];
      const one = (t: MediaType): Promise<Title[]> => list(`catalog/${t}/top/search=${q}.json`, t, signal);
      if (type) return one(type);
      const [m, s] = await Promise.all([one('movie'), one('series')]);
      return interleave(m, s);
    },
    // Cinemeta has no discover or list endpoints: no custom rows.
    customRow: () => undefined,
    supports: () => false,
    preview: () => Promise.reject(fail('Cinemeta: no custom rows', 501)),
    genres: () => Promise.resolve([]),
    providers: () => Promise.resolve([]),
    region: undefined,
  };
}
