// The one parental rule (DESIGN §5.3). Until the PIN is entered, the categories locked in Settings, the adult ones and the
// rows flagged adult are hidden in every screen: lists, counts, rows, favourites, history, Continue watching, search,
// matches, the guide, CH± and channel numbers. The PIN opens all of them for this session (memory only); lockNow() closes
// them again. Without a PIN they stay hidden: Settings is where one is set.
import { useMemo, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import type { DataClient, GroupPrefs, MediaKind, SectionView, SourceId } from '../contracts';
import { RowFlag } from '../contracts';

export interface Access { unlocked: boolean }
export const useAccess = create<Access>(() => ({ unlocked: false }));
export const isUnlocked = (): boolean => useAccess.getState().unlocked;
/** Only after pin.verify() answered true. */
export const unlock = (): void => { useAccess.setState({ unlocked: true }); };
export const lockNow = (): void => { useAccess.setState({ unlocked: false }); };

/** Category indexes behind the PIN. */
export function lockedCategories(s: SectionView, prefs: GroupPrefs | undefined, unlocked: boolean): Set<number> {
  const out = new Set<number>();
  if (unlocked) return out;
  const locked = new Set(prefs?.locked ?? []);
  s.categories.forEach((c, i) => { if (c.adult || locked.has(c.rid)) out.add(i); });
  return out;
}

const blockedCache = new WeakMap<SectionView, { key: string; rows: Uint8Array }>();
/** 1 for every hidden row: in any locked category, or flagged adult. undefined = nothing is hidden. Only while locked. */
export function blockedRows(s: SectionView, locked: ReadonlySet<number>): Uint8Array | undefined {
  let any = locked.size > 0;
  if (!any) for (let i = 0; i < s.count; i++) if (s.flags[i]! & RowFlag.adult) { any = true; break; }
  if (!any) return undefined;
  const key = Array.from(locked).sort((a, b) => a - b).join(',');
  const hit = blockedCache.get(s);
  if (hit && hit.key === key) return hit.rows;
  const rows = new Uint8Array(s.count);
  locked.forEach((c) => { const m = s.members(c); for (let k = 0; k < m.length; k++) rows[m[k]!] = 1; });
  for (let i = 0; i < s.count; i++) if (s.flags[i]! & RowFlag.adult) rows[i] = 1;
  blockedCache.set(s, { key, rows });
  return rows;
}

export interface Hidden { locked: ReadonlySet<number>; blocked?: Uint8Array }
const NOTHING: Hidden = { locked: new Set<number>() };
const hiddenCache = new WeakMap<SectionView, { prefs: readonly string[]; hidden: Hidden }>();
/** What is hidden in a section right now (for code outside React). The same object until the lock, the section or the
 *  locked groups change, so it can be asked once per row (CH± does). */
export function hiddenIn(data: Pick<DataClient, 'user'>, source: SourceId, s: SectionView | undefined): Hidden {
  if (!s || isUnlocked()) return NOTHING;
  const prefs = data.user.groups(source);
  const hit = hiddenCache.get(s);
  if (hit && hit.prefs.length === prefs.locked.length && hit.prefs.every((rid, k) => rid === prefs.locked[k])) return hit.hidden;
  const locked = lockedCategories(s, prefs, false);
  const blocked = blockedRows(s, locked);
  const hidden: Hidden = blocked ? { locked, blocked } : { locked };
  hiddenCache.set(s, { prefs: prefs.locked.slice(), hidden });
  return hidden;
}
/** One row, right now: asked again after every wait that comes before it is opened. */
export function isBlocked(data: Pick<DataClient, 'user' | 'section'>, source: SourceId, kind: MediaKind, i: number): boolean {
  const { blocked } = hiddenIn(data, source, data.section(source, kind));
  return !!blocked && !!blocked[i];
}
/** The same for a screen: it changes only when the lock, the section or the locked groups change. */
export function useHidden(data: DataClient, source: SourceId | undefined, s: SectionView | undefined): Hidden {
  const unlocked = useAccess((a) => a.unlocked);
  const groups = useSyncExternalStore(
    useMemo(() => (cb: () => void) => data.user.on(cb), [data]),
    () => (source ? data.user.groups(source).locked.join('\n') : ''),
  );
  return useMemo(() => (source ? hiddenIn(data, source, s) : NOTHING), [data, source, s, unlocked, groups]);
}

const filtered = new WeakMap<Uint8Array, WeakMap<Uint32Array, Uint32Array>>();
/** The rows of a cached view that may be shown (cached per view, so a list keeps its identity; the view itself when it
 *  has no hidden row). */
export function allowedOf(view: Uint32Array, blocked: Uint8Array | undefined): Uint32Array {
  if (!blocked) return view;
  let m = filtered.get(blocked);
  if (!m) { m = new WeakMap(); filtered.set(blocked, m); }
  let v = m.get(view);
  if (!v) {
    const n = allowedCount(view, blocked);
    v = n === view.length ? view : view.filter((i) => !blocked[i]);
    m.set(view, v);
  }
  return v;
}
export function allowedCount(view: Uint32Array, blocked: Uint8Array | undefined): number {
  if (!blocked) return view.length;
  let n = 0;
  for (let k = 0; k < view.length; k++) if (!blocked[view[k]!]) n++;
  return n;
}
