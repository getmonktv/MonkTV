// A fake react-native-video that behaves as 6.19.3 does on Android (ReactExoplayerView.java), as far as connections go:
// - opening is asynchronous, and the only thing that stops it is the view being dropped: a source that was cleared
//   meanwhile is opened all the same;
// - clearing an open source closes it, and reports idle later;
// - dropping the view releases everything, unless `background` is set: React Native then runs no mount work;
// - a native view can exist from the render on (React Native preallocates it), so before the same commit drops another one;
// - events can still arrive after the component is gone.
import { createElement, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import type { Ref } from 'react';
import type { ReactVideoProps, VideoRef } from 'react-native-video';

export const UNSET = -9223372036854776; // Media3's C.TIME_UNSET in seconds, as seen on the emulator

export interface Native {
  name: string;
  /** What the component was first rendered with: what the native player is created from. */
  first: ReactVideoProps;
  props: ReactVideoProps;
  commands: string[];
  opened: boolean;
  dropped: boolean;
}

export function fakeVideo() {
  const w = {
    initMs: 5, idleMs: 5, background: false, position: (): Promise<number> => Promise.resolve(UNSET),
    views: [] as Native[], mounted: new Set<Native>(), open: new Set<Native>(), maxMounted: 0, maxOpen: 0,
    /** Most views alive counting one from its first render on: 2 = one source replaced another in a single commit. */
    maxCreated: 0, log: [] as string[],
    last: (): Native => w.views[w.views.length - 1]!,
    names: () => Array.from(w.open, (n) => n.name),
  };

  function Video(props: ReactVideoProps & { ref?: Ref<VideoRef> }) {
    const box = useRef<Native | null>(null);
    if (box.current) box.current.props = props;
    else w.maxCreated = Math.max(w.maxCreated, w.mounted.size + 1);
    useImperativeHandle(props.ref, () => {
      const me = () => box.current!;
      const command = (c: string) => { me().commands.push(c); };
      return {
        seek: (t: number) => command(`seek ${t}`), pause: () => command('pause'), resume: () => command('resume'),
        getCurrentPosition: () => w.position(),
        setSource: (s?: unknown) => {
          const n = me();
          if (s !== undefined) throw new Error('a view never gets another source');
          w.log.push(`clear ${n.name}`);
          if (!n.opened) return; // cleared too early: the opening goes on
          w.open.delete(n);
          setTimeout(() => { w.log.push(`idle ${n.name}`); n.props.onIdle?.(); }, w.idleMs);
        },
      } as unknown as VideoRef;
    }, []);
    useLayoutEffect(() => {
      const name = /([^/]+?)(\.\w+)?$/.exec(String(props.source!.uri))![1]!;
      const n: Native = box.current = { name, first: props, props, commands: [], opened: false, dropped: false };
      w.views.push(n);
      w.mounted.add(n);
      w.maxMounted = Math.max(w.maxMounted, w.mounted.size);
      w.log.push(`mount ${name}`);
      setTimeout(() => {
        if (n.dropped) return;
        n.opened = true;
        w.open.add(n);
        w.maxOpen = Math.max(w.maxOpen, w.open.size);
        w.log.push(`open ${name}`);
        n.props.onIdle?.(); // playWhenReady set on the new, idle player
        n.props.onLoadStart?.({} as never);
      }, w.initMs);
      return () => {
        w.mounted.delete(n);
        w.log.push(`unmount ${name}`);
        if (w.background) return;
        n.dropped = true;
        w.open.delete(n);
      };
    }, []);
    return createElement('i', { 'data-testid': 'video', 'data-uri': String(props.source!.uri) });
  }
  return { w, Video };
}

/** The events Android sends when a source becomes ready and plays, in its order. */
export function ready(n: Native, o: { duration?: number; currentTime?: number; playing?: boolean; audio?: object[]; text?: object[] } = {}): void {
  const p = n.props;
  p.onBuffer?.({ isBuffering: true });
  p.onTextTracks?.({ textTracks: (o.text ?? []) as never });
  p.onAudioTracks?.({ audioTracks: (o.audio ?? []) as never });
  if (o.playing !== false) p.onPlaybackStateChanged?.({ isPlaying: true, isSeeking: false });
  p.onReadyForDisplay?.();
  p.onBuffer?.({ isBuffering: false });
  p.onLoad?.({
    duration: o.duration ?? 100, currentTime: o.currentTime ?? 0, naturalSize: { width: 1920, height: 1080, orientation: 'landscape' },
    audioTracks: o.audio ?? [], textTracks: o.text ?? [], videoTracks: [],
  } as never);
}

/** A Media3 error as onError reports it, then the idle that follows it. */
export function fails(n: Native, code: number, name: string, causes: string[] = []): void {
  n.props.onError?.({
    error: {
      errorString: `ExoPlaybackException: ${name}`, errorException: 'androidx.media3.exoplayer.ExoPlaybackException: Source error', errorCode: `2${code}`,
      errorStackTrace: ['androidx.media3.exoplayer.ExoPlaybackException: Source error', '\tat androidx.media3.exoplayer.ExoPlayerImplInternal.handleIoException(Unknown Source:9)']
        .concat(causes.map((c) => `Caused by: ${c}`)).join('\n'),
    },
  });
  n.props.onIdle?.();
}
