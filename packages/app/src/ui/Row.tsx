// A horizontal row with a fixed height from the first paint (a pulsing skeleton, then cards that fade in). It mounts
// cards only up to a limit that only grows, shows images only around the visible cards, and scrolls once per focus
// move, the focused card first: gliding for a step of 3 cards or fewer, else at once, and at once while a key is
// held. On a TV its focused poster can open at rest into a wide card, and in the Cards layout its focused large poster
// into a 16:9 card that plays the trailer (Card, `opens`); there every row keeps room under its cards for what the
// focused row says of its title (`footer`).
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import { useStore } from 'zustand';
import { useStrings } from '../i18n';
import { shellStrings } from '../shell/strings';
import { FocusContext, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { platform } from '../platform';
import { Card, artSize, cardSize, openSize, type CardItem, type CardShape } from './Card';
import { atRest, focusScrolls, keyRest, pointerOver, useAtRest } from './keyRest';
import { glides } from './reveal';
import { Icon } from './Icon';
import { MotionView, Pulse, Skel, useFrom, useLift } from './motion';
import { noteScroll, useInView } from './Poster';
import { Pressable, Ring, doesFocusableExist, getCurrentFocusKey, setFocus, useNextChild, usePress } from './press';
import { font, color, motion, pe, themed, useUi, veil, type Ui } from './theme';
import { Text } from './Text';

const headH = (u: Ui): number => (u.type.heading.lineHeight as number) + u.size(6, 10);
/** Room for the ring, its glow and (wide screens that animate) the 5 % growth: a horizontal scroll view clips its
 *  content. */
const railPad = (u: Ui, shape?: CardShape): number =>
  u.stacked
    ? 8
    : u.focusRoom +
      u.px(4) +
      (u.low ? 0 : Math.ceil((shape === 'card' ? openSize(u, shape) : u.poster).height * 0.025));
/** The Cards layout's room under a row's cards: a line of facts and two lines of synopsis, for the focused card (none
 *  on a phone, which has no focus: a tap opens the title). */
const footerHeight = (u: Ui): number => (u.stacked ? 0 : (u.type.body.lineHeight as number) * 3 + u.px(48));
/** Fixed height of a row, with or without its cards (large posters: and the footer). */
export const rowHeight = (u: Ui, shape: CardShape): number =>
  headH(u) +
  railPad(u, shape) * 2 +
  cardSize(u, shape).height +
  (shape === 'card' ? footerHeight(u) : 0) +
  u.size(10, 16);

const styles = themed((u) => ({
  head: { height: headH(u), justifyContent: 'flex-end' as const },
  rail: { paddingTop: railPad(u), paddingBottom: railPad(u) },
  railLarge: { paddingTop: railPad(u, 'card'), paddingBottom: railPad(u, 'card') },
  skeleton: { flexDirection: 'row' as const, overflow: 'hidden' as const },
  skelCaption: { marginTop: u.size(6, 12) },
}));

/** The cards; with `on`, rising and fading in where the skeleton was. */
function Rise({ u, on, children }: { u: Ui; on: boolean; children: ReactNode }): ReactElement {
  const enter = useFrom(on ? { opacity: 0, y: u.size(8, 12) } : undefined, motion.enterMs);
  return <MotionView style={enter as object}>{children}</MotionView>;
}

/** Stone boxes where the cards will be, the same size and place. */
function Skeleton({
  u,
  id,
  shape,
  count,
  inset,
}: {
  u: Ui;
  id: string;
  shape: CardShape;
  count: number;
  inset: number;
}) {
  const st = styles(u);
  const card = cardSize(u, shape);
  const art = artSize(u, shape);
  const bar = u.type.caption.fontSize as number;
  return (
    <Pulse
      style={[shape === 'card' ? st.railLarge : st.rail, st.skeleton, { paddingLeft: inset }]}
      testID={`skeleton-row-${id}`}
    >
      {Array.from({ length: count }, (_, k) => (
        <View
          key={k}
          style={{
            width: card.width,
            marginRight: u.gap,
            flexShrink: 0,
            flexDirection: shape === 'top10' ? 'row' : 'column',
          }}
        >
          {shape === 'top10' ? <View style={{ width: card.width - art.width }} /> : null}
          <Skel w={art.width} h={art.height} r={u.radius.poster} />
          {shape === 'wide' ? (
            <>
              <Skel w={u.size(160, 300)} h={bar} r={bar / 2} style={st.skelCaption} />
              <Skel w={u.size(96, 180)} h={bar} r={bar / 2} style={{ marginTop: u.size(6, 10) }} />
            </>
          ) : null}
        </View>
      ))}
    </Pulse>
  );
}

const NONE: readonly never[] = [];

export interface RowProps {
  /** Stable id: the row's focus key is `row-<id>`, its cards' are `<focusPrefix>-<pos>`. */
  id: string;
  focusPrefix: string;
  title: string;
  shape: CardShape;
  /** Undefined while the row loads: skeletons in the same space. */
  items: readonly CardItem[] | undefined;
  /** Near the viewport: cards are mounted (and focusable). */
  mounted: boolean;
  /** The view has rested here: images may load. */
  images: boolean;
  /** In the page's rested view: the titles of its cards in view warm their page (ui/Poster.tsx `showInView`). */
  inView?: boolean;
  /** Left padding of the heading and the first card. */
  inset: number;
  /** Mount at least this many cards (a restored focus further right). */
  minMount?: number;
  onFocusItem?(rowId: string, pos: number): void;
  onPressItem(rowId: string, pos: number): void;
  /** A held touch or OK on a card: its actions. Without it OK presses at once. */
  onLongPressItem?(rowId: string, pos: number): void;
  onHoverItem?(rowId: string, pos: number): void;
  /** Called when the focus is a few cards from the end. */
  onEndReached?(rowId: string): void;
  /** The row the remote is in (TV): its heading is bone, the others ash. Phones are always bone. */
  active?: boolean;
  /** TV posters open when focused at rest into a wide card (Home only: its items carry the backdrop and synopsis);
   *  large cards (Cards layout) open bigger wherever the focus rests. */
  opens?: boolean;
  /** The logo of a title of this row (by its card id), for its opened card. */
  logo?: { id: string; uri: string | undefined } | undefined;
  /** The trailer of a title of this row (by its card id), for its opened large card, while one may play. */
  trailer?: { id: string; ids: readonly string[] } | undefined;
  /** Large posters: what shows under the cards (the focused row's title), in room every such row keeps. */
  footer?: ReactNode;
  /** A last tile that opens the row's whole list, at position `items.length`. */
  viewAll?: { label: string; onPress(rowId: string): void };
}

/** The tile after a row's last card: the size of its art, a chevron and the label. */
const ViewAll = memo(function ViewAll({
  u,
  shape,
  pos,
  focusKey,
  label,
  onFocusCard,
  onPress,
}: {
  u: Ui;
  shape: CardShape;
  pos: number;
  focusKey: string;
  label: string;
  onFocusCard(pos: number): void;
  onPress(): void;
}): ReactElement {
  const onFocus = useCallback(() => onFocusCard(pos), [onFocusCard, pos]);
  const { ref, focused, pressed, onPressIn, onPressOut, press, onHoverIn, onHoverOut } = usePress({
    focusKey,
    onFocus,
    onPress,
  });
  const moved = useLift(u, focused, pressed, true);
  const art = artSize(u, shape);
  return (
    <Pressable
      ref={ref}
      onPress={press}
      onHoverIn={onHoverIn}
      onHoverOut={onHoverOut}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={`card-${focusKey}`}
      style={{
        width: art.width,
        marginRight: u.gap,
        marginLeft: shape === 'top10' ? cardSize(u, shape).width - art.width : 0,
      }}
    >
      <MotionView style={moved as object}>
        <View
          style={{
            width: art.width,
            height: art.height,
            borderRadius: u.radius.poster,
            borderWidth: 1,
            borderColor: veil(0.12),
            backgroundColor: veil(focused ? 0.14 : 0.06),
            alignItems: 'center',
            justifyContent: 'center',
            padding: u.size(8, 16),
          }}
        >
          <Icon name="chevron-right" size={u.size(28, 48)} color={focused ? color.bone : color.ash} />
          <Text
            variant="body"
            tone={focused ? 'bone' : 'ash'}
            numberOfLines={2}
            style={{ textAlign: 'center', marginTop: u.size(6, 12) }}
          >
            {label}
          </Text>
          <Ring u={u} radius={u.radius.poster} on={focused} />
        </View>
      </MotionView>
    </Pressable>
  );
});

/** A TV's pointer (LG's Magic Remote, a mouse) cannot scroll a row sideways (the wheel scrolls the page): while it
 *  shows, each end of the row has an arrow that turns it by a screenful, dimmed where the row ends (docs/platforms.md).
 *  Not focusable: the remote's arrows move along the row themselves. */
function RowArrows({
  u,
  top,
  inset,
  ends,
  onPage,
}: {
  u: Ui;
  /** The middle of the cards' art. */
  top: number;
  /** The room before the first card: the start arrow sits in it. */
  inset: number;
  ends: { start: boolean; end: boolean };
  onPage(dir: -1 | 1): void;
}): ReactElement {
  const t = useStrings(shellStrings);
  const d = u.px(64);
  const arrow = (dir: -1 | 1, at: boolean) => (
    <Pressable
      onPress={() => onPage(dir)}
      disabled={at}
      // Over an arrow OK presses nothing focused: the arrow's own click turns the row.
      onHoverIn={() => pointerOver(undefined)}
      accessibilityRole="button"
      accessibilityLabel={dir < 0 ? t.rowBack : t.rowOn}
      testID={dir < 0 ? 'row-arrow-left' : 'row-arrow-right'}
      style={{
        position: 'absolute',
        top: top - d / 2,
        [dir < 0 ? 'left' : 'right']: dir < 0 ? Math.max(0, (inset - d) / 2) : u.px(16),
        width: d,
        height: d,
        borderRadius: d / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: color.scrim,
        opacity: at ? 0.35 : 1,
      }}
    >
      <Icon name={dir < 0 ? 'chevron-left' : 'chevron-right'} size={u.px(36)} color={color.bone} />
    </Pressable>
  );
  return (
    <View style={[{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }, pe.boxNone]}>
      {arrow(-1, ends.start)}
      {arrow(1, ends.end)}
    </View>
  );
}

export const Row = memo(function Row(p: RowProps): ReactElement {
  const {
    id,
    focusPrefix,
    title,
    shape,
    items,
    mounted,
    images,
    inset,
    onFocusItem,
    onPressItem,
    onLongPressItem,
    onHoverItem,
    onEndReached,
  } = p;
  const u = useUi();
  const st = styles(u);
  const card = cardSize(u, shape);
  // Posters that open end the rail with room for the widening, so an opened card near the end still fits in view.
  const opens = !!p.opens && (shape === 'card' || (u.tv && shape !== 'wide'));
  const room = opens ? openSize(u, shape).width - artSize(u, shape).width : 0;
  const step = card.width + u.gap;
  const visible = Math.max(1, Math.ceil((u.width - inset) / step));
  const scroll = useRef<ScrollViewInstance>(null);
  // Where the rail is and how far it goes, for the pointer's arrows.
  const rail = useRef({ x: 0, width: 0, content: 0 });
  const [ends, setEnds] = useState({ start: true, end: false });
  const pointer = useStore(keyRest, (s) => u.tv && s.pointer);
  const [first, setFirst] = useState(0);
  const [limit, setLimit] = useState(() => Math.max(visible + 3, (p.minMount ?? 0) + 3));
  const rest = useAtRest();
  const lastPos = useRef(-1);
  // Touch: the image window follows the swipe at once. Keys: at the next rest, so a held Right re-renders no card.
  const at = useCallback(
    (pos: number) => {
      setLimit((l) => Math.max(l, pos + visible + 3));
      rest(() => setFirst(pos));
    },
    [visible],
  );
  const count = items ? items.length : 0;
  const viewAll = p.viewAll;
  const onViewAll = useCallback(() => viewAll?.onPress(id), [viewAll, id]);
  const onFocusCard = useCallback(
    (pos: number) => {
      // Only a focus the user moves by key scrolls: a TV's pointer focuses what it hovers, and the row stays under it.
      if (pos !== lastPos.current && focusScrolls()) {
        const glide = glides() && lastPos.current >= 0 && Math.abs(pos - lastPos.current) <= 3;
        lastPos.current = pos;
        scroll.current?.scrollTo({ x: pos * step, animated: glide });
      }
      at(pos);
      if (onEndReached && pos >= count - visible) onEndReached(id);
      onFocusItem?.(id, pos);
    },
    [at, id, onFocusItem, onEndReached, step, count, visible],
  );
  const onPressCard = useCallback((pos: number) => onPressItem(id, pos), [id, onPressItem]);
  const onLongPressCard = useMemo(
    () => (onLongPressItem ? (pos: number) => onLongPressItem(id, pos) : undefined),
    [id, onLongPressItem],
  );
  const onHoverCard = useMemo(
    () => (onHoverItem ? (pos: number) => onHoverItem(id, pos) : undefined),
    [id, onHoverItem],
  );
  const ready = mounted && !!items && items.length > 0;
  const measureEnds = useCallback(() => {
    const r = rail.current;
    const next = { start: r.x <= 1, end: r.x + r.width >= r.content - 1 };
    setEnds((e) => (e.start === next.start && e.end === next.end ? e : next));
  }, []);
  /** The card to focus once it is mounted (a page turned by the pointer's arrows). */
  const wanted = useRef(-1);
  /** A screenful on: the first card of the next page (or of the previous one) at the row's start. The focus, if it was
   *  in this row, comes to that card: it would be out of view, and the keys go on from there. */
  const page = useCallback(
    (dir: -1 | 1) => {
      const r = rail.current;
      const last = Math.max(0, Math.ceil((r.content - r.width) / step));
      const to = Math.max(0, Math.min(last, Math.round(r.x / step) + dir * Math.max(1, visible - 1)));
      scroll.current?.scrollTo({ x: Math.min(to * step, Math.max(0, r.content - r.width)), animated: glides() });
      at(to);
      if ((getCurrentFocusKey() ?? '').indexOf(`${focusPrefix}-`) === 0) wanted.current = to;
    },
    [step, visible, at, focusPrefix],
  );
  useEffect(() => {
    const key = `${focusPrefix}-${wanted.current}`;
    if (wanted.current >= 0 && doesFocusableExist(key)) {
      wanted.current = -1;
      void setFocus(key);
    }
  });
  // The next screenful's art (the same URLs its cards ask for) while the keys rest: `first` moves only at rest, and
  // items that arrive during a held key wait for it.
  useEffect(() => {
    if (!images || !ready) return undefined;
    const from = first + visible + 3;
    const n = platform.lowEnd ? Math.min(visible, 4) : visible;
    const urls = items
      .slice(from, from + n)
      .map((x) => x.image)
      .filter((x): x is string => !!x);
    return urls.length ? atRest(() => platform.prefetchImages(urls)) : undefined;
  }, [images, ready, first, items, visible]);
  // The titles in view, once the row and the page rest: their pages' logos and backdrops start.
  useInView(focusPrefix, ready && p.inView ? items.slice(first, first + Math.min(visible, 8)).map((x) => x.of) : NONE);
  // Left and Right go to the neighbour by position (it is mounted: the limit runs ahead of the focus), never by a
  // geometry search over every card; Up and Down leave the row. A row entered for the first time starts at its first card.
  const next = useCallback(
    (dir: string, from: string) => {
      const to = Number(from.slice(focusPrefix.length + 1)) + (dir === 'left' ? -1 : dir === 'right' ? 1 : NaN);
      return to >= 0 && to < count + (viewAll ? 1 : 0) ? `${focusPrefix}-${to}` : undefined;
    },
    [focusPrefix, count, viewAll],
  );
  const { ref, focusKey } = useFocusable({
    focusKey: `row-${id}`,
    focusable: ready,
    saveLastFocusedChild: true,
    preferredChildFocusKey: `${focusPrefix}-0`,
    ...useNextChild(next),
  });
  // Cards that replace a skeleton fade in; a row that had its cards at once (kept pages) shows them at once. Both sit
  // in the same wrapper, so the rail has the same size either way.
  const [skeletal] = useState(!items);
  const shown = ready ? items.slice(0, limit) : [];
  const cards = ready ? (
    <ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      scrollEventThrottle={64}
      contentContainerStyle={[
        shape === 'card' ? st.railLarge : st.rail,
        { paddingLeft: inset, paddingRight: inset + room },
      ]}
      onScroll={(e) => {
        noteScroll();
        rail.current.x = e.nativeEvent.contentOffset.x;
        if (pointer) measureEnds();
        const pos = Math.max(0, Math.floor(e.nativeEvent.contentOffset.x / step));
        if (pos !== first) at(pos);
      }}
      onLayout={(e) => {
        rail.current.width = e.nativeEvent.layout.width;
        measureEnds();
      }}
      onContentSizeChange={(w) => {
        rail.current.content = w;
        measureEnds();
      }}
    >
      {/* Keyed by position: a cell keeps the focus key it registered. */}
      {shown.map((item, pos) => (
        <Card
          key={pos}
          item={item}
          shape={shape}
          pos={pos}
          focusKey={`${focusPrefix}-${pos}`}
          images={images && pos >= first - 1 && pos <= first + visible + 2}
          onFocusCard={onFocusCard}
          onPressCard={onPressCard}
          opens={opens}
          logo={p.logo?.id === item.id ? (p.logo.uri ?? null) : undefined}
          trailer={p.trailer?.id === item.id ? p.trailer.ids : undefined}
          onLongPressCard={onLongPressCard}
          onHoverCard={onHoverCard}
        />
      ))}
      {items.length > shown.length ? (
        <View style={{ width: (items.length - shown.length + (viewAll ? 1 : 0)) * step }} />
      ) : viewAll ? (
        <ViewAll
          u={u}
          shape={shape}
          pos={count}
          focusKey={`${focusPrefix}-${count}`}
          label={viewAll.label}
          onFocusCard={onFocusCard}
          onPress={onViewAll}
        />
      ) : null}
    </ScrollView>
  ) : null;
  return (
    <FocusContext.Provider value={focusKey}>
      <View ref={ref} style={{ height: rowHeight(u, shape) }} testID={`row-${id}`}>
        <View style={[st.head, { paddingLeft: inset }]}>
          <Text
            variant="heading"
            numberOfLines={1}
            accessibilityRole="header"
            tone={u.tv && p.active === false ? 'ash' : 'bone'}
            style={shape === 'card' ? font('500') : undefined}
          >
            {title}
          </Text>
        </View>
        {cards ? (
          <Rise u={u} on={skeletal}>
            {cards}
          </Rise>
        ) : mounted && !items ? (
          <Skeleton u={u} id={id} shape={shape} count={Math.min(visible, 10)} inset={inset} />
        ) : null}
        {cards && pointer && !(ends.start && ends.end) ? (
          <RowArrows
            u={u}
            top={headH(u) + railPad(u, shape === 'card' ? shape : undefined) + artSize(u, shape).height / 2}
            inset={inset}
            ends={ends}
            onPage={page}
          />
        ) : null}
        {shape === 'card' && p.footer ? (
          <View style={{ height: footerHeight(u), paddingLeft: inset, paddingRight: u.gutter }}>{p.footer}</View>
        ) : null}
      </View>
    </FocusContext.Provider>
  );
});
