// Live TV, pure parts: the rail (Favourites, Recent, then each source and its groups in the user's order), the rows of
// a rail entry, channel numbers and number entry, channel and category matching, and the now/next batcher that reads
// the guide only for mounted rows after a short rest.
import { createStore, type StoreApi } from 'zustand/vanilla';
import { channelLabel, foldText, type Channel, type Guide, type Programme, type Source } from '@monktv/sources';
import { groupHidden, groupShut, orderNames, type GroupPrefs, type OpenGroups } from '../../state/settings';
import type { ProgrammeResult } from '../search/model';

/** One source's channels and guide, as loaded for Live, the Guide and Search. */
export interface SourceLive {
  source: Source;
  /** In the provider's order, adult channels and hidden groups included. */
  channels: readonly Channel[];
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

/** Every row of every source, numbered; adult channels unless shown, the groups the user hid and the locked groups not
 *  opened this session are left out (`shut` counts the last ones' channels by source and group). Numbers stay the
 *  provider's, so a number always reaches the same channel and never a hidden one. */
export function allRows(
  data: readonly SourceLive[],
  showAdult: boolean,
  groups: Groups = NO_GROUPS,
  open: OpenGroups = NO_OPEN,
): {
  rows: LiveRow[];
  bySource: Map<string, LiveRow[]>;
  byKey: Map<string, LiveRow>;
  shut: Map<string, Map<string, number>>;
} {
  const rows: LiveRow[] = [];
  const bySource = new Map<string, LiveRow[]>();
  const byKey = new Map<string, LiveRow>();
  const shut = new Map<string, Map<string, number>>();
  for (const d of data) {
    const sid = d.source.entry.id;
    const prefs = groups[sid];
    const opened = open[sid];
    const mine: LiveRow[] = [];
    let locked: Map<string, number> | undefined;
    for (let i = 0; i < d.channels.length; i++) {
      const channel = d.channels[i]!;
      if ((channel.adult && !showAdult) || groupHidden(channel.group, prefs)) continue;
      if (groupShut(channel.group, prefs, opened)) {
        if (!locked) shut.set(sid, (locked = new Map()));
        locked.set(channel.group!, (locked.get(channel.group!) ?? 0) + 1);
        continue;
      }
      const row: LiveRow = { key: liveKey(sid, channel.id), source: d.source, channel, num: channel.number ?? i + 1 };
      mine.push(row);
      rows.push(row);
      byKey.set(row.key, row);
    }
    bySource.set(sid, mine);
  }
  return { rows, bySource, byKey, shut };
}

/** Favourites and Recent (only when they have channels), then each source with its groups in the user's order. Locked
 *  groups still shut are listed only `withShut` (TV's categories, where the PIN opens them). */
export function buildRail(
  data: readonly SourceLive[],
  all: ReturnType<typeof allRows>,
  favs: readonly string[],
  recent: readonly string[],
  l: RailLabels,
  groups: Groups = NO_GROUPS,
  withShut = false,
): RailEntry[] {
  const out: RailEntry[] = [];
  const known = (keys: readonly string[]): number => keys.filter((k) => all.byKey.has(k)).length;
  const nf = known(favs),
    nr = known(recent);
  if (nf) out.push({ id: 'fav', kind: 'fav', label: l.favourites, count: nf });
  if (nr) out.push({ id: 'recent', kind: 'recent', label: l.recent, count: nr });
  const many = data.filter((d) => (all.bySource.get(d.source.entry.id) ?? []).length > 0).length > 1;
  for (const d of data) {
    const sid = d.source.entry.id;
    const rows = all.bySource.get(sid) ?? [];
    const shut = withShut ? all.shut.get(sid) : undefined;
    if (!rows.length && !shut) continue;
    if (rows.length)
      out.push({
        id: `all:${sid}`,
        kind: 'all',
        label: many ? d.source.entry.name : l.all,
        count: rows.length,
        sourceId: sid,
      });
    const counts = new Map<string, number>();
    for (const r of rows) if (r.channel.group) counts.set(r.channel.group, (counts.get(r.channel.group) ?? 0) + 1);
    let names = Array.from(counts.keys());
    if (shut) {
      // In the provider's order, with the shut ones where they are.
      for (const [g, n] of shut) counts.set(g, n);
      const seen = new Set<string>();
      names = [];
      for (const c of d.channels)
        if (c.group && counts.has(c.group) && !seen.has(c.group)) {
          seen.add(c.group);
          names.push(c.group);
        }
    }
    const locked = groups[sid]?.locked ?? [];
    for (const group of orderNames(names, groups[sid]?.order)) {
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

/** The rows a rail entry lists, in the order the user sees them (also the order CH± walks). */
export function rowsFor(
  entry: RailEntry | undefined,
  all: ReturnType<typeof allRows>,
  favs: readonly string[],
  recent: readonly string[],
): LiveRow[] {
  if (!entry) return [];
  const pick = (keys: readonly string[]): LiveRow[] =>
    keys.map((k) => all.byKey.get(k)).filter((r): r is LiveRow => !!r);
  if (entry.kind === 'fav') return pick(favs);
  if (entry.kind === 'recent') return pick(recent);
  const rows = all.bySource.get(entry.sourceId ?? '') ?? [];
  return entry.kind === 'all' ? rows : rows.filter((r) => r.channel.group === entry.group);
}

/** The row with this number: in the list shown first, then in its source, then in any source. */
export function findByNumber(
  n: number,
  shown: readonly LiveRow[],
  all: ReturnType<typeof allRows>,
  sourceId: string | undefined,
): LiveRow | undefined {
  const hit = (rows: readonly LiveRow[] | undefined): LiveRow | undefined => rows?.find((r) => r.num === n);
  return hit(shown) ?? (sourceId ? hit(all.bySource.get(sourceId)) : undefined) ?? hit(all.rows);
}

// ── Names ──

/** The provider tag every row has ("IT" on an all-Italian list): then no row shows it. */
export function commonTag(rows: readonly LiveRow[]): string | undefined {
  const tag = rows.length ? channelLabel(rows[0]!.channel).tag : undefined;
  if (!tag) return undefined;
  for (const r of rows) if (channelLabel(r.channel).tag !== tag) return undefined;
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

/** Folded name and label name of a channel, with a leading space (a word starts after a space). Cached per channel. */
const keys = new WeakMap<Channel, { name: string; label: string }>();
function keysOf(c: Channel): { name: string; label: string } {
  let k = keys.get(c);
  if (!k) keys.set(c, (k = { name: ` ${foldText(c.name)}`, label: ` ${foldText(channelLabel(c).name)}` }));
  return k;
}

/** How well a row matches `q` (folded): 0 its number, 1 its name, 2 its name starts with it, 3 each word starts a word
 *  of the name, 4 the name has each word; -1 no match. The raw name and the name without the provider tag both count. */
function rankChannel(row: LiveRow, q: string, num?: number): number {
  if (num !== undefined && row.num === num) return 0;
  const k = keysOf(row.channel);
  const sq = ` ${q}`;
  if (k.name === sq || k.label === sq) return 1;
  if (k.name.indexOf(sq) === 0 || k.label.indexOf(sq) === 0) return 2;
  const words = q.split(' ');
  let starts = true;
  for (const w of words) {
    if (k.name.indexOf(w) < 0) return -1;
    if (starts && k.name.indexOf(` ${w}`) < 0) starts = false;
  }
  return starts ? 3 : 4;
}

export interface ChannelMatch {
  row: LiveRow;
  rank: number;
}

/** The rows that match `query`, best first, in list order inside a rank. */
export function matchChannels(rows: readonly LiveRow[], query: string, limit = rows.length): ChannelMatch[] {
  const q = foldText(query);
  if (!q || limit <= 0) return [];
  const num = /^\d+$/.test(q) ? Number(q) : undefined;
  const buckets: ChannelMatch[][] = [[], [], [], [], []];
  for (const row of rows) {
    const rank = rankChannel(row, q, num);
    if (rank < 0) continue;
    const b = buckets[rank]!;
    if (b.length < limit) b.push({ row, rank });
  }
  return buckets[0]!.concat(buckets[1]!, buckets[2]!, buckets[3]!, buckets[4]!).slice(0, limit);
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

export function nowNextOf(guide: Guide | null | undefined, channelId: string, at: number): NowNext {
  if (guide === undefined) return 'loading';
  if (!guide) return null;
  const [now, next] = guide.nowNext(channelId, at);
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
    pending.forEach((key) => {
      const row = rows.get(key);
      if (!row) return;
      const v = nowNextOf(guideOf(row.source.entry.id), row.channel.id, at);
      // The same programmes keep their object: the row does not render again.
      if (key in old && sameNN(old[key], v)) return;
      (epg ??= { ...old })[key] = v;
    });
    pending.clear();
    if (epg) store.setState({ epg });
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
    },
  };
}

/** 0..1 through a programme. */
export const progressOf = (p: Programme, at: number): number =>
  Math.max(0, Math.min(1, (at - p.start) / Math.max(1, p.end - p.start)));
export const minutesLeft = (p: Programme, at: number): number => Math.max(1, Math.ceil((p.end - at) / 60));
