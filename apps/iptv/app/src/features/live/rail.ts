// Category rail model (DESIGN §5.3 Live row): Favorites, History, Catch-up (archive flag), All, then the provider groups in
// provider order with channel counts. Editorial runs of > 20 consecutive categories sharing a prefix ("Saga: …") collapse
// into one expandable entry. Pure functions over the SectionView; everything O(n) runs once per section.
import { RowFlag } from '../../contracts';
import type { GroupPrefs, ItemKey, SectionView, SourceId } from '../../contracts';
import { perSection } from '../../data/section-memo';
import { categoryList } from '../../settings/categories';
import type { LiveStrings } from './strings';

export type RailEntry =
  | { id: 'fav' | 'hist' | 'catchup' | 'all'; kind: 'favorites' | 'history' | 'catchup' | 'all'; label: string; count: number }
  | { id: 'locked'; kind: 'locked'; label: string; count: number }
  | { id: 'relock'; kind: 'relock'; label: string; count: number }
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

/** One O(n) pass per section. */
export const sectionStats = perSection((s): SectionStats => {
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
  return { counts, archive, channels };
});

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
  /** blockedRows() for `locked`: every count leaves those rows out. */
  blocked?: Uint8Array;
  /** Index of a favourite or history key, when known. While rows are blocked, a key counts only once its row is known. */
  indexOf?: (k: ItemKey) => number | undefined;
  /** Unlocked with a PIN set: one entry locks everything again. */
  relock?: boolean;
}

/** Full rail, runs included (their member groups carry `run`). */
export function buildRail(o: RailInput): RailEntry[] {
  const { section: s, t } = o;
  const stats = sectionStats(s);
  const hidden = new Set(o.prefs?.hidden ?? []);
  const locked = o.locked ?? new Set<number>();
  const { blocked, indexOf } = o;
  const keysCount = (keys: readonly ItemKey[]): number => {
    const mine = ofSource(keys, o.source);
    if (!blocked || !indexOf) return mine.length;
    return mine.filter((k) => { const i = indexOf(k); return i !== undefined && i < s.count && !blocked[i]; }).length;
  };
  const out: RailEntry[] = [
    { id: 'fav', kind: 'favorites', label: t.favorites, count: keysCount(o.favorites) },
    { id: 'hist', kind: 'history', label: t.history, count: keysCount(o.history) },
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
  const cats = categoryList(s.categories, o.prefs).filter(({ c, i }) => !hidden.has(c.rid) && !locked.has(i));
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
      const { i, name } = cats[j]!;
      let count = stats.counts[i]!;
      // An open category may hold blocked rows too: flagged adult, or also in a locked category.
      if (blocked && hiddenRows) { const m = s.members(i); for (let q = 0; q < m.length; q++) if (blocked[m[q]!] && !(s.flags[m[q]!]! & RowFlag.separator)) count--; }
      out.push({ id: `cat:${i}`, kind: 'group', label: name, count, cat: i, ...(run ? { run } : {}) });
    }
    k = end;
  }
  let lockedShown = 0;
  locked.forEach((i) => { const c = s.categories[i]; if (c && !hidden.has(c.rid)) lockedShown++; });
  // Also for adult rows in open categories only: the PIN entry is the way to them.
  if (lockedShown || hiddenRows) out.push({ id: 'locked', kind: 'locked', label: t.locked, count: lockedShown });
  if (o.relock) out.push({ id: 'relock', kind: 'relock', label: t.lockAgain, count: 0 });
  return out;
}

/** The same entry in the section that replaced `old`: a category keeps its rid, not its index. undefined = it is gone. */
export function moveRailId(old: SectionView, next: SectionView, id: string): string | undefined {
  const m = /^cat:(\d+)$/.exec(id);
  if (!m || old === next) return id;
  const rid = old.categories[Number(m[1])]?.rid;
  const i = rid === undefined ? -1 : next.categories.findIndex((c) => c.rid === rid);
  return i < 0 ? undefined : `cat:${i}`;
}

/** The channels of All, Catch-up or a category (separators left out), hidden ones included; undefined for the entries
 *  that also depend on user state. */
export function railRows(s: SectionView, id: string): number[] | undefined {
  const m = /^cat:(\d+)$/.exec(id);
  const rows = m ? (Number(m[1]) < s.categories.length ? s.members(Number(m[1])) : undefined) : id === 'all' ? s.order('provider') : id === 'catchup' ? sectionStats(s).archive : undefined;
  return rows && Array.from(rows).filter((i) => !(s.flags[i]! & RowFlag.separator));
}

/** The rail as shown: groups of a collapsed run are left out. */
export function visibleRail(entries: readonly RailEntry[], expanded: ReadonlySet<string>): RailEntry[] {
  return entries.filter((e) => e.kind !== 'group' || !e.run || expanded.has(e.run));
}
