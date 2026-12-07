// Vega (Fire TV): the system's player through @amazon-devices/react-native-w3cmedia's VideoPlayer, an HTMLMediaElement
// in "URL mode" (the file or the playlist URL given to `src`; no MSE, no Shaka). One player per view, never reused: a
// view's stop() deinitializes it, which releases the system's player and its network, before the next one exists.
import { KeplerCaptionsView, KeplerVideoSurfaceView, VideoPlayer } from '@amazon-devices/react-native-w3cmedia';
import { createElement, Fragment, useLayoutEffect, useState } from 'react';
import { type Fit, StreamError, type Track, kindOf } from '../types';
import type { NativeEvent, NativeVideo, VideoProps } from '../native/engine';

/** Players not yet deinitialized: at most one, the view's (closeAll covers a view that unmounted first). */
const open = new Set<() => Promise<boolean>>();

interface ListLike<T> {
  readonly length: number;
  [i: number]: T;
}
interface MediaTrack {
  id: string;
  label: string;
  language: string;
  enabled?: boolean;
  mode?: string;
  kind?: string;
}
const each = <T>(l: ListLike<T> | undefined): T[] => Array.from({ length: l?.length ?? 0 }, (_, i) => l![i]!);
const tracks = (l: ListLike<MediaTrack> | undefined): Track[] =>
  each(l).map((t, i) => ({
    id: String(i),
    label: t.label || '',
    ...kindOf(t),
    ...(t.language ? { language: t.language } : {}),
  }));

/** MediaError codes. The system's player does not tell the HTTP status, as <video> does not: before the first data a
 *  refusal, an unreachable server and a page that is not a video read alike. */
function failure(code: number | undefined, loaded: boolean): StreamError {
  if (code === 3) return new StreamError('unsupported', 'This device cannot decode the stream');
  if (code === 4 && !loaded)
    return new StreamError(
      'refused',
      'The server refused the stream, could not be reached, or did not send a playable video',
    );
  return new StreamError('network', 'The connection failed or was closed');
}

/** A refused play() also ends as an 'error' event. */
const playing = (player: VideoPlayer) => () => void Promise.resolve(player.play()).catch(() => undefined);

const SCALING: Record<Fit, 'fit' | 'fill' | 'strech'> = { contain: 'fit', cover: 'fill', fill: 'strech' };

function Video(p: VideoProps) {
  const [player] = useState(() => new VideoPlayer());
  const [ready, setReady] = useState(false);
  const [play] = useState(() => playing(player));
  useLayoutEffect(() => {
    const ev = (e: NativeEvent) => p.onEvent(e);
    const s = p.stream;
    let loaded = false;
    let stopped: Promise<boolean> | undefined;
    const init = player.initialize();
    const on: Array<[string, () => void]> = [
      [
        'loadedmetadata',
        () => {
          loaded = true;
          if (s.startAt && !s.live) player.currentTime = s.startAt;
          const d = player.duration;
          ev({
            type: 'ready',
            duration: Number.isFinite(d) ? d : 0,
            position: player.currentTime || 0,
            audio: tracks(player.audioTracks as unknown as ListLike<MediaTrack>),
            text: tracks(player.textTracks as unknown as ListLike<MediaTrack>),
          });
        },
      ],
      ['playing', () => ev({ type: 'status', status: 'playing' })],
      ['pause', () => ev({ type: 'status', status: 'paused' })],
      ['waiting', () => ev({ type: 'status', status: 'buffering' })],
      [
        'timeupdate',
        () => {
          const d = player.duration;
          ev({ type: 'time', position: player.currentTime, ...(Number.isFinite(d) ? { duration: d } : {}) });
        },
      ],
      ['seeked', () => ev({ type: 'seeked' })],
      ['ended', () => ev({ type: 'ended' })],
      ['error', () => ev({ type: 'error', error: failure(player.error?.code, loaded) })],
    ];
    const stop = (): Promise<boolean> =>
      (stopped ??= (async () => {
        for (const [t, l] of on) player.removeEventListener(t, l);
        try {
          await init;
          await player.deinitialize(); // the system's player and its requests are gone
          return true;
        } catch {
          return false;
        } finally {
          open.delete(stop);
        }
      })());
    open.add(stop);
    p.handle({
      seek: (t) => {
        player.currentTime = t;
      },
      pause: () => player.pause(),
      resume: () => play(),
      stop,
    });
    init.then(
      () => {
        if (stopped) return;
        // URL mode sends the system's own request: a stream that needs headers of its own cannot play here.
        if (s.headers && Object.keys(s.headers).length)
          return ev({
            type: 'error',
            error: new StreamError('unsupported', 'This device cannot send the request headers this stream needs'),
          });
        for (const [t, l] of on) player.addEventListener(t, l);
        setReady(true);
      },
      () => ev({ type: 'error', error: new StreamError('unsupported', 'The system player did not start') }),
    );
    return () => {
      p.handle(null);
      void stop();
    };
  }, []);
  // Tracks by index, as listed at 'ready'.
  useLayoutEffect(() => {
    if (!ready || p.audioId === undefined) return;
    each(player.audioTracks as unknown as ListLike<MediaTrack>).forEach((t, i) => {
      t.enabled = String(i) === p.audioId;
    });
  }, [ready, p.audioId]);
  useLayoutEffect(() => {
    if (!ready) return;
    each(player.textTracks as unknown as ListLike<MediaTrack>).forEach((t, i) => {
      t.mode = String(i) === p.textId ? 'showing' : 'disabled';
    });
  }, [ready, p.textId]);
  const onSurface = (h: string) => {
    player.setSurfaceHandle(h);
    // The source is set once, after the picture has a surface (the view can report it twice).
    if (!player.src) {
      player.src = p.stream.url;
      player.load();
      if (!p.paused) play();
    }
  };
  if (!ready) return null;
  return createElement(
    Fragment,
    null,
    createElement(KeplerVideoSurfaceView, {
      style: p.style as never,
      scalingmode: SCALING[p.fit],
      onSurfaceViewCreated: onSurface,
      onSurfaceViewDestroyed: (h: string) => player.clearSurfaceHandle(h),
    }),
    createElement(KeplerCaptionsView, {
      style: [p.style, { backgroundColor: 'transparent' }] as never,
      show: p.textId !== null,
      onCaptionViewCreated: (h: string) => player.setCaptionViewHandle(h),
      onCaptionViewDestroyed: (h: string) => player.clearCaptionViewHandle(h),
    }),
  );
}

export const video: NativeVideo = {
  Video,
  allow: () => undefined,
  async closeAll() {
    const all = await Promise.all(Array.from(open, (stop) => stop()));
    return all.every(Boolean);
  },
  // URL mode: MPEG-TS and MP4 (played in the Vega Virtual Device), MKV (Amazon's list, not played here), HLS (a live TS
  // playlist played; Amazon does not guarantee adaptive streams without Shaka).
  support: (format) => (format === 'ts' || format === 'mp4' ? 'yes' : 'maybe'),
  controls: {
    speed: false,
    textDelay: false,
    audioDelay: false,
    subtitleSize: false,
    subtitlePosition: false,
    subtitleColor: false,
    subtitleBackground: false,
  },
};
