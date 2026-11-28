// Live session shared by the Live, Player and Guide screens (module-level zustand store, survives screen pops):
// the channel list the user plays from (zap context for the HUD and the Left overlay), the last channels for '0',
// the selected rail entry (the Guide is scoped to it) and the ItemKey → row index cache.
// SectionView carries no rid column (§5.18), so ItemKey → index is learnt from every RowView a screen resolves.
import { create } from 'zustand';
import type { DataClient, ItemKey, RowView, SourceId } from '../../contracts';

export interface LiveSession {
  source?: SourceId;
  /** Row indexes of the list the user played from, in list order (separators excluded). */
  list: readonly number[];
  /** Section indexes, most recent first: [current, previous, …] (≤ 30). */
  recent: readonly number[];
  /** Rail entry id selected in Live (the Guide opens scoped to it). */
  railId?: string;
  /** Focused list position in Live (restored when the screen remounts). */
  livePos?: number;
  /** Set by the player before nav.back(): the screen it returns to emits nav:back-focused once focused. */
  returning: boolean;
  /** The parental PIN was entered in this session: locked and adult categories are shown. */
  unlocked?: boolean;
}

export const useLiveSession = create<LiveSession>(() => ({ list: [], recent: [], returning: false }));

const keyIndex = new Map<string, number>();
const keyOf = (source: SourceId, rid: RowView['ref']['rid']): ItemKey => `${source}|live|${String(rid)}`;

/** Remembers the index of a resolved row. */
export function rememberRow(i: number, row: RowView): void {
  keyIndex.set(keyOf(row.ref.source, row.ref.rid), i);
  if (keyIndex.size > 4096) keyIndex.delete(keyIndex.keys().next().value as string);
}
/** Remembers the index of an ItemKey found by a lookup. */
export function rememberKey(k: ItemKey, i: number): void {
  keyIndex.set(k, i);
  if (keyIndex.size > 4096) keyIndex.delete(keyIndex.keys().next().value as string);
}
/** Index of a row by its ItemKey, if this session has resolved it. */
export function indexOfKey(k: ItemKey): number | undefined { return keyIndex.get(k); }
export function indexOfRow(row: RowView | undefined): number | undefined {
  return row ? keyIndex.get(keyOf(row.ref.source, row.ref.rid)) : undefined;
}

/** Resolves a row and remembers its index. */
export async function resolveRow(data: DataClient, source: SourceId, i: number): Promise<RowView> {
  const row = await data.row(source, 'live', i);
  rememberRow(i, row);
  return row;
}

/** Records a played channel (for '0' = last channel). */
export function notePlayed(source: SourceId, i: number, list?: readonly number[]): void {
  const s = useLiveSession.getState();
  const recent = s.source === source ? [i, ...s.recent.filter((x) => x !== i)].slice(0, 30) : [i];
  useLiveSession.setState({ source, recent, ...(list ? { list } : {}) });
}

/** The channel before the current one, for '0'. */
export function previousChannel(source: SourceId): number | undefined {
  const s = useLiveSession.getState();
  return s.source === source ? s.recent[1] : undefined;
}

/** Tests only. */
export function resetLiveSession(): void {
  keyIndex.clear();
  useLiveSession.setState({ list: [], recent: [], returning: false, source: undefined, railId: undefined, livePos: undefined, unlocked: false });
}
