// The bridge between public titles and the library (shared by Home, the title page, Search and Detail): what to ask
// data.matchTitles, which version plays by default, what the parental rule lets through, and the one way a movie, an
// episode or a channel starts.
import { useRef } from 'react';
import type { PlayerSource } from '@monktv/player-core';
import { cleanTitle } from '@monktv/source-core';
import type {
  ContentCard, DataClient, Episode, EpisodeKey, ItemKey, ItemRef, MediaKind, MetaId, MetaRecord, Nav, PlaybackController, RowView, ScreenProps, SourceId,
  TitleMatch, TitleQuery,
} from '../../contracts';
import { hiddenIn, isUnlocked, useAccess } from '../../data/access';
import { episodeKeyOf, itemKeyOf, shouldResume } from '../../data/item-key';
import { extLabel } from './versions';
import { useSyncStatus, useUserTick } from '../../hooks/feeds';
import { readChannel } from '../live/session';

export type Kind = ContentCard['kind'];
type Titled = Pick<Partial<ContentCard>, 'title' | 'originalTitle' | 'year' | 'tmdb' | 'kind'>;

// ── The parental rule ────────────────────────────────────────────────────────

/** What decides which rows are hidden: 'open' after the PIN, else the locked groups of every source. */
export function lockKeyOf(data: DataClient): string {
  return isUnlocked() ? 'open' : JSON.stringify(data.sources().map((r) => [r.id, data.user.groups(r.id).locked]));
}
export function useLockKey(data: DataClient): string {
  useAccess((a) => a.unlocked);
  useUserTick(data.user);
  return lockKeyOf(data);
}
/** An answer asked under the key `asked` may be shown under `now`: it may hold rows hidden under any other key. */
export const stillAllowed = (asked: string, now: string): boolean => now === 'open' || asked === now;

export interface RowGuard {
  /** The row may be shown or started at this moment. Call it after every await. */
  ok(): boolean;
  /** ok(), after asking the worker when this thread cannot know. */
  check(row: RowView): Promise<boolean>;
}
/**
 * Guards one library row. The lists of a source that was not active in this session are not on this thread, so its rows
 * are closed until `check`: matchTitles leaves hidden rows out, so a row it finds by its own name is not hidden.
 */
export function rowGuard(data: DataClient, source: SourceId, kind: MediaKind, idx: number): RowGuard {
  let allowed: string | undefined;
  const ok = (): boolean => {
    if (isUnlocked()) return true;
    const s = data.section(source, kind);
    return s ? idx < s.count && !hiddenIn(data, source, s).blocked?.[idx] : allowed !== undefined && allowed === lockKeyOf(data);
  };
  return {
    ok,
    async check(row) {
      if (!ok() && kind !== 'live' && !data.section(source, kind)) {
        const asked = lockKeyOf(data), { year } = cleanTitle(row.name);
        const found = await data.matchTitles([{ kind, titles: [row.name], ...(year !== undefined ? { year } : {}) }], { deep: true }).catch(() => []);
        if (found[0]?.some((m) => m.source === source && m.idx === idx)) allowed = asked;
      }
      return ok();
    },
  };
}

// ── Matches ──────────────────────────────────────────────────────────────────

/** A movie query has no `kind` (the default), so a movie is never looked for among the series, or the other way round. */
export function queryOf(card: Titled | undefined, record?: Partial<MetaRecord>, kind: Kind | undefined = card?.kind): TitleQuery | undefined {
  const known = record?.titles?.length ? record.titles : [record?.title, card?.title, card?.originalTitle];
  const titles = known.filter((t, i): t is string => !!t && known.indexOf(t) === i);
  if (!titles.length) return undefined;
  const tmdb = record?.tmdb ?? card?.tmdb, year = record?.year ?? card?.year;
  return { ...(kind === 'series' ? { kind } : {}), titles, ...(tmdb !== undefined ? { tmdb } : {}), ...(year !== undefined ? { year } : {}) };
}

/** Matches per card (cards without any are absent). Not deep: one call for all the given cards. Hidden rows only when `unlocked`. */
export async function matchCards(data: DataClient, cards: readonly ContentCard[], unlocked: boolean): Promise<Map<MetaId, TitleMatch[]>> {
  const asked: ContentCard[] = [], qs: TitleQuery[] = [];
  const seen = new Set<MetaId>();
  for (const c of cards) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    const q = queryOf(c);
    if (q) { asked.push(c); qs.push(q); }
  }
  const out = new Map<MetaId, TitleMatch[]>();
  if (!qs.length) return out;
  const found = await (unlocked ? data.matchTitles(qs, { unlocked: true }) : data.matchTitles(qs));
  asked.forEach((c, i) => { const m = found[i]; if (m?.length) out.set(c.id, m); });
  return out;
}
export const sureOf = (m: readonly TitleMatch[] | undefined): TitleMatch[] => (m ?? []).filter((x) => x.sure);

/** Changes when the movies or series of any source change (a sync committed, a source came or went): matches are asked again. */
export function useLibraryRev(data: DataClient): number {
  useSyncStatus(data);
  const secs: unknown[] = [];
  for (const r of data.sources()) secs.push(r.id, data.section(r.id, 'movie'), data.section(r.id, 'series'));
  const prev = useRef<{ secs: readonly unknown[]; rev: number }>({ secs, rev: 0 });
  const p = prev.current;
  if (p.secs.length !== secs.length || secs.some((x, i) => x !== p.secs[i])) prev.current = { secs, rev: p.rev + 1 };
  return prev.current.rev;
}

export interface LibraryVersion { key: ItemKey; match: TitleMatch; row: RowView; label: string }

/** The rows behind the matches (a row that cannot be read is left out). */
export async function loadVersions(data: DataClient, matches: readonly TitleMatch[], kind: Kind = 'movie'): Promise<LibraryVersion[]> {
  const rows = await Promise.all(matches.map((m) => data.row(m.source, kind, m.idx).catch(() => undefined)));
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

/** Params of the library page of a row: the source only when it is not the active one. */
export function detailParams(data: DataClient, kind: Kind, source: SourceId, idx: number): NonNullable<ScreenProps['params']> {
  return { kind, idx, ...(source !== data.activeSource() ? { source } : {}) };
}

// ── Starting ─────────────────────────────────────────────────────────────────

export interface PlayServices { data: DataClient; playback: PlaybackController }

/** The newest press opened its stream: shows the Player, or stops it when its row was hidden meanwhile. */
function show({ playback }: PlayServices, nav: Nav, guard: RowGuard | undefined, params?: ScreenProps['params']): void {
  if (!guard || !guard.ok()) void playback.stop();
  else nav.push('player', params);
}

/** Starts a channel from an explicit press, then shows the Player. Never a hidden one. `leave`: the screen is left. */
export async function playChannel(services: PlayServices, nav: Nav, leave: AbortSignal, source: SourceId, idx: number): Promise<void> {
  const guard = rowGuard(services.data, source, 'live', idx), read = readChannel(services.data, source, services.data.section(source, 'live'), idx);
  if (!guard.ok()) return;
  if (await services.playback.play(async (current) => {
    const req = await read(current);
    return guard.ok() ? req : undefined;
  }, leave)) show(services, nav, guard);
}

export interface PlayDirect { ref: ItemRef; name: string; episode?: { season: number; ep: number }; link: PlayerSource; fromStart?: boolean;
  /** The link may be started at this moment. */ allowed(): boolean }
/** The saved position belongs to the title (and the episode), whatever link plays it. */
export const directKey = (ref: ItemRef, e?: PlayDirect['episode']): ItemKey | EpisodeKey => (e ? episodeKeyOf(ref, `${e.season}:${e.ep}`) : itemKeyOf(ref));
/** Starts a link that no library source resolves, from an explicit press, then shows the Player. Not in the history: no
 *  library row could open it again. */
export async function playDirect(services: PlayServices, nav: Nav, leave: AbortSignal, p: PlayDirect): Promise<void> {
  const { user } = services.data, { ref, episode: e } = p, key = directKey(ref, e);
  if (await services.playback.play(async (current) => {
    if (!p.allowed()) return undefined;
    const saved = user.progress(key);
    if (p.fromStart && saved) await user.setProgress(key, { pos: 0, dur: saved.dur, at: Date.now() });
    if (!current() || !p.allowed()) return undefined;
    return { ref, row: { ref, name: p.name, ext: 0 }, direct: p.link, ...(e ? { episode: { rid: `${e.season}:${e.ep}` } } : {}) };
  }, leave)) show(services, nav, { ok: p.allowed, check: () => Promise.resolve(p.allowed()) }, e && { season: e.season, ep: e.ep });
}

export interface PlayItem { row: RowView; /** The row's index in its section. */ idx: number; episode?: Episode; /** m3u-only episodes play from their own locator. */ loc?: RowView['loc']; fromStart?: boolean }

/** Starts one movie or episode (`what` may first have to find it) from an explicit press, then shows the Player. The row
 *  may belong to any source. Never a hidden one. `leave`: the screen is left. */
export async function playItem(services: PlayServices, nav: Nav, leave: AbortSignal,
  what: PlayItem | ((current: () => boolean) => Promise<PlayItem | undefined>)): Promise<void> {
  const { data, playback } = services;
  const shown: { guard?: RowGuard; params?: ScreenProps['params'] } = {};
  if (await playback.play(async (current) => {
    const item = typeof what === 'function' ? await what(current) : what;
    if (!item) return undefined;
    const { row: r, idx, episode, loc, fromStart } = item;
    const guard = shown.guard = rowGuard(data, r.ref.source, r.ref.kind, idx);
    if (episode) shown.params = { season: episode.season, ep: episode.ep };
    if (!await guard.check(r) || !current()) return undefined;
    const key = episode ? episodeKeyOf(r.ref, episode.rid) : itemKeyOf(r.ref);
    const p = data.user.progress(key);
    // PlayRequest carries no start offset (§5.18): "start over" resets the stored position the controller resumes from.
    if (fromStart && p) await data.user.setProgress(key, { pos: 0, dur: p.dur, at: Date.now() });
    if (!current() || !guard.ok()) return undefined;
    void data.user.pushHistory(itemKeyOf(r.ref));
    const row = loc ? Object.assign({}, r, { loc, ext: episode?.ext ?? r.ext }) : r;
    return { ref: r.ref, row, ...(episode ? { episode: { rid: episode.rid, ...(episode.ext !== undefined ? { ext: episode.ext } : {}) } } : {}) };
  }, leave)) show(services, nav, shown.guard, shown.params);
}
