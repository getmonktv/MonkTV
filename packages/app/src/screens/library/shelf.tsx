// One of the Library's rows on its own page (params.id: 'continue', 'downloads', else a list): all of it as a grid, or
// for the downloads a list with the space they take. A list has Type and Sort; one of the user's also Rename and Delete.
// It leaves by itself once there is nothing more to show (the last download deleted, the list gone); a list of the
// user's own stays, empty. Wide screens: a spotlight of the focused title over the grid. `title`: only the downloads of
// that one, a series, whose name the page has. A phone's page pulled down opens Search scoped to the Library.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { cardArt, type Title } from '@monktv/catalog';
import { useLang, useStrings } from '../../i18n';
import { nav, useKey, useLatest, type Params } from '../../nav';
import { lists, useLists, user, useUser, type ContinueEntry } from '../../state';
import {
  BackButton,
  EmptyState,
  FilterChip,
  FocusGroup,
  Header,
  HeroArt,
  IconButton,
  Line,
  MenuOverlay,
  Poster,
  PosterGrid,
  Text,
  WideCell,
  asTitle,
  createListFocus,
  doesFocusableExist,
  getCurrentFocusKey,
  posterOf,
  setFocus,
  useAtRest,
  wideCellHeight,
  type GridCellArgs,
} from '../../ui';
import { CardMenu, useCardHint } from '../../shell/CardMenu';
import { ContinueMenu, useContinueCards } from '../../shell/continue';
import { sumDownloads } from '../../shell/downloads';
import { ListMenu } from '../../shell/lists';
import { usePullSearch } from '../../shell/pull';
import { goBack } from '../../shell/Stack';
import { refocus, showTitle, useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { useWatched } from '../browse/data';
import { gridFit, gridRowH, posterGrid } from '../browse/model';
import { useStartTitle } from '../home/page';
import { DownloadsBar, DownloadsBody, ManageDownloads, useDownloadRows, useDownloadTitles } from './Downloads';
import { DEFAULT_VIEW, KINDS, SORTS, isDefault, viewTitles, type LibraryView } from './model';
import { useShelfNames } from './names';
import { Spotlight, spotArt } from './Spotlight';
import { strings } from './strings';

interface ShelfSaved {
  /** The focused card or row. */
  pos: number;
  view: LibraryView;
}

const EDIT = 'library-edit';
const CELL = 'library-cell';
/** What Up from the first cards goes to: the first of these there is. */
const HEAD = [EDIT, 'library-f-kind', 'library-downloads-manage'];

const headKey = (): string | undefined => HEAD.find((k) => doesFocusableExist(k));

const titleOfEntry = (e: ContinueEntry): Title | undefined => e.title;
/** What a Continue watching card loads (its WideCell). */
const backdropOf = (e: ContinueEntry): string | undefined => cardArt(e.title?.backdrop ?? e.title?.poster);

export default function Shelf({ params, saved, save, top }: ScreenProps<Params, ShelfSaved>): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(strings);
  const names = useShelfNames();
  const lang = useLang();
  const id = String(params.id);
  const resuming = id === 'continue';
  const saving = id === 'downloads';
  const entries = useUser((s) => s.entries);
  const stored = useLists((s) => s.lists);
  const files = useDownloadRows();
  const only = params.title === undefined ? undefined : String(params.title);
  /** The downloads shown, as files and as rows: a title each, or one series' episodes. */
  const kept = useMemo(() => (only ? files.filter((x) => x.title.id === only) : files), [files, only]);
  const byTitle = useDownloadTitles(kept);
  const rows = useMemo(() => (only ? kept.map((x) => sumDownloads([x])!) : byTitle), [only, kept, byTitle]);
  // Kept for when the last one goes, while the page leaves.
  const [seriesName] = useState(kept[0]?.title.name);
  const list = useMemo(() => lists.all().find((l) => l.id === id), [stored, id]);
  const mine = list && !list.fixed ? list : undefined;
  const name = (only && seriesName) ?? names[id] ?? list?.name ?? '';

  // ── What it holds ──
  // Filters (sort, Movies / Series), and the one whose choices are open.
  const [view, setView] = useState<LibraryView>(saved?.view ?? DEFAULT_VIEW);
  const [filter, setFilter] = useState<keyof LibraryView | undefined>();
  const raw = useMemo(() => (list ? lists.titles(id) : []), [list, id, entries]);
  const items = useMemo(() => viewTitles(raw, view, lang), [raw, view, lang]);
  const cont = useMemo(() => (resuming ? user.continueWatching(Infinity) : []), [resuming, entries]);
  const contCards = useContinueCards(cont);
  const contTitles = useMemo(() => cont.map((e) => e.title!), [cont]);
  /** The titles the grid shows, in its order. */
  const shownTitles = resuming ? contTitles : items;
  const size = saving ? rows.length : shownTitles.length;
  const over = resuming || saving ? !size : !list || (list.fixed && !raw.length);
  useEffect(() => {
    if (over && top) goBack();
  }, [over, top]);

  // ── Sizes ──
  const area = u.width - frame.rail - u.gutter * 2;
  const posters = posterGrid(u, frame.rail);
  const wides = useMemo(
    () => gridFit(area, u.stacked ? Math.round(u.wide.width * 0.73) : u.wide.width, u.gap),
    [area, u],
  );
  const wideRow = gridRowH(u, wideCellHeight(u, wides.cell));

  // ── Focus ──
  const focus = useMemo(() => createListFocus(CELL), []);
  const toHead = useCallback((): boolean => {
    const key = headKey();
    if (key) void setFocus(key);
    return !!key;
  }, []);
  const onExit = useCallback((dir: 'up' | 'down' | 'left' | 'right') => dir === 'up' && toHead(), [toHead]);
  // The spotlight follows the focused title once the keys rest.
  const [spot, setSpot] = useState<Title | undefined>();
  const rest = useAtRest();
  const onFocusItem = useCallback((x: Title) => rest(() => setSpot(x)), []);
  const onFocusEntry = useCallback((e: ContinueEntry) => onFocusItem(e.title!), [onFocusItem]);
  const shown = spot && shownTitles.indexOf(spot) >= 0 ? spot : shownTitles[0];

  // ── Presses: back comes to the same card. A tap on a poster opens its title page; in Continue watching it plays. ──
  const place = useRef(0);
  const leave = useCallback(() => save({ pos: place.current, view }), [save, view]);
  const leaveRow = useCallback(
    (pos: number) => {
      place.current = pos;
      leave();
    },
    [leave],
  );
  const openSeries = useCallback(
    (x: Title, pos: number) => {
      leaveRow(pos);
      nav.push('shelf', { id: 'downloads', title: x.id });
    },
    [leaveRow],
  );
  const pull = usePullSearch({ top, leave, below: frame.top + 64, within: true });
  const press = useCallback(
    (x: Title, pos: number) => {
      leaveRow(pos);
      showTitle(x);
    },
    [leaveRow],
  );
  const startTitle = useStartTitle(leave);
  const pressEntry = useCallback(
    (e: ContinueEntry, pos: number) => {
      place.current = pos;
      startTitle(e.title!, e);
    },
    [startTitle],
  );
  // A held poster (touch, OK) or the Menu key: the card's actions. When the title leaves what shows, the focus goes to
  // the one that takes its place, else the one before it, else the page's head.
  const [actions, setActions] = useState<
    { title: Title; pos: number; remote: boolean; entry?: ContinueEntry } | undefined
  >();
  const hold = useCallback((title: Title, pos: number, entry?: ContinueEntry) => {
    place.current = pos;
    setActions({ title, pos, entry, remote: getCurrentFocusKey() === `${CELL}-${pos}` });
  }, []);
  const onLongPress = useCallback((x: Title, pos: number) => hold(x, pos), [hold]);
  const onLongPressEntry = useCallback((e: ContinueEntry, pos: number) => hold(e.title!, pos, e), [hold]);
  const playEntry = useCallback(
    (e: ContinueEntry, fromStart: boolean) => startTitle(e.title!, e, fromStart),
    [startTitle],
  );
  const openEntry = useCallback(
    (e: ContinueEntry) => {
      leave();
      showTitle(e.title!, e.season);
    },
    [leave],
  );
  /** Downloads: the row whose menu is open, and Manage. */
  const [heldRow, setHeldRow] = useState<number | undefined>();
  const [managing, setManaging] = useState(false);
  const [editing, setEditing] = useState(false);
  const now = useLatest({ size, cont, shownTitles });
  useKey((e) => {
    if (e.key !== 'menu' || e.type !== 'down') return false;
    if (e.repeat) return true;
    const m = /^library-cell-(\d+)$/.exec(getCurrentFocusKey() ?? '');
    const pos = m ? Number(m[1]) : -1;
    if (pos < 0 || pos >= now.current.size) return false;
    if (saving) setHeldRow(pos);
    else hold(now.current.shownTitles[pos]!, pos, now.current.cont[pos]);
    return true;
  });
  useCardHint(!!shownTitles.length);
  // What a dialog (`from`) took away, at `at`: the focus goes to the one in its place, else the one before it, else the head.
  const regain = useCallback((from: string, at: number) => {
    refocus(from, () => {
      const { size: left } = now.current;
      return left ? `${CELL}-${Math.min(at, left - 1)}` : (headKey() ?? EDIT);
    });
  }, []);
  const onAction = useCallback(() => {
    if (actions?.remote) regain('library-card', actions.pos);
  }, [actions, regain]);

  // ── Focus on arrival: the saved card (Back from a title), else the first one, else the head ──
  const [start] = useState(() => {
    const at = saved?.pos ?? -1;
    return size && at > 0 ? Math.min(at, size - 1) : -1;
  });
  useEffect(() => {
    if (start >= 0) focus.want(start);
  }, [start, focus]);
  useInitialFocus(size ? `${CELL}-0` : EDIT, start < 0);

  // ── Drawing ──
  // Films the user watched: their tick.
  const films = useWatched(true);
  const renderPoster = useCallback(
    ({ item, focused }: GridCellArgs<Title>) => (
      <Poster
        name={item.name}
        image={item.poster}
        focused={focused}
        width={posters.cell}
        height={posters.posterH}
        watched={films.has(item.id)}
        of={item}
      />
    ),
    [posters.cell, posters.posterH, films],
  );
  const renderWide = useCallback(
    ({ pos, focused }: GridCellArgs<ContinueEntry>) => (
      <WideCell item={contCards[pos]!} width={wides.cell} focused={focused} />
    ),
    [contCards, wides.cell],
  );
  const clearAll = useCallback(() => setView(DEFAULT_VIEW), []);
  const grid = { focus, onExit, inset: u.gutter, scroll: pull.handlers, end: frame.bottom };
  const body = saving ? (
    <DownloadsBody
      rows={rows}
      episodes={!!only}
      onOpen={openSeries}
      scroll={pull.handlers}
      focus={focus}
      held={heldRow}
      onHeld={setHeldRow}
      leave={leaveRow}
      onExit={onExit}
      onGone={(pos) => regain('library-dl', pos)}
      end={frame.bottom}
    />
  ) : !size ? (
    over ? null : raw.length ? (
      // Nothing left by the filters.
      <EmptyState
        icon="search"
        title={t.noMatch}
        action={{ label: t.clear, focusKey: 'library-clear', testID: 'library-clear', onPress: clearAll }}
        testID="library-empty"
      />
    ) : (
      <EmptyState icon="list" title={t.empty} body={t.emptyBody} testID="library-empty" />
    )
  ) : (
    <FocusGroup focusKey="library-grid" preferred={`${CELL}-0`} style={{ flex: 1 }}>
      {resuming ? (
        <PosterGrid
          {...grid}
          items={cont}
          cols={wides.cols}
          cellWidth={wides.cell}
          rowHeight={wideRow}
          renderCell={renderWide}
          onPress={pressEntry}
          onLongPress={onLongPressEntry}
          onFocusItem={onFocusEntry}
          imageOf={backdropOf}
          titleOf={titleOfEntry}
          testID="library-continue-grid"
        />
      ) : (
        <PosterGrid
          {...grid}
          items={items}
          cols={posters.cols}
          cellWidth={posters.cell}
          rowHeight={posters.rowH}
          renderCell={renderPoster}
          onPress={press}
          onLongPress={onLongPress}
          onFocusItem={onFocusItem}
          imageOf={posterOf}
          titleOf={asTitle}
          testID="library-grid"
        />
      )}
    </FocusGroup>
  );

  const menu = actions?.entry ? (
    <ContinueMenu
      id="library-card"
      entry={actions.entry}
      play={playEntry}
      open={openEntry}
      onClose={() => setActions(undefined)}
      onDone={onAction}
      onRemove={onAction}
    />
  ) : actions ? (
    <CardMenu id="library-card" title={actions.title} onClose={() => setActions(undefined)} onDone={onAction} />
  ) : editing && mine ? (
    <ListMenu list={mine} onClose={() => setEditing(false)} />
  ) : managing ? (
    <ManageDownloads
      rows={kept}
      onClose={() => {
        setManaging(false);
        regain('library-manage', 0);
      }}
    />
  ) : null;
  // Not over a single title: there is nothing to sort or leave out. Only the button's room is taken, not the chips' own.
  const kind = view.kind === 'all' ? undefined : t[view.kind === 'movie' ? 'movies' : 'series'];
  const chips =
    raw.length < 2 && isDefault(view) ? null : (
      <View style={{ flexDirection: 'row', marginRight: -u.size(8, 10), marginBottom: -u.size(0, 10) }}>
        {isDefault(view) ? null : (
          <FilterChip
            id="library-f-clear"
            icon="close"
            a11y={t.clear}
            onPress={() => {
              if (!u.stacked) void setFocus('library-f-kind');
              clearAll();
            }}
          />
        )}
        <FilterChip
          id="library-f-kind"
          label={kind ?? t.type}
          a11y={kind ? `${t.type}: ${kind}` : t.type}
          on={!!kind}
          chevron
          onPress={() => setFilter('kind')}
        />
        <FilterChip
          id="library-f-sort"
          label={view.sort === DEFAULT_VIEW.sort ? t.sort : t.sorts[view.sort]}
          a11y={`${t.sort}: ${t.sorts[view.sort]}`}
          on={view.sort !== DEFAULT_VIEW.sort}
          chevron
          onPress={() => setFilter('sort')}
        />
      </View>
    );
  const tools = saving ? kept.length ? <DownloadsBar rows={kept} onManage={() => setManaging(true)} /> : null : chips;
  const set = (v: Partial<LibraryView>): void => {
    setView((was) => ({ ...was, ...v }));
    // On touch, a choice closes it.
    if (u.stacked) setFilter(undefined);
  };
  const filterSheet = filter ? (
    <MenuOverlay
      title={filter === 'kind' ? t.type : t.sort}
      focusKey="library-filter"
      initialFocus={`library-${filter}-${view[filter]}`}
      onClose={() => setFilter(undefined)}
      testID="library-filter"
    >
      {filter === 'kind'
        ? KINDS.map((k) => (
            <Line
              key={k}
              label={k === 'all' ? t.all : t[k === 'movie' ? 'movies' : 'series']}
              selected={view.kind === k}
              focusKey={`library-kind-${k}`}
              testID={`library-kind-${k}`}
              onPress={() => set({ kind: k })}
            />
          ))
        : SORTS.map((s) => (
            <Line
              key={s}
              label={t.sorts[s]}
              selected={view.sort === s}
              focusKey={`library-sort-${s}`}
              testID={`library-sort-${s}`}
              onPress={() => set({ sort: s })}
            />
          ))}
    </MenuOverlay>
  ) : null;
  const edit = mine ? (
    <IconButton icon="edit" label={t.edit} focusKey={EDIT} testID={EDIT} onPress={() => setEditing(true)} />
  ) : null;

  if (u.stacked)
    return (
      <View
        // A grid runs under the bar (its `end`); an empty state is centred above it.
        style={{ flex: 1, paddingBottom: size ? 0 : frame.bottom }}
        testID="screen-shelf"
      >
        <View style={{ paddingHorizontal: u.gutter }}>
          <Header title={name} right={edit} testID="shelf-name" />
        </View>
        {tools ? (
          <View style={{ flexDirection: 'row', paddingHorizontal: u.gutter, marginVertical: 8 }}>{tools}</View>
        ) : null}
        {body}
        {pull.cue}
        {menu}
        {filterSheet}
      </View>
    );
  return (
    <View style={{ flex: 1, paddingTop: u.px(40) }} testID="screen-shelf">
      {!saving && shown ? <HeroArt uri={shown.backdrop} width={u.width - frame.rail} height={spotArt(u)} /> : null}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: u.gutter,
          marginBottom: u.px(12),
          // The same with and without a button beside the name.
          minHeight: u.button,
        }}
      >
        {u.tv ? null : (
          <View style={{ marginRight: u.px(24) }}>
            <BackButton />
          </View>
        )}
        <Text variant="title" numberOfLines={1} style={{ flexShrink: 1, marginRight: u.px(24) }} testID="shelf-name">
          {name}
        </Text>
        {edit}
        <View style={{ flex: 1 }} />
        {tools ? <View style={{ marginLeft: u.px(24) }}>{tools}</View> : null}
      </View>
      {!saving && shown ? <Spotlight title={shown} width={u.width - frame.rail} /> : null}
      {body}
      {menu}
      {filterSheet}
    </View>
  );
}
