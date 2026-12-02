// The player's parts: the position bar and the audio and subtitle sheet.
// They only show; the screen decides what they do.
import { memo, useRef, type ReactElement, type ReactNode } from 'react';
import { View, type GestureResponderEvent, type HostInstance } from 'react-native';
import type { PlaybackState, Track } from '@monktv/player/types';
import type { Key } from '@monktv/platform/types';
import { useLang, useStrings } from '../../i18n';
import { playback, usePlayback } from '../../play';
import { Line, Ring, ScrollPage, Sheet, Text, media, themed, usePress, useUi, veil, type Ui } from '../../ui';
import { clock } from './model';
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
