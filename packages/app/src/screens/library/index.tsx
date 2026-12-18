// Library: Continue watching (first: every title in progress, newest first, as Home's row:
// a tap plays, a held card has Home's menu), the Watchlist, Favourites and My lists (the lists the user makes, as
// covers that open their titles), all kept on the device (state/lists.ts) and never on Home. Wide screens: the sections
// and the count on top, a spotlight of the focused title (its saved snapshot only: no request, never a video) and the
// grid under it; phones: the title, the sections and the grid with the first title's spotlight at its top. The remote
// starts on the first card; Up from the grid goes to the sections (or the open list's way back). Back closes an open
// list, then leaves; the section, the list and the poster come back with the nav entry. A held cover (or Menu) renames
// or deletes its list. Searching is Search's: a phone's page pulled down from its top (any section, empty or not, the
// lists too) opens it scoped to My library (shell/scope.ts, shell/pull.tsx).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { cardArt, type Title } from '@monktv/catalog';
import { plural, useLang, useStrings } from '../../i18n';
import { genreName } from '../../i18n/genres';
import { useBack, useKey, useLatest, type Params } from '../../nav';
import { FAVOURITES, WATCHLIST, lists, useLists, user, useUser, type ContinueEntry, type ListInfo } from '../../state';
import {
  PageTitle,
  Button,
  EmptyState,
  FocusGroup,
  HeroArt,
  Icon,
  Img,
  Line,
  Logo,
  MenuOverlay,
  Poster,
  asTitle,
  posterOf,
  PosterGrid,
  Pressable,
  Segmented,
  Text,
  WideCell,
  useAtRest,
  color,
  createListFocus,
  doesFocusableExist,
  getCurrentFocusKey,
  setFocus,
  type GridCellArgs,
  type SegmentedOption,
  type Ui,
  wideCellHeight,
} from '../../ui';
import { OnMedia, media } from '../../ui/theme';
import { CardMenu, useCardHint } from '../../shell/CardMenu';
import { ContinueMenu, useContinueCards } from '../../shell/continue';
import { ListMenu, ListNameDialog } from '../../shell/lists';
import { showTitle, useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { usePullSearch } from '../../shell/pull';
import { openSearch } from '../../shell/sections';
import { useWatched } from '../browse/data';
import { gridFit, gridRowH, posterGrid } from '../browse/model';
import { useStartTitle } from '../home/page';
import { DEFAULT_VIEW, SORTS, isDefault, viewTitles, type LibraryKind, type LibraryView } from './model';
import { strings } from './strings';

type Section = 'continue' | 'watchlist' | 'favourites' | 'lists';

interface LibrarySaved {
  section: Section;
  /** The open list (My lists). */
  list?: string;
  /** The focused card, poster or cover. */
  pos?: number;
  view?: LibraryView;
}

const SECTIONS = 'library-sections';
const BACK = 'library-back';
const CELL = 'library-cell';
const COVER = 'library-list';

const NO_CONT: readonly ContinueEntry[] = [];
const titleOfEntry = (e: ContinueEntry): Title | undefined => e.title;
/** What a Continue watching card loads (its WideCell). */
const backdropOf = (e: ContinueEntry): string | undefined => cardArt(e.title?.backdrop ?? e.title?.poster);

/** A user list's cover: its name and the art of its newest title that has one. */
interface Cover {
  list: ListInfo;
  art?: string;
  /** How many titles it holds. */
  size: number;
}

export default function Library({ saved, save, top }: ScreenProps<Params, LibrarySaved>): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(strings);
  const lang = useLang();
  const entries = useUser((s) => s.entries);
  const stored = useLists((s) => s.lists);
  const [section, setSection] = useState<Section>(saved?.section ?? 'continue');
  const [open, setOpen] = useState<string | undefined>(saved?.list);
  const mine = useMemo<Cover[]>(
    () =>
      stored
        .filter((l) => l.id !== FAVOURITES)
        .map((l) => {
          const x = l.items.find((i) => i.title.backdrop) ?? l.items[0];
          const art = x?.title.backdrop ?? x?.title.poster;
          return { list: { id: l.id, name: l.name, fixed: false }, art, size: l.items.length };
        }),
    [stored],
  );
  const opened = section === 'lists' && open ? mine.find((l) => l.list.id === open) : undefined;
  const listId = section === 'watchlist' ? WATCHLIST : section === 'favourites' ? FAVOURITES : opened?.list.id;
  // Filters (sort, Movies / Series).
  const [view, setView] = useState<LibraryView>(saved?.view ?? DEFAULT_VIEW);
  const [filters, setFilters] = useState(false);

  // ── What shows: a list's titles or the lists' covers ──
  const covers = section === 'lists' && !opened;
  // The Watchlist follows the user data, the others the lists.
  const raw = useMemo(
    () => (listId ? lists.titles(listId) : undefined),
    [listId, listId === WATCHLIST ? entries : stored],
  );
  const items = useMemo(() => raw && viewTitles(raw, view, lang), [raw, view, lang]);
  // Continue watching: every title in progress, newest first, as Home's row draws them.
  const resuming = section === 'continue';
  const cont = useMemo(() => (resuming ? user.continueWatching(Infinity) : NO_CONT), [resuming, entries]);
  const contCards = useContinueCards(cont);
  const contTitles = useMemo(() => cont.map((e) => e.title!), [cont]);
  /** The titles the grid shows, in its order. */
  const shownTitles = resuming ? contTitles : items;

  // ── Sizes ──
  const area = u.width - frame.rail - u.gutter * 2;
  const posters = posterGrid(u, frame.rail);
  const boxes = useMemo(() => gridFit(area, u.stacked ? area : u.px(440), u.gap), [area, u]);
  const coverH = Math.round(boxes.cell / 2.2);
  const coverRow = gridRowH(u, coverH);
  const wides = useMemo(() => gridFit(area, u.stacked ? 160 : u.wide.width, u.gap), [area, u]);
  const wideRow = gridRowH(u, wideCellHeight(u, wides.cell));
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
      if (dir !== 'up') return false;
      toSections();
      return true;
    },
    [toSections],
  );
  // The spotlight follows the focused title once the keys rest.
  const [spot, setSpot] = useState<Title | undefined>();
  const rest = useAtRest();
  const onFocusItem = useCallback((x: Title) => rest(() => setSpot(x)), []);
  const onFocusEntry = useCallback((e: ContinueEntry) => onFocusItem(e.title!), [onFocusItem]);
  const shown =
    shownTitles && shownTitles.length ? (spot && shownTitles.indexOf(spot) >= 0 ? spot : shownTitles[0]) : undefined;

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
  // Back comes to the same card: a tap on a poster opens its title page; in Continue watching it plays (as Home's
  // row), More info opens the title page.
  const place = useRef(0);
  const leave = useCallback(() => save({ section, list: open, pos: place.current, view }), [save, section, open, view]);
  const press = useCallback(
    (x: Title, pos: number) => {
      place.current = pos;
      leave();
      showTitle(x);
    },
    [leave],
  );
  const startTitle = useStartTitle(leave);
  const pressEntry = useCallback(
    (e: ContinueEntry, pos: number) => {
      place.current = pos;
      startTitle(e.title!, e);
    },
    [startTitle],
  );

  // The phone's spotlight: the title page.
  const pressSpot = useCallback(
    (x: Title) => {
      const at = cont.findIndex((e) => e.title === x);
      if (!resuming || at < 0) {
        press(x, 0);
        return;
      }
      place.current = at;
      leave();
      showTitle(cont[at]!.title!, cont[at]!.season);
    },
    [cont, resuming, press, leave],
  );
  // A list opened: its first poster takes the focus, else its way back.
  const toGrid = useRef(false);
  const pressCover = useCallback(
    (l: Cover) => {
      focus.setState({ focused: -1 });
      setSpot(undefined);
      toGrid.current = true;
      setOpen(l.list.id);
    },
    [focus],
  );
  useEffect(() => {
    if (!toGrid.current || !items) return;
    toGrid.current = false;
    if (items.length) focus.want(0);
    else if (doesFocusableExist(BACK)) void setFocus(BACK);
  }, [items, focus]);
  const closeList = useCallback(() => {
    const at = mine.findIndex((l) => l.list.id === open);
    setOpen(undefined);
    setSpot(undefined);
    focus.setState({ focused: -1 });
    coverFocus.want(Math.max(0, at));
  }, [mine, open, focus, coverFocus]);
  // A held poster (touch, OK) or the Menu key: the card's actions. When the title leaves the list shown, the focus goes
  // to the poster that takes its place, else the one before it, else the sections.
  const [actions, setActions] = useState<
    { title: Title; pos: number; remote: boolean; entry?: ContinueEntry } | undefined
  >();
  const onLongPress = useCallback((x: Title, pos: number) => {
    setActions({ title: x, pos, remote: getCurrentFocusKey() === `${CELL}-${pos}` });
  }, []);
  const onLongPressEntry = useCallback((e: ContinueEntry, pos: number) => {
    setActions({ title: e.title!, pos, entry: e, remote: getCurrentFocusKey() === `${CELL}-${pos}` });
  }, []);
  // The menu's Start over and More info: Back comes to the held card.
  const playEntry = useCallback(
    (e: ContinueEntry, fromStart: boolean) => {
      if (actions) place.current = actions.pos;
      startTitle(e.title!, e, fromStart);
    },
    [actions, startTitle],
  );
  const openEntry = useCallback(
    (e: ContinueEntry) => {
      if (actions) place.current = actions.pos;
      leave();
      showTitle(e.title!, e.season);
    },
    [actions, leave],
  );
  // A held cover (or Menu on it): the list's own menu.
  const [listMenu, setListMenu] = useState<{ list: ListInfo; pos: number } | undefined>();
  const onLongPressCover = useCallback((l: Cover, pos: number) => setListMenu({ list: l.list, pos }), []);
  const [naming, setNaming] = useState(false);
  const itemsNow = useLatest(shownTitles);
  const contNow = useLatest(cont);
  const resumingNow = useLatest(resuming);
  const listsNow = useLatest(mine);
  useKey((e) => {
    if (e.key !== 'menu' || e.type !== 'down') return false;
    if (e.repeat) return true;
    const key = getCurrentFocusKey() ?? '';
    const m = /^library-cell-(\d+)$/.exec(key);
    const held = m && resumingNow.current ? contNow.current[Number(m[1])] : undefined;
    if (held) {
      onLongPressEntry(held, Number(m![1]));
      return true;
    }
    const x = m ? itemsNow.current?.[Number(m[1])] : undefined;
    if (x) {
      onLongPress(x, Number(m![1]));
      return true;
    }
    const c = /^library-list-(\d+)$/.exec(key);
    const l = c ? listsNow.current[Number(c[1])] : undefined;
    if (!l) return false;
    onLongPressCover(l, Number(c![1]));
    return true;
  });
  useCardHint(!!shownTitles?.length);
  // A title or a list that left what shows through a dialog: once the dialogs gave the focus back (the next frame), a
  // focus left on nothing goes to what took its place, else the one before it, else the way up.
  const toSectionsNow = useLatest(toSections);
  const regain = useCallback(
    (what: 'cell' | 'cover', at: number) =>
      requestAnimationFrame(() => {
        const k = getCurrentFocusKey();
        if (k && doesFocusableExist(k)) return;
        const n = what === 'cell' ? (itemsNow.current?.length ?? 0) : listsNow.current.length;
        if (n) (what === 'cell' ? focus : coverFocus).want(Math.min(at, n - 1));
        else if (what === 'cover' && doesFocusableExist('library-new')) void setFocus('library-new');
        else toSectionsNow.current();
      }),
    [focus, coverFocus],
  );
  const onAction = useCallback(
    (what: 'watchlist' | 'watched' | 'lists') => {
      if (!actions?.remote) return;
      // A film marked watched leaves Continue watching.
      if (actions.entry) {
        if (what === 'watched') regain('cell', actions.pos);
        return;
      }
      if (what === 'watched' || !listId) return;
      if (!lists.has(listId, actions.title.id)) regain('cell', actions.pos);
    },
    [actions, listId, regain],
  );
  const clearAll = useCallback(() => setView(DEFAULT_VIEW), []);
  // Back: an open list closes; then the shell (the menu, the exit prompt).
  useBack(() => {
    if (filters || !opened) return false;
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
      if (mine.length) coverFocus.want(Math.min(saved?.pos ?? 0, mine.length - 1));
      else setFirst(`${SECTIONS}-${section}`);
      return;
    }
    if (!shownTitles) return;
    arrived.current = true;
    if (saved?.pos !== undefined && shownTitles.length) focus.want(Math.min(saved.pos, shownTitles.length - 1));
    else setFirst(shownTitles.length ? `${CELL}-0` : opened ? BACK : `${SECTIONS}-${section}`);
  }, [covers, shownTitles, mine, saved, focus, coverFocus, opened, section]);
  useInitialFocus(first, !!first);

  const pull = usePullSearch({ top });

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
      { id: 'continue', label: t.continueWatching, testID: 'library-continue' },
      { id: 'watchlist', label: t.watchlist, testID: 'library-watchlist' },
      { id: 'favourites', label: t.favourites, testID: 'library-favourites' },
      { id: 'lists', label: t.lists, testID: 'library-lists' },
    ],
    [t],
  );
  const newList = useCallback(() => setNaming(true), []);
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
  const renderCover = useCallback(
    ({ item, focused }: GridCellArgs<Cover>) => (
      <CoverCard
        cover={item}
        focused={focused}
        width={boxes.cell}
        height={coverH}
        u={u}
        count={plural(item.size, lang, t.titles)}
      />
    ),
    [boxes.cell, coverH, u, lang, t],
  );
  const count = covers
    ? plural(mine.length, lang, t.listCount)
    : shownTitles
      ? plural(shownTitles.length, lang, t.titles)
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
  const newAction = {
    label: t.newList,
    icon: 'plus' as const,
    focusKey: 'library-new',
    testID: 'library-new-empty',
    onPress: newList,
  };

  let body: ReactElement;
  if (resuming) {
    body = cont.length ? (
      <FocusGroup key="continue" focusKey="library-grid" preferred={`${CELL}-0`} style={{ flex: 1 }}>
        <PosterGrid
          items={cont}
          cols={wides.cols}
          cellWidth={wides.cell}
          rowHeight={wideRow}
          focus={focus}
          renderCell={renderWide}
          onPress={pressEntry}
          onLongPress={onLongPressEntry}
          onFocusItem={onFocusEntry}
          onExit={onExit}
          imageOf={backdropOf}
          titleOf={titleOfEntry}
          inset={u.gutter}
          scroll={pull.handlers}
          header={
            u.stacked && shown ? (
              <Spotlight title={shown} width={u.width} height={spotH} u={u} onPress={pressSpot} />
            ) : undefined
          }
          testID="library-continue-grid"
        />
      </FocusGroup>
    ) : (
      pull.area(<EmptyState icon="play" title={t.emptyCont} testID="library-empty" />)
    );
  } else if (covers) {
    body = mine.length ? (
      <FocusGroup key="covers" focusKey="library-covers" preferred={`${COVER}-0`} style={{ flex: 1 }}>
        <PosterGrid
          items={mine}
          cols={boxes.cols}
          cellWidth={boxes.cell}
          rowHeight={coverRow}
          focus={coverFocus}
          renderCell={renderCover}
          onPress={pressCover}
          onLongPress={onLongPressCover}
          onExit={onExit}
          inset={u.gutter}
          scroll={pull.handlers}
          testID="library-covers"
        />
      </FocusGroup>
    ) : (
      pull.area(<EmptyState icon="list" title={t.noLists} action={newAction} testID="library-empty" />)
    );
  } else if (!items) {
    body = pull.area(<View style={{ flex: 1 }} testID="library-loading" />);
  } else if (!items.length && raw && raw.length) {
    body = pull.area(noMatch);
  } else if (!items.length) {
    body = pull.area(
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
            onPress: () => openSearch(),
          }}
          testID="library-empty"
        />
      ) : section === 'favourites' ? (
        <EmptyState icon="star" title={t.emptyFav} body={t.emptyFavBody} testID="library-empty" />
      ) : (
        <EmptyState icon="list" title={t.listEmpty} body={t.listEmptyBody} testID="library-empty" />
      ),
    );
  } else {
    body = (
      <FocusGroup key="grid" focusKey="library-grid" preferred={`${CELL}-0`} style={{ flex: 1 }}>
        <PosterGrid
          key={listId}
          items={items}
          cols={posters.cols}
          cellWidth={posters.cell}
          rowHeight={posters.rowH}
          focus={focus}
          renderCell={renderPoster}
          onPress={press}
          onLongPress={onLongPress}
          onFocusItem={onFocusItem}
          onExit={onExit}
          imageOf={posterOf}
          titleOf={asTitle}
          inset={u.gutter}
          scroll={pull.handlers}
          header={
            u.stacked && shown ? (
              <Spotlight title={shown} width={u.width} height={spotH} u={u} onPress={press} />
            ) : undefined
          }
          testID="library-grid"
        />
      </FocusGroup>
    );
  }

  const menu = actions?.entry ? (
    <ContinueMenu
      id="library-card"
      entry={actions.entry}
      play={playEntry}
      open={openEntry}
      onClose={() => setActions(undefined)}
      onDone={onAction}
      onRemove={actions.remote ? () => regain('cell', actions.pos) : undefined}
    />
  ) : actions ? (
    <CardMenu id="library-card" title={actions.title} onClose={() => setActions(undefined)} onDone={onAction} />
  ) : listMenu ? (
    <ListMenu
      list={listMenu.list}
      onClose={() => setListMenu(undefined)}
      onDeleted={() => regain('cover', listMenu.pos)}
    />
  ) : naming ? (
    <ListNameDialog title={t.newList} onSave={(name) => lists.create(name)} onClose={() => setNaming(false)} />
  ) : null;
  const sections = <Segmented options={sectionOptions} value={section} onChange={choose} focusKey={SECTIONS} hug />;
  const filtersButton =
    covers || resuming ? null : (
      <Button
        icon="list"
        label={t.filters}
        selected={!isDefault(view)}
        focusKey="library-filters"
        testID="library-filters"
        onPress={() => setFilters(true)}
      />
    );
  const newButton =
    covers && mine.length ? (
      <Button icon="plus" label={t.newList} focusKey="library-new" testID="library-new" onPress={newList} />
    ) : null;
  const filtersSheet = filters ? (
    <MenuOverlay
      title={t.filters}
      focusKey="library-filters-sheet"
      onClose={() => setFilters(false)}
      testID="library-filters-sheet"
    >
      <View style={{ marginBottom: u.size(12, 24) }}>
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
            // On touch, a choice closes it.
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
            setView(DEFAULT_VIEW);
            setFilters(false);
          }}
        />
      )}
    </MenuOverlay>
  ) : null;
  const back = opened ? (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: u.gutter,
        marginBottom: u.size(8, 12),
      }}
    >
      <Button icon="chevron-left" label={t.lists} focusKey={BACK} testID={BACK} onPress={closeList} />
      <Text variant="heading" numberOfLines={1} style={{ flex: 1, marginLeft: u.size(12, 24) }}>
        {opened.list.name}
      </Text>
    </View>
  ) : null;

  if (u.stacked) {
    return (
      <View style={{ flex: 1, paddingTop: frame.top + 12, paddingBottom: frame.bottom }} testID="screen-library">
        <View style={{ height: 52, justifyContent: 'center', paddingHorizontal: u.gutter }}>
          <PageTitle title={t.title} />
        </View>
        <View style={{ marginBottom: 12, paddingHorizontal: u.gutter }}>{sections}</View>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: u.gutter,
            marginBottom: 8,
            minHeight: u.button,
          }}
        >
          {covers ? newButton : filtersButton}
          <View style={{ flex: 1 }} />
          <Text variant="caption" tone="ash" testID="library-count">
            {count}
          </Text>
        </View>
        {back}
        {body}
        {pull.cue}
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
        {sections}
        <View style={{ flex: 1 }} />
        <Text variant="body" tone="ash" testID="library-count">
          {count}
        </Text>
        {filtersButton ? <View style={{ marginLeft: u.px(24) }}>{filtersButton}</View> : null}
        {newButton ? <View style={{ marginLeft: u.px(24) }}>{newButton}</View> : null}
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
              style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 12, backgroundColor: media.scrim }}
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

// ── A list's cover: the art of its newest title that has one, its name over it ──

function CoverCard({
  cover,
  focused,
  width,
  height,
  u,
  count,
}: {
  cover: Cover;
  focused: boolean;
  width: number;
  height: number;
  u: Ui;
  /** "12 titles", in the band. */
  count: string;
}): ReactElement {
  // A stack: two flat plates peek above the cover (raised, line edge), so a list reads as a group of titles.
  const step = u.size(6, 12);
  const plate = (n: number): ReactElement => (
    <View
      style={{
        position: 'absolute',
        top: (2 - n) * step,
        left: n * step * 2,
        right: n * step * 2,
        height: height - 2 * step,
        borderRadius: u.radius.poster,
        backgroundColor: color.card,
        borderWidth: 1,
        borderColor: color.line2,
      }}
    />
  );
  return (
    <View style={{ width, height }}>
      {cover.size > 1 ? plate(2) : null}
      {cover.size > 0 ? plate(1) : null}
      <View style={{ position: 'absolute', top: 2 * step }}>
        <Poster name="" image={cover.art} width={width} height={height - 2 * step} focused={focused}>
          <OnMedia.Provider value={true}>
            <View
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                flexDirection: 'row',
                alignItems: 'center',
                padding: u.size(12, 20),
                borderBottomLeftRadius: u.radius.poster,
                borderBottomRightRadius: u.radius.poster,
                backgroundColor: media.scrim,
              }}
            >
              <Icon name="list" size={u.size(18, 28)} color={media.bone} />
              <Text variant="heading" numberOfLines={1} style={{ flex: 1, marginLeft: u.size(8, 14) }}>
                {cover.list.name}
              </Text>
              <Text variant="caption" numberOfLines={1} style={{ marginLeft: u.size(8, 14) }}>
                {count}
              </Text>
            </View>
          </OnMedia.Provider>
        </Poster>
      </View>
    </View>
  );
}
