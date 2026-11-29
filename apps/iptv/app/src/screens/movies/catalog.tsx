// Categories, a header (category, count, sort) and the poster grid over reps(cat), shared by Movies and Series
// (DESIGN §5.3; look: design A).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { allowedOf, isBlocked, lockNow, useAccess, useHidden } from '../../data/access';
import { doesFocusableExist, setFocus } from '../../focus';
import { useServices } from '../../services';
import { PillButton } from '../../ui/press';
import { color, themed, useUi } from '../../ui/theme';
import { PinPrompt } from '../access/PinPrompt';
import type { MediaKind, ScreenProps, SortKey } from '../../contracts';
import { ALL, cellSize, columnsFor, countText, gridView, hotRow, isTv, LOCKED, RELOCK, sortsFor, validSort } from './model';
import { useScreenKeys } from '../live/keys';
import { createGridStore } from './store';
import { useSyncStatus, useUserTick, useVerdictRev } from './hooks';
import { CategoryRail, PosterGrid, SortBar, railEntries, railWidth, type CellContext } from './grid';
import type { GridStrings } from './strings';

/** Rail focus applies after this much focus rest (§5.3). */
export const RAIL_REST_MS = 200;

const styles = themed((u) => {
  const { pad } = cellSize(u);
  return StyleSheet.create({
    root: { flex: 1, flexDirection: u.stacked ? 'column' : 'row', backgroundColor: color.bg, paddingLeft: u.stacked ? 0 : u.gutter },
    // The grid's own padding is the room for the focus ring: the posters line up with the header.
    main: { flex: 1, minWidth: 0, marginLeft: u.stacked ? u.gutter - pad : u.px(40) - pad, paddingRight: u.stacked ? 0 : u.gutter - pad * 2 },
    pin: { flex: 1, minWidth: 0 },
    picker: { flexDirection: 'row', paddingHorizontal: u.gutter, paddingTop: 4 },
    header: u.stacked
      ? { paddingLeft: pad, paddingRight: u.gutter }
      : { flexDirection: 'row', alignItems: 'center', height: u.px(72), paddingLeft: pad },
    titles: { flexDirection: 'row', alignItems: 'baseline', flexGrow: 1, flexShrink: 1, minWidth: 0, ...(u.stacked ? { marginTop: 4 } : { marginRight: u.px(24) }) },
    title: { ...u.type.h2, color: color.text, flexShrink: 1 },
    count: { ...u.type.meta, color: color.text3, marginLeft: u.stacked ? 10 : u.px(18), flexShrink: 0 },
    none: { ...u.type.bodyLg, color: color.text2, padding: u.gutter },
  });
});

export interface CatalogScreenProps extends ScreenProps {
  kind: Extract<MediaKind, 'movie' | 'series'>;
  strings: GridStrings;
  title: string;
}

export function CatalogScreen({ kind, strings, title, nav, params }: CatalogScreenProps): ReactElement {
  const services = useServices();
  const { data, playback, target, marks, keys, locale } = services;
  const u = useUi(target.deviceClass);
  const st = styles(u);
  const source = data.activeSource();
  // Re-read the section when sync commits a new generation.
  useSyncStatus(data);
  const section = source ? data.section(source, kind) : undefined;
  const userTick = useUserTick(data.user);
  const store = useMemo(() => createGridStore(), []);
  useEffect(() => () => store.dispose(), [store]);

  // Parental locks (data/access.ts). The selected category may be gone: locked meanwhile, or 'Locked' after the PIN.
  const rule = useHidden(data, source, section);
  const { locked, blocked } = rule;
  const unlocked = useAccess((a) => a.unlocked);
  const relock = unlocked && data.user.pin.isSet();
  const initialCat = typeof params?.cat === 'number' ? params.cat : ALL;
  const [chosen, setCat] = useState<number>(initialCat);
  const cat = locked.has(chosen) || (chosen === LOCKED && !blocked) ? ALL : chosen;
  const [sort, setSort] = useState<SortKey>('provider');
  const effSort = section ? validSort(section, sort) : 'provider';

  const entries = useMemo(() => {
    if (!section || !source) return [];
    const g = data.user.groups(source);
    return railEntries(section, strings, g, rule, relock);
  }, [section, source, strings, data.user, userTick, rule, relock]);
  const view = useMemo(() => (section && cat !== LOCKED ? allowedOf(gridView(section, cat, effSort), blocked) : new Uint32Array(0)), [section, cat, effSort, blocked]);

  const cell = useMemo(() => cellSize(u), [u]);
  const cols = columnsFor(u.width - u.gutter * 2 - (u.stacked ? 0 : railWidth(u) + u.px(40)), cell);
  const tv = isTv(target);

  const catRef = useRef(cat);
  const sortRef = useRef(effSort);
  sortRef.current = effSort;
  // A new verdict table makes a new context, so mounted cells re-read their badge once.
  const verdictRev = useVerdictRev(playback);
  const ctx = useMemo<CellContext | undefined>(() => section && source ? {
    section, store, u, cell, deviceClass: target.deviceClass, strings, prefix: kind,
    canPlay: (i) => playback.canPlay(hotRow(source, kind, section, i)),
    open: (i) => { if (!isBlocked(data, source, kind, i)) nav.push('detail', { kind, idx: i }); },
    leave: (dir, pos) => {
      // By position, Up would reach the section menu (the sort control is at the right) and Left any category, also one
      // that is mounted but off screen.
      const key = dir === 'up' && pos < cols ? `${kind}-sort-${sortRef.current}`
        : dir === 'left' && pos % cols === 0 ? `${kind}-rail-${catRef.current}` : undefined;
      if (!key || !doesFocusableExist(key)) return false;
      void setFocus(key);
      return true;
    },
  } : undefined, [data, section, source, store, u, cell, cols, target.deviceClass, strings, kind, playback, nav, verdictRev]);

  // nav:category-painted from the passive effect of the commit that swapped the category: React runs it after the browser
  // painted that commit (§6: measured after the 200 ms rest).
  const pendingPaint = useRef(false);
  const applyCat = useCallback((id: number) => {
    if (catRef.current === id) return;
    catRef.current = id;
    pendingPaint.current = true;
    store.setState({ focused: -1 });
    setCat(id);
  }, [store]);
  // `cat` fell back to All (above): the choice follows it, so the category does not come back by itself.
  useEffect(() => { if (cat !== chosen) { catRef.current = cat; setCat(cat); } }, [cat, chosen]);
  // The lock opened or closed: the focused position would mean another title. (`blocked` also changes with every sync.)
  const shownUnlocked = useRef(unlocked);
  useEffect(() => {
    if (shownUnlocked.current === unlocked) return;
    shownUnlocked.current = unlocked;
    store.setState({ focused: -1 });
  }, [unlocked, store]);
  const toAll = useCallback(() => {
    applyCat(ALL);
    setTimeout(() => void setFocus(`${kind}-rail-${ALL}`), 0);
  }, [applyCat, kind]);
  // A small screen: the categories open over the grid, and Back closes them first.
  const [picking, setPicking] = useState(false);
  const open = picking && u.stacked;
  const host = useRef<View | null>(null);
  useScreenKeys(host, keys, useCallback((k) => {
    if (k.action !== 'back' || !open) return false;
    setPicking(false);
    return true;
  }, [open]));
  const togglePicking = useCallback(() => setPicking((p) => !p), []);
  const pressRail = useCallback((id: number) => {
    setPicking(false);
    if (id === RELOCK) { lockNow(); toAll(); return; }
    applyCat(id);
    if (id === LOCKED) setTimeout(() => void setFocus('live-pin-1'), 0);
  }, [applyCat, toAll]);
  useEffect(() => {
    if (!pendingPaint.current) return;
    pendingPaint.current = false;
    marks('nav:category-painted');
  }, [cat, marks]);

  const screenId = `screen-${kind === 'movie' ? 'movies' : 'series'}`;
  if (!section || !source || !ctx) return <View testID={screenId} style={st.root}><Text style={st.none}>{strings.noCatalog}</Text></View>;
  const heading = (cat === ALL ? undefined : entries.find((e) => e.id === cat)?.name) ?? title;
  const rail = <CategoryRail entries={entries} active={cat} prefix={kind} u={u} locale={locale} restMs={RAIL_REST_MS} onApply={applyCat} onPress={pressRail} />;
  const count = `${countText(view.length, locale)} ${strings.items}`;
  return (
    <View ref={host} testID={screenId} style={st.root}>
      {u.stacked
        ? <View style={st.picker}>
            <PillButton testID={`${kind}-categories`} label={`${cat === ALL ? strings.allCategories : heading}  ${open ? '▴' : '▾'}`} active={open} onPress={togglePicking} />
          </View>
        : rail}
      {open ? rail : cat === LOCKED ? <View style={st.pin}><PinPrompt onUnlocked={toAll} /></View> : <View style={st.main}>
        <View style={[st.header, u.stacked ? null : { width: cell.pad + cols * (cell.width + cell.gap) - cell.gap }]}>
          <View style={st.titles}>
            <Text style={st.title} accessibilityRole="header" numberOfLines={1} testID={`${kind}-heading`}>{heading}</Text>
            <Text style={st.count} testID={`${kind}-count`}>{count}</Text>
          </View>
          <SortBar sorts={sortsFor(section)} active={effSort} prefix={kind} u={u} strings={strings} onPick={setSort} />
        </View>
        <PosterGrid view={view} cols={cols} ctx={ctx} tv={tv} viewKey={`${cat}:${effSort}`} testID={`${kind}-grid`} />
      </View>}
    </View>
  );
}
