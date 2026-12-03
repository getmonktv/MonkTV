// Phones and tablets: the trailer without YouTube's player or its marks. youtube.ts finds the stream, expo-video plays
// it (AVPlayer on iOS, Media3 on Android). Loaded only through native/index.ts, never in store builds
// (EXPO_PUBLIC_TRAILER_EMBED) nor evaluated on TVs, whose builds do not link expo-video.
// expo-video confirms no release: the player is paused at once and released, and the component removes its view
// before the runner gives the video back.
import { platform } from '@monktv/platform';
import { createVideoPlayer, type VideoPlayer, VideoView } from 'expo-video';
import { createElement, type ReactElement } from 'react';
import type { Driver, DriverEvent } from '../trailer';
import { forget, OTHER, resolve } from './youtube';

/** A driver without `reveal` (the component's box fades in). `show` puts the player's view in the box, or none. */
export type DirectDriver = (
  on: (e: DriverEvent) => void,
  show: (view: ReactElement | null) => void,
) => Omit<Driver, 'reveal'>;

export const directDriver: DirectDriver = (on, show) => {
  let player: VideoPlayer | undefined;
  let subs: Array<{ remove(): void }> = [];
  let gen = 0;
  let quiet = true;
  const drop = () => {
    gen++;
    subs.forEach((s) => s.remove());
    subs = [];
    player?.pause();
    player?.release();
    player = undefined;
    show(null);
  };
  async function load(id: string): Promise<void> {
    drop();
    const me = gen;
    const got = await resolve(id, platform.fetch);
    if (me !== gen) return; // destroyed or moved on meanwhile
    if ('error' in got) return on({ type: 'error', code: got.error });
    const p = createVideoPlayer({ uri: got.url, contentType: got.hls ? 'hls' : 'progressive' });
    p.muted = quiet;
    p.allowsExternalPlayback = false;
    player = p;
    let cued = false;
    subs = [
      p.addListener('statusChange', ({ status }) => {
        // Ready again after a stall is not a new cue.
        if (status === 'readyToPlay' && !cued) {
          cued = true;
          on({ type: 'ready' });
        } else if (status === 'error') {
          forget(id);
          on({ type: 'error', code: OTHER });
        }
      }),
      p.addListener('playingChange', ({ isPlaying }) => {
        if (isPlaying) on({ type: 'playing' });
      }),
      p.addListener('playToEnd', () => on({ type: 'ended' })),
    ];
    show(
      createElement(VideoView, {
        player: p,
        style: { flex: 1, backgroundColor: '#000' },
        nativeControls: false,
        contentFit: 'contain',
        allowsPictureInPicture: false,
        allowsVideoFrameAnalysis: false,
        // A TextureView takes the box's fade and clipping on Android; a SurfaceView ignores them.
        surfaceType: 'textureView',
      }),
    );
  }
  return {
    load(id, muted) {
      quiet = muted;
      void load(id);
    },
    play: () => player?.play(),
    next: (id) => void load(id),
    mute(m) {
      quiet = m;
      if (player) player.muted = m;
    },
    destroy: async () => drop(),
  };
};
