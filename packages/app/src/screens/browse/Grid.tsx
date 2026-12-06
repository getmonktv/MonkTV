// Movies' and Series' grid (params.grid), as ARVIO's Discover: a poster grid of the type, loaded a page at a time, of
// either a row's whole list (View all; `row`: a catalog row) or the shared Discover filters (Filters.tsx: chips over the
// grid, each choice applies at once). The Filters entry of the first screen opens it on the chips. `grid: 'search'` is
// the section's search: a field that searches only this type, its results ending with "Search … everywhere". Back from
// a title shows the same grid, filters and poster; Back leaves the page (the search: the results go to the field
// first; phones clear the field first).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import type { MediaType, Title } from '@monktv/catalog';
import { useLang, useStrings } from '../../i18n';
import { rowTitle } from '../../i18n/rows';
import { nav, useBack, type Params } from '../../nav';
import { openTitle, useCatalog } from '../../state';
import {
  BackButton,
  Button,
  FocusGroup,
  Focusable,
  Icon,
  Poster,
  posterOf,
  PosterGrid,
  Pulse,
  Skel,
  Text,
  TextField,
  color,
  createListFocus,
  doesFocusableExist,
  getCurrentFocusKey,
  setFocus,
  themed,
  type GridCellArgs,
  type Ui,
} from '../../ui';
import { pushFrom, useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { shellStrings } from '../../shell/strings';
import { FadeIn } from '../live/parts';
import { createSearchRunner, type Outcome } from '../search/model';
import { strings as searchStrings } from '../search/strings';
import { discoverRow, rowById, useGenres, useGridList, useLists, useWatched } from './data';
import { FilterChips } from './Filters';
import { NO_FILTERS, filtersOf, filtersSet, gridFit, type Filters } from './model';
import { strings } from './strings';

export interface GridSaved {
  /** The row shown, until a filter replaces it. */
  row?: string;
  filters: Filters;
  pos: number;
  /** The search's text. */
  q?: string;
}

const CELL = 'browse-cell';
const FIELD = 'browse-q';
const FILTERS = 'browse-filters';
const FIRST_CHIP = 'browse-f-genre';
const cellKey = (pos: number): string => `${CELL}-${pos}`;

/** The last scoped search's answer: Back from a title shows the same results at once. */
let lastSearch: { type: MediaType; q: string; titles: Title[] } | undefined;
const kept = (type: MediaType, q: string): Title[] | undefined =>
  lastSearch && lastSearch.type === type && lastSearch.q === q ? lastSearch.titles : undefined;

const layout = themed((u) => ({
  top: u.stacked ? 12 : u.px(56),
  bar: u.stacked ? 52 : u.px(96),
}));

export default function Grid({ params, saved, save }: ScreenProps<Params, GridSaved>): ReactElement {
  const type: MediaType = params.type === 'series' ? 'series' : 'movie';
  const search = params.grid === 'search';
  const frame = useFrame();
  const { u } = frame;
  const L = layout(u);
  const t = useStrings(strings);
  const st = useStrings(searchStrings);
  const shell = useStrings(shellStrings);
  const lang = useLang();
  const catalog = useCatalog();
  const discover = catalog.supports('discover');
  const genres = useGenres(catalog, type);
  const lists = useLists(catalog);

  // ── The list: a catalog row, else the filters ──
  const [filters, setFilters] = useState<Filters>(() => saved?.filters ?? filtersOf(params));
  const [rowId, setRowId] = useState<string | undefined>(() =>
    saved ? saved.row : typeof params.row === 'string' ? params.row : undefined,
  );
  const row = useMemo(
    () => (search ? undefined : rowId ? rowById(catalog, type, genres, rowId) : discoverRow(catalog, type, filters)),
    [search, rowId, catalog, type, genres, filters],
  );
  // A row that is not there (once the genres answered): the page says so.
  const missing = !search && !row && (!rowId || genres !== undefined);
  const watched = useWatched();
  const grid = useGridList(lists, search ? undefined : row, !rowId && !!filters.hide, watched);

  // ── The search: the field's text, the query after the rest, the answer ──
  const [text, setText] = useState<string>(saved?.q ?? '');
  const textNow = useRef(text);
  textNow.current = text;
  const [query, setQuery] = useState(() => (saved?.q ?? '').trim());
  const [found, setFound] = useState<{ q: string; outcome: Outcome<Title[]> } | undefined>(() => {
    const titles = kept(type, (saved?.q ?? '').trim());
    return titles ? { q: (saved?.q ?? '').trim(), outcome: { value: titles } } : undefined;
  });
  const runner = useMemo(
    () =>
      createSearchRunner<Title[]>({
        run: (q, signal) => catalog.search(q, signal, type),
        onQuery: setQuery,
        onResult: (q, outcome) => {
          if ('value' in outcome) lastSearch = { type, q, titles: outcome.value };
          setFound({ q, outcome });
        },
      }),
    [catalog, type],
  );
  useEffect(() => {
    const q = textNow.current.trim();
    if (search && q && !kept(type, q)) runner.now(q);
    return () => runner.dispose();
  }, [runner, search, type]);
  const onChangeText = useCallback(
    (v: string) => {
      setText(v);
      runner.input(v);
    },
    [runner],
  );
  const asked = search && !!query;
  const answer = asked && found && found.q === query ? found.outcome : undefined;

  // ── Grid ──
  const focus = useMemo(() => createListFocus(CELL), []);
  const area = u.width - frame.rail - u.gutter * 2;
  const { cols, cell } = useMemo(() => gridFit(area, u.stacked ? u.poster.width : u.px(180), u.gap), [area, u]);
  const items = search
    ? answer && 'value' in answer
      ? answer.value
      : answer
        ? []
        : undefined
    : missing
      ? []
      : grid.titles;
  const failed = search ? !!answer && 'failed' in answer : missing || grid.failed;
  const posterH = Math.round(cell * 1.5);
  const pad = u.ring + u.ringGap + u.lift;
  const rowH = pad + posterH + (u.stacked ? u.gap : u.px(28));
  const ranked = !search && row?.style === 'top10';
  const renderCell = useCallback(
    ({ item, pos, focused }: GridCellArgs<Title>) => (
      <Poster
        name={item.name}
        image={item.poster}
        rank={ranked ? pos + 1 : 0}
        watched={watched.has(item.id)}
        of={item}
        focused={focused}
        width={cell}
        height={posterH}
      />
    ),
    [ranked, cell, posterH, watched],
  );
  const state = useRef({ rowId, filters });
  state.current = { rowId, filters };
  const onPress = useCallback(
    (x: Title, pos: number) => {
      openTitle(x);
      const { rowId: r, filters: f } = state.current;
      pushFrom<GridSaved>(
        save,
        { filters: f, pos, ...(r ? { row: r } : {}), ...(search ? { q: textNow.current } : {}) },
        'title',
        { id: x.id },
      );
    },
    [save, search],
  );
  const onExit = useCallback(
    (dir: 'up' | 'down' | 'left' | 'right') => {
      // Up from the first row: the field, or the filters.
      if (dir === 'up' && !u.stacked) {
        const to = search ? FIELD : FILTERS;
        if (doesFocusableExist(to)) void setFocus(to);
      }
      // Left leaves for the menu; the other edges stay put.
      return dir !== 'left';
    },
    [u.stacked, search],
  );

  // ── Filters: each choice applies at once and shows the grid from its top ──
  const apply = useCallback(
    (f: Filters) => {
      focus.setState({ focused: -1 });
      setRowId(undefined);
      setFilters(f);
    },
    [focus],
  );
  // From the first screen's Filters entry: the focus on the chips.
  const arrived = useRef(false);
  const openOnArrival = !!params.open && !saved && discover;
  useEffect(() => {
    if (!openOnArrival) return;
    arrived.current = true;
    void setFocus(FIRST_CHIP);
  }, [openOnArrival]);

  // Back: the results go to the field first (wide), phones clear the field first; then the page goes.
  useBack(() => {
    if (!search) return false;
    if (u.stacked) {
      if (!textNow.current.trim()) return false;
      setText('');
      runner.now('');
      return true;
    }
    const cur = getCurrentFocusKey();
    if (!cur || cur.indexOf(`${CELL}-`) !== 0) return false;
    void setFocus(FIELD);
    return true;
  });

  // ── Focus on arrival: the saved poster (Back), else the first poster (the field for the search) ──
  const [first, setFirst] = useState<string | undefined>();
  useEffect(() => {
    if (arrived.current || (!items && !(search && !saved))) return;
    arrived.current = true;
    if (saved && items && items.length) focus.want(Math.min(saved.pos, items.length - 1));
    else setFirst(search ? FIELD : items && items.length ? cellKey(0) : discover ? FIRST_CHIP : undefined);
  }, [items, saved, focus, search, discover]);
  useInitialFocus(first, !!first);

  // ── What the page says ──
  const sectionName = type === 'movie' ? shell.sections.movies : shell.sections.series;
  const heading = rowId && row ? rowTitle(row, lang) : sectionName;
  const searchLabel = type === 'movie' ? t.searchMovies : t.searchSeries;
  const q = text.trim();
  const emptyText = search
    ? failed
      ? st.catalogDown
      : (type === 'movie' ? t.noMovies : t.noSeries).replace('{q}', query)
    : failed
      ? t.failed
      : rowId
        ? t.empty
        : filtersSet(filters)
          ? t.noMatch
          : t.empty;

  const chips =
    discover && !search ? (
      <View style={{ marginBottom: u.stacked ? 4 : u.px(8) }}>
        <FilterChips prefix="browse" kind={type} filters={rowId ? NO_FILTERS : filters} onChange={apply} />
      </View>
    ) : null;
  const field = search ? (
    <TextField
      label={searchLabel}
      hideLabel
      value={text}
      onChangeText={onChangeText}
      placeholder={searchLabel}
      autoFocus={u.stacked && !saved}
      returnKeyType="done"
      focusKey={FIELD}
      testID={FIELD}
    />
  ) : null;
  const everywhere =
    search && q ? (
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
          marginHorizontal: u.gutter,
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
  const titleText = (
    <Text variant="title" numberOfLines={1} accessibilityRole="header" testID="browse-heading" style={{ flex: 1 }}>
      {heading}
    </Text>
  );

  return (
    <View
      style={{ flex: 1, paddingTop: (u.stacked ? frame.top : 0) + L.top, paddingBottom: frame.bottom }}
      testID="screen-browse"
    >
      <View
        style={{
          minHeight: L.bar,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: u.gutter,
          marginBottom: u.stacked ? 4 : u.px(16),
        }}
      >
        {/* A TV has the remote's Back; touch screens a button. */}
        {u.tv ? null : (
          <View style={{ marginRight: u.stacked ? 8 : u.px(24) }}>
            <BackButton />
          </View>
        )}
        {search ? (
          // The field's own bottom margin hangs below the line.
          <View style={{ flex: 1, height: u.button }}>{field}</View>
        ) : (
          titleText
        )}
      </View>
      {chips}
      {everywhere}
      {/* The search with an empty field: nothing yet. */}
      {search && !asked ? null : (
        <GridArea
          key={search ? `q:${query}` : (row?.id ?? '')}
          id="browse"
          u={u}
          items={items}
          cols={cols}
          cell={cell}
          posterH={posterH}
          rowH={rowH}
          inset={u.gutter}
          focus={focus}
          renderCell={renderCell}
          onPress={onPress}
          onExit={onExit}
          onEndReached={grid.onEndReached}
          emptyText={emptyText}
          {...(!search && grid.more
            ? { more: { label: grid.more === 'retry' ? t.retry : t.loadMore, onPress: grid.onMore } }
            : {})}
          {...(!search && !rowId && filtersSet(filters)
            ? { onReset: () => apply(NO_FILTERS), resetLabel: t.clear }
            : {})}
        />
      )}
    </View>
  );
}

// ── The grid area: skeletons, the grid, or what to do (also Search's filtered grid) ──

export interface GridAreaProps<T> {
  /** Test ids `<id>-grid`, `-loading`, `-empty`, `-more`; the grid's focus group `<id>-grid`. */
  id: string;
  u: Ui;
  items: readonly T[] | undefined;
  cols: number;
  cell: number;
  posterH: number;
  rowH: number;
  inset: number;
  focus: ReturnType<typeof createListFocus>;
  renderCell(a: GridCellArgs<T>): ReactElement;
  onPress(x: T, pos: number): void;
  onExit(dir: 'up' | 'down' | 'left' | 'right', pos: number): boolean;
  onEndReached(): void;
  /** Why there is nothing: an empty list, one that failed, no match. */
  emptyText: string;
  /** Filters that match nothing: one button that clears them. */
  onReset?(): void;
  resetLabel?: string;
  /** The last item: Retry a page that failed, or Load more (as ARVIO). */
  more?: { label: string; onPress(): void };
  /** Scrolls with the grid (phones: the page above it). */
  header?: ReactElement;
}

export function GridArea<T extends { id: string; poster?: string }>(p: GridAreaProps<T>): ReactElement {
  const { u, items, cols, cell, posterH, rowH, inset, id } = p;
  // The grid that replaces the skeleton fades in; a list known at once shows at once.
  const skeleton = useRef(false);
  const moreKey = `${id}-more`;
  const more = p.more ? (
    <FocusGroup
      style={{
        flexDirection: 'row',
        paddingLeft: inset,
        paddingTop: u.stacked ? 8 : u.px(8),
        paddingBottom: u.stacked ? 24 : u.px(48),
      }}
    >
      <Button icon="refresh" label={p.more.label} focusKey={moreKey} testID={moreKey} onPress={p.more.onPress} />
    </FocusGroup>
  ) : undefined;
  const { onExit } = p;
  const exit = useCallback(
    (dir: 'up' | 'down' | 'left' | 'right', pos: number): boolean => {
      if (dir === 'down' && doesFocusableExist(moreKey)) {
        void setFocus(moreKey);
        return true;
      }
      return onExit(dir, pos);
    },
    [onExit, moreKey],
  );
  if (!items || !items.length) {
    let body: ReactElement;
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
      body = (
        <Pulse
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            paddingLeft: inset,
            paddingTop: u.ring + u.ringGap + u.lift,
            width: inset + cols * (cell + u.gap),
          }}
          testID={`${id}-loading`}
        >
          {cells}
        </Pulse>
      );
    } else
      body = (
        <View style={{ paddingLeft: inset, paddingRight: u.gutter, paddingTop: u.stacked ? 8 : u.px(8) }}>
          <Text variant="body" tone="ash" testID={`${id}-empty`}>
            {p.emptyText}
          </Text>
          {p.more || p.onReset ? (
            <FocusGroup style={{ flexDirection: 'row', marginTop: u.stacked ? 12 : u.px(24) }}>
              {p.more ? (
                <Button
                  icon="refresh"
                  label={p.more.label}
                  focusKey={moreKey}
                  testID={moreKey}
                  onPress={p.more.onPress}
                />
              ) : (
                <Button icon="restart" label={p.resetLabel ?? ''} focusKey={`${id}-empty-reset`} onPress={p.onReset!} />
              )}
            </FocusGroup>
          ) : null}
        </View>
      );
    return (
      <View style={{ flex: 1, overflow: 'hidden' }}>
        {p.header}
        {body}
      </View>
    );
  }
  return (
    <FocusGroup focusKey={`${id}-grid`} style={{ flex: 1 }}>
      <FadeIn on={skeleton.current}>
        <PosterGrid
          items={items}
          cols={cols}
          cellWidth={cell}
          rowHeight={rowH}
          focus={p.focus}
          renderCell={p.renderCell}
          onPress={p.onPress}
          onExit={exit}
          onEndReached={p.onEndReached}
          imageOf={posterOf}
          inset={inset}
          {...(p.header ? { header: p.header } : {})}
          {...(more ? { footer: more } : {})}
          testID={`${id}-grid`}
        />
      </FadeIn>
    </FocusGroup>
  );
}
