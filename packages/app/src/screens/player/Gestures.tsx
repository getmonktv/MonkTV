// Touch builds only (platform.useGestures; TV builds have none): the player's picture takes taps and gestures. A tap shows
// or hides the HUD (after 300 ms, the time a second tap has); a double tap on the left or right side seeks 10 s back or
// on, and each quick tap after it 10 s more, on the same stream (the engine's seek: nothing reopens); in the middle it
// pauses or plays. A held finger plays a file at 2× until it lifts; slid up while held, 2× stays (a tap on its pill or a
// slide down ends it). A vertical slide on the left half sets the screen's brightness (native only), on the right half
// the volume: the device's own on phones and tablets (as its buttons; their changes show the same level),
// the video's in browsers (not in iOS browsers, where it is read-only). A horizontal drag scrubs a file (the width is
// 2 min, 3 min from an hour, at most the file), shows where it goes and seeks once, when the finger lifts; over a live
// channel a swipe zaps (left: the next channel). Locked, or over the Up Next card or an error, only the tap remains.
// A screen reader activates the picture as one tap.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { useLatest } from '../../nav';
import { StyleSheet, View } from 'react-native';
import { platform } from '../../platform';
import { playback, usePlayback } from '../../play';
import { clock, useStrings } from '../../i18n';
import { shellStrings } from '../../shell/strings';
import { useHint } from '../../state';
import { tabular, font, Icon, MotionView, Pressable, Text, media, pe, useFrom, useUi } from '../../ui';
import { strings } from './strings';

const SEEK_S = 10;
/** A drag across the whole width moves this many seconds (at most the file's length). */
const scrubSpan = (duration: number): number => Math.min(duration, duration >= 3600 ? 180 : 120);
/** The middle of the width, where a double tap pauses or plays. */
const MIDDLE = [0.42, 0.58] as const;
/** A swipe over a live channel zaps past this fraction of the width. */
const ZAP_SWIPE = 0.12;
/** A held finger slid up this far (px) keeps 2×. */
const LOCK_PX = 56;
const HOLD_RATE = 2;
/** The ripple and the level stay this long after the last tap or the finger lifts. */
const LINGER_MS = 700;

const clamp = (v: number): number => Math.min(1, Math.max(0, v));
/** "+1:05", "−0:40". */
const signed = (s: number): string => `${s < 0 ? '−' : '+'}${clock(Math.abs(s))}`;
const styles = StyleSheet.create({
  top: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderWidth: 1,
  },
  pillText: { marginLeft: 8, ...font('700') },
});

/** A screen reader's double tap on the picture (VoiceOver, TalkBack): the tap. */
const ACTIVATE = [{ name: 'activate' }];

type Level = { side: 'left' | 'right'; value: number };

export function Gestures({
  onTap,
  active,
  seekable,
  pausable,
  live,
  onLevel,
  onSeek,
  onScrub,
  onPlayPause,
  onZap,
}: {
  onTap(): void;
  /** A brightness or volume slide began: the controls leave, for its level. */
  onLevel(): void;
  /** Double taps, the hold and the slides (not locked, no card, no error). */
  active: boolean;
  seekable: boolean;
  /** A double tap in the middle pauses or plays (a file of unknown length too). */
  pausable: boolean;
  /** A live channel: a swipe zaps. */
  live: boolean;
  onPlayPause(): void;
  /** 1: the next channel, -1: the one before. */
  onZap(dir: 1 | -1): void;
  /** Seeks to an absolute position (the player cancels its key seeker first). */
  onSeek(seconds: number): void;
  /** Where a scrub would land (undefined: it ended); the HUD's bar shows it. */
  onScrub(seconds: number | undefined): void;
}): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const [ripple, setRipple] = useState<{ dir: 1 | -1; total: number; n: number } | undefined>();
  const [level, setLevel] = useState<Level | undefined>();
  /** 2× while held ('held'), kept after a slide up ('kept'). */
  const [fast, setFast] = useState<'held' | 'kept' | undefined>();
  const fastNow = useLatest(fast);
  /** Where a scrub would land, and how far that is. */
  const [scrubbing, setScrubbing] = useState<{ to: number; by: number; duration: number } | undefined>();
  /** The last middle double tap (a streak's further taps do not toggle again). */
  const middleAt = useRef(0);
  /** A live swipe: how far it went. */
  const swipe = useRef<number | undefined>(undefined);
  const timers = useRef<{ ripple?: ReturnType<typeof setTimeout>; level?: ReturnType<typeof setTimeout> }>({});
  const slide = useRef<{ side: 'left' | 'right'; base: number } | undefined>(undefined);
  const bright = useRef<number | undefined>(undefined);
  /** The volume now: the device's follows its buttons too. */
  const sound = useRef<number | undefined>(undefined);
  const changedBrightness = useRef(false);
  /** While scrubbing: where it started, the file's length and where it would land. */
  const scrub = useRef<{ from: number; duration: number; to: number } | undefined>(undefined);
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
    const vol = playback.volume;
    void vol?.get().then(
      (v) => {
        if (sound.current === undefined) sound.current = v;
      },
      () => undefined,
    );
    // The buttons (and Control Centre, the shade): the level shows what they set; iOS draws no indicator of its own
    // while this listens. A slide's own changes come back here too: the finger's level stays on screen.
    const offVol = vol?.watch((v) => {
      sound.current = v;
      if (slide.current) return;
      setLevel({ side: 'right', value: v });
      linger('level', () => setLevel(undefined));
    });
    const tm = timers.current;
    return () => {
      offVis();
      offVol?.();
      if (tm.ripple !== undefined) clearTimeout(tm.ripple);
      if (tm.level !== undefined) clearTimeout(tm.level);
      if (held.current !== undefined) playback.adjust({ speed: held.current });
      if (changedBrightness.current) platform.brightness?.restore();
    };
  }, []);

  const endFast = (): void => {
    if (held.current !== undefined) playback.adjust({ speed: held.current });
    held.current = undefined;
    setFast(undefined);
  };
  // Kept 2× ends where the hold could not start: a pause, the end, another stream, the lock.
  const playing = usePlayback((x) => x.status === 'playing' || x.status === 'buffering');
  useEffect(() => {
    if (fast === 'kept' && (!active || !playing)) endFast();
  }, [fast, active, playing]);

  const linger = (k: 'ripple' | 'level', clear: () => void): void => {
    const tm = timers.current;
    if (tm[k] !== undefined) clearTimeout(tm[k]);
    tm[k] = setTimeout(() => {
      tm[k] = undefined;
      clear();
    }, LINGER_MS);
  };

  // Static per build: only touch builds mount this.
  const handlers = platform.useGestures!({
    width: u.width,
    height: u.height,
    onTap,
    onDoubleTap(x) {
      const middle = x >= MIDDLE[0] && x <= MIDDLE[1];
      if (!active || !(middle ? pausable : seekable)) {
        onTap();
        return;
      }
      if (middle) {
        const now = Date.now();
        if (now - middleAt.current > 600) onPlayPause();
        middleAt.current = now;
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
      // Already kept: this hold only holds.
      if (held.current === undefined) {
        held.current = playback.state().adjustments.speed;
        playback.adjust({ speed: HOLD_RATE });
      }
      setFast('held');
      return true;
    },
    onHoldSlide(d) {
      const px = d * u.height;
      if (px > LOCK_PX && fastNow.current !== 'kept') setFast('kept');
      else if (px < -LOCK_PX && fastNow.current === 'kept') setFast('held');
    },
    onHoldEnd() {
      if (fastNow.current === 'kept') return;
      endFast();
    },
    onSlideStart(side) {
      if (!active) return false;
      const base = side === 'left' ? platform.brightness && bright.current : playback.volume && sound.current;
      if (base === undefined) return false;
      slide.current = { side, base };
      if (timers.current.level !== undefined) clearTimeout(timers.current.level);
      onLevel();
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
        sound.current = v;
        playback.volume?.set(v);
      }
      setLevel({ side: s.side, value: v });
    },
    onSlideEnd() {
      slide.current = undefined;
      linger('level', () => setLevel(undefined));
    },
    onScrubStart() {
      if (!active) return false;
      if (live) {
        swipe.current = 0;
        return true;
      }
      const s = playback.state();
      if (!seekable || s.duration <= 0) return false;
      scrub.current = { from: s.position, duration: s.duration, to: s.position };
      return true;
    },
    onScrub(d) {
      if (swipe.current !== undefined) {
        swipe.current = d;
        return;
      }
      const s = scrub.current;
      if (!s) return;
      s.to = Math.round(Math.max(0, Math.min(s.duration - 1, s.from + d * scrubSpan(s.duration))));
      setScrubbing({ to: s.to, by: Math.round(s.to - s.from), duration: s.duration });
      onScrub(s.to);
    },
    onScrubEnd(commit) {
      const z = swipe.current;
      swipe.current = undefined;
      if (z !== undefined) {
        if (commit && Math.abs(z) >= ZAP_SWIPE) onZap(z < 0 ? 1 : -1);
        return;
      }
      const s = scrub.current;
      scrub.current = undefined;
      setScrubbing(undefined);
      onScrub(undefined);
      if (s && commit && Math.abs(s.to - s.from) >= 1) onSeek(s.to);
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
            <Text variant="caption" style={{ marginTop: 6, ...font('700') }} testID="player-ripple">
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
              backgroundColor: media.scrim,
              borderWidth: 1,
              borderColor: media.line2,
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
                backgroundColor: media.line2,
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
        <View style={[fast === 'kept' ? pe.boxNone : pe.none, styles.top, { top: u.height * 0.12 }]}>
          <Pressable
            testID="player-fast"
            onPress={endFast}
            disabled={fast !== 'kept'}
            accessibilityLabel={fast === 'kept' ? t.fastKept : t.fast}
            style={[
              styles.pill,
              { borderRadius: u.radius.pill, backgroundColor: media.scrim, borderColor: media.line2 },
            ]}
          >
            <Icon name="forward" size={18} color={media.bone} />
            <Text variant="caption" style={styles.pillText}>
              {fast === 'kept' ? t.fastKept : t.fast}
            </Text>
            {fast === 'held' ? (
              <Text variant="caption" tone="ash" style={{ marginLeft: 8 }}>
                {t.fastHint}
              </Text>
            ) : null}
          </Pressable>
        </View>
      ) : null}
      {scrubbing ? (
        <View style={[pe.none, StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <View
            testID="player-scrub"
            style={{
              alignItems: 'center',
              paddingVertical: 12,
              paddingHorizontal: 22,
              borderRadius: u.radius.panel,
              backgroundColor: media.scrim,
              borderWidth: 1,
              borderColor: media.line2,
            }}
          >
            <Text variant="title" style={[font('700'), tabular]} testID="player-scrub-by">
              {signed(scrubbing.by)}
            </Text>
            <Text variant="caption" tone="ash" style={[tabular, { marginTop: 2 }]}>
              {`${clock(scrubbing.to)} / ${clock(scrubbing.duration)}`}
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
          backgroundColor: media.scrim,
          borderWidth: 1,
          borderColor: media.line2,
        },
        enter as object,
      ]}
    >
      {children}
    </MotionView>
  );
}

/** The gestures, told once: over the first video this profile plays on a touch screen, until a tap. Labelled as a tip
 *  that shows only this once; each side is drawn as the area a vertical slide uses (where the device lets the app set
 *  that level), the middle says what taps and sideways moves do. */
export function GestureGuide({
  live,
  seekable,
  room,
}: {
  live: boolean;
  seekable: boolean;
  /** The player's controls box: the guide's text and zones keep inside it, clear of the notch, the Dynamic Island and
   *  the home indicator; its scrim covers the whole screen. */
  room: { top: number; right: number; bottom: number; left: number };
}): ReactElement | null {
  const u = useUi();
  const t = useStrings(strings);
  const sh = useStrings(shellStrings);
  const enter = useFrom({ opacity: 0 }, 250);
  const [due, seen] = useHint('player-gestures');
  if (!due) return null;
  const g = t.guide;
  const side = (icon: 'brightness' | 'sound', label: string, on: boolean): ReactElement =>
    on ? (
      <View style={[guide.zone, { borderRadius: u.radius.panel, borderColor: media.line2 }]}>
        <Icon name="chevron-up" size={18} color={media.ash} />
        <View style={[guide.disc, { backgroundColor: media.cardFocus }]}>
          <Icon name={icon} size={26} color={media.bone} />
        </View>
        <Text variant="label">{label}</Text>
        <Text variant="caption" tone="ash" style={{ marginTop: 4, textAlign: 'center' }}>
          {g.slide}
        </Text>
        <View style={{ marginTop: 8 }}>
          <Icon name="chevron-down" size={18} color={media.ash} />
        </View>
      </View>
    ) : (
      <View style={guide.empty} />
    );
  const middle = live ? [g.zap] : seekable ? [g.seek, g.hold, g.scrub] : [];
  return (
    <MotionView style={[StyleSheet.absoluteFill, enter as object]}>
      <Pressable
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: media.scrim,
            paddingTop: room.top,
            paddingRight: room.right,
            paddingBottom: room.bottom,
            paddingLeft: room.left,
          },
        ]}
        onPress={seen}
        accessibilityRole="button"
        accessibilityLabel={`${sh.tip}. ${g.ok}`}
        testID="player-guide"
      >
        <View style={{ alignItems: 'center' }}>
          <View style={[guide.pill, { borderRadius: u.radius.pill, borderColor: media.line2 }]}>
            <Icon name="tip" size={16} color={media.bone} />
            <Text variant="label" style={{ color: media.bone, marginLeft: 6 }}>
              {sh.tip}
            </Text>
          </View>
        </View>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'stretch', marginVertical: 12 }}>
          {side('brightness', t.brightness, !!platform.brightness)}
          <View style={{ flex: 1.4, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 }}>
            {middle.map((line) => (
              <Text key={line} variant="body" style={{ textAlign: 'center', marginVertical: 6 }}>
                {line}
              </Text>
            ))}
          </View>
          {side('sound', t.volume, !!playback.volume)}
        </View>
        <View style={{ alignItems: 'center' }}>
          <Text variant="label">{g.ok}</Text>
          <Text variant="caption" tone="ash" style={{ marginTop: 2 }}>
            {sh.tipOnce}
          </Text>
        </View>
      </Pressable>
    </MotionView>
  );
}

const guide = StyleSheet.create({
  zone: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  empty: { flex: 1 },
  disc: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', marginVertical: 8 },
  pill: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, paddingHorizontal: 12, borderWidth: 1 },
});
