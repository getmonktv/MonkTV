// Movies and Series (params.type): the catalog's lists and genres on the left (chips on phones) and a poster grid of the
// chosen one, loaded a page at a time. The remote applies a list after 200 ms of rest; OK or Right applies it at once
// and goes to the grid. Back returns to the same list and poster; Back in the grid goes to the lists first.
// The section is the search's scope: 🔍 in the header (phones) or the "Search movies" entry above the lists (wide)
// opens a field that searches only this type; its results end with "Search … everywhere", and an empty field shows
// the last chosen list. Back from a title shows the same results.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import type { Catalog, MediaType, Row as CatalogRow, Title } from '@monktv/catalog';
import { useLang, useStrings } from '../../i18n';
import { rowTitle } from '../../i18n/rows';
import { nav, useBack, type Params } from '../../nav';
import { openTitle, useCatalog } from '../../state';
import {
  Button,
  FocusGroup,
  Focusable,
  Icon,
  IconButton,
  Poster,
  posterOf,
  PosterGrid,
  Pressable,
  Pulse,
  Ring,
  Segmented,
  Skel,
  Text,
  TextField,
  color,
  createListFocus,
  doesFocusableExist,
  getCurrentFocusKey,
  motion,
  setFocus,
  themed,
  useChrome,
  usePress,
  useUi,
  tint,
  veil,
  type GridCellArgs,
  type SegmentedOption,
  type Ui,
  glides,
} from '../../ui';
import { pushFrom, useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { sectionOf } from '../../shell/sections';
import { shellStrings } from '../../shell/strings';
import { FadeIn } from '../live/parts';
import { MIN_CATALOG, createSearchRunner, type Outcome } from '../search/model';
import { strings as searchStrings } from '../search/strings';
import { addPage, failPage, gridFit, type ListData } from './model';
import { strings } from './strings';

interface BrowseSaved {
  row: string;
  pos: number;
  /** The search's text while it was open. */
  q?: string;
}

const GRID = 'browse-grid';
const CELL = 'browse-cell';
const FIELD = 'browse-q';
const SEARCH_ENTRY = 'browse-search';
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
/** The last scoped search's answer: Back from a title shows the same results at once. */
let lastSearch: { catalog: Catalog; type: MediaType; q: string; titles: Title[] } | undefined;
const kept = (catalog: Catalog, type: MediaType, q: string): Title[] | undefined =>
  lastSearch && lastSearch.catalog === catalog && lastSearch.type === type && lastSearch.q === q
    ? lastSearch.titles
    : undefined;

const layout = themed((u) => {
  const railW = u.stacked ? 0 : u.px(320);
  const between = u.stacked ? 0 : u.px(40);
  const top = u.stacked ? 12 : u.px(56);
  const head = u.stacked ? (u.type.title.lineHeight as number) + 8 : (u.type.title.lineHeight as number) + u.px(16);
  const entry = u.stacked ? 0 : u.px(60);
  return { railW, between, top, head, entry, split: u.px(28), bar: 52 };
});

export default function Browse({ params, saved, save }: ScreenProps<Params, BrowseSaved>): ReactElement {
  const type: MediaType = params.type === 'series' ? 'series' : 'movie';
  const frame = useFrame();
  const { u } = frame;
  const L = layout(u);
  const t = useStrings(strings);
  const st = useStrings(searchStrings);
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

  // ── Search in this section: the field's text (undefined: closed), the query after the rest, the answer ──
  const [text, setText] = useState<string | undefined>(saved?.q);
  const searching = text !== undefined;
  const textNow = useRef(text);
  textNow.current = text;
  const [query, setQuery] = useState(() => (saved?.q ?? '').trim());
  const [found, setFound] = useState<{ q: string; outcome: Outcome<Title[]> } | undefined>(() => {
    const titles = kept(catalog, type, (saved?.q ?? '').trim());
    return titles ? { q: (saved?.q ?? '').trim(), outcome: { value: titles } } : undefined;
  });
  const runner = useMemo(
    () =>
      createSearchRunner<Title[]>({
        run: (q, signal) => (q.length < MIN_CATALOG ? Promise.resolve([]) : catalog.search(q, signal, type)),
        onQuery: setQuery,
        onResult: (q, outcome) => {
          if ('value' in outcome) lastSearch = { catalog, type, q, titles: outcome.value };
          setFound({ q, outcome });
        },
      }),
    [catalog, type],
  );
  useEffect(() => {
    const q = textNow.current?.trim();
    if (q && !kept(catalog, type, q)) runner.now(q);
    return () => runner.dispose();
  }, [runner, catalog, type]);
  const onChangeText = useCallback(
    (v: string) => {
      setText(v);
      runner.input(v);
    },
    [runner],
  );
  // Two characters or more search; less shows the last chosen list.
  const asked = searching && query.length >= MIN_CATALOG;
  const answer = asked && found && found.q === query ? found.outcome : undefined;

  const onEndReached = useCallback(() => {
    if (row && !asked) load(row, true);
  }, [row, asked, load]);

  // ── Choosing a list ──
  const rowNow = useRef(row);
  rowNow.current = row;
  const focus = useMemo(() => createListFocus(CELL), []);
  // The keyboard opens with a field the user just opened, not with one shown again (Back from a title).
  const [typing, setTyping] = useState(false);
  const openSearch = useCallback(() => {
    if (textNow.current !== undefined) return;
    focus.setState({ focused: -1 });
    setTyping(true);
    setText('');
  }, [focus]);
  const closeSearch = useCallback(() => {
    if (textNow.current === undefined) return;
    focus.setState({ focused: -1 });
    setText(undefined);
    runner.now('');
  }, [focus, runner]);
  const apply = useCallback(
    (i: number) => {
      const r = entries[i];
      if (!r) return;
      closeSearch();
      // The same list again: one that failed loads again.
      if (r.id === rowNow.current?.id) {
        if (knownNow.current.get(r.id)?.failed) put(r.id, undefined);
        return;
      }
      focus.setState({ focused: -1 });
      setChosen(r.id);
    },
    [entries, focus, put, closeSearch],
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
      if (
        r.id === rowNow.current?.id &&
        textNow.current === undefined &&
        (knownNow.current.get(r.id) ?? fromCache(r))?.titles.length
      ) {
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
  // The search entry (wide): it opens the field once it rests; OK or Right opens it now and focuses the field.
  const onFocusSearch = useCallback(() => {
    hold();
    rest.current = setTimeout(() => {
      rest.current = undefined;
      openSearch();
    }, motion.railRestMs);
  }, [hold, openSearch]);
  const onEnterSearch = useCallback(() => {
    hold();
    openSearch();
    requestAnimationFrame(() => void setFocus(FIELD));
  }, [hold, openSearch]);

  // ── Grid ──
  const area = u.stacked ? u.width - u.gutter * 2 : u.width - frame.rail - u.gutter - L.railW - L.between - u.gutter;
  const { cols, cell } = useMemo(() => gridFit(area, u.stacked ? u.poster.width : u.px(180), u.gap), [area, u, u.gap]);
  const items = asked ? (answer && 'value' in answer ? answer.value : answer ? [] : undefined) : list?.titles;
  const failed = asked ? !!answer && 'failed' in answer : !!list?.failed;
  useEffect(() => {
    if (!toGrid || toGrid.row !== row?.id || !items) return;
    setToGrid(undefined);
    if (items.length && getCurrentFocusKey() === toGrid.from) focus.want(0);
  }, [toGrid, row, items, focus]);
  const posterH = Math.round(cell * 1.5);
  const pad = u.ring + u.ringGap + u.lift;
  const gridRowH = pad + posterH + (u.stacked ? u.gap : u.px(28));
  const ranked = !asked && row?.style === 'top10';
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
      const q = textNow.current;
      pushFrom(save, { row: r.id, pos, ...(q !== undefined ? { q } : {}) }, 'title', { id: x.id });
    },
    [save],
  );
  const onExit = useCallback(
    (dir: 'up' | 'down' | 'left' | 'right') => {
      const open = textNow.current !== undefined;
      // Up from the results (wide) goes to the field.
      if (!u.stacked && dir === 'up' && open) {
        void setFocus(FIELD);
        return true;
      }
      // Left goes to the search entry or the chosen list (by position it could be any of them), Up on a phone to the
      // chosen chip.
      if ((!u.stacked && dir === 'left') || (u.stacked && dir === 'up' && !open)) {
        if (open && !u.stacked) {
          void setFocus(SEARCH_ENTRY);
          return true;
        }
        const at = entries.findIndex((r) => r.id === rowNow.current?.id);
        if (at >= 0 && doesFocusableExist(railKey(at))) void setFocus(railKey(at));
        return true;
      }
      // The other edges stay put.
      return true;
    },
    [u.stacked, entries],
  );

  // Back: phones clear the field, then close it. Wide: the field goes to the search entry, the grid to the field or
  // the chosen list; then the shell (menu, exit prompt).
  useBack(() => {
    const q = textNow.current;
    if (u.stacked) {
      if (q === undefined) return false;
      if (q.trim()) {
        setText('');
        runner.now('');
      } else closeSearch();
      return true;
    }
    const cur = getCurrentFocusKey();
    if (cur === FIELD) {
      void setFocus(SEARCH_ENTRY);
      return true;
    }
    if (!cur || cur.indexOf(`${CELL}-`) !== 0) return false;
    if (q !== undefined) {
      void setFocus(FIELD);
      return true;
    }
    if (active < 0 || !doesFocusableExist(railKey(active))) return false;
    void setFocus(railKey(active));
    return true;
  });

  // ── Focus on arrival: the saved poster (Back), else the first poster, else the chosen list (or the field) ──
  const arrived = useRef(false);
  const [first, setFirst] = useState<string | undefined>();
  useEffect(() => {
    if (arrived.current || !items || !row) return;
    arrived.current = true;
    const back = saved && (saved.q !== undefined || saved.row === row.id);
    if (back && items.length) focus.want(Math.min(saved.pos, items.length - 1));
    else setFirst(items.length ? cellKey(0) : searching ? FIELD : railKey(active));
  }, [items, row, saved, focus, active, searching]);
  useInitialFocus(first, !!first);

  const title = type === 'movie' ? shell.sections.movies : shell.sections.series;
  const { four } = useChrome();
  const kinds = useMemo<SegmentedOption<'movies' | 'series'>[]>(
    () => [
      { id: 'movies', label: shell.sections.movies, testID: 'browse-kind-movies' },
      { id: 'series', label: shell.sections.series, testID: 'browse-kind-series' },
    ],
    [shell],
  );
  const searchLabel = type === 'movie' ? t.searchMovies : t.searchSeries;
  const q = (text ?? '').trim();
  const grid = (
    <GridArea
      key={asked ? `q:${query}` : (row?.id ?? '')}
      u={u}
      items={items}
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
      emptyText={
        asked
          ? failed
            ? st.catalogDown
            : (type === 'movie' ? t.noMovies : t.noSeries).replace('{q}', query)
          : failed
            ? t.failed
            : t.empty
      }
    />
  );
  const field = searching ? (
    <TextField
      label={searchLabel}
      hideLabel
      value={text}
      onChangeText={onChangeText}
      placeholder={searchLabel}
      autoFocus={u.stacked && typing}
      returnKeyType="done"
      focusKey={FIELD}
      testID={FIELD}
    />
  ) : null;
  const everywhere =
    searching && q ? (
      <Focusable
        focusKey="browse-everywhere"
        testID="browse-everywhere"
        role="link"
        ringRadius={u.radius.panel}
        onPress={() => nav.reset('search', { q })}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: u.button,
          marginHorizontal: u.stacked ? u.gutter : L.between,
          marginBottom: u.stacked ? 4 : u.px(12),
          paddingHorizontal: u.stacked ? 8 : u.px(16),
          borderRadius: u.radius.panel,
        }}
      >
        <Icon name="search" size={u.stacked ? 18 : u.px(28)} color={color.ash} />
        <Text variant="body" numberOfLines={1} style={{ flex: 1, marginHorizontal: u.stacked ? 10 : u.px(16) }}>
          {t.everywhere.replace('{q}', q)}
        </Text>
        <Icon name="chevron-right" size={u.stacked ? 18 : u.px(28)} color={color.ash} />
      </Focusable>
    ) : null;
  if (u.stacked) {
    return (
      <View style={{ flex: 1, paddingTop: frame.top + L.top, paddingBottom: frame.bottom }} testID="screen-browse">
        <View style={{ height: L.bar, flexDirection: 'row', alignItems: 'center', paddingHorizontal: u.gutter }}>
          {searching ? (
            <>
              {/* The field's own bottom margin hangs below the line. */}
              <View style={{ flex: 1, height: u.button, marginRight: 8 }}>{field}</View>
              <IconButton icon="close" label={t.closeSearch} onPress={closeSearch} testID="browse-close" />
            </>
          ) : (
            <>
              {four ? (
                // Series shares Movies' tab (an iPhone's bar): the switch between them is the page's title.
                <View style={{ flex: 1, alignItems: 'flex-start' }}>
                  <View style={{ width: 220 }}>
                    <Segmented
                      options={kinds}
                      value={type === 'movie' ? 'movies' : 'series'}
                      onChange={(id) => {
                        const s = sectionOf(id);
                        nav.select(s.screen, s.params);
                      }}
                    />
                  </View>
                </View>
              ) : (
                <Text variant="title" numberOfLines={1} accessibilityRole="header" style={{ flex: 1 }}>
                  {title}
                </Text>
              )}
              <IconButton icon="search" label={searchLabel} onPress={openSearch} testID="browse-search" />
            </>
          )}
        </View>
        {searching ? everywhere : <Chips names={names} active={active} label={t.lists} onPress={onPressEntry} />}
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
        <SearchEntry label={searchLabel} active={searching} onFocus={onFocusSearch} onEnter={onEnterSearch} />
        <Lists
          names={names}
          split={lists.length}
          active={searching ? -1 : active}
          label={t.lists}
          onFocusEntry={onFocusEntry}
          onPressEntry={onPressEntry}
          onRight={enter}
        />
      </View>
      {/* No heading of its own: the lists mark the one shown. */}
      <View style={{ flex: 1 }}>
        {searching ? (
          <View style={{ paddingLeft: L.between, paddingRight: u.gutter, paddingTop: u.ring + u.ringGap }}>
            {field}
          </View>
        ) : null}
        {everywhere}
        {grid}
      </View>
    </View>
  );
}

// ── The grid area: skeletons, the grid, or what to do ──

interface GridAreaProps {
  u: Ui;
  items: readonly Title[] | undefined;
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
  /** Why there is nothing: an empty list, one that failed, a search with no match. */
  emptyText: string;
}

function GridArea(p: GridAreaProps): ReactElement {
  const { u, items, cols, cell, posterH, rowH, inset } = p;
  // The grid that replaces the skeleton fades in; a list known at once shows at once.
  const skeleton = useRef(false);
  if (!items) {
    skeleton.current = true;
    // Two rows of posters pulsing in the grid's own places.
    const cells: ReactElement[] = [];
    for (let k = 0; k < cols * 2; k++) {
      cells.push(
        <Skel
          key={k}
          w={cell}
          h={posterH}
          r={u.radius.poster}
          style={{ marginRight: u.gap, marginBottom: rowH - posterH }}
        />,
      );
    }
    return (
      <View style={{ flex: 1, overflow: 'hidden' }}>
        <Pulse
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            paddingLeft: inset,
            paddingTop: u.ring + u.ringGap + u.lift,
            width: inset + cols * (cell + u.gap),
          }}
          testID="browse-loading"
        >
          {cells}
        </Pulse>
      </View>
    );
  }
  if (!items.length) {
    return (
      <View style={{ flex: 1, paddingLeft: inset, paddingRight: u.gutter, paddingTop: u.stacked ? 8 : u.px(8) }}>
        <Text variant="body" tone="ash" testID="browse-empty">
          {p.emptyText}
        </Text>
      </View>
    );
  }
  return (
    <FocusGroup focusKey={GRID} style={{ flex: 1 }}>
      <FadeIn on={skeleton.current}>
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
      </FadeIn>
    </FocusGroup>
  );
}

// ── Wide: "Search movies", then the lists, then the genres ──

/** The entry that opens the search of this section: chosen (a bar beside it) while the field is open. */
function SearchEntry({
  label,
  active,
  onFocus,
  onEnter,
}: {
  label: string;
  active: boolean;
  onFocus(): void;
  onEnter(): void;
}): ReactElement {
  const u = useUi();
  const L = layout(u);
  const onArrow = useCallback(
    (d: string) => {
      if (d !== 'right') return true;
      onEnter();
      return false;
    },
    [onEnter],
  );
  const { ref, focused, press } = usePress({ focusKey: SEARCH_ENTRY, onFocus, onPress: onEnter, onArrow });
  const ring = u.ring + u.ringGap;
  return (
    <View style={{ paddingTop: ring, paddingRight: u.px(24), marginBottom: L.split }}>
      <Pressable
        ref={ref}
        onPress={press}
        accessibilityRole="tab"
        accessibilityLabel={label}
        aria-selected={active}
        testID={SEARCH_ENTRY}
        style={{
          height: L.entry - u.px(8),
          flexDirection: 'row',
          alignItems: 'center',
          paddingLeft: u.px(20),
          paddingRight: u.px(12),
          borderRadius: u.radius.control,
          backgroundColor: active ? tint(focused ? 0.16 : 0.12) : focused ? veil(0.12) : 'transparent',
        }}
      >
        <Icon name="search" size={u.px(28)} color={active ? color.accent : focused ? color.bone : color.ash} />
        <Text
          variant="body"
          numberOfLines={1}
          style={{
            marginLeft: u.px(14),
            color: active ? color.accent : focused ? color.bone : color.ash,
            fontWeight: active ? '700' : '400',
          }}
        >
          {label}
        </Text>
        <Ring u={u} radius={u.radius.control} on={focused} />
      </Pressable>
    </View>
  );
}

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
  // Scroll once per change of entry, keeping the entry in the middle (gliding unless a key is held).
  const shown = useRef(-1);
  const reveal = useCallback(
    (i: number) => {
      if (i === shown.current) return;
      shown.current = i;
      scroll.current?.scrollTo({ y: Math.max(0, topOf(i) + L.entry / 2 - viewH.current / 2), animated: glides() });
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
          borderRadius: u.radius.control,
          backgroundColor: active ? tint(focused ? 0.16 : 0.12) : focused ? veil(0.12) : 'transparent',
        }}
      >
        <Text
          variant="body"
          numberOfLines={1}
          style={{
            color: active ? color.accent : focused ? color.bone : color.ash,
            fontWeight: active ? '700' : '400',
          }}
        >
          {name}
        </Text>
        <Ring u={u} radius={u.radius.control} on={focused} />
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
