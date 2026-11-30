// Live session shared by the Live, Player and Guide screens (module-level, survives screen pops): the channel list the
// user plays from (zap context for the HUD and the Left overlay), the last channels for '0', the selected rail entry (the
// Guide is scoped to it) and the channel focused in Live.
// A row index means something in one SectionView only: every commit makes a new object, and its rows may have moved. So
// the index of an ItemKey is cached per section, the played channels are kept by key, and followSections() moves the rest
// to the new section, or drops it: an old index never selects another channel. SectionView has no rid column (§5.18): a
// key is learnt from the rows a screen resolves, or looked up (learnKeys). None of this asks the provider anything.
import { create } from 'zustand';
import type { DataClient, ItemKey, ItemRef, PlaybackController, ReadTarget, RowView, SectionView, SourceId } from '../../contracts';
import { RowFlag } from '../../contracts';
import { hiddenIn, isBlocked, lockNow } from '../../data/access';
import { itemKeyOf } from '../../data/item-key';
import { liveKeyPrefix, moveRailId, railRows } from './rail';

/** The channel focused in Live: a row of `section`. */
export interface LivePlace { source: SourceId; section: SectionView; idx: number }

export interface LiveSession {
  source?: SourceId;
  /** Row indexes of the list the user played from, in list order (separators excluded). */
  list: readonly number[];
  /** Section indexes, most recent first: [current, previous, …] (≤ 30). */
  recent: readonly number[];
  /** Rail entry id selected in Live (the Guide opens scoped to it). */
  railId?: string;
  /** Focused channel in Live (restored when the screen remounts). */
  place?: LivePlace;
  /** Set by the player before nav.back(): the screen it returns to emits nav:back-focused once focused. */
  returning: boolean;
}

export const useLiveSession = create<LiveSession>(() => ({ list: [], recent: [], returning: false }));

const MAX_KEYS = 4096, MAX_RECENT = 30;
let client: DataClient | undefined;
let keyIndexes = new WeakMap<SectionView, Map<string, number>>();
/** The section the indexes of each source belong to. */
const followed = new Map<SourceId, SectionView>();
/** Played channels, newest first. A number is a row of the followed section whose key is not known. */
let played: readonly (ItemKey | number)[] = [];
/** Rail entry of `list`. */
let listRail = 'all';
/** After a refresh, when every channel of `list` is known by key (Favorites, History). */
let listKeys: readonly ItemKey[] | undefined;

const sectionOf = (source: SourceId | undefined): SectionView | undefined => (source ? client?.section(source, 'live') : undefined);

function remember(s: SectionView, k: ItemKey, i: number): void {
  let m = keyIndexes.get(s);
  if (!m) keyIndexes.set(s, m = new Map());
  m.set(k, i);
  if (m.size > MAX_KEYS) m.delete(m.keys().next().value as string);
}
/** Index in `s` of a channel, if this session has found it there. */
export const indexOfKey = (k: ItemKey, s: SectionView | undefined): number | undefined => (s ? keyIndexes.get(s)?.get(k) : undefined);
/** Index of a row in its current section, if this session has found it there. */
export function indexOfRow(row: RowView | undefined): number | undefined {
  return row ? indexOfKey(itemKeyOf(row.ref), sectionOf(row.ref.source)) : undefined;
}
function keysByIndex(s: SectionView): Map<number, ItemKey> {
  const out = new Map<number, ItemKey>();
  keyIndexes.get(s)?.forEach((i, k) => out.set(i, k as ItemKey));
  return out;
}
/** Key of a row of `s`, if this session knows it. */
export const keyAt = (s: SectionView, i: number): ItemKey | undefined => keysByIndex(s).get(i);

/** Resolves a row and remembers its index. */
export async function resolveRow(data: DataClient, source: SourceId, i: number): Promise<RowView> {
  followSections(data);
  const s = data.section(source, 'live');
  const row = await data.row(source, 'live', i);
  // An answer from before or after a refresh says nothing about the rows of the other section.
  if (s && data.section(source, 'live') === s) remember(s, itemKeyOf(row.ref), i);
  return row;
}

/** Reads row `i` of `s` for playback.play(): nothing when the lock closed, or a refresh replaced `s` (its number may be
 *  another channel now), before its row was read. `note` runs only for a press that is still the newest. */
export const readChannel = (data: DataClient, source: SourceId, s: SectionView | undefined, i: number, note?: () => void): ReadTarget => async (current) => {
  if (data.section(source, 'live') !== s) return undefined;
  const row = await resolveRow(data, source, i);
  if (!current() || data.section(source, 'live') !== s || isBlocked(data, source, 'live', i)) return undefined;
  if (note) note();
  return { ref: row.ref, row, idx: i };
};

/** Looks up the keys whose index in `s` is not known yet; true when there were any. With a rid lookup (the worker's
 *  rid → index map) each key is asked directly; without one, rows are scanned in chunks until every key is found. */
export async function learnKeys(data: DataClient, source: SourceId, s: SectionView, keys: readonly ItemKey[], signal: { aborted: boolean }, chunk = 128): Promise<boolean> {
  const p = liveKeyPrefix(source);
  const missing = new Set(keys.filter((k) => k.startsWith(p) && indexOfKey(k, s) === undefined));
  if (!missing.size) return false;
  const current = (): boolean => data.section(source, 'live') === s;
  const lookup = (data as DataClient & { indexOf?: (ref: ItemRef) => number | Promise<number> }).indexOf;
  if (typeof lookup === 'function') {
    await Promise.all(Array.from(missing).map(async (k) => {
      const i = await lookup.call(data, { source, kind: 'live', rid: k.slice(p.length) });
      if (i >= 0 && i < s.count && current()) remember(s, k, i);
    }));
    return true;
  }
  for (let start = 0; start < s.count && missing.size && !signal.aborted && current(); start += chunk) {
    const idx: number[] = [];
    for (let i = start; i < Math.min(s.count, start + chunk); i++) if (!(s.flags[i]! & RowFlag.separator)) idx.push(i);
    const rows = await Promise.all(idx.map((i) => resolveRow(data, source, i)));
    for (const r of rows) missing.delete(itemKeyOf(r.ref));
  }
  return true;
}

const same = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((x, k) => x === b[k]);

/** Recomputes `recent` (and a list kept by key) from what is known now. */
function publish(): void {
  const st = useLiveSession.getState(), s = sectionOf(st.source);
  const indexes = (keys: readonly (ItemKey | number)[]): number[] => {
    const out: number[] = [];
    for (const k of keys) {
      const i = typeof k === 'number' ? k : indexOfKey(k, s);
      if (i !== undefined && out.indexOf(i) < 0) out.push(i);
    }
    return out;
  };
  const recent = indexes(played), list = listKeys ? indexes(listKeys) : st.list;
  if (!same(recent, st.recent) || (list !== st.list && !same(list, st.list))) useLiveSession.setState({ recent, list });
}

function learnPlayed(data: DataClient, source: SourceId, s: SectionView, more: readonly ItemKey[] = []): void {
  const keys = played.filter((k): k is ItemKey => typeof k !== 'number').concat(listKeys ?? [], more);
  learnKeys(data, source, s, keys, { aborted: false }).then((asked) => { if (asked && sectionOf(source) === s) publish(); }, () => undefined);
}

const watched = new WeakSet<object>();
/** Keeps this session on the current sections; from the first call it also hears every refresh. */
export function followSections(data: DataClient): void {
  client = data;
  if (!watched.has(data)) {
    watched.add(data);
    data.sync.on(() => { if (client === data) followSections(data); });
  }
  const active = data.activeSource(), { source } = useLiveSession.getState();
  for (const src of source && source !== active ? [active, source] : [active]) {
    const next = src ? data.section(src, 'live') : undefined;
    if (!src || !next) continue;
    const old = followed.get(src);
    if (old === next) continue;
    followed.set(src, next);
    if (old) moveTo(data, src, old, next, src === active);
  }
}

function moveTo(data: DataClient, src: SourceId, old: SectionView, next: SectionView, active: boolean): void {
  const st = useLiveSession.getState();
  const patch: Partial<LiveSession> = {};
  if (active && st.railId !== undefined) patch.railId = moveRailId(old, next, st.railId) ?? 'all';
  const keys = keysByIndex(old);
  if (st.source === src) {
    played = played.map((k) => (typeof k === 'number' ? keys.get(k) : k)).filter((k): k is ItemKey => k !== undefined);
    const rail = moveRailId(old, next, listRail);
    const rows = st.list.length && rail !== undefined ? railRows(next, rail) : undefined;
    if (rows) listKeys = undefined;
    else if (!listKeys) {
      const byKey = st.list.map((i) => keys.get(i));
      if (byKey.every((k) => k !== undefined)) listKeys = byKey as ItemKey[];
    }
    patch.recent = [];
    const { blocked } = hiddenIn(data, src, next);
    patch.list = rows ? (blocked ? rows.filter((i) => !blocked[i]) : rows) : [];
    if (rail !== undefined) listRail = rail;
  }
  useLiveSession.setState(patch);
  const focused = st.place && st.place.source === src ? keyAt(st.place.section, st.place.idx) : undefined;
  if (st.source === src) publish();
  learnPlayed(data, src, next, focused ? [focused] : []);
}

/** Where a channel is in `s`, when that is known. One whose key is not known (focused a moment before a refresh) is found
 *  by its name, when it is the only one. */
export function placeIn({ section: old, idx }: LivePlace, s: SectionView): number | undefined {
  if (old === s) return idx;
  const key = keyAt(old, idx);
  if (key) return indexOfKey(key, s);
  const name = old.name(idx);
  // Usually it has not moved. Reading every name takes hundreds of ms on a TV, and a sync replaces the section many times.
  if (idx < s.count && s.name(idx) === name) return idx;
  let found: number | undefined;
  for (let i = 0; i < s.count; i++) {
    if (s.name(i) !== name) continue;
    if (found !== undefined) return undefined;
    found = i;
  }
  return found;
}

function record(source: SourceId, entry: ItemKey | number): void {
  const st = useLiveSession.getState();
  const s = sectionOf(source);
  const at = (k: ItemKey | number): number | undefined => (typeof k === 'number' ? k : indexOfKey(k, s));
  const i = at(entry);
  if (st.source !== source) { played = []; listKeys = undefined; useLiveSession.setState({ source, list: [] }); }
  played = [entry].concat(played.filter((k) => k !== entry && (i === undefined || at(k) !== i))).slice(0, MAX_RECENT);
}

/** Records a played channel (for '0' = last channel). */
export function notePlayed(source: SourceId, i: number, list?: readonly number[]): void {
  const s = sectionOf(source);
  record(source, (s && keyAt(s, i)) ?? i);
  if (list) {
    listKeys = undefined;
    listRail = useLiveSession.getState().railId ?? 'all';
    useLiveSession.setState({ list });
  }
  publish();
}

/** Every live channel that starts counts for '0' and the recent channels, whatever started it (Home, Search, CH±). */
export function followPlayback(data: DataClient, playback: PlaybackController): void {
  followSections(data);
  if (watched.has(playback)) return;
  watched.add(playback);
  let last: ItemRef | undefined;
  const see = (ref: ItemRef | undefined): void => {
    const same = ref && last && ref.source === last.source && ref.kind === last.kind && String(ref.rid) === String(last.rid);
    if (same || client !== data) return;
    last = ref;
    if (!ref || ref.kind !== 'live') return;
    record(ref.source, itemKeyOf(ref));
    publish();
    const s = sectionOf(ref.source);
    if (s) learnPlayed(data, ref.source, s);
  };
  see(playback.state().ref);
  playback.on((st) => see(st.ref));
}

/** The channel before the current one that may be shown, for '0'. */
export function previousChannel(source: SourceId, blocked?: Uint8Array): number | undefined {
  if (useLiveSession.getState().source !== source) return undefined;
  const s = sectionOf(source);
  for (const k of played.slice(1)) {
    const i = typeof k === 'number' ? k : indexOfKey(k, s);
    if (i !== undefined && (!blocked || !blocked[i])) return i;
  }
  return undefined;
}

/** Tests only. */
export function resetLiveSession(): void {
  client = undefined;
  keyIndexes = new WeakMap();
  followed.clear();
  played = [];
  listRail = 'all';
  listKeys = undefined;
  useLiveSession.setState({ list: [], recent: [], returning: false, source: undefined, railId: undefined, place: undefined });
  lockNow();
}
