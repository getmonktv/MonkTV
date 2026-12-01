// What the title page decides without drawing: the episode Play points at, the time left, and the sources panel's
// groups. Pure, so it is tested without a renderer.
import type { Season, Title } from '@monktv/catalog';
import type { Support } from '@monktv/player/types';
import type { Candidate, FindResult, Source, SourceErrorReason } from '@monktv/sources';
import type { LastUsed, UserEntry } from '../../state/user';

export interface EpisodeRef {
  season: number;
  episode: number;
}

/** What the primary action plays. `resume` when it continues where the user stopped. */
export interface Target {
  ep?: EpisodeRef;
  resume?: { position: number; duration?: number };
}

/** Regular seasons in order, then the specials (season 0). Seasons without episodes are left out. */
export function orderedSeasons(seasons: readonly Season[] | undefined): Season[] {
  const list = (seasons ?? []).filter((s) => s.episodeCount > 0);
  return list
    .filter((s) => s.number > 0)
    .sort((a, b) => a.number - b.number)
    .concat(list.filter((s) => s.number === 0));
}

/**
 * Movie: resume where the user stopped. Series: the episode watched last, resumed when it is half done, else the one
 * after it; the first episode when nothing was watched. `resumeAt` is user.resumeAt (the same thresholds Play uses).
 */
export function targetOf(
  title: Pick<Title, 'id' | 'type'>,
  seasons: readonly Season[],
  entries: Readonly<Record<string, UserEntry>>,
  resumeAt: (key: string) => number | undefined,
): Target {
  if (title.type === 'movie') {
    const at = resumeAt(title.id);
    const e = entries[title.id];
    return at !== undefined ? { resume: { position: at, ...(e?.duration ? { duration: e.duration } : {}) } } : {};
  }
  const regular = seasons.filter((s) => s.number > 0);
  const first: EpisodeRef = { season: regular[0]?.number ?? seasons[0]?.number ?? 1, episode: 1 };
  const prefix = `${title.id}:`;
  let latest: UserEntry | undefined;
  for (const k of Object.keys(entries)) {
    const e = entries[k]!;
    if (k.indexOf(prefix) !== 0 || e.season === undefined || e.episode === undefined) continue;
    if (e.position === undefined && !e.watched) continue;
    if (!latest || e.at > latest.at) latest = e;
  }
  if (!latest) return { ep: first };
  const ep: EpisodeRef = { season: latest.season!, episode: latest.episode! };
  const at = resumeAt(latest.key);
  if (at !== undefined)
    return { ep, resume: { position: at, ...(latest.duration ? { duration: latest.duration } : {}) } };
  if (!latest.watched) return { ep };
  const cur = seasons.find((s) => s.number === ep.season);
  if (cur && ep.episode < cur.episodeCount) return { ep: { season: ep.season, episode: ep.episode + 1 } };
  const later = regular.find((s) => s.number > ep.season);
  if (later) return { ep: { season: later.number, episode: 1 } };
  // Season unknown to the catalog: the next number; the last episode of the show: from the start again.
  return cur ? { ep: first } : { ep: { season: ep.season, episode: ep.episode + 1 } };
}

/** Whole minutes left, at least 1. Undefined without a duration. */
export function minutesLeft(position: number, duration: number | undefined): number | undefined {
  if (!duration || duration <= position) return undefined;
  return Math.max(1, Math.round((duration - position) / 60));
}

export interface Shown {
  candidate: Candidate;
  support: Support;
}

export interface Group {
  source: Source;
  /** Position of the source in the user's order (stable focus keys). */
  index: number;
  state: 'pending' | 'error' | 'done';
  error?: SourceErrorReason;
  /** Playable ones first, in the source's order; the pinned one is left out. */
  items: Shown[];
  /** Everything this source found, the pinned one included. */
  total: number;
}

export interface Panel {
  /** The candidate used last time, when this search found it again. */
  pinned?: { source: Source; index: number; item: Shown };
  groups: Group[];
  answered: number;
  found: number;
}

/** Results grouped by source in the user's order; the last used candidate is pinned on top and not repeated. */
export function panelOf(
  list: readonly Source[],
  results: Readonly<Record<string, FindResult>>,
  last: LastUsed | undefined,
  support: (c: Candidate) => Support,
): Panel {
  let pinned: Panel['pinned'];
  let answered = 0,
    found = 0;
  const groups = list.map((source, index): Group => {
    const r = results[source.entry.id];
    if (!r) return { source, index, state: 'pending', items: [], total: 0 };
    answered++;
    if ('error' in r) return { source, index, state: 'error', error: r.error.reason, items: [], total: 0 };
    const ranked = r.candidates
      .map((candidate, k) => ({ candidate, support: support(candidate), k }))
      // Chromium 68's sort is not stable: the index breaks ties.
      .sort((a, b) => (a.support === 'no' ? 1 : 0) - (b.support === 'no' ? 1 : 0) || a.k - b.k);
    const items: Shown[] = [];
    for (const x of ranked) {
      const shown = { candidate: x.candidate, support: x.support };
      if (!pinned && last && last.sourceId === source.entry.id && last.key === x.candidate.key)
        pinned = { source, index, item: shown };
      else items.push(shown);
    }
    found += r.candidates.length;
    return { source, index, state: 'done', items, total: r.candidates.length };
  });
  return { ...(pinned ? { pinned } : {}), groups, answered, found };
}
