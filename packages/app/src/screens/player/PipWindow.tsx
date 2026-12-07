// The desktop's picture in picture: the app's window turned small and above every other app (player `pip`: a
// PipWindow). Only the picture, and while the pointer is over it a few controls (as ARVIO's picture-in-picture window):
// 10 s back, play/pause, 10 s forward, back to the full window and stop. A press on the picture moves the window, the
// bottom-right corner sizes it.
import { useState, type ReactElement } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import type { PipWindow as Frame } from '@monktv/player/types';
import { IconButton, Text, media, scrim } from '../../ui';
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
  expand(): void;
  stop(): void;
}

const fill = StyleSheet.absoluteFill;

export function PipWindow(p: PipWindowProps): ReactElement {
  const [over, setOver] = useState(false);
  const shown = over || p.paused || !!p.failure;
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
          <ActivityIndicator color={media.bone} size="large" />
        </View>
      ) : null}
      {shown ? (
        <View style={[fill, { backgroundColor: scrim(0.45) }]} pointerEvents="box-none">
          <View style={styles.top} pointerEvents="box-none">
            <IconButton
              overVideo
              icon="expand"
              label={p.t.pipExpand}
              onPress={p.expand}
              size={32}
              testID="pip-expand"
            />
            <IconButton overVideo icon="close" label={p.t.pipStop} onPress={p.stop} size={32} testID="pip-stop" />
          </View>
          <View style={[fill, styles.center, { flexDirection: 'row' }]} pointerEvents="box-none">
            {p.failure ? (
              <Text variant="caption" numberOfLines={2} style={{ textAlign: 'center', paddingHorizontal: 48 }}>
                {p.failure}
              </Text>
            ) : (
              <>
                {p.back ? <IconButton overVideo icon="rewind" label={p.t.rewind} onPress={p.back} size={36} /> : null}
                {p.togglePause ? (
                  <View style={{ marginHorizontal: 20 }}>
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
              </>
            )}
          </View>
          <Pressable style={styles.grip} focusable={false} onPressIn={p.frame.resize} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  top: { flexDirection: 'row', justifyContent: 'space-between', padding: 10 },
  grip: { position: 'absolute', right: 0, bottom: 0, width: 20, height: 20 },
});
