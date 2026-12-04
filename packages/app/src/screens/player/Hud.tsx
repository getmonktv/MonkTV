// The player's parts: the position bar, the end time of a paused file, the audio and subtitle sheet, and the Up Next
// card.
// They only show; the screen decides what they do.
import { memo, useEffect, useReducer, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { View, type GestureResponderEvent, type HostInstance } from 'react-native';
import type { PlaybackState, Track } from '@monktv/player/types';
import type { Key } from '@monktv/platform/types';
import { formatTime, useLang, useStrings } from '../../i18n';
import { playback, usePlayback, type NextEpisode } from '../../play';
import { platform } from '../../platform';
import {
  Button,
  FocusGroup,
  Img,
  Line,
  Progress,
  Ring,
  ScrollPage,
  Sheet,
  Text,
  media,
  scrim,
  themed,
  usePress,
  useUi,
  veil,
  type AppTextProps,
  type Ui,
} from '../../ui';
import { UP_NEXT_S, clock, createCountdown, endsAt, untilNextMinute } from './model';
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
  const code = t.episode.replace('{s}', String(ep.season)).replace('{e}', String(ep.episode));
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
