// Anime add-ons answer by Kitsu id. The public anime id map (arm.haglund.dev) gives a title's Kitsu entries from its
// TMDB id (a series, each entry with the TMDB season it is) or IMDb id (a film); Kitsu says how many episodes each part
// has, for a TMDB season split in parts. Asked only for an add-on that takes Kitsu ids and not the title's others, and
// kept for the session. Requests carry the title's public ids only.
import { lru } from '@monktv/platform';
import { getJson } from '../core/http';
import { obj, shared } from '../core/util';
import type { TitleQuery } from '../types';

/** Where they are asked (tests point them at the add-on mock). */
export const animeServers = { map: 'https://arm.haglund.dev/api/v2/', kitsu: 'https://kitsu.io/api/edge/anime/' };

interface Part {
  kitsu: number;
  /** The TMDB season it is (0: specials); absent when the map does not say. */
  season?: number;
  /** TV, MOVIE, OVA, ONA, SPECIAL… */
  media?: string;
}

const maps = lru<string, Promise<Part[]>>(50);
const counts = lru<number, Promise<number | undefined>>(100);

/** Kept once it answered; a failure is asked again next time. */
function kept<K, V>(
  cache: ReturnType<typeof lru<K, Promise<V>>>,
  key: K,
  load: () => Promise<V>,
  signal: AbortSignal,
): Promise<V> {
  const asked = cache.get(key);
  if (asked) return shared(asked, signal, () => kept(cache, key, load, signal));
  const p = load();
  cache.set(key, p);
  p.then(undefined, () => cache.delete(key));
  return p;
}

function partsOf(query: string, signal: AbortSignal): Promise<Part[]> {
  return kept(
    maps,
    query,
    async () => {
      const list = await getJson(`${animeServers.map}${query}`, { signal, timeout: 8000 });
      return (Array.isArray(list) ? list : []).map(obj).flatMap((e): Part[] => {
        if (typeof e.kitsu !== 'number') return [];
        const season = e['themoviedb-season'];
        return [
          {
            kitsu: e.kitsu,
            ...(typeof season === 'number' ? { season } : {}),
            ...(typeof e.media === 'string' ? { media: e.media } : {}),
          },
        ];
      });
    },
    signal,
  );
}

function episodesOf(kitsu: number, signal: AbortSignal): Promise<number | undefined> {
  return kept(
    counts,
    kitsu,
    async () => {
      const n = obj(
        obj(obj(await getJson(`${animeServers.kitsu}${kitsu}`, { signal, timeout: 8000 })).data).attributes,
      ).episodeCount;
      return typeof n === 'number' && n > 0 ? n : undefined;
    },
    signal,
  );
}

/** Episode `episode` across parts in order: each part takes as many as it has (one still airing, all the rest). */
async function across(parts: number[], episode: number, signal: AbortSignal): Promise<string> {
  let left = episode;
  for (const kitsu of parts.slice(0, -1)) {
    const n = await episodesOf(kitsu, signal);
    if (!n || left <= n) return `kitsu:${kitsu}:${left}`;
    left -= n;
  }
  return `kitsu:${parts[parts.length - 1]!}:${left}`;
}

/** The Kitsu id of a film (`kitsu:<id>`) or an episode (`kitsu:<id>:<episode>`), if the title is an anime the map
 *  knows. */
export async function kitsuOf(q: TitleQuery, signal: AbortSignal): Promise<string | undefined> {
  if (q.type === 'movie') {
    if (!q.imdb) return undefined;
    const parts = await partsOf(`imdb?id=${encodeURIComponent(q.imdb)}`, signal);
    const film = parts.find((p) => p.media === 'MOVIE') ?? (parts.length === 1 ? parts[0] : undefined);
    return film && `kitsu:${film.kitsu}`;
  }
  const { tmdb, season, episode } = q;
  if (tmdb === undefined || season === undefined || season < 1 || !episode) return undefined;
  const parts = (await partsOf(`themoviedb?id=${tmdb}`, signal)).filter((p) => p.media !== 'MOVIE');
  // The parts of this TMDB season, in order (a season may air as two Kitsu entries).
  const own = parts.filter((p) => p.season === season).map((p) => p.kitsu);
  if (own.length) return across(own, episode, signal);
  // The map gives no seasons: one entry numbers every episode from the first; several are one per season.
  const plain = parts.filter((p) => p.season === undefined).map((p) => p.kitsu);
  if (plain.length === 1) {
    const at = season === 1 ? episode : q.absolute;
    return at ? `kitsu:${plain[0]!}:${at}` : undefined;
  }
  return plain.length >= season ? across(plain.slice(season - 1), episode, signal) : undefined;
}
