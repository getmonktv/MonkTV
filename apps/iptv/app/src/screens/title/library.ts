// The bridge between public titles and the library (shared by Home, the title page, Search and Detail): what to ask
// data.matchTitles, which version plays by default, and the one way a movie or episode starts.
import { useRef } from 'react';
import { cleanTitle } from '@tuo/source-core';
import type {
  ContentCard, DataClient, Episode, ItemKey, MetaId, MetaRecord, Nav, PlaybackController, RowView, SourceId, TitleMatch, TitleQuery,
} from '../../contracts';
import { episodeKeyOf, itemKeyOf, shouldResume } from '../../data/item-key';
import { extLabel } from '../detail/versions';
import { useSyncStatus } from '../movies/hooks';
import type { StartRequest } from '../start-play';

type Titled = Pick<Partial<ContentCard>, 'title' | 'originalTitle' | 'year' | 'tmdb'>;

/** The library is movies only, so a series has nothing to look for. */
export function queryOf(card: Titled | undefined, record?: Partial<MetaRecord>): TitleQuery | undefined {
  const known = record?.titles?.length ? record.titles : [record?.title, card?.title, card?.originalTitle];
  const titles = known.filter((t, i): t is string => !!t && known.indexOf(t) === i);
  if (!titles.length) return undefined;
  const tmdb = record?.tmdb ?? card?.tmdb, year = record?.year ?? card?.year;
  return { titles, ...(tmdb !== undefined ? { tmdb } : {}), ...(year !== undefined ? { year } : {}) };
}

/** Matches per card (cards without any are absent). Not deep: one call for all the cards of a screen. */
export async function matchCards(data: DataClient, cards: readonly ContentCard[]): Promise<Map<MetaId, TitleMatch[]>> {
  const asked: ContentCard[] = [], qs: TitleQuery[] = [];
  const seen = new Set<MetaId>();
  for (const c of cards) {
    if (seen.has(c.id) || c.kind !== 'movie') continue;
    seen.add(c.id);
    const q = queryOf(c);
    if (q) { asked.push(c); qs.push(q); }
  }
  const out = new Map<MetaId, TitleMatch[]>();
  if (!qs.length) return out;
  const found = await data.matchTitles(qs);
  asked.forEach((c, i) => { const m = found[i]; if (m?.length) out.set(c.id, m); });
  return out;
}
export const sureOf = (m: readonly TitleMatch[] | undefined): TitleMatch[] => (m ?? []).filter((x) => x.sure);

/** Changes when the movies of any source change (a sync committed, a source came or went): matches are asked again. */
export function useLibraryRev(data: DataClient): number {
  useSyncStatus(data);
  const secs: unknown[] = [];
  for (const r of data.sources()) secs.push(r.id, data.section(r.id, 'movie'));
  const prev = useRef<{ secs: readonly unknown[]; rev: number }>({ secs, rev: 0 });
  const p = prev.current;
  if (p.secs.length !== secs.length || secs.some((x, i) => x !== p.secs[i])) prev.current = { secs, rev: p.rev + 1 };
  return prev.current.rev;
}

export interface LibraryVersion { key: ItemKey; match: TitleMatch; row: RowView; label: string }

/** The rows behind the matches (a row that cannot be read is left out). */
export async function loadVersions(data: DataClient, matches: readonly TitleMatch[]): Promise<LibraryVersion[]> {
  const rows = await Promise.all(matches.map((m) => data.row(m.source, 'movie', m.idx).catch(() => undefined)));
  const out: LibraryVersion[] = [];
  rows.forEach((row, i) => {
    if (!row) return;
    const key = itemKeyOf(row.ref);
    if (!out.some((v) => v.key === key)) out.push({ key, match: matches[i]!, row, label: rowLabel(row) });
  });
  return out;
}

/** Quality tags of the provider name and the container ("4K · MKV"), else the name. */
export function rowLabel(row: RowView): string {
  return [cleanTitle(row.name).tags.join(' '), extLabel(row.containerExt ?? row.ext)].filter(Boolean).join(' · ') || row.name;
}

/** A provider row name for display: "Café Noir (2021) [4K]" → "Café Noir", 2021. (cleanTitle's title is folded and
 *  lower-cased: for matching only.) */
export function displayName(name: string): { title: string; year?: number } {
  const title = name.replace(/\[[^\]]*\]/g, ' ').replace(/\(\s*(?:19|20)\d{2}[^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  const { year } = cleanTitle(name);
  return { title: title || name, ...(year !== undefined ? { year } : {}) };
}

/**
 * The version Play starts: only a sure one that this device does not refuse. First the one left half-way (most recent),
 * then a supported format before an unknown one, then the active source.
 */
export function defaultVersion(versions: readonly LibraryVersion[], playback: PlaybackController, user: DataClient['user'], active: SourceId | undefined): LibraryVersion | undefined {
  let best: LibraryVersion | undefined, bestScore: readonly number[] = [];
  for (const v of versions) {
    if (!v.match.sure) continue;
    const verdict = playback.canPlay(v.row);
    if (verdict === 'no') continue;
    const p = user.progress(v.key);
    const score = [shouldResume(p, user.isWatched(v.key)) ? p!.at : 0, verdict === 'yes' ? 1 : 0, v.row.ref.source === active ? 1 : 0];
    const d = score.findIndex((x, i) => x !== bestScore[i]);
    if (!best || (d >= 0 && score[d]! > bestScore[d]!)) { best = v; bestScore = score; }
  }
  return best;
}

export interface PlayItem { row: RowView; episode?: Episode; /** m3u-only episodes play from their own locator. */ loc?: RowView['loc']; fromStart?: boolean }

/** Starts one movie or episode from an explicit press, then shows the Player. The row may belong to any source. */
export async function playItem(press: StartRequest, data: DataClient, nav: Nav, { row: r, episode, loc, fromStart }: PlayItem): Promise<void> {
  const key = episode ? episodeKeyOf(r.ref, episode.rid) : itemKeyOf(r.ref);
  const p = data.user.progress(key);
  // PlayRequest carries no start offset (§5.18): "start over" resets the stored position the controller resumes from.
  if (fromStart && p) await data.user.setProgress(key, { pos: 0, dur: p.dur, at: Date.now() });
  if (!press.current()) return;
  void data.user.pushHistory(itemKeyOf(r.ref));
  const row = loc ? Object.assign({}, r, { loc, ext: episode?.ext ?? r.ext }) : r;
  await press.play({ ref: r.ref, row, ...(episode ? { episode: { rid: episode.rid, ...(episode.ext !== undefined ? { ext: episode.ext } : {}) } } : {}) });
  if (!press.current()) return;
  press.finish();
  nav.push('player');
}
