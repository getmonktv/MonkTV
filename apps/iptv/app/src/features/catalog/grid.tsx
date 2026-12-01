// Poster grid, category rail and header of Movies and Series (DESIGN §4.5, §5.3-§5.5; look: design A).
// The grid is a LegendList of rows of N posters with a fixed row size; `data` holds row start offsets into the index view
// (a Uint32Array or an Array copy, LIST_PROBE.gridData). Cells read focus from the per-list zustand store.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LegendList, type LegendListRef } from '@legendapp/list/react-native';
import { useStore } from 'zustand';
import { useFocusable } from '../../focus';
import type { DeviceClass, GroupPrefs, SectionView, SortKey } from '../../contracts';
import { LIST_PROBE } from '../../listProbe';
import { allowedCount, type Hidden } from '../../data/access';
import { focusScale, usePress } from '../../ui/press';
import { ART_GRADIENT, color, themed, type Ui } from '../../ui/theme';
import { categoryList } from '../../settings/categories';
import { displayName } from '../library/library';
import { ALL, cellSize, countText, gridRows, gridView, LOCKED, posterUrl, RELOCK, type CellSize } from './model';
import type { GridStore } from './store';
import type { GridStrings } from './strings';
import { Pressable } from '../../ui/Pressable';

export type Verdict = 'yes' | 'no' | 'unknown';

/** What a cell needs besides its index; one object per list so cells stay memoized. */
export interface CellContext {
  section: SectionView;
  store: GridStore;
  u: Ui;
  cell: CellSize;
  deviceClass: DeviceClass;
  strings: GridStrings;
  /** Focus-key prefix, unique per list. */
  prefix: string;
  canPlay(i: number): Verdict;
  open(i: number): void;
  /** Leaving the grid: Up from the first row goes to the sort control, Left from the first column to the selected category.
   *  False: the usual direction. */
  leave?(dir: string, pos: number): boolean;
}

/** Category row height (TOKENS §4: 60 in Movies) and the rail's width, px on a 1920x1080 TV. */
const railItemH = (u: Ui): number => (u.stacked ? 52 : u.px(60));
export const railWidth = (u: Ui): number => u.px(300);

const st = themed((u) => {
  const cell = cellSize(u);
  const size = { width: cell.width, height: cell.posterHeight };
  return StyleSheet.create({
    // ── poster ──
    row: { flexDirection: 'row', height: cell.rowHeight, paddingTop: cell.pad, paddingLeft: cell.pad },
    cell: { width: cell.width, marginRight: cell.gap },
    art: { ...size, borderRadius: u.radius.card, backgroundColor: color.s2, backgroundImage: ART_GRADIENT, overflow: 'hidden' },
    ring: { boxShadow: u.ring },
    hoverRing: { boxShadow: u.hoverRing },
    fallback: { ...size, alignItems: 'center', justifyContent: 'center', padding: u.stacked ? 8 : u.px(16) },
    // Above the message at the bottom (two lines).
    fallbackRefused: { paddingBottom: u.type.label.lineHeight * 2 + (u.stacked ? 12 : u.px(24)) },
    fallbackText: { ...u.type.title, color: color.text2, textAlign: 'center' },
    warn: { ...u.type.label, position: 'absolute', left: 0, right: 0, bottom: 0, padding: u.stacked ? 4 : u.px(8), backgroundColor: color.chipOnArt, color: color.warn, textAlign: 'center' },
    title: { ...u.type.title, color: color.text2, height: u.type.title.lineHeight, marginTop: cell.titleGap },
    titleFocused: { color: color.text },
    sub: { ...u.type.meta, color: color.text3, height: u.type.meta.lineHeight },
    empty: { ...u.type.bodyLg, color: color.text2, padding: cell.pad },
    // ── category rail ──
    rail: u.stacked ? { flex: 1, marginHorizontal: u.gutter - 8 } : { width: railWidth(u) },
    railItem: { flexDirection: 'row', alignItems: 'center', height: railItemH(u), paddingLeft: u.stacked ? 16 : u.px(22), paddingRight: u.stacked ? 12 : u.px(16), borderRadius: u.stacked ? 8 : u.px(12) },
    bar: { position: 'absolute', left: 0, top: railItemH(u) * 0.2, width: Math.max(3, u.px(6)), height: railItemH(u) * 0.6, borderRadius: u.px(3), backgroundColor: color.accent },
    hover: { backgroundColor: color.s3 },
    focused: { backgroundColor: color.focus },
    railText: { ...u.type.body, lineHeight: u.type.title.lineHeight, fontWeight: '500', color: color.text2, flex: 1 },
    railActive: { color: color.text, fontWeight: '700' },
    railCount: { ...u.type.meta, color: color.text3, marginLeft: u.stacked ? 8 : u.px(12), fontVariant: ['tabular-nums'] },
    onFocus: { color: color.onFocus },
    onFocus2: { color: color.onFocus2 },
    // ── sort ──
    sortBar: { flexDirection: 'row', alignItems: 'center', flexShrink: 0 },
    sortItem: { height: u.stacked ? 48 : u.px(60), justifyContent: 'center', paddingHorizontal: u.stacked ? 14 : u.px(24), marginLeft: u.stacked ? 0 : u.px(8), marginRight: u.stacked ? 4 : 0, borderRadius: 999 },
    sortActive: { backgroundColor: color.pill },
    sortText: { ...u.type.meta, color: color.text2 },
    sortTextActive: { color: color.text, fontWeight: '700' },
  });
});

/** One poster. Re-renders only when its own focus flips, when its index changes, and, if it was mounted during a held key,
 *  when that hold ends. */
export const PosterCell = memo(function PosterCell({ idx, pos, ctx }: { idx: number; pos: number; ctx: CellContext }) {
  const focused = useStore(ctx.store, (s) => s.focused === pos);
  // Once a cell has shown its image it keeps it; a cell mounted during a held key waits for the 120 ms rest (§4.5).
  const [armed, setArmed] = useState(() => !ctx.store.getState().held);
  const hold = useStore(ctx.store, (s) => !armed && s.held);
  useEffect(() => { if (!hold && !armed) setArmed(true); }, [hold, armed]);
  const [hovered, setHovered] = useState(false);
  const [broken, setBroken] = useState<string | undefined>();
  const name = ctx.section.name(idx);
  const { title, year } = useMemo(() => displayName(name), [name]);
  const refused = useMemo(() => ctx.canPlay(idx) === 'no', [ctx, idx]);
  const onFocus = useCallback(() => ctx.store.move(pos), [ctx, pos]);
  // Only the remote's focus scrolls the list: a click must not move its target away.
  const onRemote = useCallback(() => { ctx.store.move(pos); ctx.store.reveal.current?.(pos); }, [ctx, pos]);
  const onBlur = useCallback(() => ctx.store.leave(pos), [ctx, pos]);
  const onArrow = useCallback((dir: string) => !ctx.leave?.(dir, pos), [ctx, pos]);
  const onPress = useCallback(() => ctx.open(idx), [ctx, idx]);
  const focusKey = `${ctx.prefix}-${pos}`;
  const { ref } = useFocusable({ focusKey, onEnterPress: onPress, onFocus: onRemote, onBlur, onArrowPress: onArrow });
  useEffect(() => { ctx.store.mounted(focusKey); }, [ctx.store, focusKey]); // after useFocusable's own effect
  const s = st(ctx.u);
  const { width, posterHeight } = ctx.cell;
  const uri = posterUrl(ctx.section.icon(idx), ctx.deviceClass, width);
  return (
    <Pressable ref={ref} testID={`poster-${idx}`} accessibilityRole="button" accessibilityLabel={name} onPress={onPress} onFocus={onFocus}
      onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
      // `data-focus` (not `data-focused`: norigin sets that one on the node it focuses) mirrors the rendered focus style.
      dataSet={{ pos, focus: focused ? 1 : 0 }}
      style={[s.cell, focusScale(ctx.u, focused)]}>
      <View style={[s.art, focused ? s.ring : hovered ? s.hoverRing : null]}>
        {armed && uri && uri !== broken
          ? <Image source={{ uri, width, height: posterHeight }} style={{ width, height: posterHeight }} resizeMode="cover" onError={() => setBroken(uri)}
              dataSet={{ uri }} testID={`poster-img-${idx}`} />
          : <View style={[s.fallback, refused ? s.fallbackRefused : null]} dataSet={{ placeholder: 1 }} testID={`poster-ph-${idx}`}><Text style={s.fallbackText} numberOfLines={5}>{title}</Text></View>}
        {refused ? <Text testID={`badge-${idx}`} style={s.warn} numberOfLines={2}>{ctx.strings.notPlayable}</Text> : null}
      </View>
      <Text style={[s.title, focused ? s.titleFocused : null]} numberOfLines={1}>{title}</Text>
      {year ? <Text style={s.sub} numberOfLines={1}>{String(year)}</Text> : null}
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
  /** The title the user came back to: its position, the scroll offset from its row, and whether to focus it. Applied once
   *  per object. */
  start?: GridStart | undefined;
  testID?: string;
}
export interface GridStart { pos: number; top: number; focus: boolean }

export function PosterGrid({ view, cols, ctx, tv, viewKey, start, testID }: PosterGridProps): ReactElement {
  const rows = useMemo(() => gridRows(view.length, cols), [view, cols]);
  const listRef = useRef<LegendListRef>(null);
  const s = st(ctx.u);
  const rowH = ctx.cell.rowHeight;
  // Keep the focused row on screen: norigin moves focus, the list scrolls (one call per row change, not per key). The row
  // above stays mounted (the draw distance), so Up has a target.
  const lastRow = useRef(-1);
  useEffect(() => {
    lastRow.current = -1;
    const { reveal, scroll } = ctx.store;
    const show = (pos: number): void => {
      const r = Math.floor(pos / cols);
      if (r === lastRow.current) return;
      lastRow.current = r;
      void listRef.current?.scrollToIndex({ index: r, animated: false, viewPosition: 0.3 });
    };
    const offset = (): number => listRef.current?.getState().scroll ?? 0;
    reveal.current = show;
    scroll.current = offset;
    return () => {
      if (reveal.current === show) reveal.current = undefined;
      if (scroll.current === offset) scroll.current = undefined;
    };
  }, [ctx.store, cols, viewKey]);
  const offsetOf = (x: GridStart): number => Math.max(0, Math.floor(x.pos / cols) * rowH + x.top);
  const [first] = useState(start);
  useEffect(() => {
    if (!start) return;
    lastRow.current = Math.floor(start.pos / cols); // focusing it must not scroll again
    if (start !== first) void listRef.current?.scrollToOffset({ offset: offsetOf(start), animated: false });
    if (start.focus) ctx.store.want(`${ctx.prefix}-${start.pos}`);
  }, [start]);
  const renderItem = useCallback(({ item }: { item: number }) => {
    const cells: ReactElement[] = [];
    for (let k = 0; k < cols && item + k < view.length; k++) {
      cells.push(<PosterCell key={k} idx={view[item + k]!} pos={item + k} ctx={ctx} />);
    }
    return <View style={s.row}>{cells}</View>;
  }, [cols, view, ctx, s]);
  if (view.length === 0) return <Text style={s.empty} testID={testID ? `${testID}-empty` : undefined}>{ctx.strings.empty}</Text>;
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
        {...(first ? { initialScrollOffset: offsetOf(first) } : {})}
        style={{ flex: 1 }}
      />
    </View>
  );
}
const rowKey = (_row: number, index: number) => String(index);

export interface RailEntry { id: number; name: string; count?: number }

/** The rail entries with the number of titles each one shows: ALL first, then the categories that are neither hidden nor
 *  behind the parental PIN (`rule`, data/access.ts), in the order and with the names chosen in Settings. While something
 *  is hidden by the PIN, one entry asks for it. */
export function railEntries(section: SectionView, t: GridStrings, prefs: GroupPrefs, rule: Hidden, relock: boolean): RailEntry[] {
  const { locked, blocked } = rule;
  const all = gridView(section, ALL, 'provider'), count = allowedCount(all, blocked);
  const out: RailEntry[] = [{ id: ALL, name: t.all, count }];
  let lockedShown = 0;
  for (const { c, i, name } of categoryList(section.categories, prefs)) {
    if (prefs.hidden.indexOf(c.rid) >= 0) continue;
    if (locked.has(i)) lockedShown++;
    else out.push({ id: i, name, count: allowedCount(section.reps(i), blocked) });
  }
  if (lockedShown || count < all.length) out.push({ id: LOCKED, name: t.locked, ...(lockedShown ? { count: lockedShown } : {}) });
  if (relock) out.push({ id: RELOCK, name: t.lockAgain });
  return out;
}
/** "rail-3", "rail--1" (ALL), "rail-locked", "rail-relock". */
const railTestID = (id: number): string => `rail-${id === LOCKED ? 'locked' : id === RELOCK ? 'relock' : id}`;

interface RailItemProps {
  entry: RailEntry; index: number; active: boolean; prefix: string; u: Ui; locale: 'it' | 'en';
  onFocusEntry(id: number): void; onReveal(index: number): void; onPick(id: number): void;
}
const RailItem = memo(function RailItem({ entry, index, active, prefix, u, locale, onFocusEntry, onReveal, onPick }: RailItemProps) {
  const s = st(u);
  // Focus of any kind rests on the category; only the remote's one scrolls the rail.
  const focus = useCallback(() => onFocusEntry(entry.id), [entry.id, onFocusEntry]);
  const remote = useCallback(() => { onReveal(index); onFocusEntry(entry.id); }, [entry.id, index, onFocusEntry, onReveal]);
  const pick = useCallback(() => onPick(entry.id), [entry.id, onPick]);
  const { ref, focused, hovered, hoverIn, hoverOut } = usePress({ focusKey: `${prefix}-rail-${entry.id}`, onFocus: remote, onPress: pick });
  return (
    <Pressable ref={ref} testID={railTestID(entry.id)} accessibilityRole="tab" accessibilityLabel={entry.name} onFocus={focus} onPress={pick}
      onHoverIn={hoverIn} onHoverOut={hoverOut} aria-selected={active} dataSet={{ active: active ? 1 : 0 }}
      style={[s.railItem, hovered ? s.hover : null, focused ? s.focused : null]}>
      {active && !focused ? <View style={s.bar} /> : null}
      <Text style={[s.railText, active ? s.railActive : null, focused ? s.onFocus : null]} numberOfLines={1}>{entry.name}</Text>
      {entry.count === undefined ? null : <Text style={[s.railCount, focused ? s.onFocus2 : null]}>{countText(entry.count, locale)}</Text>}
    </Pressable>
  );
});

export interface CategoryRailProps {
  entries: readonly RailEntry[]; active: number; prefix: string; u: Ui; locale: 'it' | 'en';
  restMs: number; onApply(id: number): void; onPress(id: number): void;
}
/** The categories. Focus applies after `restMs` of focus rest; OK and a click (`onPress`) act at once. */
export function CategoryRail({ entries, active, prefix, u, locale, restMs, onApply, onPress }: CategoryRailProps): ReactElement {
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
  const listRef = useRef<LegendListRef>(null);
  const onReveal = useCallback((index: number) => { void listRef.current?.scrollToIndex({ index, animated: false, viewPosition: 0.5 }); }, []);
  const renderItem = useCallback(({ item, index }: { item: RailEntry; index: number }) => (
    <RailItem entry={item} index={index} active={item.id === active} prefix={prefix} u={u} locale={locale}
      onFocusEntry={onFocusEntry} onReveal={onReveal} onPick={onPick} />
  ), [active, prefix, u, locale, onFocusEntry, onReveal, onPick]);
  const h = railItemH(u);
  return (
    <View style={st(u).rail} testID={`${prefix}-rail`}>
      <LegendList ref={listRef} data={entries} renderItem={renderItem} keyExtractor={railKey} getFixedItemSize={() => h}
        estimatedItemSize={h} extraData={active} showsVerticalScrollIndicator={false} style={{ flex: 1 }} />
    </View>
  );
}
const railKey = (e: RailEntry) => String(e.id);

const SortItem = memo(function SortItem({ sort, label, active, prefix, u, onPick }:
  { sort: SortKey; label: string; active: boolean; prefix: string; u: Ui; onPick(s: SortKey): void }) {
  const s = st(u);
  const pick = useCallback(() => onPick(sort), [sort, onPick]);
  const { ref, focused, hovered, hoverIn, hoverOut } = usePress({ focusKey: `${prefix}-sort-${sort}`, onPress: pick });
  return (
    <Pressable ref={ref} testID={`sort-${sort}`} accessibilityRole="button" accessibilityLabel={label} aria-pressed={active} onPress={pick}
      onHoverIn={hoverIn} onHoverOut={hoverOut} dataSet={{ active: active ? 1 : 0 }}
      style={[s.sortItem, active ? s.sortActive : hovered ? s.hover : null, focused ? s.focused : null]}>
      <Text style={[s.sortText, active ? s.sortTextActive : null, focused ? s.onFocus : null]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
});

export function SortBar({ sorts, active, prefix, u, strings, onPick }:
  { sorts: readonly SortKey[]; active: SortKey; prefix: string; u: Ui; strings: GridStrings; onPick(s: SortKey): void }): ReactElement {
  const label: Record<SortKey, string> = { provider: strings.sortProvider, added: strings.sortAdded, name: strings.sortName, rating: strings.sortRating };
  const s = st(u);
  const items = sorts.map((x) => <SortItem key={x} sort={x} label={label[x]} active={x === active} prefix={prefix} u={u} onPick={onPick} />);
  return u.stacked
    ? <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} accessibilityLabel={strings.sortLabel}>{items}</ScrollView>
    : <View style={s.sortBar} accessibilityLabel={strings.sortLabel}>{items}</View>;
}
