// Poster grid, category rail and sort bar shared by Movies, Series and Home (DESIGN §4.5, §5.3-§5.5).
// The grid is a LegendList of rows of N posters with a fixed row size; `data` holds row start offsets into the index view
// (a Uint32Array or an Array copy, LIST_PROBE.gridData). Cells read focus from the per-list zustand store.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Image, Pressable, Text, View, StyleSheet } from 'react-native';
import { LegendList, type LegendListRef } from '@legendapp/list/react-native';
import { useStore } from 'zustand';
import { useFocusable } from '../../focus';
import type { DeviceClass, SectionView, SortKey } from '../../contracts';
import { LIST_PROBE } from '../../listProbe';
import { allowedCount, type Hidden } from '../../data/access';
import { ALL, gridRows, gridView, initials, LOCKED, posterUrl, RELOCK, type CellSize } from './model';
import type { GridStore } from './store';
import type { GridStrings } from './strings';

export type Verdict = 'yes' | 'no' | 'unknown';

/** What a cell needs besides its index; one object per list so cells stay memoized. */
export interface CellContext {
  section: SectionView;
  store: GridStore;
  cell: CellSize;
  deviceClass: DeviceClass;
  strings: GridStrings;
  /** Focus-key prefix, unique per list. */
  prefix: string;
  canPlay(i: number): Verdict;
  open(i: number): void;
}

export const colors = {
  bg: '#0b0d12', panel: '#141821', text: '#e8ebf2', dim: '#9aa3b5', focus: '#f5c518', badge: '#7a1f1f', badgeUnknown: '#3b4252',
  placeholder: '#232838',
} as const;

const st = StyleSheet.create({
  cell: { borderWidth: 3, borderColor: 'transparent', borderRadius: 6, overflow: 'hidden' },
  cellFocused: { borderColor: colors.focus, transform: [{ scale: 1.04 }] },
  placeholder: { backgroundColor: colors.placeholder, alignItems: 'center', justifyContent: 'center' },
  initials: { color: colors.dim, fontSize: 28, fontWeight: '600' },
  title: { color: colors.text, fontSize: 14, marginTop: 4 },
  badge: { position: 'absolute', left: 4, top: 4, right: 4, paddingHorizontal: 4, paddingVertical: 2, borderRadius: 3, backgroundColor: colors.badge, color: '#fff', fontSize: 11 },
  badgeUnknown: { backgroundColor: colors.badgeUnknown },
  row: { flexDirection: 'row' },
  railItem: { paddingHorizontal: 12, paddingVertical: 10, borderLeftWidth: 4, borderLeftColor: 'transparent' },
  railFocused: { borderLeftColor: colors.focus, backgroundColor: colors.panel },
  railText: { color: colors.text, fontSize: 15 },
  railCount: { color: colors.dim, fontSize: 12 },
  sortBar: { flexDirection: 'row', paddingVertical: 8 },
  sortItem: { paddingHorizontal: 12, paddingVertical: 6, marginRight: 8, borderRadius: 4, borderWidth: 2, borderColor: 'transparent' },
  sortActive: { backgroundColor: colors.panel },
  sortFocused: { borderColor: colors.focus },
  empty: { color: colors.dim, fontSize: 16, padding: 24 },
});

/** One poster. Re-renders only when its own focus flips, when its index changes, and, if it was mounted during a held key,
 *  when that hold ends. */
export const PosterCell = memo(function PosterCell({ idx, pos, ctx }: { idx: number; pos: number; ctx: CellContext }) {
  const focused = useStore(ctx.store, (s) => s.focused === pos);
  // Once a cell has shown its image it keeps it; a cell mounted during a held key waits for the 120 ms rest (§4.5).
  const [armed, setArmed] = useState(() => !ctx.store.getState().held);
  const hold = useStore(ctx.store, (s) => !armed && s.held);
  useEffect(() => { if (!hold && !armed) setArmed(true); }, [hold, armed]);
  const name = ctx.section.name(idx);
  const verdict = useMemo(() => ctx.canPlay(idx), [ctx, idx]);
  const onFocus = useCallback(() => ctx.store.move(pos), [ctx, pos]);
  const onPress = useCallback(() => ctx.open(idx), [ctx, idx]);
  const { ref } = useFocusable({ focusKey: `${ctx.prefix}-${pos}`, onEnterPress: onPress, onFocus });
  const { width, posterHeight } = ctx.cell;
  const uri = posterUrl(ctx.section.icon(idx), ctx.deviceClass, width);
  return (
    <Pressable ref={ref} testID={`poster-${idx}`} accessibilityRole="button" accessibilityLabel={name} onPress={onPress} onFocus={onFocus}
      // `data-focus` (not `data-focused`: norigin sets that one on the node it focuses) mirrors the rendered focus style.
      dataSet={{ pos, focus: focused ? 1 : 0 }}
      style={[st.cell, { width, marginRight: ctx.cell.gap }, focused ? st.cellFocused : null]}>
      {armed && uri
        ? <Image source={{ uri, width, height: posterHeight }} style={{ width, height: posterHeight }} resizeMode="cover" dataSet={{ uri }} testID={`poster-img-${idx}`} />
        : <View style={[st.placeholder, { width, height: posterHeight }]} dataSet={{ placeholder: 1 }} testID={`poster-ph-${idx}`}><Text style={st.initials}>{initials(name)}</Text></View>}
      {verdict !== 'yes'
        ? <Text testID={`badge-${idx}`} style={[st.badge, verdict === 'unknown' ? st.badgeUnknown : null]}>{verdict === 'no' ? ctx.strings.notPlayable : ctx.strings.unknownPlayable}</Text>
        : null}
      <Text style={st.title} numberOfLines={2}>{name}</Text>
    </Pressable>
  );
});

export interface PosterGridProps {
  view: Uint32Array;
  cols: number;
  ctx: CellContext;
  tv: boolean;
  /** Changes on every category/sort swap; with LIST_PROBE.swap = 'remount' it keys the list. */
  viewKey: string;
  testID?: string;
}

export function PosterGrid({ view, cols, ctx, tv, viewKey, testID }: PosterGridProps): ReactElement {
  const rows = useMemo(() => gridRows(view.length, cols), [view, cols]);
  const listRef = useRef<LegendListRef>(null);
  const rowH = ctx.cell.rowHeight;
  const lastRow = useRef(-1);
  // Keep the focused row on screen: norigin moves focus, the list scrolls (one call per row change, not per key).
  useEffect(() => ctx.store.subscribe((s) => {
    if (s.focused < 0) return;
    const r = Math.floor(s.focused / cols);
    if (r !== lastRow.current) {
      lastRow.current = r;
      void listRef.current?.scrollToIndex({ index: r, animated: false, viewPosition: 0.3 });
    }
  }), [ctx.store, cols]);
  const renderItem = useCallback(({ item }: { item: number }) => {
    const cells: ReactElement[] = [];
    for (let k = 0; k < cols && item + k < view.length; k++) {
      cells.push(<PosterCell key={k} idx={view[item + k]!} pos={item + k} ctx={ctx} />);
    }
    return <View style={[st.row, { height: rowH }]}>{cells}</View>;
  }, [cols, view, ctx, rowH]);
  if (view.length === 0) return <Text style={st.empty} testID={testID ? `${testID}-empty` : undefined}>{ctx.strings.empty}</Text>;
  return (
    <View style={{ flex: 1 }} testID={testID}>
      <LegendList
        key={LIST_PROBE.swap === 'remount' ? viewKey : 'grid'}
        ref={listRef}
        data={rows}
        renderItem={renderItem}
        keyExtractor={rowKey}
        getFixedItemSize={() => rowH}
        estimatedItemSize={rowH}
        recycleItems={LIST_PROBE.recycle}
        // TV: one row above and below the viewport (decoded-image budget, §4.5).
        {...(tv ? { drawDistance: rowH } : {})}
        style={{ flex: 1 }}
      />
    </View>
  );
}
const rowKey = (_row: number, index: number) => String(index);

export interface RailEntry { id: number; name: string; count?: number }

/** The rail entries with the number of titles each one shows: ALL first, then the provider categories that are neither
 *  hidden nor behind the parental PIN (`rule`, data/access.ts). While something is, one entry asks for the PIN. */
export function railEntries(section: SectionView, t: GridStrings, hidden: readonly string[], rule: Hidden, relock: boolean): RailEntry[] {
  const { locked, blocked } = rule;
  const all = gridView(section, ALL, 'provider'), count = allowedCount(all, blocked);
  const out: RailEntry[] = [{ id: ALL, name: t.all, count }];
  let lockedShown = 0;
  section.categories.forEach((c, i) => {
    if (hidden.indexOf(c.rid) >= 0) return;
    if (locked.has(i)) lockedShown++;
    else out.push({ id: i, name: c.name, count: allowedCount(section.reps(i), blocked) });
  });
  if (lockedShown || count < all.length) out.push({ id: LOCKED, name: t.locked, ...(lockedShown ? { count: lockedShown } : {}) });
  if (relock) out.push({ id: RELOCK, name: t.lockAgain });
  return out;
}
/** "rail-3", "rail--1" (ALL), "rail-locked", "rail-relock". */
const railTestID = (id: number): string => `rail-${id === LOCKED ? 'locked' : id === RELOCK ? 'relock' : id}`;

const RailItem = memo(function RailItem({ entry, active, prefix, onFocusEntry, onPick }:
  { entry: RailEntry; active: boolean; prefix: string; onFocusEntry(id: number): void; onPick(id: number): void }) {
  const [focused, setFocused] = useState(false);
  const focus = useCallback(() => { setFocused(true); onFocusEntry(entry.id); }, [entry.id, onFocusEntry]);
  const blur = useCallback(() => setFocused(false), []);
  const pick = useCallback(() => onPick(entry.id), [entry.id, onPick]);
  const { ref } = useFocusable({ focusKey: `${prefix}-rail-${entry.id}`, onFocus: focus, onBlur: blur, onEnterPress: pick });
  return (
    <Pressable ref={ref} testID={railTestID(entry.id)} accessibilityRole="tab" accessibilityLabel={entry.name} onFocus={focus} onBlur={blur} onPress={pick}
      dataSet={{ active: active ? 1 : 0 }} style={[st.railItem, focused || active ? st.railFocused : null]}>
      <Text style={st.railText} numberOfLines={1}>{entry.name}</Text>
      {entry.count === undefined ? null : <Text style={st.railCount}>{entry.count}</Text>}
    </Pressable>
  );
});

const RAIL_ITEM_H = 58;

/** Category rail. Focus applies after `restMs` of focus rest; OK and a click (`onPress`) act at once. */
export function CategoryRail({ entries, active, prefix, restMs, onApply, onPress, width = 240 }:
  { entries: readonly RailEntry[]; active: number; prefix: string; restMs: number; onApply(id: number): void; onPress(id: number): void; width?: number }): ReactElement {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => { if (timer.current !== undefined) clearTimeout(timer.current); }, []);
  const onFocusEntry = useCallback((id: number) => {
    if (timer.current !== undefined) clearTimeout(timer.current);
    timer.current = undefined;
    if (id === RELOCK) return;                            // needs a press
    timer.current = setTimeout(() => { timer.current = undefined; onApply(id); }, restMs);
  }, [onApply, restMs]);
  const onPick = useCallback((id: number) => {
    if (timer.current !== undefined) { clearTimeout(timer.current); timer.current = undefined; }
    onPress(id);
  }, [onPress]);
  const renderItem = useCallback(({ item }: { item: RailEntry }) =>
    <RailItem entry={item} active={item.id === active} prefix={prefix} onFocusEntry={onFocusEntry} onPick={onPick} />, [active, prefix, onFocusEntry, onPick]);
  return (
    <View style={{ width }} testID={`${prefix}-rail`}>
      <LegendList data={entries} renderItem={renderItem} keyExtractor={railKey} getFixedItemSize={() => RAIL_ITEM_H}
        estimatedItemSize={RAIL_ITEM_H} extraData={active} style={{ flex: 1 }} />
    </View>
  );
}
const railKey = (e: RailEntry) => String(e.id);

const SortItem = memo(function SortItem({ sort, label, active, prefix, onPick }:
  { sort: SortKey; label: string; active: boolean; prefix: string; onPick(s: SortKey): void }) {
  const [focused, setFocused] = useState(false);
  const pick = useCallback(() => onPick(sort), [sort, onPick]);
  const { ref } = useFocusable({ focusKey: `${prefix}-sort-${sort}`, onEnterPress: pick, onFocus: () => setFocused(true), onBlur: () => setFocused(false) });
  return (
    <Pressable ref={ref} testID={`sort-${sort}`} accessibilityRole="button" accessibilityLabel={label} onPress={pick}
      dataSet={{ active: active ? 1 : 0 }} style={[st.sortItem, active ? st.sortActive : null, focused ? st.sortFocused : null]}>
      <Text style={st.railText}>{label}</Text>
    </Pressable>
  );
});

export function SortBar({ sorts, active, prefix, strings, onPick }:
  { sorts: readonly SortKey[]; active: SortKey; prefix: string; strings: GridStrings; onPick(s: SortKey): void }): ReactElement {
  const label: Record<SortKey, string> = { provider: strings.sortProvider, added: strings.sortAdded, name: strings.sortName, rating: strings.sortRating };
  return (
    <View style={st.sortBar} accessibilityLabel={strings.sortLabel}>
      {sorts.map((s) => <SortItem key={s} sort={s} label={label[s]} active={s === active} prefix={prefix} onPick={onPick} />)}
    </View>
  );
}
