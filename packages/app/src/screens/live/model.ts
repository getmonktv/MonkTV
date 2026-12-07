// Live TV, pure parts: the rail (Favourites, Recent, then each source and its groups in the user's order), the rows of
// a rail entry, channel numbers and number entry, channel and category matching, and the now/next batcher that reads
// the guide only for mounted rows after a short rest. No list of channels is in memory: a source's ChannelList keeps
// counts and runs of its categories, and a list of rows (Rows) reads the channels it shows page by page.
import { createStore, type StoreApi } from 'zustand/vanilla';
import {
  channelLabel,
  foldText,
  type Channel,
  type ChannelList,
  type Guide,
  type Programme,
  type Source,
} from '@monktv/sources';
import { groupHidden, groupShut, orderNames, type GroupPrefs, type OpenGroups } from '../../state/settings';
import type { ProgrammeResult } from '../search/model';

/** One source's channels and guide, as loaded for Live, the Guide and Search. */
export interface SourceLive {
  source: Source;
  /** In the provider's order, adult channels and hidden groups included: counts in memory, channels in storage. */
  list: ChannelList;
  /** Undefined while it loads; null when the source has none or it failed. */
  guide?: Guide | null;
}

/** A channel row: what to play and what to show. `key` is the user-state key (`live:<source>:<channel>`). */
export interface LiveRow {
  key: string;
  source: Source;
  channel: Channel;
  /** The provider's number, else the position in the source's whole list (1-based). */
  num: number;
  /** Its position in the source's list. */
  pos: number;
}

/** 'search' is Live's own entry on wide screens (channels and the guide), never in `buildRail`. */
export type RailKind = 'search' | 'fav' | 'recent' | 'all' | 'group';

export interface RailEntry {
  /** 'search', 'fav', 'recent', 'all:<source>', 'g:<source>:<group>'. Stable across reloads. */
  id: string;
  kind: RailKind;
  label: string;
  count: number;
  sourceId?: string;
  group?: string;
  /** A group under its source's entry (several sources). */
  indent?: boolean;
  /** A locked group: 'shut' until the profile's PIN opens it this session (its channels are in no list), then 'open'. */
  lock?: 'shut' | 'open';
}

export interface RailLabels {
  favourites: string;
  recent: string;
  all: string;
}

type Groups = Readonly<Record<string, GroupPrefs>>;
const NO_GROUPS: Groups = {};
const NO_OPEN: OpenGroups = {};

export const liveKey = (sourceId: string, channelId: string): string => `live:${sourceId}:${channelId}`;
/** A channel key's source id and channel id. */
export function keyParts(key: string): { sourceId: string; id: string } | undefined {
  const i = key.indexOf(':', 5);
  return key.startsWith('live:') && i > 5 ? { sourceId: key.slice(5, i), id: key.slice(i + 1) } : undefined;
}

/** The positions of the channels the user keeps (Favourites, Recent) in their source's list: found once per list
 *  (an index, no page read), so these lists and their counts need no channel in memory. −1: no longer in the list. */
export const known = new Map<string, number>();

const made = new WeakMap<Channel, LiveRow>();
/** The row of a channel read from its source's list (one object per channel read). */
export function liveRow(source: Source, channel: Channel): LiveRow {
  let r = made.get(channel);
  if (!r || r.source !== source) {
    const key = liveKey(source.entry.id, channel.id);
    const pos = channel.pos ?? known.get(key) ?? -1;
    r = { key, source, channel, num: channel.number ?? pos + 1, pos };
    made.set(channel, r);
  }
  return r;
}

/** Where a source's channel is in its list: as read, else as found for the channels the user keeps. */
const posOf = (sourceId: string, c: Channel): number => c.pos ?? known.get(liveKey(sourceId, c.id)) ?? -1;

/** A list of rows read on demand: what TV, the player's list and CH± walk. A row whose page is not in memory is
 *  undefined (a placeholder shows) until `get` read it. */
export interface Rows {
  readonly length: number;
  /** The row at `i` when its page is in memory. */
  at(i: number): LiveRow | undefined;
  /** Reads the row at `i`. */
  get(i: number): Promise<LiveRow | undefined>;
  /** The source and position at `i`, without reading. */
  where(i: number): { d: SourceLive; pos: number } | undefined;
  /** Where the channel at `pos` of source `sourceId` is in this list, −1 when not. */
  indexAt(sourceId: string, pos: number): number;
  /** Where a source's channel is in this list (by its position), −1 when not. */
  indexOf(sourceId: string, channel: Channel): number;
  /** Reads the page of the row at `i` when it is not in memory (RowList's onAhead: before the view reaches it). */
  prefetch(i: number): void;
  /** The provider tag every row has ("IT" on an all-Italian list): then no row shows it. */
  readonly tag: string | undefined;
  /** A row keeps catch-up. */
  readonly catchup: boolean;
}

abstract class BaseRows implements Rows {
  abstract readonly length: number;
  abstract readonly tag: string | undefined;
  abstract readonly catchup: boolean;
  abstract where(i: number): { d: SourceLive; pos: number } | undefined;
  abstract indexAt(sourceId: string, pos: number): number;
  at(i: number): LiveRow | undefined {
    const w = this.where(i);
    const c = w ? w.d.list.peek(w.pos) : undefined;
    return c && w ? liveRow(w.d.source, c) : undefined;
  }
  readonly prefetch = (i: number): void => {
    const w = this.where(i);
    if (w && !w.d.list.peek(w.pos)) void w.d.list.read(w.pos);
  };
  async get(i: number): Promise<LiveRow | undefined> {
    const w = this.where(i);
    const c = w ? await w.d.list.read(w.pos) : undefined;
    return c && w ? liveRow(w.d.source, c) : undefined;
  }
  indexOf(sourceId: string, channel: Channel): number {
    const i = this.indexAt(sourceId, posOf(sourceId, channel));
    // A position of another list (a sync moved the channels): not this channel.
    const r = i >= 0 ? this.at(i) : undefined;
    return r && r.channel.id !== channel.id ? -1 : i;
  }
}

/** Positions of one source by runs: [start, length] pairs in order. */
class RunRows extends BaseRows {
  readonly length: number;
  /** Rows before each run. */
  private readonly before: Int32Array;
  constructor(
    private readonly d: SourceLive,
    private readonly runs: Int32Array,
    readonly tag: string | undefined,
    readonly catchup: boolean,
  ) {
    super();
    this.before = new Int32Array(runs.length / 2);
    let n = 0;
    for (let k = 0; k < runs.length; k += 2) {
      this.before[k / 2] = n;
      n += runs[k + 1]!;
    }
    this.length = n;
  }
  where(i: number): { d: SourceLive; pos: number } | undefined {
    if (i < 0 || i >= this.length) return undefined;
    const b = this.before;
    let lo = 0,
      hi = b.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (b[mid]! <= i) lo = mid + 1;
      else hi = mid;
    }
    const k = lo - 1;
    return { d: this.d, pos: this.runs[k * 2]! + i - b[k]! };
  }
  indexAt(sourceId: string, pos: number): number {
    if (sourceId !== this.d.source.entry.id || pos < 0) return -1;
    const r = this.runs;
    let lo = 0,
      hi = r.length / 2;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (r[mid * 2]! <= pos) lo = mid + 1;
      else hi = mid;
    }
    const k = lo - 1;
    return k >= 0 && pos < r[k * 2]! + r[k * 2 + 1]! ? this.before[k]! + pos - r[k * 2]! : -1;
  }
}

/** Rows given one by one (Favourites, Recent, results). */
class ItemRows extends BaseRows {
  constructor(
    private readonly items: ReadonlyArray<{ d: SourceLive; pos: number }>,
    readonly tag: string | undefined,
  ) {
    super();
  }
  get length(): number {
    return this.items.length;
  }
  get catchup(): boolean {
    return this.items.some((x, i) => {
      const r = this.at(i);
      return r ? (r.channel.catchupDays ?? 0) > 0 : x.d.list.buckets.catchup[x.d.list.bucketAt(x.pos)]! > 0;
    });
  }
  where(i: number): { d: SourceLive; pos: number } | undefined {
    return this.items[i];
  }
  indexAt(sourceId: string, pos: number): number {
    return this.items.findIndex((x) => x.pos === pos && x.d.source.entry.id === sourceId);
  }
}

export const NO_ROWS: Rows = new ItemRows([], undefined);
/** Rows of channels already read (Search's results, tests). */
export function rowsOf(rows: readonly LiveRow[]): Rows {
  const by = new Map<Source, SourceLive>();
  const items = rows.map((r) => {
    let d = by.get(r.source);
    if (!d) {
      d = { source: r.source, list: holding(rows.filter((x) => x.source === r.source)) };
      by.set(r.source, d);
    }
    return { d, pos: r.pos };
  });
  return new ItemRows(items, commonTag(rows.map((r) => r.channel.name)));
}
/** A stand-in list that holds rows already read. */
function holding(rows: readonly LiveRow[]): ChannelList {
  const at = new Map(rows.map((r) => [r.pos, r.channel]));
  const none = new Int32Array(0);
  return {
    count: 0,
    groups: [],
    buckets: { count: none, catchup: none, first: none, tag: [] },
    runs: none,
    bucketAt: () => 0,
    withNumber: (n) => rows.filter((r) => r.num === n).map((r) => r.pos),
    peek: (pos) => at.get(pos),
    read: async (pos) => at.get(pos),
    find: async (ids) => ids.map((id) => rows.find((r) => r.channel.id === id)?.pos ?? -1),
    search: async () => [],
  };
}

/** Per source: which buckets (ChannelList.buckets) show, under the user's rules. */
interface Shown {
  d: SourceLive;
  /** 1 a bucket that shows. */
  show: Uint8Array;
  /** Channels shown. */
  count: number;
  /** Locked groups still shut, with their channels (adult ones only when shown). */
  shut?: Map<string, number>;
}

/** What shows of every source: adult channels unless shown, the groups the user hid and the locked groups not opened
 *  this session are left out (`shut` counts the last ones' channels). Numbers stay the provider's, so a number always
 *  reaches the same channel and never a hidden one. */
export interface LiveIndex {
  sources: readonly SourceLive[];
  of: ReadonlyMap<string, Shown>;
  /** Channels shown in every source. */
  count: number;
}

export function liveIndex(
  data: readonly SourceLive[],
  showAdult: boolean,
  groups: Groups = NO_GROUPS,
  open: OpenGroups = NO_OPEN,
): LiveIndex {
  const of = new Map<string, Shown>();
  let total = 0;
  for (const d of data) {
    const sid = d.source.entry.id;
    const prefs = groups[sid];
    const opened = open[sid];
    const { count } = d.list.buckets;
    const show = new Uint8Array(count.length);
    let n = 0;
    let shut: Map<string, number> | undefined;
    d.list.groups.forEach((name, gi) => {
      const group = name || undefined;
      if (groupHidden(group, prefs)) return;
      const c = count[gi * 2]! + (showAdult ? count[gi * 2 + 1]! : 0);
      if (groupShut(group, prefs, opened)) {
        if (c) (shut ??= new Map()).set(name, c);
        return;
      }
      show[gi * 2] = 1;
      if (showAdult) show[gi * 2 + 1] = 1;
      n += c;
    });
    of.set(sid, shut ? { d, show, count: n, shut } : { d, show, count: n });
    total += n;
  }
  return { sources: data, of, count: total };
}

/** Whether the channel at `pos` of source `sid` shows. */
export function shows(idx: LiveIndex, sid: string, pos: number): boolean {
  const s = idx.of.get(sid);
  return !!s && pos >= 0 && pos < s.d.list.count && s.show[s.d.list.bucketAt(pos)] === 1;
}

/** The common tag of the buckets given (undefined when they differ or one has none). */
function bucketTag(list: ChannelList, buckets: readonly number[]): string | undefined {
  let tag: string | undefined;
  for (const b of buckets) {
    if (!list.buckets.count[b]) continue;
    const t = list.buckets.tag[b];
    if (!t || (tag !== undefined && t !== tag)) return undefined;
    tag = t;
  }
  return tag;
}

/** The rows of one source whose bucket passes `pick`, as runs. */
function sourceRows(s: Shown, pick: (b: number) => boolean): Rows {
  const r = s.d.list.runs;
  const out: number[] = [];
  const used = new Set<number>();
  for (let k = 0, at = 0; k < r.length; k += 2) {
    const b = r[k]!,
      len = r[k + 1]!;
    if (s.show[b] && pick(b)) {
      used.add(b);
      const n = out.length;
      if (n && out[n - 2]! + out[n - 1]! === at) out[n - 1]! += len;
      else out.push(at, len);
    }
    at += len;
  }
  const b = Array.from(used);
  return new RunRows(
    s.d,
    Int32Array.from(out),
    bucketTag(s.d.list, b),
    b.some((x) => s.d.list.buckets.catchup[x]! > 0),
  );
}

/** A source's channels shown (All channels). */
export function allOf(idx: LiveIndex, sid: string): Rows {
  const s = idx.of.get(sid);
  return s ? sourceRows(s, () => true) : NO_ROWS;
}

/** Keys of channels the user keeps that show, with where they are, in the order given. */
function keptRows(idx: LiveIndex, keys: readonly string[], names?: (key: string) => string | undefined): Rows {
  const items: Array<{ d: SourceLive; pos: number }> = [];
  const shown: string[] = [];
  for (const k of keys) {
    const p = keyParts(k);
    const pos = known.get(k);
    if (!p || pos === undefined || !shows(idx, p.sourceId, pos)) continue;
    items.push({ d: idx.of.get(p.sourceId)!.d, pos });
    shown.push(names?.(k) ?? '');
  }
  return new ItemRows(items, commonTag(shown));
}

/** Favourites and Recent (only when they have channels), then each source with its groups in the user's order. Locked
 *  groups still shut are listed only `withShut` (TV's categories, where the PIN opens them). */
export function buildRail(
  idx: LiveIndex,
  favs: readonly string[],
  recent: readonly string[],
  l: RailLabels,
  groups: Groups = NO_GROUPS,
  withShut = false,
): RailEntry[] {
  const out: RailEntry[] = [];
  const nf = keptRows(idx, favs).length,
    nr = keptRows(idx, recent).length;
  if (nf) out.push({ id: 'fav', kind: 'fav', label: l.favourites, count: nf });
  if (nr) out.push({ id: 'recent', kind: 'recent', label: l.recent, count: nr });
  const many = idx.sources.filter((d) => (idx.of.get(d.source.entry.id)?.count ?? 0) > 0).length > 1;
  for (const d of idx.sources) {
    const sid = d.source.entry.id;
    const s = idx.of.get(sid)!;
    const shut = withShut ? s.shut : undefined;
    if (!s.count && !shut) continue;
    if (s.count)
      out.push({
        id: `all:${sid}`,
        kind: 'all',
        label: many ? d.source.entry.name : l.all,
        count: s.count,
        sourceId: sid,
      });
    const { count, first } = d.list.buckets;
    // Groups by their first channel shown; with shut ones, by their first channel of all (the provider's order).
    const listed: Array<{ name: string; n: number; at: number }> = [];
    d.list.groups.forEach((name, gi) => {
      if (!name) return;
      const n = s.show[gi * 2]
        ? count[gi * 2]! + (s.show[gi * 2 + 1] ? count[gi * 2 + 1]! : 0)
        : (shut?.get(name) ?? 0);
      if (!n) return;
      const firsts = shut
        ? [first[gi * 2]!, first[gi * 2 + 1]!]
        : [s.show[gi * 2] && count[gi * 2] ? first[gi * 2]! : -1, s.show[gi * 2 + 1] ? first[gi * 2 + 1]! : -1];
      const at = Math.min(...firsts.filter((x) => x >= 0));
      listed.push({ name, n, at });
    });
    listed.sort((a, b) => a.at - b.at);
    const counts = new Map(listed.map((x) => [x.name, x.n]));
    const locked = groups[sid]?.locked ?? [];
    for (const group of orderNames(
      listed.map((x) => x.name),
      groups[sid]?.order,
    )) {
      const e: RailEntry = {
        id: `g:${sid}:${group}`,
        kind: 'group',
        label: group,
        count: counts.get(group)!,
        sourceId: sid,
        group,
      };
      if (many) e.indent = true;
      if (locked.indexOf(group) >= 0) e.lock = shut?.has(group) ? 'shut' : 'open';
      out.push(e);
    }
  }
  return out;
}

/** The rows a rail entry lists, in the order the user sees them (also the order CH± walks). `names`: the name each
 *  kept channel was saved with (Favourites, Recent), for their common tag. */
export function rowsFor(
  entry: RailEntry | undefined,
  idx: LiveIndex,
  favs: readonly string[],
  recent: readonly string[],
  names?: (key: string) => string | undefined,
): Rows {
  if (!entry) return NO_ROWS;
  if (entry.kind === 'fav') return keptRows(idx, favs, names);
  if (entry.kind === 'recent') return keptRows(idx, recent, names);
  const s = idx.of.get(entry.sourceId ?? '');
  if (!s) return NO_ROWS;
  if (entry.kind === 'all') return sourceRows(s, () => true);
  const gi = s.d.list.groups.indexOf(entry.group ?? '');
  return gi > 0 ? sourceRows(s, (b) => b >> 1 === gi) : NO_ROWS;
}

/** The channel with this number: in the list shown first, then in its source, then in any source. */
export function findByNumber(
  n: number,
  shown: Rows,
  idx: LiveIndex,
  sourceId: string | undefined,
): { d: SourceLive; pos: number } | undefined {
  let best = -1;
  for (const d of idx.sources)
    for (const pos of d.list.withNumber(n)) {
      const i = shown.indexAt(d.source.entry.id, pos);
      if (i >= 0 && (best < 0 || i < best)) best = i;
    }
  if (best >= 0) return shown.where(best);
  const first = (d: SourceLive | undefined): { d: SourceLive; pos: number } | undefined => {
    if (!d) return undefined;
    const pos = d.list.withNumber(n).find((p) => shows(idx, d.source.entry.id, p));
    return pos === undefined ? undefined : { d, pos };
  };
  const mine = sourceId ? first(idx.of.get(sourceId)?.d) : undefined;
  if (mine) return mine;
  for (const d of idx.sources) {
    const hit = first(d);
    if (hit) return hit;
  }
  return undefined;
}

// ── Names ──

/** The provider tag every name has ("IT" on an all-Italian list): then no row shows it. */
export function commonTag(names: readonly string[]): string | undefined {
  const tag = names.length ? channelLabel(names[0]!).tag : undefined;
  if (!tag) return undefined;
  for (const n of names) if (channelLabel(n).tag !== tag) return undefined;
  return tag;
}

const lettered = (c: string): boolean => c.toLowerCase() !== c.toUpperCase() || (c >= '0' && c <= '9');

/** What a logo plate shows without a logo: the first letters of the first two words of the name ("AU"). */
export function monogram(name: string): string {
  let out = '';
  for (const w of channelLabel(name).name.split(/\s+/)) {
    for (const c of w)
      if (lettered(c)) {
        out += c.toUpperCase();
        break;
      }
    if (out.length === 2) break;
  }
  return out;
}

// ── Matching ──

export interface ChannelMatch {
  row: LiveRow;
  rank: number;
}

/** The channels shown whose number or name matches `query` (ChannelList.search's ranks), best first, in the sources'
 *  order and list order inside a rank, at most `limit`. Reads the stored lists with pauses. */
export async function searchChannels(
  idx: LiveIndex,
  query: string,
  limit: number,
  signal: AbortSignal,
): Promise<ChannelMatch[]> {
  if (!foldText(query) || limit <= 0) return [];
  const per = await Promise.all(
    idx.sources.map(async (d) => {
      const sid = d.source.entry.id;
      const found = await d.list.search(query, limit, (pos) => shows(idx, sid, pos), signal);
      return found.map((m) => ({ row: liveRow(d.source, m.channel), rank: m.rank }));
    }),
  );
  const all: ChannelMatch[] = ([] as ChannelMatch[]).concat(...per);
  // Stable: the sources' order, then list order, inside a rank.
  return all
    .map((m, i) => ({ m, i }))
    .sort((a, b) => a.m.rank - b.m.rank || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.m);
}

/** A word of flags, emoji or symbols ("🇮🇹", "★"): a label's decoration, not its start. */
function symbolWord(w: string): boolean {
  for (let i = 0; i < w.length; i++) {
    const c = w.charCodeAt(i);
    if (!((c >= 0xd800 && c <= 0xdfff) || (c >= 0x2000 && c <= 0x2bff) || c === 0xfe0f)) return false;
  }
  return true;
}

/** How a category's name matches a folded query: 0 it starts with it, 1 it has every word, -1 no match. Leading flags,
 *  emoji or symbols are not its start. The one rule of every category filter (Live, Search, Settings). */
export function groupMatch(name: string, q: string): -1 | 0 | 1 {
  const parts = foldText(name).split(' ');
  while (parts.length && symbolWord(parts[0]!)) parts.shift();
  const key = parts.join(' ');
  if (!q.split(' ').every((w) => key.indexOf(w) >= 0)) return -1;
  return key.indexOf(q) === 0 ? 0 : 1;
}

/** The rail entries whose name has every word of `query`: those that start with it first. Favourites, Recent and the
 *  sources' entries stay only when they match too. */
export function matchGroups(entries: readonly RailEntry[], query: string): RailEntry[] {
  const q = foldText(query);
  if (!q) return entries.slice();
  const first: RailEntry[] = [],
    then: RailEntry[] = [];
  for (const e of entries) {
    const m = groupMatch(e.label, q);
    if (m >= 0) (m ? then : first).push(e);
  }
  return first.concat(then);
}

// ── Live's search: channels and the guide ──

/** What Live's list shows while it searches: a channel, a programme of the guide, or "Search … everywhere". */
export type LiveItem = LiveRow | { hit: ProgrammeResult } | { everywhere: string };
export const isRow = (x: LiveItem): x is LiveRow => 'key' in x;
/** The channel an item is about (none for "everywhere"). */
export const rowOf = (x: LiveItem | undefined): LiveRow | undefined =>
  !x ? undefined : 'key' in x ? x : 'hit' in x ? x.hit.row : undefined;
/** At most this many channels; programmes keep Search's caps. */
export const LIVE_CHANNELS = 50;
const LIVE_PROGRAMMES = 40;

/** Channels, then programmes on now, then later ones, then "everywhere" (when there is a query). */
export function liveSearchItems(
  channels: readonly ChannelMatch[],
  progs: { onNow: readonly ProgrammeResult[]; later: readonly ProgrammeResult[] } | undefined,
  q: string,
): LiveItem[] {
  const out: LiveItem[] = channels.slice(0, LIVE_CHANNELS).map((m) => m.row);
  if (progs) {
    for (const hit of progs.onNow.slice(0, LIVE_PROGRAMMES)) out.push({ hit });
    for (const hit of progs.later.slice(0, LIVE_PROGRAMMES)) out.push({ hit });
  }
  const query = q.trim();
  if (query) out.push({ everywhere: query });
  return out;
}

// ── Number entry ──

export interface NumberEntry {
  /** What was typed, and a number no channel has (shown for a moment). */
  readonly store: StoreApi<{ digits: string; missing?: string }>;
  /** A digit key. '0' with nothing typed recalls the previous channel. */
  digit(d: string): void;
  /** OK: commits what was typed; false when nothing was. */
  ok(): boolean;
  /** Back: forgets what was typed; false when nothing was. */
  clear(): boolean;
  dispose(): void;
}

const NUMBER_MAX = 5;
const MISSING_MS = 1500;

/** Digits, then OK or `restMs` of rest, open a channel by number (`commit` says whether a channel has it). */
export function createNumberEntry(o: { commit(n: number): boolean; recall(): void; restMs?: number }): NumberEntry {
  const store = createStore<{ digits: string; missing?: string }>(() => ({ digits: '' }));
  let rest: ReturnType<typeof setTimeout> | undefined;
  let shown: ReturnType<typeof setTimeout> | undefined;
  const stop = (): void => {
    if (rest !== undefined) clearTimeout(rest);
    rest = undefined;
  };
  const commit = (): boolean => {
    const d = store.getState().digits;
    stop();
    if (!d) return false;
    store.setState({ digits: '' });
    if (o.commit(Number(d))) return true;
    store.setState({ missing: d });
    if (shown !== undefined) clearTimeout(shown);
    shown = setTimeout(() => {
      shown = undefined;
      store.setState({ missing: undefined });
    }, MISSING_MS);
    return true;
  };
  return {
    store,
    digit(d) {
      const typed = store.getState().digits;
      if (!typed && d === '0') {
        o.recall();
        return;
      }
      if (typed.length < NUMBER_MAX) store.setState({ digits: typed + d, missing: undefined });
      stop();
      rest = setTimeout(commit, o.restMs ?? 2000);
    },
    ok: commit,
    clear() {
      if (!store.getState().digits) return false;
      stop();
      store.setState({ digits: '' });
      return true;
    },
    dispose() {
      stop();
      if (shown !== undefined) clearTimeout(shown);
    },
  };
}

// ── Now and next ──

/** What a row shows: 'loading' while its guide loads; null when the guide has nothing; else the programme on air (or
 *  the first one to come) and the next. */
export type NowNext = 'loading' | null | { now?: Programme; next?: Programme };

/** Mounted rows ask for their now/next; after this much rest one update answers all of them. */
export const EPG_BATCH_MS = 60;

export interface EpgBatcher {
  readonly store: StoreApi<{ epg: Readonly<Record<string, NowNext>> }>;
  /** A mounted row wants its entry (again, when its programme ended). */
  want(row: LiveRow): void;
  /** A guide arrived: every mounted row is read again; what they show stays until the new values replace it. */
  refresh(): void;
  /** The row unmounted. */
  drop(key: string): void;
  dispose(): void;
}

/** 'loading' also while the channel's programmes are not read yet (Guide.load). */
export function nowNextOf(guide: Guide | null | undefined, channelId: string, at: number): NowNext {
  if (guide === undefined) return 'loading';
  if (!guide) return null;
  const nn = guide.nowNext(channelId, at);
  if (!nn) return 'loading';
  const [now, next] = nn;
  if (!now && !next) return null;
  const out: { now?: Programme; next?: Programme } = {};
  // Between two programmes nowNext gives only the next one: it is shown as the one to come.
  if (now) out.now = now;
  else if (next) out.now = next;
  if (now && next) out.next = next;
  return out;
}

const sameProg = (a: Programme | undefined, b: Programme | undefined): boolean =>
  a === b || (!!a && !!b && a.start === b.start && a.end === b.end && a.title === b.title);
const sameNN = (a: NowNext | undefined, b: NowNext): boolean =>
  a === b ||
  (!!a && typeof a === 'object' && !!b && typeof b === 'object' && sameProg(a.now, b.now) && sameProg(a.next, b.next));

/** Unmounted rows whose line the batcher keeps. */
const KEPT_AWAY = 100;

export function createEpgBatcher(
  guideOf: (sourceId: string) => Guide | null | undefined,
  clock: () => number = () => Math.floor(Date.now() / 1000),
): EpgBatcher {
  const store = createStore<{ epg: Readonly<Record<string, NowNext>> }>(() => ({ epg: {} }));
  /** The mounted rows. */
  const rows = new Map<string, LiveRow>();
  const pending = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = (): void => {
    timer = undefined;
    const at = clock();
    const old = store.getState().epg;
    let epg: Record<string, NowNext> | undefined;
    const read = new Map<Guide, string[]>();
    pending.forEach((key) => {
      const row = rows.get(key);
      if (!row) return;
      const g = guideOf(row.source.entry.id);
      const v = nowNextOf(g, row.channel.id, at);
      // Not read yet: asked for in one go per guide; the row keeps what it shows until then.
      if (v === 'loading' && g) {
        const l = read.get(g);
        if (l) l.push(key);
        else read.set(g, [key]);
        if (key in old) return;
      }
      // The same programmes keep their object: the row does not render again.
      if (key in old && sameNN(old[key], v)) return;
      (epg ??= { ...old })[key] = v;
    });
    pending.clear();
    // What rows long unmounted showed leaves memory (those just scrolled away keep theirs: they come back drawn).
    const base = epg ?? old;
    if (Object.keys(base).length > rows.size + KEPT_AWAY) {
      const kept: Record<string, NowNext> = {};
      rows.forEach((_r, k) => {
        if (k in base) kept[k] = base[k]!;
      });
      epg = kept;
    }
    if (epg) store.setState({ epg });
    read.forEach((keys, g) => {
      void g.load(keys.map((k) => rows.get(k)!.channel.id)).then(() => {
        let any = false;
        for (const k of keys) {
          const r = rows.get(k);
          // Read now (a page gone with a replaced guide stays loading until the new guide's refresh).
          if (r && guideOf(r.source.entry.id) === g && g.nowNext(r.channel.id, 0)) {
            pending.add(k);
            any = true;
          }
        }
        if (any) later();
      });
    });
  };
  const later = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(flush, EPG_BATCH_MS);
  };
  return {
    store,
    want(row) {
      rows.set(row.key, row);
      pending.add(row.key);
      later();
    },
    refresh() {
      if (!rows.size) return;
      rows.forEach((_r, key) => pending.add(key));
      later();
    },
    drop(key) {
      rows.delete(key);
      pending.delete(key);
    },
    dispose() {
      if (timer !== undefined) clearTimeout(timer);
      rows.clear();
      pending.clear();
      store.setState({ epg: {} });
    },
  };
}

/** 0..1 through a programme. */
export const progressOf = (p: Programme, at: number): number =>
  Math.max(0, Math.min(1, (at - p.start) / Math.max(1, p.end - p.start)));
export const minutesLeft = (p: Programme, at: number): number => Math.max(1, Math.ceil((p.end - at) / 60));
