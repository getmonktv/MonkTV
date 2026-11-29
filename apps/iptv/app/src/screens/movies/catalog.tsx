// Category rail + sort bar + poster grid over reps(cat), shared by the Movies and Series screens (DESIGN §5.3).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { allowedOf, isBlocked, lockNow, useAccess, useHidden } from '../../data/access';
import { setFocus } from '../../focus';
import { useServices } from '../../services';
import { PinPrompt } from '../access/PinPrompt';
import type { MediaKind, ScreenProps, SortKey } from '../../contracts';
import { ALL, cellSize, columnsFor, gridView, hotRow, isTv, LOCKED, RELOCK, sortsFor, validSort } from './model';
import { createGridStore } from './store';
import { useSyncStatus, useUserTick, useVerdictRev } from './hooks';
import { CategoryRail, PosterGrid, SortBar, colors, railEntries, type CellContext } from './grid';
import type { GridStrings } from './strings';

/** Rail focus applies after this much focus rest (§5.3). */
export const RAIL_REST_MS = 200;
const RAIL_WIDTH = 240;

export interface CatalogScreenProps extends ScreenProps {
  kind: Extract<MediaKind, 'movie' | 'series'>;
  strings: GridStrings;
  title: string;
}

export function CatalogScreen({ kind, strings, title, nav, params }: CatalogScreenProps): ReactElement {
  const services = useServices();
  const { data, playback, target, marks } = services;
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
    return railEntries(section, strings, g.hidden, rule, relock);
  }, [section, source, strings, data.user, userTick, rule, relock]);
  const view = useMemo(() => (section && cat !== LOCKED ? allowedOf(gridView(section, cat, effSort), blocked) : new Uint32Array(0)), [section, cat, effSort, blocked]);

  const { width } = useWindowDimensions();
  const cell = cellSize(target.deviceClass);
  const cols = columnsFor(Math.max(0, width - RAIL_WIDTH - 32), cell);
  const tv = isTv(target);

  // A new verdict table makes a new context, so mounted cells re-read their badge once.
  const verdictRev = useVerdictRev(playback);
  const ctx = useMemo<CellContext | undefined>(() => section && source ? {
    section, store, cell, deviceClass: target.deviceClass, strings, prefix: kind,
    canPlay: (i) => playback.canPlay(hotRow(source, kind, section, i)),
    open: (i) => { if (!isBlocked(data, source, kind, i)) nav.push('detail', { kind, idx: i }); },
  } : undefined, [data, section, source, store, cell.width, target.deviceClass, strings, kind, playback, nav, verdictRev]);

  // nav:category-painted from the passive effect of the commit that swapped the category: React runs it after the browser
  // painted that commit (§6: measured after the 200 ms rest).
  const pendingPaint = useRef(false);
  const catRef = useRef(cat);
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
  const pressRail = useCallback((id: number) => {
    if (id === RELOCK) { lockNow(); toAll(); return; }
    applyCat(id);
    if (id === LOCKED) setTimeout(() => void setFocus('live-pin-1'), 0);
  }, [applyCat, toAll]);
  useEffect(() => {
    if (!pendingPaint.current) return;
    pendingPaint.current = false;
    marks('nav:category-painted');
  }, [cat, marks]);

  if (!section || !source || !ctx) {
    return <View testID={`screen-${kind === 'movie' ? 'movies' : 'series'}`} style={{ flex: 1, backgroundColor: colors.bg }}><Text style={{ color: colors.dim, padding: 24 }}>{strings.noCatalog}</Text></View>;
  }
  return (
    <View testID={`screen-${kind === 'movie' ? 'movies' : 'series'}`} style={{ flex: 1, flexDirection: 'row', backgroundColor: colors.bg }}>
      <CategoryRail entries={entries} active={cat} prefix={kind} restMs={RAIL_REST_MS} onApply={applyCat} onPress={pressRail} width={RAIL_WIDTH} />
      {cat === LOCKED ? <PinPrompt onUnlocked={toAll} /> : <View style={{ flex: 1, paddingHorizontal: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ color: colors.text, fontSize: 22, fontWeight: '600', marginRight: 16 }} accessibilityRole="header">{title}</Text>
          <Text style={{ color: colors.dim }} testID={`${kind}-count`}>{`${view.length} ${strings.items}`}</Text>
        </View>
        <SortBar sorts={sortsFor(section)} active={effSort} prefix={kind} strings={strings} onPick={setSort} />
        <PosterGrid view={view} cols={cols} ctx={ctx} tv={tv} viewKey={`${cat}:${effSort}`} testID={`${kind}-grid`} />
      </View>}
    </View>
  );
}

