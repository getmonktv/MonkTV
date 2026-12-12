// libmpv behind the native engine (native/engine.ts), shared by iPhone/iPad (native/video.ios.ts: an Expo view,
// native/mpv-player) and the desktop app (desktop/index.ts: the shell's mpv under the page, apps/desktop). Each gives
// an `MpvView` with these props and this ref; the view opens nothing before every other player of the app closed, reads
// a progressive file with one HTTP request at a time and closes the stream itself when the app is hidden.
import { type ComponentType, createElement, type Ref, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { httpError } from './gate';
import { fetchSubtitle, type Lines, NO_LINES, sidecarTracks, type Size } from './subtitles';
import { Captions, useLines } from './captions';
import { type Adjustments, type Controls, StreamError, SUBTITLE_RGB, type SubtitleStyle, type Track } from './types';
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
 *  player or source (cannot play it), separateAudio (an HLS variant whose sound is a playlist of its own), stillOpen,
 *  tls, network (no answer: DNS, refused connection, timeout). */
export function failure(kind: string, status?: number): StreamError {
  if (kind === 'http' && status) return httpError(status);
  if (kind === 'http') return new StreamError('refused', 'The server refused the stream');
  if (kind === 'notMedia' || kind === 'media') return new StreamError('refused', 'The answer is not a playable stream');
  if (kind === 'stillOpen')
    return new StreamError('network', 'The previous stream did not close, so this one was not opened');
  if (kind === 'source' || kind === 'player')
    return new StreamError('unsupported', 'This device cannot play the stream');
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

/** mpv's options for the adjustments and the subtitle look. The app draws the lines (onText, Captions); mpv draws only an
 *  image subtitle, and the first line while the picture floats (Apple: MpvPlayerView), with this look. */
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
    // No background: no outline and no shadow (mpv's own: 3 and 0).
    'sub-border-size': st.background === 'none' ? '0' : '3',
    'sub-shadow-offset': '0',
    'sub-back-color': '#BF000000',
  };
}

/** `fallback`: the view closed its source and confirmed it, before the first picture, because its engine cannot play
 *  it (iOS: AVPlayer, video.ios.ts); another view plays the same stream. `controls`: what this view's engine can change,
 *  where it is less than the build's (AVPlayer: no audio delay). */
export function Video(
  p: VideoProps & {
    MpvView: ComponentType<MpvProps>;
    fallback?: () => void;
    controls?: Controls;
    /** 'app': the view takes no subtitle file and shows one own track (AVPlayer); the app reads the files, as on
     *  Android (captions.ts). Else mpv takes them (sub-add) and hands over both lines. */
    files?: 'app';
  },
) {
  const { MpvView } = p;
  const ref = useRef<MpvRef>(null);
  const s = p.stream;
  const source = useRef({
    uri: s.url,
    hls: s.format === 'hls',
    live: s.live,
    format: s.format,
    headers: s.headers ?? {},
    start: s.live ? 0 : (s.startAt ?? 0),
    // set before mpv starts; changes go through option(). mpv draws no line (the app does: onText). Live: mpv keeps
    // what it played (128 MiB, minutes at IPTV rates) and seeks inside it; a live source refuses every other seek
    // (HttpSource), so going back never asks the server again.
    options: {
      ...tuning(p.adjustments, p.subtitles),
      'sub-visibility': 'no',
      'secondary-sub-visibility': 'no',
      ...(s.live ? { 'force-seekable': 'yes', 'demuxer-max-back-bytes': '128MiB' } : {}),
    },
  }).current;
  const [lines, setLines] = useState<Lines>(NO_LINES);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [natural, setNatural] = useState<Size>();
  /** The first line is an image subtitle (DVD, Blu-ray, DVB: no text): mpv draws it. */
  const image = useRef(false);
  const app = p.files === 'app';
  const two = useLines(p, app);
  /** The view's own track only; the files are read here. */
  const ownOnly = () => call((r) => r.select('sid', two.own ?? 'no'));
  const now = useRef({
    loaded: false,
    stopped: false,
    seeking: false,
    paused: false,
    at: 0,
    duration: 0,
    audio: [] as Track[],
    text: sidecarTracks(s.subtitles),
    audioId: undefined as string | undefined,
    /** Live: what mpv holds (onCache). */
    range: undefined as { start: number; end: number } | undefined,
    window(at: number) {
      const r = this.range;
      return s.live && r ? { back: Math.max(0, at - r.start), ahead: Math.max(0, r.end - at) } : {};
    },
  }).current;
  const call = (f: (r: MpvRef) => Promise<unknown>) => {
    const r = ref.current;
    if (r) f(r).catch(() => undefined);
  };
  // Sent to mpv once it runs (an option before that is dropped: the source carried the first values).
  const sent: Record<string, string> = useRef({ ...source.options }).current;
  useEffect(() => {
    const next = tuning(p.adjustments, p.subtitles);
    for (const k of Object.keys(next))
      if (next[k] !== sent[k]) {
        sent[k] = next[k]!;
        call((r) => r.option(k, next[k]!));
      }
  }, [p.adjustments, p.subtitles]);
  const subs = s.subtitles ?? [];
  const side = useRef({
    ids: new Map<string, string>(), // x1 → mpv's track id, once the track-list shows the file
    loads: new Map<string, Promise<string>>(), // fetched once, also when picked again later
    added: new Set<string>(),
    /** A file added for the second line, until the track list names it. */
    second: undefined as string | undefined,
    ac: new AbortController(),
  }).current;
  useEffect(() => () => side.ac.abort(), []);
  const want = useRef(p.textId);
  want.current = p.textId;
  /** The text track the user wants: mpv's own, or a file next to the video (fetched here once, added to mpv once). */
  const showText = (id: string | null): void => {
    if (app) return ownOnly();
    if (!id || id.charAt(0) !== 'x') return call((r) => r.select('sid', id ?? 'no'));
    const known = side.ids.get(id);
    if (known) return call((r) => r.select('sid', known));
    const sub = subs[Number(id.slice(1))];
    if (!sub || side.added.has(id)) return; // added: mpv selects it itself
    let load = side.loads.get(id);
    if (!load) side.loads.set(id, (load = fetchSubtitle(sub, side.ac.signal)));
    load.then(
      (text) => {
        if (want.current !== id || side.added.has(id)) return;
        side.added.add(id);
        call((r) => r.addSubtitle(text, id, sub.label || sub.language || id, sub.language ?? ''));
      },
      () => undefined, // as on the web: the choice stays, without text
    );
  };
  /** The second line: mpv's secondary-sid. A file is added as for the first line, which mpv then selects as the first:
   *  once the track list names it, it becomes the second and the first line is put back. */
  const want2 = useRef(p.text2Id);
  want2.current = p.text2Id;
  const showText2 = (id: string | null): void => {
    if (app) return ownOnly();
    if (!id) return call((r) => r.select('secondary-sid', 'no'));
    if (id.charAt(0) !== 'x') return call((r) => r.select('secondary-sid', id));
    const known = side.ids.get(id);
    if (known) return call((r) => r.select('secondary-sid', known));
    const sub = subs[Number(id.slice(1))];
    if (!sub || side.added.has(id)) return;
    let load = side.loads.get(id);
    if (!load) side.loads.set(id, (load = fetchSubtitle(sub, side.ac.signal)));
    load.then(
      (text) => {
        if (want2.current !== id || side.added.has(id)) return;
        side.added.add(id);
        side.second = id;
        call((r) => r.addSubtitle(text, id, sub.label || sub.language || id, sub.language ?? ''));
      },
      () => undefined,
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
    if (now.loaded) showText(p.textId);
  }, [p.textId]);
  useEffect(() => {
    if (now.loaded) showText2(p.text2Id);
  }, [p.text2Id]);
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
            ...(p.controls ? { controls: p.controls } : {}),
          });
          if (p.textId !== null) showText(p.textId); // sub-add needs a loaded file
          if (p.text2Id !== null) showText2(p.text2Id);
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
      two.at(seconds);
      if (now.loaded) ev({ type: 'time', position: seconds, duration: now.duration, ...now.window(seconds) });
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
      for (const t of all) if (own(t)) side.ids.set(OWN.exec(t['external-filename']!)![1]!, String(t.id));
      const second = side.second && side.ids.get(side.second);
      if (second) {
        side.second = undefined;
        showText(want.current);
        showText2(want2.current);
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
      if (w && h) setNatural((n) => (n?.width === w && n.height === h ? n : { width: w, height: h }));
      const sel = all.find((t) => t.type === 'audio' && t.selected);
      if (now.loaded)
        ev({ type: 'tracks', audio: now.audio, text: now.text, ...(sel ? { audioId: String(sel.id) } : {}) });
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
      app ? two.setOwn(text) : setLines((l) => (line === 1 ? { ...l, second: text } : { ...l, first: text })),
  });
  return createElement(
    View,
    { style: p.style as never, onLayout: (e) => setBox(e.nativeEvent.layout) },
    video,
    createElement(Captions, {
      lines: app ? two.lines : lines,
      look: p.subtitles,
      box,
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
      subtitleFiles: true,
      speed: true,
      textDelay: true,
      audioDelay: true,
      subtitleSize: true,
      subtitlePosition: true,
      subtitleColor: true,
      subtitleBackground: true,
      secondText: 'all',
    },
  };
}
