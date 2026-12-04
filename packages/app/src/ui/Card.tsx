// Cards: a 2:3 poster (optionally ranked) and a 16:9 wide card with a caption and progress. No shadows: large radii and
// a hairline edge; the focus grows the card with the accent ring. On
// a TV a poster that keeps the focus until the keys rest opens into a 16:9 card of the same height: the backdrop, the
// title's logo (else its name) and a short synopsis. Its width changes at once (no layout is animated); only the
// opened art fades in, and never while a key is held, since it waits for the rest.
import { memo, useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { Gradient } from '../platform';
import { Chip } from './Chip';
import { Img } from './Image';
import { atRest } from './keyRest';
import { Logo } from './Logo';
import { MotionView, useFrom, useLift } from './motion';
import { Progress } from './Progress';
import { Pressable, Ring, usePress } from './press';
import { OnMedia, color, media, motion, scrim, themed, useUi, veil, type Ui } from './theme';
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
  /** The 16:9 art a poster shows once opened (TV). */
  backdrop?: string;
  /** A short synopsis, shown once opened. */
  about?: string;
}

const styles = themed((u) => {
  const pad = u.stacked ? 8 : u.px(14);
  return {
    art: {
      borderRadius: u.radius.poster,
      backgroundColor: color.stone,
      borderWidth: 1,
      borderColor: color.hairline,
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
    opened: { position: 'absolute' as const, left: 0, top: 0, right: 0, bottom: 0 },
    openScrim: { position: 'absolute' as const, left: 0, right: 0, bottom: 0, height: u.poster.height * 0.8 },
    openText: { position: 'absolute' as const, left: pad, bottom: pad, width: openSize(u).width * 0.62 },
    about: { marginTop: u.px(8) },
    rank: {
      width: u.rank,
      alignItems: 'flex-end' as const,
      justifyContent: 'flex-end' as const,
      marginRight: -u.rank * 0.14,
    },
  };
});

/** The art of an opened poster: 16:9 at the poster's height. */
export const openSize = (u: Ui): { width: number; height: number } => ({
  width: Math.round((u.poster.height * 16) / 9),
  height: u.poster.height,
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
  /** A poster may open when focused at rest (TV rows). */
  opens?: boolean;
  /** The title's logo for the opened card, once known. */
  logo?: string | undefined;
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
  opens,
  logo,
}: CardProps): ReactElement {
  const u = useUi();
  const st = styles(u);
  const onFocus = useCallback(() => onFocusCard(pos), [onFocusCard, pos]);
  const onPress = useCallback(() => onPressCard(pos), [onPressCard, pos]);
  const onLongPress = useMemo(() => (onLongPressCard ? () => onLongPressCard(pos) : undefined), [onLongPressCard, pos]);
  const { ref, focused, pressed, onPressIn, onPressOut, press } = usePress({
    focusKey,
    onFocus,
    onPress,
    ...(onLongPress ? { onLongPress } : {}),
  });
  const moved = useLift(u, focused, pressed, true);
  // Opens once the keys rest on it (a held key opens nothing), closes with the focus.
  const [rested, setRested] = useState(false);
  const canOpen = !!opens && shape !== 'wide' && focused;
  useEffect(() => {
    if (!canOpen) {
      setRested(false);
      return undefined;
    }
    return atRest(() => setRested(true));
  }, [canOpen]);
  const open = canOpen && rested;
  const size = shape === 'wide' ? u.wide : open ? openSize(u) : u.poster;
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
      {open ? <Opened u={u} item={item} logo={logo} images={images} testID={`open-${focusKey}`} /> : null}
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
      {...(onLongPress ? { onLongPress, delayLongPress: motion.longPressMs } : {})}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      ripple="bounded"
      onHoverIn={onHoverCard ? () => onHoverCard(pos) : undefined}
      accessibilityRole="button"
      accessibilityLabel={item.title}
      testID={`card-${focusKey}`}
      style={[
        { width: cardSize(u, shape).width + (open ? openSize(u).width - u.poster.width : 0), marginRight: u.gap },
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
              color: focused ? color.accent : veil(0.22),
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

/** An opened poster's art: the backdrop, a scrim, the logo (else the name) and the synopsis, fading in once. */
function Opened({
  u,
  item,
  logo,
  images,
  testID,
}: {
  u: Ui;
  item: CardItem;
  logo: string | undefined;
  images: boolean;
  testID: string;
}): ReactElement {
  const st = styles(u);
  const size = openSize(u);
  const enter = useFrom({ opacity: 0 }, motion.openMs);
  const w = st.openText.width;
  return (
    <MotionView style={[st.opened, { backgroundColor: media.stone }, enter as object]} testID={testID}>
      <Img uri={item.backdrop ?? item.image} ready={images} width={size.width} height={size.height} />
      <Gradient colors={[scrim(0.85, media), scrim(0, media)]} direction="up" style={st.openScrim} />
      <OnMedia.Provider value={true}>
        <View style={st.openText}>
          <Logo uri={logo} width={w} height={size.height * 0.28} logoWidth={w * 0.8}>
            <Text variant="heading" numberOfLines={2}>
              {item.title}
            </Text>
          </Logo>
          {item.about ? (
            <Text variant="caption" numberOfLines={3} style={st.about}>
              {item.about}
            </Text>
          ) : null}
        </View>
      </OnMedia.Provider>
    </MotionView>
  );
}
