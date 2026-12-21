// The desktop's picture in picture: the app's window turned small and above every other app (player `pip`: a
// PipWindow). Only the picture, and while the pointer is over it what plays (top left: the name, a series' season,
// episode and its name), a few controls: the previous episode, 10 s back,
// play/pause, 10 s forward, the next episode, a title's bar (as the full window's), back to the full window and stop
// (top right). Skipping and the next episode are also offered without the pointer, as in the full window: over an
// intro, a recap or the credits a Skip button at the bottom right (Next episode over credits with a next one), and once
// the episode ended Next episode in the middle, counting down; the window stays small. A press on the picture moves the window, the bottom-right corner sizes it.
import { useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useStore } from 'zustand';
import type { Segment } from '@monktv/catalog';
import type { PipWindow as Frame } from '@monktv/player/types';
import { Busy, Fade, IconButton, Text, useUi } from '../../ui';
import { Position, SkipPill, seekTarget, useNextCountdown } from './Hud';
import type { PlayerStrings } from './strings';

export interface PipWindowProps {
  frame: Frame;
  t: PlayerStrings;
  paused: boolean;
  busy: boolean;
  /** What went wrong, shown until the full window comes back. */
  failure?: string;
  /** 10 s back and forward, where they work (a title, or inside what a live stream holds). */
  back?(): void;
  forward?(): void;
  togglePause?(): void;
  /** What plays: a title's or a channel's name, and a series' "S1 E2   Its name". */
  name: string;
  sub?: string;
  /** The episodes around this one, while there are some. */
  next?(): void;
  previous?(): void;
  /** A title: its bar seeks there. */
  seek?(seconds: number): void;
  /** Without the pointer, as the full window's Skip: over a segment (`seg`: its line runs out with it), its label. */
  skip?: { seg: Segment; label: string; press(): void };
  /** The episode ended: its next one, counting down when `countdown`. */
  end?: { play(): void; countdown: boolean };
  expand(): void;
  stop(): void;
}

const fill = StyleSheet.absoluteFill;
/** Between the middle buttons: all five (4 × 36 + 44 + 4 gaps) fit the smallest window, 240 wide (Frame.cpp). */
const GAP = 12;
/** Narrower than this, Skip takes the bar's place under the pointer: beside it the bar would have no room left (its two
 *  times and the pill take about 300 of it). */
const BAR_BESIDE = 400;
/** Where the mouse holds the bar. */
const drag = (scrub: number | undefined): void => seekTarget.setState({ scrub });

export function PipWindow(p: PipWindowProps): ReactElement {
  const u = useUi();
  const [over, setOver] = useState(false);
  const dragging = useStore(seekTarget, (s) => s.scrub !== undefined);
  const ended = !!p.end && !p.failure;
  const shown = over || p.paused || !!p.failure || dragging || ended;
  const skip =
    p.skip && !ended && !p.failure ? (
      <SkipPill compact seg={p.skip.seg} label={p.skip.label} focusKey="pip-skip" onPress={p.skip.press} />
    ) : null;
  const bar = shown && !!p.seek && !p.failure && !ended && (!skip || u.width >= BAR_BESIDE);
  return (
    // The hover is the whole window's, its buttons included (pointer enter and leave: a Pressable's hover would end over
    // a button inside it); the press only the picture's.
    <View
      style={{ flex: 1 }}
      onPointerEnter={() => setOver(true)}
      onPointerLeave={() => setOver(false)}
      testID="player-pip-window"
    >
      <Pressable style={fill} focusable={false} onPressIn={p.frame.move} accessibilityLabel={p.t.controls} />
      {p.busy && !p.failure ? (
        <View style={[fill, styles.center]} pointerEvents="none">
          <Busy size={40} disc />
        </View>
      ) : null}
      {shown ? (
        <View style={fill} pointerEvents="box-none">
          <Fade edge="top" size={84} to="scrim" />
          <Fade edge="bottom" size={64} to="scrim" />
          <View style={styles.top} pointerEvents="box-none">
            <View style={styles.what} pointerEvents="none" testID="pip-what">
              <Text variant="label" numberOfLines={1}>
                {p.name}
              </Text>
              {p.sub ? (
                <Text variant="caption" tone="ash" numberOfLines={1}>
                  {p.sub}
                </Text>
              ) : null}
            </View>
            <IconButton
              overVideo
              icon="expand"
              label={p.t.pipExpand}
              onPress={p.expand}
              size={32}
              testID="pip-expand"
            />
            <View style={{ marginLeft: 8 }}>
              <IconButton overVideo icon="close" label={p.t.pipStop} onPress={p.stop} size={32} testID="pip-stop" />
            </View>
          </View>
          <View style={[fill, styles.center, { flexDirection: 'row' }]} pointerEvents="box-none">
            {p.failure ? (
              <Text variant="caption" numberOfLines={2} style={{ textAlign: 'center', paddingHorizontal: 48 }}>
                {p.failure}
              </Text>
            ) : ended && p.end ? (
              <Ended end={p.end} t={p.t} />
            ) : (
              <>
                {p.previous ? (
                  <View style={{ marginRight: GAP }}>
                    <IconButton
                      overVideo
                      icon="previous"
                      label={p.t.prevEpisode}
                      onPress={p.previous}
                      size={36}
                      testID="pip-previous"
                    />
                  </View>
                ) : null}
                {p.back ? <IconButton overVideo icon="rewind" label={p.t.rewind} onPress={p.back} size={36} /> : null}
                {p.togglePause ? (
                  <View style={{ marginHorizontal: GAP }}>
                    <IconButton
                      overVideo
                      icon={p.paused ? 'play' : 'pause'}
                      label={p.paused ? p.t.play : p.t.pause}
                      onPress={p.togglePause}
                      size={44}
                      testID="pip-playpause"
                    />
                  </View>
                ) : null}
                {p.forward ? (
                  <IconButton overVideo icon="forward" label={p.t.forward} onPress={p.forward} size={36} />
                ) : null}
                {p.next ? (
                  <View style={{ marginLeft: GAP }}>
                    <IconButton overVideo icon="next" label={p.t.next} onPress={p.next} size={36} testID="pip-next" />
                  </View>
                ) : null}
              </>
            )}
          </View>
          <Pressable style={styles.grip} focusable={false} onPressIn={p.frame.resize} />
        </View>
      ) : null}
      {/* The bar under the pointer, and Skip with or without it: one row, so the pointer coming or going never mounts
          the button again. */}
      {bar || skip ? (
        <View style={styles.bar} pointerEvents="box-none">
          <View style={{ flex: 1 }} pointerEvents="box-none">
            {bar && p.seek ? (
              <Position focusKey="pip-bar" onPress={() => p.togglePause?.()} onScrub={drag} onSeek={p.seek} />
            ) : null}
          </View>
          {skip ? <View style={{ marginLeft: GAP }}>{skip}</View> : null}
        </View>
      ) : null}
    </View>
  );
}

/** The end: Next episode, and while it counts down the seconds left. */
function Ended({ end, t }: { end: NonNullable<PipWindowProps['end']>; t: PlayerStrings }): ReactElement {
  const left = useNextCountdown(end.countdown, end.play);
  return (
    <View style={{ alignItems: 'center' }}>
      <SkipPill compact label={t.next} focusKey="pip-upnext" onPress={end.play} />
      {end.countdown ? (
        <Text variant="caption" tone="ash" numberOfLines={1} style={{ marginTop: 6 }} testID="pip-upnext-countdown">
          {t.startsIn.replace('{n}', String(left))}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  top: { flexDirection: 'row', alignItems: 'flex-start', padding: 10 },
  what: { flex: 1, marginRight: 12, marginLeft: 4 },
  grip: { position: 'absolute', right: 0, bottom: 0, width: 20, height: 20 },
  bar: { position: 'absolute', left: 16, right: 28, bottom: 8, flexDirection: 'row', alignItems: 'center' },
});
