// Library, as ARVIO's: two sections, the Watchlist (the titles the user saved, an account's watchlist too) and My lists
// (the user's own lists, the custom Home rows, as covers that open their titles). Wide screens: the sections and the
// count on top, a spotlight of the focused title (its saved snapshot only: no request, never a video) and the grid
// under it; phones: the title, the sections and the grid with the first title's spotlight at its top. The remote starts
// on the first poster; Up from the grid goes to the sections (or the open list's way back). Back closes an open list,
// then leaves; the section, the list and the poster come back with the nav entry.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import type { Catalog, Row as CatalogRow, Title } from '@monktv/catalog';
import { plural, useLang, useStrings } from '../../i18n';
import { genreName } from '../../i18n/genres';
import { nav, useBack, useKey, type Params } from '../../nav';
import { openTitle, useCatalog, useSettings, user, useUser } from '../../state';
import type { CustomRow } from '../../state/settings';
import {
  Button,
  Dialog,
  EmptyState,
  FocusGroup,
  HeroArt,
  Icon,
  IconButton,
  Img,
  Line,
  Logo,
  Poster,
  posterOf,
  PosterGrid,
  Pressable,
  Segmented,
  Sheet,
  Text,
  TextField,
  atRest,
  color,
  createListFocus,
  doesFocusableExist,
  getCurrentFocusKey,
  scrim,
  setFocus,
  type GridCellArgs,
  type SegmentedOption,
  type Ui,
} from '../../ui';
import { OnMedia } from '../../ui/theme';
import { CardMenu, useCardHint } from '../../shell/CardMenu';
import { pushFrom, useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { openSettings, sectionOf } from '../../shell/sections';
import { addPage, failPage, gridFit, type ListData } from '../browse/model';
import { SORTS, isDefault, matches, viewTitles, type LibraryKind, type LibrarySort, type LibraryView } from './model';
import { strings } from './strings';

type Section = 'watchlist' | 'lists';

interface LibrarySaved {
  section: Section;
  /** The open list (My lists). */
  list?: string;
  /** The focused poster or cover. */
  pos?: number;
  sort?: LibrarySort;
  kind?: LibraryKind;
  /** The search's text while it is open. */
  q?: string;
}

const SECTIONS = 'library-sections';
const BACK = 'library-back';
const CELL = 'library-cell';
const COVER = 'library-list';
const SEARCH = 'library-search';
const FIELD = 'library-q';
const NONE: readonly CustomRow[] = [];

// Lists loaded per catalog: Back from a title shows them at once. Failed ones are not kept.
const listCache = new WeakMap<Catalog, Map<string, ListData>>();
function cacheOf(catalog: Catalog): Map<string, ListData> {
  let m = listCache.get(catalog);
  if (!m) listCache.set(catalog, (m = new Map()));
  return m;
}

interface UserList {
  c: CustomRow;
  row: CatalogRow;
}

export default function Library({ saved, save, top }: ScreenProps<Params, LibrarySaved>): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(strings);
  const lang = useLang();
  const catalog = useCatalog();
  const custom = useSettings((s) => s.home.custom) ?? NONE;
  const entries = useUser((s) => s.entries);
  const [section, setSection] = useState<Section>(saved?.section ?? 'watchlist');
  const [open, setOpen] = useState<string | undefined>(saved?.list);
  const watch = useMemo(() => user.favouriteTitles().map((e) => e.title!), [entries]);
  const lists = useMemo(
    () => custom.map((c) => ({ c, row: catalog.customRow(c.id, c.def) })).filter((x): x is UserList => !!x.row),
    [catalog, custom],
  );
  const opened = section === 'lists' && open ? lists.find((l) => l.c.id === open) : undefined;
  // Filters (sort, Movies / Series) and the search (undefined: closed), as ARVIO's.
  const [view, setView] = useState<LibraryView>(() => ({ sort: saved?.sort ?? 'added', kind: saved?.kind ?? 'all' }));
  const [q, setQ] = useState<string | undefined>(saved?.q);
  const [filters, setFilters] = useState(false);
  const [typing, setTyping] = useState(false);

  // ── An open list's titles, a page at a time ──
  const [data, setData] = useState<{ catalog: Catalog; lists: ReadonlyMap<string, ListData> }>(() => ({
    catalog,
    lists: new Map(cacheOf(catalog)),
  }));
  const known = data.catalog === catalog ? data.lists : cacheOf(catalog);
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
  const firstPage = (r: CatalogRow): ListData | undefined => {
    const titles = r.cached();
    return titles ? { titles, page: 1, done: false } : undefined;
  };
  const load = useCallback(
    (r: CatalogRow, more: boolean) => {
      const cur = knownNow.current.get(r.id) ?? firstPage(r);
      if (loading.current.has(r.id) || (cur && (!more || cur.done))) return;
      const page = cur ? cur.page + 1 : 1;
      const ctl = new AbortController();
      loading.current.set(r.id, ctl);
      r.load(page, ctl.signal).then(
        (titles) => {
          if (ctl.signal.aborted) return;
          loading.current.delete(r.id);
          put(r.id, addPage(knownNow.current.get(r.id) ?? firstPage(r), titles, page, false));
        },
        () => {
          if (ctl.signal.aborted) return;
          loading.current.delete(r.id);
          put(r.id, failPage(knownNow.current.get(r.id) ?? firstPage(r), page));
        },
      );
    },
    [put],
  );
  const listData = opened ? (known.get(opened.row.id) ?? firstPage(opened.row)) : undefined;
  useEffect(() => {
    if (opened && !listData) load(opened.row, false);
  }, [opened, listData, load]);

  // ── What shows: titles (the Watchlist, an open list) or the lists' covers ──
  const covers = section === 'lists' && !opened;
  // A cover shows its list's first art: the first page as the device keeps it, else loaded (catalog metadata only).
  useEffect(() => {
    if (covers) for (const l of lists) if (!knownNow.current.get(l.row.id) && !l.row.cached()) load(l.row, false);
  }, [covers, lists, load]);
  const artOf = useCallback(
    (l: UserList): string | undefined =>
      (known.get(l.row.id)?.titles ?? l.row.cached())?.find((x) => x.backdrop)?.backdrop,
    [known],
  );
  const raw: readonly Title[] | undefined = section === 'watchlist' ? watch : listData?.titles;
  const items = useMemo(() => raw && viewTitles(raw, view, q ?? '', lang), [raw, view, q, lang]);
  const shownLists = useMemo(() => lists.filter((l) => matches([l.c.name], q ?? '')), [lists, q]);
  const onEndReached = useCallback(() => {
    if (opened) load(opened.row, true);
  }, [opened, load]);

  // ── Sizes ──
  const area = u.stacked ? u.width - u.gutter * 2 : u.width - frame.rail - u.gutter * 2;
  const posters = useMemo(() => gridFit(area, u.stacked ? u.poster.width : u.px(180), u.gap), [area, u]);
  const posterH = Math.round(posters.cell * 1.5);
  const pad = u.ring + u.ringGap + u.lift;
  const posterRow = pad + posterH + (u.stacked ? u.gap : u.px(28));
  const boxes = useMemo(() => gridFit(area, u.stacked ? area : u.px(440), u.gap), [area, u]);
  const coverH = Math.round(boxes.cell / 2.2);
  const coverRow = pad + coverH + (u.stacked ? u.gap : u.px(28));
  const spotH = u.px(330);

  // ── Focus ──
  const focus = useMemo(() => createListFocus(CELL), []);
  const coverFocus = useMemo(() => createListFocus(COVER), []);
  const toSections = useCallback(() => {
    const key = opened ? BACK : `${SECTIONS}-${section}`;
    if (doesFocusableExist(key)) void setFocus(key);
  }, [opened, section]);
  const onExit = useCallback(
    (dir: 'up' | 'down' | 'left' | 'right') => {
      if (dir === 'up') {
        toSections();
        return true;
      }
      // Left leaves for the menu; the other edges stay put.
      return dir !== 'left';
    },
    [toSections],
  );
  // The spotlight follows the focused title once the keys rest.
  const [spot, setSpot] = useState<Title | undefined>();
  const rest = useRef<() => void>(() => undefined);
  useEffect(() => () => rest.current(), []);
  const onFocusItem = useCallback((x: Title) => {
    rest.current();
    rest.current = atRest(() => setSpot(x));
  }, []);
  const shown = items && items.length ? (spot && items.indexOf(spot) >= 0 ? spot : items[0]) : undefined;

  // ── Choices ──
  const choose = useCallback(
    (s: Section) => {
      focus.setState({ focused: -1 });
      coverFocus.setState({ focused: -1 });
      setSpot(undefined);
      setOpen(undefined);
      setSection(s);
    },
    [focus, coverFocus],
  );
  const press = useCallback(
    (x: Title, pos: number) => {
      openTitle(x);
      const keep: LibrarySaved = { section, pos, sort: view.sort, kind: view.kind };
      if (open) keep.list = open;
      if (q !== undefined) keep.q = q;
      pushFrom(save, keep, 'title', { id: x.id });
    },
    [save, section, open, view, q],
  );
  // A list opened: its first poster takes the focus once its titles are there, unless the user moved meanwhile.
  const toGrid = useRef<string | undefined>(undefined);
  const pressCover = useCallback(
    (l: UserList, pos: number) => {
      const r = knownNow.current.get(l.row.id);
      if (r?.failed) put(l.row.id, undefined);
      focus.setState({ focused: -1 });
      setSpot(undefined);
      toGrid.current = `${COVER}-${pos}`;
      setOpen(l.c.id);
    },
    [focus, put],
  );
  useEffect(() => {
    const from = toGrid.current;
    if (!from || !items) return;
    toGrid.current = undefined;
    if (items.length) focus.want(0);
    else if (doesFocusableExist(BACK)) void setFocus(BACK);
  }, [items, focus]);
  const closeList = useCallback(() => {
    const at = shownLists.findIndex((l) => l.c.id === open);
    setOpen(undefined);
    setSpot(undefined);
    focus.setState({ focused: -1 });
    coverFocus.want(Math.max(0, at));
  }, [shownLists, open, focus, coverFocus]);
  // A held poster (touch, OK) or the Menu key: the card's actions. Off the Watchlist, the focus goes to the poster that
  // takes its place, else the one before it, else the sections.
  const [actions, setActions] = useState<{ title: Title; pos: number; remote: boolean } | undefined>();
  const onLongPress = useCallback((x: Title, pos: number) => {
    setActions({ title: x, pos, remote: getCurrentFocusKey() === `${CELL}-${pos}` });
  }, []);
  const itemsNow = useRef(items);
  itemsNow.current = items;
  useKey((e) => {
    if (e.key !== 'menu' || e.type !== 'down') return false;
    if (e.repeat) return true;
    const m = /^library-cell-(\d+)$/.exec(getCurrentFocusKey() ?? '');
    const x = m ? itemsNow.current?.[Number(m[1])] : undefined;
    if (!x) return false;
    onLongPress(x, Number(m![1]));
    return true;
  }, !actions);
  useCardHint(top && !!items?.length);
  const refocus = useRef<number | undefined>(undefined);
  const onAction = useCallback(
    (what: 'watchlist' | 'watched') => {
      if (actions?.remote && section === 'watchlist' && what === 'watchlist') refocus.current = actions.pos;
    },
    [actions, section],
  );
  useEffect(() => {
    const at = refocus.current;
    if (at === undefined || !items) return;
    refocus.current = undefined;
    if (items.length) focus.want(Math.min(at, items.length - 1));
    else toSections();
  }, [items, focus, toSections]);
  // The search: it filters what shows as the user types (names and original names; the lists by name).
  const openSearch = useCallback(() => {
    focus.setState({ focused: -1 });
    setTyping(true);
    setQ('');
    requestAnimationFrame(() => void setFocus(FIELD));
  }, [focus]);
  const closeSearch = useCallback(() => {
    focus.setState({ focused: -1 });
    setQ(undefined);
    requestAnimationFrame(() => void setFocus(SEARCH));
  }, [focus]);
  const clearAll = useCallback(() => {
    setQ(undefined);
    setView({ sort: 'added', kind: 'all' });
  }, []);
  // Back: the search closes, then an open list; then the shell (the menu, the exit prompt).
  useBack(() => {
    if (filters) return false;
    if (q !== undefined) {
      closeSearch();
      return true;
    }
    if (!opened) return false;
    closeList();
    return true;
  });

  // ── Focus on arrival: the saved poster (Back from a title), else the first one, else the sections ──
  const arrived = useRef(false);
  const [first, setFirst] = useState<string | undefined>();
  useEffect(() => {
    if (arrived.current) return;
    if (covers) {
      arrived.current = true;
      if (shownLists.length) coverFocus.want(Math.min(saved?.pos ?? 0, shownLists.length - 1));
      else setFirst(`${SECTIONS}-${section}`);
      return;
    }
    if (!items) return;
    arrived.current = true;
    if (saved?.pos !== undefined && items.length) focus.want(Math.min(saved.pos, items.length - 1));
    else setFirst(items.length ? `${CELL}-0` : opened ? BACK : `${SECTIONS}-${section}`);
  }, [covers, items, shownLists, saved, focus, coverFocus, opened, section]);
  useInitialFocus(first, !!first);

  // ── Drawing ──
  const kindOptions = useMemo<SegmentedOption<LibraryKind>[]>(
    () => [
      { id: 'all', label: t.all, testID: 'library-kind-all' },
      { id: 'movie', label: t.movies, testID: 'library-kind-movie' },
      { id: 'series', label: t.series, testID: 'library-kind-series' },
    ],
    [t],
  );
  const sectionOptions = useMemo<SegmentedOption<Section>[]>(
    () => [
      { id: 'watchlist', label: t.watchlist, testID: 'library-watchlist' },
      { id: 'lists', label: t.lists, testID: 'library-lists' },
    ],
    [t],
  );
  const canMake = catalog.supports('discover');
  const newList = useCallback(() => openSettings({ page: 'row' }), []);
  const renderPoster = useCallback(
    ({ item, focused }: GridCellArgs<Title>) => (
      <Poster
        name={item.name}
        image={item.poster}
        focused={focused}
        width={posters.cell}
        height={posterH}
        watched={item.type === 'movie' && !!entries[item.id]?.watched}
      />
    ),
    [posters.cell, posterH, entries],
  );
  const renderCover = useCallback(
    ({ item, focused }: GridCellArgs<UserList>) => (
      <Cover list={item} art={artOf(item)} focused={focused} width={boxes.cell} height={coverH} u={u} />
    ),
    [boxes.cell, coverH, u, artOf],
  );
  const count = covers
    ? plural(shownLists.length, lang, t.listCount)
    : items
      ? plural(items.length, lang, t.titles)
      : '';
  // Nothing left by the search or the filters.
  const noMatch = (
    <EmptyState
      icon="search"
      title={t.noMatch}
      body={t.noMatchBody}
      action={{ label: t.clear, focusKey: 'library-clear', testID: 'library-clear', onPress: clearAll }}
      testID="library-empty"
    />
  );

  let body: ReactElement;
  if (covers && lists.length && !shownLists.length) body = noMatch;
  else if (covers) {
    body = lists.length ? (
      <FocusGroup key="covers" focusKey="library-covers" preferred={`${COVER}-0`} style={{ flex: 1 }}>
        <PosterGrid
          items={shownLists}
          cols={boxes.cols}
          cellWidth={boxes.cell}
          rowHeight={coverRow}
          focus={coverFocus}
          renderCell={renderCover}
          onPress={pressCover}
          onExit={onExit}
          inset={u.gutter}
          testID="library-covers"
        />
      </FocusGroup>
    ) : (
      <EmptyState
        icon="list"
        title={t.noLists}
        body={t.noListsBody}
        {...(canMake ? { action: { label: t.newList, icon: 'plus', focusKey: 'library-new', onPress: newList } } : {})}
        testID="library-empty"
      />
    );
  } else if (!items) {
    body = <View style={{ flex: 1 }} testID="library-loading" />;
  } else if (!items.length && raw && raw.length) {
    body = noMatch;
  } else if (!items.length) {
    body =
      section === 'watchlist' ? (
        <EmptyState
          icon="bookmark"
          title={t.emptyWatch}
          body={t.emptyWatchBody}
          action={{
            label: t.find,
            icon: 'search',
            focusKey: 'library-find',
            testID: 'library-find',
            onPress: () => {
              const s = sectionOf('search');
              nav.reset(s.screen, s.params);
            },
          }}
          testID="library-empty"
        />
      ) : listData?.failed ? (
        <EmptyState
          icon="refresh"
          title={t.listFailed}
          action={{
            label: t.retry,
            icon: 'refresh',
            focusKey: 'library-retry',
            onPress: () => opened && put(opened.row.id, undefined),
          }}
          testID="library-empty"
        />
      ) : (
        <EmptyState icon="list" title={t.listEmpty} testID="library-empty" />
      );
  } else {
    body = (
      <FocusGroup key="grid" focusKey="library-grid" preferred={`${CELL}-0`} style={{ flex: 1 }}>
        <PosterGrid
          key={opened ? opened.c.id : section}
          items={items}
          cols={posters.cols}
          cellWidth={posters.cell}
          rowHeight={posterRow}
          focus={focus}
          renderCell={renderPoster}
          onPress={press}
          onLongPress={onLongPress}
          onFocusItem={onFocusItem}
          onExit={onExit}
          onEndReached={onEndReached}
          imageOf={posterOf}
          inset={u.gutter}
          {...(u.stacked && shown
            ? { header: <Spotlight title={shown} width={u.width} height={spotH} u={u} onPress={press} /> }
            : {})}
          testID="library-grid"
        />
      </FocusGroup>
    );
  }

  const menu = actions ? (
    <CardMenu id="library-card" title={actions.title} onClose={() => setActions(undefined)} onDone={onAction} />
  ) : null;
  const sections = <Segmented options={sectionOptions} value={section} onChange={choose} focusKey={SECTIONS} />;
  const searching = q !== undefined;
  const field = searching ? (
    <TextField
      label={t.search}
      hideLabel
      value={q}
      onChangeText={setQ}
      placeholder={t.search}
      autoFocus={u.stacked && typing}
      returnKeyType="done"
      focusKey={FIELD}
      testID={FIELD}
    />
  ) : null;
  const searchButton = (
    <IconButton
      icon={searching ? 'close' : 'search'}
      label={searching ? t.closeSearch : t.search}
      onPress={searching ? closeSearch : openSearch}
      focusKey={SEARCH}
      testID={SEARCH}
    />
  );
  const filtersButton = covers ? null : (
    <Button
      icon="list"
      label={t.filters}
      selected={!isDefault(view)}
      focusKey="library-filters"
      testID="library-filters"
      onPress={() => setFilters(true)}
    />
  );
  const Overlay = u.stacked ? Sheet : Dialog;
  const filtersSheet = filters ? (
    <Overlay
      title={t.filters}
      focusKey="library-filters-sheet"
      onClose={() => setFilters(false)}
      testID="library-filters-sheet"
    >
      <View style={{ marginBottom: u.stacked ? 12 : u.px(24) }}>
        <Segmented
          options={kindOptions}
          value={view.kind}
          onChange={(kind) => setView((v) => ({ ...v, kind }))}
          focusKey="library-kind"
        />
      </View>
      {SORTS.map((id) => (
        <Line
          key={id}
          label={t.sorts[id]}
          selected={view.sort === id}
          focusKey={`library-sort-${id}`}
          testID={`library-sort-${id}`}
          onPress={() => {
            setView((v) => ({ ...v, sort: id }));
            // As ARVIO on touch: a choice closes it.
            if (u.stacked) setFilters(false);
          }}
        />
      ))}
      {isDefault(view) ? null : (
        <Line
          icon="restart"
          label={t.reset}
          focusKey="library-reset"
          testID="library-reset"
          onPress={() => {
            setView({ sort: 'added', kind: 'all' });
            setFilters(false);
          }}
        />
      )}
    </Overlay>
  ) : null;
  const back = opened ? (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: u.gutter,
        marginBottom: u.stacked ? 8 : u.px(12),
      }}
    >
      <Button icon="chevron-left" label={t.lists} focusKey={BACK} testID={BACK} onPress={closeList} />
      <Text variant="heading" numberOfLines={1} style={{ flex: 1, marginLeft: u.stacked ? 12 : u.px(24) }}>
        {opened.c.name}
      </Text>
    </View>
  ) : null;

  if (u.stacked) {
    return (
      <View style={{ flex: 1, paddingTop: frame.top + 12, paddingBottom: frame.bottom }} testID="screen-library">
        <View style={{ height: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: u.gutter }}>
          {searching ? (
            // The field's own bottom margin hangs below the line.
            <View style={{ flex: 1, height: u.button, marginRight: 8 }}>{field}</View>
          ) : (
            <Text variant="title" numberOfLines={1} accessibilityRole="header" style={{ flex: 1 }}>
              {t.title}
            </Text>
          )}
          {searchButton}
        </View>
        <View style={{ paddingHorizontal: u.gutter, marginBottom: 12 }}>{sections}</View>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: u.gutter,
            marginBottom: 8,
            minHeight: u.button,
          }}
        >
          {covers ? (
            lists.length && canMake ? (
              <Button icon="plus" label={t.newList} focusKey="library-new" testID="library-new" onPress={newList} />
            ) : null
          ) : (
            filtersButton
          )}
          <View style={{ flex: 1 }} />
          <Text variant="caption" tone="ash" testID="library-count">
            {count}
          </Text>
        </View>
        {back}
        {body}
        {menu}
        {filtersSheet}
      </View>
    );
  }
  return (
    <View style={{ flex: 1, paddingTop: u.px(40) }} testID="screen-library">
      {!covers && shown ? (
        <HeroArt uri={shown.backdrop} width={u.width - frame.rail} height={spotH + u.px(200)} />
      ) : null}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: u.gutter,
          marginBottom: u.px(12),
        }}
      >
        <View style={{ width: u.px(560) }}>{sections}</View>
        <View style={{ flex: 1, marginHorizontal: u.px(40) }}>{field}</View>
        <Text variant="body" tone="ash" testID="library-count" style={{ marginRight: u.px(24) }}>
          {count}
        </Text>
        {searchButton}
        {filtersButton ? <View style={{ marginLeft: u.px(24) }}>{filtersButton}</View> : null}
        {covers && lists.length && canMake ? (
          <View style={{ marginLeft: u.px(24) }}>
            <Button icon="plus" label={t.newList} focusKey="library-new" testID="library-new" onPress={newList} />
          </View>
        ) : null}
      </View>
      {back}
      {!covers && shown ? <Spotlight title={shown} width={u.width - frame.rail} height={spotH} u={u} /> : null}
      {body}
      {menu}
      {filtersSheet}
    </View>
  );
}

// ── The focused title's spotlight: its logo (else its name), year and genres, its synopsis ──

function Spotlight({
  title,
  width,
  height,
  u,
  onPress,
}: {
  title: Title;
  width: number;
  height: number;
  u: Ui;
  /** Phones: a tap opens it. */
  onPress?(x: Title, pos: number): void;
}): ReactElement {
  const lang = useLang();
  const facts = [
    title.year ? String(title.year) : '',
    ...(title.genres ?? []).slice(0, 2).map((g) => genreName(g, lang)),
  ]
    .filter((x) => !!x)
    .join('   ');
  if (u.stacked) {
    const h = Math.round(((width - u.gutter * 2) * 9) / 16);
    return (
      <Pressable
        onPress={() => onPress?.(title, 0)}
        accessibilityRole="button"
        accessibilityLabel={title.name}
        testID="library-spotlight"
        style={{ marginHorizontal: u.gutter, marginBottom: 12 }}
      >
        <View style={{ height: h, borderRadius: u.radius.panel, overflow: 'hidden', backgroundColor: color.stone }}>
          <Img uri={title.backdrop ?? title.poster} width={width - u.gutter * 2} height={h} />
          <OnMedia.Provider value={true}>
            <View
              style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 12, backgroundColor: scrim(0.55) }}
            >
              <Text variant="heading" numberOfLines={1}>
                {title.name}
              </Text>
              {facts ? (
                <Text variant="caption" tone="ash" numberOfLines={1}>
                  {facts}
                </Text>
              ) : null}
            </View>
          </OnMedia.Provider>
        </View>
      </Pressable>
    );
  }
  return (
    <View style={{ height, paddingHorizontal: u.gutter, justifyContent: 'flex-end' }} testID="library-spotlight">
      <View style={{ width: Math.min(u.px(900), width * 0.5) }}>
        <Logo uri={title.logo} width={u.px(700)} height={u.px(130)} logoWidth={u.px(480)}>
          <Text variant="title" numberOfLines={2}>
            {title.name}
          </Text>
        </Logo>
        {facts ? (
          <Text variant="body" tone="ash" numberOfLines={1} style={{ marginTop: u.px(12) }}>
            {facts}
          </Text>
        ) : null}
        <Text variant="body" numberOfLines={2} style={{ marginTop: u.px(8), minHeight: u.px(64) }}>
          {title.overview ?? ''}
        </Text>
      </View>
    </View>
  );
}

// ── A list's cover: the art of its first title that has one, its name over it ──

function Cover({
  list,
  art,
  focused,
  width,
  height,
  u,
}: {
  list: UserList;
  art: string | undefined;
  focused: boolean;
  width: number;
  height: number;
  u: Ui;
}): ReactElement {
  return (
    <Poster name="" image={art} width={width} height={height} focused={focused}>
      <OnMedia.Provider value={true}>
        <View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            flexDirection: 'row',
            alignItems: 'center',
            padding: u.stacked ? 12 : u.px(20),
            borderBottomLeftRadius: u.radius.poster,
            borderBottomRightRadius: u.radius.poster,
            backgroundColor: scrim(0.6),
          }}
        >
          <Icon name="list" size={u.stacked ? 18 : u.px(28)} color={color.bone} />
          <Text variant="heading" numberOfLines={1} style={{ flex: 1, marginLeft: u.stacked ? 8 : u.px(14) }}>
            {list.c.name}
          </Text>
        </View>
      </OnMedia.Provider>
    </Poster>
  );
}
