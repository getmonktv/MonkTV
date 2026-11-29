// Home rows (DESIGN §2.1, §5.3): Continue watching, favorite channels, recently added. Pure over the DataClient seam.
import type { DataClient, Episode, ItemRef, ProgressEntry, SeriesDetail, SourceId } from '../../contracts';
import { nowNextAt } from '../../data/epg-window';
import { itemKeyOf, refOfKey } from '../../data/item-key';
import { nextUp } from '../detail/progress';
import { rowGuard } from '../title/library';

/** Items per Home row; 3 poster rows × 12 stay under the 60-mounted-posters budget (§4.5). */
export const ROW_LIMIT = 12;

export interface ContinueItem {
  kind: 'movie' | 'series';
  idx: number;
  ref: ItemRef;
  /** `at` of the most recent progress (ordering key, newest first). */
  at: number;
  progress?: ProgressEntry;
  /** Series: the episode to continue with. */
  episode?: Episode;
}

/** rid → row index, -1 when absent. Not part of DataClient (§5.18): the app's DataClient answers it from the worker's rid
 *  map (async), FakeDataClient synchronously. */
export type IndexOf = (ref: ItemRef) => number | Promise<number>;

export function indexLookup(data: DataClient): IndexOf | undefined {
  const f = (data as DataClient & { indexOf?: unknown }).indexOf;
  return typeof f === 'function' ? (ref) => (f as IndexOf).call(data, ref) : undefined;
}

/**
 * Movies in progress (not watched) and, per series, the first unwatched episode after the most recent progress, newest
 * first. Candidates come from the history list; series details are fetched one at a time (provider etiquette, §2.4), and
 * never for a hidden series.
 */
export async function continueWatching(data: DataClient, source: SourceId, indexOf: IndexOf, limit = ROW_LIMIT): Promise<ContinueItem[]> {
  const out: ContinueItem[] = [];
  const seen = new Set<string>();
  for (const key of data.user.history()) {
    if (seen.has(key)) continue;
    seen.add(key);
    const ref = refOfKey(key);
    if (!ref || ref.source !== source || ref.kind === 'live') continue;
    const idx = await indexOf(ref);
    if (idx < 0 || !rowGuard(data, source, ref.kind, idx).ok()) continue;
    if (ref.kind === 'movie') {
      const p = data.user.progress(itemKeyOf(ref));
      if (p && p.pos > 0 && !data.user.isWatched(itemKeyOf(ref))) out.push({ kind: 'movie', idx, ref, at: p.at, progress: p });
      continue;
    }
    let d: SeriesDetail;
    try { d = (await data.detail(ref)) as SeriesDetail; } catch { continue; }
    if (!d || !Array.isArray(d.episodes)) continue;
    const up = nextUp(ref, d.episodes, data.user);
    if (up) out.push({ kind: 'series', idx, ref, at: up.at, episode: up.episode, ...(up.progress ? { progress: up.progress } : {}) });
  }
  out.sort((a, b) => b.at - a.at);
  return out.slice(0, limit);
}

export interface FavoriteChannel { idx: number; ref: ItemRef; now?: string; next?: string }

/** Favorite live channels of the source that are not hidden, with now/next titles (one nowNext call for the visible favorites). */
export async function favoriteChannels(data: DataClient, source: SourceId, indexOf: IndexOf, limit = ROW_LIMIT): Promise<FavoriteChannel[]> {
  const favs: FavoriteChannel[] = [];
  for (const key of data.user.favorites()) {
    const ref = refOfKey(key);
    if (!ref || ref.source !== source || ref.kind !== 'live') continue;
    const idx = await indexOf(ref);
    if (idx >= 0 && rowGuard(data, source, 'live', idx).ok()) favs.push({ idx, ref });
    if (favs.length >= limit) break;
  }
  if (!favs.length) return favs;
  const w = await data.epg.nowNext(source, favs.map((f) => f.idx));
  for (let k = 0; k < favs.length; k++) {
    const { now, next } = nowNextAt(w, k);
    if (now) favs[k]!.now = now.title;
    if (next) favs[k]!.next = next.title;
  }
  return favs;
}
