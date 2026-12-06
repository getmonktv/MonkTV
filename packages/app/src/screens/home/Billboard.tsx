// The billboard: the hero over its backdrop, with Play and More info. It only shows; the screen decides what. Phones
// swipe through the visit's heroes (a pager of art; the text, buttons and dots follow the page). Before the first hero
// is known, a pulsing skeleton holds the same places.
import { memo, useLayoutEffect, useRef, type ReactElement, type ReactNode } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import { Gradient } from '../../platform';
import type { Title, TitleDetail } from '@monktv/catalog';
import { useImdbRating } from '../../state';
import { useLang } from '../../i18n';
import {
  Button,
  Facts,
  FocusContext,
  HeroArt,
  Img,
  Logo,
  MotionView,
  Pulse,
  Skel,
  Text,
  color,
  fade,
  motion,
  useFocusable,
  useFrom,
  useTo,
  useShowFocus,
  useUi,
  type Ui,
} from '../../ui';
import type { Frame } from '../../shell/screen';
import { shortOverview } from './model';
import { strings } from './strings';

export interface BillboardProps {
  /** Prefix of its focus keys and test ids ('home': home-play, home-info…). */
  id?: string;
  title: Title | undefined;
  detail: TitleDetail | undefined;
  frame: Frame;
  playLabel: string;
  onPlay(): void;
  onInfo(): void;
  /** A button has the focus: the title stays. */
  onHold(): void;
  /** Phones: the heroes to swipe through (`title` is pages[page]). */
  pages?: readonly Title[];
  page?: number;
  onPage?(page: number): void;
}

/** The phone billboard's height. */
const phoneHeight = (u: Ui): number => Math.round(Math.min(u.width * 1.05, u.height * 0.5));

/** Text that fades in whenever the hero changes (keyed by the title). */
function Fade({ children }: { children: ReactNode }): ReactElement {
  const enter = useFrom({ opacity: 0 }, motion.fadeMs);
  return <MotionView style={[{ pointerEvents: 'none' }, enter as object]}>{children}</MotionView>;
}

export const Billboard = memo(function Billboard({
  id = 'home',
  title,
  detail,
  frame,
  playLabel,
  onPlay,
  onInfo,
  onHold,
  pages,
  page = 0,
  onPage,
}: BillboardProps): ReactElement {
  const u = frame.u;
  const t = strings[useLang()];
  const d = detail && title && detail.id === title.id ? detail : undefined;
  const imdb = useImdbRating(d ?? title);
  const logo = d?.logo;
  const name = title ? (
    <Text
      variant={u.stacked ? 'title' : 'display'}
      numberOfLines={2}
      style={{ textAlign: u.stacked ? 'center' : 'left' }}
      accessibilityRole="header"
      testID={`${id}-hero-name`}
    >
      {title.name}
    </Text>
  ) : null;
  // The buttons step back (half strength) while the remote is in the rows, as the billboard then only shows a title.
  const { ref, focusKey, hasFocusedChild } = useFocusable({
    focusKey: `${id}-billboard`,
    saveLastFocusedChild: true,
    trackChildren: true,
  });
  const showFocus = useShowFocus();
  const away = !u.stacked && showFocus && !hasFocusedChild;
  const dimmed = useTo({ opacity: away ? 0.5 : 1 });
  // The group's node exists from the first render (norigin measures it); the buttons come with the title.
  const buttons = (
    <FocusContext.Provider value={focusKey}>
      <MotionView
        ref={ref}
        style={[{ flexDirection: 'row', justifyContent: u.stacked ? 'center' : 'flex-start' }, dimmed as object]}
      >
        {title ? (
          <>
            <Button
              primary
              icon="play"
              label={playLabel}
              focusKey={`${id}-play`}
              onPress={onPlay}
              onFocus={onHold}
              testID={`${id}-play`}
            />
            <View style={{ width: u.stacked ? 10 : u.px(20) }} />
            <Button
              icon="info"
              label={t.moreInfo}
              focusKey={`${id}-info`}
              onPress={onInfo}
              onFocus={onHold}
              testID={`${id}-info`}
            />
          </>
        ) : null}
      </MotionView>
    </FocusContext.Provider>
  );

  if (u.stacked) {
    const h = phoneHeight(u);
    const many = !!pages && pages.length > 1;
    return (
      <View style={{ height: h }} testID={`${id}-billboard`}>
        <View
          style={{ position: 'absolute', left: 0, top: 0, width: u.width, height: h, backgroundColor: color.stone }}
        >
          {many ? (
            <Pager id={id} pages={pages} page={page} onPage={onPage} u={u} h={h} detail={d} />
          ) : (
            <Img uri={d?.backdrop ?? title?.backdrop ?? title?.poster} width={u.width} height={h} priority="high" />
          )}
        </View>
        <Gradient
          colors={[fade(1), fade(0.75), fade(0)]}
          direction="up"
          style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: h * 0.55, pointerEvents: 'none' }}
        />
        <Gradient
          colors={[fade(0.6), fade(0)]}
          direction="down"
          style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 90, pointerEvents: 'none' }}
        />
        {/* Over the pager: only the buttons take touches, so a swipe anywhere else turns the page. */}
        <View
          style={{
            position: 'absolute',
            left: u.gutter,
            right: u.gutter,
            bottom: 12,
            alignItems: 'center',
            pointerEvents: 'box-none',
          }}
        >
          {title ? (
            <Fade key={title.id}>
              <View style={{ marginBottom: 10 }}>
                <Logo
                  uri={logo}
                  pending={!d}
                  width={u.width - 2 * u.gutter}
                  height={90}
                  logoWidth={u.width * 0.7}
                  center
                >
                  {name}
                </Logo>
              </View>
              <Facts title={d ?? title} detail={d} imdb={imdb} center genres={2} testID={`${id}-facts`} />
            </Fade>
          ) : (
            <PhoneSkeleton id={id} />
          )}
          {buttons}
          {many ? <Dots id={id} count={pages.length} at={page} label={t.heroPage} /> : null}
        </View>
      </View>
    );
  }
  // Two lines here (the title page has room for more): the buttons keep their distance.
  const textH = (u.type.body.lineHeight as number) * 2;
  const overview = d?.overview || title?.overview;
  return (
    <View
      style={{
        height: u.billboard,
        paddingLeft: u.gutter,
        paddingRight: u.gutter,
        justifyContent: 'flex-end',
        paddingBottom: u.px(28),
      }}
      testID={`${id}-billboard`}
    >
      {title ? (
        <Fade key={title.id}>
          <View style={{ marginBottom: u.px(20) }}>
            <Logo uri={logo} pending={!d} width={u.px(900)} height={u.px(180)} logoWidth={u.px(620)}>
              {name}
            </Logo>
          </View>
          <Facts title={d ?? title} detail={d} imdb={imdb} genres={2} testID={`${id}-facts`} />
          <View style={{ height: textH, maxWidth: u.px(900), marginBottom: u.px(28) }}>
            {overview ? (
              <Text variant="body" numberOfLines={2} testID={`${id}-overview`}>
                {shortOverview(overview)}
              </Text>
            ) : null}
          </View>
        </Fade>
      ) : (
        <WideSkeleton id={id} u={u} textH={textH} />
      )}
      <View style={{ height: u.button }}>{buttons}</View>
    </View>
  );
});

/** The phone's art pages: a horizontal pager, images for the page and its neighbours only. The page follows the scroll
 *  (react-native-web has no momentum events). */
function Pager({
  id,
  pages,
  page,
  onPage,
  u,
  h,
  detail,
}: {
  id: string;
  pages: readonly Title[];
  page: number;
  onPage: ((page: number) => void) | undefined;
  u: Ui;
  h: number;
  detail: TitleDetail | undefined;
}): ReactElement {
  const scroll = useRef<ScrollViewInstance>(null);
  // A restored page (Back from a title) shows at once.
  const start = useRef(page);
  useLayoutEffect(() => {
    if (start.current) scroll.current?.scrollTo({ x: start.current * u.width, animated: false });
  }, [u.width]);
  return (
    <ScrollView
      ref={scroll}
      horizontal
      pagingEnabled
      showsHorizontalScrollIndicator={false}
      scrollEventThrottle={64}
      onScroll={(e) => {
        const p = Math.max(0, Math.min(pages.length - 1, Math.round(e.nativeEvent.contentOffset.x / u.width)));
        if (p !== page) onPage?.(p);
      }}
      testID={`${id}-pager`}
    >
      {pages.map((x, i) => (
        <View key={x.id} style={{ width: u.width, height: h }}>
          {Math.abs(i - page) <= 1 ? (
            <Img
              uri={(detail && detail.id === x.id ? detail.backdrop : undefined) ?? x.backdrop ?? x.poster}
              width={u.width}
              height={h}
              priority={i === page ? 'high' : 'low'}
            />
          ) : null}
        </View>
      ))}
    </ScrollView>
  );
}

const DOT = 6;
const DOTS_H = 14 + DOT;

/** Where the pager is: the current page bone, the others ash. */
function Dots({ id, count, at, label }: { id: string; count: number; at: number; label: string }): ReactElement {
  return (
    <View
      style={{ flexDirection: 'row', justifyContent: 'center', marginTop: DOTS_H - DOT, pointerEvents: 'none' }}
      accessibilityLabel={label.replace('{n}', String(at + 1)).replace('{total}', String(count))}
      testID={`${id}-dots`}
    >
      {Array.from({ length: count }, (_, i) => (
        <View
          key={i}
          style={{
            width: DOT,
            height: DOT,
            borderRadius: DOT / 2,
            marginHorizontal: 4,
            backgroundColor: i === at ? color.bone : color.ash,
          }}
        />
      ))}
    </View>
  );
}

/** The phone billboard before its first hero: the name, the facts and the two buttons, centred (the buttons' row is
 *  empty until then). */
function PhoneSkeleton({ id }: { id: string }): ReactElement {
  return (
    <Pulse style={{ alignItems: 'center' }} testID={`${id}-billboard-loading`}>
      <Skel w={234} h={28} style={{ marginBottom: 10 }} />
      <Skel w={156} h={14} style={{ marginTop: 2, marginBottom: 16 }} />
      <View style={{ flexDirection: 'row' }}>
        <Skel w={120} h={44} r={22} style={{ marginRight: 10 }} />
        <Skel w={140} h={44} r={22} />
      </View>
      {/* Where the dots come. */}
      <View style={{ height: DOTS_H }} />
    </Pulse>
  );
}

/** The wide billboard before its first hero: name, facts, two lines of synopsis and the two buttons, on the left. */
function WideSkeleton({ id, u, textH }: { id: string; u: Ui; textH: number }): ReactElement {
  const line = u.px(22);
  return (
    <Pulse testID={`${id}-billboard-loading`}>
      <View style={{ height: u.px(180), justifyContent: 'flex-end', marginBottom: u.px(20) }}>
        <Skel w={u.px(620)} h={u.px(72)} />
      </View>
      <Skel w={u.px(420)} h={u.px(24)} style={{ marginBottom: u.px(18) }} />
      <View style={{ height: textH, marginBottom: u.px(28), justifyContent: 'space-around' }}>
        <Skel w={u.px(900)} h={line} />
        <Skel w={u.px(900)} h={line} />
      </View>
      <View style={{ flexDirection: 'row', height: u.button, marginBottom: -u.button }}>
        <Skel w={u.px(200)} h={u.button} r={u.button / 2} style={{ marginRight: u.px(20) }} />
        <Skel w={u.px(200)} h={u.button} r={u.button / 2} />
      </View>
    </Pulse>
  );
}

/** The backdrop of the wide billboard. */
export const BillboardArt = memo(function BillboardArt({ uri, u }: { uri: string | undefined; u: Ui }): ReactElement {
  return <HeroArt uri={uri} width={u.width} height={u.billboard + u.px(180)} />;
});

/** The Cards layout's words for the focused title, under its row: the facts line (the IMDb badge once known) and two
 *  lines of synopsis, fading in whenever the title changes. */
export const About = memo(function About({
  title,
  detail,
}: {
  title: Title | undefined;
  detail: TitleDetail | undefined;
}): ReactElement | null {
  const u = useUi();
  const d = detail && title && detail.id === title.id ? detail : undefined;
  const imdb = useImdbRating(d ?? title);
  if (!title) return null;
  const overview = d?.overview || title.overview;
  return (
    <Fade key={title.id}>
      <View style={{ marginTop: u.px(14), marginBottom: -u.px(10) }}>
        <Facts title={d ?? title} detail={d} imdb={imdb} genres={1} testID="home-about-facts" />
      </View>
      {overview ? (
        <Text variant="body" numberOfLines={2} style={{ maxWidth: u.px(1000) }} testID="home-about-overview">
          {overview}
        </Text>
      ) : null}
    </Fade>
  );
});
