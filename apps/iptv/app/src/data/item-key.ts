// ItemKey / EpisodeKey of user state (DESIGN §2.1) and the resume rule, shared by the screens, the controller and the worker.
import type { EpisodeKey, ItemKey, ItemRef, ProgressEntry } from '../contracts';

type RemoteId = ItemRef['rid'];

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

/** Resume only past this position. */
export const RESUME_MIN_SEC = 60;
/** Resume (and its prompt) when 60 s < pos and not watched. */
export function shouldResume(p: ProgressEntry | undefined, watched: boolean): boolean {
  return !!p && p.pos > RESUME_MIN_SEC && !watched;
}
