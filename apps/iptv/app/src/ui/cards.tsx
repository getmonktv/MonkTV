// Cards and horizontal rows of design A. A row keeps its height from the first paint (skeletons, then cards), mounts cards
// only near the viewport and shows images only around the visible cards, so a page stays under 80 cells and 60 images.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { FocusContext, useFocusable } from '../focus';
import { useServices } from '../services';
import { focusScale, usePress } from './press';
import { ART_GRADIENT, color, motion, ratingText, themed, useUi, type Ui } from './theme';
import { Pressable } from './Pressable';

export type CardShape = 'wide' | 'poster' | 'channel';

/** What a card shows; keep the object identity stable, cards are memoized on it. */
export interface CardItem {
  /** Unique in its row. */
  id: string;
  title: string;
  sub?: string;
  /** Second line of a channel card. */
  sub2?: string;
  rating?: number;
  /** Art in the card's own shape (a wide card: landscape only). */
  image?: string;
  /** Wide card without landscape art: the poster, whole, beside the title. */
  poster?: string;
  /** Chip on the art ("S2 E5"). */
  badge?: string;
  /** "In your library". */
  mark?: string;
  warning?: { text: string; testID: string };
  /** 0..1 */
  progress?: number;
  testID?: string;
  /** testID of the pressable (default: `testID`, then on the pressable only). */
  pressID?: string;
  open(): void;
}

const styles = themed((u) => {
  const pad = u.stacked ? 8 : u.px(12);
  return StyleSheet.create({
    art: { borderRadius: u.radius.card, backgroundColor: color.s2, backgroundImage: ART_GRADIENT, overflow: 'hidden' },
    fill: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 },
    fallback: { alignItems: 'center', justifyContent: 'center', padding: pad },
    fallbackText: { ...u.type.title, color: color.text2, textAlign: 'center' },
    split: { flexDirection: 'row', alignItems: 'center' },
    splitText: { flex: 1, padding: pad * 1.5 },
    chip: { ...u.type.label, position: 'absolute', top: pad, right: pad, paddingHorizontal: pad * 0.8, paddingVertical: pad * 0.4, borderRadius: u.radius.chip, backgroundColor: color.chipOnArt, color: color.text, overflow: 'hidden' },
    mark: { ...u.type.label, position: 'absolute', left: 0, right: 0, bottom: 0, paddingVertical: pad * 0.5, backgroundColor: color.chipOnArt, color: color.text, textAlign: 'center' },
    warn: { ...u.type.label, position: 'absolute', left: 0, right: 0, bottom: 0, padding: pad * 0.5, backgroundColor: color.chipOnArt, color: color.warn, textAlign: 'center' },
    track: { position: 'absolute', left: pad, right: pad, bottom: pad, height: Math.max(3, u.px(6)), borderRadius: 3, backgroundColor: 'rgba(0,0,0,.6)' },
    bar: { height: Math.max(3, u.px(6)), borderRadius: 3, backgroundColor: color.accent },
    title: { ...u.type.title, color: color.text2, marginTop: u.stacked ? 8 : u.px(16) },
    titleFocused: { color: color.text },
    sub: { ...u.type.meta, color: color.text3 },
    star: { color: color.gold },
    channel: { flexDirection: 'row', alignItems: 'center', padding: pad * 1.4, borderRadius: u.radius.card, backgroundColor: color.s2 },
    logo: { width: u.stacked ? 56 : u.px(112), height: u.stacked ? 36 : u.px(63), marginRight: pad * 1.4 },
    h2: { ...u.type.h2, color: color.text, paddingHorizontal: u.gutter, height: headH(u) },
    // A mouse without a horizontal wheel needs the scrollbar.
    scroller: { scrollbarWidth: 'thin', scrollbarColor: `${color.s3} transparent` },
    // Room for the ring and the focus scale: a horizontal scroll view clips its content.
    rail: { paddingLeft: u.gutter, paddingRight: u.gutter, paddingTop: railPad(u), paddingBottom: railPad(u) },
  });
});

const headH = (u: Ui): number => u.type.h2.lineHeight;
const railPad = (u: Ui): number => (u.stacked ? 8 : u.px(18));
const cardH = (u: Ui, shape: CardShape): number =>
  u[shape].height + (shape === 'channel' ? 0 : (u.stacked ? 8 : u.px(16)) + u.type.title.lineHeight + u.type.meta.lineHeight);
/** Fixed height of a row, with or without its cards. */
export const rowHeight = (u: Ui, shape: CardShape): number => headH(u) + railPad(u) * 2 + cardH(u, shape) + (u.stacked ? 8 : u.px(14)) + (u.deviceClass === 'desktop' && !u.stacked ? 10 : 0);

function Art({ item, shape, u, armed }: { item: CardItem; shape: CardShape; u: Ui; armed: boolean }): ReactElement {
  const st = styles(u);
  const size = u[shape];
  const uri = armed ? item.image ?? item.poster : undefined;
  const [broken, setBroken] = useState<string | undefined>();
  const ok = uri !== undefined && uri !== broken;
  const onError = (): void => setBroken(uri);
  const id = item.pressID ?? item.testID;
  if (ok && !item.image) {
    const w = Math.round(size.height * 2 / 3);
    return (
      <View style={[st.fill, st.split]}>
        <Image source={{ uri, width: w, height: size.height }} style={{ width: w, height: size.height }} resizeMode="cover" onError={onError} />
        <View style={st.splitText}><Text style={[st.fallbackText, { textAlign: 'left' }]} numberOfLines={3}>{item.title}</Text></View>
      </View>
    );
  }
  return ok
    ? <Image source={{ uri, width: size.width, height: size.height }} style={st.fill} resizeMode="cover" onError={onError} dataSet={{ uri }} testID={id ? `${id}-img` : undefined} />
    : <View style={[st.fill, st.fallback]}><Text style={st.fallbackText} numberOfLines={3}>{item.title}</Text></View>;
}

export interface CardProps {
  item: CardItem; shape: CardShape; pos: number; focusKey: string; armed: boolean;
  onFocusCard(pos: number): void;
  onHoverCard(pos: number | undefined): void;
}
export const Card = memo(function Card({ item, shape, pos, focusKey, armed, onFocusCard, onHoverCard }: CardProps): ReactElement {
  const { target, locale } = useServices();
  const u = useUi(target.deviceClass);
  const st = styles(u);
  const onFocus = useCallback(() => onFocusCard(pos), [onFocusCard, pos]);
  const { ref, focused, hovered, hoverIn, hoverOut } = usePress({ onPress: item.open, focusKey, onFocus });
  const size = u[shape];
  const ring = focused ? { boxShadow: u.ring } : hovered ? { boxShadow: u.hoverRing } : null;
  const body = (
    <Pressable ref={ref} testID={item.pressID ?? item.testID} accessibilityRole="button" accessibilityLabel={item.title} onPress={item.open}
      onHoverIn={() => { hoverIn(); onHoverCard(pos); }} onHoverOut={() => { hoverOut(); onHoverCard(undefined); }}
      // `data-focus`, as the poster grid (norigin owns `data-focused`).
      dataSet={{ pos, focus: focused ? 1 : 0 }} style={[{ width: size.width }, focusScale(u, focused)]}>
      {shape === 'channel'
        ? <View style={[st.channel, size, ring, hovered ? { backgroundColor: color.s3 } : null]}>
            {item.image && armed ? <Image source={{ uri: item.image }} style={st.logo} resizeMode="contain" /> : null}
            <View style={{ flex: 1 }}>
              <Text style={[st.title, st.titleFocused, { marginTop: 0 }]} numberOfLines={1}>{item.title}</Text>
              {item.sub ? <Text style={st.sub} numberOfLines={1}>{item.sub}</Text> : null}
              {item.sub2 ? <Text style={st.sub} numberOfLines={1}>{item.sub2}</Text> : null}
            </View>
          </View>
        : <>
            <View style={[st.art, size, ring]}>
              <Art item={item} shape={shape} u={u} armed={armed} />
              {item.badge ? <Text style={st.chip}>{item.badge}</Text> : null}
              {item.warning ? <Text style={st.warn} testID={item.warning.testID}>{item.warning.text}</Text>
                : item.mark ? <Text style={st.mark} numberOfLines={1}>{item.mark}</Text> : null}
              {item.progress ? <View style={st.track}><View style={[st.bar, { width: `${Math.round(item.progress * 100)}%` }]} /></View> : null}
            </View>
            <Text style={[st.title, focused ? st.titleFocused : null]} numberOfLines={1}>{item.title}</Text>
            {item.sub || item.rating
              ? <Text style={st.sub} numberOfLines={1}>{item.sub ?? ''}{item.rating ? <>{item.sub ? ' · ' : ''}<Text style={st.star}>★</Text>{` ${ratingText(item.rating, locale)}`}</> : null}</Text>
              : null}
          </>}
    </Pressable>
  );
  return item.pressID && item.testID ? <View testID={item.testID} style={{ marginRight: u.gap }}>{body}</View> : <View style={{ marginRight: u.gap }}>{body}</View>;
});

export interface RowProps {
  /** Stable id: its focus key is `row-<id>`, its cards' are `<focusPrefix>-<pos>`. */
  id: string;
  focusPrefix: string;
  title: string;
  shape: CardShape;
  /** Undefined while the row's content loads: static skeletons in the same space. */
  items: readonly CardItem[] | undefined;
  /** Near the viewport: cards are mounted (and focusable). */
  mounted: boolean;
  /** Focus has rested: images may load. */
  images: boolean;
  testID?: string;
  onFocusItem(rowId: string, item: CardItem): void;
  /** Mouse over a card (undefined: it left). */
  onHoverItem(item: CardItem | undefined): void;
}
export const Row = memo(function Row({ id, focusPrefix, title, shape, items, mounted, images, testID, onFocusItem, onHoverItem }: RowProps): ReactElement {
  const u = useUi(useServices().target.deviceClass);
  const st = styles(u);
  const step = u[shape].width + u.gap;
  const visible = Math.ceil((u.width - u.gutter) / step);
  const scroll = useRef<ScrollView>(null);
  const [first, setFirst] = useState(0);
  // Cards mounted so far: a few past the visible ones, so the remote always has the next card.
  const [limit, setLimit] = useState(visible + 3);
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => { if (rest.current !== undefined) clearTimeout(rest.current); }, []);
  const at = useCallback((pos: number) => {
    setLimit((l) => Math.max(l, pos + visible + 3));
    if (rest.current !== undefined) clearTimeout(rest.current);
    rest.current = setTimeout(() => { rest.current = undefined; setFirst(pos); }, motion.imageRestMs);
  }, [visible]);
  const latest = useRef(items);
  latest.current = items;
  const onFocusCard = useCallback((pos: number) => {
    scroll.current?.scrollTo({ x: pos * step, animated: false });
    at(pos);
    const item = latest.current?.[pos];
    if (item) onFocusItem(id, item);
  }, [at, id, onFocusItem, step]);
  const onHoverCard = useCallback((pos: number | undefined) => onHoverItem(pos === undefined ? undefined : latest.current?.[pos]), [onHoverItem]);
  const ready = mounted && !!items && items.length > 0;
  const { ref, focusKey } = useFocusable({ focusKey: `row-${id}`, focusable: ready, saveLastFocusedChild: true });
  const skeletons = useMemo(() => Array.from({ length: Math.min(visible, 8) }, (_, k) => k), [visible]);
  const shown = ready ? items.slice(0, limit) : [];
  return (
    <FocusContext.Provider value={focusKey}>
      <View ref={ref as never} style={{ height: rowHeight(u, shape) }} testID={testID} dataSet={{ row: id }}>
        <Text style={st.h2} accessibilityRole="header" numberOfLines={1}>{title}</Text>
        {ready
          ? <ScrollView ref={scroll} horizontal showsHorizontalScrollIndicator={u.deviceClass === 'desktop'} style={st.scroller} contentContainerStyle={st.rail} scrollEventThrottle={64}
              onScroll={(e) => { const pos = Math.max(0, Math.floor(e.nativeEvent.contentOffset.x / step)); if (pos !== first) at(pos); }}>
              {/* Keyed by position, as the poster grid: a cell keeps the focus key it registered. */}
              {shown.map((item, pos) => (
                <Card key={pos} item={item} shape={shape} pos={pos} focusKey={`${focusPrefix}-${pos}`}
                  armed={images && pos >= first - 1 && pos <= first + visible + 1} onFocusCard={onFocusCard} onHoverCard={onHoverCard} />
              ))}
              {items.length > shown.length ? <View style={{ width: (items.length - shown.length) * step }} /> : null}
            </ScrollView>
          : mounted && !items
            ? <View style={[st.rail, { flexDirection: 'row', overflow: 'hidden' }]} testID={testID ? `${testID}-skeleton` : undefined}>
                {skeletons.map((k) => <View key={k} style={[u[shape], { flexShrink: 0, marginRight: u.gap, borderRadius: u.radius.card, backgroundColor: color.s2 }]} />)}
              </View>
            : null}
      </View>
    </FocusContext.Provider>
  );
});
