// Movies and Series (params.type). With no filter set, as ARVIO's service pages: a featured title of the type (the
// billboard: Play and More info; phones swipe through a few; on a TV it follows the focused title at rest, as Home),
// then a finite set of rows (Trending, Popular, New releases or Airing, Top rated, six genres; Cinemeta: its lists and
// six genres), one page each, ending with View all, which opens the grid of that row (Grid.tsx). The filter chips (TMDB,
// Filters.tsx) sit under the name: once any filter or sort is chosen the page is one endless grid of what matches, and
// Clear brings the rows back. Searching is Search's, scoped to the type (shell/scope.ts). Back from a title returns to
// the same card.
// A phone's Browse (no `type`): both pages in one place, the words Film | Series over them (ui/WordSwitch: the chosen
// one underlined by a brush stroke), a sideways swipe from one to the other; the old page fades out, the new one fades
// in, and each keeps its place. Pulled down from its top, a phone's page opens Search.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { ScrollView, View } from 'react-native';
import type { MediaType, Title } from '@monktv/catalog';
import { useLang, useStrings } from '../../i18n';
import { rowTitle } from '../../i18n/rows';
import { nav, type Params } from '../../nav';
import { platform } from '../../platform';
import { openTitle, perCatalog, recentHeroes, useCatalog, user, useUser } from '../../state';
import {
  Text,
  PageTitle,
  Notice,
  FocusGroup,
  Row,
  WordPage,
  WordSwitch,
  createListFocus,
  getCurrentFocusKey,
  rowHeight,
  setFocus,
  wordSwitchHeight,
  type CardItem,
  type WordOption,
} from '../../ui';
import { useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { shellStrings } from '../../shell/strings';
import { usePullSearch } from '../../shell/pull';
import { useSearchScope } from '../../shell/scope';
import { Billboard, BillboardArt } from '../home/Billboard';
import { firstRow, heroPages, heroPool, pickHero, shortOverview } from '../home/model';
import { useHero, useRowWindow, useStartTitle } from '../home/page';
import { strings as homeStrings } from '../home/strings';
import { discoverRow, pageRows, useGenres, useGridList, useLists, useWatched, type PageRow } from './data';
import { FilterChips, FilterDialog, type FilterId } from './Filters';
import Grid, { GridArea, usePosterCell, type GridSaved } from './Grid';
import { NO_FILTERS, filtersSet, posterGrid, type Filters, type ListData } from './model';
import { strings } from './strings';

export default function Browse(props: ScreenProps<Params, unknown>): ReactElement {
  return props.params.grid ? (
    <Grid {...(props as ScreenProps<Params, GridSaved>)} />
  ) : props.params.type ? (
    <Rows {...(props as ScreenProps<Params, RowsSaved>)} />
  ) : (
    <Both {...(props as ScreenProps<Params, BothSaved>)} />
  );
}

/** A phone's Browse: the side shown, and each side's place. */
interface BothSaved {
  side: MediaType;
  movie?: RowsSaved;
  series?: RowsSaved;
}

const SIDES: readonly MediaType[] = ['movie', 'series'];
/** The side last shown: Browse opened again from the bar (from its start) shows it. */
let lastSide: MediaType = 'movie';

/** Touch builds only: a sideways swipe across the page. */
const useSwipeX = platform.useSwipeX ?? ((): object => ({}));

/** Movies and Series on one page (a phone's Browse): the two pages in one place, each mounted once it was shown and
 *  kept, so a switch keeps its scroll, its hero and its rows; the words and a sideways swipe move between them. */
function Both({ saved, save, top }: ScreenProps<Params, BothSaved>): ReactElement {
  const frame = useFrame();
  const shell = useStrings(shellStrings);
  const [side, setSide] = useState<MediaType>(saved?.side ?? lastSide);
  useEffect(() => {
    lastSide = side;
  }, [side]);
  const [opened, setOpened] = useState<ReadonlySet<MediaType>>(() => new Set([side]));
  if (!opened.has(side)) setOpened(new Set(opened).add(side));
  useSearchScope({ kind: side });
  // Each side's place: the side that leaves saves both (the other one's from its snapshot).
  const kept = useRef<BothSaved>(saved ?? { side });
  const snaps = useRef<Partial<Record<MediaType, () => RowsSaved>>>({});
  const saves = useMemo(() => {
    const of = (type: MediaType) => (s: RowsSaved) => {
      const other = type === 'movie' ? 'series' : 'movie';
      const o = snaps.current[other]?.();
      kept.current = { ...kept.current, side: type, [type]: s, ...(o ? { [other]: o } : {}) };
      save(kept.current);
    };
    return { movie: of('movie'), series: of('series') };
  }, [save]);
  const registers = useMemo(
    () => ({
      movie: (f: () => RowsSaved) => {
        snaps.current.movie = f;
      },
      series: (f: () => RowsSaved) => {
        snaps.current.series = f;
      },
    }),
    [],
  );
  const swipe = useSwipeX({
    onSwipe: (way) => {
      const to: MediaType = way === 'left' ? 'series' : 'movie';
      if (to === side) return;
      platform.haptic?.('select');
      setSide(to);
    },
  });
  const options = useMemo(
    () =>
      SIDES.map((s): WordOption<MediaType> => ({
        id: s,
        label: s === 'movie' ? shell.sections.movies : shell.sections.series,
        testID: `browse-to-${s}`,
      })),
    [shell],
  );
  const room = wordSwitchHeight(frame.u, frame.top);
  return (
    <View style={{ flex: 1 }} testID="screen-browse" {...swipe}>
      {SIDES.map((s) => (
        <WordPage key={s} shown={side === s} testID={`browse-side-${s}`}>
          {opened.has(s) ? (
            <Rows
              params={s === 'movie' ? MOVIE : SERIES}
              saved={saved?.[s]}
              save={saves[s]}
              top={top && side === s}
              register={registers[s]}
              room={room}
            />
          ) : null}
        </WordPage>
      ))}
      <WordSwitch<MediaType>
        options={options}
        value={side}
        onChange={setSide}
        top={frame.top}
        focusKey="browse-side"
        testID="browse-switch"
      />
    </View>
  );
}
const MOVIE: Params = { type: 'movie' };
const SERIES: Params = { type: 'series' };

interface RowsSaved {
  focus?: string;
  row?: string;
  /** The card in `row`, or (filters set) the grid's poster. */
  pos?: number;
  hero?: Title;
  filters?: Filters;
}

interface Block {
  id: string;
  title: string;
  /** Undefined while loading. */
  items: readonly CardItem[] | undefined;
  page: PageRow;
}

const SHAPE = 'poster';
/** Focus keys and test ids: 'browse' (Movies or Series), 'browse-movie' and 'browse-series' (a phone's Browse, both
 *  mounted side by side). */
const prefixOf = (type: MediaType, both: boolean): string => (both ? `browse-${type}` : 'browse');

/** A row's cards, made once per page of titles: a render that changes nothing else keeps them, so no card redraws. */
const cardsOf = new WeakMap<readonly Title[], readonly CardItem[]>();
function cards(titles: readonly Title[]): readonly CardItem[] {
  let out = cardsOf.get(titles);
  if (!out) {
    out = titles.map((x): CardItem => {
      const item: CardItem = { id: x.id, title: x.name, of: x };
      if (x.poster) item.image = x.poster;
      // What an opened TV poster shows.
      if (platform.isTV) {
        if (x.backdrop) item.backdrop = x.backdrop;
        if (x.overview) item.about = shortOverview(x.overview);
      }
      return item;
    });
    cardsOf.set(titles, out);
  }
  return out;
}

/** The visit's heroes per catalog and type: picked once, so neither Back nor a tab switch changes them. */
const visitsOf = perCatalog((): Partial<Record<MediaType, Title[]>> => ({}));

function Rows({
  params,
  saved,
  save,
  top,
  room,
  register,
}: ScreenProps<Params, RowsSaved> & {
  /** A phone's Browse: the height of the Film | Series words over the page, in place of its name (the billboard's art
   *  runs under them; anything else starts below). */
  room?: number;
  /** A phone's Browse: how to read this side's place when the other side leaves. */
  register?(snapshot: () => RowsSaved): void;
}): ReactElement {
  const type: MediaType = params.type === 'series' ? 'series' : 'movie';
  const both = room !== undefined;
  const pre = prefixOf(type, both);
  const CHIPS = `${pre}-filters`;
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(strings);
  const ht = useStrings(homeStrings);
  const shell = useStrings(shellStrings);
  const lang = useLang();
  const catalog = useCatalog();
  const discover = catalog.supports('discover');
  const entries = useUser((s) => s.entries);
  const cont = useMemo(() => user.continueWatching(), [entries]);

  // ── Filters: none set, the rows; any filter or sort chosen, one endless grid of what matches ──
  const [filters, setFilters] = useState<Filters>(saved?.filters ?? NO_FILTERS);
  // The open filter's dialog: kept here, as the chips move between the rows and the grid.
  const [dialog, setDialog] = useState<FilterId | undefined>();
  const filtered = discover && filtersSet(filters);
  const lists = useLists(catalog);
  const watched = useWatched();
  const gridRow = useMemo(
    () => (filtered ? discoverRow(catalog, type, filters) : undefined),
    [filtered, catalog, type, filters],
  );
  const grid = useGridList(lists, gridRow, !!filters.hide, watched);
  const gridFocus = useMemo(() => createListFocus(`${pre}-cell`), [pre]);
  const fit = posterGrid(u, frame.rail);
  const renderCell = usePosterCell(fit.cell, fit.posterH, false, watched);
  const onFilters = useCallback(
    (f: Filters) => {
      // A new list: the focus starts again from its first poster, the scroll from the top.
      gridFocus.setState({ focused: -1 });
      setFilters(f);
    },
    [gridFocus],
  );

  // ── Rows ──
  const genres = useGenres(catalog, type);
  const rows = useMemo(() => pageRows(catalog, type, genres), [catalog, type, genres]);
  const named = useCallback(
    (r: PageRow): string | undefined => {
      if (r.genre) return genres?.names?.find((g) => g.id === r.genre)?.name;
      const own: Record<string, string> = {
        trending: t.trending,
        popular: t.popular,
        new: t.newReleases,
        airing: t.airing,
        rated: t.rated,
      };
      return own[r.key] ?? rowTitle(r.row, lang);
    },
    [genres, t, lang],
  );
  const blocks = useMemo(() => {
    const out: Block[] = [];
    for (const r of rows) {
      const d: ListData | undefined = lists.get(r.row);
      const title = named(r);
      // A genre waits for its name; a list that ended empty or failed goes away.
      if (!title || (d && (d.done || d.failed) && !d.titles.length)) continue;
      out.push({
        id: `${pre}-${r.key}`,
        title,
        page: r,
        items: d ? cards(d.titles) : undefined,
      });
    }
    return out;
  }, [rows, lists, named, pre]);
  const failed = rows.length > 0 && rows.every((r) => lists.get(r.row)?.failed);

  // ── Windowing (as Home): rows near the view or the focus mount their cards and load; images wait for the rest ──
  const rowH = rowHeight(u, SHAPE);
  // The Cards layout has no billboard (as Home): the header, then the rows.
  const hasHero = !frame.cards;
  const headH = u.px(140);
  const viewH = u.stacked ? u.height : u.height - frame.bar - (hasHero ? u.billboard : headH);
  const tops = useMemo(() => Array.from({ length: blocks.length + 1 }, (_, i) => i * rowH), [blocks.length, rowH]);
  const { scroll, rested, mounted, focusedRow, onScroll, onLead, focusRow, nextRow } = useRowWindow(
    blocks,
    tops,
    viewH,
    u.stacked,
    saved?.row,
  );
  // The hero's row loads wherever it is; the others when mounted, and the next two below the rested view ahead.
  const { load } = lists;
  useEffect(() => {
    if (filtered) return;
    const want = (i: number): void => {
      const b = blocks[i];
      if (b && !b.items) load(b.page.row, false);
    };
    mounted.forEach(want);
    for (let i = rested.to + 1; i <= rested.to + 2; i++) want(i);
    if (rows[0]) load(rows[0].row, false);
  }, [filtered, mounted, rested, blocks, rows, load]);

  const leaveNow = useRef<() => void>(() => undefined);
  const pull = usePullSearch({ top, onScroll, leave: () => leaveNow.current(), below: room });

  // ── The hero: the visit's pick from the first row (Trending), once it has answered ──
  const firstList = rows[0] ? lists.get(rows[0].row) : undefined;
  const pages = useMemo(() => {
    const known = visitsOf(catalog)[type];
    if (known) return known;
    if (!firstList || (!firstList.titles.length && !firstList.done)) return undefined;
    const pool = heroPool([firstList.titles]);
    const pick = pickHero(pool, recentHeroes());
    if (!pick) return undefined;
    const out = heroPages(pool, pick);
    visitsOf(catalog)[type] = out;
    return out;
  }, [catalog, type, firstList]);
  const {
    hero,
    heroNow,
    page,
    setPage,
    rest,
    hold,
    detail,
    known,
    details,
    logo: heroLogo,
  } = useHero(catalog, u.stacked, pages, saved?.hero, undefined, !hasHero);

  // ── Actions ──
  const latest = useRef({ blocks, cont });
  latest.current = { blocks, cont };
  const place = useRef<{ row?: string; pos?: number }>({});
  const filtersNow = useRef(filters);
  filtersNow.current = filters;
  const snapshot = useCallback(
    (focus?: string): RowsSaved => ({
      focus: focus || undefined,
      ...place.current,
      hero: heroNow.current,
      filters: filtersNow.current,
    }),
    [],
  );
  const leave = useCallback(() => save(snapshot(getCurrentFocusKey())), [save, snapshot]);
  leaveNow.current = leave;
  useEffect(() => register?.(() => snapshot()), [register, snapshot]);
  const titleAt = (rowId: string, pos: number): Title | undefined => {
    const b = latest.current.blocks.find((x) => x.id === rowId);
    return b ? lists.get(b.page.row)?.titles[pos] : undefined;
  };
  const titleAtNow = useRef(titleAt);
  titleAtNow.current = titleAt;
  const onFocusItem = useCallback(
    (rowId: string, pos: number) => {
      place.current = { row: rowId, pos };
      focusRow(rowId);
      const title = titleAtNow.current(rowId, pos);
      if (title) rest(title);
    },
    [focusRow, rest],
  );
  const onHoverItem = useCallback(
    (rowId: string, pos: number) => {
      const title = titleAtNow.current(rowId, pos);
      if (title) rest(title);
    },
    [rest],
  );
  const onPressItem = useCallback(
    (rowId: string, pos: number) => {
      place.current = { row: rowId, pos };
      const title = titleAtNow.current(rowId, pos);
      if (!title) return;
      leave();
      openTitle(title);
      nav.push('title', { id: title.id });
    },
    [leave],
  );
  const openGrid = useCallback(
    (p: Params) => {
      leave();
      nav.push('browse', { type, ...p });
    },
    [leave, type],
  );
  const viewAll = useMemo(
    () => ({
      label: t.viewAll,
      onPress: (rowId: string) => {
        const b = latest.current.blocks.find((x) => x.id === rowId);
        if (!b) return;
        place.current = { row: rowId, pos: b.items?.length ?? 0 };
        const f = b.page.filters;
        openGrid(f ? { grid: 'all', sort: f.sort, genre: f.genres[0] } : { grid: 'all', row: b.page.row.id });
      },
    }),
    [t, openGrid],
  );
  const startTitle = useStartTitle(leave);
  const resumeOf = hero ? cont.find((e) => e.title?.id === hero.id) : undefined;
  const playLabel = resumeOf ? ht.resume : ht.play;
  const onPlay = useCallback(() => {
    const h = heroNow.current;
    if (!h) return;
    startTitle(
      details.current.get(h.id) ?? h,
      latest.current.cont.find((x) => x.title?.id === h.id),
    );
  }, [startTitle]);
  const onInfo = useCallback(() => {
    const h = heroNow.current;
    if (!h) return;
    leave();
    openTitle(h);
    nav.push('title', { id: h.id });
  }, [leave]);
  const onPressCell = useCallback(
    (x: Title, pos: number) => {
      place.current = { pos };
      leave();
      openTitle(x);
      nav.push('title', { id: x.id });
    },
    [leave],
  );
  const onExitGrid = useCallback(
    (dir: 'up' | 'down' | 'left' | 'right') => {
      // Up from the first line: the filters. Left leaves for the menu; the other edges stay.
      if (dir === 'up' && !u.stacked) void setFocus(CHIPS);
      return dir !== 'left';
    },
    [u.stacked, CHIPS],
  );

  // ── Focus: opened on a grid, its saved poster (Back) or its first; else the saved one, else Play once the hero is
  //    known, else (no hero comes) the first row ──
  const onGrid = useRef(filtered).current;
  const [gridFirst, setGridFirst] = useState<string | undefined>();
  const gridArrived = useRef(!onGrid);
  const items = filtered ? grid.titles : undefined;
  useEffect(() => {
    if (gridArrived.current || !items || !items.length) return;
    gridArrived.current = true;
    if (saved?.pos !== undefined && !saved.row) gridFocus.want(Math.min(saved.pos, items.length - 1));
    else setGridFirst(`${pre}-cell-0`);
  }, [items, saved, gridFocus, pre]);
  const settled = !rows[0] || (!!firstList && (firstList.done || !!firstList.failed || firstList.titles.length > 0));
  const firstAt = hero || (hasHero && !settled) ? -1 : firstRow(blocks.length, (i) => blocks[i]!.items, mounted);
  useInitialFocus(
    onGrid
      ? gridFirst
      : (saved?.focus ?? (hero ? `${pre}-play` : firstAt >= 0 ? `row-${blocks[firstAt]!.id}` : undefined)),
    onGrid ? !!gridFirst : !!hero || firstAt >= 0,
  );
  const [inRows, setInRows] = useState(false);

  const title = type === 'movie' ? shell.sections.movies : shell.sections.series;
  const rowsView = (
    <FocusGroup
      focusKey={`${pre}-rows`}
      next={nextRow}
      onInside={u.stacked ? undefined : setInRows}
      style={{
        paddingBottom: u.stacked ? frame.bottom + 24 : Math.max(u.px(48), viewH - rowH),
      }}
    >
      {blocks.map((b, i) => (
        <Row
          key={b.id}
          id={b.id}
          focusPrefix={b.id}
          title={b.title}
          shape={SHAPE}
          items={b.items}
          inset={u.gutter}
          mounted={mounted.has(i)}
          images={i >= rested.from - 1 && i <= rested.to + 1}
          inView={i >= rested.from && i <= rested.to}
          active={inRows ? focusedRow === b.id : undefined}
          opens={u.tv}
          logo={u.tv && focusedRow === b.id ? heroLogo : undefined}
          minMount={saved?.row === b.id ? saved.pos : undefined}
          viewAll={viewAll}
          onFocusItem={onFocusItem}
          onPressItem={onPressItem}
          onHoverItem={onHoverItem}
        />
      ))}
      {failed ? (
        <Notice
          mood="one-eye-open"
          text={t.catalogFailed}
          style={{ marginHorizontal: u.gutter }}
          testID="browse-failed"
        />
      ) : null}
    </FocusGroup>
  );
  const billboard = (
    <Billboard
      id={pre}
      title={hero}
      detail={detail}
      frame={frame}
      playLabel={playLabel}
      onPlay={onPlay}
      onInfo={onInfo}
      onHold={hold}
      pages={pages}
      page={page}
      onPage={setPage}
    />
  );

  // The billboard only above the rows: a grid of filtered titles has none.
  const showHero = hasHero && !filtered;
  const chips = discover ? (
    <FilterChips prefix={pre} kind={type} filters={filters} onChange={onFilters} onOpen={setDialog} start />
  ) : null;
  const dialogView =
    dialog && discover ? (
      <FilterDialog
        id={dialog}
        prefix={pre}
        kind={type}
        filters={filters}
        onChange={onFilters}
        onClose={() => setDialog(undefined)}
      />
    ) : null;

  // Phones: the name, over the hero's art or above the grid (Browse: room for the Film | Series words above the grid,
  // none over the art, which runs under them); the chips under the billboard, or under the name above the grid. Wide:
  // the name and the chips on one line, where ARVIO's service page has its header.
  const header =
    both && u.stacked ? (
      showHero ? null : (
        <View style={{ height: room }} />
      )
    ) : u.stacked ? (
      <View
        style={[
          { flexDirection: 'row', alignItems: 'center' },
          showHero
            ? { position: 'absolute', top: frame.top + 6, left: u.gutter, right: u.gutter }
            : { paddingTop: frame.top + 6, paddingHorizontal: u.gutter, paddingBottom: 8 },
        ]}
      >
        <PageTitle title={title} style={{ flex: 1 }} />
      </View>
    ) : (
      <View
        style={[
          { flexDirection: 'row', alignItems: 'center' },
          showHero
            ? { position: 'absolute', top: u.px(40), left: u.gutter, right: u.gutter }
            : { minHeight: headH, paddingVertical: u.px(24), paddingHorizontal: u.gutter },
        ]}
      >
        <Text
          variant="title"
          numberOfLines={1}
          accessibilityRole="header"
          style={{ marginRight: u.px(40), flexShrink: 0 }}
        >
          {title}
        </Text>
        <View style={{ flex: 1 }}>{chips}</View>
      </View>
    );
  const phoneChips = u.stacked && chips ? <View style={{ paddingVertical: 4 }}>{chips}</View> : null;

  const gridView = filtered ? (
    <GridArea
      key={gridRow?.id ?? ''}
      id={pre}
      u={u}
      items={grid.titles}
      cols={fit.cols}
      cell={fit.cell}
      posterH={fit.posterH}
      rowH={fit.rowH}
      inset={u.gutter}
      focus={gridFocus}
      renderCell={renderCell}
      onPress={onPressCell}
      onExit={onExitGrid}
      onEndReached={grid.onEndReached}
      emptyText={grid.failed ? t.failed : t.noMatch}
      onReset={() => onFilters(NO_FILTERS)}
      resetLabel={t.clear}
      more={grid.more && { label: grid.more === 'retry' ? t.retry : t.loadMore, onPress: grid.onMore }}
      header={
        u.stacked ? (
          <View>
            {header}
            {phoneChips}
          </View>
        ) : undefined
      }
    />
  ) : null;

  if (u.stacked) {
    // Phones: the page scrolls as one, the header with it (as Home's gear).
    return (
      <View
        style={{ flex: 1, paddingBottom: filtered ? frame.bottom : 0 }}
        testID={both ? `${pre}-page` : 'screen-browse'}
      >
        {gridView ?? (
          <ScrollView
            ref={scroll}
            style={{ flex: 1 }}
            scrollEventThrottle={64}
            {...pull.handlers}
            testID={both ? `${pre}-scroll` : undefined}
            showsVerticalScrollIndicator={false}
          >
            <View onLayout={onLead}>
              {showHero ? billboard : null}
              {header}
              {phoneChips}
            </View>
            {rowsView}
          </ScrollView>
        )}
        {filtered ? null : pull.cue}
        {dialogView}
      </View>
    );
  }
  return (
    <View style={{ flex: 1 }} testID={both ? `${pre}-page` : 'screen-browse'}>
      {showHero ? <BillboardArt uri={known?.backdrop ?? hero?.backdrop} u={u} /> : null}
      {showHero ? billboard : header}
      {gridView ?? (
        <ScrollView
          ref={scroll}
          style={{ flex: 1 }}
          scrollEventThrottle={64}
          onScroll={onScroll}
          showsVerticalScrollIndicator={false}
        >
          {rowsView}
        </ScrollView>
      )}
      {showHero ? header : null}
      {dialogView}
    </View>
  );
}
