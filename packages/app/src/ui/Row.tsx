// A horizontal row with a fixed height from the first paint (skeletons, then cards). It mounts cards only up to a limit
// that only grows, shows images only around the visible cards, and scrolls without animation once per focus move.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import { FocusContext, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { platform } from '../platform';
import { Card, cardSize, type CardItem, type CardShape } from './Card';
import { atRest } from './keyRest';
import { useNextChild } from './press';
import { color, themed, useUi, type Ui } from './theme';
import { Text } from './Text';

const headH = (u: Ui): number => (u.type.heading.lineHeight as number) + (u.stacked ? 6 : u.px(10));
/** Room for the ring and the lift: a horizontal scroll view clips its content. */
const railPad = (u: Ui): number => (u.stacked ? 8 : u.ring + u.ringGap + u.lift + u.px(4));
/** Fixed height of a row, with or without its cards. */
export const rowHeight = (u: Ui, shape: CardShape): number =>
  headH(u) + railPad(u) * 2 + cardSize(u, shape).height + (u.stacked ? 10 : u.px(16));

const styles = themed((u) => ({
  head: { height: headH(u), justifyContent: 'flex-end' as const },
  rail: { paddingTop: railPad(u), paddingBottom: railPad(u) },
  skeleton: { flexDirection: 'row' as const, overflow: 'hidden' as const },
}));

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
  /** Left padding of the heading and the first card. */
  inset: number;
  /** Mount at least this many cards (a restored focus further right). */
  minMount?: number;
  onFocusItem(rowId: string, pos: number): void;
  onPressItem(rowId: string, pos: number): void;
  onHoverItem?(rowId: string, pos: number): void;
  /** Called when the focus is a few cards from the end. */
  onEndReached?(rowId: string): void;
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
    onHoverItem,
    onEndReached,
  } = p;
  const u = useUi();
  const st = styles(u);
  const card = cardSize(u, shape);
  const step = card.width + u.gap;
  const visible = Math.max(1, Math.ceil((u.width - inset) / step));
  const scroll = useRef<ScrollViewInstance>(null);
  const [first, setFirst] = useState(0);
  const [limit, setLimit] = useState(() => Math.max(visible + 3, (p.minMount ?? 0) + 3));
  const later = useRef<() => void>(() => undefined);
  const lastPos = useRef(-1);
  useEffect(() => () => later.current(), []);
  // Touch: the image window follows the swipe at once. Keys: at the next rest, so a held Right re-renders no card.
  const at = useCallback(
    (pos: number) => {
      setLimit((l) => Math.max(l, pos + visible + 3));
      later.current();
      later.current = atRest(() => setFirst(pos));
    },
    [visible],
  );
  const count = items ? items.length : 0;
  const onFocusCard = useCallback(
    (pos: number) => {
      if (pos !== lastPos.current) {
        lastPos.current = pos;
        scroll.current?.scrollTo({ x: pos * step, animated: false });
      }
      at(pos);
      if (onEndReached && pos >= count - visible) onEndReached(id);
      onFocusItem(id, pos);
    },
    [at, id, onFocusItem, onEndReached, step, count, visible],
  );
  const onPressCard = useCallback((pos: number) => onPressItem(id, pos), [id, onPressItem]);
  const onHoverCard = useMemo(
    () => (onHoverItem ? (pos: number) => onHoverItem(id, pos) : undefined),
    [id, onHoverItem],
  );
  const ready = mounted && !!items && items.length > 0;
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
  // Left and Right go to the neighbour by position (it is mounted: the limit runs ahead of the focus), never by a
  // geometry search over every card; Up and Down leave the row. A row entered for the first time starts at its first card.
  const next = useCallback(
    (dir: string, from: string) => {
      const to = Number(from.slice(focusPrefix.length + 1)) + (dir === 'left' ? -1 : dir === 'right' ? 1 : NaN);
      return to >= 0 && to < count ? `${focusPrefix}-${to}` : undefined;
    },
    [focusPrefix, count],
  );
  const { ref, focusKey } = useFocusable({
    focusKey: `row-${id}`,
    focusable: ready,
    saveLastFocusedChild: true,
    preferredChildFocusKey: `${focusPrefix}-0`,
    ...useNextChild(next),
  });
  const skeletons = useMemo(() => Array.from({ length: Math.min(visible, 10) }, (_, k) => k), [visible]);
  const shown = ready ? items.slice(0, limit) : [];
  const artH = shape === 'wide' ? u.wide.height : u.poster.height;
  return (
    <FocusContext.Provider value={focusKey}>
      <View ref={ref} style={{ height: rowHeight(u, shape) }} testID={`row-${id}`}>
        <View style={[st.head, { paddingLeft: inset }]}>
          <Text variant="heading" numberOfLines={1} accessibilityRole="header">
            {title}
          </Text>
        </View>
        {ready ? (
          <ScrollView
            ref={scroll}
            horizontal
            showsHorizontalScrollIndicator={false}
            scrollEventThrottle={64}
            contentContainerStyle={[st.rail, { paddingLeft: inset, paddingRight: inset }]}
            onScroll={(e) => {
              const pos = Math.max(0, Math.floor(e.nativeEvent.contentOffset.x / step));
              if (pos !== first) at(pos);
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
                {...(onHoverCard ? { onHoverCard } : {})}
              />
            ))}
            {items.length > shown.length ? <View style={{ width: (items.length - shown.length) * step }} /> : null}
          </ScrollView>
        ) : mounted && !items ? (
          <View style={[st.rail, st.skeleton, { paddingLeft: inset }]}>
            {skeletons.map((k) => (
              <View
                key={k}
                style={{
                  width: card.width,
                  height: artH,
                  marginRight: u.gap,
                  borderRadius: u.radius.poster,
                  backgroundColor: color.stone,
                  flexShrink: 0,
                }}
              />
            ))}
          </View>
        ) : null}
      </View>
    </FocusContext.Provider>
  );
});
