// Live TV, pure parts: the rail (Favourites, Recent, then each source and its groups), the rows of a rail entry, channel
// numbers, number entry, and the now/next batcher that reads the guide only for mounted rows after a short rest.
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Channel, Guide, Programme, Source } from '@monktv/sources';

/** One source's channels and guide, as loaded for Live and the Guide. */
export interface SourceLive {
  source: Source;
  /** In the provider's order, adult channels included. */
  channels: readonly Channel[];
  /** Undefined while it loads or when the source has none. */
  guide?: Guide;
}

/** A channel row: what to play and what to show. `key` is the user-state key (`live:<source>:<channel>`). */
export interface LiveRow {
  key: string;
  source: Source;
  channel: Channel;
  /** The provider's number, else the position in the source's list (1-based). */
  num: number;
}

export type RailKind = 'fav' | 'recent' | 'all' | 'group';

export interface RailEntry {
  /** 'fav', 'recent', 'all:<source>', 'g:<source>:<group>'. Stable across reloads. */
  id: string;
  kind: RailKind;
  label: string;
  count: number;
  sourceId?: string;
  group?: string;
  /** A group under its source's entry (several sources). */
  indent?: boolean;
}

export interface RailLabels {
  favourites: string;
  recent: string;
  all: string;
}

export const liveKey = (sourceId: string, channelId: string): string => `live:${sourceId}:${channelId}`;

/** Every row of every source, adult channels left out unless shown, numbered. */
export function allRows(
  data: readonly SourceLive[],
  showAdult: boolean,
): { rows: LiveRow[]; bySource: Map<string, LiveRow[]>; byKey: Map<string, LiveRow> } {
  const rows: LiveRow[] = [];
  const bySource = new Map<string, LiveRow[]>();
  const byKey = new Map<string, LiveRow>();
  for (const d of data) {
    const sid = d.source.entry.id;
    const mine: LiveRow[] = [];
    for (let i = 0; i < d.channels.length; i++) {
      const channel = d.channels[i]!;
      if (channel.adult && !showAdult) continue;
      const row: LiveRow = { key: liveKey(sid, channel.id), source: d.source, channel, num: channel.number ?? i + 1 };
      mine.push(row);
      rows.push(row);
      byKey.set(row.key, row);
    }
    bySource.set(sid, mine);
  }
  return { rows, bySource, byKey };
}

/** Favourites and Recent (only when they have channels), then each source with its groups in the provider's order. */
export function buildRail(
  data: readonly SourceLive[],
  all: ReturnType<typeof allRows>,
  favs: readonly string[],
  recent: readonly string[],
  l: RailLabels,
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
    if (!rows.length) continue;
    out.push({
      id: `all:${sid}`,
      kind: 'all',
      label: many ? d.source.entry.name : l.all,
      count: rows.length,
      sourceId: sid,
    });
    const groups = new Map<string, number>();
    for (const r of rows) if (r.channel.group) groups.set(r.channel.group, (groups.get(r.channel.group) ?? 0) + 1);
    groups.forEach((count, group) => {
      const e: RailEntry = { id: `g:${sid}:${group}`, kind: 'group', label: group, count, sourceId: sid, group };
      if (many) e.indent = true;
      out.push(e);
    });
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

// ── Now and next ──

/** What a row shows: the programme on air (or the first one to come) and the next; null when the guide has nothing. */
export type NowNext = { now?: Programme; next?: Programme } | null;

/** Mounted rows ask for their now/next; after this much rest one update answers all of them. */
export const EPG_BATCH_MS = 60;

export interface EpgBatcher {
  readonly store: StoreApi<{ epg: Readonly<Record<string, NowNext>> }>;
  /** A mounted row wants its entry (again, when its programme ended). */
  want(row: LiveRow): void;
  /** The guides changed (one loaded): every row asks again. */
  reset(): void;
  dispose(): void;
}

export function nowNextOf(guide: Guide | undefined, channelId: string, at: number): NowNext {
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

export function createEpgBatcher(
  guideOf: (sourceId: string) => Guide | undefined,
  clock: () => number = () => Math.floor(Date.now() / 1000),
): EpgBatcher {
  const store = createStore<{ epg: Readonly<Record<string, NowNext>> }>(() => ({ epg: {} }));
  const pending = new Map<string, LiveRow>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = (): void => {
    timer = undefined;
    if (!pending.size) return;
    const at = clock();
    const epg: Record<string, NowNext> = { ...store.getState().epg };
    pending.forEach((row, key) => {
      epg[key] = nowNextOf(guideOf(row.source.entry.id), row.channel.id, at);
    });
    pending.clear();
    store.setState({ epg });
  };
  return {
    store,
    want(row) {
      pending.set(row.key, row);
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(flush, EPG_BATCH_MS);
    },
    reset() {
      store.setState({ epg: {} });
    },
    dispose() {
      if (timer !== undefined) clearTimeout(timer);
      pending.clear();
    },
  };
}

/** 0..1 through a programme. */
export const progressOf = (p: Programme, at: number): number =>
  Math.max(0, Math.min(1, (at - p.start) / Math.max(1, p.end - p.start)));
export const minutesLeft = (p: Programme, at: number): number => Math.max(1, Math.ceil((p.end - at) / 60));
