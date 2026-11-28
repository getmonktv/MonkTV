// TMDB v3 and Cinemeta shaped JSON for a subset of the catalog's works. TMDB knows works with w % 10 != 9
// (movies) and s % 10 != 9 (series); Cinemeta knows w % 4 != 3. TMDB years differ by +1 for w % 17 == 0
// (the "year ±1" case); Italian overviews are empty for w % 6 == 0 (the language-chain fallback case).
import { mix, SALT, token } from './prng.mjs';
import { plot, people } from './catalog.mjs';
import * as W from './words.mjs';

export const TMDB_KEY = 'tmdb-test-key';
const imdbMovie = (w) => `tt${String(1000000 + w).padStart(7, '0')}`;
const imdbSeries = (s) => `tt${String(5000000 + s).padStart(7, '0')}`;
const img = (h) => `/${token(h, 27)}.jpg`;

function lang(language) { return String(language ?? 'en-US').toLowerCase().slice(0, 2); }

function movieRecord(cat, w, language, append) {
  const t = cat.titleOf(w);
  const h = mix(cat.seed, SALT.meta, w);
  const year = t.year + (w % 17 === 0 ? 1 : 0);
  const it = lang(language) === 'it';
  const rec = {
    id: cat.tmdbOfWork(w), imdb_id: imdbMovie(w), title: t.title, original_title: t.title, original_language: 'it',
    overview: it ? (w % 6 === 0 ? '' : plot(h, 30)) : `EN ${plot(h, 30)}`, release_date: `${year}-03-15`, runtime: 80 + (h % 70),
    poster_path: img(h), backdrop_path: img(h + 1), vote_average: (h % 90) / 10, vote_count: h % 5000, genres: [{ id: 18, name: W.GENRES[h % 8] }],
    adult: false, popularity: (h % 1000) / 10, status: 'Released', tagline: '',
  };
  addAppends(rec, append, h, imdbMovie(w));
  return rec;
}

function tvRecord(cat, s, language, append) {
  const t = cat.seriesTitleOf(s);
  const h = mix(cat.seed, SALT.meta, s + 1e6);
  const it = lang(language) === 'it';
  const n = cat.series.seasons[s];
  const rec = {
    id: cat.tmdbOfSeries(s), name: t.title, original_name: t.title, original_language: 'it', overview: it ? plot(h, 30) : `EN ${plot(h, 30)}`,
    first_air_date: `${t.year}-09-01`, poster_path: img(h), backdrop_path: img(h + 1), vote_average: (h % 90) / 10, vote_count: h % 3000,
    number_of_seasons: n, number_of_episodes: cat.series.epCount[s], genres: [{ id: 18, name: W.GENRES[h % 8] }],
    seasons: Array.from({ length: n }, (_, k) => ({ season_number: k + 1, name: `Season ${k + 1}`, episode_count: Math.ceil(cat.series.epCount[s] / n), air_date: `${t.year + k}-09-01`, poster_path: img(h + 10 + k) })),
  };
  addAppends(rec, append, h, imdbSeries(s));
  return rec;
}

function addAppends(rec, append, h, imdb) {
  const set = new Set(String(append ?? '').split(',').filter(Boolean));
  if (set.has('credits')) rec.credits = { cast: people(h, 6).map((name, k) => ({ id: 1000 + ((h + k) % 9000), name, character: `Ruolo ${k + 1}`, order: k, profile_path: img(h + 20 + k) })), crew: [{ id: 99, name: people(h + 9, 1)[0], job: 'Director', department: 'Directing' }] };
  if (set.has('images')) rec.images = { logos: [{ file_path: `/${token(h + 30, 20)}.png`, iso_639_1: 'en', aspect_ratio: 3.2, width: 800, height: 250 }], backdrops: [{ file_path: img(h + 31), iso_639_1: null, width: 1920, height: 1080 }], posters: [] };
  if (set.has('external_ids')) rec.external_ids = { imdb_id: imdb, facebook_id: null, instagram_id: null, twitter_id: null };
  if (set.has('videos')) rec.videos = { results: h % 3 ? [{ key: token(h + 40, 11), site: 'YouTube', type: 'Trailer', iso_639_1: 'it', name: 'Trailer' }] : [] };
}

/** TMDB v3 route: path after '/3/', query. Returns {status, json}. */
export function tmdb(cat, path, q) {
  if (q.get('api_key') !== TMDB_KEY) return { status: 401, json: { status_code: 7, status_message: 'Invalid API key: You must be granted a valid key.', success: false } };
  const lng = q.get('language'), app = q.get('append_to_response');
  const nf = { status: 404, json: { status_code: 34, status_message: 'The resource you requested could not be found.', success: false } };
  let m;
  if (path === 'configuration') return { status: 200, json: { images: { secure_base_url: 'https://image.tmdb.org/t/p/', poster_sizes: ['w92', 'w154', 'w185', 'w342', 'w500', 'w780', 'original'], backdrop_sizes: ['w300', 'w780', 'w1280', 'original'], logo_sizes: ['w45', 'w92', 'w154', 'w185', 'w300', 'w500', 'original'] } } };
  if ((m = /^movie\/(\d+)$/.exec(path))) { const w = cat.workOfTmdb(Number(m[1])); return w < 0 || w % 10 === 9 ? nf : { status: 200, json: movieRecord(cat, w, lng, app) }; }
  if ((m = /^tv\/(\d+)$/.exec(path))) { const s = cat.seriesOfTmdb(Number(m[1])); return s < 0 || s % 10 === 9 ? nf : { status: 200, json: tvRecord(cat, s, lng, app) }; }
  if ((m = /^tv\/(\d+)\/season\/(\d+)$/.exec(path))) {
    const s = cat.seriesOfTmdb(Number(m[1])), n = Number(m[2]);
    if (s < 0 || s % 10 === 9 || n < 1 || n > cat.series.seasons[s]) return nf;
    const eps = [];
    for (let e = 0; e < cat.series.epCount[s]; e++) { const a = cat.episodeAt(s, e); if (a.season === n) eps.push({ episode_number: a.ep, season_number: n, name: `Episode ${a.ep}`, overview: '', still_path: img(mix(cat.seed, SALT.meta, e + s * 4096)), runtime: 45 }); }
    return { status: 200, json: { season_number: n, episodes: eps } };
  }
  if ((m = /^search\/(movie|tv)$/.exec(path))) {
    const query = (q.get('query') ?? '').toLowerCase().trim();
    const year = Number(q.get(m[1] === 'movie' ? 'year' : 'first_air_date_year') || 0);
    const results = [];
    if (query) {
      if (m[1] === 'movie') {
        for (let w = 0; w < cat.vod.works && results.length < 20; w++) {
          if (w % 10 === 9) continue;
          const t = cat.titleOf(w);
          const ty = t.year + (w % 17 === 0 ? 1 : 0);
          if (t.title.toLowerCase() === query && (!year || year === ty)) results.push({ id: cat.tmdbOfWork(w), title: t.title, original_title: t.title, release_date: `${ty}-03-15`, poster_path: img(mix(cat.seed, SALT.meta, w)), popularity: 1 + (w % 50), vote_average: 6.5 });
        }
      } else {
        for (let s = 0; s < cat.series.count && results.length < 20; s++) {
          if (s % 10 === 9) continue;
          const t = cat.seriesTitleOf(s);
          if (t.title.toLowerCase() === query && (!year || year === t.year)) results.push({ id: cat.tmdbOfSeries(s), name: t.title, original_name: t.title, first_air_date: `${t.year}-09-01`, poster_path: img(mix(cat.seed, SALT.meta, s + 1e6)), popularity: 1 + (s % 50) });
        }
      }
    }
    return { status: 200, json: { page: 1, results, total_pages: 1, total_results: results.length } };
  }
  if ((m = /^find\/(tt\d+)$/.exec(path))) {
    const n = Number(m[1].slice(2));
    const out = { movie_results: [], tv_results: [], person_results: [] };
    if (n >= 1000000 && n < 5000000) { const w = n - 1000000; if (w < cat.vod.works && w % 10 !== 9) out.movie_results.push({ id: cat.tmdbOfWork(w), title: cat.titleOf(w).title }); }
    if (n >= 5000000) { const s = n - 5000000; if (s < cat.series.count && s % 10 !== 9) out.tv_results.push({ id: cat.tmdbOfSeries(s), name: cat.seriesTitleOf(s).title }); }
    return { status: 200, json: out };
  }
  return nf;
}

/** Cinemeta route: path after '/cinemeta/'. */
export function cinemeta(cat, path) {
  let m;
  const nf = { status: 404, json: { err: 'not found' } };
  if ((m = /^meta\/(movie|series)\/(tt\d+)\.json$/.exec(path))) {
    const n = Number(m[2].slice(2));
    if (m[1] === 'movie') {
      const w = n - 1000000;
      if (w < 0 || w >= cat.vod.works || w % 4 === 3) return { status: 200, json: { meta: {} } };
      const t = cat.titleOf(w), h = mix(cat.seed, SALT.meta, w);
      return { status: 200, json: { meta: { id: m[2], imdb_id: m[2], type: 'movie', name: t.title, year: String(t.year), releaseInfo: String(t.year), imdbRating: ((h % 90) / 10).toFixed(1),
        cast: people(h, 4), director: [people(h + 9, 1)[0]], genres: [W.GENRES[h % 8]], moviedb_id: cat.tmdbOfWork(w),
        poster: `https://images.metahub.space/poster/medium/${m[2]}/img`, background: `https://images.metahub.space/background/medium/${m[2]}/img`, logo: `https://images.metahub.space/logo/medium/${m[2]}/img`,
        description: `EN ${plot(h, 25)}`, runtime: `${80 + (h % 70)} min` } } };
    }
    const s = n - 5000000;
    if (s < 0 || s >= cat.series.count || s % 4 === 3) return { status: 200, json: { meta: {} } };
    const t = cat.seriesTitleOf(s), h = mix(cat.seed, SALT.meta, s + 1e6);
    const videos = [];
    for (let e = 0; e < Math.min(cat.series.epCount[s], 400); e++) { const a = cat.episodeAt(s, e); videos.push({ id: `${m[2]}:${a.season}:${a.ep}`, season: a.season, episode: a.ep, name: `Episode ${a.ep}`, released: `${t.year + a.season - 1}-09-${String(1 + (a.ep % 28)).padStart(2, '0')}T00:00:00.000Z` }); }
    return { status: 200, json: { meta: { id: m[2], imdb_id: m[2], type: 'series', name: t.title, year: `${t.year}-`, releaseInfo: `${t.year}-`, imdbRating: ((h % 90) / 10).toFixed(1), cast: people(h, 4),
      genres: [W.GENRES[h % 8]], moviedb_id: cat.tmdbOfSeries(s), logo: `https://images.metahub.space/logo/medium/${m[2]}/img`, poster: `https://images.metahub.space/poster/medium/${m[2]}/img`, videos } } };
  }
  if ((m = /^catalog\/(movie|series)\/top\/search=([^/]+)\.json$/.exec(path))) {
    const query = decodeURIComponent(m[2]).toLowerCase().trim();
    const metas = [];
    if (m[1] === 'movie') {
      for (let w = 0; w < cat.vod.works && metas.length < 10; w++) { if (w % 4 === 3) continue; const t = cat.titleOf(w); if (t.title.toLowerCase().includes(query)) metas.push({ id: imdbMovie(w), imdb_id: imdbMovie(w), type: 'movie', name: t.title, releaseInfo: String(t.year), poster: `https://images.metahub.space/poster/medium/${imdbMovie(w)}/img` }); }
    } else {
      for (let s = 0; s < cat.series.count && metas.length < 10; s++) { if (s % 4 === 3) continue; const t = cat.seriesTitleOf(s); if (t.title.toLowerCase().includes(query)) metas.push({ id: imdbSeries(s), imdb_id: imdbSeries(s), type: 'series', name: t.title, releaseInfo: `${t.year}-` }); }
    }
    return { status: 200, json: { metas } };
  }
  return nf;
}

export { imdbMovie, imdbSeries };
