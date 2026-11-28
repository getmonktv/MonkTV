// Category rail model (DESIGN §5.3 Live row): Favorites, History, Catch-up (archive flag), All, then the provider groups in
// provider order with channel counts. Editorial runs of > 20 consecutive categories sharing a prefix ("Saga: …") collapse
// into one expandable entry. Pure functions over the SectionView; everything O(n) runs once per section revision.
import { RowFlag } from '../../contracts';
import type { GroupPrefs, ItemKey, SectionView, SourceId } from '../../contracts';
import type { LiveStrings } from './strings';

export type RailEntry =
  | { id: 'fav' | 'hist' | 'catchup' | 'all'; kind: 'favorites' | 'history' | 'catchup' | 'all'; label: string; count: number }
  | { id: 'locked'; kind: 'locked'; label: string; count: number }
  | { id: string; kind: 'group'; label: string; count: number; cat: number; run?: string }
  | { id: string; kind: 'run'; label: string; count: number; cats: readonly number[] };

/** Minimum run length that becomes collapsible ("> 20 similar categories"). */
export const RUN_MIN = 21;

const RUN_PREFIX_RE = /^\s*([^:|]{2,40}?)\s*[:|]\s*\S/;
/** Editorial prefix of a category name ("Saga: Rocky" → "saga"), or '' when there is none. */
export function runPrefix(name: string): string {
  const m = RUN_PREFIX_RE.exec(name);
  return m ? m[1]!.trim().toLowerCase() : '';
}

export interface SectionStats {
  /** Channels per category, separators excluded. */
  counts: Uint32Array;
  /** Rows with the archive flag, provider order. */
  archive: Uint32Array;
  /** Non-separator rows in the whole section. */
  channels: number;
}

const statsCache = new WeakMap<SectionView, { rev: number; stats: SectionStats }>();
/** One O(n) pass per section revision. */
export function sectionStats(s: SectionView): SectionStats {
  const hit = statsCache.get(s);
  if (hit && hit.rev === s.rev) return hit.stats;
  const counts = new Uint32Array(s.categories.length);
  for (let c = 0; c < counts.length; c++) {
    const m = s.members(c);
    let n = 0;
    for (let k = 0; k < m.length; k++) if (!(s.flags[m[k]!]! & RowFlag.separator)) n++;
    counts[c] = n;
  }
  let channels = 0, archived = 0;
  for (let i = 0; i < s.count; i++) {
    const f = s.flags[i]!;
    if (f & RowFlag.separator) continue;
    channels++;
    if (f & RowFlag.archive) archived++;
  }
  const archive = new Uint32Array(archived);
  const order = s.order('provider');
  for (let k = 0, p = 0; k < order.length; k++) {
    const i = order[k]!;
    const f = s.flags[i]!;
    if (!(f & RowFlag.separator) && f & RowFlag.archive) archive[p++] = i;
  }
  const stats = { counts, archive, channels };
  statsCache.set(s, { rev: s.rev, stats });
  return stats;
}

export const liveKeyPrefix = (source: SourceId) => `${source}|live|`;
const ofSource = (keys: readonly ItemKey[], source: SourceId) => {
  const p = liveKeyPrefix(source);
  return keys.filter((k) => k.startsWith(p));
};

export interface RailInput {
  section: SectionView; source: SourceId; t: LiveStrings;
  favorites: readonly ItemKey[]; history: readonly ItemKey[]; prefs?: GroupPrefs;
  /** Category indexes hidden behind the parental PIN (lockedCategories()); one 'locked' entry asks for the PIN. */
  locked?: ReadonlySet<number>;
  /** blockedRows() for `locked`: All / Catch-up counts leave those rows out. */
  blocked?: Uint8Array;
}

/**
 * Categories behind the parental PIN: the ones locked in Settings plus the adult ones (Category.adult), unless this session
 * entered the PIN. Search and the Movies/Series rails apply the same rule.
 */
export function lockedCategories(s: SectionView, prefs: GroupPrefs | undefined, unlocked: boolean): Set<number> {
  const out = new Set<number>();
  if (unlocked) return out;
  const locked = new Set(prefs?.locked ?? []);
  s.categories.forEach((c, i) => { if (c.adult || locked.has(c.rid)) out.add(i); });
  return out;
}

const blockedCache = new WeakMap<SectionView, { rev: number; key: string; rows: Uint8Array }>();
/** Rows in any locked category (and rows flagged adult): never listed, counted or zapped to while locked. */
export function blockedRows(s: SectionView, locked: ReadonlySet<number>): Uint8Array | undefined {
  let any = locked.size > 0;
  if (!any) for (let i = 0; i < s.count; i++) if (s.flags[i]! & RowFlag.adult) { any = true; break; }
  if (!any) return undefined;
  const key = Array.from(locked).sort((a, b) => a - b).join(',');
  const hit = blockedCache.get(s);
  if (hit && hit.rev === s.rev && hit.key === key) return hit.rows;
  const rows = new Uint8Array(s.count);
  locked.forEach((c) => { const m = s.members(c); for (let k = 0; k < m.length; k++) rows[m[k]!] = 1; });
  for (let i = 0; i < s.count; i++) if (s.flags[i]! & RowFlag.adult) rows[i] = 1;
  blockedCache.set(s, { rev: s.rev, key, rows });
  return rows;
}

/** Full rail, runs included (their member groups carry `run`). */
export function buildRail(o: RailInput): RailEntry[] {
  const { section: s, t } = o;
  const stats = sectionStats(s);
  const hidden = new Set(o.prefs?.hidden ?? []);
  const renamed = o.prefs?.renamed ?? {};
  const locked = o.locked ?? new Set<number>();
  const out: RailEntry[] = [
    { id: 'fav', kind: 'favorites', label: t.favorites, count: ofSource(o.favorites, o.source).length },
    { id: 'hist', kind: 'history', label: t.history, count: ofSource(o.history, o.source).length },
  ];
  let hiddenRows = 0, hiddenArchive = 0;
  if (o.blocked) {
    for (let i = 0; i < s.count; i++) {
      if (!o.blocked[i] || s.flags[i]! & RowFlag.separator) continue;
      hiddenRows++;
      if (s.flags[i]! & RowFlag.archive) hiddenArchive++;
    }
  }
  if (stats.archive.length - hiddenArchive > 0) out.push({ id: 'catchup', kind: 'catchup', label: t.catchup, count: stats.archive.length - hiddenArchive });
  out.push({ id: 'all', kind: 'all', label: t.all, count: stats.channels - hiddenRows });
  const cats = s.categories
    .map((c, i) => ({ c, i }))
    .filter(({ c, i }) => !hidden.has(c.rid) && !locked.has(i))
    .sort((a, b) => a.c.order - b.c.order || a.i - b.i);
  for (let k = 0; k < cats.length;) {
    const prefix = runPrefix(cats[k]!.c.name);
    let end = k + 1;
    if (prefix) while (end < cats.length && runPrefix(cats[end]!.c.name) === prefix) end++;
    const run = end - k >= RUN_MIN ? prefix : undefined;
    if (run) {
      const members = cats.slice(k, end).map((x) => x.i);
      const label = cats[k]!.c.name.slice(0, cats[k]!.c.name.search(/[:|]/)).trim();
      out.push({ id: `run:${run}`, kind: 'run', label, count: members.length, cats: members });
    }
    for (let j = k; j < end; j++) {
      const { c, i } = cats[j]!;
      out.push({ id: `cat:${i}`, kind: 'group', label: renamed[c.rid] ?? c.name, count: stats.counts[i]!, cat: i, ...(run ? { run } : {}) });
    }
    k = end;
  }
  let lockedShown = 0;
  locked.forEach((i) => { const c = s.categories[i]; if (c && !hidden.has(c.rid)) lockedShown++; });
  if (lockedShown) out.push({ id: 'locked', kind: 'locked', label: t.locked, count: lockedShown });
  return out;
}

/** The rail as shown: groups of a collapsed run are left out. */
export function visibleRail(entries: readonly RailEntry[], expanded: ReadonlySet<string>): RailEntry[] {
  return entries.filter((e) => e.kind !== 'group' || !e.run || expanded.has(e.run));
}
