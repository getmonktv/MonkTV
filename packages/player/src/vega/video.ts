// Vega (Fire TV): the system's player through @amazon-devices/react-native-w3cmedia's VideoPlayer, an HTMLMediaElement
// in "URL mode" (the file or the playlist URL given to `src`; no MSE, no Shaka). One player per view, never reused: a
// view's stop() deinitializes it, which releases the system's player and its network, before the next one exists.
import { KeplerCaptionsView, KeplerVideoSurfaceView, VideoPlayer } from '@amazon-devices/react-native-w3cmedia';
import { createElement, Fragment, useLayoutEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { type Controls, type Fit, mediaTrack, StreamError, type Track } from '../types';
import { sidecarTracks } from '../subtitles';
import { Captions, useLines } from '../captions';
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
const tracks = (l: ListLike<MediaTrack> | undefined): Track[] => each(l).map(mediaTrack);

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

const SCALING: Record<Fit, 'fit' | 'fill' | 'strech'> = { contain: 'fit', cover: 'fill', fill: 'strech' };

/** Subtitle files next to the video are drawn by the app (filetext.ts), with the user's look and delay. The video's own
 *  captions are drawn by the system (KeplerCaptionsView), which takes neither (Amazon: no styling of its captions). */
const CONTROLS: Controls = {
  subtitleFiles: true,
  speed: false,
  textDelay: true,
  audioDelay: false,
  subtitleSize: true,
  subtitlePosition: true,
  subtitleColor: true,
  subtitleBackground: true,
  secondText: 'one-own', // the system shows one own caption; files are drawn by the app
};
/** While one of the video's own captions shows: no delay for it. */
const OWN_CAPTIONS: Controls = { ...CONTROLS, textDelay: false };

function Video(p: VideoProps) {
  const [player] = useState(() => new VideoPlayer());
  const [ready, setReady] = useState(false);
  // The system draws its own captions (no text is handed over): only the files' lines are drawn here.
  const two = useLines(p);
  const lineRef = useRef(two);
  lineRef.current = two;
  const [box, setBox] = useState({ width: 0, height: 0 });
  // A refused play() also ends as an 'error' event.
  const play = () => void Promise.resolve(player.play()).catch(() => undefined);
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
            text: tracks(player.textTracks as unknown as ListLike<MediaTrack>).concat(sidecarTracks(s.subtitles)),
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
          const t = player.currentTime;
          lineRef.current.at(t);
          // Live: what the system's player says it can seek in (an HLS playlist's window), where it reports one.
          const r = s.live ? (player as { seekable?: TimeRanges }).seekable : undefined;
          const window =
            r && r.length > 0 ? { back: Math.max(0, t - r.start(0)), ahead: Math.max(0, r.end(r.length - 1) - t) } : {};
          ev({ type: 'time', position: t, ...(Number.isFinite(d) ? { duration: d } : {}), ...window });
        },
      ],
      [
        'seeked',
        () => {
          lineRef.current.at(player.currentTime);
          ev({ type: 'seeked' });
        },
      ],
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
      t.mode = String(i) === two.own ? 'showing' : 'disabled';
    });
    p.onEvent({ type: 'tracks', controls: two.own !== null ? OWN_CAPTIONS : CONTROLS });
  }, [ready, two.own]);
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
      show: two.own !== null,
      onCaptionViewCreated: (h: string) => player.setCaptionViewHandle(h),
      onCaptionViewDestroyed: (h: string) => player.clearCaptionViewHandle(h),
    }),
    createElement(
      View,
      { style: p.style as never, pointerEvents: 'none', onLayout: (e) => setBox(e.nativeEvent.layout) },
      createElement(Captions, {
        lines: two.lines,
        look: p.subtitles,
        box,
        fit: p.fit,
        above: two.own !== null,
      }),
    ),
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
  controls: CONTROLS,
  headers: false, // URL mode: the system sends its own request
};
