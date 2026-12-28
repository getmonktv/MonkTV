// TMDB v3. The key travels as the api_key query parameter, never a header, so web and TV requests stay simple
// (no CORS preflight).
import { platform } from '@monktv/platform';
import { createGet, fail, interleave, isTitle, rowOf, top10, trailerIds, type Provider } from './http';
import type {
  Credit,
  Episode,
  MediaType,
  Option,
  Person,
  PersonDetail,
  Row,
  RowDef,
  Season,
  Title,
  TitleDetail,
} from './types';

/** Provider logos a title page shows at most. */
const STREAMS_MAX = 4;
const API = 'https://api.themoviedb.org/3/';
const MDBLIST = 'https://mdblist.com/';
const IMG = 'https://image.tmdb.org/t/p/';
const MDB_PAGE = 20; // refs per MDBList page (its limit/offset)
const PROVIDERS_MAX = 30;
const MAX_PAGE = 500; // TMDB answers 400 above it
const CAST_MAX = 20;
const SLICE = 20; // titles per page of a TMDB page that comes in one answer (a collection, a person)
/** The discover filter of a TMDB page that has no list of its own. */
const DISCOVER = {
  company: 'with_companies',
  network: 'with_networks',
  keyword: 'with_keywords',
  genre: 'with_genres',
} as const;
/** TMDB's Talk and News genres: a person's appearances, not their work. */
const APPEARANCES = [10767, 10763];
const KNOWN_FOR_MAX = 20;
/** People a search shows. */
const PEOPLE_MAX = 3;
/** Home's Services row, in the order it prefers them. A service may be filed under another TMDB provider id in some
 *  regions, so each lists every id it is known by, the usual one first. The names are MonkTV's short ones, shown in
 *  place of TMDB's longer names ("Amazon Prime Video"). */
const SERVICES: readonly { name: string; ids: readonly number[] }[] = [
  { name: 'Netflix', ids: [8] },
  { name: 'Disney+', ids: [337] },
  { name: 'Apple TV+', ids: [350] },
  { name: 'Prime Video', ids: [9, 119] },
  { name: 'HBO Max', ids: [1899, 384] },
  { name: 'Hulu', ids: [15] },
  { name: 'Paramount+', ids: [2303, 2616, 531] },
  { name: 'Peacock', ids: [386, 387] },
  { name: 'Starz', ids: [43] },
  { name: 'Shudder', ids: [99] },
  { name: 'MGM+', ids: [34] },
  { name: 'Discovery+', ids: [520] },
  { name: 'Crunchyroll', ids: [283] },
];
/** The country of a BCP 47 tag ('it-IT' → 'IT'), if it names one. */
const regionOf = (tag: string | undefined): string | undefined => {
  const cc = String(tag || '')
    .split(/[-_]/)
    .slice(1)
    .filter((x) => /^[A-Za-z]{2}$/.test(x))[0];
  return cc ? cc.toUpperCase() : undefined;
};
/** A person's credits without their appearances (talk shows, news). */
const worksOf = (r: { combined_credits?: { cast?: Item[]; crew?: Item[] } }): { cast: Item[]; crew: Item[] } => {
  const c = r.combined_credits || {};
  const work = (x: Item): boolean => !(x.genre_ids || []).some((g) => APPEARANCES.indexOf(g) >= 0);
  return { cast: (c.cast || []).filter(work), crew: (c.crew || []).filter(work) };
};

type Kind = 'movie' | 'tv';
type TmdbDef = Extract<RowDef, { kind: 'tmdb' }>;
type Path = string | null | undefined;
type Logos = { file_path?: string; iso_639_1?: string | null }[];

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
  popularity?: number;
  genre_ids?: number[];
  genres?: { id: number; name?: string }[];
  /** search/multi's people: what they are known for. */
  known_for?: Item[];
  /** A person's credit: as whom, or which job. */
  character?: string;
  job?: string;
}
interface Page {
  results?: Item[];
  total_pages?: number;
}
export interface Video {
  key?: string;
  site?: string;
  type?: string;
  official?: boolean;
  iso_639_1?: string | null;
  published_at?: string;
}
interface Detail extends Item {
  original_language?: string;
  imdb_id?: string | null;
  runtime?: number | null;
  episode_run_time?: number[];
  last_episode_to_air?: { runtime?: number | null } | null;
  external_ids?: { imdb_id?: string | null };
  credits?: {
    cast?: { id?: number; name?: string; character?: string; profile_path?: Path }[];
    crew?: { id?: number; name?: string; job?: string; profile_path?: Path }[];
  };
  recommendations?: Page;
  similar?: Page;
  images?: { logos?: Logos };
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
  videos?: { results?: Video[] };
  belongs_to_collection?: { id?: number; name?: string } | null;
  'watch/providers'?: { results?: Record<string, Partial<Record<'flatrate' | 'free' | 'ads', WatchOffer[]>>> };
}
interface WatchOffer {
  provider_id: number;
  provider_name?: string;
  logo_path?: Path;
  display_priority?: number;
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
interface List {
  name?: string;
  items?: Item[];
  total_pages?: number;
}
interface Collection {
  name?: string;
  parts?: Item[];
}
interface TmdbPerson {
  id?: number;
  name?: string;
  biography?: string;
  birthday?: string | null;
  deathday?: string | null;
  place_of_birth?: string | null;
  profile_path?: Path;
  known_for_department?: string;
  /** 1 female, 2 male, 0 and 3 otherwise. */
  gender?: number;
  combined_credits?: { cast?: Item[]; crew?: Item[] };
  translations?: { translations?: { iso_639_1?: string; iso_3166_1?: string; data?: { biography?: string } }[] };
}
/** A streaming service as TMDB lists it for a region. */
interface WatchProvider {
  provider_id: number;
  provider_name?: string;
  logo_path?: Path;
  /** Rank by country code: the lower, the better known there. */
  display_priorities?: Record<string, number>;
}
interface MdbRef {
  id?: number;
  mediatype?: string;
}

const cmp = (a: number[], b: number[]): number => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return (a[i] as number) - (b[i] as number);
  return 0;
};
/** YouTube trailers best first: language (the app's, English, other), Trailer before Teaser, official first, newest. */
export function pickTrailers(videos: readonly Video[], lang: string): string[] {
  const rank = (v: Video): number[] => [
    v.iso_639_1 === lang ? 0 : v.iso_639_1 === 'en' ? 1 : 2,
    v.type === 'Trailer' ? 0 : 1,
    v.official ? 0 : 1,
  ];
  return trailerIds(
    videos
      .filter((v) => v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser'))
      .sort((a, b) => cmp(rank(a), rank(b)) || (b.published_at || '').localeCompare(a.published_at || ''))
      .map((v) => v.key || ''),
  );
}

/** TMDB's animation genre and its "anime" keyword: what tells anime from western animation. */
const ANIMATION = 16;
const ANIME_KEYWORD = 210024;
const dayBefore = (today: string, days: number): string =>
  new Date(Date.parse(`${today}T00:00:00Z`) - days * 86400000).toISOString().slice(0, 10);

/** The filters of a discover row, as TMDB's query (`today`: YYYY-MM-DD, the newest titles end there). */
export function discoverQuery(def: Extract<RowDef, { kind: 'discover' }>, today: string): string {
  const movie = def.type === 'movie';
  const date = movie ? 'primary_release_date' : 'first_air_date';
  const q: string[] = [];
  const ids = def.genres && def.genres.length ? def.genres : def.genre ? [def.genre] : [];
  // Anime: animation is a floor, not a choice (a comma even when any genre will do).
  let genres = ids.join(def.anyGenre ? '|' : ',');
  if (def.anime && !movie && ids.indexOf(ANIMATION) < 0) genres = genres ? `${ANIMATION},${genres}` : `${ANIMATION}`;
  if (genres) q.push(`with_genres=${encodeURIComponent(genres)}`);
  if (def.anime && !movie) q.push(`with_keywords=${ANIME_KEYWORD}`);
  if (def.language) q.push(`with_original_language=${encodeURIComponent(def.language)}`);
  if (def.provider)
    q.push(`with_watch_providers=${def.provider.id}`, `watch_region=${encodeURIComponent(def.provider.region)}`);
  if (def.cert && movie)
    q.push(
      `certification_country=${encodeURIComponent(def.cert.country)}`,
      `certification.lte=${encodeURIComponent(def.cert.max)}`,
    );
  if (def.year) q.push(`${movie ? 'primary_release_year' : 'first_air_date_year'}=${def.year}`);
  else {
    let lte = def.years && def.years.to ? `${def.years.to}-12-31` : undefined;
    if ((def.sort === 'newest' || def.released || def.days) && (!lte || today < lte)) lte = today;
    const gte = def.years && def.years.from ? `${def.years.from}-01-01` : def.days ? dayBefore(today, def.days) : '';
    if (gte) q.push(`${date}.gte=${gte}`);
    if (lte) q.push(`${date}.lte=${lte}`);
  }
  if (def.rating) q.push(`vote_average.gte=${def.rating}`);
  if (def.maxRating) q.push(`vote_average.lte=${def.maxRating}`);
  const floor = (n: number): string => `vote_count.gte=${def.votes ?? n}`;
  if (def.sort === 'popular') q.push('sort_by=popularity.desc', floor(20));
  else if (def.sort === 'rated') q.push('sort_by=vote_average.desc', floor(movie ? 300 : 150));
  // The oldest titles people know, not a reel nobody rated.
  else if (def.sort === 'oldest') q.push(`sort_by=${date}.asc`, floor(50));
  else q.push(`sort_by=${date}.desc`, floor(5));
  return q.join('&');
}
const today = (): string => new Date().toISOString().slice(0, 10);
/** A name TMDB made up for an untranslated episode: one word and the episode's own number ("Episodio 5"). */
const placeholder = (name: string, n: number): boolean => !name || new RegExp(`^\\S+ ${n}$`).test(name.trim());

const typeOf = (k: Kind): MediaType => (k === 'movie' ? 'movie' : 'series');
const kindOf = (t: MediaType): Kind => (t === 'movie' ? 'movie' : 'tv');

export function createTmdb(key: string, language: string): Provider {
  const get = createGet('TMDB', API, `api_key=${encodeURIComponent(key)}`);
  const mdb = createGet('MDBList', MDBLIST);
  // IMDb scores: Cinemeta's meta by IMDb id (no key).
  const cine = createGet('Cinemeta', 'https://v3-cinemeta.strem.io/');
  // BCP 47 may carry a script or a numeric region ('zh-Hant-TW', 'es-419'); TMDB takes only ISO 639-1 + ISO 3166-1.
  const lang = (language.split(/[-_]/)[0] || 'en').toLowerCase();
  const country = regionOf(language) || (lang === 'zh' && /-hant/i.test(language) ? 'TW' : '');
  // Titles' language. The app's Portuguese is Brazil's: TMDB answers a bare 'pt' with Portugal's.
  const dialect = country || (lang === 'pt' ? 'BR' : '');
  const lp = `language=${dialect ? `${lang}-${dialect}` : lang}`;
  const region = country ? `&region=${country}` : '';
  // Where streaming services are looked up: the language's country, else the device's, else the US (TMDB needs one).
  const watch = country || regionOf(platform.locale) || 'US';
  // The streaming services TMDB knows in the region, for films or series.
  const providerList = async (k: Kind, signal: AbortSignal): Promise<WatchProvider[]> => {
    const r = await get<{ results?: WatchProvider[] }>(`watch/providers/${k}?${lp}&watch_region=${watch}`, signal);
    return r.results || [];
  };
  // Best known in the region first, unranked last. Ties keep the order given: older TV engines do not sort stably.
  const byRank = <T>(items: readonly T[], providerOf: (item: T) => WatchProvider): T[] =>
    items
      .map((item, i) => ({ item, i, rank: providerOf(item).display_priorities?.[watch] ?? Infinity }))
      .sort((a, b) => (a.rank === b.rank ? a.i - b.i : a.rank - b.rank))
      .map(({ item }) => item);
  const providerLogo = (p: { logo_path?: Path }, size: string): { logo?: string } =>
    p.logo_path ? { logo: IMG + size + p.logo_path } : {};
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
    const date = r.release_date || r.first_air_date || '';
    const year = /^\d{4}/.exec(date),
      day = /^\d{4}-\d{2}-\d{2}/.exec(date);
    const g = r.genres ? r.genres.map((x) => x.name) : (r.genre_ids || []).map((id) => genres[id]);
    return {
      id: `tmdb:${kindOf(type)}:${r.id}`,
      type,
      tmdb: r.id,
      name,
      originalName: orig && orig !== name ? orig : undefined,
      year: year ? Number(year[0]) : undefined,
      released: day ? day[0] : undefined,
      poster: img(r.poster_path, size.poster),
      backdrop: img(r.backdrop_path, size.backdrop),
      overview: r.overview || undefined,
      rating: r.vote_count ? r.vote_average : undefined,
      genres: g.filter((x): x is string => !!x),
    };
  }

  /** The titles among `items` (people and adult titles left out), mapped with the genre names known so far. */
  const titlesOf = (items: Item[] | undefined, type?: MediaType, names = genres || {}): Title[] =>
    (items || []).map((x) => toTitle(x, type, names)).filter(isTitle);

  /** Movie and TV genre names by id (TMDB shares the ids), once known. A page asks for both lists beside its own
   *  request, once, in the background: a page never waits for them, and titles mapped before they arrive have no genre
   *  names (the title page's detail has its own). A failed list is asked again by the next page. */
  type G = { id: number; name?: string };
  const genreList = (k: Kind, signal: AbortSignal): Promise<G[]> =>
    get<{ genres?: G[] }>(`genre/${k}/list?${lp}`, signal).then((r) => r.genres || []);
  let genres: Record<number, string> | undefined;
  let asking = false;
  function askGenres(): void {
    if (genres || asking) return;
    asking = true;
    // A public list for everyone: never cancelled with a screen.
    const signal = new AbortController().signal;
    Promise.all([genreList('movie', signal), genreList('tv', signal)]).then(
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
    return titlesOf(r.results, type);
  }

  const row = (id: string, title: string, path: string, type?: MediaType, params = '', style?: Row['style']): Row =>
    rowOf(id, title, (p, s) => page(path, params, p, s, type), style);
  const top = (id: string, title: string, type: MediaType): Row =>
    top10(id, title, (s) => page(`trending/${kindOf(type)}/day`, '', 1, s, type));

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

  /** A title's logo: in the app's language, else English, else one without text language. */
  const pickLogo = (logos: Logos): string | undefined => {
    const l = [lang, 'en', null]
      .map((k) => logos.find((x) => (x.iso_639_1 || null) === k && x.file_path))
      .filter((x) => !!x)[0];
    return l ? img(l.file_path, size.logo) : undefined;
  };
  const imageLangs = `include_image_language=${lang},en,null`;

  async function logo(id: string, signal: AbortSignal): Promise<string | undefined> {
    const [kind, n] = await resolve(id, signal);
    // The detail's own images, alone: the same list in the same order.
    const r = await get<{ logos?: Logos }>(`${kind}/${n}/images?${imageLangs}`, signal, false);
    return pickLogo(r.logos || []);
  }

  async function title(id: string, signal: AbortSignal): Promise<TitleDetail> {
    const [kind, n] = await resolve(id, signal);
    const type = typeOf(kind);
    const d = await get<Detail>(
      `${kind}/${n}?${lp}&append_to_response=external_ids,credits,recommendations,similar,images,translations,videos,watch/providers,` +
        `${kind === 'movie' ? 'release_dates' : 'content_ratings'}&${imageLangs}` +
        `&include_video_language=${lang === 'en' ? 'en' : `${lang},en`},null`,
      signal,
      false,
    );
    const t = toTitle(d, type, {});
    if (!t) throw fail(`TMDB: no title for ${id}`, 404);
    // Name and overview in the app's language when TMDB has a translation; else the original title of a film made in
    // that language; else English; else what TMDB answered (often the original title, maybe in another script).
    const tr = (d.translations && d.translations.translations) || [];
    const inLang = (l: string) => {
      const all = tr.filter((x) => x.iso_639_1 === l && x.data);
      return (
        (
          (l === lang && dialect ? all.find((x) => x.iso_3166_1 === dialect) : undefined) ||
          (l === 'en' ? all.find((x) => x.iso_3166_1 === 'US') : undefined) ||
          all[0]
        )?.data || {}
      );
    };
    const my = inLang(lang);
    const enData = inLang('en');
    const enName = enData.title || enData.name;
    const orig = d.original_title || d.original_name;
    const name = my.title || my.name || (d.original_language === lang ? orig : undefined) || enName || t.name;
    const seasons: Season[] = (d.seasons || [])
      .filter((s) => s.episode_count)
      .map((s) => ({
        number: s.season_number,
        name: s.name || '',
        episodeCount: s.episode_count as number,
        poster: img(s.poster_path, size.poster),
      }));
    const numbered = seasons.filter((s) => s.number > 0);
    const trailers = pickTrailers((d.videos && d.videos.results) || [], lang);
    const recommended = (d.recommendations && d.recommendations.results) || [];
    return {
      ...t,
      name,
      overview: t.overview || my.overview || enData.overview || undefined,
      imdb: (d.external_ids && d.external_ids.imdb_id) || d.imdb_id || undefined,
      logo: pickLogo((d.images && d.images.logos) || []),
      // Every name TMDB sent: a provider names titles in its own language, whatever the app's (sources match by name).
      aka: [enName, orig, t.name]
        .concat(tr.map((x) => x.data && (x.data.title || x.data.name)))
        .filter((x, i, a): x is string => !!x && x !== name && a.indexOf(x) === i),
      runtime:
        d.runtime ||
        (d.episode_run_time || [])[0] ||
        (d.last_episode_to_air && d.last_episode_to_air.runtime) ||
        undefined,
      certification: certification(d, country),
      seasons: kind === 'tv' ? (numbered.length ? numbered : seasons) : undefined,
      ...(d.belongs_to_collection && d.belongs_to_collection.id && d.belongs_to_collection.name
        ? { collection: { id: d.belongs_to_collection.id, name: d.belongs_to_collection.name } }
        : {}),
      cast: castOf(d),
      ...streamsOf(d),
      similar: titlesOf(recommended.length ? recommended : d.similar && d.similar.results, type, {}),
      ...(trailers.length ? { trailers } : {}),
    };
  }

  /** Where the title streams in the region: subscriptions, then free, then with ads, each by priority; at most 4. */
  function streamsOf(d: Detail): { streams?: Option[] } {
    const r = (d['watch/providers'] && d['watch/providers'].results && d['watch/providers'].results[watch]) || {};
    const seen = new Set<number>();
    const out: Option[] = [];
    for (const kind of ['flatrate', 'free', 'ads'] as const)
      for (const p of (r[kind] || [])
        .slice()
        .sort((a, b) => (a.display_priority ?? Infinity) - (b.display_priority ?? Infinity)))
        if (p.provider_name && !seen.has(p.provider_id) && out.length < STREAMS_MAX) {
          seen.add(p.provider_id);
          out.push({
            id: p.provider_id,
            name: p.provider_name,
            ...providerLogo(p, small ? 'w92' : 'w154'),
          });
        }
    return out.length ? { streams: out } : {};
  }

  /** The director first, then the cast, each person once. */
  function castOf(d: Detail): Person[] {
    const director = ((d.credits && d.credits.crew) || []).find((c) => c.job === 'Director' && c.name);
    const seen = new Set<number>();
    const cast = ((d.credits && d.credits.cast) || [])
      .filter((c) => c.name && (c.id === undefined || (!seen.has(c.id) && !!seen.add(c.id))))
      .slice(0, CAST_MAX)
      .map((c) => ({
        ...(c.id ? { id: c.id } : {}),
        name: c.name as string,
        role: c.character || undefined,
        photo: img(c.profile_path, size.profile),
      }));
    const head = director && {
      ...(director.id ? { id: director.id } : {}),
      name: director.name as string,
      photo: img(director.profile_path, size.profile),
      director: true,
    };
    return head ? [head, ...cast] : cast;
  }

  /** A person, their best known titles and every title, from one request (their credits and the biography's
   *  translations appended). */
  async function person(id: number, signal: AbortSignal): Promise<PersonDetail> {
    askGenres();
    const r = await get<TmdbPerson>(
      `person/${id}?${lp}&append_to_response=combined_credits,translations`,
      signal,
      false,
    );
    if (!r.name) throw fail(`TMDB: no person ${id}`, 404);
    const c = worksOf(r);
    const credit = (x: Item): Credit | undefined => {
      const t = toTitle(x, undefined, genres || {});
      if (!t) return undefined;
      return {
        ...t,
        ...(x.character ? { role: x.character } : {}),
        ...(x.job === 'Director' ? { director: true } : {}),
      };
    };
    /** Each title once: its first credit (acting, else directing, else another job). */
    const once = (items: Item[]): Credit[] => {
      const seen = new Map<string, Credit>();
      for (const x of items) {
        const t = credit(x);
        if (t && !seen.has(t.id)) seen.set(t.id, t);
      }
      return Array.from(seen.values());
    };
    const votes = (x: Item): number => x.vote_count || 0;
    const directed = c.crew.filter((x) => x.job === 'Director');
    // Known for: acting; behind the camera for someone known for that (or who never acted).
    const behind = !!r.known_for_department && r.known_for_department !== 'Acting';
    const main = (behind && c.crew.length) || !c.cast.length ? directed.concat(c.crew) : c.cast;
    const bios = (r.translations && r.translations.translations) || [];
    const bio = (l: string): string | undefined =>
      bios.filter((x) => x.iso_639_1 === l && x.data && x.data.biography).map((x) => x.data!.biography)[0];
    const biography = r.biography || bio(lang) || bio('en');
    const all = c.cast.concat(directed, c.crew);
    // Release dates by title id (a sort that is stable on old TVs too: each title is once in the list sorted).
    const when = new Map<string, string>();
    for (const x of all) {
      const t = credit(x);
      if (t) when.set(t.id, x.release_date || x.first_air_date || '');
    }
    return {
      id,
      name: r.name,
      ...(r.profile_path ? { photo: img(r.profile_path, size.poster) } : {}),
      ...(biography ? { biography } : {}),
      ...(r.birthday ? { birthday: r.birthday } : {}),
      ...(r.deathday ? { deathday: r.deathday } : {}),
      ...(r.place_of_birth ? { placeOfBirth: r.place_of_birth } : {}),
      ...(r.known_for_department ? { department: r.known_for_department } : {}),
      ...(r.gender === 1 ? { female: true } : {}),
      knownFor: once(main.filter((x) => x.poster_path).sort((a, b) => votes(b) - votes(a))).slice(0, KNOWN_FOR_MAX),
      // Undated titles (announced) last.
      credits: once(all).sort((a, b) => (when.get(b.id) || '0').localeCompare(when.get(a.id) || '0')),
    };
  }

  /** A search's first page: one request for titles and people alike (the answer is cached). */
  function searchPage(q: string, signal: AbortSignal, type?: MediaType): Promise<Page> {
    askGenres();
    return get<Page>(
      `search/${type ? kindOf(type) : 'multi'}?query=${encodeURIComponent(q)}&include_adult=false&${lp}&page=1`,
      signal,
    );
  }

  /** One page of titles of a TMDB page, mapped with the genre names known so far: a list by its own pages; a
   *  collection (in release order) and a person's credits (most popular first, without talk shows and news, where
   *  they only appear) from one cached answer, 20 at a time; the others as discover pages, most popular first, both
   *  types interleaved unless the link named one. With the page's own name when its answer has one (a list, a
   *  collection, a person). */
  async function tmdbPage(def: TmdbDef, p: number, signal: AbortSignal): Promise<{ name?: string; titles: Title[] }> {
    askGenres();
    const slice = (all: Title[]): Title[] => all.slice((p - 1) * SLICE, p * SLICE);
    if (def.of === 'list') {
      const r = await get<List>(`list/${def.id}?${lp}&page=${p}`, signal);
      return { name: r.name, titles: r.total_pages !== undefined && p > r.total_pages ? [] : titlesOf(r.items) };
    }
    if (def.of === 'collection') {
      const r = await get<Collection>(`collection/${def.id}?${lp}`, signal);
      const date = (x: Item): string => x.release_date || '9999';
      const parts = (r.parts || []).slice().sort((a, b) => date(a).localeCompare(date(b)));
      return { name: r.name, titles: slice(titlesOf(parts, 'movie')) };
    }
    if (def.of === 'person') {
      const r = await get<TmdbPerson>(`person/${def.id}?${lp}&append_to_response=combined_credits`, signal);
      const c = worksOf(r);
      const works = c.cast.concat(c.crew).sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
      // Someone who wrote and directed a film is credited twice.
      const seen = new Set<string>();
      const titles = titlesOf(works).filter(
        (t) => (!def.type || t.type === def.type) && !seen.has(t.id) && !!seen.add(t.id),
      );
      return { name: r.name, titles: slice(titles) };
    }
    const types: MediaType[] = def.of === 'network' ? ['series'] : def.type ? [def.type] : ['movie', 'series'];
    const params = `&include_adult=false&sort_by=popularity.desc&${DISCOVER[def.of]}=${def.id}`;
    const pages = await Promise.all(types.map((t) => page(`discover/${kindOf(t)}`, params, p, signal, t)));
    return { titles: pages.length > 1 ? interleave(pages[0] as Title[], pages[1] as Title[]) : (pages[0] as Title[]) };
  }

  /** The name of a TMDB page whose titles come from discover (a company, a network, a keyword: one more request; a
   *  genre: from the genre lists), in the catalog's language where TMDB has it. Rejects when there is no such page. */
  async function discoverName(def: TmdbDef, signal: AbortSignal): Promise<string | undefined> {
    if (def.of !== 'genre') return (await get<{ name?: string }>(`${def.of}/${def.id}?${lp}`, signal)).name;
    for (const k of def.type ? [kindOf(def.type)] : (['movie', 'tv'] as Kind[])) {
      const g = (await genreList(k, signal)).find((x) => x.id === def.id && x.name);
      if (g) return g.name;
    }
    throw fail(`TMDB: no genre ${def.id}`, 404);
  }

  /** One page of an MDBList list: its TMDB ids filled in from TMDB (cached; a few at a time), the ones that fail
   *  dropped. `full`: whether the page had a whole page of refs (else it is the last). */
  async function mdbPage(path: string, p: number, signal: AbortSignal): Promise<{ titles: Title[]; full: boolean }> {
    const refs = await mdb<MdbRef[]>(`lists/${path}/json?limit=${MDB_PAGE}&offset=${(p - 1) * MDB_PAGE}`, signal);
    const list = Array.isArray(refs) ? refs : [];
    const titles = await Promise.all(
      list.map((r) => {
        const k: Kind | undefined = r.mediatype === 'movie' ? 'movie' : r.mediatype === 'show' ? 'tv' : undefined;
        if (!k || !(Number(r.id) > 0)) return undefined;
        return get<Detail>(`${k}/${Number(r.id)}?${lp}`, signal).then(
          (d) => toTitle(d, typeOf(k), {}),
          () => undefined,
        );
      }),
    );
    if (signal.aborted) throw fail('MDBList: aborted');
    return { titles: titles.filter(isTitle), full: list.length >= MDB_PAGE };
  }

  function customRow(id: string, def: RowDef): Row | undefined {
    if (def.kind === 'discover')
      return row(
        id,
        '',
        `discover/${kindOf(def.type)}`,
        def.type,
        `&include_adult=false&${discoverQuery(def, today())}`,
      );
    if (def.kind === 'tmdb') return rowOf(id, '', async (p, s) => (await tmdbPage(def, p, s)).titles);
    if (!supports('mdblist')) return undefined;
    // A short page is the last: the pages after it are empty without a request.
    let last = Infinity;
    return rowOf(id, '', async (p, s) => {
      if (p > last) return [];
      const r = await mdbPage(def.path, p, s);
      if (!r.full) last = Math.min(last, p);
      return r.titles;
    });
  }

  function supports(kind: RowDef['kind']): boolean {
    return kind !== 'mdblist' || !platform.cors;
  }

  return {
    attribution: 'tmdb',
    ready: () => Promise.resolve(),
    rows(type) {
      if (type === 'movie')
        return [
          row('trending-movie', 'Trending movies', 'trending/movie/week', 'movie'),
          top('top10-movie', 'Top 10 movies', 'movie'),
          row('popular-movie', 'Popular movies', 'movie/popular', 'movie', region),
          row('top-rated-movie', 'Top rated movies', 'movie/top_rated', 'movie', region),
          row('now-playing', 'In cinemas now', 'movie/now_playing', 'movie', region),
          row('upcoming', 'Coming soon', 'movie/upcoming', 'movie', region, 'wide'),
        ];
      if (type === 'series')
        return [
          row('trending-series', 'Trending series', 'trending/tv/week', 'series'),
          top('top10-series', 'Top 10 series', 'series'),
          row('popular-series', 'Popular series', 'tv/popular', 'series'),
          row('top-rated-series', 'Top rated series', 'tv/top_rated', 'series'),
          row('on-the-air', 'On the air', 'tv/on_the_air', 'series'),
          row('airing-today', 'Airing today', 'tv/airing_today', 'series'),
        ];
      return [
        row('trending', 'Trending today', 'trending/all/day'),
        top('top10-movie', 'Top 10 movies', 'movie'),
        top('top10-series', 'Top 10 series', 'series'),
        row('popular-movie', 'Popular movies', 'movie/popular', 'movie', region),
        row('popular-series', 'Popular series', 'tv/popular', 'series'),
        rowOf('top-rated', 'Top rated', async (p, s) => {
          const [m, tv] = await Promise.all([
            page('movie/top_rated', region, p, s, 'movie'),
            page('tv/top_rated', '', p, s, 'series'),
          ]);
          return interleave(m, tv);
        }),
        row('now-playing', 'In cinemas now', 'movie/now_playing', 'movie', region),
        row('on-the-air', 'On the air', 'tv/on_the_air', 'series'),
        row('upcoming', 'Coming soon', 'movie/upcoming', 'movie', region, 'wide'),
      ];
    },
    async genreRows(type, signal) {
      const k = kindOf(type);
      return (await genreList(k, signal))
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
    logo,
    person,
    async imdbRating(t, signal) {
      let imdb = t.imdb;
      if (!imdb && t.tmdb) {
        const ids = await get<{ imdb_id?: string | null }>(
          `${kindOf(t.type)}/${t.tmdb}/external_ids?${lp}`,
          signal,
        ).catch(() => ({}));
        imdb = (ids as { imdb_id?: string | null }).imdb_id || undefined;
      }
      if (!imdb || !/^tt\d+$/.test(imdb)) return undefined;
      const r = await cine<{ meta?: { imdbRating?: string | number } | null }>(
        `meta/${t.type}/${imdb}.json`,
        signal,
        false,
      ).catch(() => ({ meta: undefined }));
      const v = parseFloat(String(r.meta?.imdbRating));
      return v > 0 && v <= 10 ? v : undefined;
    },
    async episodes(id, season, signal) {
      const [kind, n] = await resolve(id, signal);
      if (kind !== 'tv') return [];
      const r = await get<SeasonDetail>(`tv/${n}/season/${season}?${lp}`, signal, false);
      const list = (r.episodes || []).map((e): Episode => ({
        season,
        episode: e.episode_number,
        name: e.name || '',
        overview: e.overview || undefined,
        still: img(e.still_path, size.still),
        airDate: e.air_date || undefined,
        runtime: e.runtime || undefined,
      }));
      // Untranslated episodes: English fills only what is missing, with one more request per season at most. A
      // failed fallback keeps the season as it is.
      if (lang === 'en' || !list.some((e) => !e.overview || placeholder(e.name, e.episode))) return list;
      const en = await get<SeasonDetail>(`tv/${n}/season/${season}?language=en-US`, signal, false).catch(
        () => undefined,
      );
      const byNumber = new Map(((en && en.episodes) || []).map((e) => [e.episode_number, e]));
      return list.map((e) => {
        const x = byNumber.get(e.episode);
        if (!x) return e;
        const name = placeholder(e.name, e.episode) && x.name && !placeholder(x.name, e.episode) ? x.name : e.name;
        return { ...e, name, overview: e.overview || x.overview || undefined };
      });
    },
    async search(query, signal, type) {
      const q = query.trim();
      if (!q) return [];
      const r = await searchPage(q, signal, type);
      return titlesOf(r.results, type);
    },
    async searchPeople(query, signal) {
      const q = query.trim();
      if (!q) return [];
      const r = await searchPage(q, signal);
      const score = (x: Item): number => x.vote_count || 0;
      return (r.results || [])
        .filter((x) => x.media_type === 'person' && x.id > 0 && x.name)
        .sort((a, b) => (b.popularity || 0) - (a.popularity || 0))
        .slice(0, PEOPLE_MAX)
        .map((x) => ({
          id: x.id,
          name: x.name as string,
          knownFor: titlesOf(
            (x.known_for || [])
              .filter((k) => k.poster_path)
              .sort((a, b) => score(b) - score(a) || (b.popularity || 0) - (a.popularity || 0)),
          ),
        }));
    },
    customRow,
    supports,
    async preview(def, signal) {
      if (def.kind === 'tmdb') {
        const own = def.of === 'list' || def.of === 'collection' || def.of === 'person';
        const [page, name] = await Promise.all([tmdbPage(def, 1, signal), own ? undefined : discoverName(def, signal)]);
        const n = name ?? page.name;
        return { ...(n ? { name: n } : {}), titles: page.titles };
      }
      if (def.kind === 'mdblist') {
        if (!supports('mdblist')) throw fail('MDBList: not readable here', 501);
        return { titles: (await mdbPage(def.path, 1, signal)).titles };
      }
      return { titles: await (customRow('preview', def) as Row).load(1, signal) };
    },
    async genres(type, signal) {
      return (await genreList(kindOf(type), signal))
        .filter((g) => g.name)
        .map((g): Option => ({ id: g.id, name: g.name as string }));
    },
    async providers(type, signal) {
      // Every provider of the region under TMDB's own name, for the row form; nameless entries cannot be shown.
      const named = (await providerList(kindOf(type), signal)).filter((p) => p.provider_name);
      return byRank(named, (p) => p)
        .slice(0, PROVIDERS_MAX)
        .map((p): Option => ({ id: p.provider_id, name: p.provider_name as string, ...providerLogo(p, 'w92') }));
    },
    async services(signal) {
      const [films, series] = await Promise.all([providerList('movie', signal), providerList('tv', signal)]);
      // Series go in last, so a provider listed for both keeps its series entry.
      const listed = new Map(films.concat(series).map((p): [number, WatchProvider] => [p.provider_id, p]));
      const found: { name: string; provider: WatchProvider }[] = [];
      for (const { name, ids } of SERVICES) {
        const id = ids.find((i) => listed.has(i));
        if (id !== undefined) found.push({ name, provider: listed.get(id) as WatchProvider });
      }
      // Home shows these logos large, so they come at a bigger size than the row form's.
      const logoSize = small ? 'w154' : 'w300';
      return byRank(found, (s) => s.provider).map(({ name, provider }): Option => ({
        id: provider.provider_id,
        name,
        ...providerLogo(provider, logoSize),
      }));
    },
    region: watch,
  };
}

/** The rating for the UI country, else the US one. */
function certification(d: Detail, country: string): string | undefined {
  for (const c of country && country !== 'US' ? [country, 'US'] : ['US']) {
    const rd = ((d.release_dates && d.release_dates.results) || []).find((x) => x.iso_3166_1 === c);
    const fromMovie = rd && (rd.release_dates || []).map((x) => x.certification).find((x) => !!x);
    const cr = ((d.content_ratings && d.content_ratings.results) || []).find((x) => x.iso_3166_1 === c);
    const found = fromMovie || (cr && cr.rating);
    if (found) return found;
  }
  return undefined;
}
