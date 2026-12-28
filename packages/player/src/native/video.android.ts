// Android: Media3 through react-native-video 6.19.3, with the StreamConnections module (native/stream-connections)
// owning the network of every source: a closed source has none, and a source that opens late gets none.
import { requireNativeModule, requireOptionalNativeModule } from 'expo';
import { createElement, useLayoutEffect, useRef, useState } from 'react';
import { Dimensions, PixelRatio, StyleSheet, View } from 'react-native';
import RNVideo, { type ReactVideoProps, SelectedTrackType, type VideoRef } from 'react-native-video';
import { httpError, liveWindow } from '../gate';
import { sidecarTracks } from '../subtitles';
import { Captions, useLines } from '../captions';
import { type Fit, type Format, type Size, StreamError, type SubtitleStyle, type Track } from '../types';
import type { NativeVideo, VideoProps } from './engine';
import { nativePip, nativeSystem, type PipModule } from './pip';

const native = requireNativeModule<{ allow(live: boolean): void; close(): void; closed(): Promise<boolean> }>(
  'StreamConnections',
);
/** The activity's picture in picture and the system's media controls (native/picture-in-picture: NowPlaying.kt), in
 *  every build; TV builds float nothing (native/index.ts).
 *  react-native-video moves its picture over the whole activity while it floats; the module owns the window's
 *  parameters (the video's shape, floating by itself, its buttons). */
const pipModule = requireOptionalNativeModule<PipModule & { aspect(width: number, height: number): void }>(
  'PictureInPicture',
);

/**
 * - minLoadRetryCount 0: only this prop says it (`source.minLoadRetryCount || minLoadRetryCount` makes a 0 there a 3).
 * - disableDisconnectError: without it Media3's default policy retries the first failure at once. The module also
 *   replaces the policy with one that never retries (NoRetry in StreamConnections.kt).
 * - None of the library's UI, and the remote's focus stays in the app.
 */
export const FIXED: ReactVideoProps = {
  minLoadRetryCount: 0,
  disableDisconnectError: true,
  controls: false,
  controlsStyles: { hideLiveBadge: true },
  focusable: false,
  playInBackground: false,
  enterPictureInPictureOnLeave: false,
  showNotificationControls: false,
  progressUpdateInterval: 250,
};
// Always set: without it the library guesses the protocol from the URL's last segment. Also the format StreamConnections
// checks the Content-Type against.
const TYPE: Record<Format, string> = { hls: 'm3u8', ts: 'ts', mp4: 'mp4', mkv: 'mkv', other: 'other' };

/** At least one header: the library reuses the previous source's headers for a source that has none. */
function headers(h: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of Object.keys(h)) out[k.toLowerCase() === 'user-agent' ? 'User-Agent' : k] = h[k]!; // looked up by this spelling
  if (!Object.keys(out).some((k) => k.toLowerCase() === 'accept')) out.Accept = '*/*';
  return out;
}

/** Media3 gives a track's title, language and MIME type (audio/eac3: its codec), and an audio track no renderer
 *  plays (MonkTV's patch). */
const tracks = (
  list: ReadonlyArray<{
    index: number;
    title?: string;
    language?: string;
    type?: string | null;
    supported?: boolean;
  }> = [],
): Track[] =>
  list.map((t) => ({
    id: String(t.index),
    label: t.title || '',
    ...(t.language ? { language: t.language } : {}),
    ...(t.type?.startsWith('audio/') ? { codec: t.type.slice(6) } : {}),
    ...(t.supported === false ? { playable: false as const } : {}),
  }));

const RESIZE: Record<Fit, 'contain' | 'cover' | 'stretch'> = { contain: 'contain', cover: 'cover', fill: 'stretch' };

/** What zoom cuts off each side of the box (dp): the cues stay inside what is shown. */
function inset(box: Size, fit: Fit, natural?: Size): { x: number; y: number } {
  const zoom = fit === 'cover' && natural?.width && natural.height ? natural.width / natural.height : 0;
  return {
    x: zoom ? Math.max(0, box.height * zoom - box.width) / 2 : 0,
    y: zoom ? Math.max(0, box.width / zoom - box.height) / 2 : 0,
  };
}

/** Media3's own view draws only image subtitles (text goes to the app). Zoom grows its frame past the box, so the
 *  padding keeps them inside what is shown. */
export function subtitleStyle(s: SubtitleStyle, box: Size, fit: Fit, natural?: Size): ReactVideoProps['subtitleStyle'] {
  const h = Math.min(box.width, box.height);
  const { x: cutX, y: cutY } = inset(box, fit, natural);
  const px = (dp: number) => Math.round(PixelRatio.getPixelSizeForLayoutSize(dp));
  return {
    fontSize: Math.max(1, Math.round(h * 0.0533 * (s.size / 100))),
    paddingBottom: px(cutY + (h * s.position) / 100),
    paddingLeft: px(cutX),
    paddingRight: px(cutX),
  };
}

/** Media3's PlaybackException code ('2' + code in the library's errorCode). The HTTP status is only in the stack trace
 *  (InvalidResponseCodeException), whose text may hold the URL: only the number is read. A renderer's error carries the
 *  format it could not play (MonkTV's patch: mimeType). */
export function failure(
  e: { errorCode?: string; errorStackTrace?: string; mimeType?: string } | undefined,
): StreamError {
  const code = Number(/^2(\d{4})$/.exec(String(e?.errorCode ?? ''))?.[1]);
  const status = Number(/InvalidResponseCodeException: Response code: (\d{3})\b/.exec(e?.errorStackTrace ?? '')?.[1]);
  if (code >= 2000 && code < 3000 && status) return httpError(status);
  if (code === 2004) return new StreamError('refused', 'The server refused the stream (Media3 2004)');
  // A Content-Type that is not media (a page, an "account full" video): a refusal Media3 can tell.
  if (code === 2003) return new StreamError('refused', `The answer is not a playable stream (Media3 ${code})`);
  // Bytes no extractor reads: a refusal sent as video, or a format this device does not know. Media3 cannot tell.
  if (code > 3000 && code < 3004)
    return new StreamError('unknown', `The answer could not be read as a stream (Media3 ${code})`);
  if (code === 2005) return new StreamError('not-found', 'The file does not exist');
  if (code > 4000 && code < 5000 && e?.mimeType)
    return new StreamError(
      'unsupported',
      `This device cannot play ${e.mimeType} (Media3 ${code})`,
      undefined,
      undefined,
      e.mimeType,
    );
  if (code === 2007 || code === 3004 || (code > 4000 && code < 5000))
    return new StreamError('unsupported', `This device cannot play the stream (Media3 ${code})`);
  return new StreamError('network', `The connection failed (Media3 ${code || 'error'})`);
}

function Video(p: VideoProps) {
  const ref = useRef<VideoRef>(null);
  const started = useRef(false);
  const playing = useRef(false); // the last onPlaybackStateChanged
  const s = p.stream;
  const source = useRef({
    uri: s.url,
    type: TYPE[s.format],
    headers: headers(s.headers),
    ...(s.startAt && !s.live ? { startPosition: Math.round(s.startAt * 1000) } : {}),
  }).current; // one view, one source: it never changes
  useLayoutEffect(() => {
    p.handle({
      seek: (t) => ref.current?.seek(t),
      pause: () => ref.current?.pause(),
      resume: () => ref.current?.resume(),
      // Clearing before onLoadStart does nothing; the module closes the network either way.
      stop: () => {
        try {
          if (started.current) ref.current?.setSource();
        } catch {
          /* detached */
        }
        return closeAll();
      },
    });
    return () => p.handle(null);
  }, []);
  const [box, setBox] = useState<Size>(() => Dimensions.get('window')); // until the first layout
  const [natural, setNatural] = useState<Size>();
  const ev = p.onEvent;
  // The patched react-native-video sends each change of the own track's text, already delayed.
  const caption = useLines(p);
  const own = (t: Parameters<typeof tracks>[0]) => tracks(t).concat(sidecarTracks(s.subtitles));
  const video = createElement(RNVideo, {
    ...FIXED,
    ref,
    source,
    paused: p.paused,
    resizeMode: RESIZE[p.fit],
    rate: p.adjustments.speed,
    textDelay: p.adjustments.textDelay,
    audioDelay: p.adjustments.audioDelay,
    volume: p.volume,
    subtitleStyle: subtitleStyle(p.subtitles, box, p.fit, natural),
    style: StyleSheet.absoluteFill,
    ...(p.audioId !== undefined
      ? { selectedAudioTrack: { type: SelectedTrackType.INDEX, value: Number(p.audioId) } }
      : {}),
    // Media3 shows one of the video's own tracks; subtitle files are drawn here (useFileText).
    selectedTextTrack:
      caption.own === null
        ? { type: SelectedTrackType.DISABLED }
        : { type: SelectedTrackType.INDEX, value: Number(caption.own) },
    onLoadStart: () => {
      started.current = true;
    },
    onLoad: (e) => {
      if (e.naturalSize?.width && e.naturalSize.height) {
        setNatural(e.naturalSize);
        ev({ type: 'size', size: e.naturalSize });
        pipModule?.aspect(Math.round(e.naturalSize.width), Math.round(e.naturalSize.height));
      }
      ev({
        type: 'ready',
        duration: e.duration || 0,
        position: e.currentTime || 0,
        audio: tracks(e.audioTracks),
        text: own(e.textTracks),
      });
    },
    // After each part of an HLS stream: the only event that tells when Media3 moved to another quality.
    reportBandwidth: true,
    onBandwidthUpdate: ({ width, height }) => {
      if (width && height) ev({ type: 'size', size: { width, height } });
    },
    onPlaybackStateChanged: (e) => {
      playing.current = e.isPlaying;
      ev({ type: 'status', status: e.isPlaying ? 'playing' : 'paused' });
    },
    // Ready again: a seek while paused does not change isPlaying, so nothing else would end 'buffering'.
    onBuffer: (e) =>
      ev({ type: 'status', status: e.isBuffering ? 'buffering' : playing.current ? 'playing' : 'paused' }),
    onProgress: (e) => {
      caption.at(e.currentTime);
      // Live HLS: Media3 plays inside the playlist's window (its position and length), and seeks there by asking for
      // its segments one at a time. Never a live TS: it cannot seek in one, and would open it again from the start.
      const window =
        s.live && s.format === 'hls' && e.seekableDuration > 0 ? liveWindow(0, e.seekableDuration, e.currentTime) : {};
      ev({ type: 'time', position: e.currentTime, duration: e.seekableDuration, ...window });
    },
    onSeek: (e) => {
      caption.at(e.seekTime);
      ev({ type: 'seeked' });
    },
    onAudioTracks: (e) => {
      const sel = e.audioTracks.find((t) => t.selected);
      ev({ type: 'tracks', audio: tracks(e.audioTracks), ...(sel ? { audioId: String(sel.index) } : {}) });
    },
    onTextTrackDataChanged: (e) => caption.setOwn(e.subtitleTracks),
    onTextTracks: (e) => ev({ type: 'tracks', text: own(e.textTracks) }),
    onEnd: () => ev({ type: 'ended' }),
    onError: (e) => ev({ type: 'error', error: failure(e.error) }),
  });
  return createElement(
    View,
    { style: p.style as ReactVideoProps['style'], onLayout: (e) => setBox(e.nativeEvent.layout) },
    video,
    createElement(Captions, {
      lines: caption.lines,
      look: p.subtitles,
      fit: p.fit,
      natural,
    }),
  );
}

async function closeAll(): Promise<boolean> {
  native.close(); // synchronous: an allow() after it is never undone
  return native.closed();
}

export const video: NativeVideo = {
  Video,
  allow: (live) => native.allow(live),
  closeAll,
  support: (format) => (format === 'other' ? 'maybe' : 'yes'),
  headers: true,
  ...(pipModule ? { pip: nativePip(pipModule), system: nativeSystem(pipModule) } : {}),
  // The delays come from the patched react-native-video (Delays.kt); the app draws every subtitle line.
  controls: {
    speed: true,
    textDelay: true,
    audioDelay: true,
    secondText: 'one-own', // Media3 reads one own track; files are read here
  },
};

/** Media3 and its FFmpeg extension (native/ffmpeg-audio): FFmpeg's licence ships in the APK, its source with each
 *  release. */
export const licences: readonly string[] = [
  'Media3: Apache License 2.0',
  'FFmpeg (audio decoders): GNU LGPL 2.1 or later',
];
