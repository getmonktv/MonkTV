// The README's component example, typechecked by `pnpm check` (tests/readmes.test.ts keeps it equal to the README).
import { useEffect, useState, type ReactElement } from 'react';
import { Pressable, Text, View } from 'react-native';
import { playback, VideoSurface } from '@monktv/player';

// The app's root: the one VideoSurface under everything, never unmounted. A screen moves it (full screen, or a box for
// a preview) by its style; the player draws whatever playback.open() opened into it.
export function Root(): ReactElement {
  const [state, setState] = useState(() => playback.state());
  useEffect(() => playback.subscribe(setState), []);
  return (
    <View style={{ flex: 1 }}>
      <VideoSurface style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} fit="contain" />
      {/* Your controls go over it: the package draws no buttons, only the picture. */}
      <Pressable
        onPress={() =>
          void playback.open(async () => ({ url: 'https://example.com/live.m3u8', format: 'hls', live: true }))
        }
      >
        <Text>{state.status === 'playing' ? 'Playing' : 'Play'}</Text>
      </Pressable>
      <Pressable onPress={() => (state.status === 'paused' ? playback.resume() : playback.pause())}>
        <Text>Pause / resume</Text>
      </Pressable>
      <Pressable onPress={() => void playback.close()}>
        <Text>Stop</Text>
      </Pressable>
    </View>
  );
}
