// Android phones and tablets: the trailer in react-native-video, the Media3 the streams play in (no second player, no
// second Media3). Its requests go through StreamConnections as every source's do: allowed before the view gets its
// source, and close() ends with their cancellation confirmed. The trailer holds the device's one video (playback.lend),
// so nothing else has the network meanwhile.
import { createElement } from 'react';
import RNVideo, { type ReactVideoProps, ViewType } from 'react-native-video';
import type { MakeClip } from './clip';
import { video } from './video';

/** As the engine's views: no retries, none of the library's UI, the remote's focus stays in the app. A TextureView
 *  takes the box's fade and clipping (a SurfaceView ignores them). The trailer never takes the audio focus: it starts
 *  muted, and another app's music goes on. */
const FIXED: ReactVideoProps = {
  minLoadRetryCount: 0,
  disableDisconnectError: true,
  controls: false,
  focusable: false,
  disableFocus: true,
  playInBackground: false,
  enterPictureInPictureOnLeave: false,
  showNotificationControls: false,
  resizeMode: 'contain',
  viewType: ViewType.TEXTURE,
  style: { flex: 1, backgroundColor: '#000' },
};

export const clip: MakeClip = (src, muted, on, show) => {
  const source = { uri: src.url, type: src.hls ? 'm3u8' : 'mp4' };
  let paused = true;
  let quiet = muted;
  let cued = false;
  let open = true;
  const render = () => {
    if (!open) return;
    show(
      createElement(RNVideo, {
        ...FIXED,
        source,
        paused,
        muted: quiet,
        onLoad: () => {
          if (cued) return;
          cued = true;
          on({ type: 'ready' });
        },
        onPlaybackStateChanged: (e) => {
          if (e.isPlaying) on({ type: 'playing' });
        },
        onEnd: () => on({ type: 'ended' }),
        onError: () => on({ type: 'error', code: -1 }),
      }),
    );
  };
  video.allow(false);
  render();
  return {
    play() {
      paused = false;
      render();
    },
    mute(m) {
      quiet = m;
      render();
    },
    async close() {
      open = false;
      show(null);
      await video.closeAll().catch(() => false);
    },
  };
};
