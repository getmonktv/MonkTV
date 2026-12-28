// The view engine: one source per view. A view never changes its source; the next one is mounted only after the
// previous one confirmed that its requests are closed. Not React Native's alone: its views are video.android.ts and
// video.ios.ts (react-native), vega/video.ts (Vega) and mpv.ts under desktop/index.ts (the Qt shell's mpv).
import { type ComponentType, createElement, useLayoutEffect, useSyncExternalStore } from 'react';
import { type Engine, type EngineEvent, type EnginePip, type EngineSystem, videoVolume } from '../gate';
import { DEFAULT_SUBTITLE_STYLE, NO_ADJUSTMENTS, StreamError } from '../types';
import type {
  Adjustments,
  Controls,
  Fit,
  Format,
  Stream,
  SubtitleStyle,
  Support,
  Size,
  Track,
  VideoSurfaceProps,
} from '../types';

export type NativeEvent =
  /** `controls`: what this view's engine can change, where it is less than the build's (NativeVideo.controls). */
  | {
      type: 'ready';
      duration: number;
      position: number;
      audio: Track[];
      text: Track[];
      audioId?: string;
      controls?: Controls;
    }
  | { type: 'status'; status: 'playing' | 'paused' | 'buffering' }
  /** `back`, `ahead`: live, the seconds the engine holds before and after `position` (a seek stays inside them). */
  | { type: 'time'; position: number; duration?: number; back?: number; ahead?: number }
  /** `controls`: what the engine can change with the track now shown, where it differs (Vega: the video's own captions
   *  take no delay). */
  | { type: 'tracks'; audio?: Track[]; text?: Track[]; audioId?: string; controls?: Controls }
  | { type: 'size'; size: Size }
  | { type: 'seeked' }
  | { type: 'ended' }
  | { type: 'error'; error: StreamError };

interface VideoHandle {
  seek(seconds: number): void;
  pause(): void;
  resume(): void;
  /** Ends the source natively. True once its requests are confirmed closed. */
  stop(): Promise<boolean>;
}

export interface VideoProps {
  stream: Stream;
  paused: boolean;
  /** 0–1. */
  volume: number;
  audioId?: string;
  textId: string | null;
  /** The second subtitle line (Controls.secondText). */
  text2Id: string | null;
  /** Grows when the line already shown is chosen again: a file that failed is fetched again. */
  again: number;
  /** Only what `controls` allows differs from NO_ADJUSTMENTS. */
  adjustments: Adjustments;
  subtitles: SubtitleStyle;
  fit: Fit;
  style: unknown;
  handle(h: VideoHandle | null): void;
  onEvent(e: NativeEvent): void;
}

/** What each platform file (video.android.ts, video.ios.ts) exports. */
export interface NativeVideo {
  Video: ComponentType<VideoProps>;
  /** The next source may use the network. `live`: its requests never go straight to where a redirect led (Android). */
  allow(live: boolean): void;
  /** Closes whatever source has the network, also one without a view. True once confirmed. */
  closeAll(): Promise<boolean>;
  support(format: Format): Support;
  controls: Controls;
  /** The view sends the stream's request headers (mpv, Media3); Vega's URL mode cannot. */
  headers: boolean;
  /** Picture in picture on phones and tablets (iOS: AVKit's window, Android: the activity's). TV builds leave it out
   *  (index.ts). */
  pip?: EnginePip;
  /** The system's own controls (Now Playing, media keys), also in TV builds, which float nothing. */
  system?: EngineSystem;
}

/** Copied on every prop change; `box` keeps the native handle across the copies. */
interface Current {
  key: number;
  props: Omit<VideoProps, 'fit' | 'style'>;
  box: { handle: VideoHandle | null };
  /** Tells the gate what this stream now shows. */
  state(patch: Extract<EngineEvent, { type: 'state' }>['patch']): void;
}

export function createNativeEngine({ Video, allow, closeAll, support, controls, headers, pip, system }: NativeVideo) {
  let cur: Current | null = null;
  let look = DEFAULT_SUBTITLE_STYLE;
  let keys = 0;
  /** The video's own (Vega, desktop, TV builds); phones and tablets set the device's instead (index.ts). */
  const volume = videoVolume((v) => update({ volume: v }));
  let surfaces = 0;
  let mounted: Array<() => void> = [];
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((l) => l());
  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  };
  const read = () => cur;
  const update = (patch: Partial<Current['props']>) => {
    if (!cur) return;
    cur = { ...cur, props: { ...cur.props, ...patch } };
    notify();
  };
  const line = (which: 'textId' | 'text2Id', id: string | null) => {
    if (cur && id !== null && cur.props[which] === id) update({ again: cur.props.again + 1 });
    else update({ [which]: id });
  };

  const engine: Engine = {
    async open(stream: Stream, signal: AbortSignal, emit: (e: EngineEvent) => void) {
      if (!surfaces)
        await new Promise<void>((r) => {
          mounted.push(r);
          signal.addEventListener('abort', () => r());
        });
      if (signal.aborted) throw new StreamError('network', 'Aborted');
      if (support(stream.format) === 'no')
        throw new StreamError('unsupported', `This device cannot play ${stream.format} streams`);
      if (!headers && stream.headers && Object.keys(stream.headers).length)
        throw new StreamError('unsupported', 'This device cannot send the request headers this stream needs');
      return new Promise<void>((resolve, reject) => {
        let ready = false;
        const state = (patch: Extract<EngineEvent, { type: 'state' }>['patch']) => emit({ type: 'state', patch });
        const me: Current = {
          key: ++keys,
          box: { handle: null },
          state,
          props: {
            stream,
            paused: false,
            volume: volume.level,
            textId: null,
            text2Id: null,
            again: 0,
            adjustments: NO_ADJUSTMENTS,
            subtitles: look,
            handle: (h) => {
              me.box.handle = h;
            },
            onEvent(e) {
              if (cur?.key !== me.key) return; // a view that is being closed reports nothing more
              if (e.type === 'error') {
                if (!ready) {
                  ready = true;
                  reject(e.error);
                  return;
                }
                emit({ type: 'failed', error: e.error });
              } else if (e.type === 'ready') {
                if (ready) return;
                ready = true;
                state({
                  duration: stream.live ? 0 : e.duration,
                  position: e.position,
                  audio: e.audio,
                  text: e.text,
                  ...(e.audioId !== undefined ? { audioId: e.audioId } : {}),
                  ...(e.controls ? { controls: e.controls } : {}),
                });
                resolve();
              } else if (e.type === 'ended') state({ status: 'ended' });
              else if (e.type === 'status') {
                // Paused stays paused while a seek loads its frame, as <video> does (no 'waiting' while paused).
                if (!(e.status === 'buffering' && cur.props.paused)) state({ status: e.status });
              } else if (e.type === 'time')
                state({
                  position: e.position,
                  ...(e.duration && !stream.live ? { duration: e.duration } : {}),
                  ...(stream.live && e.back !== undefined ? { back: e.back, ahead: e.ahead ?? 0 } : {}),
                });
              else if (e.type === 'tracks')
                state({
                  ...(e.audio ? { audio: e.audio } : {}),
                  ...(e.text ? { text: e.text } : {}),
                  ...(e.audioId !== undefined ? { audioId: e.audioId } : {}),
                  ...(e.controls ? { controls: e.controls } : {}),
                });
              else if (e.type === 'size') state({ size: e.size });
              else emit({ type: 'seeked' });
            },
          },
        };
        signal.addEventListener('abort', () => {
          if (!ready) {
            ready = true;
            reject(new StreamError('network', 'Aborted'));
          }
        });
        allow(stream.live);
        cur = me;
        notify();
      });
    },
    async close() {
      const c = cur;
      // Confirmed by the native side (requests cancelled), not by React unmounting the view.
      const ok = await (c?.box.handle ? c.box.handle.stop() : closeAll()).catch(() => false);
      if (c && cur?.key === c.key) {
        cur = null;
        notify();
      }
      return ok;
    },
    seek: (t) => cur?.box.handle?.seek(t),
    pause() {
      update({ paused: true });
      cur?.box.handle?.pause();
    },
    resume() {
      update({ paused: false });
      cur?.box.handle?.resume();
    },
    // The view shows what its props say (mpv and Media3 select it): the choice is what plays, so the gate hears it here
    // (the panels' check and chips), as <video> reports its own.
    selectAudio(id) {
      update({ audioId: id });
      cur?.state({ audioId: id });
    },
    selectText(id) {
      line('textId', id);
      cur?.state({ textId: id });
    },
    selectText2: (id) => line('text2Id', id),
    volume,
    controls,
    ...(pip ? { pip } : {}),
    ...(system ? { system } : {}),
    adjust: (a) => update({ adjustments: a }),
    style(s) {
      look = s;
      update({ subtitles: s });
    },
  };

  /** Mount exactly one, for the app's lifetime. */
  function VideoSurface({ style, fit }: VideoSurfaceProps) {
    const view = useSyncExternalStore(subscribe, read, read);
    useLayoutEffect(() => {
      surfaces++;
      const m = mounted;
      mounted = [];
      m.forEach((f) => f());
      return () => {
        surfaces--;
      };
    }, []);
    // The style goes to the native view itself: nothing is drawn while no source is open.
    return view && createElement(Video, { key: view.key, ...view.props, fit: fit ?? 'contain', style });
  }

  return { engine, VideoSurface };
}
