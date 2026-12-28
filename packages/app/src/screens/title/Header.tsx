// The header's text and actions: logo or name, facts, overview and the actions (ui/Action.tsx), under
// the media box on a phone and beside it on a wide screen (logic.ts heroBox). The page draws the box over the place kept
// for it here.
import { memo, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import type { Title, TitleDetail } from '@monktv/catalog';
import { downloads, useDownload } from '../../play';
import { downloadLabel, downloadStrings } from '../../shell/downloads';
import { useCatalog, useImdbRating } from '../../state';
import { useLang } from '../../i18n';
import {
  ActionButton,
  ActionPill,
  ActionRows,
  ActionTile,
  Facts,
  FocusGroup,
  Img,
  Logo,
  Pressable,
  Progress,
  Text,
  color,
  useChrome,
  useUi,
  type ActionProps,
  type Ui,
} from '../../ui';
import type { Frame } from '../../shell/screen';
import { headTop, type HeroBox } from './logic';
import { strings } from './strings';

/** Where the title streams in the catalog's region: up to 4 service logos with JustWatch's credit (its terms ask for
 *  it). Not focusable and opens nothing: it only tells. Nothing when it streams nowhere there. */
function Streams({ u, detail }: { u: Ui; detail: TitleDetail | undefined }): ReactElement | null {
  const t = strings[useLang()];
  const list = detail?.streams;
  if (!list?.length) return null;
  const side = u.size(32, 56);
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', marginTop: u.size(16, 28) }}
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
            marginRight: u.size(8, 14),
          }}
          testID={`title-stream-${x.id}`}
        >
          <Img uri={x.logo} width={side} height={side} />
        </View>
      ))}
      <Text variant="caption" tone="ash" style={{ marginLeft: u.size(4, 8) }}>
        {t.justWatch}
      </Text>
    </View>
  );
}

export interface HeaderProps {
  title: Title;
  /** The title's detail once it answered (`title` is then this detail). */
  detail: TitleDetail | undefined;
  /** The detail did not load: no score is on its way, so no place is kept for it. */
  failed: boolean;
  frame: Frame;
  /** The media box: the header keeps its place free. */
  box: HeroBox;
  /** Play's label, with what it plays ("Resume S2 E5", "Play S1 E1"). */
  playLabel: string;
  /** The episode it plays ("S2 E5"): all a phone's button draws beside the Play glyph. */
  code?: string;
  /** The day that episode comes out, when it is still to air: shown in Play's place, with nothing to press. */
  airs?: string;
  /** How many of the user's sources have it, once every one answered ("Sources · 3"). */
  sources?: number;
  /** 0..1 and "12 min left", when Play continues. */
  resume?: { fraction: number; text: string };
  /** Movies only: series mark their episodes. */
  watched?: boolean;
  fav: boolean;
  /** The title has a trailer this device can play; else Trailer is faded and does nothing. */
  trailer: boolean;
  onPlay(): void;
  onSources(): void;
  onWatched?(): void;
  onFav(): void;
  /** Add to list (the user's lists). */
  onLists(): void;
  /** The trailer, full screen with sound. */
  onTrailer(): void;
  /** A film: downloads it, or opens its download's menu; a series: the menu of what to download. */
  onDownload(): void;
  /** The remote's focus entered or left the actions. */
  onActions(inside: boolean): void;
}

export const Header = memo(function Header(p: HeaderProps): ReactElement {
  const { title, detail, frame, box, playLabel, resume, watched, fav, trailer } = p;
  const u = frame.u;
  const t = strings[useLang()];
  // Fingers get the phone actions (phones and tablets); keys and a mouse the TV buttons.
  const idiom = useChrome().idiom;
  const touch = u.stacked || idiom !== 'plain';
  // Asked at once with the IMDb id (the detail brings it): no lookup of ours first.
  const score = useImdbRating(detail ?? (title.imdb ? title : undefined), 0);
  const imdb = p.failed && score === undefined ? null : score;
  // Until the detail answers, the logo the card in view found (state's warmCards): the same URL, maybe in memory already.
  const catalog = useCatalog();
  const logo = detail ? detail.logo : catalog.knownLogo(title.id);
  const overview = detail?.overview || title.overview;
  // Play, Sources, Trailer, Watched, Watchlist, Add to list. Watched and Watchlist show their state. A tile's words fit
  // one line: its icon and fill say whether it is on.
  const { code, airs } = p;
  const play: ActionProps = {
    icon: airs ? 'calendar' : 'play',
    play: true,
    off: !!airs,
    label: airs ? (touch ? airs : `${code} · ${airs}`) : (touch && code) || playLabel,
    a11y: airs ? `${code}, ${t.airs.replace('{date}', airs)}` : playLabel,
    onPress: p.onPlay,
    focusKey: 'title-play',
    testID: 'title-play',
  };
  const sources: ActionProps = {
    icon: 'sources',
    // The count once every source answered: it changes once, never counting up under the focus.
    label: p.sources === undefined ? t.sources : `${t.sources} · ${p.sources}`,
    onPress: p.onSources,
    focusKey: 'title-sources',
    testID: 'title-sources',
  };
  const more: ActionProps[] = [
    {
      icon: 'trailer',
      label: t.trailer,
      onPress: p.onTrailer,
      focusKey: 'title-trailer',
      testID: 'title-trailer',
      off: !trailer,
    },
    ...(p.onWatched
      ? [
          {
            icon: watched ? 'check' : 'eye',
            label: t.watched,
            on: !!watched,
            onPress: p.onWatched,
            focusKey: 'title-watched',
            testID: 'title-watched',
          } satisfies ActionProps,
        ]
      : []),
    {
      icon: fav ? 'bookmark-on' : 'bookmark',
      label: t.addWatchlist,
      on: fav,
      onPress: p.onFav,
      focusKey: 'title-fav',
      testID: 'title-fav',
    },
    {
      icon: 'list-add',
      label: t.lists,
      a11y: t.addToList,
      onPress: p.onLists,
      focusKey: 'title-lists',
      testID: 'title-lists',
    },
  ];
  const extra = (As: typeof ActionTile): ReactElement[] => {
    const list = more.map((a) => <As key={a.testID} {...a} />);
    // After the trailer.
    if (downloads) list.splice(1, 0, <DownloadAction key="download" As={As} title={title} onPress={p.onDownload} />);
    return list;
  };
  const actions = touch ? (
    <FocusGroup focusKey="title-actions" onInside={p.onActions}>
      <ActionRows
        pills={[<ActionPill key="play" primary {...play} />, <ActionPill key="sources" {...sources} />]}
        tiles={extra(ActionTile)}
      />
    </FocusGroup>
  ) : (
    <FocusGroup focusKey="title-actions" style={{ flexDirection: 'row', marginTop: u.px(24) }} onInside={p.onActions}>
      <ActionButton {...play} />
      <ActionButton {...sources} />
      {extra(ActionButton)}
    </FocusGroup>
  );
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
    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: u.size(12, 20) }} testID="title-resume">
      <View style={{ width: u.size(120, 260), marginRight: u.size(10, 16) }}>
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
          <Logo
            key={title.id}
            uri={logo}
            pending={!detail}
            width={box.column}
            height={u.height < 500 ? 44 : 84}
            logoWidth={u.width * 0.66}
          >
            {name}
          </Logo>
        </View>
        <Facts key={title.id} title={detail ?? title} detail={detail} imdb={imdb} testID="title-facts" />
        <View style={{ height: 16 }} />
        {resumeLine}
        {actions}
        {overview ? <Overview key={title.id} text={overview} /> : null}
        <Streams u={u} detail={detail} />
      </View>
    );
  }

  // Wide: the text on the left of the box, ending at its bottom; the actions under it.
  return (
    <View style={{ paddingLeft: u.gutter, paddingRight: u.gutter, paddingBottom: u.px(40) }} testID="title-header">
      <View
        style={{
          width: box.column,
          minHeight: box.height,
          paddingTop: headTop(u, frame),
          justifyContent: 'flex-end',
        }}
      >
        <View style={{ marginBottom: u.px(24) }}>
          <Logo
            key={title.id}
            uri={logo}
            pending={!detail}
            width={box.column}
            height={u.px(200)}
            logoWidth={Math.min(box.column, u.px(640))}
          >
            {name}
          </Logo>
        </View>
        <Facts key={title.id} title={detail ?? title} detail={detail} imdb={imdb} testID="title-facts" />
        <View style={{ minHeight: (u.type.body.lineHeight as number) * 4 }}>
          {overview ? <Overview key={title.id} text={overview} /> : null}
        </View>
        {resume ? <View style={{ marginTop: u.px(20) }}>{resumeLine}</View> : null}
      </View>
      {touch ? <View style={{ width: box.column, marginTop: u.px(24) }}>{actions}</View> : actions}
      <Streams u={u} detail={detail} />
    </View>
  );
});

/** Download, or how a film's goes. Its own subscription: a file being saved redraws this alone. */
function DownloadAction({
  As,
  title,
  onPress,
}: {
  As: typeof ActionTile;
  title: Title;
  onPress(): void;
}): ReactElement {
  const lang = useLang();
  const mine = useDownload(title.id);
  const t = downloadStrings[lang];
  const label = downloadLabel(mine, t, lang);
  return (
    <As
      icon="download"
      label={label}
      a11y={mine?.state === 'saving' ? `${t.download}, ${label}` : undefined}
      on={!!mine}
      onPress={onPress}
      focusKey="title-download"
      testID="title-download"
    />
  );
}

/** What it is about, in four lines; a tap or a click shows all of it, and again only those. */
function Overview({ text }: { text: string }): ReactElement {
  const [whole, setWhole] = useState(false);
  const { tv } = useUi();
  const body = (
    <Text variant="body" numberOfLines={whole ? undefined : 4} testID="title-overview">
      {text}
    </Text>
  );
  return tv ? (
    body
  ) : (
    <Pressable wash={false} sink={false} onPress={() => setWhole(!whole)}>
      {body}
    </Pressable>
  );
}
