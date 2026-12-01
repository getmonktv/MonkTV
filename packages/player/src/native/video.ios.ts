// iPhone and iPad: libmpv (native/mpv-player). A progressive file is read with one HTTP request at a time, and the
// module closes the stream itself when the app goes to the background (JavaScript is suspended first).
import { requireNativeView } from 'expo';
import { type ComponentType, createElement, type Ref, useEffect, useLayoutEffect, useRef } from 'react';
import { httpError } from '../gate';
import { StreamError, type Track } from '../types';
import type { NativeVideo, VideoProps } from './engine';

interface MpvRef {
  setPaused(p: boolean): Promise<void>;
  seek(s: number): Promise<void>;
  select(type: 'aid' | 'sid', id: string): Promise<void>;
  stop(): Promise<boolean>;
}
type On<T> = (e: { nativeEvent: T }) => void;
interface MpvProps {
  ref: Ref<MpvRef>;
  style: unknown;
  paused: boolean;
  source: { uri: string; hls: boolean; live: boolean; format: string; headers: Record<string, string>; start: number };
  onState: On<{ state: string }>;
  onFailure: On<{ kind: string; status?: number }>;
  onTime: On<{ seconds: number }>;
  onDuration: On<{ seconds: number }>;
  onTracks: On<{ json: string }>;
}
const MpvView = requireNativeView('MpvPlayer') as ComponentType<MpvProps>;
interface MpvTrack {
  id: number;
  type: string;
  title?: string;
  lang?: string;
  selected?: boolean;
}

/** `kind` from MpvPlayerView: http (with the status when the log gave it), notMedia, media (not of a known format),
 *  player or source (cannot play it), stillOpen, tls, network (no answer: DNS, refused connection, timeout). */
export function failure(kind: string, status?: number): StreamError {
  if (kind === 'http' && status) return httpError(status);
  if (kind === 'http') return new StreamError('refused', 'The server refused the stream');
  if (kind === 'notMedia' || kind === 'media') return new StreamError('refused', 'The answer is not a playable stream');
  if (kind === 'stillOpen')
    return new StreamError('network', 'The previous stream did not close, so this one was not opened');
  if (kind === 'source' || kind === 'player')
    return new StreamError('unsupported', 'This device cannot play the stream');
  return new StreamError(
    'network',
    kind === 'tls' ? 'The secure connection failed' : 'The server could not be reached',
  );
}

function Video(p: VideoProps) {
  const ref = useRef<MpvRef>(null);
  const s = p.stream;
  const source = useRef({
    uri: s.url,
    hls: s.format === 'hls',
    live: s.live,
    format: s.format,
    headers: s.headers ?? {},
    start: s.live ? 0 : (s.startAt ?? 0),
  }).current;
  const now = useRef({
    loaded: false,
    seeking: false,
    paused: false,
    at: 0,
    duration: 0,
    audio: [] as Track[],
    text: [] as Track[],
    audioId: undefined as string | undefined,
  }).current;
  const call = (f: (r: MpvRef) => Promise<unknown>) => {
    const r = ref.current;
    if (r) f(r).catch(() => undefined);
  };
  // Every seek is answered, also one mpv refused: the gate sends the next seek only after it.
  const seeked = () => {
    if (now.seeking) {
      now.seeking = false;
      p.onEvent({ type: 'seeked' });
    }
  };
  useLayoutEffect(() => {
    p.handle({
      seek: (t) => {
        now.seeking = true;
        const r = ref.current;
        if (r) r.seek(t).catch(seeked);
        else seeked();
      },
      pause: () => call((r) => r.setPaused(true)),
      resume: () => call((r) => r.setPaused(false)),
      stop: () => (ref.current ? ref.current.stop() : Promise.resolve(true)), // true once mpv ended the file and its requests
    });
    return () => p.handle(null);
  }, []);
  useEffect(() => {
    if (p.audioId !== undefined) call((r) => r.select('aid', p.audioId!));
  }, [p.audioId]);
  useEffect(() => {
    if (now.loaded) call((r) => r.select('sid', p.textId ?? 'no'));
  }, [p.textId]);
  const ev = p.onEvent;
  const status = () => ev({ type: 'status', status: now.paused ? 'paused' : 'playing' });
  return createElement(MpvView, {
    ref,
    source,
    style: p.style,
    paused: p.paused,
    onState: ({ nativeEvent: { state } }) => {
      if (state === 'playing') {
        // the first picture, and after every seek
        if (!now.loaded) {
          now.loaded = true;
          ev({ type: 'ready', duration: now.duration, position: now.at, audio: now.audio, text: now.text });
          if (p.textId !== null) call((r) => r.select('sid', p.textId!));
        } else seeked();
        status();
      } else if (state === 'paused' || state === 'resumed') {
        now.paused = state === 'paused';
        if (now.loaded) status();
      } else if (state === 'buffering') {
        if (now.loaded) ev({ type: 'status', status: 'buffering' });
      } else if (state === 'buffered') {
        if (now.loaded) status();
      } else if (state === 'ended') ev({ type: 'ended' });
      else if (state === 'seekFailed') seeked();
    },
    onFailure: ({ nativeEvent: { kind, status: code } }) => ev({ type: 'error', error: failure(kind, code) }),
    onDuration: ({ nativeEvent: { seconds } }) => {
      now.duration = seconds;
    },
    onTime: ({ nativeEvent: { seconds } }) => {
      now.at = seconds;
      if (now.loaded) ev({ type: 'time', position: seconds, duration: now.duration });
    },
    onTracks: ({ nativeEvent: { json } }) => {
      const all = JSON.parse(json) as MpvTrack[];
      const of = (type: string): Track[] =>
        all
          .filter((t) => t.type === type)
          .map((t) => ({
            id: String(t.id),
            label: t.title || t.lang || `Track ${t.id}`,
            ...(t.lang ? { language: t.lang } : {}),
          }));
      now.audio = of('audio');
      now.text = of('sub');
      const sel = all.find((t) => t.type === 'audio' && t.selected);
      if (now.loaded)
        ev({ type: 'tracks', audio: now.audio, text: now.text, ...(sel ? { audioId: String(sel.id) } : {}) });
    },
  });
}

export const video: NativeVideo = {
  Video,
  allow: () => undefined, // the module opens nothing before every other player closed (MpvCore.closeAll)
  closeAll: () => Promise.resolve(true),
  support: (format) => (format === 'other' ? 'maybe' : 'yes'),
};
