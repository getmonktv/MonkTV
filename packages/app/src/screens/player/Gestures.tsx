// Touch builds only (platform.useGestures; TV builds have none): the player's picture takes taps and gestures. A tap shows
// or hides the HUD (after 300 ms, the time a second tap has); a double tap on the left or right half seeks 10 s back or
// on, and each quick tap after it 10 s more, on the same stream (the engine's seek: nothing reopens); a held finger plays
// a file at 2× until it lifts; a vertical slide on the left half sets the screen's brightness (native only), on the right
// half the video's volume (where the platform allows: not in iOS browsers). Locked, or over the Up Next card or an
// error, only the tap remains. A screen reader activates the picture as one tap.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import { platform } from '../../platform';
import { playback } from '../../play';
import { Icon, MotionView, Text, media, scrim, useFrom, useUi } from '../../ui';
import type { PlayerStrings } from './strings';

const SEEK_S = 10;
const HOLD_RATE = 2;
/** The ripple and the level stay this long after the last tap or the finger lifts. */
const LINGER_MS = 700;

/** The video's volume this session (the app is the only one to set it). */
let volume = 1;

const clamp = (v: number): number => Math.min(1, Math.max(0, v));
const pe = StyleSheet.create({ none: { pointerEvents: 'none' } });

/** A screen reader's double tap on the picture (VoiceOver, TalkBack): the tap. */
const ACTIVATE = [{ name: 'activate' }];

type Level = { side: 'left' | 'right'; value: number };

export function Gestures({
  useGestures,
  t,
  onTap,
  active,
  seekable,
  onSeek,
}: {
  /** platform.useGestures: static per build. */
  useGestures: NonNullable<typeof platform.useGestures>;
  t: PlayerStrings;
  onTap(): void;
  /** Double taps, the hold and the slides (not locked, no card, no error). */
  active: boolean;
  seekable: boolean;
  /** Seeks to an absolute position (the player cancels its key seeker first). */
  onSeek(seconds: number): void;
}): ReactElement {
  const u = useUi();
  const [ripple, setRipple] = useState<{ dir: 1 | -1; total: number; n: number } | undefined>();
  const [level, setLevel] = useState<Level | undefined>();
  const [fast, setFast] = useState(false);
  const timers = useRef<{ ripple?: ReturnType<typeof setTimeout>; level?: ReturnType<typeof setTimeout> }>({});
  const slide = useRef<{ side: 'left' | 'right'; base: number } | undefined>(undefined);
  const bright = useRef<number | undefined>(undefined);
  const changedBrightness = useRef(false);
  /** While a finger is held: the speed to go back to (the Playback sheet's). */
  const held = useRef<number | undefined>(undefined);

  useEffect(() => {
    void platform.brightness?.get().then(
      (v) => {
        if (bright.current === undefined) bright.current = v;
      },
      () => undefined,
    );
    // iOS keeps a set brightness for the whole screen (until the device locks): the app hands it back while hidden.
    const offVis = platform.onVisibility((v) => {
      if (!changedBrightness.current || bright.current === undefined) return;
      if (v) platform.brightness?.set(bright.current);
      else platform.brightness?.restore();
    });
    const tm = timers.current;
    return () => {
      offVis();
      if (tm.ripple !== undefined) clearTimeout(tm.ripple);
      if (tm.level !== undefined) clearTimeout(tm.level);
      if (held.current !== undefined) playback.adjust({ speed: held.current });
      if (changedBrightness.current) platform.brightness?.restore();
    };
  }, []);

  const linger = (k: 'ripple' | 'level', clear: () => void): void => {
    const tm = timers.current;
    if (tm[k] !== undefined) clearTimeout(tm[k]);
    tm[k] = setTimeout(() => {
      tm[k] = undefined;
      clear();
    }, LINGER_MS);
  };

  const handlers = useGestures({
    width: u.width,
    height: u.height,
    onTap,
    onDoubleTap(x) {
      if (!active || !seekable) {
        onTap();
        return;
      }
      const dir: 1 | -1 = x < 0.5 ? -1 : 1;
      const s = playback.state();
      onSeek(Math.max(0, Math.min(s.duration, s.position + dir * SEEK_S)));
      setRipple((r) =>
        r && r.dir === dir ? { dir, total: r.total + SEEK_S, n: r.n + 1 } : { dir, total: SEEK_S, n: 1 },
      );
      linger('ripple', () => setRipple(undefined));
    },
    onHold() {
      if (!active || !seekable || playback.state().status !== 'playing') return false;
      held.current = playback.state().adjustments.speed;
      playback.adjust({ speed: HOLD_RATE });
      setFast(true);
      return true;
    },
    onHoldEnd() {
      if (held.current !== undefined) playback.adjust({ speed: held.current });
      held.current = undefined;
      setFast(false);
    },
    onSlideStart(side) {
      if (!active) return false;
      const b = platform.brightness;
      if (side === 'left' ? !b || bright.current === undefined : !playback.volumeControl) return false;
      const base = side === 'left' ? bright.current! : volume;
      slide.current = { side, base };
      if (timers.current.level !== undefined) clearTimeout(timers.current.level);
      setLevel({ side, value: base });
      return true;
    },
    onSlide(d) {
      const s = slide.current;
      if (!s) return;
      const v = clamp(s.base + d);
      if (s.side === 'left') {
        bright.current = v;
        changedBrightness.current = true;
        platform.brightness?.set(v);
      } else {
        volume = v;
        playback.setVolume(v);
      }
      setLevel({ side: s.side, value: v });
    },
    onSlideEnd() {
      slide.current = undefined;
      linger('level', () => setLevel(undefined));
    },
  });

  const big = Math.round(Math.min(u.width, u.height) * 0.36);
  return (
    <>
      <View
        style={StyleSheet.absoluteFill}
        {...handlers}
        accessible
        accessibilityRole="button"
        accessibilityLabel={t.controls}
        accessibilityActions={ACTIVATE}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'activate') onTap();
        }}
        testID="player-tap"
      />
      {ripple ? (
        <View
          style={[
            pe.none,
            {
              position: 'absolute',
              top: 0,
              bottom: 0,
              width: u.width * 0.4,
              alignItems: 'center',
              justifyContent: 'center',
            },
            ripple.dir < 0 ? { left: 0 } : { right: 0 },
          ]}
        >
          <Ripple key={ripple.n} size={big}>
            <Icon name={ripple.dir < 0 ? 'rewind' : 'forward'} size={28} color={media.bone} />
            <Text variant="caption" style={{ marginTop: 6, fontWeight: '700' }} testID="player-ripple">
              {t.seconds.replace('{n}', `${ripple.dir < 0 ? '−' : '+'}${ripple.total}`)}
            </Text>
          </Ripple>
        </View>
      ) : null}
      {level ? (
        <View
          testID="player-level"
          accessibilityLabel={`${level.side === 'left' ? t.brightness : t.volume} ${Math.round(level.value * 100)}%`}
          style={[
            pe.none,
            {
              position: 'absolute',
              top: 0,
              bottom: 0,
              alignItems: 'center',
              justifyContent: 'center',
            },
            level.side === 'left' ? { left: u.width * 0.12 } : { right: u.width * 0.12 },
          ]}
        >
          <View
            style={{
              alignItems: 'center',
              paddingVertical: 12,
              paddingHorizontal: 10,
              borderRadius: u.radius.pill,
              backgroundColor: scrim(0.55),
            }}
          >
            <Icon
              name={level.side === 'left' ? 'brightness' : level.value > 0 ? 'sound' : 'sound-off'}
              size={22}
              color={media.bone}
            />
            <View
              style={{
                width: 6,
                height: Math.min(140, u.height * 0.3),
                marginVertical: 10,
                borderRadius: 3,
                backgroundColor: scrim(0.6),
                justifyContent: 'flex-end',
                overflow: 'hidden',
              }}
            >
              <View
                style={{
                  height: `${Math.round(level.value * 100)}%`,
                  backgroundColor: media.bone,
                }}
              />
            </View>
            <Text variant="caption">{String(Math.round(level.value * 100))}</Text>
          </View>
        </View>
      ) : null}
      {fast ? (
        <View
          style={[
            pe.none,
            {
              position: 'absolute',
              left: 0,
              right: 0,
              top: u.height * 0.12,
              alignItems: 'center',
            },
          ]}
        >
          <View
            testID="player-fast"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              paddingVertical: 8,
              paddingHorizontal: 16,
              borderRadius: u.radius.pill,
              backgroundColor: scrim(0.6),
            }}
          >
            <Icon name="forward" size={18} color={media.bone} />
            <Text variant="caption" style={{ marginLeft: 8, fontWeight: '700' }}>
              {t.fast}
            </Text>
          </View>
        </View>
      ) : null}
    </>
  );
}

/** A round scrim that pops in at each tap (keyed by the tap). */
function Ripple({ size, children }: { size: number; children: ReactElement[] }): ReactElement {
  const enter = useFrom({ opacity: 0, scale: 0.85 }, 200);
  return (
    <MotionView
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: scrim(0.45),
        },
        enter as object,
      ]}
    >
      {children}
    </MotionView>
  );
}
