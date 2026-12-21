// Skip segments (intro, recap, credits) from public databases that need no key, looked up by catalog ids only: IntroDB
// (api.introdb.app) by IMDb id, for series and films; then, for anime, AniSkip (api.aniskip.com) by the MyAnimeList id
// that ARM (arm.haglund.dev) maps from the IMDb or TMDB id. IntroDB's API allows no other origin (CORS), so only
// the builds whose requests are their own call it (`platform.cors` false: native, desktop). The catalog does not say
// which shows are anime, so every first-season episode without IntroDB times is looked up on ARM (ids only).
import { platform } from '@monktv/platform';
import { createGet } from './http';
import type { Segment, SegmentQuery } from './types';

const introdb = createGet('IntroDB', 'https://api.introdb.app/', '', 2);
const arm = createGet('ARM', 'https://arm.haglund.dev/api/v2/', '', 2);
const aniskip = createGet('AniSkip', 'https://api.aniskip.com/v2/', '', 2);

interface IntroDbPart {
  start_sec?: number;
  end_sec?: number;
  start_ms?: number;
  end_ms?: number;
}
type IntroDb = Partial<Record<'intro' | 'recap' | 'outro', IntroDbPart | null>>;
interface AniSkip {
  found?: boolean;
  results?: { skipType?: string; interval?: { startTime?: number; endTime?: number } }[];
}

const KINDS: Record<string, Segment['kind']> = {
  intro: 'intro',
  op: 'intro',
  recap: 'recap',
  outro: 'credits',
  ed: 'credits',
};

function segment(type: string, start: unknown, end: unknown): Segment | undefined {
  const kind = KINDS[type];
  return kind && typeof start === 'number' && typeof end === 'number' && start >= 0 && end > start
    ? { kind, start, end }
    : undefined;
}

const sec = (s: number | undefined, ms: number | undefined): number | undefined =>
  typeof s === 'number' ? s : typeof ms === 'number' ? ms / 1000 : undefined;

function fromIntroDb(r: IntroDb): Segment[] {
  const out: Segment[] = [];
  for (const k of ['recap', 'intro', 'outro'] as const) {
    const p = r && r[k];
    const s = p ? segment(k, sec(p.start_sec, p.start_ms), sec(p.end_sec, p.end_ms)) : undefined;
    if (s) out.push(s);
  }
  return out;
}

/** One segment per kind (AniSkip may hold several submissions): the first it sends. */
function fromAniSkip(r: AniSkip): Segment[] {
  const out: Segment[] = [];
  for (const x of (r && r.found && r.results) || []) {
    const s = segment(x.skipType || '', x.interval && x.interval.startTime, x.interval && x.interval.endTime);
    if (s && !out.some((o) => o.kind === s.kind)) out.push(s);
  }
  return out;
}

/** Anime: AniSkip numbers episodes per MyAnimeList entry, and a show with several seasons has several entries (in an
 *  order ARM does not promise). Only a first season of a show with exactly one entry is looked up, so a skip never
 *  lands on another season's times. */
async function animeSegments(by: string, episode: number, signal: AbortSignal): Promise<Segment[]> {
  const ids = (await arm<{ myanimelist?: number | null }[]>(`${by}&include=myanimelist`, signal))
    .map((x) => x && x.myanimelist)
    .filter((x): x is number => typeof x === 'number' && x > 0);
  if (ids.length !== 1) return [];
  return fromAniSkip(
    await aniskip<AniSkip>(`skip-times/${ids[0]}/${episode}?types=op&types=recap&types=ed&episodeLength=0`, signal),
  );
}

/** The skippable parts of an episode (season and episode given) or a film, by start; [] when none is known or a
 *  database does not answer. IntroDB first, then AniSkip. Never rejects. */
export async function findSegments(q: SegmentQuery, signal: AbortSignal): Promise<Segment[]> {
  const tmdb = q.tmdb && q.tmdb > 0 && Math.floor(q.tmdb) === q.tmdb ? q.tmdb : undefined;
  const series = q.type === 'series';
  const { season, episode } = q;
  if (
    series &&
    !(Number.isInteger(season) && Number.isInteger(episode) && (season as number) >= 0 && (episode as number) > 0)
  )
    return [];
  const introDb = !platform.cors;
  const anime = series && season === 1;
  if (!introDb && !anime) return [];
  // A lazy IMDb id is fetched only when IntroDB or ARM (no TMDB id) will use it.
  const raw =
    typeof q.imdb === 'function'
      ? introDb || !tmdb
        ? await q.imdb().catch((): undefined => undefined)
        : undefined
      : q.imdb;
  if (signal.aborted) return [];
  const imdb = raw && /^tt\d+$/.test(raw) ? raw : undefined;
  let out: Segment[] = [];
  if (imdb && introDb) {
    const path = series
      ? `segments?imdb_id=${imdb}&season=${season}&episode=${episode}`
      : `segments?imdb_id=${imdb}&is_movie=true`;
    out = await introdb<IntroDb>(path, signal).then(fromIntroDb, (): Segment[] => []);
  }
  const by = imdb ? `imdb?id=${imdb}` : tmdb ? `themoviedb?id=${tmdb}` : '';
  if (!out.length && anime && by) out = await animeSegments(by, episode as number, signal).catch((): Segment[] => []);
  return out.sort((a, b) => a.start - b.start);
}
