// Library: what the user keeps, one row each, all drawn as Home's: Continue watching, Downloads (where the device keeps
// files), then every list, the fixed ones and the user's alike. Only rows with something in them; the user's own lists
// that are still empty, or past the ones used last (ROWS), are lines under them, after New list. A row's heading (a finger, a mouse) or its last tile (a
// remote) opens the whole of it on its own page (shelf.tsx). Wide screens: a spotlight of the focused title over the
// rows. A phone's page pulled down from its top opens Search scoped to the Library (shell/pull.tsx).
import { useCallback, useMemo, useRef, useState, type ReactElement } from 'react';
import { ScrollView, View, type HostInstance } from 'react-native';
import type { Title } from '@monktv/catalog';
import { formatNumber, useLang, useStrings } from '../../i18n';
import { nav, useKey, useLatest, type Params } from '../../nav';
import { player, type Download } from '../../play';
import { lists, useLists, user, useUser, type ContinueEntry } from '../../state';
import {
  EmptyState,
  FocusGroup,
  HeroArt,
  Line,
  PageTitle,
  RevealContext,
  Row,
  StatusFade,
  cardSize,
  getCurrentFocusKey,
  glides,
  rowHeight,
  useAtRest,
  type CardItem,
  type CardShape,
  type Measurable,
} from '../../ui';
import { CardMenu, useCardHint } from '../../shell/CardMenu';
import { ContinueMenu, useContinueCards } from '../../shell/continue';
import { DownloadMenu } from '../../shell/downloads';
import { ListNameDialog } from '../../shell/lists';
import { usePullSearch } from '../../shell/pull';
import { refocus, showTitle, useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { openSearch } from '../../shell/sections';
import { useWatched } from '../browse/data';
import { strings as browseStrings } from '../browse/strings';
import { useRowWindow, useStartTitle } from '../home/page';
import { useDownloadCards, useDownloadRows, useDownloadTitles } from './Downloads';
import { Spotlight, spotArt, spotHeight } from './Spotlight';
import { useShelfNames } from './names';
import { strings } from './strings';

interface LibrarySaved {
  /** The row and the card left. */
  row: string;
  pos: number;
}

interface Block {
  /** The row's id: `library-` and what it shows (`shelf`). */
  id: string;
  shelf: string;
  title: string;
  shape: CardShape;
  items: readonly CardItem[];
  /** How many there are: the row shows the first ones. */
  count: number;
}

/** The cards of a row: the rest is on its own page. */
const MAX = 30;
const PRE = 'library-';
/** The user's own lists that have a row, the ones used last: however many there are, the page stays short. */
const ROWS = 5;
/** The lines under the rows. */
const TAIL = `${PRE}more`;

/** A title's card, made once: a list that changes redraws only what changed. */
const cardOf = new WeakMap<Title, CardItem>();
function posterCard(x: Title, watched: boolean): CardItem {
  let item = cardOf.get(x);
  if (!item || item.watched !== watched) {
    item = { id: x.id, title: x.name, image: x.poster, of: x, watched };
    cardOf.set(x, item);
  }
  return item;
}

export default function Library({ saved, save, top }: ScreenProps<Params, LibrarySaved>): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(strings);
  const lang = useLang();
  const names = useShelfNames();
  const viewAllLabel = useStrings(browseStrings).viewAll;
  const entries = useUser((s) => s.entries);
  const stored = useLists((s) => s.lists);
  const films = useWatched(true);

  // ── The rows ──
  const cont = useMemo(() => user.continueWatching(Infinity), [entries]);
  const contCards = useContinueCards(useMemo(() => cont.slice(0, MAX), [cont]));
  const kept = useDownloadTitles(useDownloadRows());
  const keptCards = useDownloadCards(kept);
  const { blocks, titles, more } = useMemo(() => {
    const out: Block[] = [];
    const of = new Map<string, readonly Title[]>();
    const rest: { id: string; name: string; count: number }[] = [];
    let mine = 0;
    const add = (shelf: string, shape: CardShape, items: readonly CardItem[], count: number, name: string): void => {
      if (count) out.push({ id: PRE + shelf, shelf, title: name, shape, items: items.slice(0, MAX), count });
    };
    add('continue', 'wide', contCards, cont.length, names.continue!);
    add('downloads', 'wide', keptCards, kept.length, names.downloads!);
    for (const l of lists.all()) {
      const count = lists.count(l.id);
      const name = names[l.id] ?? l.name;
      if (!l.fixed && (!count || ++mine > ROWS)) {
        rest.push({ id: l.id, name, count });
        continue;
      }
      const shown = lists.titles(l.id, MAX);
      of.set(PRE + l.id, shown);
      add(
        l.id,
        'poster',
        shown.map((x) => posterCard(x, films.has(x.id))),
        count,
        name,
      );
    }
    return { blocks: out, titles: of, more: rest };
    // The Watchlist follows the user data, the others the lists.
  }, [contCards, cont, keptCards, kept, entries, stored, films, names]);
  const nothing = !blocks.length && !more.length;

  // ── Sizes and the window of rows ──
  const viewH = u.stacked ? u.height : u.height - frame.bar - u.px(40) - spotHeight(u);
  const tailH = (more.length + 1) * (u.size(56, 88) + u.size(8, 12));
  /** The rows, then their lines as one more. */
  const all = useMemo(() => [...blocks, { id: TAIL, items: [TAIL] }], [blocks]);
  const tops = useMemo(() => {
    const out = [0];
    for (const b of blocks) out.push(out[out.length - 1]! + rowHeight(u, b.shape));
    out.push(out[out.length - 1]! + tailH);
    return out;
  }, [blocks, u, tailH]);
  const { scroll, rested, mounted, focusedRow, onScroll, onLead, focusRow, nextRow } = useRowWindow(
    all,
    tops,
    viewH,
    u.stacked,
    saved?.row,
  );

  // ── What a card is ──
  const latest = useLatest({ blocks, titles, cont, kept, more });
  const titleAt = (row: string, pos: number): Title | undefined => {
    const now = latest.current;
    if (row === `${PRE}continue`) return now.cont[pos]?.title;
    if (row === `${PRE}downloads`) return now.kept[pos]?.now.title;
    return now.titles.get(row)?.[pos];
  };
  // The spotlight follows the focused title once the keys rest.
  const [spot, setSpot] = useState<Title | undefined>();
  const rest = useAtRest();
  const look = useCallback((row: string, pos: number) => {
    const x = titleAt(row, pos);
    if (x) rest(() => setSpot(x));
  }, []);
  const shown = spot ?? (blocks[0] && titleAt(blocks[0].id, 0));

  // ── Leaving, and what a press does ──
  const place = useRef<LibrarySaved | undefined>(undefined);
  const leave = useCallback(() => {
    if (place.current) save(place.current);
  }, [save]);
  const onFocusItem = useCallback(
    (row: string, pos: number) => {
      place.current = { row, pos };
      focusRow(row);
      look(row, pos);
    },
    [focusRow, look],
  );
  const startTitle = useStartTitle(leave);
  const openShelf = useCallback(
    (id: string, title?: string) => {
      leave();
      nav.push('shelf', title ? { id, title } : { id });
    },
    [leave],
  );
  const openRow = useCallback(
    (row: string) => {
      const b = latest.current.blocks.find((x) => x.id === row);
      if (!b) return;
      place.current = { row, pos: place.current?.row === row ? place.current.pos : 0 };
      openShelf(b.shelf);
    },
    [openShelf],
  );
  const [held, setHeld] = useState<
    | { row: string; pos: number; title: Title; remote: boolean; entry?: ContinueEntry; files?: readonly Download[] }
    | undefined
  >();
  const onLongPressItem = useCallback((row: string, pos: number) => {
    const title = titleAt(row, pos);
    if (!title) return;
    place.current = { row, pos };
    setHeld({
      row,
      pos,
      title,
      remote: getCurrentFocusKey() === `${row}-${pos}`,
      entry: row === `${PRE}continue` ? latest.current.cont[pos] : undefined,
      files: row === `${PRE}downloads` ? latest.current.kept[pos]!.items : undefined,
    });
  }, []);
  const onPressItem = useCallback(
    (row: string, pos: number) => {
      const title = titleAt(row, pos);
      if (!title) return;
      place.current = { row, pos };
      if (row === `${PRE}continue`) return startTitle(title, latest.current.cont[pos]);
      if (row === `${PRE}downloads`) {
        const { now, count } = latest.current.kept[pos]!;
        // Several of a series: its episodes, in a list. One file: it plays, or its menu until it is whole.
        if (count > 1) return openShelf('downloads', title.id);
        if (now.state !== 'done') return onLongPressItem(row, pos);
        leave();
        nav.push('player');
        void player.playTitle(
          title,
          now.episode === undefined ? undefined : { season: now.season!, episode: now.episode },
        );
        return;
      }
      leave();
      showTitle(title);
    },
    [leave, startTitle, openShelf, onLongPressItem],
  );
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
  useKey((e) => {
    if (e.key !== 'menu' || e.type !== 'down') return false;
    if (e.repeat) return true;
    const m = /^(library-.+)-(\d+)$/.exec(getCurrentFocusKey() ?? '');
    if (!m || !titleAt(m[1]!, Number(m[2]))) return false;
    onLongPressItem(m[1]!, Number(m[2]));
    return true;
  });
  useCardHint(!!blocks.length);
  // A card its menu took off the row: the focus goes to the one in its place, else to the one before it, else to the
  // nearest row.
  const regain = useCallback(() => {
    if (!held?.remote) return;
    const was = latest.current.blocks.findIndex((b) => b.id === held.row);
    refocus(held.files ? 'library-dl' : 'library-card', () => {
      const { blocks: bs, more: lines } = latest.current;
      const row = bs.find((b) => b.id === held.row);
      const near = bs[Math.min(Math.max(was, 0), bs.length - 1)];
      if (row) return `${row.id}-${Math.min(held.pos, row.items.length - 1)}`;
      return near ? `row-${near.id}` : lines.length ? `row-${TAIL}` : 'library-find';
    });
  }, [held]);
  const close = useCallback(() => setHeld(undefined), []);

  // ── Focus on arrival: the card left (Back), else the first row ──
  const back = saved && blocks.find((b) => b.id === saved.row);
  const [first] = useState(() =>
    nothing
      ? 'library-find'
      : saved?.row === TAIL
        ? more[saved.pos]
          ? `library-line-${saved.pos}`
          : 'library-new'
        : back
          ? // The last tile is the one after its cards.
            `${back.id}-${Math.min(saved!.pos, back.items.length)}`
          : `row-${all[0]!.id}`,
  );
  useInitialFocus(first);

  const pull = usePullSearch({ top, onScroll, leave });
  const [naming, setNaming] = useState(false);
  const [inRows, setInRows] = useState(false);
  /** The last tile, for a remote: where the row does not show it all, or its page does more (a list's menu, the space). */
  const wantsAll = (b: Block): boolean =>
    b.shelf === 'downloads' || !names[b.shelf] || b.count * (cardSize(u, b.shape).width + u.gap) > u.width - frame.rail;
  const viewAll = useMemo(() => ({ label: viewAllLabel, onPress: openRow }), [viewAllLabel, openRow]);

  // The lines keep in view the one the remote is on.
  const tail = useRef<HostInstance>(null);
  const tailTop = tops[blocks.length]!;
  const reveal = useCallback(
    (node: Measurable) => {
      if (!tail.current) return;
      node.measureLayout(
        tail.current,
        (_x, y, _w, h) =>
          scroll.current?.scrollTo({
            y: tailTop + (y + h <= viewH ? 0 : y + h / 2 - viewH / 2),
            animated: glides(),
          }),
        () => undefined,
      );
    },
    [tailTop, viewH, scroll],
  );
  const onTail = useCallback((inside: boolean) => inside && focusRow(TAIL), [focusRow]);

  const menu = !held ? null : held.entry ? (
    <ContinueMenu
      id="library-card"
      entry={held.entry}
      play={playEntry}
      open={openEntry}
      onClose={close}
      onDone={regain}
      onRemove={regain}
    />
  ) : held.files ? (
    <DownloadMenu
      id="library-dl"
      items={held.files}
      onClose={close}
      onInfo={() => {
        leave();
        showTitle(held.title, held.files![0]!.season);
      }}
      onRemove={regain}
    />
  ) : (
    <CardMenu id="library-card" title={held.title} onClose={close} onDone={regain} />
  );
  const newList = naming ? (
    <ListNameDialog title={t.newList} onSave={(name) => lists.create(name)} onClose={() => setNaming(false)} />
  ) : null;
  const heading = (
    <View style={{ height: 52, justifyContent: 'center', paddingHorizontal: u.gutter }}>
      <PageTitle title={t.title} />
    </View>
  );

  if (nothing) {
    const none = (
      <EmptyState
        icon="bookmark"
        title={t.empty}
        body={t.emptyBody}
        action={{
          label: t.find,
          icon: 'search',
          focusKey: 'library-find',
          testID: 'library-find',
          onPress: () => openSearch(),
        }}
        testID="library-empty"
      />
    );
    return (
      <View
        style={{ flex: 1, paddingTop: u.stacked ? frame.top + 12 : u.px(40), paddingBottom: frame.bottom }}
        testID="screen-library"
      >
        {u.stacked ? heading : null}
        {pull.area(none)}
        {pull.cue}
      </View>
    );
  }
  return (
    <View style={{ flex: 1, paddingTop: u.stacked ? 0 : u.px(40) }} testID="screen-library">
      {u.stacked ? null : (
        <>
          {shown ? <HeroArt uri={shown.backdrop} width={u.width - frame.rail} height={spotArt(u)} /> : null}
          {shown ? (
            <Spotlight title={shown} width={u.width - frame.rail} />
          ) : (
            <View style={{ height: spotHeight(u) }} />
          )}
        </>
      )}
      <ScrollView
        ref={scroll}
        style={{ flex: 1 }}
        scrollEventThrottle={64}
        {...pull.handlers}
        showsVerticalScrollIndicator={false}
      >
        {u.stacked ? (
          <View onLayout={onLead} style={{ paddingTop: frame.top + 12, paddingBottom: 8 }}>
            {heading}
          </View>
        ) : null}
        <FocusGroup
          focusKey="library-rows"
          next={nextRow}
          onInside={u.stacked ? undefined : setInRows}
          style={{ paddingBottom: u.stacked ? frame.bottom + 24 : Math.max(u.px(48), viewH - tailH) }}
        >
          {blocks.map((b, i) => (
            <Row
              key={b.id}
              id={b.id}
              focusPrefix={b.id}
              title={b.title}
              count={b.count}
              shape={b.shape}
              items={b.items}
              inset={u.gutter}
              mounted={mounted.has(i)}
              images={i >= rested.from - 1 && i <= rested.to + 1}
              inView={i >= rested.from && i <= rested.to}
              active={inRows ? focusedRow === b.id : undefined}
              minMount={saved?.row === b.id ? saved.pos : undefined}
              onTitle={openRow}
              viewAll={!u.stacked && wantsAll(b) ? viewAll : undefined}
              onFocusItem={onFocusItem}
              onPressItem={onPressItem}
              onLongPressItem={onLongPressItem}
              onHoverItem={look}
            />
          ))}
          <FocusGroup focusKey={`row-${TAIL}`} onInside={onTail}>
            <RevealContext.Provider value={reveal}>
              <View
                ref={tail}
                style={{ paddingHorizontal: u.gutter, paddingTop: u.size(8, 12), maxWidth: u.px(900) + 2 * u.gutter }}
              >
                <Line
                  icon="plus"
                  label={t.newList}
                  focusKey="library-new"
                  testID="library-new"
                  onPress={() => setNaming(true)}
                />
                {more.map((l, i) => (
                  <Line
                    key={l.id}
                    icon="list"
                    label={l.name}
                    note={l.count ? undefined : t.empty}
                    value={l.count ? formatNumber(l.count, lang) : undefined}
                    chevron
                    focusKey={`library-line-${i}`}
                    testID={`library-line-${i}`}
                    onPress={() => {
                      place.current = { row: TAIL, pos: i };
                      openShelf(l.id);
                    }}
                  />
                ))}
              </View>
            </RevealContext.Provider>
          </FocusGroup>
        </FocusGroup>
      </ScrollView>
      <StatusFade />
      {pull.cue}
      {menu}
      {newList}
    </View>
  );
}
