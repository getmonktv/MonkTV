// Watch-progress rules (DESIGN §2.1), pure: next episode, "continue watching" next-up.
import type { Episode, EpisodeKey, ItemRef, ProgressEntry, UserState } from '../../contracts';
import { episodeKeyOf } from '../../data/item-key';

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
