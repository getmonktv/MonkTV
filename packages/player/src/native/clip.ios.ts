// iPhone and iPad: the trailer in expo-video (AVPlayer). The engine of the films (mpv) stays for them alone. AVPlayer
// confirms no release: the player is paused at once and released, and the view is removed before close resolves.
import { createVideoPlayer, VideoView } from 'expo-video';
import { createElement } from 'react';
import type { MakeClip } from './clip';

export const clip: MakeClip = (src, muted, on, show) => {
  const p = createVideoPlayer({ uri: src.url, contentType: src.hls ? 'hls' : 'progressive' });
  p.muted = muted;
  p.allowsExternalPlayback = false;
  let cued = false;
  const subs = [
    p.addListener('statusChange', ({ status }) => {
      // Ready again after a stall is not a new cue.
      if (status === 'readyToPlay' && !cued) {
        cued = true;
        on({ type: 'ready' });
      } else if (status === 'error') on({ type: 'error', code: -1 });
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
      contentFit: 'cover', // cropped to the box, as the films' Zoom: no bars
      allowsPictureInPicture: false,
      allowsVideoFrameAnalysis: false,
    }),
  );
  return {
    play: () => p.play(),
    mute(m) {
      p.muted = m;
    },
    async close() {
      subs.forEach((s) => s.remove());
      p.pause();
      p.release();
      show(null);
    },
  };
};
