// The player's parts: the position bar, the end time of a paused file, the episodes sheet, the Up Next card and the live
// line (the panels of what plays are in Panels.tsx). They only show; the screen decides what they do.
import { memo, useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactElement } from 'react';
import { useLatest } from '../../nav';
import { StyleSheet, View, type GestureResponderEvent, type HostInstance } from 'react-native';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { Episode, Season, Segment, Title } from '@monktv/catalog';
import { clock, episodeCode, formatRuntime, formatTime, timeLeft, upcomingDate, useLang, useStrings } from '../../i18n';
import { usePlayback, type NextEpisode } from '../../play';
import { platform } from '../../platform';
import { getCatalog, stillToAir } from '../../state';
import type { EpisodeRef } from '../../play';
import { orderedSeasons } from '../title/logic';
import { strings as titleStrings } from '../title/strings';
import {
  tabular,
  Busy,
  font,
  Button,
  Chip,
  FocusGroup,
  FocusList,
  Icon,
  MotionPressable,
  MotionView,
  Pressable,
  Img,
  Line,
  Progress,
  Ring,
  SealNumber,
  LineBox,
  ScrollPage,
  Sheet,
  Text,
  createListFocus,
  doesFocusableExist,
  getCurrentFocusKey,
  color,
  lineStyles,
  media,
  setFocus,
  themed,
  useFrom,
  useLift,
  usePress,
  useUi,
  type AppTextProps,
  pe,
  type IconName,
  type Ui,
  linePitch,
} from '../../ui';
import { LIVE_GAP_S, UP_NEXT_S, createCountdown, endsAt, untilNextMinute } from './model';
import { strings } from './strings';

// ── Bars ──

const bars = themed((u: Ui) => ({
  // The track: thin, thicker under the remote's focus or a finger.
  track: u.stacked ? 4 : Math.max(3, u.px(5)),
  trackOn: u.stacked ? 7 : Math.max(6, u.px(10)),
  knob: u.size(14, 20),
  hit: { height: u.size(36, 40), justifyContent: 'center' as const },
  // The bar's box, inside the focus ring: room at each end for the knob and a gap, so the ring never touches it.
  box: {
    flex: 1,
    height: u.size(36, 40),
    justifyContent: 'center' as const,
    paddingHorizontal: u.size(14, 20),
  },
  row: { flexDirection: 'row' as const, alignItems: 'center' as const },
  // At least a short time's room, so the bar keeps its place; longer times ("−1:20:15") widen it, never cut.
  time: { minWidth: u.size(56, 130), flexShrink: 0, ...tabular },
  gap: u.size(10, 20),
}));

/** The line of a file's position (docs/design.md › Seek bar): Paper on a line2 track; focused (`on`), the knob, a
 *  round Seal disc with a Paper edge (you move what plays), and on a TV the time above it. */
const SeekTrack = memo(function SeekTrack({
  value,
  on,
  label,
}: {
  value: number;
  on: boolean;
  label?: string;
}): ReactElement {
  const u = useUi();
  const st = bars(u);
  const h = on ? st.trackOn : st.track;
  const k = st.knob;
  const pct = `${Math.round(Math.max(0, Math.min(1, value)) * 1000) / 10}%`;
  return (
    <View style={{ height: Math.max(h, k), justifyContent: 'center' }}>
      <View style={{ height: h, borderRadius: h, backgroundColor: media.line2, overflow: 'hidden' }}>
        <View
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            width: pct,
            borderRadius: h,
            backgroundColor: media.bone,
          }}
        />
      </View>
      <View
        style={[
          {
            position: 'absolute',
            left: pct,
            marginLeft: -k / 2,
            width: k,
            height: k,
            borderRadius: k / 2,
            backgroundColor: media.accent,
            borderWidth: Math.max(2, u.px(4)),
            borderColor: media.bone,
            opacity: on ? 1 : 0,
          },
        ]}
      />
      {on && label && u.tv ? (
        <View
          style={[pe.none, { position: 'absolute', left: pct, bottom: k, width: u.px(240), marginLeft: -u.px(120) }]}
        >
          <Text variant="caption" style={{ textAlign: 'center', ...tabular }} testID="player-knob-time">
            {label}
          </Text>
        </View>
      ) : null}
    </View>
  );
});

/** Where a seek is going, shown instead of the position until it lands: the remote's pending one (`key`) or where a
 *  finger or the mouse is (`scrub`). A store: only the parts that show it render at each step, not the whole screen. */
export const seekTarget = createStore<{ key?: number; scrub?: number }>(() => ({}));

interface PositionProps {
  focusKey: string;
  /** OK on the bar. */
  onPress(): void;
  /** A finger or the mouse let go at `seconds`. */
  onSeek(seconds: number): void;
  /** A finger or the mouse is on the bar at `seconds` (undefined: it left); keeps the HUD up. */
  onScrub(seconds: number | undefined): void;
}

/** Where the file is (or where a seek is going: `seeking`) and its length, in whole seconds. */
function useAt(): { at: number; duration: number; seeking: boolean } {
  const target = useStore(seekTarget, (s) => s.scrub ?? s.key);
  const pos = usePlayback((s) => Math.floor(s.position));
  const duration = usePlayback((s) => Math.floor(s.duration));
  return { at: Math.min(duration, target ?? pos), duration, seeking: target !== undefined };
}

/** The position of a film or an episode, the only part that follows the time (about once a second): where it is, the
 *  bar and what is left ("−12:04"; a tap on it shows the whole length instead, and back). */
export const Position = memo(function Position({ focusKey, onPress, onSeek, onScrub }: PositionProps): ReactElement {
  const u = useUi();
  const st = bars(u);
  const t = useStrings(strings);
  const { at, duration } = useAt();
  const paused = usePlayback((s) => s.status === 'paused');
  const { ref, focused } = usePress({ focusKey, onPress });
  const [total, setTotal] = useState(false);
  const [held, setHeld] = useState(false);
  const value = duration > 0 ? at / duration : 0;
  // Read from across a room on a TV: body size, bone.
  const time = u.stacked ? 'caption' : 'body';

  // Touch and mouse: where the finger is. Measured in the window, where the touch is.
  const box = useRef({ x: 0, width: 0 });
  const host = useRef<HostInstance>(null);
  const measure = (): void => {
    host.current?.measureInWindow((x, _y, width) => {
      box.current = { x, width };
    });
  };
  const seconds = (e: GestureResponderEvent): number | undefined => {
    const { x, width } = box.current;
    const px = e.nativeEvent.pageX;
    return width > 0 && duration > 0 && px !== undefined
      ? Math.round(Math.min(1, Math.max(0, (px - x) / width)) * duration)
      : undefined;
  };
  return (
    <View testID="player-position" style={st.row}>
      <Text variant={time} style={st.time} numberOfLines={1} testID="player-time">
        {clock(at)}
      </Text>
      <View
        ref={ref as never}
        style={[st.box, { marginHorizontal: st.gap }]}
        accessibilityRole="adjustable"
        accessibilityLabel={`${clock(at)} / ${clock(duration)}${paused ? `, ${t.paused}` : ''}`}
      >
        <View
          ref={host}
          onLayout={measure}
          style={st.hit}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderTerminationRequest={() => false}
          onResponderGrant={(e) => {
            measure();
            setHeld(true);
            onScrub(seconds(e));
          }}
          onResponderMove={(e) => onScrub(seconds(e))}
          onResponderRelease={(e) => {
            setHeld(false);
            const s = seconds(e);
            onScrub(undefined);
            if (s !== undefined) onSeek(s);
          }}
          onResponderTerminate={() => {
            setHeld(false);
            onScrub(undefined);
          }}
        >
          <SeekTrack value={value} on={focused || held} label={clock(at)} />
        </View>
        <Ring u={u} radius={u.radius.pill} on={focused} />
      </View>
      <Pressable
        onPress={() => setTotal((v) => !v)}
        focusable={false}
        accessibilityLabel={total ? t.remaining : t.length}
        testID="player-left"
      >
        <Text variant={time} tone="ash" style={[st.time, { textAlign: 'right' }]} numberOfLines={1}>
          {duration <= 0 ? '' : total ? clock(duration) : `−${clock(Math.max(0, duration - at))}`}
        </Text>
      </Pressable>
    </View>
  );
});

/** The bar alone while the remote seeks with the HUD hidden (not focusable: the screen has the keys). */
export const SeekStrip = memo(function SeekStrip(): ReactElement {
  const u = useUi();
  const st = bars(u);
  const { at, duration, seeking } = useAt();
  const time = u.stacked ? 'caption' : 'body';
  return (
    <View testID="player-seekstrip" style={st.row}>
      <Text variant={time} style={st.time} numberOfLines={1}>
        {clock(at)}
      </Text>
      <View style={[st.box, { marginHorizontal: st.gap }]}>
        <SeekTrack value={duration > 0 ? at / duration : 0} on={seeking} label={clock(at)} />
      </View>
      <Text variant={time} tone="ash" style={[st.time, { textAlign: 'right' }]} numberOfLines={1}>
        {duration > 0 ? `−${clock(Math.max(0, duration - at))}` : ''}
      </Text>
    </View>
  );
});

// ── The HUD's buttons: icons, the label of the focused one above it ──

export const HudIcon = memo(function HudIcon({
  icon,
  label,
  onPress,
  focusKey,
  testID,
  big,
  on,
  end,
}: {
  icon: IconName;
  label: string;
  onPress(): void;
  focusKey?: string;
  testID?: string;
  /** Play/pause in the middle of a touch screen. */
  big?: boolean;
  /** Its panel is open: marked, so the bar shows where Back returns. */
  on?: boolean;
  /** Against the screen's right edge: the label grows to the left. */
  end?: boolean | undefined;
}): ReactElement {
  const u = useUi();
  const { ref, focused, pressed, onPressIn, onPressOut, press, onHoverIn, onHoverOut } = usePress({
    onPress,
    focusKey,
  });
  const d = big ? u.size(64, 96) : u.size(40, 60);
  const lit = focused || pressed;
  const moved = useLift(u, focused, pressed, true);
  return (
    <MotionPressable
      ref={ref}
      onPress={press}
      onHoverIn={onHoverIn}
      onHoverOut={onHoverOut}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      ripple="borderless"
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID ?? focusKey}
      style={[
        {
          width: d,
          height: d,
          borderRadius: d / 2,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: lit ? media.solid : on ? media.cardFocus : big ? media.scrim : 'transparent',
          borderWidth: 1,
          borderColor: lit ? media.solid : big ? media.hairline : 'transparent',
        },
        moved as object,
      ]}
    >
      <Icon name={icon} size={Math.round(d * (big ? 0.46 : 0.5))} color={lit ? media.onSolid : media.bone} />
      <Ring u={u} radius={d / 2} on={focused} />
      {focused && !u.stacked ? (
        <View
          style={[
            pe.none,
            { position: 'absolute', bottom: d + u.px(10), [end ? 'right' : 'left']: 0, width: u.px(480) },
          ]}
        >
          <Text
            variant="caption"
            numberOfLines={1}
            style={{
              alignSelf: end ? 'flex-end' : 'flex-start',
              paddingHorizontal: u.px(14),
              paddingVertical: u.px(5),
              borderRadius: u.radius.pill,
              backgroundColor: media.scrim,
              overflow: 'hidden',
            }}
            testID="player-hint"
          >
            {label}
          </Text>
        </View>
      ) : null}
    </MotionPressable>
  );
});

/** "Ends 22:47": when a paused film or episode ends if played on from where a seek is going or the position.
 *  Mounted only while paused: its one timer wakes when that minute turns, so playing costs nothing. */
export const EndsAt = memo(function EndsAt({ variant }: { variant: AppTextProps['variant'] }): ReactElement | null {
  const t = useStrings(strings);
  const lang = useLang();
  const { at, duration } = useAt();
  const [, tick] = useReducer((n: number) => n + 1, 0);
  const end = endsAt(Date.now(), at, duration);
  useEffect(() => {
    if (end === undefined) return undefined;
    const timer = setTimeout(tick, untilNextMinute(end) + 50);
    return () => clearTimeout(timer);
  });
  if (end === undefined) return null;
  return (
    <Text variant={variant} tone="ash" numberOfLines={1} style={tabular} testID="player-ends">
      {t.endsAt.replace('{t}', formatTime(Math.floor(end / 1000), lang))}
    </Text>
  );
});

// ── Episodes ──

const EP = 'player-ep';
const SEASON = 'player-season';
/** Keys of the sheet's own controls (the focus is inside when it is on one). */
const inSheet = (k: string | undefined): k is string => !!k && (k.indexOf(`${EP}-`) === 0 || k.indexOf(SEASON) === 0);

/** One episode in the list: fixed height (the list mounts only the rows around what shows), its number in a square,
 *  sealed on the one that plays (docs/design.md › One red). */
const EpisodeCell = memo(function EpisodeCell({
  n,
  label,
  airs,
  playing,
  focused,
  height,
  testID,
}: {
  n: number;
  label: string;
  /** Still to air: its day, in the ash of what does not play. */
  airs: string | undefined;
  playing: boolean;
  focused: boolean;
  height: number;
  testID: string;
}): ReactElement {
  const u = useUi();
  const st = lineStyles(u);
  return (
    <LineBox focused={focused} height={height}>
      <View style={{ marginRight: st.check.marginLeft }}>
        <SealNumber n={n} size={u.size(28, 44)} sealed={playing} testID={testID} />
      </View>
      <Text
        variant="body"
        {...(airs ? { tone: 'ash' as const } : {})}
        numberOfLines={1}
        style={{ flex: 1, minWidth: 0, ...font('500') }}
      >
        {label}
      </Text>
      {airs ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 0, marginLeft: u.size(10, 20) }}>
          <Icon name="calendar" size={u.size(14, 24)} color={color.ash} />
          <Text variant="caption" tone="ash" numberOfLines={1} style={{ marginLeft: u.size(4, 8) }}>
            {airs}
          </Text>
        </View>
      ) : null}
    </LineBox>
  );
});

/** The seasons and episodes of the show, from the catalog (metadata only). Browsing opens nothing; picking an episode
 *  is the screen's (the normal play path). The focus starts on the episode that plays. With more than one season, the
 *  first line opens the list of seasons in its place (a show can have twenty; Back goes back to the episodes). A season
 *  can have hundreds of episodes: the list mounts only the rows around what shows. */
export function EpisodesSheet({
  title,
  at,
  onPick,
  onClose,
}: {
  title: Title;
  /** The episode that plays (or opens). */
  at: EpisodeRef;
  onPick(ep: EpisodeRef): void;
  onClose(): void;
}): ReactElement {
  const u = useUi();
  const lang = useLang();
  const t = useStrings(strings);
  const tt = titleStrings[lang];
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [season, setSeason] = useState(at.season);
  const [choosing, setChoosing] = useState(false);
  /** The focus goes to the season line rather than to the episode that plays (back from the list of seasons). */
  const [toLine, setToLine] = useState(false);
  /** null: the catalog failed. */
  const [eps, setEps] = useState<{ season: number; list: Episode[] | null } | undefined>();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    getCatalog()
      .title(title.id, ctl.signal)
      .then(
        (d) => setSeasons(orderedSeasons(d.seasons)),
        () => undefined,
      );
    return () => ctl.abort();
  }, [title.id]);
  useEffect(() => {
    const ctl = new AbortController();
    getCatalog()
      .episodes(title.id, season, ctl.signal)
      .then(
        (list) => setEps({ season, list }),
        () => {
          if (!ctl.signal.aborted) setEps({ season, list: null });
        },
      );
    return () => ctl.abort();
  }, [title.id, season, tries]);
  const list = eps && eps.season === season ? eps.list : undefined;
  const playingAt = list && season === at.season ? list.findIndex((e) => e.episode === at.episode) : -1;
  const multi = seasons.length > 1;

  const focus = useMemo(() => createListFocus(EP), []);
  // Where the focus belongs: the season chosen, the episode that plays, Retry, the season line, the first episode.
  const first = choosing
    ? `${SEASON}-${season}`
    : list === null
      ? `${EP}-retry`
      : playingAt >= 0 && !toLine
        ? `${EP}-${playingAt}`
        : multi
          ? SEASON
          : list && list.length
            ? `${EP}-0`
            : undefined;
  // It goes there when it is on none of the sheet's controls (the sheet itself at first, or a line that went away), or
  // from the season line to the episode that plays once listed. The sheet's lines mount and unmount a few frames late.
  useEffect(() => {
    if (!first) return undefined;
    const pos = first.indexOf(`${EP}-`) === 0 ? Number(first.slice(EP.length + 1)) : NaN;
    let n = 0,
      raf = 0;
    const tick = (): void => {
      const cur = getCurrentFocusKey();
      if (cur === first) return;
      const lost = !inSheet(cur) || !doesFocusableExist(cur) || (cur === SEASON && pos >= 0);
      if (lost && pos >= 0) return focus.want(pos);
      if (lost && doesFocusableExist(first)) return void setFocus(first);
      if (++n < 30) raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [first]);

  const nameOf = (n: number): string => {
    const x = seasons.find((y) => y.number === n);
    return (x && x.name) || (n === 0 ? tt.specials : tt.season.replace('{n}', String(n)));
  };
  const gap = u.size(8, 16);
  const rowH = lineStyles(u).line.minHeight;
  const renderCell = useCallback(
    ({ item, pos, focused }: { item: Episode; pos: number; focused: boolean }) => (
      <EpisodeCell
        n={item.episode}
        // The season is the line above (or the show has one): the number says the episode.
        label={item.name || episodeCode(item.season, item.episode)}
        airs={upcomingDate(item.airDate, lang)}
        playing={item.season === at.season && item.episode === at.episode}
        focused={focused}
        height={rowH}
        testID={`${EP}-n-${pos}`}
      />
    ),
    [at.season, at.episode, rowH, lang],
  );
  const pick = useCallback(
    (e: Episode) => {
      if (!stillToAir(e.airDate)) onPick({ season: e.season, episode: e.episode });
    },
    [onPick],
  );
  const rows = choosing ? seasons.length : (list ? Math.max(1, list.length) : 2) + (multi ? 1 : 0);
  const phoneH = Math.min(Math.round(u.height * 0.6), rows * (rowH + gap) + gap);
  return (
    <Sheet
      overVideo
      title={t.episodes}
      icon="episodes"
      subtitle={title.name}
      focusKey="player-episodes-sheet"
      // Back from the list of seasons goes back to the episodes.
      onClose={
        choosing
          ? () => {
              setToLine(true);
              setChoosing(false);
            }
          : onClose
      }
      testID="player-episodes-sheet"
    >
      {/* A phone: as tall as the rows, up to most of the screen, less where the sheet has no room (on its side). */}
      <View style={u.stacked ? { height: phoneH, flexShrink: 1 } : { flex: 1 }}>
        {choosing ? (
          <ScrollPage fit peek={linePitch(u)}>
            {seasons.map((x) => (
              <Line
                key={x.number}
                label={nameOf(x.number)}
                selected={x.number === season}
                focusKey={`${SEASON}-${x.number}`}
                testID={`${SEASON}-${x.number}`}
                onPress={() => {
                  setToLine(x.number !== at.season);
                  setSeason(x.number);
                  setChoosing(false);
                }}
              />
            ))}
          </ScrollPage>
        ) : (
          <>
            {multi ? (
              <FocusGroup style={{ marginBottom: gap }}>
                <Line
                  label={nameOf(season)}
                  chevron
                  focusKey={SEASON}
                  testID={SEASON}
                  onPress={() => setChoosing(true)}
                />
              </FocusGroup>
            ) : null}
            {list === null ? (
              <View>
                <Text variant="body" tone="ash" style={{ marginBottom: gap }}>
                  {tt.episodesFailed}
                </Text>
                <FocusGroup style={{ flexDirection: 'row' }}>
                  <Button
                    label={tt.retry}
                    focusKey={`${EP}-retry`}
                    testID={`${EP}-retry`}
                    onPress={() => setTries((n) => n + 1)}
                  />
                </FocusGroup>
              </View>
            ) : list ? (
              // Rows as wide as the season line; the inset keeps room for the focus ring.
              <View style={{ flex: 1, marginHorizontal: -(u.ring + u.ringGap) }}>
                <FocusList
                  key={season}
                  items={list}
                  itemHeight={rowH + gap}
                  focus={focus}
                  renderCell={renderCell}
                  onPress={pick}
                  inset={u.ring + u.ringGap}
                  radius={u.radius.panel}
                  testID="player-ep-list"
                  initialIndex={playingAt}
                />
              </View>
            ) : (
              <View style={{ marginVertical: gap, alignItems: 'center' }}>
                <Busy size={u.size(24, 40)} />
              </View>
            )}
          </>
        )}
      </View>
    </Sheet>
  );
}

// ── Up Next ──

export const UP_NEXT_PLAY = 'player-upnext-play';

interface UpNextProps {
  ep: NextEpisode;
  /** The episode's still, else the show's backdrop. */
  art: string | undefined;
  /** Count down from UP_NEXT_S and play at 0 (Settings › Playback › Next episode automatically). */
  countdown: boolean;
  onPlay(): void;
  onCancel(): void;
}

/** Seconds left before the next episode plays, from UP_NEXT_S; at 0 `done` runs once. It counts only while `on`, the
 *  caller mounted and the app shown: a hidden app stops it, and it starts again from UP_NEXT_S when shown. */
export function useNextCountdown(on: boolean, done: () => void): number {
  const [left, setLeft] = useState(UP_NEXT_S);
  const playNow = useLatest(done);
  useEffect(() => {
    if (!on) return undefined;
    let c: { stop(): void } | undefined;
    const start = (): void => {
      c?.stop();
      c = createCountdown({ seconds: UP_NEXT_S, onTick: setLeft, onDone: () => playNow.current() });
    };
    if (platform.visible) start();
    const off = platform.onVisibility((v) => {
      if (v) start();
      else {
        c?.stop();
        c = undefined;
        setLeft(UP_NEXT_S);
      }
    });
    return () => {
      off();
      c?.stop();
    };
  }, [on]);
  return left;
}

/** The next episode, Play and Cancel, counting down (useNextCountdown) when `countdown`. The screen makes Play and
 *  Cancel happen once. */
export function UpNext({ ep, art, countdown, onPlay, onCancel }: UpNextProps): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const left = useNextCountdown(countdown, onPlay);

  const artW = u.size(136, 272);
  const artH = Math.round((artW * 9) / 16);
  const gap = u.size(12, 24);
  const code = episodeCode(ep.season, ep.episode);
  return (
    <View
      testID="player-upnext"
      accessibilityRole="alert"
      style={[
        {
          width: u.stacked ? Math.min(u.width - 2 * u.gutter, 440) : u.px(680),
          padding: u.size(14, 28),
          borderRadius: u.radius.panel,
          backgroundColor: media.scrim,
          borderWidth: 1,
          borderColor: media.hairline,
        },
      ]}
    >
      <View style={{ flexDirection: 'row' }}>
        <View
          style={{
            width: artW,
            height: artH,
            borderRadius: u.radius.poster,
            overflow: 'hidden',
            backgroundColor: media.stone,
            marginRight: gap,
          }}
        >
          <Img uri={art} width={artW} height={artH} />
          {countdown ? (
            <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
              <Progress value={(UP_NEXT_S - left) / UP_NEXT_S} onArt />
            </View>
          ) : null}
        </View>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text variant="label" style={{ color: media.bone, flexShrink: 1 }} numberOfLines={1}>
              {t.upNext}
            </Text>
            {countdown ? (
              <Text
                variant="caption"
                tone="ash"
                numberOfLines={1}
                style={{ marginLeft: u.size(8, 14), flexShrink: 0, ...tabular }}
                testID="player-upnext-countdown"
              >
                {t.startsIn.replace('{n}', String(left))}
              </Text>
            ) : null}
          </View>
          <Text variant="heading" numberOfLines={2} style={{ marginTop: u.size(4, 8) }} testID="player-upnext-name">
            {ep.name ? `${code} · ${ep.name}` : code}
          </Text>
        </View>
      </View>
      <FocusGroup
        boundary
        focusKey="player-upnext"
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', marginTop: gap }}
      >
        {/* The primary action on the right of the secondary one (the focus starts on it). */}
        <Button label={t.cancel} focusKey="player-upnext-cancel" testID="player-upnext-cancel" onPress={onCancel} />
        <View style={{ width: u.size(10, 20) }} />
        <Button play label={t.playNow} focusKey={UP_NEXT_PLAY} testID={UP_NEXT_PLAY} onPress={onPlay} />
      </FocusGroup>
    </View>
  );
}

// ── Live ──

/** The LIVE stamp; paused or 10 s behind, its outline and how far behind it plays ("−0:42"). */
export const LiveBadge = memo(function LiveBadge(): ReactElement {
  const t = useStrings(strings);
  const behind = usePlayback((s) => (s.status === 'paused' || s.behind >= LIVE_GAP_S ? Math.floor(s.behind) : -1));
  const u = useUi();
  if (behind < 0) return <Chip label={t.live} tone="live" testID="player-live" />;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Chip label={t.live} tone="behind" testID="player-not-live" />
      {behind > 0 ? (
        <Text
          variant="caption"
          style={{ ...font('700'), ...tabular, marginLeft: u.size(8, 14) }}
          accessibilityLabel={t.behind.replace('{t}', clock(behind))}
          testID="player-behind"
        >
          {`−${clock(behind)}`}
        </Text>
      ) : null}
    </View>
  );
});

/** The programme on air where the picture is (behind live counted): its line and "−33 min", as a film's bar. Moves every
 *  10 s while `on`. */
export const LiveLine = memo(function LiveLine({
  start,
  end,
  on,
}: {
  start: number;
  end: number;
  on: boolean;
}): ReactElement {
  const u = useUi();
  const lang = useLang();
  const behind = usePlayback((s) => Math.floor(s.behind));
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    if (!on) return undefined;
    setNow(Date.now() / 1000);
    const id = setInterval(() => setNow(Date.now() / 1000), 10_000);
    return () => clearInterval(id);
  }, [on]);
  const total = Math.max(1, end - start);
  const at = Math.max(0, Math.min(total, now - behind - start));
  const left = Math.max(1, Math.ceil((total - at) / 60));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ flex: 1 }}>
        <Progress value={at / total} />
      </View>
      <Text
        variant="caption"
        tone="ash"
        style={{ marginLeft: u.size(10, 20), ...tabular }}
        accessibilityLabel={timeLeft(left, lang, true)}
        testID="player-programme-time"
      >
        {`−${formatRuntime(left, lang)}`}
      </Text>
    </View>
  );
});

// ── Skip ──

/** Skip intro, recap or credits, Next episode (and Back to live): a scrim pill, solid under the remote's focus. On
 *  touch and with a mouse, a line under it runs out with the segment. `compact`: the desktop's small window's. */
export function SkipPill({
  seg,
  icon = 'next',
  label,
  focusKey,
  onPress,
  compact,
}: {
  seg?: Segment;
  icon?: IconName;
  label: string;
  focusKey: string;
  onPress(): void;
  compact?: boolean;
}): ReactElement {
  const u = useUi();
  const { ref, focused, pressed, onPressIn, onPressOut, press, onHoverIn, onHoverOut } = usePress({
    onPress,
    focusKey,
  });
  const moved = useLift(u, focused, pressed, true);
  const enter = useFrom({ opacity: 0, scale: 0.9 }, 240);
  const left = usePlayback((s) =>
    u.tv || !seg || !(seg.end > seg.start)
      ? 1
      : Math.round(Math.max(0, Math.min(1, (seg.end - s.position) / (seg.end - seg.start))) * 50) / 50,
  );
  const lit = focused || pressed;
  return (
    <MotionView style={enter as object}>
      <MotionPressable
        ref={ref}
        onPress={press}
        onHoverIn={onHoverIn}
        onHoverOut={onHoverOut}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        accessibilityRole="button"
        accessibilityLabel={label}
        testID={focusKey}
        style={[
          {
            flexDirection: 'row',
            alignItems: 'center',
            height: compact ? 32 : u.size(44, 68),
            paddingHorizontal: compact ? 12 : u.size(18, 32),
            borderRadius: u.radius.pill,
            backgroundColor: lit ? media.solid : media.scrim,
            borderWidth: 1,
            borderColor: lit ? media.solid : media.line2,
          },
          moved as object,
        ]}
      >
        <Icon name={icon} size={compact ? 16 : u.size(18, 28)} color={lit ? media.onSolid : media.bone} />
        <Text
          variant={compact ? 'label' : 'button'}
          numberOfLines={1}
          style={{ marginLeft: compact ? 6 : u.size(8, 14), color: lit ? media.onSolid : media.bone }}
        >
          {label}
        </Text>
        {!u.tv && left < 1 ? (
          // Clipped to the pill's shape apart from the focus ring, which draws outside it.
          <View style={[pe.none, StyleSheet.absoluteFill, { borderRadius: u.radius.pill, overflow: 'hidden' }]}>
            <View
              style={{
                position: 'absolute',
                left: 0,
                bottom: 0,
                height: 3,
                width: `${left * 100}%`,
                backgroundColor: lit ? media.onSolid : media.bone,
                opacity: 0.24,
              }}
            />
          </View>
        ) : null}
        <Ring u={u} radius={u.radius.pill} on={focused} />
      </MotionPressable>
    </MotionView>
  );
}
