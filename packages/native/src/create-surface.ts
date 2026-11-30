import { createElement, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { ComponentType, ReactElement, RefAttributes } from 'react';
import type { ReactVideoProps, VideoRef } from 'react-native-video';
import type { NativeView, Rendered, ViewHost } from './host';

export interface NativeVideoSurfaceProps {
  player: { readonly host: ViewHost };
  style?: ReactVideoProps['style'];
  /** Default 'contain'. */
  resizeMode?: 'none' | 'contain' | 'cover' | 'stretch';
  testID?: string;
}

/**
 * The same for every source.
 * - minLoadRetryCount: 0 turns the library's automatic retries off. Only this prop can say it: `source.minLoadRetryCount`
 *   is read as `_source.minLoadRetryCount || minLoadRetryCount` (Video.tsx:277-278), so a 0 there becomes the native 3.
 *   The app's controller owns every reconnect.
 * - disableDisconnectError: the only prop that really ends the retries. Without it Media3's default policy answers the
 *   first failure with one immediate retry, whatever the count (seen on the emulator: two requests 2 ms apart for each
 *   refused stream; a panel may count both). With it the library's own policy does not retry an HTTP error at all
 *   (ReactExoplayerLoadErrorHandlingPolicy). Its two exceptions retry every second, but only for messages that Media3
 *   1.8.0 does not produce. Count the requests again on the emulator when the library or Media3 is updated.
 * - Nothing of the library's UI: no controls, and no "LIVE" badge, which it draws even without controls
 *   (ExoPlayerView.kt:28-38, 219-225). focusable: the remote's focus stays in the app.
 */
const FIXED: ReactVideoProps = {
  minLoadRetryCount: 0,
  disableDisconnectError: true,
  controls: false,
  controlsStyles: { hideLiveBadge: true },
  focusable: false,
  playInBackground: false,
  enterPictureInPictureOnLeave: false,
  showNotificationControls: false,
};

/** Bound to one view: an event of an old component can never reach a newer source. */
function eventsOf(view: NativeView): ReactVideoProps {
  return {
    onLoadStart: () => view.event({ type: 'loadStart' }),
    onLoad: (e) => view.event({ type: 'load', duration: e.duration, currentTime: e.currentTime, size: e.naturalSize, audio: e.audioTracks, text: e.textTracks, video: e.videoTracks }),
    onReadyForDisplay: () => view.event({ type: 'ready' }),
    onPlaybackStateChanged: (e) => view.event({ type: 'playing', value: e.isPlaying }),
    onBuffer: (e) => view.event({ type: 'buffer', value: e.isBuffering }),
    onProgress: (e) => view.event({ type: 'progress', currentTime: e.currentTime, playableDuration: e.playableDuration, seekableDuration: e.seekableDuration }),
    onSeek: (e) => view.event({ type: 'seek', currentTime: e.currentTime }),
    onAudioTracks: (e) => view.event({ type: 'audio', tracks: e.audioTracks }),
    onTextTracks: (e) => view.event({ type: 'text', tracks: e.textTracks }),
    onVideoTracks: (e) => view.event({ type: 'video', tracks: e.videoTracks as Extract<Parameters<NativeView['event']>[0], { type: 'video' }>['tracks'] }),
    onEnd: () => view.event({ type: 'end' }),
    onIdle: () => view.event({ type: 'idle' }),
    onError: (e) => view.event({ type: 'error', error: e.error }),
  };
}

/** The surface over a given Video component (react-native-video's in surface.ts, a fake one in the tests). */
export function createSurface(Video: ComponentType<ReactVideoProps & RefAttributes<VideoRef>>) {
  function Mounted(p: { host: ViewHost; rendered: Rendered } & Omit<NativeVideoSurfaceProps, 'player'>): ReactElement {
    const { host, rendered: { view, props } } = p;
    const ref = useRef<VideoRef>(null);
    const events = useMemo(() => eventsOf(view), [view]);
    useLayoutEffect(() => host.mounted(view, ref.current!), [host, view]);
    return createElement(Video, {
      ...FIXED, ...events, ...(props as Partial<ReactVideoProps>), ref, resizeMode: p.resizeMode ?? 'contain',
      ...(p.style ? { style: p.style } : {}), ...(p.testID ? { testID: p.testID } : {}),
    });
  }

  /**
   * Shows `player`'s video. Mount it once, outside the screens, and keep it mounted: without it nothing opens, and
   * unmounting it ends the session. It renders nothing while there is no source.
   */
  return function NativeVideoSurface({ player: { host }, ...rest }: NativeVideoSurfaceProps): ReactElement | null {
    const me = useRef({}).current;
    // A store update is always rendered synchronously, so a view is never rendered and then thrown away.
    const read = () => host.rendered(me);
    const rendered = useSyncExternalStore(host.subscribe, read, read);
    useLayoutEffect(() => host.claim(me), [host, me]);
    return rendered && createElement(Mounted, { ...rest, host, rendered, key: rendered.view.key });
  };
}
