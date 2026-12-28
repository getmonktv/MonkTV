// Cards: a 2:3 poster (optionally ranked), a 16:9 wide card with a caption and progress, and the Cards layout's large
// 2:3 poster. No shadows: large radii and a hairline edge; the focus grows the card with the accent ring. On a TV a
// poster that keeps the focus until the keys rest opens into a 16:9 card of the same height: the backdrop, the title's
// logo (else its name) and a short synopsis; a large poster that keeps it CARD_OPEN_MS opens into a 16:9 card of its
// height with the backdrop and the logo (else the name) at its bottom left (pushing the cards after it), and
// CARD_TRAILER_MS after the focus came plays its trailer inside, muted and cropped, until it ends or the focus leaves.
// Its width changes at once (no layout is animated); only the opened art fades in, and never while a key is held,
// since it waits for the rest.
import { memo, useEffect, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { cardArt, type Title } from '@monktv/catalog';
import { Trailer } from '@monktv/player';
import { useLang } from '../i18n';
import { Fade } from './HeroArt';
import { Chip } from './Chip';
import { Img } from './Image';
import { atRest } from './keyRest';
import { Logo } from './Logo';
import { MotionView, useFrom, useLift } from './motion';
import { Poster, TitleNote, Watched } from './Poster';
import { Progress } from './Progress';
import { CardFocus, Pressable, SINKS, usePress } from './press';
import { font, tabular, OnMedia, color, media, motion, themed, useUi, type Ui } from './theme';
import { SealNumber } from './SealNumber';
import { Crest } from './Crest';
import { Text } from './Text';

export type CardShape = 'poster' | 'top10' | 'wide' | 'card';

/** A large card opens after the focus rested on it this long (the keys rest at 120 ms: a held key opens nothing). */
const CARD_OPEN_MS = 500;
/** Its trailer starts this long after the focus came. */
const CARD_TRAILER_MS = 1000;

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
  /** What a logo card without an image shows (a channel's initials, "AU"); else its title. */
  mono?: string;
  /** Big text on stone instead of art, a small line under it (a game: its score and minute, or its start), its sides'
   *  crests either side. */
  face?: { big: string; small?: string; home?: string; away?: string };
  /** A stamp on the art, e.g. the localized "Live". */
  badge?: string;
  /** A wide card's title logo, drawn bottom-left over the art instead of the caption's title line. Not in Light: most
   *  title logos are white. */
  mark?: string;
  /** The 16:9 art a poster shows once opened (TV). */
  backdrop?: string;
  /** A short synopsis, shown once opened. */
  about?: string;
  /** Watched (a film the user saw): a tick on the art. */
  watched?: boolean;
  /** The catalog title it shows: its note on the art (a release to come, no source has it; TitleNote). */
  of?: Title;
}

const styles = themed((u) => {
  const pad = u.size(8, 14);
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
    caption: { marginTop: u.size(6, 12) },
    live: { position: 'absolute' as const, top: pad, left: pad },
    mark: {
      position: 'absolute' as const,
      left: pad,
      bottom: pad,
      width: u.wide.width * 0.6,
      height: u.wide.height * 0.4,
    },
    // Clear of the progress line, which has the same corner.
    markOver: { bottom: pad * 2 },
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
    // The rank's visible part is 0.86 of it (the poster covers the rest): the seal sits in it with a small gap.
    seal: {
      position: 'absolute' as const,
      right: Math.round(u.rank * 0.14) + u.size(4, 8),
      bottom: Math.round(u.poster.height * 0.05),
      width: Math.round(u.rank * 0.86) - u.size(6, 12),
    },
  };
});

/** A large poster at rest (Cards layout). */
const largeSize = (u: Ui): { width: number; height: number } => {
  // A phone: two and a bit per screen, so the next one shows and invites the swipe; a tablet shows more of them.
  if (u.stacked) {
    const width = Math.round(Math.min(u.width * 0.42, 210));
    return { width, height: Math.round(width * 1.5) };
  }
  return { width: u.px(272), height: u.px(408) };
};
/** The art of an opened poster: 16:9 at the poster's height (a large one's too). */
export const openSize = (u: Ui, shape: CardShape = 'poster'): { width: number; height: number } => {
  const h = shape === 'card' ? largeSize(u).height : u.poster.height;
  return { width: Math.round((h * 16) / 9), height: h };
};

/** A card's art at rest. */
export const artSize = (u: Ui, shape: CardShape): { width: number; height: number } =>
  shape === 'wide' ? u.wide : shape === 'card' ? largeSize(u) : u.poster;

/** A wide card's caption under its art: its gap and two caption lines. */
const wideCaption = (u: Ui): number => u.size(6, 12) + (u.type.caption.lineHeight as number) * 2;

/** Width of one card (with its rank area) and the height of the whole cell (caption included). */
export function cardSize(u: Ui, shape: CardShape): { width: number; height: number } {
  if (shape === 'card') return largeSize(u);
  if (shape === 'wide') return { width: u.wide.width, height: u.wide.height + wideCaption(u) };
  if (shape === 'top10') return { width: u.poster.width + u.rank * 0.86, height: u.poster.height };
  return u.poster;
}

interface CardProps {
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
  /** The title's logo for the opened card; null: it has none; undefined: not known yet. */
  logo?: string | null | undefined;
  /** A large card's trailer (YouTube ids), once known and while one may play: it plays inside once opened. */
  trailer?: readonly string[] | undefined;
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
  trailer,
}: CardProps): ReactElement {
  const u = useUi();
  const st = styles(u);
  const onLongPress = onLongPressCard ? () => onLongPressCard(pos) : undefined;
  const { ref, focused, pressed, onPressIn, onPressOut, press, onHoverIn, onHoverOut } = usePress({
    focusKey,
    onFocus: () => onFocusCard(pos),
    onPress: () => onPressCard(pos),
    onLongPress,
  });
  // Held for its actions on iOS, the whole card sinks (its Pressable): the art does not press in as well.
  const moved = useLift(u, focused, pressed && !(SINKS && onLongPress), true);
  // Opens once the keys rest on it (a held key opens nothing), closes with the focus.
  const [rested, setRested] = useState(false);
  const large = shape === 'card';
  const canOpen = !!opens && shape !== 'wide' && focused;
  useEffect(() => {
    if (!canOpen) {
      setRested(false);
      return undefined;
    }
    if (!large) return atRest(() => setRested(true));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = atRest(() => {
      timer = setTimeout(() => setRested(true), CARD_OPEN_MS - motion.imageRestMs);
    });
    return () => {
      off();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [canOpen, large]);
  const open = canOpen && rested;
  // The trailer: CARD_TRAILER_MS after the focus came (CARD_OPEN_MS after the card opened), once per focus.
  const [play, setPlay] = useState<'wait' | 'go' | 'done'>('wait');
  useEffect(() => {
    if (!open) {
      setPlay('wait');
      return undefined;
    }
    const t = setTimeout(() => setPlay((x) => (x === 'wait' ? 'go' : x)), CARD_TRAILER_MS - CARD_OPEN_MS);
    return () => clearTimeout(t);
  }, [open]);
  const size = open ? openSize(u, shape) : artSize(u, shape);
  const mark = shape === 'wide' && color.dark ? item.mark : undefined;
  // The caption keeps the title until the logo has painted: a logo that fails or is slow leaves the name, as in Logo.
  const [marked, setMarked] = useState<string | undefined>();
  const markOn = !!mark && marked === mark;
  const art = (
    // A channel logo sits on the media palette's stone: logos are mostly white.
    <View style={[st.art, size, item.logo || item.face ? { backgroundColor: media.stone } : null]}>
      {item.face ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {item.face.home ? <Crest uri={item.face.home} size={size.height * 0.24} dark /> : null}
            <Text
              numberOfLines={1}
              style={[
                font('700'),
                {
                  // "112–108" beside two crests.
                  fontSize: size.height * (item.face.big.length > 5 ? 0.19 : 0.26),
                  lineHeight: size.height * 0.34,
                  marginHorizontal: u.size(8, 16),
                  color: media.bone,
                  ...tabular,
                },
              ]}
            >
              {item.face.big}
            </Text>
            {item.face.away ? <Crest uri={item.face.away} size={size.height * 0.24} dark /> : null}
          </View>
          {item.face.small ? (
            <Text variant="caption" numberOfLines={1} style={{ color: media.ash }}>
              {item.face.small}
            </Text>
          ) : null}
        </>
      ) : item.logo ? null : (
        <Text variant="caption" tone="ash" numberOfLines={4} style={st.fallback}>
          {item.title}
        </Text>
      )}
      <Img
        uri={cardArt(item.image)}
        ready={images}
        fit={item.logo ? 'contain' : 'cover'}
        width={item.logo ? size.width * 0.6 : size.width}
        height={item.logo ? size.height * 0.6 : size.height}
      />
      {item.logo && !item.image ? (
        <Text variant="heading" numberOfLines={2} style={[st.fallback, { color: media.bone }]}>
          {item.mono || item.title}
        </Text>
      ) : null}
      {mark ? (
        <>
          <Fade edge="bottom" size={st.markScrim.height} to="scrim" />
          <View style={item.progress ? [st.mark, st.markOver] : st.mark}>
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
      {open ? (
        <Opened
          u={u}
          shape={shape}
          item={item}
          logo={logo}
          images={images}
          trailer={play === 'go' ? trailer : undefined}
          onTrailerEnd={() => setPlay('done')}
          testID={`open-${focusKey}`}
        />
      ) : null}
      {item.badge ? <Chip label={item.badge} tone="live" style={st.live} /> : null}
      {/* Kept while the card opens: its lookup of the rested title goes on. */}
      {item.of ? (
        <TitleNote
          of={item.of}
          u={u}
          width={size.width}
          watched={item.watched && !open}
          focused={focused || pressed}
          top={open}
        />
      ) : null}
      {item.watched && !open ? <Watched u={u} /> : null}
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
      onLongPress={onLongPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      ripple="bounded"
      wash={false}
      onHoverIn={() => {
        onHoverIn();
        onHoverCard?.(pos);
      }}
      onHoverOut={onHoverOut}
      accessibilityRole="button"
      accessibilityLabel={item.title}
      testID={`card-${focusKey}`}
      style={[
        {
          width: cardSize(u, shape).width + (open ? openSize(u, shape).width - artSize(u, shape).width : 0),
          marginRight: u.gap,
        },
        shape === 'top10' ? { flexDirection: 'row', alignItems: 'flex-end' } : null,
      ]}
    >
      {shape === 'top10' ? (
        <View style={st.rank}>
          <Text
            style={{
              fontSize: u.poster.height * 0.5,
              lineHeight: u.poster.height * 0.5,
              ...font('700'),
              // The numeral role at rest, the text colour on the focused card; pressed, it gives way to its seal.
              color: focused ? color.bone : color.numeral,
              letterSpacing: -u.rank * 0.08,
              opacity: pressed ? 0 : 1,
            }}
          >
            {pos + 1}
          </Text>
          {/* Pressed (a finger held, OK held), the numeral is sealed: a Seal box in the rank's visible part, the
              poster's edge clear. Nothing else moves (docs/design.md › One red). */}
          <View style={st.seal}>
            <SealNumber n={pos + 1} size={st.seal.width} sealed={pressed} bare testID={`${focusKey}-rank`} />
          </View>
        </View>
      ) : null}
      <MotionView style={moved as object}>
        {/* The ring sits outside the art, which clips its image. */}
        <View style={[size, CardFocus.shadow(u, focused)]}>
          {art}
          <CardFocus u={u} radius={u.radius.poster} on={focused} />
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

/** A wide card in a grid (the Library's Continue watching): a wide card's look at `width`, 16:9, without a press of its
 *  own (the grid's cell has it): the art with its progress, the title and `sub` under it. */
export const WideCell = memo(function WideCell({
  item,
  width,
  focused,
}: {
  item: CardItem;
  width: number;
  focused: boolean;
}): ReactElement {
  const u = useUi();
  const st = styles(u);
  const height = wideCellArt(width);
  return (
    <Poster name={item.title} image={cardArt(item.image)} width={width} height={height} focused={focused}>
      {item.progress ? (
        <View style={{ position: 'absolute', left: 0, top: 0, width, height }}>
          <View style={st.track}>
            <Progress value={item.progress} onArt />
          </View>
        </View>
      ) : null}
      <View style={st.caption}>
        <Text variant="caption" tone={focused ? 'bone' : 'ash'} numberOfLines={1}>
          {item.title}
        </Text>
        <Text variant="caption" tone="ash" numberOfLines={1}>
          {item.sub ?? ' '}
        </Text>
      </View>
    </Poster>
  );
});

/** A WideCell's art height at `width`. */
const wideCellArt = (width: number): number => Math.round((width * 9) / 16);
/** A WideCell's height at `width`: its art and its two caption lines. */
export const wideCellHeight = (u: Ui, width: number): number => wideCellArt(width) + wideCaption(u);

/** An opened card's art: the backdrop, a scrim, the logo (else the name) and, for a poster, the synopsis, fading in
 *  once; a large poster's trailer over the backdrop, under its logo, once it plays. */
function Opened({
  u,
  shape,
  item,
  logo,
  images,
  trailer,
  onTrailerEnd,
  testID,
}: {
  u: Ui;
  shape: CardShape;
  item: CardItem;
  logo: string | null | undefined;
  images: boolean;
  trailer: readonly string[] | undefined;
  onTrailerEnd(): void;
  testID: string;
}): ReactElement {
  const st = styles(u);
  const size = openSize(u, shape);
  const large = shape === 'card';
  const enter = useFrom({ opacity: 0 }, motion.openMs);
  const lang = useLang();
  const w = large ? size.width * 0.45 : st.openText.width;
  return (
    <MotionView style={[st.opened, { backgroundColor: media.stone }, enter as object]} testID={testID}>
      <Img uri={cardArt(item.backdrop ?? item.image)} ready={images} width={size.width} height={size.height} />
      {trailer?.length ? (
        <View style={st.opened} testID={`${testID}-trailer`}>
          <Trailer
            ids={trailer}
            width={size.width}
            height={size.height}
            muted
            language={lang}
            onState={(s) => {
              if (s !== 'playing') onTrailerEnd();
            }}
          />
        </View>
      ) : null}
      <Fade edge="bottom" size={large ? size.height * 0.4 : st.openScrim.height} to="scrim" />
      <OnMedia.Provider value={true}>
        <View style={large ? [st.openText, { width: w }] : st.openText}>
          <Logo
            uri={logo ?? undefined}
            pending={logo === undefined}
            width={w}
            height={size.height * (large ? 0.22 : 0.28)}
            logoWidth={w}
          >
            <Text variant={large ? 'title' : 'heading'} numberOfLines={2}>
              {item.title}
            </Text>
          </Logo>
          {!large && item.about ? (
            <Text variant="caption" numberOfLines={3} style={st.about}>
              {item.about}
            </Text>
          ) : null}
        </View>
      </OnMedia.Provider>
    </MotionView>
  );
}
