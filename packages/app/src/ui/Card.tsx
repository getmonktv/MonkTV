// Cards: a 2:3 poster (optionally ranked) and a 16:9 wide card with a caption and progress. No shadows; radius 6.
import { memo, useCallback, useMemo, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { Gradient } from '../platform';
import { Chip } from './Chip';
import { Img } from './Image';
import { MotionView, useLift } from './motion';
import { Progress } from './Progress';
import { Pressable, Ring, usePress } from './press';
import { color, media, motion, scrim, themed, useUi, veil, type Ui } from './theme';
import { Text } from './Text';

export type CardShape = 'poster' | 'top10' | 'wide';

/** What a card shows. Keep the object identity stable: cards are memoized on it. */
export interface CardItem {
  /** Unique in its row. */
  id: string;
  title: string;
  image?: string;
  /** Second caption line of a wide card ("S2 E5", a programme). */
  sub?: string;
  /** 0..1 */
  progress?: number;
  /** A logo on stone instead of art (channels). */
  logo?: boolean;
  /** An ember pill on the art, e.g. the localized "Live". */
  badge?: string;
  /** A wide card's title logo, drawn bottom-left over the art instead of the caption's title line. Not in Light: most
   *  title logos are white. */
  mark?: string;
}

const styles = themed((u) => {
  const pad = u.stacked ? 8 : u.px(14);
  return {
    art: {
      borderRadius: u.radius.poster,
      backgroundColor: color.stone,
      overflow: 'hidden' as const,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
    },
    fallback: { position: 'absolute' as const, left: pad, right: pad, textAlign: 'center' as const },
    track: { position: 'absolute' as const, left: pad, right: pad, bottom: pad },
    caption: { marginTop: u.stacked ? 6 : u.px(12) },
    live: { position: 'absolute' as const, top: pad, left: pad },
    mark: {
      position: 'absolute' as const,
      left: pad,
      bottom: pad,
      width: u.wide.width * 0.6,
      height: u.wide.height * 0.4,
    },
    markScrim: { position: 'absolute' as const, left: 0, right: 0, bottom: 0, height: u.wide.height * 0.6 },
    rank: {
      width: u.rank,
      alignItems: 'flex-end' as const,
      justifyContent: 'flex-end' as const,
      marginRight: -u.rank * 0.14,
    },
  };
});

/** Width of one card (with its rank area) and the height of the whole cell (caption included). */
export function cardSize(u: Ui, shape: CardShape): { width: number; height: number } {
  if (shape === 'wide')
    return {
      width: u.wide.width,
      height: u.wide.height + (u.stacked ? 6 : u.px(12)) + (u.type.caption.lineHeight as number) * 2,
    };
  if (shape === 'top10') return { width: u.poster.width + u.rank * 0.86, height: u.poster.height };
  return u.poster;
}

export interface CardProps {
  item: CardItem;
  shape: CardShape;
  pos: number;
  focusKey: string;
  /** Inside the row's image window. */
  images: boolean;
  onFocusCard(pos: number): void;
  onPressCard(pos: number): void;
  /** A held touch or OK: the card's actions. */
  onLongPressCard?(pos: number): void;
  onHoverCard?(pos: number): void;
}

export const Card = memo(function Card({
  item,
  shape,
  pos,
  focusKey,
  images,
  onFocusCard,
  onPressCard,
  onLongPressCard,
  onHoverCard,
}: CardProps): ReactElement {
  const u = useUi();
  const st = styles(u);
  const onFocus = useCallback(() => onFocusCard(pos), [onFocusCard, pos]);
  const onPress = useCallback(() => onPressCard(pos), [onPressCard, pos]);
  const onLongPress = useMemo(() => (onLongPressCard ? () => onLongPressCard(pos) : undefined), [onLongPressCard, pos]);
  const { ref, focused, pressed, onPressIn, onPressOut, press, longPress } = usePress({
    focusKey,
    onFocus,
    onPress,
    ...(onLongPress ? { onLongPress } : {}),
  });
  const moved = useLift(u, focused, pressed, true);
  const size = shape === 'wide' ? u.wide : u.poster;
  const mark = shape === 'wide' && color.dark ? item.mark : undefined;
  // The caption keeps the title until the logo has painted: a logo that fails or is slow leaves the name, as in Logo.
  const [marked, setMarked] = useState<string | undefined>();
  const markOn = !!mark && marked === mark;
  const art = (
    // A channel logo sits on the media palette's stone: logos are mostly white.
    <View style={[st.art, size, item.logo ? { backgroundColor: media.stone } : null]}>
      {item.logo ? null : (
        <Text variant="caption" tone="ash" numberOfLines={4} style={st.fallback}>
          {item.title}
        </Text>
      )}
      <Img
        uri={item.image}
        ready={images}
        fit={item.logo ? 'contain' : 'cover'}
        width={item.logo ? size.width * 0.6 : size.width}
        height={item.logo ? size.height * 0.6 : size.height}
      />
      {item.logo && !item.image ? (
        <Text variant="heading" numberOfLines={2} style={[st.fallback, { color: media.bone }]}>
          {item.title}
        </Text>
      ) : null}
      {mark ? (
        <>
          <Gradient colors={[scrim(0.75), scrim(0)]} direction="up" style={st.markScrim} />
          <View style={st.mark}>
            <Img
              uri={mark}
              ready={images}
              width={st.mark.width}
              height={st.mark.height}
              fit="contain"
              position="bottom left"
              onLoad={() => setMarked(mark)}
            />
          </View>
        </>
      ) : null}
      {item.badge ? <Chip label={item.badge} tone="ember" style={st.live} /> : null}
      {item.progress ? (
        <View style={st.track}>
          <Progress value={item.progress} onArt />
        </View>
      ) : null}
    </View>
  );
  return (
    <Pressable
      ref={ref}
      onPress={press}
      {...(longPress ? { onLongPress: longPress, delayLongPress: motion.longPressMs } : {})}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      ripple="bounded"
      onHoverIn={onHoverCard ? () => onHoverCard(pos) : undefined}
      accessibilityRole="button"
      accessibilityLabel={item.title}
      testID={`card-${focusKey}`}
      style={[
        { width: cardSize(u, shape).width, marginRight: u.gap },
        shape === 'top10' ? { flexDirection: 'row', alignItems: 'flex-end' } : null,
      ]}
    >
      {shape === 'top10' ? (
        <View style={st.rank}>
          <Text
            style={{
              fontSize: u.poster.height * 0.5,
              lineHeight: u.poster.height * 0.5,
              fontWeight: '800',
              color: focused ? color.bone : veil(0.22),
              fontFamily: u.type.display.fontFamily,
              letterSpacing: -u.rank * 0.08,
            }}
          >
            {pos + 1}
          </Text>
        </View>
      ) : null}
      <MotionView style={moved as object}>
        {/* The ring sits outside the art, which clips its image. */}
        <View style={size}>
          {art}
          <Ring u={u} radius={u.radius.poster} on={focused} />
        </View>
        {shape === 'wide' ? (
          <View style={st.caption}>
            {markOn ? null : (
              <Text variant="caption" tone={focused ? 'bone' : 'ash'} numberOfLines={1}>
                {item.title}
              </Text>
            )}
            {item.sub ? (
              <Text variant="caption" tone="ash" numberOfLines={1}>
                {item.sub}
              </Text>
            ) : null}
          </View>
        ) : null}
      </MotionView>
    </Pressable>
  );
});
