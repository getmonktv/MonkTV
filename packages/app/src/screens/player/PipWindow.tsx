// The desktop's picture in picture: the app's window turned small and above every other app (player `pip`: a
// PipWindow). Only the picture, and while the pointer is over it what plays (top left: the name, a series' season,
// episode and its name), a few controls (as ARVIO's picture-in-picture window): the previous episode, 10 s back,
// play/pause, 10 s forward, the next episode, a title's bar (as the full window's), back to the full window and stop
// (top right). A press on the picture moves the window, the bottom-right corner sizes it.
import { useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { PipWindow as Frame } from '@monktv/player/types';
import { Busy, Fade, IconButton, Text } from '../../ui';
import { Position } from './Hud';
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
  /** A title: its bar seeks there; `target` is where a seek is going. */
  seek?(seconds: number): void;
  target?: number;
  expand(): void;
  stop(): void;
}

const fill = StyleSheet.absoluteFill;
/** Between the middle buttons: all five (4 × 36 + 44 + 4 gaps) fit the smallest window, 240 wide (Frame.cpp). */
const GAP = 12;

export function PipWindow(p: PipWindowProps): ReactElement {
  const [over, setOver] = useState(false);
  /** Where the mouse holds the bar. */
  const [drag, setDrag] = useState<number | undefined>(undefined);
  const shown = over || p.paused || !!p.failure || drag !== undefined;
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
          {p.seek && !p.failure ? (
            <View style={styles.bar} pointerEvents="box-none">
              <Position
                focusKey="pip-bar"
                target={drag ?? p.target}
                onPress={() => p.togglePause?.()}
                onScrub={setDrag}
                onSeek={p.seek}
              />
            </View>
          ) : null}
          <Pressable style={styles.grip} focusable={false} onPressIn={p.frame.resize} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  top: { flexDirection: 'row', alignItems: 'flex-start', padding: 10 },
  what: { flex: 1, marginRight: 12, marginLeft: 4 },
  grip: { position: 'absolute', right: 0, bottom: 0, width: 20, height: 20 },
  bar: { position: 'absolute', left: 16, right: 28, bottom: 8 },
});
