// The player's parts: the position bar, the end time of a paused file, the audio and subtitle sheet, the episodes
// sheet, the Playback sheet and the Up Next card.
// They only show; the screen decides what they do.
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
import { ActivityIndicator, View, type GestureResponderEvent, type HostInstance } from 'react-native';
import { useStore } from 'zustand';
import type { Episode, Season, Title } from '@monktv/catalog';
import type { Adjustments, Fit, PlaybackState, SubtitleStyle, Track } from '@monktv/player/types';
import type { Key } from '@monktv/platform/types';
import { episodeCode, formatTime, useLang, useStrings } from '../../i18n';
import { controls, playback, usePlayback, type NextEpisode } from '../../play';
import { platform } from '../../platform';
import { videoBox } from '../../shell/video';
import { getCatalog, settings, useSettings } from '../../state';
import { orderedSeasons, type EpisodeRef } from '../title/logic';
import { strings as titleStrings } from '../title/strings';
import {
  Button,
  FocusGroup,
  FocusList,
  Icon,
  IconButton,
  Img,
  Line,
  Progress,
  Ring,
  ScrollPage,
  Segmented,
  Sheet,
  Text,
  color,
  createListFocus,
  doesFocusableExist,
  getCurrentFocusKey,
  lineStyles,
  media,
  scrim,
  setFocus,
  themed,
  usePress,
  useUi,
  veil,
  type AppTextProps,
  type Ui,
} from '../../ui';
import {
  AUDIO_DELAY,
  SPEED,
  SUB_POSITION,
  SUB_SIZE,
  TEXT_DELAY,
  UP_NEXT_S,
  canStep,
  clock,
  createCountdown,
  delayText,
  endsAt,
  step,
  untilNextMinute,
  type Steps,
} from './model';
import { strings } from './strings';

// ── Bars ──

const bars = themed((u: Ui) => ({
  track: {
    height: u.stacked ? 4 : Math.max(3, u.px(6)),
    borderRadius: 999,
    backgroundColor: veil(0.25, media),
    overflow: 'hidden' as const,
  },
  fill: { position: 'absolute' as const, left: 0, top: 0, bottom: 0, backgroundColor: media.sky },
  knob: {
    position: 'absolute' as const,
    width: u.stacked ? 14 : u.px(22),
    height: u.stacked ? 14 : u.px(22),
    borderRadius: 999,
    backgroundColor: media.bone,
  },
  hit: { height: u.stacked ? 32 : u.px(36), justifyContent: 'center' as const },
  times: {
    flexDirection: 'row' as const,
    justifyContent: 'space-between' as const,
    marginTop: u.stacked ? 2 : u.px(10),
  },
}));

export interface PositionProps {
  focusKey: string;
  /** Where a seek is going (shown instead of the position until it lands). */
  target: number | undefined;
  /** OK on the bar. */
  onPress(): void;
  /** A finger or the mouse let go at `seconds`. */
  onSeek(seconds: number): void;
  /** A finger or the mouse is on the bar (keeps the HUD up). */
  onTouch(): void;
}

/** The position of a film or an episode: the only part that follows the time, about once a second. */
export const Position = memo(function Position({
  focusKey,
  target,
  onPress,
  onSeek,
  onTouch,
}: PositionProps): ReactElement {
  const u = useUi();
  const st = bars(u);
  const t = useStrings(strings);
  const pos = usePlayback((s) => Math.floor(s.position));
  const duration = usePlayback((s) => Math.floor(s.duration));
  const paused = usePlayback((s) => s.status === 'paused');
  const { ref, focused } = usePress({ focusKey, onPress });
  const at = Math.min(duration, target ?? pos);
  const value = duration > 0 ? at / duration : 0;
  const pct = `${Math.round(value * 1000) / 10}%`;
  const knob = st.knob.width;
  // Read from across a room on a TV: body size, bone.
  const time = u.stacked ? 'caption' : 'body';

  // Touch and mouse: where the finger is let go. Measured in the window, where the touch is.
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
    <View testID="player-position">
      <View
        ref={ref as never}
        style={st.hit}
        accessibilityRole="adjustable"
        accessibilityLabel={`${clock(at)} / ${clock(duration)}`}
      >
        <View
          ref={host}
          onLayout={measure}
          style={st.hit}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderTerminationRequest={() => false}
          onResponderGrant={() => {
            measure();
            onTouch();
          }}
          onResponderRelease={(e) => {
            const s = seconds(e);
            if (s !== undefined) onSeek(s);
          }}
        >
          <View style={st.track}>
            <View style={[st.fill, { width: pct }]} />
          </View>
          <View style={[st.knob, { left: pct, marginLeft: -knob / 2 }]} />
        </View>
        <Ring u={u} radius={u.radius.pill} on={focused} />
      </View>
      <View style={st.times}>
        <Text variant={time} testID="player-time">
          {paused && target === undefined ? `${clock(at)}   ${t.paused}` : clock(at)}
        </Text>
        <Text variant={time}>{duration > 0 ? clock(duration) : ''}</Text>
      </View>
    </View>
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

function languageName(code: string | undefined, lang: string): string | undefined {
  if (!code) return undefined;
  try {
    const DN = (
      Intl as unknown as {
        DisplayNames?: new (l: string[], o: { type: string }) => { of(c: string): string | undefined };
      }
    ).DisplayNames;
    if (DN) {
      const n = new DN([lang], { type: 'language' }).of(code);
      if (n && n !== code) return n.charAt(0).toUpperCase() + n.slice(1);
    }
  } catch {
    /* unknown code or no locale data */
  }
  return code;
}

/** The audio and subtitle tracks. `pass`: keys that go on to the player under it (CH± over a channel). */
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
  const name = (tr: Track, i: number): string =>
    tr.label || languageName(tr.language, lang) || t.track.replace('{n}', String(i + 1));
  const heading = (text: string, first: boolean): ReactNode => (
    <Text
      variant="heading"
      tone="ash"
      style={{ marginTop: first ? 0 : u.stacked ? 16 : u.px(36), marginBottom: u.stacked ? 8 : u.px(14) }}
    >
      {text}
    </Text>
  );
  const audioSel = s.audioId ?? s.audio[0]?.id;
  return (
    <Sheet title={t.tracks} focusKey="player-tracks-sheet" onClose={onClose} pass={pass} testID="player-tracks-sheet">
      <View style={u.stacked ? { height: Math.round(u.height * 0.5) } : { flex: 1 }}>
        <ScrollPage fit>
          {s.audio.length > 1 ? heading(t.audio, true) : null}
          {s.audio.length > 1
            ? s.audio.map((a, i) => (
                <Line
                  key={a.id}
                  label={name(a, i)}
                  selected={a.id === audioSel}
                  focusKey={`player-audio-${i}`}
                  onPress={() => {
                    playback.selectAudio(a.id);
                    onUse();
                  }}
                />
              ))
            : null}
          {heading(t.subtitles, s.audio.length <= 1)}
          <Line
            label={t.off}
            selected={!s.textId}
            focusKey="player-text-off"
            testID="player-text-off"
            onPress={() => {
              playback.selectText(null);
              onUse();
            }}
          />
          {s.text.map((x, i) => (
            <Line
              key={x.id}
              label={name(x, i)}
              selected={x.id === s.textId}
              focusKey={`player-text-${i}`}
              testID={`player-text-${i}`}
              onPress={() => {
                playback.selectText(x.id);
                onUse();
              }}
            />
          ))}
        </ScrollPage>
      </View>
    </Sheet>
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
      <Text variant="body" numberOfLines={1} style={{ flex: 1, minWidth: 0, fontWeight: '500' }}>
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
                  {...(playingAt > 0 ? { initialIndex: playingAt } : {})}
                />
              </View>
            ) : (
              <ActivityIndicator color={color.bone} style={{ marginVertical: gap }} />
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
        <Text variant="body" numberOfLines={1} style={{ fontWeight: '500' }}>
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
        <Text variant="body" numberOfLines={1} style={{ fontWeight: '500' }}>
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
  const heading = (text: string, first: boolean): ReactNode => (
    <Text
      variant="heading"
      tone="ash"
      style={{ marginTop: first ? 0 : u.stacked ? 16 : u.px(36), marginBottom: u.stacked ? 8 : u.px(14) }}
    >
      {text}
    </Text>
  );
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
          {subtitles ? heading(t.subtitles, false) : null}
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
          {c.audioDelay ? heading(t.audio, false) : null}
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

export interface UpNextProps {
  ep: NextEpisode;
  /** The episode's still, else the show's backdrop. */
  art: string | undefined;
  /** The show's name. */
  show: string;
  /** Count down from UP_NEXT_S and play at 0 (Settings › Play the next episode). */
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

  const artW = u.stacked ? 128 : u.px(288);
  const artH = Math.round((artW * 9) / 16);
  const gap = u.stacked ? 12 : u.px(28);
  const code = episodeCode(ep.season, ep.episode);
  return (
    <View
      testID="player-upnext"
      accessibilityRole="alert"
      style={{
        width: u.stacked ? Math.min(u.width - 2 * u.gutter, 480) : u.px(760),
        padding: u.stacked ? 14 : u.px(32),
        borderRadius: u.radius.panel,
        backgroundColor: scrim(0.92, media),
        borderWidth: 1,
        borderColor: veil(0.12, media),
      }}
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
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="caption" tone="ash" numberOfLines={1}>
            {t.next}
          </Text>
          <Text
            variant="heading"
            numberOfLines={2}
            style={{ marginTop: u.stacked ? 2 : u.px(6) }}
            testID="player-upnext-name"
          >
            {ep.name ? `${code}   ${ep.name}` : code}
          </Text>
          <Text variant="caption" tone="ash" numberOfLines={1} style={{ marginTop: u.stacked ? 2 : u.px(6) }}>
            {show}
          </Text>
        </View>
      </View>
      {countdown ? (
        <View style={{ marginTop: gap }}>
          <Text variant="caption" testID="player-upnext-countdown">
            {t.startsIn.replace('{n}', String(left))}
          </Text>
          <View style={{ marginTop: u.stacked ? 6 : u.px(12) }}>
            <Progress value={(UP_NEXT_S - left) / UP_NEXT_S} />
          </View>
        </View>
      ) : null}
      <FocusGroup
        boundary
        focusKey="player-upnext"
        style={{ flexDirection: 'row', alignItems: 'center', marginTop: gap }}
      >
        <Button primary icon="play" label={t.playNow} focusKey={UP_NEXT_PLAY} testID={UP_NEXT_PLAY} onPress={onPlay} />
        <View style={{ width: u.stacked ? 10 : u.px(20) }} />
        <Button label={t.cancel} focusKey="player-upnext-cancel" testID="player-upnext-cancel" onPress={onCancel} />
      </FocusGroup>
    </View>
  );
}
