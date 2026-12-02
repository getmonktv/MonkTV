// Movies and Series (params.type): the catalog's lists and genres on the left (chips on phones) and a poster grid of the
// chosen one, loaded a page at a time. The remote applies a list after 200 ms of rest; OK or Right applies it at once
// and goes to the grid. Back returns to the same list and poster; Back in the grid goes to the lists first.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import type { Catalog, MediaType, Row as CatalogRow, Title } from '@monktv/catalog';
import { useLang, useStrings } from '../../i18n';
import { rowTitle } from '../../i18n/rows';
import { useBack, type Params } from '../../nav';
import { openTitle, useCatalog } from '../../state';
import {
  Button,
  FocusGroup,
  Poster,
  PosterGrid,
  Pressable,
  Ring,
  Text,
  color,
  createListFocus,
  doesFocusableExist,
  getCurrentFocusKey,
  motion,
  setFocus,
  themed,
  usePress,
  useUi,
  veil,
  type GridCellArgs,
  type Ui,
} from '../../ui';
import { pushFrom, useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { shellStrings } from '../../shell/strings';
import { addPage, failPage, gridFit, type ListData } from './model';
import { strings } from './strings';

interface BrowseSaved {
  row: string;
  pos: number;
}

const GRID = 'browse-grid';
const CELL = 'browse-cell';
const railKey = (i: number): string => `browse-list-${i}`;
const cellKey = (pos: number): string => `${CELL}-${pos}`;

// Loaded lists and genres per catalog: Back shows them at once. Failed lists are not kept.
const listCache = new WeakMap<Catalog, Map<string, ListData>>();
const genreCache = new WeakMap<Catalog, Partial<Record<MediaType, readonly CatalogRow[]>>>();
function cacheOf(catalog: Catalog): Map<string, ListData> {
  let m = listCache.get(catalog);
  if (!m) {
    m = new Map();
    listCache.set(catalog, m);
  }
  return m;
}
/** A list's first page as the device keeps it: Movies and Series open with posters on a warm start. */
function fromCache(r: CatalogRow): ListData | undefined {
  const titles = r.cached();
  return titles ? { titles, page: 1, done: r.style === 'top10' } : undefined;
}
const posterOf = (t: Title): string | undefined => t.poster;

const layout = themed((u) => {
  const railW = u.stacked ? 0 : u.px(320);
  const between = u.stacked ? 0 : u.px(40);
  const top = u.stacked ? 12 : u.px(56);
  const head = u.stacked ? (u.type.title.lineHeight as number) + 8 : (u.type.title.lineHeight as number) + u.px(16);
  const entry = u.stacked ? 0 : u.px(60);
  return { railW, between, top, head, entry, split: u.px(28) };
});

export default function Browse({ params, saved, save }: ScreenProps<Params, BrowseSaved>): ReactElement {
  const type: MediaType = params.type === 'series' ? 'series' : 'movie';
  const frame = useFrame();
  const { u } = frame;
  const L = layout(u);
  const t = useStrings(strings);
  const shell = useStrings(shellStrings);
  const lang = useLang();
  const catalog = useCatalog();

  // ── Lists and genres ──
  const lists = useMemo(() => catalog.rows(type), [catalog, type]);
  const [genres, setGenres] = useState<{ catalog: Catalog; rows: readonly CatalogRow[] | undefined }>(() => ({
    catalog,
    rows: genreCache.get(catalog)?.[type],
  }));
  const genreRows = genres.catalog === catalog ? genres.rows : genreCache.get(catalog)?.[type];
  useEffect(() => {
    if (genreCache.get(catalog)?.[type]) return undefined;
    const ctl = new AbortController();
    const done = (rows: readonly CatalogRow[]): void => {
      if (ctl.signal.aborted) return;
      genreCache.set(catalog, { ...genreCache.get(catalog), [type]: rows });
      setGenres({ catalog, rows });
    };
    // Without genres the lists still work.
    catalog.genreRows(type, ctl.signal).then(done, () => {
      if (!ctl.signal.aborted) setGenres({ catalog, rows: [] });
    });
    return () => ctl.abort();
  }, [catalog, type]);
  const entries = useMemo(() => (genreRows ? lists.concat(genreRows) : lists), [lists, genreRows]);
  const names = useMemo(() => entries.map((r) => rowTitle(r, lang)), [entries, lang]);

  // The chosen list. A saved genre waits for the genres; one that is gone falls back to the first list.
  const [chosen, setChosen] = useState<string>(() => saved?.row ?? lists[0]?.id ?? '');
  const activeAt = entries.findIndex((r) => r.id === chosen);
  const settled = activeAt >= 0 || genreRows !== undefined;
  const active = activeAt >= 0 ? activeAt : settled ? 0 : -1;
  const row = active >= 0 ? entries[active] : undefined;

  // ── Pages ──
  const [data, setData] = useState<{ catalog: Catalog; lists: ReadonlyMap<string, ListData> }>(() => ({
    catalog,
    lists: new Map(cacheOf(catalog)),
  }));
  const known = data.catalog === catalog ? data.lists : cacheOf(catalog);
  const list = row ? (known.get(row.id) ?? fromCache(row)) : undefined;
  const knownNow = useRef(known);
  knownNow.current = known;
  const loading = useRef(new Map<string, AbortController>());
  useEffect(() => {
    const map = loading.current;
    return () => {
      map.forEach((c) => c.abort());
      map.clear();
    };
  }, [catalog]);
  const put = useCallback(
    (id: string, d: ListData | undefined) => {
      const cache = cacheOf(catalog);
      if (d && !d.failed) cache.set(id, d);
      else cache.delete(id);
      setData((s) => {
        const next = new Map(s.catalog === catalog ? s.lists : cache);
        if (d) next.set(id, d);
        else next.delete(id);
        return { catalog, lists: next };
      });
    },
    [catalog],
  );
  const load = useCallback(
    (r: CatalogRow, more: boolean) => {
      const cur = knownNow.current.get(r.id) ?? fromCache(r);
      if (loading.current.has(r.id) || (cur && (!more || cur.done))) return;
      const page = cur ? cur.page + 1 : 1;
      const ctl = new AbortController();
      loading.current.set(r.id, ctl);
      r.load(page, ctl.signal).then(
        (titles) => {
          if (ctl.signal.aborted) return;
          loading.current.delete(r.id);
          put(r.id, addPage(knownNow.current.get(r.id) ?? fromCache(r), titles, page, r.style === 'top10'));
        },
        () => {
          if (ctl.signal.aborted) return;
          loading.current.delete(r.id);
          put(r.id, failPage(knownNow.current.get(r.id) ?? fromCache(r), page));
        },
      );
    },
    [put],
  );
  useEffect(() => {
    if (row && !list) load(row, false);
  }, [row, list, load]);
  const onEndReached = useCallback(() => {
    if (row) load(row, true);
  }, [row, load]);

  // ── Choosing a list ──
  const rowNow = useRef(row);
  rowNow.current = row;
  const focus = useMemo(() => createListFocus(CELL), []);
  const apply = useCallback(
    (i: number) => {
      const r = entries[i];
      if (!r) return;
      // The same list again: one that failed loads again.
      if (r.id === rowNow.current?.id) {
        if (knownNow.current.get(r.id)?.failed) put(r.id, undefined);
        return;
      }
      focus.setState({ focused: -1 });
      setChosen(r.id);
    },
    [entries, focus, put],
  );
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hold = useCallback(() => {
    if (rest.current !== undefined) clearTimeout(rest.current);
    rest.current = undefined;
  }, []);
  useEffect(() => hold, [hold]);
  const onFocusEntry = useCallback(
    (i: number) => {
      hold();
      rest.current = setTimeout(() => {
        rest.current = undefined;
        apply(i);
      }, motion.railRestMs);
    },
    [hold, apply],
  );
  // OK or Right on a list: it applies now and the grid takes the focus once its first page is there, unless the user
  // moved meanwhile.
  const [toGrid, setToGrid] = useState<{ row: string; from: string } | undefined>();
  const enter = useCallback(
    (i: number) => {
      hold();
      const r = entries[i];
      if (!r) return;
      if (r.id === rowNow.current?.id && (knownNow.current.get(r.id) ?? fromCache(r))?.titles.length) {
        void setFocus(GRID);
        return;
      }
      apply(i);
      setToGrid({ row: r.id, from: railKey(i) });
    },
    [entries, apply, hold],
  );
  const onPressEntry = useCallback(
    (i: number) => {
      if (u.stacked) {
        hold();
        apply(i);
      } else enter(i);
    },
    [u.stacked, hold, apply, enter],
  );

  // ── Grid ──
  const area = u.stacked ? u.width - u.gutter * 2 : u.width - frame.rail - u.gutter - L.railW - L.between - u.gutter;
  const { cols, cell } = useMemo(() => gridFit(area, u.stacked ? u.poster.width : u.px(180), u.gap), [area, u, u.gap]);
  const items = list?.titles;
  useEffect(() => {
    if (!toGrid || toGrid.row !== row?.id || !items) return;
    setToGrid(undefined);
    if (items.length && getCurrentFocusKey() === toGrid.from) focus.want(0);
  }, [toGrid, row, items, focus]);
  const posterH = Math.round(cell * 1.5);
  const pad = u.ring + u.ringGap + u.lift;
  const gridRowH = pad + posterH + (u.stacked ? u.gap : u.px(28));
  const ranked = row?.style === 'top10';
  const renderCell = useCallback(
    ({ item, pos, focused }: GridCellArgs<Title>) => (
      <Poster
        name={item.name}
        image={item.poster}
        rank={ranked ? pos + 1 : 0}
        focused={focused}
        width={cell}
        height={posterH}
      />
    ),
    [ranked, cell, posterH],
  );
  const onPress = useCallback(
    (x: Title, pos: number) => {
      const r = rowNow.current;
      if (!r) return;
      openTitle(x);
      pushFrom(save, { row: r.id, pos }, 'title', { id: x.id });
    },
    [save],
  );
  const onExit = useCallback(
    (dir: 'up' | 'down' | 'left' | 'right') => {
      // Left goes to the chosen list (by position it could be any of them), Up on a phone to its chip.
      if ((!u.stacked && dir === 'left') || (u.stacked && dir === 'up')) {
        const at = entries.findIndex((r) => r.id === rowNow.current?.id);
        if (at >= 0 && doesFocusableExist(railKey(at))) void setFocus(railKey(at));
        return true;
      }
      // The other edges stay put.
      return true;
    },
    [u.stacked, entries],
  );

  // Back in the grid: the lists first, then the shell (menu, exit prompt). Phones have no remote focus to move.
  useBack(() => {
    const cur = getCurrentFocusKey();
    if (u.stacked || !cur || cur.indexOf(`${CELL}-`) !== 0 || active < 0 || !doesFocusableExist(railKey(active)))
      return false;
    void setFocus(railKey(active));
    return true;
  });

  // ── Focus on arrival: the saved poster (Back), else the first poster, else the chosen list ──
  const arrived = useRef(false);
  const [first, setFirst] = useState<string | undefined>();
  useEffect(() => {
    if (arrived.current || !items || !row) return;
    arrived.current = true;
    if (saved && saved.row === row.id && items.length) focus.want(Math.min(saved.pos, items.length - 1));
    else setFirst(items.length ? cellKey(0) : railKey(active));
  }, [items, row, saved, focus, active]);
  useInitialFocus(first, !!first);

  const title = type === 'movie' ? shell.sections.movies : shell.sections.series;
  const grid = (
    <GridArea
      key={row?.id ?? ''}
      u={u}
      items={items}
      failed={!!list?.failed}
      cols={cols}
      cell={cell}
      posterH={posterH}
      rowH={gridRowH}
      inset={u.stacked ? u.gutter : L.between}
      focus={focus}
      renderCell={renderCell}
      onPress={onPress}
      onExit={onExit}
      onEndReached={onEndReached}
      emptyText={t.empty}
      failedText={t.failed}
    />
  );
  if (u.stacked) {
    return (
      <View style={{ flex: 1, paddingTop: frame.top + L.top, paddingBottom: frame.bottom }} testID="screen-browse">
        <Text variant="title" accessibilityRole="header" style={{ paddingHorizontal: u.gutter }}>
          {title}
        </Text>
        <Chips names={names} active={active} label={t.lists} onPress={onPressEntry} />
        {grid}
      </View>
    );
  }
  return (
    <View style={{ flex: 1, flexDirection: 'row', paddingTop: L.top, paddingLeft: u.gutter }} testID="screen-browse">
      <View style={{ width: L.railW }}>
        <View style={{ height: L.head }}>
          <Text variant="title" numberOfLines={1} accessibilityRole="header">
            {title}
          </Text>
        </View>
        <Lists
          names={names}
          split={lists.length}
          active={active}
          label={t.lists}
          onFocusEntry={onFocusEntry}
          onPressEntry={onPressEntry}
          onRight={enter}
        />
      </View>
      {/* No heading of its own: the lists mark the one shown. */}
      <View style={{ flex: 1 }}>{grid}</View>
    </View>
  );
}

// ── The grid area: skeletons, the grid, or what to do ──

interface GridAreaProps {
  u: Ui;
  items: readonly Title[] | undefined;
  failed: boolean;
  cols: number;
  cell: number;
  posterH: number;
  rowH: number;
  inset: number;
  focus: ReturnType<typeof createListFocus>;
  renderCell(a: GridCellArgs<Title>): ReactElement;
  onPress(x: Title, pos: number): void;
  onExit(dir: 'up' | 'down' | 'left' | 'right', pos: number): boolean;
  onEndReached(): void;
  emptyText: string;
  failedText: string;
}

function GridArea(p: GridAreaProps): ReactElement {
  const { u, items, cols, cell, posterH, rowH, inset } = p;
  if (!items) {
    // Two rows of stone in the grid's own places.
    const cells: ReactElement[] = [];
    for (let k = 0; k < cols * 2; k++) {
      cells.push(
        <View
          key={k}
          style={{
            width: cell,
            height: posterH,
            marginRight: u.gap,
            marginBottom: rowH - posterH,
            borderRadius: u.radius.poster,
            backgroundColor: color.stone,
          }}
        />,
      );
    }
    return (
      <View style={{ flex: 1, overflow: 'hidden' }} testID="browse-loading">
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            paddingLeft: inset,
            paddingTop: u.ring + u.ringGap + u.lift,
            width: inset + cols * (cell + u.gap),
          }}
        >
          {cells}
        </View>
      </View>
    );
  }
  if (!items.length) {
    return (
      <View style={{ flex: 1, paddingLeft: inset, paddingRight: u.gutter, paddingTop: u.stacked ? 8 : u.px(8) }}>
        <Text variant="body" tone="ash" testID="browse-empty">
          {p.failed ? p.failedText : p.emptyText}
        </Text>
      </View>
    );
  }
  return (
    <FocusGroup focusKey={GRID} style={{ flex: 1 }}>
      <PosterGrid
        items={items}
        cols={cols}
        cellWidth={cell}
        rowHeight={rowH}
        focus={p.focus}
        renderCell={p.renderCell}
        onPress={p.onPress}
        onExit={p.onExit}
        onEndReached={p.onEndReached}
        imageOf={posterOf}
        inset={inset}
        testID="browse-grid"
      />
    </FocusGroup>
  );
}

// ── Wide: the lists, then the genres ──

interface ListsProps {
  names: readonly string[];
  split: number;
  active: number;
  label: string;
  onFocusEntry(i: number): void;
  onPressEntry(i: number): void;
  onRight(i: number): void;
}

function Lists({ names, split, active, label, onFocusEntry, onPressEntry, onRight }: ListsProps): ReactElement {
  const u = useUi();
  const L = layout(u);
  const scroll = useRef<ScrollViewInstance>(null);
  const viewH = useRef(0);
  const ring = u.ring + u.ringGap;
  const topOf = useCallback((i: number) => i * L.entry + (i >= split ? L.split : 0), [L, split]);
  // Scroll once per change of entry, without animation, keeping the entry in the middle.
  const shown = useRef(-1);
  const reveal = useCallback(
    (i: number) => {
      if (i === shown.current) return;
      shown.current = i;
      scroll.current?.scrollTo({ y: Math.max(0, topOf(i) + L.entry / 2 - viewH.current / 2), animated: false });
    },
    [topOf, L],
  );
  const focusEntry = useCallback(
    (i: number) => {
      reveal(i);
      onFocusEntry(i);
    },
    [reveal, onFocusEntry],
  );
  // The chosen list in view, also when it is a genre that came after the first layout (Back).
  useEffect(() => {
    if (active >= 0 && viewH.current) reveal(active);
  }, [active, reveal]);
  return (
    <FocusGroup focusKey="browse-lists" style={{ flex: 1 }} {...(active >= 0 ? { preferred: railKey(active) } : {})}>
      {/* The ring sits outside an entry: the list has room for it on every side. */}
      <ScrollView
        ref={scroll}
        style={{ flex: 1, marginLeft: -ring }}
        showsVerticalScrollIndicator={false}
        accessibilityLabel={label}
        onLayout={(e) => {
          viewH.current = e.nativeEvent.layout.height;
          if (active >= 0) reveal(active);
        }}
        contentContainerStyle={{ paddingTop: ring, paddingBottom: u.px(48), paddingLeft: ring, paddingRight: u.px(24) }}
      >
        {names.map((name, i) => (
          <Entry
            key={i}
            index={i}
            name={name}
            active={i === active}
            gapAbove={i === split && i > 0 ? L.split : 0}
            onFocusEntry={focusEntry}
            onPressEntry={onPressEntry}
            onRight={onRight}
          />
        ))}
      </ScrollView>
    </FocusGroup>
  );
}

const Entry = memo(function Entry({
  index,
  name,
  active,
  gapAbove,
  onFocusEntry,
  onPressEntry,
  onRight,
}: {
  index: number;
  name: string;
  active: boolean;
  gapAbove: number;
  onFocusEntry(i: number): void;
  onPressEntry(i: number): void;
  onRight(i: number): void;
}): ReactElement {
  const u = useUi();
  const L = layout(u);
  const onFocus = useCallback(() => onFocusEntry(index), [onFocusEntry, index]);
  const onPress = useCallback(() => onPressEntry(index), [onPressEntry, index]);
  const onArrow = useCallback(
    (d: string) => {
      if (d !== 'right') return true;
      onRight(index);
      return false;
    },
    [onRight, index],
  );
  const { ref, focused, press } = usePress({ focusKey: railKey(index), onFocus, onPress, onArrow });
  const inset = u.px(20);
  return (
    <View style={{ height: L.entry + gapAbove, justifyContent: 'flex-end' }}>
      <Pressable
        ref={ref}
        onPress={press}
        accessibilityRole="tab"
        accessibilityLabel={name}
        aria-selected={active}
        testID={railKey(index)}
        style={{
          height: L.entry - u.px(8),
          marginBottom: u.px(8),
          justifyContent: 'center',
          paddingLeft: inset,
          paddingRight: u.px(12),
          borderRadius: u.radius.pill,
          backgroundColor: focused ? veil(0.12) : 'transparent',
        }}
      >
        {active ? (
          <View
            style={{
              position: 'absolute',
              left: u.px(6),
              width: u.px(6),
              height: u.px(6),
              borderRadius: u.radius.pill,
              backgroundColor: color.bone,
            }}
          />
        ) : null}
        <Text
          variant="body"
          numberOfLines={1}
          style={{ color: focused || active ? color.bone : color.ash, fontWeight: active ? '700' : '400' }}
        >
          {name}
        </Text>
        <Ring u={u} radius={u.radius.pill} on={focused} />
      </Pressable>
    </View>
  );
});

// ── Phones: one line of chips ──

function Chips({
  names,
  active,
  label,
  onPress,
}: {
  names: readonly string[];
  active: number;
  label: string;
  onPress(i: number): void;
}): ReactElement {
  const u = useUi();
  const scroll = useRef<ScrollViewInstance>(null);
  const xs = useRef<number[]>([]);
  const shown = useRef(false);
  // The chosen chip in view once it has a place (Back to a genre further right).
  const show = useCallback(() => {
    const x = xs.current[active];
    if (shown.current || active < 0 || x === undefined) return;
    shown.current = true;
    if (x > u.width / 2) scroll.current?.scrollTo({ x: Math.max(0, x - u.gutter), animated: false });
  }, [active, u]);
  return (
    <View style={{ height: u.button + 24 }}>
      <ScrollView
        ref={scroll}
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityLabel={label}
        contentContainerStyle={{ paddingHorizontal: u.gutter, paddingVertical: 12, alignItems: 'center' }}
      >
        {names.map((name, i) => (
          <View
            key={i}
            style={{ marginRight: 8 }}
            onLayout={(e) => {
              xs.current[i] = e.nativeEvent.layout.x;
              if (i === active) show();
            }}
          >
            <ListChip index={i} name={name} selected={i === active} onPress={onPress} />
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const ListChip = memo(function ListChip({
  index,
  name,
  selected,
  onPress,
}: {
  index: number;
  name: string;
  selected: boolean;
  onPress(i: number): void;
}): ReactElement {
  const press = useCallback(() => onPress(index), [onPress, index]);
  return <Button label={name} selected={selected} focusKey={railKey(index)} onPress={press} testID={railKey(index)} />;
});
