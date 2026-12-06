// TMDB v3 and Cinemeta shaped JSON for a subset of the catalog's works. TMDB knows works with w % 10 != 9
// (movies) and s % 10 != 9 (series); Cinemeta knows w % 4 != 3. TMDB years differ by +1 for w % 17 == 0
// (the "year ±1" case); Italian overviews are empty for w % 6 == 0 (the language-chain fallback case).
// Public lists of movies (TMDB trending/now_playing/popular/top_rated) and series (trending/on_the_air/popular/top_rated),
// and Cinemeta's top/imdbRating of both: 20 rows per page (Cinemeta 50), library titles plus, on page 1, the OUTSIDE ones
// the library does not have (every 4th row) and one adult row (TMDB).
import { mix, SALT, token } from './prng.mjs';
import { plot, people } from './catalog.mjs';
import * as W from './words.mjs';

export const TMDB_KEY = 'tmdb-test-key';
const imdbMovie = (w) => `tt${String(1000000 + w).padStart(7, '0')}`;
const imdbSeries = (s) => `tt${String(5000000 + s).padStart(7, '0')}`;
const img = (h) => `/${token(h, 27)}.jpg`;

/** Public titles that are in no synthetic library. TMDB ids 900001…, IMDb ids tt9000001…. The Paper Lighthouse comes
 *  out next year (15 March), whenever the mock runs: a release still to come. */
export const OUTSIDE = [
  'Quartz Meridian',
  'The Paper Lighthouse',
  'Vela Nona',
  'Zephyr Protocol',
  'Kumquat Season',
].map((title, k) => ({
  title,
  year: k === 1 ? new Date().getUTCFullYear() + 1 : 2020 + k,
  tmdb: 900001 + k,
  imdb: `tt${9000001 + k}`,
  h: 77001 + k * 31,
}));
/** The same for series. TMDB ids 910001…, IMDb ids tt9100001…. */
export const OUTSIDE_SERIES = ['Marmalade Station', 'Quartz Harbour', 'The Ninth Orchard'].map((title, k) => ({
  title,
  year: 2021 + k,
  tmdb: 910001 + k,
  imdb: `tt${9100001 + k}`,
  h: 88001 + k * 31,
}));
const ADULT_ROW = {
  id: 900099,
  title: 'Adult Row',
  original_title: 'Adult Row',
  release_date: '2024-01-01',
  adult: true,
  vote_average: 5,
  vote_count: 10,
};
const ADULT_TV_ROW = {
  id: 910099,
  name: 'Adult Series Row',
  original_name: 'Adult Series Row',
  first_air_date: '2024-01-01',
  adult: true,
  vote_average: 5,
  vote_count: 10,
};
/** First work or series of each list, so the lists differ. */
const TMDB_LISTS = {
  'trending/movie/week': 0,
  'movie/now_playing': 40,
  'movie/popular': 80,
  'movie/top_rated': 120,
  'trending/movie/day': 10,
  'movie/upcoming': 160,
};
const TMDB_TV_LISTS = {
  'trending/tv/week': 0,
  'tv/on_the_air': 30,
  'tv/popular': 60,
  'tv/top_rated': 90,
  'trending/tv/day': 10,
  'tv/airing_today': 45,
};
/** Genre ids (TMDB's movie ids) for W.GENRES, in order. Discover lists start at a different work per genre. */
const GENRE_IDS = [18, 35, 28, 53, 12, 16, 878, 99];
const CINEMETA_LISTS = { top: 0, imdbRating: 60 };

/** `n` works (or series: `count` of them) from `from` that `known` accepts, with the `outsiders` as every 4th row of page 1. */
function listed(count, outsiders, from, page, n, known, work, outside) {
  const rows = [],
    extra = page === 1 ? outsiders.slice() : [];
  let w = from,
    skip = (page - 1) * n;
  while (rows.length < n && w < count) {
    if (extra.length && rows.length % 4 === 3) {
      rows.push(outside(extra.shift()));
      continue;
    }
    if (known(w) && skip-- <= 0) rows.push(work(w));
    w++;
  }
  return rows;
}

const movieRow = (id, title, year, h) => ({
  id,
  title,
  original_title: title,
  overview: plot(h, 30),
  release_date: `${year}-03-15`,
  poster_path: img(h),
  backdrop_path: img(h + 1),
  adult: false,
  popularity: 1 + (h % 50),
  vote_average: 6.5,
  vote_count: 100,
});
const workRow = (cat, w) => {
  const t = cat.titleOf(w);
  return movieRow(cat.tmdbOfWork(w), t.title, t.year + (w % 17 === 0 ? 1 : 0), mix(cat.seed, SALT.meta, w));
};
const outsideRow = (o) => movieRow(o.tmdb, o.title, o.year, o.h);
const tvRow = (id, name, year, h) => ({
  id,
  name,
  original_name: name,
  overview: plot(h, 30),
  first_air_date: `${year}-09-01`,
  poster_path: img(h),
  backdrop_path: img(h + 1),
  adult: false,
  popularity: 1 + (h % 50),
  vote_average: 7.5,
  vote_count: 100,
});
const seriesRow = (cat, s) => {
  const t = cat.seriesTitleOf(s);
  return tvRow(cat.tmdbOfSeries(s), t.title, t.year, mix(cat.seed, SALT.meta, s + 1e6));
};
const outsideTvRow = (o) => tvRow(o.tmdb, o.title, o.year, o.h);

function outsideRecord(o, language, append) {
  const it = lang(language) === 'it';
  const rec = {
    ...outsideRow(o),
    imdb_id: o.imdb,
    overview: `${it ? '' : 'EN '}${plot(o.h, 30)}`,
    runtime: 100,
    genres: [{ id: 18, name: W.GENRES[o.h % 8] }],
    status: 'Released',
  };
  addAppends(rec, append, o.h, o.imdb);
  return rec;
}

function outsideTvRecord(o, language, append) {
  const it = lang(language) === 'it';
  const rec = {
    ...outsideTvRow(o),
    overview: `${it ? '' : 'EN '}${plot(o.h, 30)}`,
    number_of_seasons: 2,
    number_of_episodes: 16,
    genres: [{ id: 18, name: W.GENRES[o.h % 8] }],
  };
  addAppends(rec, append, o.h, o.imdb);
  return rec;
}

const cineRow = (imdb, title, year, tmdb, h, type = 'movie') => ({
  id: imdb,
  imdb_id: imdb,
  type,
  name: title,
  year: String(year),
  releaseInfo: String(year),
  imdbRating: (1 + (h % 80) / 10).toFixed(1),
  moviedb_id: tmdb,
  description: `EN ${plot(h, 25)}`,
  poster: `https://images.metahub.space/poster/small/${imdb}/img`,
  background: `https://images.metahub.space/background/medium/${imdb}/img`,
});

function lang(language) {
  return String(language ?? 'en-US')
    .toLowerCase()
    .slice(0, 2);
}

function movieRecord(cat, w, language, append) {
  const t = cat.titleOf(w);
  const h = mix(cat.seed, SALT.meta, w);
  const year = t.year + (w % 17 === 0 ? 1 : 0);
  const it = lang(language) === 'it';
  const rec = {
    id: cat.tmdbOfWork(w),
    imdb_id: imdbMovie(w),
    title: t.title,
    original_title: t.title,
    original_language: 'it',
    overview: it ? (w % 6 === 0 ? '' : plot(h, 30)) : `EN ${plot(h, 30)}`,
    release_date: `${year}-03-15`,
    runtime: 80 + (h % 70),
    poster_path: img(h),
    backdrop_path: img(h + 1),
    vote_average: (h % 90) / 10,
    vote_count: h % 5000,
    genres: [{ id: 18, name: W.GENRES[h % 8] }],
    adult: false,
    popularity: (h % 1000) / 10,
    status: 'Released',
    tagline: '',
  };
  // The mock's one saga (collection 7101): works 0, 10, 20, 30 and 40.
  if (w % 10 === 0 && w <= 40) rec.belongs_to_collection = { id: 7101, name: 'Mock saga', poster_path: img(h + 3) };
  addAppends(rec, append, h, imdbMovie(w));
  addRelated(rec, append, w, cat.vod.works, (x) => workRow(cat, x));
  return rec;
}

function tvRecord(cat, s, language, append) {
  const t = cat.seriesTitleOf(s);
  const h = mix(cat.seed, SALT.meta, s + 1e6);
  const it = lang(language) === 'it';
  const n = cat.series.seasons[s];
  const rec = {
    id: cat.tmdbOfSeries(s),
    name: t.title,
    original_name: t.title,
    original_language: 'it',
    overview: it ? plot(h, 30) : `EN ${plot(h, 30)}`,
    first_air_date: `${t.year}-09-01`,
    poster_path: img(h),
    backdrop_path: img(h + 1),
    vote_average: (h % 90) / 10,
    vote_count: h % 3000,
    number_of_seasons: n,
    number_of_episodes: cat.series.epCount[s],
    genres: [{ id: 18, name: W.GENRES[h % 8] }],
    seasons: Array.from({ length: n }, (_, k) => ({
      season_number: k + 1,
      name: `Season ${k + 1}`,
      episode_count: Math.ceil(cat.series.epCount[s] / n),
      air_date: `${t.year + k}-09-01`,
      poster_path: img(h + 10 + k),
    })),
  };
  addAppends(rec, append, h, imdbSeries(s));
  addRelated(rec, append, s, cat.series.count, (x) => seriesRow(cat, x));
  return rec;
}

/** More like this: 8 recommendations (none for every 3rd title, as TMDB for little-known ones) and 6 similar titles,
 *  all of them titles TMDB knows. */
function addRelated(rec, append, n, count, row) {
  const set = new Set(String(append ?? '').split(','));
  const pick = (from, k) =>
    Array.from({ length: k }, (_, i) => (n + from + i * 7) % count)
      .filter((x) => x !== n && x % 10 !== 9)
      .map(row);
  if (set.has('recommendations')) rec.recommendations = { page: 1, results: n % 3 === 0 ? [] : pick(1, 8) };
  if (set.has('similar')) rec.similar = { page: 1, results: pick(2, 6) };
}

function addAppends(rec, append, h, imdb) {
  const set = new Set(
    String(append ?? '')
      .split(',')
      .filter(Boolean),
  );
  if (set.has('credits'))
    rec.credits = {
      cast: Array.from({ length: 6 }, (_, k) => {
        const id = 1000 + ((h + k) % 9000);
        return { id, name: personName(id), character: `Ruolo ${k + 1}`, order: k, profile_path: img(id) };
      }),
      crew: [{ id: 100 + (h % 900), name: personName(100 + (h % 900)), job: 'Director', department: 'Directing' }],
    };
  if (set.has('images'))
    rec.images = {
      logos: [{ file_path: `/${token(h + 30, 20)}.png`, iso_639_1: 'en', aspect_ratio: 3.2, width: 800, height: 250 }],
      backdrops: [{ file_path: img(h + 31), iso_639_1: null, width: 1920, height: 1080 }],
      posters: [],
    };
  if (set.has('external_ids'))
    rec.external_ids = { imdb_id: imdb, facebook_id: null, instagram_id: null, twitter_id: null };
  // TMDB's movie shape: titles in other languages ('' = none of its own) and alternative titles.
  if (set.has('translations') && rec.title)
    rec.translations = {
      translations: [
        {
          iso_639_1: 'it',
          iso_3166_1: 'IT',
          name: 'Italiano',
          english_name: 'Italian',
          data: { title: rec.title, overview: '', tagline: '', homepage: '', runtime: 0 },
        },
        {
          iso_639_1: 'en',
          iso_3166_1: 'US',
          name: 'English',
          english_name: 'English',
          data: { title: `English ${rec.title}`, overview: `EN ${plot(h, 30)}`, tagline: '', homepage: '', runtime: 0 },
        },
        {
          iso_639_1: 'fr',
          iso_3166_1: 'FR',
          name: 'Français',
          english_name: 'French',
          data: { title: '', overview: '', tagline: '', homepage: '', runtime: 0 },
        },
      ],
    };
  if (set.has('alternative_titles') && rec.title)
    rec.alternative_titles = { titles: [{ iso_3166_1: 'ES', title: `Otra ${rec.title}`, type: '' }] };
  // TMDB's TV shape: `name` in the translations, `results` for the alternative titles.
  if (set.has('translations') && rec.name)
    rec.translations = {
      translations: [
        {
          iso_639_1: 'it',
          iso_3166_1: 'IT',
          name: 'Italiano',
          english_name: 'Italian',
          data: { name: rec.name, overview: '', tagline: '', homepage: '' },
        },
        {
          iso_639_1: 'en',
          iso_3166_1: 'US',
          name: 'English',
          english_name: 'English',
          data: { name: `English ${rec.name}`, overview: `EN ${plot(h, 30)}`, tagline: '', homepage: '' },
        },
      ],
    };
  if (set.has('alternative_titles') && rec.name)
    rec.alternative_titles = { results: [{ iso_3166_1: 'ES', title: `Otra ${rec.name}`, type: '' }] };
  if (set.has('videos')) rec.videos = { results: videosOf(h) };
  if (set.has('watch/providers')) rec['watch/providers'] = { results: watchOf(h) };
}

const offer = (provider_id, provider_name, logo, display_priority) => ({
  provider_id,
  provider_name,
  logo_path: `/${logo}.jpg`,
  display_priority,
});
/** Where a title streams, by region, as TMDB relays JustWatch: in Italy three subscriptions (out of order), a free
 *  service, one with ads and a store; in the US two. Every 4th title only rents in Italy; every 4th + 1 streams nowhere. */
function watchOf(h) {
  if (h % 4 === 1) return {};
  const rent = { rent: [offer(2, 'Apple TV', 'appletv', 4)], buy: [offer(2, 'Apple TV', 'appletv', 4)] };
  if (h % 4 === 0) return { IT: rent };
  return {
    IT: {
      link: 'https://www.themoviedb.org/movie/0/watch?locale=IT',
      flatrate: [
        offer(337, 'Disney Plus', 'disney', 3),
        offer(8, 'Netflix', 'netflix', 1),
        offer(119, 'Amazon Prime Video', 'prime', 2),
      ],
      free: [offer(222, 'Rai Play', 'raiplay', 9)],
      ads: [offer(1796, 'Netflix basic with Ads', 'netflixads', 4)],
      ...rent,
    },
    US: { flatrate: [offer(15, 'Hulu', 'hulu', 6), offer(8, 'Netflix', 'netflix', 1)] },
  };
}

/** YouTube ids that look real and are not ('mk' + 9 characters). */
const ytId = (h, k) => `mk${token(h + 40 + k, 9)}`;
/** Three YouTube videos (an Italian trailer, an official English one, an English teaser) and a Vimeo one that must be
 *  ignored; every 7th title has none. */
function videosOf(h) {
  if (h % 7 === 0) return [];
  return [
    {
      key: ytId(h, 0),
      site: 'YouTube',
      type: 'Trailer',
      official: false,
      iso_639_1: 'it',
      published_at: '2024-01-02T00:00:00.000Z',
    },
    {
      key: ytId(h, 1),
      site: 'YouTube',
      type: 'Trailer',
      official: true,
      iso_639_1: 'en',
      published_at: '2024-01-01T00:00:00.000Z',
    },
    {
      key: ytId(h, 2),
      site: 'YouTube',
      type: 'Teaser',
      official: true,
      iso_639_1: 'en',
      published_at: '2023-12-01T00:00:00.000Z',
    },
    {
      key: '123456789',
      site: 'Vimeo',
      type: 'Trailer',
      official: true,
      iso_639_1: 'en',
      published_at: '2024-02-01T00:00:00.000Z',
    },
  ];
}
/** Cinemeta's trailers: the same English YouTube ids. */
const trailerStreams = (h) =>
  videosOf(h)
    .filter((v) => v.site === 'YouTube' && v.iso_639_1 === 'en')
    .map((v) => ({ ytId: v.key, title: 'Trailer' }));

/** Streaming services of a region, as TMDB lists them (best known there first by display_priorities). */
const PROVIDERS = [
  { provider_id: 8, provider_name: 'Netflix', logo_path: '/netflix.jpg', display_priorities: { IT: 2, US: 1 } },
  {
    provider_id: 119,
    provider_name: 'Amazon Prime Video',
    logo_path: '/prime.jpg',
    display_priorities: { IT: 1, US: 3 },
  },
  { provider_id: 337, provider_name: 'Disney Plus', logo_path: '/disney.jpg', display_priorities: { IT: 3, US: 2 } },
  // A store (rent or buy), not a service Home offers.
  { provider_id: 2, provider_name: 'Apple TV', logo_path: '/appletv.jpg', display_priorities: { IT: 4, US: 4 } },
  { provider_id: 350, provider_name: 'Apple TV Plus', logo_path: '/atvp.jpg', display_priorities: { IT: 5, US: 5 } },
  // Not in Italy.
  { provider_id: 15, provider_name: 'Hulu', logo_path: '/hulu.jpg', display_priorities: { US: 6 } },
];
/** The one public list the mock knows: 30 titles over 2 pages. */
const LIST_ID = 7001;
/** The other TMDB pages the mock knows (a row from a link): a collection, a person, a company, a network, a keyword. */
const PAGE_IDS = { collection: 7101, person: 7201, company: 7301, network: 7401, keyword: 7501 };
const PAGE_NAMES = {
  collection: 'Mock saga',
  person: 'Mock Person',
  company: 'Mock Studios',
  network: 'Mock Network',
  keyword: 'mock keyword',
};

/** A person's combined credits: 24 films and series (cast, then crew repeating 2 of them), and a talk show they
 *  appear in, the most popular of all. `at` moves every title (another person). */
function credits(cat, at = 0) {
  const cast = [];
  for (let k = 0; k < 18; k++)
    cast.push(
      k % 3 === 2
        ? { ...seriesRow(cat, (k * 2 + at) % cat.series.count), media_type: 'tv', character: 'Lead' }
        : { ...workRow(cat, (k * 11 + 3 + at) % cat.vod.works), media_type: 'movie', character: `Ruolo ${k + 1}` },
    );
  cast.push({ ...tvRow(990001, 'Late Night Mock', 2020, 7), genre_ids: [10767], popularity: 999, media_type: 'tv' });
  const crew = [cast[0], cast[1]].concat(
    Array.from({ length: 6 }, (_, k) => ({
      ...workRow(cat, (k * 13 + 250 + at) % cat.vod.works),
      media_type: 'movie',
      job: 'Director',
    })),
  );
  return { cast, crew };
}

/** The mock's people: a cast member's id gives their name. Ids 100…999 are directors, 1000…9999 actors. */
const personName = (id) => people(id * 7 + 3, 1)[0];
/** search/multi's people whose name has `query` (4 at most, by id): what each is known for (3 films; none for every
 *  5th id, as TMDB for some). */
function peopleNamed(cat, query) {
  const want = String(query ?? '')
    .toLowerCase()
    .trim();
  const out = [];
  if (want.length < 3) return out;
  for (let id = 1000; id < 10000 && out.length < 4; id++)
    if (personName(id).toLowerCase().includes(want))
      out.push({
        id,
        media_type: 'person',
        name: personName(id),
        popularity: (id % 50) + 1,
        profile_path: img(id),
        known_for_department: 'Acting',
        known_for:
          id % 5 === 0
            ? []
            : [0, 1, 2].map((k) => ({ ...workRow(cat, (id + k * 17) % cat.vod.works), media_type: 'movie' })),
      });
  return out;
}

/** A person's page as TMDB answers it. Every other person has no Italian biography (TMDB often has none): its
 *  translations carry the English one. */
function personRecord(cat, id, language, append) {
  const set = new Set(String(append ?? '').split(','));
  const it = lang(language) === 'it';
  const director = id < 1000;
  const en = `EN ${plot(id, 40)}`;
  const rec = {
    id,
    name: personName(id),
    biography: it ? (id % 2 ? plot(id, 40) : '') : en,
    birthday: `${1950 + (id % 40)}-0${1 + (id % 9)}-1${id % 10}`,
    deathday: null,
    place_of_birth: 'Roma, Lazio, Italia',
    profile_path: img(id),
    known_for_department: director ? 'Directing' : 'Acting',
  };
  if (set.has('combined_credits')) rec.combined_credits = credits(cat, id % 97);
  if (set.has('translations'))
    rec.translations = {
      translations: [
        { iso_639_1: 'en', iso_3166_1: 'US', data: { biography: en } },
        { iso_639_1: 'it', iso_3166_1: 'IT', data: { biography: id % 2 ? plot(id, 40) : '' } },
      ],
    };
  return rec;
}

/** MDBList's public '<list>/json' (path after '/mdblist/'): refs with TMDB ids, paged by limit and offset. The one list
 *  it knows, lists/mock/top-mock-titles, has 25 films and series; every 7th ref is an id TMDB does not have. */
export function mdblist(cat, path, q) {
  if (!/^lists\/mock\/top-mock-titles\/json$/.test(path))
    return { status: 404, text: '<!DOCTYPE html><title>Page Not Found</title>' };
  const refs = [];
  for (let k = 0; k < 25; k++)
    refs.push(
      k % 7 === 6
        ? { id: 999990 + k, rank: k + 1, title: `Gone ${k}`, mediatype: 'movie' }
        : k % 2
          ? { id: cat.tmdbOfSeries(k * 2), rank: k + 1, title: cat.seriesTitleOf(k * 2).title, mediatype: 'show' }
          : { id: cat.tmdbOfWork(k * 5 + 1), rank: k + 1, title: cat.titleOf(k * 5 + 1).title, mediatype: 'movie' },
    );
  const offset = Math.max(0, Number(q.get('offset')) || 0);
  const limit = Number(q.get('limit')) || refs.length;
  return { status: 200, json: refs.slice(offset, offset + limit) };
}

/** TMDB v3 route: path after '/3/', query. Returns {status, json}. */
export function tmdb(cat, path, q) {
  if (q.get('api_key') !== TMDB_KEY)
    return {
      status: 401,
      json: { status_code: 7, status_message: 'Invalid API key: You must be granted a valid key.', success: false },
    };
  const lng = q.get('language'),
    app = q.get('append_to_response');
  const nf = {
    status: 404,
    json: { status_code: 34, status_message: 'The resource you requested could not be found.', success: false },
  };
  let m;
  if (path === 'configuration')
    return {
      status: 200,
      json: {
        images: {
          secure_base_url: 'https://image.tmdb.org/t/p/',
          poster_sizes: ['w92', 'w154', 'w185', 'w342', 'w500', 'w780', 'original'],
          backdrop_sizes: ['w300', 'w780', 'w1280', 'original'],
          logo_sizes: ['w45', 'w92', 'w154', 'w185', 'w300', 'w500', 'original'],
        },
      },
    };
  if (path in TMDB_LISTS) {
    const page = Math.max(1, Number(q.get('page')) || 1);
    const results = listed(
      cat.vod.works,
      OUTSIDE,
      TMDB_LISTS[path],
      page,
      20,
      (w) => w % 10 !== 9,
      (w) => workRow(cat, w),
      outsideRow,
    );
    if (page === 1) results.push(ADULT_ROW);
    return { status: 200, json: { page, results, total_pages: 5, total_results: 100 } };
  }
  if (path in TMDB_TV_LISTS) {
    const page = Math.max(1, Number(q.get('page')) || 1);
    const results = listed(
      cat.series.count,
      OUTSIDE_SERIES,
      TMDB_TV_LISTS[path],
      page,
      20,
      (s) => s % 10 !== 9,
      (s) => seriesRow(cat, s),
      outsideTvRow,
    );
    if (page === 1) results.push(ADULT_TV_ROW);
    return { status: 200, json: { page, results, total_pages: 5, total_results: 100 } };
  }
  // Mixed lists carry media_type, as on TMDB: movies and series interleaved.
  if ((m = /^trending\/all\/(day|week)$/.exec(path))) {
    const page = Math.max(1, Number(q.get('page')) || 1);
    const mv = listed(
      cat.vod.works,
      OUTSIDE,
      20,
      page,
      10,
      (w) => w % 10 !== 9,
      (w) => workRow(cat, w),
      outsideRow,
    ).map((r) => ({ ...r, media_type: 'movie' }));
    const tv = listed(
      cat.series.count,
      OUTSIDE_SERIES,
      20,
      page,
      10,
      (s) => s % 10 !== 9,
      (s) => seriesRow(cat, s),
      outsideTvRow,
    ).map((r) => ({ ...r, media_type: 'tv' }));
    const results = [];
    for (let k = 0; k < Math.max(mv.length, tv.length); k++) {
      if (mv[k]) results.push(mv[k]);
      if (tv[k]) results.push(tv[k]);
    }
    return { status: 200, json: { page, results, total_pages: 5, total_results: 100 } };
  }
  if ((m = /^genre\/(movie|tv)\/list$/.exec(path)))
    return { status: 200, json: { genres: W.GENRES.map((name, k) => ({ id: GENRE_IDS[k], name })) } };
  if ((m = /^watch\/providers\/(movie|tv)$/.exec(path)))
    return {
      status: 200,
      json: { results: PROVIDERS.filter((p) => q.get('watch_region') in p.display_priorities) },
    };
  if ((m = /^list\/(\d+)$/.exec(path))) {
    if (Number(m[1]) !== LIST_ID) return nf;
    const page = Math.max(1, Number(q.get('page')) || 1);
    const items = [];
    for (let k = (page - 1) * 20; k < Math.min(30, page * 20); k++)
      items.push(
        k % 2 ? { ...seriesRow(cat, k * 3), media_type: 'tv' } : { ...workRow(cat, k * 5), media_type: 'movie' },
      );
    return {
      status: 200,
      json: { id: LIST_ID, name: 'Mock list', page, items, total_pages: 2, total_results: 30, item_count: 30 },
    };
  }
  if ((m = /^person\/(\d+)$/.exec(path)) && +m[1] >= 100 && +m[1] < 10000 && +m[1] !== PAGE_IDS.person)
    return { status: 200, json: personRecord(cat, Number(m[1]), lng, app) };
  if ((m = /^(collection|person|company|network|keyword)\/(\d+)$/.exec(path))) {
    if (Number(m[2]) !== PAGE_IDS[m[1]]) return nf;
    const json = { id: Number(m[2]), name: PAGE_NAMES[m[1]] };
    // A saga's films, not in release order.
    if (m[1] === 'collection')
      json.parts = [40, 10, 30, 20, 0].map((w) => ({ ...workRow(cat, w), release_date: `${2000 + w}-05-01` }));
    if (m[1] === 'person' && (app || '').split(',').indexOf('combined_credits') >= 0)
      json.combined_credits = credits(cat);
    return { status: 200, json };
  }
  if ((m = /^discover\/(movie|tv)$/.exec(path))) {
    const page = Math.max(1, Number(q.get('page')) || 1);
    // A company, a network or a keyword starts its titles elsewhere; so does each genre.
    const by = Number(
      q.get('with_companies') || q.get('with_networks') || q.get('with_keywords') || q.get('with_watch_providers') || 0,
    );
    const g = by ? 9 + (by % 7) : Math.max(0, GENRE_IDS.indexOf(Number(q.get('with_genres'))));
    const results =
      m[1] === 'movie'
        ? listed(
            cat.vod.works,
            [],
            7 * g,
            page,
            20,
            (w) => w % 10 !== 9,
            (w) => workRow(cat, w),
            outsideRow,
          )
        : listed(
            cat.series.count,
            [],
            3 * g,
            page,
            20,
            (s) => s % 10 !== 9,
            (s) => seriesRow(cat, s),
            outsideTvRow,
          );
    return { status: 200, json: { page, results, total_pages: 3, total_results: 60 } };
  }
  if (path === 'search/multi') {
    const mv = tmdb(cat, 'search/movie', q).json.results.map((r) => ({ ...r, media_type: 'movie' }));
    const tv = tmdb(cat, 'search/tv', q).json.results.map((r) => ({ ...r, media_type: 'tv' }));
    const results = mv
      .concat(tv)
      .slice(0, 20)
      .concat(peopleNamed(cat, q.get('query')));
    return { status: 200, json: { page: 1, results, total_pages: 1, total_results: results.length } };
  }
  if ((m = /^tv\/(\d+)$/.exec(path))) {
    const o = OUTSIDE_SERIES.find((x) => x.tmdb === Number(m[1]));
    if (o) return { status: 200, json: outsideTvRecord(o, lng, app) };
  }
  if ((m = /^movie\/(\d+)$/.exec(path))) {
    const o = OUTSIDE.find((x) => x.tmdb === Number(m[1]));
    if (o) return { status: 200, json: outsideRecord(o, lng, app) };
  }
  if ((m = /^movie\/(\d+)$/.exec(path))) {
    const w = cat.workOfTmdb(Number(m[1]));
    return w < 0 || w % 10 === 9 ? nf : { status: 200, json: movieRecord(cat, w, lng, app) };
  }
  if ((m = /^tv\/(\d+)$/.exec(path))) {
    const s = cat.seriesOfTmdb(Number(m[1]));
    return s < 0 || s % 10 === 9 ? nf : { status: 200, json: tvRecord(cat, s, lng, app) };
  }
  if ((m = /^tv\/(\d+)\/season\/(\d+)$/.exec(path))) {
    const s = cat.seriesOfTmdb(Number(m[1])),
      n = Number(m[2]);
    if (s < 0 || s % 10 === 9 || n < 1 || n > cat.series.seasons[s]) return nf;
    // English for en; Italian otherwise, except every 8th series, which TMDB has not translated: its episodes come
    // with a placeholder name ("Episodio 3") and no overview.
    const en = lang(lng) === 'en',
      untranslated = s % 8 === 2,
      t = cat.seriesTitleOf(s);
    const eps = [];
    for (let e = 0; e < cat.series.epCount[s]; e++) {
      const a = cat.episodeAt(s, e);
      const h = mix(cat.seed, SALT.meta, e + s * 4096 + 7);
      if (a.season === n)
        eps.push({
          episode_number: a.ep,
          season_number: n,
          name: en
            ? `Episode ${a.ep} of ${t.title}`
            : untranslated
              ? `Episodio ${a.ep}`
              : `Puntata ${a.ep} di ${t.title}`,
          overview: en ? `EN ${plot(h, 20)}` : untranslated ? '' : plot(h, 20),
          still_path: img(mix(cat.seed, SALT.meta, e + s * 4096)),
          // Aired (Continue watching offers a next episode only from its air date).
          air_date: `${t.year}-09-${String(Math.min(a.ep, 28)).padStart(2, '0')}`,
          runtime: 45,
        });
    }
    return { status: 200, json: { season_number: n, episodes: eps } };
  }
  if ((m = /^search\/(movie|tv)$/.exec(path))) {
    const query = (q.get('query') ?? '').toLowerCase().trim();
    const year = Number(q.get(m[1] === 'movie' ? 'year' : 'first_air_date_year') || 0);
    const results = [];
    if (query) {
      if (m[1] === 'movie') {
        const find = (hit) => {
          for (const o of OUTSIDE)
            if (hit(o.title.toLowerCase()) && (!year || year === o.year)) results.push(outsideRow(o));
          for (let w = 0; w < cat.vod.works && results.length < 20; w++) {
            if (w % 10 === 9) continue;
            const t = cat.titleOf(w);
            const ty = t.year + (w % 17 === 0 ? 1 : 0);
            if (hit(t.title.toLowerCase()) && (!year || year === ty)) results.push(workRow(cat, w));
          }
        };
        find((t) => t === query);
        // Part of a title: only without an exact hit and without a year, so title + year lookups stay exact.
        if (!results.length && !year) find((t) => t.includes(query));
      } else {
        const find = (hit) => {
          for (const o of OUTSIDE_SERIES)
            if (hit(o.title.toLowerCase()) && (!year || year === o.year)) results.push(outsideTvRow(o));
          for (let s = 0; s < cat.series.count && results.length < 20; s++) {
            if (s % 10 === 9) continue;
            const t = cat.seriesTitleOf(s);
            if (hit(t.title.toLowerCase()) && (!year || year === t.year)) results.push(seriesRow(cat, s));
          }
        };
        find((t) => t === query);
        if (!results.length && !year) find((t) => t.includes(query)); // as for movies
      }
    }
    return { status: 200, json: { page: 1, results, total_pages: 1, total_results: results.length } };
  }
  if ((m = /^find\/(tt\d+)$/.exec(path))) {
    const n = Number(m[1].slice(2));
    const out = { movie_results: [], tv_results: [], person_results: [] };
    const o = OUTSIDE.find((x) => x.imdb === m[1]);
    if (o) {
      out.movie_results.push(outsideRow(o));
      return { status: 200, json: out };
    }
    const os = OUTSIDE_SERIES.find((x) => x.imdb === m[1]);
    if (os) {
      out.tv_results.push(outsideTvRow(os));
      return { status: 200, json: out };
    }
    if (n >= 1000000 && n < 5000000) {
      const w = n - 1000000;
      if (w < cat.vod.works && w % 10 !== 9)
        out.movie_results.push({ id: cat.tmdbOfWork(w), title: cat.titleOf(w).title });
    }
    if (n >= 5000000) {
      const s = n - 5000000;
      if (s < cat.series.count && s % 10 !== 9)
        out.tv_results.push({ id: cat.tmdbOfSeries(s), name: cat.seriesTitleOf(s).title });
    }
    return { status: 200, json: out };
  }
  return nf;
}

/** Cinemeta route: path after '/cinemeta/'. */
export function cinemeta(cat, path) {
  let m;
  const nf = { status: 404, json: { err: 'not found' } };
  if ((m = /^catalog\/movie\/(top|imdbRating)(?:\/skip=(\d+))?\.json$/.exec(path))) {
    const page = Math.floor(Number(m[2] || 0) / 50) + 1;
    const metas = listed(
      cat.vod.works,
      OUTSIDE,
      CINEMETA_LISTS[m[1]],
      page,
      50,
      (w) => w % 4 !== 3,
      (w) => {
        const t = cat.titleOf(w);
        return cineRow(imdbMovie(w), t.title, t.year, cat.tmdbOfWork(w), mix(cat.seed, SALT.meta, w));
      },
      (o) => cineRow(o.imdb, o.title, o.year, o.tmdb, o.h),
    );
    return { status: 200, json: { metas } };
  }
  if ((m = /^catalog\/series\/(top|imdbRating)(?:\/skip=(\d+))?\.json$/.exec(path))) {
    const page = Math.floor(Number(m[2] || 0) / 50) + 1;
    const metas = listed(
      cat.series.count,
      OUTSIDE_SERIES,
      CINEMETA_LISTS[m[1]],
      page,
      50,
      (s) => s % 4 !== 3,
      (s) => {
        const t = cat.seriesTitleOf(s);
        return cineRow(
          imdbSeries(s),
          t.title,
          t.year,
          cat.tmdbOfSeries(s),
          mix(cat.seed, SALT.meta, s + 1e6),
          'series',
        );
      },
      (o) => cineRow(o.imdb, o.title, o.year, o.tmdb, o.h, 'series'),
    );
    return { status: 200, json: { metas } };
  }
  if ((m = /^meta\/(movie|series)\/(tt\d+)\.json$/.exec(path))) {
    const n = Number(m[2].slice(2));
    if (m[1] === 'movie') {
      const o = OUTSIDE.find((x) => x.imdb === m[2]);
      if (o) return { status: 200, json: { meta: cineRow(o.imdb, o.title, o.year, o.tmdb, o.h) } };
      const w = n - 1000000;
      if (w < 0 || w >= cat.vod.works || w % 4 === 3) return { status: 200, json: { meta: {} } };
      const t = cat.titleOf(w),
        h = mix(cat.seed, SALT.meta, w);
      return {
        status: 200,
        json: {
          meta: {
            id: m[2],
            imdb_id: m[2],
            type: 'movie',
            name: t.title,
            year: String(t.year),
            releaseInfo: String(t.year),
            imdbRating: ((h % 90) / 10).toFixed(1),
            cast: people(h, 4),
            director: [people(h + 9, 1)[0]],
            genres: [W.GENRES[h % 8]],
            moviedb_id: cat.tmdbOfWork(w),
            poster: `https://images.metahub.space/poster/medium/${m[2]}/img`,
            background: `https://images.metahub.space/background/medium/${m[2]}/img`,
            logo: `https://images.metahub.space/logo/medium/${m[2]}/img`,
            description: `EN ${plot(h, 25)}`,
            runtime: `${80 + (h % 70)} min`,
            trailerStreams: trailerStreams(h),
          },
        },
      };
    }
    const o = OUTSIDE_SERIES.find((x) => x.imdb === m[2]);
    if (o) return { status: 200, json: { meta: cineRow(o.imdb, o.title, o.year, o.tmdb, o.h, 'series') } };
    const s = n - 5000000;
    if (s < 0 || s >= cat.series.count || s % 4 === 3) return { status: 200, json: { meta: {} } };
    const t = cat.seriesTitleOf(s),
      h = mix(cat.seed, SALT.meta, s + 1e6);
    const videos = [];
    for (let e = 0; e < Math.min(cat.series.epCount[s], 400); e++) {
      const a = cat.episodeAt(s, e);
      videos.push({
        id: `${m[2]}:${a.season}:${a.ep}`,
        season: a.season,
        episode: a.ep,
        name: `Episode ${a.ep}`,
        released: `${t.year + a.season - 1}-09-${String(1 + (a.ep % 28)).padStart(2, '0')}T00:00:00.000Z`,
      });
    }
    return {
      status: 200,
      json: {
        meta: {
          id: m[2],
          imdb_id: m[2],
          type: 'series',
          name: t.title,
          year: `${t.year}-`,
          releaseInfo: `${t.year}-`,
          imdbRating: ((h % 90) / 10).toFixed(1),
          cast: people(h, 4),
          genres: [W.GENRES[h % 8]],
          moviedb_id: cat.tmdbOfSeries(s),
          logo: `https://images.metahub.space/logo/medium/${m[2]}/img`,
          poster: `https://images.metahub.space/poster/medium/${m[2]}/img`,
          trailerStreams: trailerStreams(h),
          videos,
        },
      },
    };
  }
  if ((m = /^catalog\/(movie|series)\/top\/search=([^/]+)\.json$/.exec(path))) {
    const query = decodeURIComponent(m[2]).toLowerCase().trim();
    const metas = [];
    if (m[1] === 'movie') {
      // As on the real service, search rows have no moviedb_id.
      for (const o of OUTSIDE)
        if (o.title.toLowerCase().includes(query)) {
          const { moviedb_id: _id, ...row } = cineRow(o.imdb, o.title, o.year, o.tmdb, o.h);
          metas.push(row);
        }
      for (let w = 0; w < cat.vod.works && metas.length < 10; w++) {
        if (w % 4 === 3) continue;
        const t = cat.titleOf(w);
        if (t.title.toLowerCase().includes(query))
          metas.push({
            id: imdbMovie(w),
            imdb_id: imdbMovie(w),
            type: 'movie',
            name: t.title,
            releaseInfo: String(t.year),
            poster: `https://images.metahub.space/poster/medium/${imdbMovie(w)}/img`,
          });
      }
    } else {
      for (const o of OUTSIDE_SERIES)
        if (o.title.toLowerCase().includes(query)) {
          const { moviedb_id: _id, ...row } = cineRow(o.imdb, o.title, o.year, o.tmdb, o.h, 'series');
          metas.push(row);
        }
      for (let s = 0; s < cat.series.count && metas.length < 10; s++) {
        if (s % 4 === 3) continue;
        const t = cat.seriesTitleOf(s);
        if (t.title.toLowerCase().includes(query))
          metas.push({
            id: imdbSeries(s),
            imdb_id: imdbSeries(s),
            type: 'series',
            name: t.title,
            releaseInfo: `${t.year}-`,
          });
      }
    }
    return { status: 200, json: { metas } };
  }
  return nf;
}

export { imdbMovie, imdbSeries };
