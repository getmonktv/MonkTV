// The mpv driver shared by iPhone, iPad and Apple TV (native/video.ios.ts) and the desktop app (desktop/index.ts). Each
// gives an `MpvView` with these props and this ref.
import { type ComponentType, createElement, type Ref, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { httpError, liveWindow } from './gate';
import { fetchSubtitle, fileIndex, isFile, type Lines, NO_LINES, sidecarTracks } from './subtitles';
import { Captions, useLines } from './captions';
import {
  type Adjustments,
  type Controls,
  type Size,
  StreamError,
  SUBTITLE_RGB,
  type SubtitleStyle,
  type Track,
} from './types';
import type { NativeVideo, VideoProps } from './native/engine';

export interface MpvRef {
  setPaused(p: boolean): Promise<void>;
  seek(s: number): Promise<void>;
  select(type: 'aid' | 'sid' | 'secondary-sid', id: string): Promise<void>;
  /** Writes the WebVTT text to a file of the view and adds it to mpv, selected. `name` (x0, x1…) names the file. */
  addSubtitle(text: string, name: string, title: string, lang: string): Promise<void>;
  /** One of the options of `tuning` (MpvPlayerView.option keeps to that list). */
  option(name: string, value: string): Promise<void>;
  stop(): Promise<boolean>;
}
type On<T> = (e: { nativeEvent: T }) => void;
export interface MpvProps {
  ref: Ref<MpvRef>;
  style: unknown;
  paused: boolean;
  /** mpv's volume, 0–100. */
  volume: number;
  fit: string;
  source: {
    uri: string;
    hls: boolean;
    unlimited: boolean;
    live: boolean;
    format: string;
    headers: Record<string, string>;
    start: number;
    options: Record<string, string>;
  };
  onState: On<{ state: string }>;
  onFailure: On<{ kind: string; status?: number }>;
  onTime: On<{ seconds: number }>;
  onDuration: On<{ seconds: number }>;
  onTracks: On<{ json: string }>;
  /** A line's text (0 the first, 1 the second; AVPlayer: its one line), '' when it goes. */
  onText: On<{ line: number; text: string }>;
  /** Live, mpv: its demuxer-cache-state (JSON), at most twice a second: what a seek can reach without a request. */
  onCache?: On<{ json: string }>;
}
interface MpvTrack {
  /** mpv's number; AVPlayer's view names its own (a0, t0, x1). */
  id: number | string;
  type: string;
  title?: string;
  lang?: string;
  selected?: boolean;
  forced?: boolean;
  'hearing-impaired'?: boolean;
  'visual-impaired'?: boolean;
  codec?: string;
  /** A video track's size. */
  'demux-w'?: number;
  'demux-h'?: number;
  /** 0: the first line's track, 1: the second's (secondary-sid). */
  'main-selection'?: number;
  'demux-channel-count'?: number;
  /** A file added with sub-add, and its path (mpv's track-list/N/external-filename). */
  external?: boolean;
  'external-filename'?: string;
}
/** Subtitles that are pictures, not text (mpv's codec names). */
const IMAGE = /pgs|dvd_sub|dvb_sub|vobsub|xsub|hdmv/i;
/** The subtitle files MpvPlayerView writes: x0.vtt, x1.vtt… */
const OWN = /\/(x\d{1,3})\.vtt$/;

/** `kind` from MpvPlayerView: http (with the status when the log gave it), notMedia, media (not of a known format),
 *  player or source (cannot play it), dash (a link of unknown format answered with a DASH manifest), separateAudio
 *  (an HLS variant whose sound is a playlist of its own), stillOpen,
 *  tls, network (no answer: DNS, refused connection, timeout). */
export function failure(kind: string, status?: number): StreamError {
  if (kind === 'http' && status) return httpError(status);
  if (kind === 'http') return new StreamError('refused', 'The server refused the stream');
  if (kind === 'notMedia') return new StreamError('refused', 'The answer is not a playable stream');
  // No demuxer reads it: a refusal sent as video, or a format mpv does not know. mpv cannot tell.
  if (kind === 'media') return new StreamError('unknown', 'The answer could not be read as a stream');
  if (kind === 'stillOpen')
    return new StreamError('network', 'The previous stream did not close, so this one was not opened');
  if (kind === 'source' || kind === 'player')
    return new StreamError('unsupported', 'This device cannot play the stream');
  if (kind === 'dash') return new StreamError('unsupported', 'This player cannot read DASH streams');
  if (kind === 'separateAudio')
    return new StreamError(
      'unsupported',
      'The stream keeps its sound in a separate playlist, which this device cannot join',
    );
  return new StreamError(
    'network',
    kind === 'tls' ? 'The secure connection failed' : 'The server could not be reached',
  );
}

/** mpv's options for the adjustments and the subtitle look. mpv draws only image subtitles, and the first line while
 *  the picture floats; the app draws the rest. */
function tuning(a: Adjustments, st: SubtitleStyle): Record<string, string> {
  return {
    speed: String(a.speed),
    'sub-delay': String(a.textDelay),
    'audio-delay': String(a.audioDelay),
    'sub-scale': String(st.size / 100),
    'sub-pos': String(100 - st.position),
    'secondary-sub-delay': String(a.textDelay),
    'sub-color': SUBTITLE_RGB[st.color],
    'sub-border-style': st.background === 'box' ? 'background-box' : 'outline-and-shadow',
    'sub-border-size': st.background === 'none' ? '0' : '3',
    'sub-shadow-offset': '0',
    'sub-back-color': '#BF000000',
  };
}

/** One stream in an mpv view (or AVPlayer's, which speaks the same props). `fallback`: the view could not play it
 *  and another view should. `controls`: this view's, where it does less than the build's. */
export function Video(
  p: VideoProps & {
    MpvView: ComponentType<MpvProps>;
    fallback?: () => void;
    controls?: Controls;
    /** 'app': the view shows one own track and takes no subtitle file, so the app reads the files (AVPlayer). */
    files?: 'app';
  },
) {
  const { MpvView } = p;
  const ref = useRef<MpvRef>(null);
  const s = p.stream;
  const [source] = useState(() => ({
    uri: s.url,
    hls: s.format === 'hls',
    unlimited: !!s.unlimited,
    live: s.live,
    format: s.format,
    headers: s.headers ?? {},
    start: s.live ? 0 : (s.startAt ?? 0),
    options: {
      ...tuning(p.adjustments, p.subtitles),
      'sub-visibility': 'no',
      'secondary-sub-visibility': 'no',
      // Live: keep what played, so going back reads memory and never asks the server again.
      ...(s.live ? { 'force-seekable': 'yes', 'demuxer-max-back-bytes': '128MiB' } : {}),
    },
  }));
  const [lines, setLines] = useState<Lines>(NO_LINES);
  const [natural, setNatural] = useState<Size>();
  /** The first line is an image subtitle: mpv draws it, there is no text to hand over. */
  const image = useRef(false);
  const app = p.files === 'app';
  const caption = useLines(p, app);
  const [now] = useState(() => ({
    loaded: false,
    stopped: false,
    seeking: false,
    paused: false,
    at: 0,
    duration: 0,
    audio: [] as Track[],
    text: sidecarTracks(s.subtitles),
    audioId: undefined as string | undefined,
    size: undefined as Size | undefined,
    /** Live: the part of the stream mpv holds. */
    range: undefined as { start: number; end: number } | undefined,
  }));
  const call = (f: (r: MpvRef) => Promise<unknown>) => {
    const r = ref.current;
    if (r) f(r).catch(() => undefined);
  };
  // The options mpv has; the source carried the first ones.
  const [sent] = useState<Record<string, string>>(() => ({ ...source.options }));
  useEffect(() => {
    const next = tuning(p.adjustments, p.subtitles);
    for (const k of Object.keys(next))
      if (next[k] !== sent[k]) {
        sent[k] = next[k]!;
        call((r) => r.option(k, next[k]!));
      }
  }, [p.adjustments, p.subtitles]);
  const subs = s.subtitles ?? [];
  const [sidecar] = useState(() => ({
    ids: new Map<string, string>(), // x1 → mpv's track id, once the track list names the file
    loads: new Map<string, Promise<string>>(),
    added: new Set<string>(),
    /** A file added for the second line, until the track list names it. */
    second: undefined as string | undefined,
    abort: new AbortController(),
  }));
  useEffect(() => () => sidecar.abort.abort(), []);
  const wanted = useRef({ sid: p.textId, 'secondary-sid': p.text2Id });
  wanted.current = { sid: p.textId, 'secondary-sid': p.text2Id };
  /** Shows a line: one of mpv's tracks, or a subtitle file fetched once and added once. mpv selects an added file as
   *  the first line, so a second line's file is moved over once the track list names it (onTracks). */
  const show = (line: 'sid' | 'secondary-sid', id: string | null): void => {
    if (app) return call((r) => r.select('sid', caption.own ?? 'no'));
    if (!isFile(id)) return call((r) => r.select(line, id ?? 'no'));
    const known = sidecar.ids.get(id);
    if (known) return call((r) => r.select(line, known));
    const sub = subs[fileIndex(id)];
    if (!sub || sidecar.added.has(id)) return;
    call((r) => r.select(line, 'no')); // the line shown until now goes at once, whatever the download does
    let load = sidecar.loads.get(id);
    if (!load) sidecar.loads.set(id, (load = fetchSubtitle(sub, sidecar.abort.signal)));
    load.then(
      (text) => {
        if (wanted.current[line] !== id || sidecar.added.has(id)) return;
        sidecar.added.add(id);
        if (line === 'secondary-sid') sidecar.second = id;
        call((r) => r.addSubtitle(text, id, sub.label || sub.language || id, sub.language ?? ''));
      },
      () => void sidecar.loads.delete(id), // the choice stays, without text; picked again, it is fetched again
    );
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
      // true once mpv ended the file and its requests
      stop: () => {
        now.stopped = true;
        return ref.current ? ref.current.stop() : Promise.resolve(true);
      },
    });
    return () => p.handle(null);
  }, []);
  useEffect(() => {
    if (p.audioId !== undefined) call((r) => r.select('aid', p.audioId!));
  }, [p.audioId]);
  useEffect(() => {
    if (now.loaded) show('sid', p.textId);
  }, [p.textId, p.again]);
  useEffect(() => {
    if (now.loaded) show('secondary-sid', p.text2Id);
  }, [p.text2Id, p.again]);
  const ev = p.onEvent;
  const status = () => ev({ type: 'status', status: now.paused ? 'paused' : 'playing' });
  const video = createElement(MpvView, {
    ref,
    source,
    style: StyleSheet.absoluteFill,
    paused: p.paused,
    volume: Math.round(p.volume * 100),
    fit: p.fit,
    onState: ({ nativeEvent: { state } }) => {
      if (state === 'playing') {
        // the first picture, and after every seek
        if (!now.loaded) {
          now.loaded = true;
          ev({
            type: 'ready',
            duration: now.duration,
            position: now.at,
            audio: now.audio,
            text: now.text,
            audioId: now.audioId,
            ...(p.controls ? { controls: p.controls } : {}),
          });
          if (p.textId !== null) show('sid', p.textId); // sub-add needs a loaded file
          if (p.text2Id !== null) show('secondary-sid', p.text2Id);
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
    onFailure: ({ nativeEvent: { kind, status: code } }) => {
      // A fallback after the gate asked to stop would open the old stream while the next one opens.
      if (kind === 'fallback' && p.fallback) return now.stopped ? undefined : p.fallback();
      ev({ type: 'error', error: failure(kind, code) });
    },
    onDuration: ({ nativeEvent: { seconds } }) => {
      now.duration = seconds;
    },
    onTime: ({ nativeEvent: { seconds } }) => {
      now.at = seconds;
      caption.at(seconds);
      if (now.loaded)
        ev({
          type: 'time',
          position: seconds,
          duration: now.duration,
          ...(s.live && now.range ? liveWindow(now.range.start, now.range.end, seconds) : {}),
        });
    },
    onTracks: ({ nativeEvent: { json } }) => {
      const all = JSON.parse(json) as MpvTrack[];
      const own = (t: MpvTrack) => t.type === 'sub' && !!t.external && OWN.test(t['external-filename'] ?? '');
      const of = (type: string): Track[] =>
        all
          .filter((t) => t.type === type && !own(t))
          .map((t) => ({
            id: String(t.id),
            label: t.title || '',
            ...(t.lang ? { language: t.lang } : {}),
            ...(t.forced ? { forced: true } : {}),
            ...(t['hearing-impaired'] ? { sdh: true } : {}),
            ...(t['visual-impaired'] ? { commentary: true } : {}),
            ...(type === 'audio' && t.codec ? { codec: t.codec } : {}),
            ...(type === 'audio' && t['demux-channel-count'] ? { channels: t['demux-channel-count'] } : {}),
          }));
      for (const t of all) if (own(t)) sidecar.ids.set(OWN.exec(t['external-filename']!)![1]!, String(t.id));
      const second = sidecar.second && sidecar.ids.get(sidecar.second);
      if (second) {
        sidecar.second = undefined;
        show('sid', wanted.current.sid);
        show('secondary-sid', wanted.current['secondary-sid']);
      }
      now.audio = of('audio');
      // A file added here stays listed once, under its own id (x0…), not again under mpv's.
      now.text = of('sub').concat(sidecarTracks(subs));
      // An image subtitle has no text to hand over: mpv draws it (sub-text is empty for it).
      const first = all.find((t) => t.type === 'sub' && t['main-selection'] === 0);
      const img = !!first && IMAGE.test(first.codec ?? '');
      if (img !== image.current) {
        image.current = img;
        call((r) => r.option('sub-visibility', img ? 'yes' : 'no'));
      }
      const pic = all.find((t) => t.type === 'video' && t.selected);
      const w = pic?.['demux-w'],
        h = pic?.['demux-h'];
      if (w && h && !(now.size?.width === w && now.size.height === h)) {
        now.size = { width: w, height: h };
        setNatural(now.size);
        ev({ type: 'size', size: now.size });
      }
      const sel = all.find((t) => t.type === 'audio' && t.selected);
      now.audioId = sel && String(sel.id);
      if (now.loaded) ev({ type: 'tracks', audio: now.audio, text: now.text, audioId: now.audioId });
    },
    onCache: ({ nativeEvent: { json } }) => {
      try {
        const r = (JSON.parse(json) as { 'seekable-ranges'?: Array<{ start: number; end: number }> })[
          'seekable-ranges'
        ];
        now.range = r && r.length ? { start: r[0]!.start, end: r[r.length - 1]!.end } : undefined;
      } catch {
        now.range = undefined;
      }
    },
    onText: ({ nativeEvent: { line, text } }) =>
      app ? caption.setOwn(text) : setLines((l) => (line === 1 ? { ...l, second: text } : { ...l, first: text })),
  });
  return createElement(
    View,
    { style: p.style as never },
    video,
    createElement(Captions, {
      lines: app ? caption.lines : lines,
      look: p.subtitles,
      fit: p.fit,
      natural,
    }),
  );
}

export function mpvVideo(MpvView: ComponentType<MpvProps>): NativeVideo {
  return {
    Video: (p: VideoProps) => createElement(Video, { ...p, MpvView }),
    allow: () => undefined, // the view opens nothing before every other player closed
    closeAll: () => Promise.resolve(true),
    support: (format) => (format === 'other' ? 'maybe' : 'yes'),
    headers: true,
    controls: {
      speed: true,
      textDelay: true,
      audioDelay: true,
      secondText: 'all',
    },
  };
}
