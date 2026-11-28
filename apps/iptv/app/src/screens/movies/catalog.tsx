// Category rail + sort bar + poster grid over reps(cat), shared by the Movies and Series screens (DESIGN §5.3).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { useServices } from '../../services';
import type { MediaKind, ScreenProps, SortKey } from '../../contracts';
import { ALL, cellSize, columnsFor, gridView, hotRow, isTv, railCounts, sortsFor, validSort } from './model';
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
  const syncTick = useSyncStatus(data);
  const section = useMemo(() => (source ? data.section(source, kind) : undefined), [data, source, kind, syncTick]);
  const userTick = useUserTick(data.user);
  const store = useMemo(() => createGridStore(), []);
  useEffect(() => () => store.dispose(), [store]);

  const initialCat = typeof params?.cat === 'number' ? params.cat : ALL;
  const [cat, setCat] = useState<number>(initialCat);
  const [sort, setSort] = useState<SortKey>('provider');
  const effSort = section ? validSort(section, sort) : 'provider';

  const counts = useMemo(() => (section ? railCounts(section) : []), [section]);
  const entries = useMemo(() => {
    if (!section || !source) return [];
    const g = data.user.groups(source);
    return railEntries(section, counts, strings.all, g.hidden, g.locked);
  }, [section, source, counts, strings.all, data.user, userTick]);
  const view = useMemo(() => (section ? gridView(section, cat, effSort) : new Uint32Array(0)), [section, cat, effSort]);

  const { width } = useWindowDimensions();
  const cell = cellSize(target.deviceClass);
  const cols = columnsFor(Math.max(0, width - RAIL_WIDTH - 32), cell);
  const tv = isTv(target);

  // A new verdict table makes a new context, so mounted cells re-read their badge once.
  const verdictRev = useVerdictRev(playback);
  const ctx = useMemo<CellContext | undefined>(() => section && source ? {
    section, store, cell, deviceClass: target.deviceClass, strings, prefix: kind,
    canPlay: (i) => playback.canPlay(hotRow(source, kind, section, i)),
    open: (i) => nav.push('detail', { kind, idx: i }),
    focus: (pos) => store.move(pos),
  } : undefined, [section, source, store, cell.width, target.deviceClass, strings, kind, playback, nav, verdictRev]);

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
      <CategoryRail entries={entries} active={cat} prefix={kind} restMs={RAIL_REST_MS} onApply={applyCat} width={RAIL_WIDTH} />
      <View style={{ flex: 1, paddingHorizontal: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ color: colors.text, fontSize: 22, fontWeight: '600', marginRight: 16 }} accessibilityRole="header">{title}</Text>
          <Text style={{ color: colors.dim }} testID={`${kind}-count`}>{`${view.length} ${strings.items}`}</Text>
        </View>
        <SortBar sorts={sortsFor(section)} active={effSort} prefix={kind} strings={strings} onPick={setSort} />
        <PosterGrid view={view} cols={cols} ctx={ctx} tv={tv} viewKey={`${cat}:${effSort}`} testID={`${kind}-grid`} />
      </View>
    </View>
  );
}

