// The billboard: the focused title over its backdrop, with Play and More info. It only shows; the screen decides what.
import { memo, type ReactElement } from 'react';
import { View } from 'react-native';
import { Gradient } from '../../platform';
import type { Title, TitleDetail } from '@monktv/catalog';
import { useLang } from '../../i18n';
import {
  Button,
  Facts,
  FocusContext,
  HeroArt,
  Img,
  Logo,
  MotionView,
  Text,
  color,
  fade,
  useFocusable,
  useTo,
  useShowFocus,
  type Ui,
} from '../../ui';
import type { Frame } from '../../shell/screen';
import { strings } from './strings';

export interface BillboardProps {
  title: Title | undefined;
  detail: TitleDetail | undefined;
  frame: Frame;
  playLabel: string;
  onPlay(): void;
  onInfo(): void;
  /** A button has the focus: the title stays. */
  onHold(): void;
}

export const Billboard = memo(function Billboard({
  title,
  detail,
  frame,
  playLabel,
  onPlay,
  onInfo,
  onHold,
}: BillboardProps): ReactElement {
  const u = frame.u;
  const t = strings[useLang()];
  const d = detail && title && detail.id === title.id ? detail : undefined;
  const logo = d?.logo;
  const name = title ? (
    <Text
      variant={u.stacked ? 'title' : 'display'}
      numberOfLines={2}
      style={{ textAlign: u.stacked ? 'center' : 'left' }}
      accessibilityRole="header"
    >
      {title.name}
    </Text>
  ) : null;
  // The buttons step back (half strength) while the remote is in the rows, as the billboard then only shows a title.
  const { ref, focusKey, hasFocusedChild } = useFocusable({
    focusKey: 'home-billboard',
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
              focusKey="home-play"
              onPress={onPlay}
              onFocus={onHold}
              testID="home-play"
            />
            <View style={{ width: u.stacked ? 10 : u.px(20) }} />
            <Button
              icon="info"
              label={t.moreInfo}
              focusKey="home-info"
              onPress={onInfo}
              onFocus={onHold}
              testID="home-info"
            />
          </>
        ) : null}
      </MotionView>
    </FocusContext.Provider>
  );

  if (u.stacked) {
    const h = Math.round(Math.min(u.width * 1.3, u.height * 0.68));
    return (
      <View style={{ height: h }} testID="home-billboard">
        <View
          style={{ position: 'absolute', left: 0, top: 0, width: u.width, height: h, backgroundColor: color.stone }}
        >
          <Img uri={d?.backdrop ?? title?.backdrop ?? title?.poster} width={u.width} height={h} priority="high" />
        </View>
        <Gradient
          colors={[fade(1), fade(0.75), fade(0)]}
          direction="up"
          style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: h * 0.55 }}
        />
        <Gradient
          colors={[fade(0.6), fade(0)]}
          direction="down"
          style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 90 }}
        />
        <View style={{ position: 'absolute', left: u.gutter, right: u.gutter, bottom: 12, alignItems: 'center' }}>
          <View style={{ marginBottom: 10 }}>
            <Logo uri={logo} width={u.width - 2 * u.gutter} height={90} logoWidth={u.width * 0.7} center>
              {name}
            </Logo>
          </View>
          {title ? <Facts title={d ?? title} detail={d} center genres={2} /> : null}
          {buttons}
        </View>
      </View>
    );
  }
  // Two lines here (the title page has room for more): the buttons keep their distance.
  const textH = (u.type.body.lineHeight as number) * 2;
  return (
    <View
      style={{
        height: u.billboard,
        paddingLeft: u.gutter,
        paddingRight: u.gutter,
        justifyContent: 'flex-end',
        paddingBottom: u.px(28),
      }}
      testID="home-billboard"
    >
      <View style={{ marginBottom: u.px(20) }}>
        <Logo uri={logo} width={u.px(900)} height={u.px(180)} logoWidth={u.px(620)}>
          {name}
        </Logo>
      </View>
      {title ? <Facts title={d ?? title} detail={d} genres={2} /> : null}
      <View style={{ height: textH, maxWidth: u.px(900), marginBottom: u.px(28) }}>
        {d?.overview || title?.overview ? (
          <Text variant="body" numberOfLines={2}>
            {d?.overview || title?.overview}
          </Text>
        ) : null}
      </View>
      <View style={{ height: u.button }}>{buttons}</View>
    </View>
  );
});

/** The backdrop of the wide billboard. */
export const BillboardArt = memo(function BillboardArt({ uri, u }: { uri: string | undefined; u: Ui }): ReactElement {
  return <HeroArt uri={uri} width={u.width} height={u.billboard + u.px(180)} />;
});
