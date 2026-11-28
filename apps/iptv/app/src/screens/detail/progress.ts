// Watch-progress rules (DESIGN §2.1), pure: watched, resume prompt, next episode, "continue watching" next-up.
import type { Episode, EpisodeKey, ItemKey, ItemRef, ProgressEntry, UserState } from '../../contracts';

type RemoteId = ItemRef['rid'];

/** Resume prompt only past this position. */
export const RESUME_MIN_SEC = 60;
/** Watched = pos ≥ 90 % of dur, or less than 120 s left. */
export const WATCHED_RATIO = 0.9;
export const WATCHED_TAIL_SEC = 120;

export const itemKeyOf = (ref: ItemRef): ItemKey => `${ref.source}|${ref.kind}|${String(ref.rid)}`;
export const episodeKeyOf = (ref: ItemRef, episode: RemoteId): EpisodeKey => `${itemKeyOf(ref)}|e|${String(episode)}`;

/** Splits an ItemKey back into a ref (source ids never contain '|'); numeric rids come back as numbers. */
export function refOfKey(key: string): ItemRef | undefined {
  const p = key.split('|');
  if (p.length !== 3) return undefined;
  const [source, kind, rid] = p as [string, string, string];
  if (kind !== 'live' && kind !== 'movie' && kind !== 'series') return undefined;
  return { source, kind, rid: /^\d+$/.test(rid) ? Number(rid) : rid };
}

/** The progress rule alone (explicit marks are UserState.isWatched's business). */
export function isWatchedEntry(p: ProgressEntry | undefined): boolean {
  return !!p && p.dur > 0 && (p.pos >= WATCHED_RATIO * p.dur || p.dur - p.pos < WATCHED_TAIL_SEC);
}

/** Resume prompt when 60 s < pos and not watched. */
export function shouldResume(p: ProgressEntry | undefined, watched: boolean): boolean {
  return !!p && p.pos > RESUME_MIN_SEC && !watched;
}

/** Episodes in (season, ep) order; a copy, the input is never mutated. */
export function sortEpisodes(eps: readonly Episode[]): Episode[] {
  return eps.slice().sort((a, b) => a.season - b.season || a.ep - b.ep);
}

/** The episode after `cur` in (season, ep) order, or undefined at the end. */
export function nextEpisode(eps: readonly Episode[], cur: Pick<Episode, 'season' | 'ep'>): Episode | undefined {
  let best: Episode | undefined;
  for (const e of eps) {
    if (e.season > cur.season || (e.season === cur.season && e.ep > cur.ep)) {
      if (!best || e.season < best.season || (e.season === best.season && e.ep < best.ep)) best = e;
    }
  }
  return best;
}

export interface NextUp { episode: Episode; key: EpisodeKey; progress?: ProgressEntry; /** `at` of the most recent progress */ at: number }

/**
 * "Continue watching" for one series: the first unwatched episode starting at the one with the most recent progress
 * (an episode in progress resumes itself; a finished one hands over to the next unwatched). Undefined when no episode has
 * progress or everything after it is watched.
 */
export function nextUp(series: ItemRef, eps: readonly Episode[], user: Pick<UserState, 'progress' | 'isWatched'>): NextUp | undefined {
  const ordered = sortEpisodes(eps);
  let latest = -1, at = -Infinity;
  ordered.forEach((e, i) => {
    const p = user.progress(episodeKeyOf(series, e.rid));
    if (p && p.at > at) { at = p.at; latest = i; }
  });
  if (latest < 0) return undefined;
  for (let i = latest; i < ordered.length; i++) {
    const e = ordered[i]!;
    const key = episodeKeyOf(series, e.rid);
    if (!user.isWatched(key)) {
      const progress = user.progress(key);
      return { episode: e, key, at, ...(progress ? { progress } : {}) };
    }
  }
  return undefined;
}

/** Detail screen's "next episode" button: next-up, else the first unwatched episode, else the first episode. */
export function playTarget(series: ItemRef, eps: readonly Episode[], user: Pick<UserState, 'progress' | 'isWatched'>): Episode | undefined {
  const up = nextUp(series, eps, user);
  if (up) return up.episode;
  const ordered = sortEpisodes(eps);
  return ordered.find((e) => !user.isWatched(episodeKeyOf(series, e.rid))) ?? ordered[0];
}

/** mm:ss or h:mm:ss. */
export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const two = (n: number) => (n < 10 ? `0${n}` : String(n));
  return h ? `${h}:${two(m)}:${two(r)}` : `${m}:${two(r)}`;
}
