// Seasons and episodes. Seasons are pills that apply after the focus rests; episodes are rows of one fixed height,
// mounted up to a limit that only grows (spacer below), with stills only inside the window the page reports.
import { memo, useCallback, useEffect, useRef, type ReactElement } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import type { Episode, Season } from '@monktv/catalog';
import { formatDate, formatRuntime, useLang } from '../../i18n';
import {
  Fade,
  media,
  font,
  Appear,
  Button,
  FocusGroup,
  Icon,
  IconButton,
  Img,
  MotionPressable,
  Progress,
  Pulse,
  Ring,
  SealNumber,
  Skel,
  Text,
  color,
  motion,
  useLift,
  usePress,
  type Ui,
  glides,
} from '../../ui';
import type { EpisodeRef } from '../../play';
import { strings } from './strings';

/** Fixed height of one episode row (spacing included). */
export function episodeRowHeight(u: Ui): number {
  return u.stacked ? 72 + 6 + (u.type.caption.lineHeight as number) * 2 + 18 : u.px(180) + u.px(28);
}

/** From the top of Episodes to its first row: the season pills (when there are seasons) and the space under them. */
export function seasonBarHeight(u: Ui, seasons: number): number {
  const pills = seasons ? 2 * (u.stacked ? 8 : u.ring + u.ringGap + u.lift + u.px(4)) + u.button : 0;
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
  ep: Episode;
  pos: number;
  mark: EpisodeMark;
  /** What Play resumes: its number is sealed. */
  sealed: boolean;
  images: boolean;
  u: Ui;
  onPlay(pos: number): void;
  onSources(pos: number): void;
  onWatched(pos: number): void;
  onFocusRow(pos: number): void;
}

const EpisodeRow = memo(function EpisodeRow({
  ep,
  pos,
  mark,
  sealed,
  images,
  u,
  onPlay,
  onSources,
  onWatched,
  onFocusRow,
}: RowProps): ReactElement {
  const lang = useLang();
  const t = strings[lang];
  const focus = useCallback(() => onFocusRow(pos), [onFocusRow, pos]);
  const { ref, focused, pressed, onPressIn, onPressOut, press } = usePress({
    focusKey: episodeKey(pos),
    onPress: () => onPlay(pos),
    onFocus: focus,
  });
  const moved = useLift(u, focused, pressed) as object;
  const still = stillSize(u);
  const future = ep.airDate && new Date(ep.airDate).getTime() > Date.now();
  const facts = [
    ep.runtime ? formatRuntime(ep.runtime) : '',
    future ? t.airs.replace('{date}', formatDate(ep.airDate!, lang)) : '',
  ].filter(Boolean);
  // No overview: the air date fills its place.
  const about = ep.overview || (ep.airDate && !future ? formatDate(ep.airDate, lang) : '');
  const pad = u.size(6, 10);
  const art = (
    <View style={[still, { borderRadius: u.radius.poster, backgroundColor: color.stone, overflow: 'hidden' }]}>
      <Img uri={ep.still} ready={images} width={still.width} height={still.height} />
      {/* Its number at the top left; sealed on the episode Play resumes (docs/design.md › One red). */}
      <View style={{ position: 'absolute', left: 8, top: 8 }}>
        <SealNumber n={ep.episode} size={u.size(22, 40)} sealed={sealed} on="art" testID={`title-ep-${pos}-n`} />
      </View>
      {/* Focused, OK plays: the Play glyph at its bottom left, on the still's own bottom scrim. */}
      {focused ? (
        <>
          <Fade edge="bottom" to="scrim" size={still.height * 0.4} />
          <View
            style={{ position: 'absolute', left: 8, bottom: mark.progress ? 2 * pad + 4 : 8 }}
            testID={`title-ep-${pos}-play`}
          >
            <Icon name="seal" size={u.size(16, 24)} color={media.accent} />
          </View>
        </>
      ) : null}
      {mark.progress ? (
        <View style={{ position: 'absolute', left: pad, right: pad, bottom: pad }}>
          <Progress value={mark.progress} onArt />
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
      {mark.watched ? (
        <View style={{ marginLeft: u.size(6, 12) }} testID={`title-ep-${pos}-done`} accessibilityLabel={t.watched}>
          <Icon name="check" size={u.size(16, 26)} color={color.bone} />
        </View>
      ) : null}
    </View>
  );
  const meta = facts.length ? (
    <View style={{ flexDirection: 'row', marginTop: u.size(2, 4) }}>
      {facts.map((f) => (
        <Text key={f} variant="caption" tone="ash" style={{ marginRight: u.size(12, 24) }}>
          {f}
        </Text>
      ))}
    </View>
  ) : null;
  const actions = (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginLeft: u.size(8, 24) }}>
      <IconButton
        icon="sources"
        label={t.sources}
        hint
        focusKey={`${episodeKey(pos)}-src`}
        onPress={() => onSources(pos)}
        testID={`title-ep-${pos}-sources`}
      />
      <View style={{ width: u.size(8, 16) }} />
      <IconButton
        icon="check"
        label={mark.watched ? t.watched : t.markWatched}
        hint
        on={mark.watched}
        focusKey={`${episodeKey(pos)}-w`}
        onPress={() => onWatched(pos)}
        testID={`title-ep-${pos}-watched`}
      />
    </View>
  );
  if (u.stacked) {
    return (
      <View style={{ height: episodeRowHeight(u), paddingHorizontal: u.gutter }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <MotionPressable
            ref={ref}
            onPress={press}
            onPressIn={onPressIn}
            onPressOut={onPressOut}
            accessibilityRole="button"
            accessibilityLabel={`${ep.episode}. ${ep.name}`}
            testID={`title-ep-${pos}`}
            style={[{ flex: 1, flexDirection: 'row', alignItems: 'center' }, moved]}
          >
            <View>
              {art}
              <Ring u={u} radius={u.radius.poster} on={focused} />
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              {name}
              {meta}
            </View>
          </MotionPressable>
          {actions}
        </View>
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
      <MotionPressable
        ref={ref}
        onPress={press}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        accessibilityRole="button"
        accessibilityLabel={`${ep.episode}. ${ep.name}`}
        testID={`title-ep-${pos}`}
        style={[{ flex: 1, flexDirection: 'row' }, moved]}
      >
        <View>
          {art}
          <Ring u={u} radius={u.radius.poster} on={focused} />
        </View>
        <View style={{ flex: 1, marginLeft: u.px(32), paddingTop: u.px(8), maxWidth: u.px(1100) }}>
          {name}
          {meta}
          {about ? (
            <Text variant="body" tone={focused ? 'bone' : 'ash'} numberOfLines={3} style={{ marginTop: u.px(10) }}>
              {about}
            </Text>
          ) : null}
        </View>
      </MotionPressable>
      <View style={{ height: u.px(180), justifyContent: 'center' }}>{actions}</View>
    </View>
  );
});

interface EpisodesProps {
  u: Ui;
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
  onFocusRow(pos: number): void;
}

export const Episodes = memo(function Episodes(p: EpisodesProps): ReactElement {
  const { u, seasons, season, onSeason, episodes, marks, mountLimit, imagesFrom, imagesTo } = p;
  const t = strings[useLang()];
  const rowH = episodeRowHeight(u);

  // Seasons: the focus applies after a short rest (a held key does not load every season), OK applies at once.
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(
    () => () => {
      if (rest.current !== undefined) clearTimeout(rest.current);
    },
    [],
  );
  const pills = useRef<ScrollViewInstance>(null);
  const pillBox = useRef<Array<{ x: number; w: number }>>([]);
  const pillView = useRef({ x: 0, w: 0 });
  /** Scrolls the season row only as far as needed to show pill `i` whole. */
  const showPill = (i: number): void => {
    const b = pillBox.current[i],
      v = pillView.current;
    if (!b || !v.w) return;
    const to =
      b.x - u.gutter < v.x ? b.x - u.gutter : b.x + b.w + u.gutter > v.x + v.w ? b.x + b.w + u.gutter - v.w : undefined;
    if (to === undefined) return;
    v.x = Math.max(0, to);
    pills.current?.scrollTo({ x: v.x, animated: glides() });
  };
  const pick = useCallback(
    (i: number, now: boolean) => {
      if (rest.current !== undefined) clearTimeout(rest.current);
      rest.current = undefined;
      const n = seasons[i]?.number;
      if (n === undefined) return;
      if (now) onSeason(n);
      else
        rest.current = setTimeout(() => {
          rest.current = undefined;
          onSeason(n);
        }, motion.railRestMs);
    },
    [seasons, onSeason],
  );
  const selectedAt = Math.max(
    0,
    seasons.findIndex((s) => s.number === season),
  );

  // Latest callbacks for memoized rows.
  const latest = useRef(p);
  latest.current = p;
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
  const onFocusRow = useCallback((pos: number) => latest.current.onFocusRow(pos), []);

  // A list that arrives after its skeleton fades in.
  const waited = useRef(false);
  if (episodes === undefined) waited.current = true;
  const count = episodes ? episodes.length : 0;
  const shown = episodes ? episodes.slice(0, mountLimit) : [];
  const skeletons = Math.min(6, seasons.find((s) => s.number === season)?.episodeCount ?? 4);
  const still = stillSize(u);
  return (
    <View testID="title-episodes">
      {seasons.length ? (
        <FocusGroup focusKey="title-seasons" preferred={seasonKey(selectedAt)}>
          <ScrollView
            ref={pills}
            horizontal
            showsHorizontalScrollIndicator={false}
            scrollEventThrottle={64}
            onLayout={(e) => {
              pillView.current.w = e.nativeEvent.layout.width;
            }}
            onScroll={(e) => {
              pillView.current.x = e.nativeEvent.contentOffset.x;
            }}
            contentContainerStyle={{
              paddingLeft: u.gutter,
              paddingRight: u.gutter,
              paddingVertical: u.stacked ? 8 : u.ring + u.ringGap + u.lift + u.px(4),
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
                  label={s.name || (s.number === 0 ? t.specials : t.season.replace('{n}', String(s.number)))}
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
        </FocusGroup>
      ) : p.seasonsPending ? (
        <Pulse
          style={{
            flexDirection: 'row',
            paddingHorizontal: u.gutter,
            paddingVertical: u.stacked ? 8 : u.ring + u.ringGap + u.lift + u.px(4),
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
                  ep={ep}
                  pos={pos}
                  mark={marks[pos] ?? NONE}
                  sealed={!!p.resumes && ep.season === p.resumes.season && ep.episode === p.resumes.episode}
                  images={pos >= imagesFrom && pos <= imagesTo}
                  u={u}
                  onPlay={onPlay}
                  onSources={onSources}
                  onWatched={onWatched}
                  onFocusRow={onFocusRow}
                />
              ))}
              {count > shown.length ? <View style={{ height: (count - shown.length) * rowH }} /> : null}
            </FocusGroup>
          </Appear>
        )}
      </View>
    </View>
  );
});

const NONE: EpisodeMark = { watched: false };
