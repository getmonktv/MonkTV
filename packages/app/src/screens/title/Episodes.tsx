// Seasons and episodes. Seasons are pills that apply after the focus rests; episodes are rows of one fixed height,
// mounted up to a limit that only grows (spacer below), with stills only inside the window the page reports. A row's
// Sources and Watched are two buttons beside it; on a phone, whose width the name needs, the menu of a held row.
import { memo, useCallback, useRef, useState, type ReactElement } from 'react';
import { useLatest } from '../../nav';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import type { Episode, Season } from '@monktv/catalog';
import { episodeCode, formatRuntime, formatShortDate, upcomingDate, useLang } from '../../i18n';
import {
  SideArrows,
  useSideArrows,
  focusScrolls,
  Fade,
  media,
  font,
  Appear,
  Button,
  FocusGroup,
  Focusable,
  Icon,
  IconButton,
  Img,
  Line,
  MenuOverlay,
  Progress,
  Pulse,
  Ring,
  SealNumber,
  Skel,
  Text,
  color,
  useRailRest,
  type Ui,
  glides,
  offsetToShow,
} from '../../ui';
import { downloads, useDownload, type EpisodeRef } from '../../play';
import { stillToAir, titleKey } from '../../state';
import { downloadFraction, downloadLabel, downloadStrings } from '../../shell/downloads';
import { useHintToast } from '../../shell/hints';
import { strings } from './strings';

/** Fixed height of one episode row (spacing included). */
export function episodeRowHeight(u: Ui): number {
  return u.stacked ? 72 + 6 + (u.type.caption.lineHeight as number) * 2 + 18 : u.px(180) + u.px(28);
}

/** Space above and below the season pills: on wide screens, room for the focus ring and lift. */
const pillPad = (u: Ui): number => (u.stacked ? 8 : u.focusRoom + u.px(4));

/** From the top of Episodes to its first row: the season pills (when there are seasons) and the space under them. */
export function seasonBarHeight(u: Ui, seasons: number): number {
  const pills = seasons ? 2 * pillPad(u) + u.button : 0;
  return pills + u.size(8, 24);
}

const seasonKey = (i: number): string => `title-season-${i}`;
const episodeKey = (pos: number): string => `title-ep-${pos}`;
/** An episode's still. */
const stillSize = (u: Ui) => (u.stacked ? { width: 128, height: 72 } : { width: u.px(320), height: u.px(180) });

export interface EpisodeMark {
  watched: boolean;
  progress?: number;
}

interface RowProps {
  titleId: string;
  ep: Episode;
  pos: number;
  watched: boolean;
  /** How far it was watched (0-1), when it is in progress. */
  progress?: number;
  /** What Play resumes: its number is sealed. */
  sealed: boolean;
  images: boolean;
  u: Ui;
  onPlay(pos: number): void;
  onSources(pos: number): void;
  onWatched(pos: number): void;
  onDownload(pos: number): void;
  /** Phones: the row held. */
  onMenu(pos: number): void;
  onFocusRow(pos: number): void;
}

const EpisodeRow = memo(function EpisodeRow({
  titleId,
  ep,
  pos,
  watched,
  progress,
  sealed,
  images,
  u,
  onPlay,
  onSources,
  onWatched,
  onDownload,
  onMenu,
  onFocusRow,
}: RowProps): ReactElement {
  const lang = useLang();
  const t = strings[lang];
  const focus = useCallback(() => onFocusRow(pos), [onFocusRow, pos]);
  const still = stillSize(u);
  const mine = useDownload(titleKey({ id: titleId }, ep.season, ep.episode));
  const saved = downloadLabel(mine, downloadStrings[lang], lang);
  /** How far it is, until it is whole. */
  const saving = mine && mine.state !== 'done' && mine.state !== 'failed' ? (downloadFraction(mine) ?? 0) : undefined;
  // Still to air: its day alone, as on a poster ("10 Jan"), beside a calendar.
  const airs = upcomingDate(ep.airDate, lang);
  const fact = airs ?? (ep.runtime ? formatRuntime(ep.runtime, lang) : '');
  // No overview: the air date fills its place.
  const about = ep.overview || (ep.airDate && !airs ? formatShortDate(ep.airDate, lang) : '');
  const pad = u.size(6, 10);
  const art = (focused: boolean): ReactElement => (
    <View style={[still, { borderRadius: u.radius.poster, backgroundColor: color.stone, overflow: 'hidden' }]}>
      <Img uri={ep.still} ready={images} width={still.width} height={still.height} />
      {/* Its number at the top left; sealed on the episode Play resumes (docs/design.md › One red). */}
      <View style={{ position: 'absolute', left: 8, top: 8 }}>
        <SealNumber n={ep.episode} size={u.size(22, 40)} sealed={sealed} on="art" testID={`title-ep-${pos}-n`} />
      </View>
      {/* Focused, OK plays: the Play glyph at its bottom left, on the still's own bottom scrim. */}
      {focused && !airs ? (
        <>
          <Fade edge="bottom" to="scrim" size={still.height * 0.4} />
          <View
            style={{ position: 'absolute', left: 8, bottom: progress ? 2 * pad + 4 : 8 }}
            testID={`title-ep-${pos}-play`}
          >
            <Icon name="seal" size={u.size(16, 24)} color={media.accent} />
          </View>
        </>
      ) : null}
      {progress ? (
        <View style={{ position: 'absolute', left: pad, right: pad, bottom: pad }}>
          <Progress value={progress} onArt />
        </View>
      ) : null}
    </View>
  );
  const name = (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Text
        variant={u.stacked ? 'body' : 'heading'}
        numberOfLines={u.stacked ? 2 : 1}
        style={{ flexShrink: 1, ...font('600') }}
      >
        {ep.name}
      </Text>
      {/* Wide screens: the button beside it says so. */}
      {watched && u.stacked ? (
        <View style={{ marginLeft: 6 }} testID={`title-ep-${pos}-done`} accessibilityLabel={t.watched}>
          <Icon name="check" size={16} color={color.bone} />
        </View>
      ) : null}
    </View>
  );
  // A whole one is told here on phones; on wide screens its button says it.
  const kept = mine && (u.stacked || mine.state !== 'done');
  const meta =
    fact || kept ? (
      <View
        style={{ flexDirection: 'row', alignItems: 'center', marginTop: u.size(2, 4) }}
        testID={airs ? `title-ep-${pos}-airs` : undefined}
      >
        {airs ? (
          <View style={{ marginRight: u.size(6, 10) }}>
            <Icon name="calendar" size={u.size(14, 24)} color={color.ash} />
          </View>
        ) : null}
        <Text variant="caption" tone="ash">
          {fact}
        </Text>
        {kept ? (
          <View
            style={{ flexDirection: 'row', alignItems: 'center', marginLeft: fact ? u.size(10, 20) : 0 }}
            testID={`title-ep-${pos}-saved`}
          >
            <Icon name="download" size={u.size(14, 24)} color={color.ash} />
            <Text variant="caption" tone="ash" style={{ marginLeft: u.size(4, 8) }}>
              {saved}
            </Text>
            {/* None before it starts: a season waiting its turn would be a column of empty bars. */}
            {!saving && mine.state !== 'saving' ? null : (
              <View style={{ width: u.size(72, 200), marginLeft: u.size(8, 16) }}>
                <Progress value={saving ?? 0} />
              </View>
            )}
          </View>
        ) : null}
      </View>
    ) : null;
  const actions = (
    <View style={{ flexDirection: 'row', alignItems: 'center', height: u.px(180), marginLeft: u.px(24) }}>
      <IconButton
        icon="sources"
        label={t.sources}
        hint
        focusKey={`${episodeKey(pos)}-src`}
        onPress={() => onSources(pos)}
        testID={`title-ep-${pos}-sources`}
      />
      {downloads && !airs ? (
        <View style={{ marginLeft: u.px(16) }}>
          <IconButton
            icon="download"
            label={saved}
            hint
            on={mine?.state === 'done'}
            progress={saving}
            focusKey={`${episodeKey(pos)}-dl`}
            onPress={() => onDownload(pos)}
            testID={`title-ep-${pos}-download`}
          />
        </View>
      ) : null}
      <View style={{ width: u.px(16) }} />
      {airs ? null : (
        <IconButton
          icon={watched ? 'check' : 'eye'}
          label={t.watched}
          hint
          on={watched}
          focusKey={`${episodeKey(pos)}-w`}
          onPress={() => onWatched(pos)}
          testID={`title-ep-${pos}-watched`}
        />
      )}
    </View>
  );
  // The still, its ring and the text beside it: what OK and a tap press.
  const row = (
    <Focusable
      focusKey={episodeKey(pos)}
      onPress={() => {
        // Its day may be wrong: Sources stays, in its button or its menu.
        if (!airs) onPlay(pos);
      }}
      onLongPress={u.stacked ? () => onMenu(pos) : undefined}
      onFocus={focus}
      label={`${ep.episode}. ${ep.name}${airs ? `, ${t.airs.replace('{date}', airs)}` : ''}`}
      testID={`title-ep-${pos}`}
      style={u.stacked ? { flexDirection: 'row', alignItems: 'center' } : { flex: 1, flexDirection: 'row' }}
    >
      {(focused) => (
        <>
          <View>
            {art(focused)}
            <Ring u={u} radius={u.radius.poster} on={focused} />
          </View>
          {u.stacked ? (
            <View style={{ flex: 1, marginLeft: 12 }}>
              {name}
              {meta}
            </View>
          ) : (
            <View style={{ flex: 1, marginLeft: u.px(32), paddingTop: u.px(8), maxWidth: u.px(1100) }}>
              {name}
              {meta}
              {about ? (
                <Text variant="body" tone={focused ? 'bone' : 'ash'} numberOfLines={3} style={{ marginTop: u.px(10) }}>
                  {about}
                </Text>
              ) : null}
            </View>
          )}
        </>
      )}
    </Focusable>
  );
  if (u.stacked) {
    return (
      <View style={{ height: episodeRowHeight(u), paddingHorizontal: u.gutter }}>
        {row}
        {about ? (
          <Text variant="caption" tone="ash" numberOfLines={2} style={{ marginTop: 6 }}>
            {about}
          </Text>
        ) : null}
      </View>
    );
  }
  return (
    <View
      style={{
        height: episodeRowHeight(u),
        flexDirection: 'row',
        alignItems: 'flex-start',
        paddingLeft: u.gutter,
        paddingRight: u.gutter,
      }}
    >
      {row}
      {actions}
    </View>
  );
});

interface EpisodesProps {
  u: Ui;
  titleId: string;
  seasons: readonly Season[];
  /** The seasons are still on their way (the detail): their bar is a skeleton of the same height. */
  seasonsPending?: boolean;
  /** Selected season number. */
  season: number;
  onSeason(n: number): void;
  /** Undefined while loading, null when it failed. */
  episodes: readonly Episode[] | undefined | null;
  marks: readonly EpisodeMark[];
  /** The episode Play resumes (one in progress), if any. */
  resumes?: EpisodeRef | undefined;
  /** Rows mounted (grows only; the parent owns it). */
  mountLimit: number;
  /** Rows whose stills may load. */
  imagesFrom: number;
  imagesTo: number;
  onRetry(): void;
  onPlay(ep: EpisodeRef, name: string): void;
  onSources(ep: EpisodeRef, name: string): void;
  onWatched(ep: EpisodeRef): void;
  onDownload(ep: EpisodeRef & { name: string }): void;
  onFocusRow(pos: number): void;
}

export const Episodes = memo(function Episodes(p: EpisodesProps): ReactElement {
  const { u, seasons, season, onSeason, episodes, marks, mountLimit, imagesFrom, imagesTo } = p;
  const lang = useLang();
  const t = strings[lang];
  const rowH = episodeRowHeight(u);

  // Seasons: the focus applies after a short rest (a held key does not load every season), OK applies at once.
  const rest = useRailRest(onSeason);
  const pills = useRef<ScrollViewInstance>(null);
  const side = useSideArrows(pills);
  const pillBox = useRef<Array<{ x: number; w: number }>>([]);
  const pillView = useRef({ x: 0, w: 0 });
  /** Scrolls the season row only as far as needed to show pill `i` whole. */
  const showPill = (i: number): void => {
    const b = pillBox.current[i],
      v = pillView.current;
    // A TV's pointer focuses what it hovers: the row stays under it.
    if (!b || !v.w || !focusScrolls()) return;
    const to = offsetToShow(v.x, v.w, b.x, b.w, u.gutter);
    if (to === v.x) return;
    v.x = to;
    pills.current?.scrollTo({ x: to, animated: glides() });
  };
  const pick = useCallback(
    (i: number, now: boolean) => {
      const n = seasons[i]?.number;
      if (n === undefined) return;
      if (now) rest.now(n);
      else rest.later(n);
    },
    [seasons, rest],
  );
  const selectedAt = Math.max(
    0,
    seasons.findIndex((s) => s.number === season),
  );

  // Latest callbacks for memoized rows.
  const latest = useLatest(p);
  const refOf = (pos: number): { ref: EpisodeRef; name: string } | undefined => {
    const e = latest.current.episodes?.[pos];
    return e ? { ref: { season: e.season, episode: e.episode }, name: e.name } : undefined;
  };
  const onPlay = useCallback((pos: number) => {
    const x = refOf(pos);
    if (x) latest.current.onPlay(x.ref, x.name);
  }, []);
  const onSources = useCallback((pos: number) => {
    const x = refOf(pos);
    if (x) latest.current.onSources(x.ref, x.name);
  }, []);
  const onWatched = useCallback((pos: number) => {
    const x = refOf(pos);
    if (x) latest.current.onWatched(x.ref);
  }, []);
  const onDownload = useCallback((pos: number) => {
    const x = refOf(pos);
    if (x) latest.current.onDownload({ ...x.ref, name: x.name });
  }, []);
  const onFocusRow = useCallback((pos: number) => latest.current.onFocusRow(pos), []);
  // Phones: the held row, whose menu is open.
  const [held, setHeld] = useState<number | undefined>();
  const heldEp = held === undefined ? undefined : episodes?.[held];
  const heldSaved = useDownload(heldEp ? titleKey({ id: p.titleId }, heldEp.season, heldEp.episode) : '');
  useHintToast('title-ep-hold', t.holdEpisode, u.stacked && !!episodes?.length);

  // A list that arrives after its skeleton fades in.
  const waited = useRef(false);
  if (episodes === undefined) waited.current = true;
  const count = episodes ? episodes.length : 0;
  const shown = episodes ? episodes.slice(0, mountLimit) : [];
  const skeletons = Math.min(6, seasons.find((s) => s.number === season)?.episodeCount ?? 4);
  const still = stillSize(u);
  const seasonName = (s: Season): string =>
    s.name || (s.number === 0 ? t.specials : t.season.replace('{n}', String(s.number)));
  return (
    <View testID="title-episodes">
      {seasons.length === 1 ? (
        // Nothing to choose: its name, in the buttons' place.
        <View
          style={{ height: u.button + 2 * pillPad(u), justifyContent: 'center', paddingHorizontal: u.gutter }}
          testID="title-season"
        >
          <Text variant="heading" numberOfLines={1}>
            {seasonName(seasons[0]!)}
          </Text>
        </View>
      ) : seasons.length ? (
        <FocusGroup focusKey="title-seasons" preferred={seasonKey(selectedAt)}>
          <ScrollView
            ref={pills}
            horizontal
            showsHorizontalScrollIndicator={false}
            scrollEventThrottle={64}
            onLayout={(e) => {
              pillView.current.w = e.nativeEvent.layout.width;
              side.onLayout(e);
            }}
            onScroll={(e) => {
              pillView.current.x = e.nativeEvent.contentOffset.x;
              side.onScroll(e);
            }}
            onContentSizeChange={side.onContentSizeChange}
            contentContainerStyle={{
              paddingLeft: u.gutter,
              paddingRight: u.gutter,
              paddingVertical: pillPad(u),
            }}
          >
            {seasons.map((s, i) => (
              <View
                key={s.number}
                style={{ marginRight: u.size(8, 16) }}
                onLayout={(e) => {
                  pillBox.current[i] = { x: e.nativeEvent.layout.x, w: e.nativeEvent.layout.width };
                }}
              >
                <Button
                  label={seasonName(s)}
                  selected={s.number === season}
                  focusKey={seasonKey(i)}
                  testID={`title-season-${s.number}`}
                  onFocus={() => {
                    showPill(i);
                    pick(i, false);
                  }}
                  onPress={() => pick(i, true)}
                />
              </View>
            ))}
          </ScrollView>
          <SideArrows state={side} inset={u.gutter} />
        </FocusGroup>
      ) : p.seasonsPending ? (
        <Pulse
          style={{
            flexDirection: 'row',
            paddingHorizontal: u.gutter,
            paddingVertical: pillPad(u),
          }}
        >
          {[0, 1].map((k) => (
            <Skel key={k} w={u.size(96, 200)} h={u.button} r={u.radius.pill} style={{ marginRight: u.size(8, 16) }} />
          ))}
        </Pulse>
      ) : null}
      <View style={{ height: u.size(8, 24) }} />
      <View>
        {episodes === null ? (
          <View style={{ paddingHorizontal: u.gutter, paddingBottom: u.size(16, 32) }}>
            <Text variant="body" tone="ash" style={{ marginBottom: u.size(12, 20) }}>
              {t.episodesFailed}
            </Text>
            <FocusGroup style={{ flexDirection: 'row' }}>
              <Button label={t.retry} focusKey="title-ep-retry" onPress={p.onRetry} testID="title-ep-retry" />
            </FocusGroup>
          </View>
        ) : episodes === undefined ? (
          <Pulse testID="title-ep-loading">
            {Array.from({ length: skeletons }, (_, k) => (
              <View key={k} style={{ height: rowH, flexDirection: 'row', paddingHorizontal: u.gutter }}>
                <Skel w={still.width} h={still.height} r={u.radius.poster} />
                <Skel
                  w={u.size(140, 420)}
                  h={u.size(16, 28)}
                  r={u.radius.poster}
                  style={{ marginLeft: u.size(12, 32), marginTop: u.size(4, 12) }}
                />
              </View>
            ))}
          </Pulse>
        ) : (
          <Appear after={waited.current}>
            <FocusGroup focusKey="title-episode-list">
              {/* Keyed by position: a row keeps the focus key it registered. */}
              {shown.map((ep, pos) => (
                <EpisodeRow
                  key={pos}
                  titleId={p.titleId}
                  ep={ep}
                  pos={pos}
                  watched={!!marks[pos]?.watched}
                  progress={marks[pos]?.progress}
                  sealed={!!p.resumes && ep.season === p.resumes.season && ep.episode === p.resumes.episode}
                  images={pos >= imagesFrom && pos <= imagesTo}
                  u={u}
                  onPlay={onPlay}
                  onSources={onSources}
                  onWatched={onWatched}
                  onDownload={onDownload}
                  onMenu={setHeld}
                  onFocusRow={onFocusRow}
                />
              ))}
              {count > shown.length ? <View style={{ height: (count - shown.length) * rowH }} /> : null}
            </FocusGroup>
          </Appear>
        )}
      </View>
      {held !== undefined && heldEp ? (
        <MenuOverlay
          title={`${episodeCode(heldEp.season, heldEp.episode)} · ${heldEp.name}`}
          focusKey="title-ep-menu"
          onClose={() => setHeld(undefined)}
          testID="title-ep-menu"
        >
          <Line
            icon="sources"
            label={t.sources}
            focusKey="title-ep-menu-sources"
            testID="title-ep-menu-sources"
            onPress={() => {
              setHeld(undefined);
              onSources(held);
            }}
          />
          {downloads && !stillToAir(heldEp.airDate) ? (
            <Line
              icon="download"
              label={downloadLabel(heldSaved, downloadStrings[lang], lang)}
              focusKey="title-ep-menu-download"
              testID="title-ep-menu-download"
              onPress={() => {
                setHeld(undefined);
                onDownload(held);
              }}
            />
          ) : null}
          {stillToAir(heldEp.airDate) ? null : (
            <Line
              icon="eye"
              label={t.watched}
              selected={!!marks[held]?.watched}
              focusKey="title-ep-menu-watched"
              testID="title-ep-menu-watched"
              onPress={() => {
                setHeld(undefined);
                onWatched(held);
              }}
            />
          )}
        </MenuOverlay>
      ) : null}
    </View>
  );
});
