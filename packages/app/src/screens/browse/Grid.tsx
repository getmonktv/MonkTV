// Movies' and Series' grid (params.grid), as ARVIO's Discover: a poster grid of the type, loaded a page at a time, of
// either a row's whole list (View all; `row`: a catalog row) or filters (Genre, Sort, Year, Rating) chosen in a centred
// dialog (a sheet on phones; each choice applies at once). The Filters entry of the first screen opens it with the
// dialog open. `grid: 'search'` is the section's search: a field that searches only this type, its results ending with
// "Search … everywhere". Back from a title shows the same grid, filters and poster; Back leaves the page (the search:
// the results go to the field first; phones clear the field first).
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
  Dialog,
  FocusGroup,
  Focusable,
  Icon,
  IconButton,
  Line,
  Poster,
  posterOf,
  PosterGrid,
  Pulse,
  Sheet,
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
import { MIN_CATALOG, createSearchRunner, type Outcome } from '../search/model';
import { strings as searchStrings } from '../search/strings';
import { Section } from '../settings/controls';
import { discoverRow, rowById, useGenres, useLists } from './data';
import { DEFAULT_FILTERS, RATINGS, SORTS, decades, filtersOf, gridFit, isDefault, type Filters } from './model';
import { strings } from './strings';

export interface GridSaved {
  /** The row shown, until a filter replaces it. */
  row?: string;
  filters: Filters;
  pos: number;
  /** The search's text. */
  q?: string;
}

const GRID = 'browse-grid';
const CELL = 'browse-cell';
const FIELD = 'browse-q';
const FILTERS = 'browse-filters';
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
  const list = row ? lists.get(row) : undefined;
  const { load } = lists;
  useEffect(() => {
    if (row && !list) load(row, false);
  }, [row, list, load]);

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
        run: (q, signal) => (q.length < MIN_CATALOG ? Promise.resolve([]) : catalog.search(q, signal, type)),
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
  const asked = search && query.length >= MIN_CATALOG;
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
      : list?.titles;
  const failed = search ? !!answer && 'failed' in answer : missing || !!list?.failed;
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
        focused={focused}
        width={cell}
        height={posterH}
      />
    ),
    [ranked, cell, posterH],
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
  const onEndReached = useCallback(() => {
    if (row) load(row, true);
  }, [row, load]);
  const onExit = useCallback(
    (dir: 'up' | 'down' | 'left' | 'right') => {
      // Up from the first row: the field, or the Filters button.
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
  const [open, setOpen] = useState(false);
  const apply = useCallback(
    (f: Filters) => {
      focus.setState({ focused: -1 });
      setRowId(undefined);
      setFilters(f);
    },
    [focus],
  );
  // From the first screen's Filters entry: the dialog over the grid, opened from the Filters button (where it gives the
  // focus back when it closes).
  const arrived = useRef(false);
  const openOnArrival = !!params.open && !saved && discover;
  useEffect(() => {
    if (!openOnArrival) return;
    arrived.current = true;
    void setFocus(FILTERS);
    setOpen(true);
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
    else setFirst(search ? FIELD : items && items.length ? cellKey(0) : discover ? FILTERS : undefined);
  }, [items, saved, focus, search, discover]);
  useInitialFocus(first, !!first);
  const closeFilters = useCallback(() => setOpen(false), []);

  // ── What the page says ──
  const sectionName = type === 'movie' ? shell.sections.movies : shell.sections.series;
  const genreName = (id: number | undefined): string | undefined =>
    id ? genres?.names?.find((g) => g.id === id)?.name : undefined;
  const yearsName = (f: { from?: number; to?: number }): string | undefined =>
    f.to && !f.from
      ? t.before.replace('{n}', String(f.to + 1))
      : f.from
        ? t.decade.replace('{n}', String(f.from))
        : undefined;
  const heading = rowId ? (row ? rowTitle(row, lang) : sectionName) : (genreName(filters.genre) ?? sectionName);
  const summary = rowId
    ? undefined
    : [
        filters.genre ? sectionName : undefined,
        t.sorts[filters.sort],
        yearsName(filters),
        filters.rating ? `${t.rating} ${t.atLeast.replace('{n}', String(filters.rating))}` : undefined,
      ]
        .filter((x) => !!x)
        .join(' · ');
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
        : t.noMatch;

  const filtersButton =
    discover && !search ? (
      u.stacked ? (
        <IconButton icon="list" label={t.filters} onPress={() => setOpen(true)} testID={FILTERS} focusKey={FILTERS} />
      ) : (
        <Button
          icon="list"
          label={t.filters}
          selected={!rowId && !isDefault(filters)}
          focusKey={FILTERS}
          testID={FILTERS}
          onPress={() => setOpen(true)}
        />
      )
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
    <View style={{ flex: 1 }}>
      <Text variant="title" numberOfLines={1} accessibilityRole="header" testID="browse-heading">
        {heading}
      </Text>
      {summary ? (
        <Text variant="caption" tone="ash" numberOfLines={1} testID="browse-summary">
          {summary}
        </Text>
      ) : null}
    </View>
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
        {filtersButton ? <View style={{ marginLeft: u.stacked ? 8 : u.px(24) }}>{filtersButton}</View> : null}
      </View>
      {everywhere}
      {/* The search with fewer than two letters: nothing yet. */}
      {search && !asked ? null : (
        <GridArea
          key={search ? `q:${query}` : (row?.id ?? '')}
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
          onEndReached={onEndReached}
          emptyText={emptyText}
          {...(!search && !rowId && !isDefault(filters)
            ? { onReset: () => apply(DEFAULT_FILTERS), resetLabel: t.reset }
            : {})}
        />
      )}
      {open ? (
        <FiltersDialog
          filters={rowId ? DEFAULT_FILTERS : filters}
          genres={genres?.names ?? []}
          yearsName={yearsName}
          onChange={apply}
          onClose={closeFilters}
        />
      ) : null}
    </View>
  );
}

// ── The filters: Sort, Genre, Year, Rating, and Reset when they are not the default ──

function FiltersDialog({
  filters,
  genres,
  yearsName,
  onChange,
  onClose,
}: {
  filters: Filters;
  genres: readonly { id: number; name: string }[];
  yearsName(f: { from?: number; to?: number }): string | undefined;
  onChange(f: Filters): void;
  onClose(): void;
}): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(strings);
  const ranges = useMemo(() => decades(new Date().getFullYear()), []);
  const Overlay = u.stacked ? Sheet : Dialog;
  const choice = (key: string, label: string, selected: boolean, next: Filters): ReactElement => (
    <View key={key} style={{ marginRight: u.stacked ? 8 : u.px(16), marginBottom: u.stacked ? 8 : u.px(16) }}>
      <Button
        label={label}
        selected={selected}
        focusKey={`browse-${key}`}
        testID={`browse-${key}`}
        onPress={() => onChange(next)}
      />
    </View>
  );
  const wrap = { flexDirection: 'row' as const, flexWrap: 'wrap' as const };
  const without = (k: 'genre' | 'rating'): Filters => {
    const f = { ...filters };
    delete f[k];
    return f;
  };
  const noYears = (): Filters => {
    const f = { ...filters };
    delete f.from;
    delete f.to;
    return f;
  };
  return (
    <Overlay
      title={t.filters}
      focusKey="browse-filters-sheet"
      initialFocus={`browse-sort-${filters.sort}`}
      onClose={onClose}
      testID="browse-filters-sheet"
      {...(u.stacked ? { size: 'full' as const } : {})}
    >
      <Section label={t.sortBy} />
      <View style={wrap}>
        {SORTS.map((s) => choice(`sort-${s}`, t.sorts[s], filters.sort === s, { ...filters, sort: s }))}
      </View>
      <Section label={t.genre} />
      <View style={wrap}>
        {choice('genre-any', t.any, !filters.genre, without('genre'))}
        {genres.map((g) => choice(`genre-${g.id}`, g.name, filters.genre === g.id, { ...filters, genre: g.id }))}
      </View>
      <Section label={t.year} />
      <View style={wrap}>
        {choice('years-any', t.any, !filters.from && !filters.to, noYears())}
        {ranges.map((r) =>
          choice(
            `years-${r.from ?? ''}-${r.to ?? ''}`,
            yearsName(r) ?? '',
            filters.from === r.from && filters.to === r.to,
            { ...noYears(), ...r },
          ),
        )}
      </View>
      <Section label={t.rating} />
      <View style={wrap}>
        {choice('rating-any', t.any, !filters.rating, without('rating'))}
        {RATINGS.map((n) =>
          choice(`rating-${n}`, t.atLeast.replace('{n}', String(n)), filters.rating === n, { ...filters, rating: n }),
        )}
      </View>
      {isDefault(filters) ? null : (
        <View style={{ marginTop: u.stacked ? 8 : u.px(16) }}>
          <Line
            icon="restart"
            label={t.reset}
            focusKey="browse-reset"
            testID="browse-reset"
            onPress={() => onChange(DEFAULT_FILTERS)}
          />
        </View>
      )}
    </Overlay>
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
  /** Why there is nothing: an empty list, one that failed, no match. */
  emptyText: string;
  /** Filters that match nothing: one button that resets them. */
  onReset?(): void;
  resetLabel?: string;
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
        {p.onReset ? (
          <FocusGroup style={{ flexDirection: 'row', marginTop: u.stacked ? 12 : u.px(24) }}>
            <Button icon="restart" label={p.resetLabel ?? ''} focusKey="browse-empty-reset" onPress={p.onReset} />
          </FocusGroup>
        ) : null}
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
