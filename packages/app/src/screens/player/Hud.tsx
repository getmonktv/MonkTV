// The player's parts: the position bar, the end time of a paused file, the audio and subtitle sheet, the episodes
// sheet, the Playback sheet, the Up Next card and the live line. They only show; the screen decides what they do.
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { StyleSheet, View, type GestureResponderEvent, type HostInstance } from 'react-native';
import { useStore } from 'zustand';
import type { Episode, Season, Segment, Title } from '@monktv/catalog';
import type { Adjustments, Fit, PlaybackState, SubtitleStyle, Track } from '@monktv/player/types';
import type { Key } from '@monktv/platform/types';
import { clock, episodeCode, formatTime, useLang, useStrings } from '../../i18n';
import { controls, playback, subtitleLanguages, usePlayback, type NextEpisode } from '../../play';
import { platform } from '../../platform';
import { videoBox } from '../../shell/video';
import { getCatalog, settings, useSettings } from '../../state';
import { orderedSeasons, type EpisodeRef } from '../title/logic';
import { strings as titleStrings } from '../title/strings';
import {
  Busy,
  font,
  Button,
  Chip,
  FocusGroup,
  FocusList,
  Icon,
  IconButton,
  MotionPressable,
  MotionView,
  Pressable,
  Img,
  Line,
  LineLook,
  Progress,
  Ring,
  ScrollPage,
  Segmented,
  ringRoom,
  Sheet,
  Text,
  color,
  createListFocus,
  doesFocusableExist,
  getCurrentFocusKey,
  lineStyles,
  media,
  setFocus,
  themed,
  useFrom,
  useLift,
  usePress,
  useUi,
  type AppTextProps,
  type IconName,
  type Ui,
} from '../../ui';
import {
  AUDIO_DELAY,
  SPEED,
  SUB_POSITION,
  SUB_SIZE,
  TEXT_DELAY,
  LIVE_GAP_S,
  UP_NEXT_S,
  canStep,
  createCountdown,
  delayText,
  endsAt,
  step,
  untilNextMinute,
  type Steps,
} from './model';
import { strings } from './strings';
import { trackItems, trackTitle, type Item } from './tracks';

/** react-native-web applies pointerEvents only from created styles, not from inline ones. */
export const pe = StyleSheet.create({ none: { pointerEvents: 'none' }, boxNone: { pointerEvents: 'box-none' } });

// ── Bars ──

const bars = themed((u: Ui) => ({
  // The track: thin, thicker under the remote's focus or a finger.
  track: u.stacked ? 4 : Math.max(3, u.px(5)),
  trackOn: u.stacked ? 7 : Math.max(6, u.px(10)),
  knob: u.stacked ? 14 : u.px(20),
  hit: { height: u.stacked ? 36 : u.px(40), justifyContent: 'center' as const },
  // The bar's box, inside the focus ring: room at each end for the knob and a gap, so the ring never touches it.
  box: {
    flex: 1,
    height: u.stacked ? 36 : u.px(40),
    justifyContent: 'center' as const,
    paddingHorizontal: u.stacked ? 14 : u.px(20),
  },
  row: { flexDirection: 'row' as const, alignItems: 'center' as const },
  // At least a short time's room, so the bar keeps its place; longer times ("−1:20:15") widen it, never cut.
  time: { minWidth: u.stacked ? 56 : u.px(130), flexShrink: 0, fontVariant: ['tabular-nums' as const] },
  gap: u.stacked ? 10 : u.px(20),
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
          <Text
            variant="caption"
            style={{ textAlign: 'center', fontVariant: ['tabular-nums'] }}
            testID="player-knob-time"
          >
            {label}
          </Text>
        </View>
      ) : null}
    </View>
  );
});

interface PositionProps {
  focusKey: string;
  /** Where a seek is going (shown instead of the position until it lands). */
  target: number | undefined;
  /** OK on the bar. */
  onPress(): void;
  /** A finger or the mouse let go at `seconds`. */
  onSeek(seconds: number): void;
  /** A finger or the mouse is on the bar at `seconds` (undefined: it left); keeps the HUD up. */
  onScrub(seconds: number | undefined): void;
}

/** Where the file is (or where a seek is going) and its length, in whole seconds. */
function useAt(target: number | undefined): { at: number; duration: number } {
  const pos = usePlayback((s) => Math.floor(s.position));
  const duration = usePlayback((s) => Math.floor(s.duration));
  return { at: Math.min(duration, target ?? pos), duration };
}

/** The position of a film or an episode, the only part that follows the time (about once a second): where it is, the
 *  bar and what is left ("−12:04"; a tap on it shows the whole length instead, and back). */
export const Position = memo(function Position({
  focusKey,
  target,
  onPress,
  onSeek,
  onScrub,
}: PositionProps): ReactElement {
  const u = useUi();
  const st = bars(u);
  const t = useStrings(strings);
  const { at, duration } = useAt(target);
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
export const SeekStrip = memo(function SeekStrip({ target }: { target: number | undefined }): ReactElement {
  const u = useUi();
  const st = bars(u);
  const { at, duration } = useAt(target);
  const time = u.stacked ? 'caption' : 'body';
  return (
    <View testID="player-seekstrip" style={st.row}>
      <Text variant={time} style={st.time} numberOfLines={1}>
        {clock(at)}
      </Text>
      <View style={[st.box, { marginHorizontal: st.gap }]}>
        <SeekTrack value={duration > 0 ? at / duration : 0} on={target !== undefined} label={clock(at)} />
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
}: {
  icon: IconName;
  label: string;
  onPress(): void;
  focusKey?: string;
  testID?: string;
  /** Play/pause in the middle of a touch screen. */
  big?: boolean;
}): ReactElement {
  const u = useUi();
  const { ref, focused, pressed, onPressIn, onPressOut, press } = usePress({ onPress, focusKey });
  const d = big ? (u.stacked ? 64 : u.px(96)) : u.stacked ? 40 : u.px(60);
  const lit = focused || pressed;
  const moved = useLift(u, focused, pressed, true);
  return (
    <MotionPressable
      ref={ref}
      onPress={press}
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
          backgroundColor: lit ? media.solid : big ? media.scrim : 'transparent',
          borderWidth: 1,
          borderColor: lit ? media.solid : big ? media.hairline : 'transparent',
        },
        moved as object,
      ]}
    >
      <Icon name={icon} size={Math.round(d * (big ? 0.46 : 0.5))} color={lit ? media.onSolid : media.bone} />
      <Ring u={u} radius={d / 2} on={focused} />
      {focused && !u.stacked ? (
        <View style={[pe.none, { position: 'absolute', bottom: d + u.px(10), left: 0, width: u.px(480) }]}>
          <Text
            variant="caption"
            numberOfLines={1}
            style={{
              alignSelf: 'flex-start',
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

/** "Ends at 22:47": when a paused film or episode ends if played on from `target` (a seek on its way) or the position.
 *  Mounted only while paused: its one timer wakes when that minute turns, so playing costs nothing. */
export const EndsAt = memo(function EndsAt({
  target,
  variant,
}: {
  target: number | undefined;
  variant: AppTextProps['variant'];
}): ReactElement | null {
  const t = useStrings(strings);
  const lang = useLang();
  const pos = usePlayback((s) => Math.floor(s.position));
  const duration = usePlayback((s) => Math.floor(s.duration));
  const [, tick] = useReducer((n: number) => n + 1, 0);
  const end = endsAt(Date.now(), target ?? pos, duration);
  useEffect(() => {
    if (end === undefined) return undefined;
    const timer = setTimeout(tick, untilNextMinute(end) + 50);
    return () => clearTimeout(timer);
  });
  if (end === undefined) return null;
  return (
    <Text variant={variant} tone="ash" numberOfLines={1} testID="player-ends">
      {t.endsAt.replace('{t}', formatTime(Math.floor(end / 1000), lang))}
    </Text>
  );
});

// ── Audio and subtitles ──

const sameList = (a: Track[], b: Track[]): boolean =>
  a === b ||
  (a.length === b.length &&
    a.every((x, i) => x.id === b[i]!.id && x.label === b[i]!.label && x.language === b[i]!.language));
const sameTracks = (a: TrackState, b: TrackState): boolean =>
  sameList(a.audio, b.audio) && sameList(a.text, b.text) && a.audioId === b.audioId && a.textId === b.textId;
interface TrackState {
  audio: Track[];
  text: Track[];
  audioId?: string | undefined;
  textId?: string | null | undefined;
}
const trackState = (s: PlaybackState): TrackState => ({
  audio: s.audio,
  text: s.text,
  audioId: s.audioId,
  textId: s.textId,
});

/** Whether there is anything to choose. */
export function useHasTracks(): boolean {
  return usePlayback((s) => s.audio.length > 1 || s.text.length > 0);
}

/** A heading in the player's sheets; `first`: at the top, no space above. `height`: a list's fixed room for it (the text
 *  sits at its bottom). */
const heading = (u: Ui, text: string, first = false, height?: number): ReactNode => (
  <Text
    variant="heading"
    tone="ash"
    numberOfLines={height ? 1 : undefined}
    style={
      height
        ? { height, paddingTop: first ? 0 : u.stacked ? 14 : u.px(32), marginBottom: 0 }
        : { marginTop: first ? 0 : u.stacked ? 16 : u.px(36), marginBottom: u.stacked ? 8 : u.px(14) }
    }
  >
    {text}
  </Text>
);

/** Heights of the tracks sheet's rows (a Line with its note, spacing included) and of a heading above one. */
const trackSizes = (u: Ui) => ({
  row: u.stacked ? 64 : u.px(112),
  gap: u.stacked ? 8 : u.px(12),
  head: u.stacked ? 44 : u.px(80),
});

/** The audio and subtitle tracks (docs/design.md › Audio and subtitles): every row names its language, its kind and
 *  where it comes from; the profile's languages first, the others after, a long one collapsed. Only the rows in view
 *  are mounted (FocusList). `pass`: keys that go on to the player under it (CH± over a channel). */
export function TrackSheet({
  onClose,
  onUse,
  pass,
}: {
  onClose(): void;
  onUse(): void;
  pass: readonly Key[];
}): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const lang = useLang();
  const s = usePlayback(trackState, sameTracks);
  const textLanguages = useSettings((x) => x.textLanguages);
  const audioLanguages = useSettings((x) => x.audioLanguages);
  const langs = useMemo(() => subtitleLanguages({ textLanguages, audioLanguages }), [textLanguages, audioLanguages]);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const items = useMemo(() => trackItems(s, langs, lang, t, open), [s, langs, lang, t, open]);
  const focus = useMemo(() => createListFocus('player-track'), []);
  const sz = trackSizes(u);
  const first = useRef(-1);
  if (first.current < 0)
    first.current = Math.max(
      0,
      items.findIndex((x) => x.type === 'track' && x.kind === 'text' && x.selected),
    );
  useEffect(() => focus.want(first.current), [focus]);
  const heightOf = useCallback((x: Item) => sz.row + (x.head ? sz.head : 0), [sz.row, sz.head]);
  const renderAbove = useCallback(
    (x: Item, pos: number) => (x.head ? heading(u, x.head, pos === 0, sz.head) : null),
    [u, sz.head],
  );
  const renderCell = useCallback(
    ({ item, focused }: { item: Item; focused: boolean }) => (
      <View style={{ height: sz.row, paddingBottom: sz.gap }}>
        <LineLook
          label={item.title}
          {...(item.note ? { note: item.note } : {})}
          {...(item.type === 'track' ? { selected: item.selected } : { chevron: 'down' as const })}
          focused={focused}
          height={sz.row - sz.gap}
        />
      </View>
    ),
    [sz.row, sz.gap],
  );
  const onPress = useCallback(
    (x: Item) => {
      if (x.type === 'more') {
        setOpen((o) => new Set(o).add(x.group));
        return;
      }
      if (x.kind === 'audio') playback.selectAudio(x.id!);
      else playback.selectText(x.id);
      onUse();
    },
    [onUse],
  );
  return (
    <Sheet
      title={t.tracks}
      focusKey="player-tracks-sheet"
      initialFocus={`player-track-${first.current}`}
      onClose={onClose}
      pass={pass}
      testID="player-tracks-sheet"
    >
      {/* Into the sheet's padding by the ring's room, which the list keeps around its rows: they line up with the
          title, and the focus ring is not clipped. */}
      <View style={[u.stacked ? { height: Math.round(u.height * 0.5) } : { flex: 1 }, { margin: -ringRoom(u) }]}>
        <FocusList
          items={items}
          itemHeight={heightOf}
          focus={focus}
          renderAbove={renderAbove}
          renderCell={renderCell}
          onPress={onPress}
          initialIndex={first.current}
          inset={ringRoom(u)}
          testID="player-tracks-list"
        />
      </View>
    </Sheet>
  );
}

/** Phones, under the bar: the audio, the subtitles and the speed that play (a tap on the first two opens the tracks, on
 *  the speed the Playback sheet). */
export function TrackChips({ onTracks, onPlayback }: { onTracks(): void; onPlayback(): void }): ReactElement | null {
  const t = useStrings(strings);
  const lang = useLang();
  const s = usePlayback(trackState, sameTracks);
  const speed = usePlayback((x) => (controls.speed && !x.live && x.duration > 0 ? x.adjustments.speed : undefined));
  const name = (tr: Track | undefined, i: number): string => (tr ? trackTitle(tr, i, lang, t) : '');
  const ai = Math.max(
    0,
    s.audio.findIndex((a) => a.id === s.audioId),
  );
  const ti = s.text.findIndex((x) => x.id === s.textId);
  const chips: { key: string; icon: IconName; text: string; onPress(): void }[] = [];
  if (s.audio.length > 1)
    chips.push({ key: 'player-tracks', icon: 'sound', text: name(s.audio[ai], ai), onPress: onTracks });
  if (s.text.length)
    chips.push({
      key: chips.length ? 'player-subs-chip' : 'player-tracks',
      icon: 'tracks',
      text: ti >= 0 ? name(s.text[ti], ti) : `${t.subtitles}: ${t.off}`,
      onPress: onTracks,
    });
  if (speed !== undefined)
    chips.push({ key: 'player-speed-chip', icon: 'forward', text: `${speed}×`, onPress: onPlayback });
  if (!chips.length) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 2 }}>
      {chips.map((c, i) => (
        <View key={c.key} style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1 }}>
          {i ? (
            <View style={{ width: 3, height: 3, borderRadius: 2, backgroundColor: media.line2, marginHorizontal: 8 }} />
          ) : null}
          <Pressable
            onPress={c.onPress}
            accessibilityRole="button"
            accessibilityLabel={c.text}
            testID={c.key}
            focusable={false}
            style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8, flexShrink: 1 }}
          >
            <Icon name={c.icon} size={15} color={media.ash} />
            <Text variant="caption" tone="ash" numberOfLines={1} style={{ marginLeft: 5, flexShrink: 1 }}>
              {c.text}
            </Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

// ── Episodes ──

const EP = 'player-ep';
const SEASON = 'player-season';
/** Keys of the sheet's own controls (the focus is inside when it is on one). */
const inSheet = (k: string | undefined): k is string => !!k && (k.indexOf(`${EP}-`) === 0 || k.indexOf(SEASON) === 0);

/** One episode in the list: fixed height (the list mounts only the rows around what shows), checked when it plays. */
const EpisodeCell = memo(function EpisodeCell({
  label,
  playing,
  focused,
  height,
}: {
  label: string;
  playing: boolean;
  focused: boolean;
  height: number;
}): ReactElement {
  const u = useUi();
  const st = lineStyles(u);
  return (
    <View
      style={{
        height,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: st.line.paddingHorizontal,
        borderRadius: u.radius.panel,
        backgroundColor: color.stone,
      }}
    >
      <Text variant="body" numberOfLines={1} style={{ flex: 1, minWidth: 0, ...font('500') }}>
        {label}
      </Text>
      <View style={st.check}>{playing ? <Icon name="check" size={st.icon * 0.9} color={color.bone} /> : null}</View>
      <Ring u={u} radius={u.radius.panel} on={focused} />
    </View>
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
  const gap = u.stacked ? 8 : u.px(16);
  const rowH = lineStyles(u).line.minHeight;
  const renderCell = useCallback(
    ({ item, focused }: { item: Episode; focused: boolean }) => {
      const code = episodeCode(item.season, item.episode);
      return (
        <EpisodeCell
          label={item.name ? `${code}   ${item.name}` : code}
          playing={item.season === at.season && item.episode === at.episode}
          focused={focused}
          height={rowH}
        />
      );
    },
    [t, at.season, at.episode, rowH],
  );
  const pick = useCallback((e: Episode) => onPick({ season: e.season, episode: e.episode }), [onPick]);
  const rows = choosing ? seasons.length : (list ? Math.max(1, list.length) : 2) + (multi ? 1 : 0);
  const phoneH = Math.min(Math.round(u.height * 0.6), rows * (rowH + gap) + gap);
  return (
    <Sheet
      title={t.episodes}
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
          <ScrollPage fit>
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
                  testID="player-ep-list"
                  initialIndex={playingAt}
                />
              </View>
            ) : (
              <View style={{ marginVertical: gap, alignItems: 'center' }}>
                <Busy size={u.stacked ? 24 : u.px(40)} />
              </View>
            )}
          </>
        )}
      </View>
    </Sheet>
  );
}

// ── Playback: speed, picture, the subtitles' look and delay, the sound's delay ──
// Only what this build's engine can change (`controls`); speed only for files of known length. Speed and delays are this
// stream's (the next open starts from none), the picture stays until the app restarts, the subtitles' look is a setting.

function Stepper({
  id,
  label,
  value,
  steps,
  text,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  steps: Steps;
  text: string;
  onChange(v: number): void;
}): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const st = lineStyles(u);
  const size = u.stacked ? u.button : u.px(64);
  return (
    <View style={st.line} testID={id}>
      <View style={st.lineText}>
        <Text variant="body" numberOfLines={1} style={font('500')}>
          {label}
        </Text>
      </View>
      <IconButton
        icon="chevron-left"
        label={t.less.replace('{name}', label)}
        size={size}
        dim={!canStep(value, -1, steps)}
        focusKey={`${id}-less`}
        testID={`${id}-less`}
        onPress={() => onChange(step(value, -1, steps))}
      />
      <Text
        variant="body"
        numberOfLines={1}
        testID={`${id}-value`}
        style={{ width: u.stacked ? 76 : u.px(140), textAlign: 'center' }}
      >
        {text}
      </Text>
      <IconButton
        icon="chevron-right"
        label={t.more.replace('{name}', label)}
        size={size}
        dim={!canStep(value, 1, steps)}
        focusKey={`${id}-more`}
        testID={`${id}-more`}
        onPress={() => onChange(step(value, 1, steps))}
      />
    </View>
  );
}

function Choice<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: T;
  options: Record<T, string>;
  onChange(v: T): void;
}): ReactElement {
  const u = useUi();
  const st = lineStyles(u);
  // A phone puts the choices under the name, as wide as the line: three words do not fit beside it.
  return (
    <View style={[st.line, u.stacked ? { flexDirection: 'column', alignItems: 'stretch' } : null]} testID={id}>
      {/* Beside it (TV), the name keeps its width and the choices give way. */}
      <View style={u.stacked ? { marginBottom: 8 } : [st.lineText, { flexShrink: 0, flexBasis: 'auto' }]}>
        <Text variant="body" numberOfLines={1} style={font('500')}>
          {label}
        </Text>
      </View>
      <View style={u.stacked ? null : { width: u.px(420), flexShrink: 1 }}>
        <Segmented
          focusKey={id}
          value={value}
          onChange={onChange}
          options={(Object.keys(options) as T[]).map((k) => ({ id: k, label: options[k], testID: `${id}-${k}` }))}
        />
      </View>
    </View>
  );
}

const pct = (n: number): string => `${n} %`;

/** The Playback sheet. `pass`: keys that go on to the player under it (CH± over a channel). */
export function PlaybackSheet({
  onClose,
  onUse,
  pass,
}: {
  onClose(): void;
  onUse(): void;
  pass: readonly Key[];
}): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const a = usePlayback((s) => s.adjustments);
  // Speed: files of known length only (as the gate).
  const speed = usePlayback((s) => controls.speed && !s.live && s.duration > 0);
  const fit = useStore(videoBox, (s) => s.fit);
  const look = useSettings((s) => s.subtitleStyle);
  const styleTo = (patch: Partial<SubtitleStyle>): void => {
    settings.update({ subtitleStyle: { ...settings.getState().subtitleStyle, ...patch } });
    onUse();
  };
  const adjust = (patch: Partial<Adjustments>): void => {
    playback.adjust(patch);
    onUse();
  };
  const c = controls;
  const subtitles = c.subtitleSize || c.subtitlePosition || c.subtitleColor || c.subtitleBackground || c.textDelay;
  return (
    <Sheet
      title={t.playback}
      focusKey="player-playback-sheet"
      initialFocus={speed ? 'player-speed-less' : 'player-fit'}
      onClose={onClose}
      pass={pass}
      testID="player-playback-sheet"
    >
      <View style={u.stacked ? { height: Math.round(u.height * 0.6) } : { flex: 1 }}>
        <ScrollPage fit>
          {speed ? (
            <Stepper
              id="player-speed"
              label={t.speed}
              value={a.speed}
              steps={SPEED}
              text={`${a.speed}×`}
              onChange={(v) => adjust({ speed: v })}
            />
          ) : null}
          <Choice<Fit>
            id="player-fit"
            label={t.picture}
            value={fit}
            options={t.fits}
            onChange={(v) => {
              videoBox.setState({ fit: v });
              onUse();
            }}
          />
          {subtitles ? heading(u, t.subtitles) : null}
          {c.subtitleSize ? (
            <Stepper
              id="player-sub-size"
              label={t.size}
              value={look.size}
              steps={SUB_SIZE}
              text={pct(look.size)}
              onChange={(v) => styleTo({ size: v })}
            />
          ) : null}
          {c.subtitlePosition ? (
            <Stepper
              id="player-sub-position"
              label={t.position}
              value={look.position}
              steps={SUB_POSITION}
              text={look.position ? `+${pct(look.position)}` : pct(0)}
              onChange={(v) => styleTo({ position: v })}
            />
          ) : null}
          {c.subtitleColor ? (
            <Choice
              id="player-sub-color"
              label={t.color}
              value={look.color}
              options={t.colors}
              onChange={(v) => styleTo({ color: v })}
            />
          ) : null}
          {c.subtitleBackground ? (
            <Choice
              id="player-sub-background"
              label={t.background}
              value={look.background}
              options={t.backgrounds}
              onChange={(v) => styleTo({ background: v })}
            />
          ) : null}
          {c.textDelay ? (
            <Stepper
              id="player-text-delay"
              label={t.delay}
              value={a.textDelay}
              steps={TEXT_DELAY}
              text={delayText(a.textDelay)}
              onChange={(v) => adjust({ textDelay: v })}
            />
          ) : null}
          {c.audioDelay ? heading(u, t.audio) : null}
          {c.audioDelay ? (
            <Stepper
              id="player-audio-delay"
              label={t.delay}
              value={a.audioDelay}
              steps={AUDIO_DELAY}
              text={delayText(a.audioDelay)}
              onChange={(v) => adjust({ audioDelay: v })}
            />
          ) : null}
        </ScrollPage>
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
  /** The show's name. */
  show: string;
  /** Count down from UP_NEXT_S and play at 0 (Settings › Playback › Next episode). */
  countdown: boolean;
  onPlay(): void;
  onCancel(): void;
}

/** The next episode, Play now and Cancel. The countdown runs only while the card is mounted and the app is shown: a
 *  hidden app stops it, and it starts again from UP_NEXT_S when shown. The screen makes Play and Cancel happen once. */
export function UpNext({ ep, art, show, countdown, onPlay, onCancel }: UpNextProps): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const [left, setLeft] = useState(UP_NEXT_S);
  const playNow = useRef(onPlay);
  playNow.current = onPlay;
  useEffect(() => {
    if (!countdown) return undefined;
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
  }, [countdown]);

  const artW = u.stacked ? 136 : u.px(272);
  const artH = Math.round((artW * 9) / 16);
  const gap = u.stacked ? 12 : u.px(24);
  const code = episodeCode(ep.season, ep.episode);
  return (
    <View
      testID="player-upnext"
      accessibilityRole="alert"
      style={[
        {
          width: u.stacked ? Math.min(u.width - 2 * u.gutter, 440) : u.px(680),
          padding: u.stacked ? 14 : u.px(28),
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
            <Text variant="label" style={{ color: media.bone }} numberOfLines={1}>
              {t.next}
            </Text>
            {countdown ? (
              <Text
                variant="caption"
                tone="ash"
                numberOfLines={1}
                style={{ marginLeft: u.stacked ? 8 : u.px(14) }}
                testID="player-upnext-countdown"
              >
                {t.startsIn.replace('{n}', String(left))}
              </Text>
            ) : null}
          </View>
          <Text
            variant="heading"
            numberOfLines={2}
            style={{ marginTop: u.stacked ? 4 : u.px(8) }}
            testID="player-upnext-name"
          >
            {ep.name ? `${code}   ${ep.name}` : code}
          </Text>
          <Text variant="caption" tone="ash" numberOfLines={1} style={{ marginTop: u.stacked ? 2 : u.px(6) }}>
            {show}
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
        <View style={{ width: u.stacked ? 10 : u.px(20) }} />
        <Button play label={t.playNow} focusKey={UP_NEXT_PLAY} testID={UP_NEXT_PLAY} onPress={onPlay} />
      </FocusGroup>
    </View>
  );
}

// ── Live ──

/** "Live", or how far behind it plays once paused or 10 s behind (ARVIO's badge goes the same way). */
export const LiveBadge = memo(function LiveBadge(): ReactElement {
  const t = useStrings(strings);
  const behind = usePlayback((s) => (s.status === 'paused' || s.behind >= LIVE_GAP_S ? Math.floor(s.behind) : -1));
  return behind < 0 ? (
    <Chip label={t.live} tone="live" testID="player-live" />
  ) : (
    <Text variant="caption" style={{ ...font('700'), fontVariant: ['tabular-nums'] }} testID="player-behind">
      {t.behind.replace('{t}', clock(behind))}
    </Text>
  );
});

/** The programme on air where the picture is (behind live counted): its line and "12:04 / 45:00". Ticks each second
 *  while `on`. */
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
  const behind = usePlayback((s) => Math.floor(s.behind));
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    if (!on) return undefined;
    setNow(Date.now() / 1000);
    const id = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(id);
  }, [on]);
  const total = Math.max(1, end - start);
  const at = Math.max(0, Math.min(total, now - behind - start));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ flex: 1 }}>
        <Progress value={at / total} />
      </View>
      <Text
        variant="caption"
        tone="ash"
        style={{ marginLeft: u.stacked ? 10 : u.px(20), fontVariant: ['tabular-nums'] }}
        testID="player-programme-time"
      >
        {`${clock(Math.floor(at))} / ${clock(total)}`}
      </Text>
    </View>
  );
});

/** A paused live stream whose buffer is full says so: the provider holds the rest, or closes the stream. */
export const LiveFull = memo(function LiveFull(): ReactElement | null {
  const u = useUi();
  const t = useStrings(strings);
  const full = usePlayback((s) => s.live && s.full && s.status === 'paused');
  return full ? (
    <Text
      variant="caption"
      tone="ash"
      numberOfLines={1}
      style={{ marginTop: u.stacked ? 6 : u.px(10) }}
      testID="player-full"
    >
      {t.full}
    </Text>
  ) : null;
});

// ── Skip ──

/** Skip intro, recap or credits (and Back to live): a scrim pill, solid under the remote's focus. On touch, a line
 *  under it runs out with the segment. */
export function SkipPill({
  seg,
  icon = 'next',
  label,
  focusKey,
  onPress,
}: {
  seg?: Segment;
  icon?: IconName;
  label: string;
  focusKey: string;
  onPress(): void;
}): ReactElement {
  const u = useUi();
  const { ref, focused, pressed, onPressIn, onPressOut, press } = usePress({ onPress, focusKey });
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
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        accessibilityRole="button"
        accessibilityLabel={label}
        testID={focusKey}
        style={[
          {
            flexDirection: 'row',
            alignItems: 'center',
            height: u.stacked ? 44 : u.px(68),
            paddingHorizontal: u.stacked ? 18 : u.px(32),
            borderRadius: u.radius.pill,
            backgroundColor: lit ? media.solid : media.scrim,
            borderWidth: 1,
            borderColor: lit ? media.solid : media.line2,
          },
          moved as object,
        ]}
      >
        <Icon name={icon} size={u.stacked ? 18 : u.px(28)} color={lit ? media.onSolid : media.bone} />
        <Text
          variant="button"
          style={{ marginLeft: u.stacked ? 8 : u.px(14), color: lit ? media.onSolid : media.bone }}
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
