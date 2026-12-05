// The header's text and actions: logo or name, facts, overview, Play and the secondary actions, under the media box on
// a phone and beside it on a wide screen (logic.ts heroBox). The page draws the box over the place kept for it here.
import { memo, type ReactElement } from 'react';
import { View } from 'react-native';
import type { Title, TitleDetail } from '@monktv/catalog';
import { useImdbRating } from '../../state';
import { useLang } from '../../i18n';
import {
  Button,
  Facts,
  FocusGroup,
  Icon,
  IconButton,
  Img,
  Logo,
  MotionPressable,
  Progress,
  Ring,
  Text,
  color,
  useLift,
  usePress,
  type IconName,
  type Ui,
} from '../../ui';
import type { Frame } from '../../shell/screen';
import type { HeroBox } from './logic';
import { strings } from './strings';

/** Where the title streams in the catalog's region: up to 4 service logos with JustWatch's credit (its terms ask for
 *  it). Not focusable and opens nothing: it only tells. Nothing when it streams nowhere there. */
function Streams({ u, detail }: { u: Ui; detail: TitleDetail | undefined }): ReactElement | null {
  const t = strings[useLang()];
  const list = detail?.streams;
  if (!list?.length) return null;
  const side = u.stacked ? 32 : u.px(56);
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', marginTop: u.stacked ? 16 : u.px(28) }}
      accessible
      accessibilityLabel={t.streamsOn.replace('{names}', list.map((x) => x.name).join(', '))}
      testID="title-streams"
    >
      {list.map((x) => (
        <View
          key={x.id}
          style={{
            width: side,
            height: side,
            borderRadius: u.radius.poster,
            overflow: 'hidden',
            backgroundColor: color.stone,
            marginRight: u.stacked ? 8 : u.px(14),
          }}
          testID={`title-stream-${x.id}`}
        >
          <Img uri={x.logo} width={side} height={side} />
        </View>
      ))}
      <Text variant="caption" tone="ash" style={{ marginLeft: u.stacked ? 4 : u.px(8) }}>
        {t.justWatch}
      </Text>
    </View>
  );
}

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
      {/* Two lines always: the row keeps its height whichever actions the detail brings (Trailer) and however their
          labels wrap, so nothing below it moves when the detail arrives. */}
      <Text
        variant="caption"
        tone={on ? 'bone' : 'ash'}
        numberOfLines={2}
        style={{ marginTop: 6, textAlign: 'center', minHeight: (u.type.caption.lineHeight as number) * 2 }}
      >
        {label}
      </Text>
      <Ring u={u} radius={u.radius.poster} on={focused} />
    </MotionPressable>
  );
}

/** The Trailer action: idle, or a trailer playing muted or with sound. */
export type TrailerAction = 'idle' | 'muted' | 'sound';
const TRAILER_ICON: Record<TrailerAction, IconName> = { idle: 'trailer', muted: 'sound', sound: 'sound-off' };

export interface HeaderProps {
  title: Title;
  detail: TitleDetail | undefined;
  frame: Frame;
  /** The media box: the header keeps its place free. */
  box: HeroBox;
  playLabel: string;
  /** 0..1 and "12 min left", when Play continues. */
  resume?: { fraction: number; text: string };
  /** Movies only: series mark their episodes. */
  watched?: boolean;
  fav: boolean;
  /** With `onTrailer`: the title has a trailer this device can play. */
  trailer?: TrailerAction;
  onPlay(): void;
  /** With `resume`: plays from the start instead. */
  onStartOver?(): void;
  onSources(): void;
  onWatched?(): void;
  onFav(): void;
  /** Add to list (the user's lists). */
  onLists(): void;
  onTrailer?(): void;
  /** The remote's focus entered or left the actions. */
  onActions?(inside: boolean): void;
}

export const Header = memo(function Header(p: HeaderProps): ReactElement {
  const { title, detail, frame, box, playLabel, resume, watched, fav, trailer } = p;
  const u = frame.u;
  const t = strings[useLang()];
  const d = detail && detail.id === title.id ? detail : undefined;
  // Asked at once with the IMDb id (the detail brings it): no lookup of ours first.
  const imdb = useImdbRating(d ?? (title.imdb ? title : undefined), 0);
  const logo = d?.logo;
  const overview = d?.overview || title.overview;
  const trailerLabel = trailer === 'muted' ? t.soundOn : trailer === 'sound' ? t.soundOff : t.trailer;
  const actions = p.onActions ? { onInside: p.onActions } : {};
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
    return (
      <View style={{ paddingTop: box.height + 12, paddingHorizontal: u.gutter }} testID="title-header">
        <View style={{ marginBottom: 10 }}>
          <Logo key={title.id} uri={logo} pending={!d} width={box.column} height={84} logoWidth={u.width * 0.66}>
            {name}
          </Logo>
        </View>
        <Facts key={title.id} title={d ?? title} detail={d} imdb={imdb} testID="title-facts" />
        <FocusGroup focusKey="title-actions" {...actions}>
          <Button primary icon="play" label={playLabel} focusKey="title-play" onPress={p.onPlay} testID="title-play" />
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
              icon={fav ? 'bookmark-on' : 'bookmark'}
              label={fav ? t.inWatchlist : t.addWatchlist}
              on={fav}
              focusKey="title-fav"
              onPress={p.onFav}
              u={u}
              testID="title-fav"
            />
            <Tile
              icon="list-add"
              label={t.addToList}
              focusKey="title-lists"
              onPress={p.onLists}
              u={u}
              testID="title-lists"
            />
            {trailer && p.onTrailer ? (
              <Tile
                icon={TRAILER_ICON[trailer]}
                label={trailerLabel}
                on={trailer !== 'idle'}
                focusKey="title-trailer"
                onPress={p.onTrailer}
                u={u}
                testID="title-trailer"
              />
            ) : null}
          </View>
        </FocusGroup>
        <Streams u={u} detail={d} />
      </View>
    );
  }

  // Wide: the text on the left of the box, ending at its bottom; the actions under it.
  const gap = <View style={{ width: u.px(20) }} />;
  return (
    <View style={{ paddingLeft: u.gutter, paddingRight: u.gutter, paddingBottom: u.px(40) }} testID="title-header">
      <View
        style={{
          width: box.column,
          minHeight: box.top + box.height,
          paddingTop: frame.top + u.px(48),
          justifyContent: 'flex-end',
        }}
      >
        <View style={{ marginBottom: u.px(24) }}>
          <Logo
            key={title.id}
            uri={logo}
            pending={!d}
            width={box.column}
            height={u.px(200)}
            logoWidth={Math.min(box.column, u.px(640))}
          >
            {name}
          </Logo>
        </View>
        <Facts key={title.id} title={d ?? title} detail={d} imdb={imdb} testID="title-facts" />
        <View style={{ minHeight: (u.type.body.lineHeight as number) * 4 }}>
          {overview ? (
            <Text variant="body" numberOfLines={4} testID="title-overview">
              {overview}
            </Text>
          ) : null}
        </View>
        {resume ? <View style={{ marginTop: u.px(20) }}>{resumeLine}</View> : null}
      </View>
      <FocusGroup
        focusKey="title-actions"
        style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: u.px(24) }}
        {...actions}
      >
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
          icon={fav ? 'bookmark-on' : 'bookmark'}
          selected={fav}
          label={fav ? t.inWatchlist : t.addWatchlist}
          focusKey="title-fav"
          onPress={p.onFav}
          testID="title-fav"
        />
        {gap}
        {/* As ARVIO's: an icon only, its name under it with the focus, so the row stays as it was. */}
        <IconButton
          icon="list-add"
          label={t.addToList}
          hint
          focusKey="title-lists"
          onPress={p.onLists}
          testID="title-lists"
        />
        {trailer && p.onTrailer ? (
          <>
            {gap}
            <Button
              icon={TRAILER_ICON[trailer]}
              selected={trailer !== 'idle'}
              label={trailerLabel}
              focusKey="title-trailer"
              onPress={p.onTrailer}
              testID="title-trailer"
            />
          </>
        ) : null}
      </FocusGroup>
      <Streams u={u} detail={d} />
    </View>
  );
});
