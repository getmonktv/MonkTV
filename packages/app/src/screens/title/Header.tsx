// The cinematic header: backdrop, logo or name, facts, overview, Play and the secondary actions. It only shows.
import { memo, type ReactElement } from 'react';
import { View } from 'react-native';
import { Gradient } from '../../platform';
import type { Title, TitleDetail } from '@monktv/catalog';
import { useLang } from '../../i18n';
import {
  Button,
  Facts,
  FocusGroup,
  HeroArt,
  Icon,
  Img,
  Logo,
  MotionPressable,
  Progress,
  Ring,
  Text,
  color,
  fade,
  useLift,
  usePress,
  type IconName,
  type Ui,
} from '../../ui';
import type { Frame } from '../../shell/screen';
import { strings } from './strings';

/** A phone's secondary action: an icon over a short label. */
function Tile({
  icon,
  label,
  on,
  focusKey,
  onPress,
  u,
  testID,
}: {
  icon: IconName;
  label: string;
  on?: boolean;
  focusKey: string;
  onPress(): void;
  u: Ui;
  testID: string;
}): ReactElement {
  const { ref, focused, pressed, onPressIn, onPressOut, press } = usePress({ focusKey, onPress });
  const moved = useLift(u, focused, pressed);
  return (
    <MotionPressable
      ref={ref}
      onPress={press}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-pressed={on}
      testID={testID}
      style={[{ flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: u.radius.poster }, moved as object]}
    >
      <Icon name={icon} size={26} color={on ? color.bone : color.ash} />
      <Text
        variant="caption"
        tone={on ? 'bone' : 'ash'}
        numberOfLines={2}
        style={{ marginTop: 6, textAlign: 'center' }}
      >
        {label}
      </Text>
      <Ring u={u} radius={u.radius.poster} on={focused} />
    </MotionPressable>
  );
}

export interface HeaderProps {
  title: Title;
  detail: TitleDetail | undefined;
  frame: Frame;
  playLabel: string;
  /** 0..1 and "12 min left", when Play continues. */
  resume?: { fraction: number; text: string };
  /** Movies only: series mark their episodes. */
  watched?: boolean;
  fav: boolean;
  onPlay(): void;
  /** With `resume`: plays from the start instead. */
  onStartOver?(): void;
  onSources(): void;
  onWatched?(): void;
  onFav(): void;
}

export const Header = memo(function Header(p: HeaderProps): ReactElement {
  const { title, detail, frame, playLabel, resume, watched, fav } = p;
  const u = frame.u;
  const t = strings[useLang()];
  const d = detail && detail.id === title.id ? detail : undefined;
  const logo = d?.logo;
  const overview = d?.overview || title.overview;
  const name = (
    <Text
      variant={u.stacked ? 'title' : 'display'}
      numberOfLines={u.stacked ? 3 : 2}
      accessibilityRole="header"
      testID="title-name"
    >
      {title.name}
    </Text>
  );
  const resumeLine = resume ? (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', marginBottom: u.stacked ? 12 : u.px(20) }}
      testID="title-resume"
    >
      <View style={{ width: u.stacked ? 120 : u.px(260), marginRight: u.stacked ? 10 : u.px(16) }}>
        <Progress value={resume.fraction} />
      </View>
      <Text variant="caption" tone="ash">
        {resume.text}
      </Text>
    </View>
  ) : null;

  if (u.stacked) {
    const h = Math.round((u.width * 9) / 16) + frame.top;
    return (
      <View testID="title-header">
        <View style={{ height: h, backgroundColor: color.stone }}>
          <Img uri={d?.backdrop ?? title.backdrop ?? title.poster} width={u.width} height={h} priority="high" />
          <Gradient
            colors={[fade(1), fade(0)]}
            direction="up"
            style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: h * 0.45 }}
          />
          <Gradient
            colors={[fade(0.6), fade(0)]}
            direction="down"
            style={{ position: 'absolute', left: 0, right: 0, top: 0, height: frame.top + 48 }}
          />
        </View>
        <View style={{ paddingHorizontal: u.gutter, marginTop: -24 }}>
          <View style={{ marginBottom: 10 }}>
            <Logo uri={logo} width={u.width - 2 * u.gutter} height={84} logoWidth={u.width * 0.66}>
              {name}
            </Logo>
          </View>
          <Facts title={d ?? title} detail={d} testID="title-facts" />
          <FocusGroup focusKey="title-actions">
            <Button
              primary
              icon="play"
              label={playLabel}
              focusKey="title-play"
              onPress={p.onPlay}
              testID="title-play"
            />
            {p.onStartOver ? (
              <>
                <View style={{ height: 10 }} />
                <Button
                  icon="restart"
                  label={t.startOver}
                  focusKey="title-restart"
                  onPress={p.onStartOver}
                  testID="title-restart"
                />
              </>
            ) : null}
            <View style={{ height: 12 }} />
            {resumeLine}
            {overview ? (
              <Text variant="body" style={{ marginBottom: 16 }} testID="title-overview">
                {overview}
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', marginHorizontal: -8 }}>
              <Tile
                icon="sources"
                label={t.sources}
                focusKey="title-sources"
                onPress={p.onSources}
                u={u}
                testID="title-sources"
              />
              {p.onWatched ? (
                <Tile
                  icon="check"
                  label={watched ? t.watched : t.markWatched}
                  on={watched}
                  focusKey="title-watched"
                  onPress={p.onWatched}
                  u={u}
                  testID="title-watched"
                />
              ) : null}
              <Tile
                icon={fav ? 'heart-on' : 'heart'}
                label={fav ? t.favourite : t.addFavourite}
                on={fav}
                focusKey="title-fav"
                onPress={p.onFav}
                u={u}
                testID="title-fav"
              />
            </View>
          </FocusGroup>
        </View>
      </View>
    );
  }

  const gap = <View style={{ width: u.px(20) }} />;
  return (
    <View
      style={{
        minHeight: u.px(820) - frame.top,
        paddingTop: frame.top + u.px(150),
        paddingLeft: u.gutter,
        paddingRight: u.gutter,
        paddingBottom: u.px(40),
        justifyContent: 'flex-end',
      }}
      testID="title-header"
    >
      <View style={{ marginBottom: u.px(24) }}>
        <Logo uri={logo} width={u.px(900)} height={u.px(200)} logoWidth={u.px(640)}>
          {name}
        </Logo>
      </View>
      <Facts title={d ?? title} detail={d} testID="title-facts" />
      <View style={{ minHeight: (u.type.body.lineHeight as number) * 4, maxWidth: u.px(960), marginBottom: u.px(32) }}>
        {overview ? (
          <Text variant="body" numberOfLines={4} testID="title-overview">
            {overview}
          </Text>
        ) : null}
      </View>
      {resumeLine}
      <FocusGroup focusKey="title-actions" style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <Button primary icon="play" label={playLabel} focusKey="title-play" onPress={p.onPlay} testID="title-play" />
        {p.onStartOver ? (
          <>
            {gap}
            <Button
              icon="restart"
              label={t.startOver}
              focusKey="title-restart"
              onPress={p.onStartOver}
              testID="title-restart"
            />
          </>
        ) : null}
        {gap}
        <Button
          icon="sources"
          label={t.sources}
          focusKey="title-sources"
          onPress={p.onSources}
          testID="title-sources"
        />
        {p.onWatched ? (
          <>
            {gap}
            <Button
              icon="check"
              selected={watched}
              label={watched ? t.watched : t.markWatched}
              focusKey="title-watched"
              onPress={p.onWatched}
              testID="title-watched"
            />
          </>
        ) : null}
        {gap}
        <Button
          icon={fav ? 'heart-on' : 'heart'}
          selected={fav}
          label={fav ? t.favourite : t.addFavourite}
          focusKey="title-fav"
          onPress={p.onFav}
          testID="title-fav"
        />
      </FocusGroup>
    </View>
  );
});

/** The wide backdrop. Scrolls with the page. */
export const HeaderArt = memo(function HeaderArt({
  uri,
  u,
  width,
}: {
  uri: string | undefined;
  u: Ui;
  width: number;
}): ReactElement {
  return <HeroArt uri={uri} width={width} height={u.px(900)} />;
});
