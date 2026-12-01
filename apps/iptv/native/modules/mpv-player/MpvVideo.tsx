// The iPhone module behind the props, events and ref that @monktv/player-native uses of react-native-video (create-surface.ts
// and host.ts there), so the player, its tracks and its close order are the same code as on Android.
import type { NativeError, StreamConnections } from '@monktv/player-native';
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react';
import type { ViewProps } from 'react-native';
import { MpvView, type MpvProps, type MpvRef } from './index';

interface Choice { type: string; value?: string | number }
interface Track { index: number; title?: string; language?: string; type?: string; selected?: boolean }
export interface VideoProps {
  ref?: Ref<VideoHandle>;
  source?: { uri?: string; type?: string; headers?: Record<string, string>; startPosition?: number };
  paused?: boolean; muted?: boolean; style?: ViewProps['style']; testID?: string;
  selectedAudioTrack?: Choice; selectedTextTrack?: Choice;
  onLoadStart?(): void; onReadyForDisplay?(): void; onEnd?(): void; onIdle?(): void;
  onLoad?(e: { duration?: number; currentTime?: number; naturalSize?: { width: number; height: number }; audioTracks: Track[]; textTracks: Track[]; videoTracks: object[] }): void;
  onPlaybackStateChanged?(e: { isPlaying: boolean }): void; onBuffer?(e: { isBuffering: boolean }): void;
  onProgress?(e: { currentTime: number; playableDuration?: number; seekableDuration?: number }): void; onSeek?(e: { currentTime: number }): void;
  onAudioTracks?(e: { audioTracks: Track[] }): void; onTextTracks?(e: { textTracks: Track[] }): void;
  onError?(e: { error: NativeError }): void;
}
export interface VideoHandle { seek(seconds: number): void; pause(): void; resume(): void; setSource(source?: undefined): void; getCurrentPosition(): Promise<number> }

interface MpvTrack { id: number; type: string; title?: string; lang?: string; codec?: string; selected?: boolean; 'demux-w'?: number; 'demux-h'?: number; albumart?: boolean }

let active: MpvRef | null = null;
/** The native module itself lets nothing open before everything else is closed: allow() has nothing to do. */
export const mpvConnections: StreamConnections = {
  allow: () => undefined,
  close: () => (active ? active.stop() : Promise.resolve(true)),
};

const LIVE = ['ts', 'flv'];
const textOf = (list: readonly Track[], c: Choice | undefined): string => {
  const t = !c || c.type === 'disabled' ? undefined : c.type === 'index' ? list[Number(c.value)]
    : list.find((x) => (c.type === 'title' ? x.title : x.language) === c.value);
  return t ? String(t.index) : 'no';
};

export function MpvVideo(p: VideoProps) {
  const ref = useRef<MpvRef>(null);
  const props = useRef(p);
  props.current = p;
  const now = useRef({ at: 0, duration: undefined as number | undefined, audio: [] as Track[], text: [] as Track[], size: undefined as { width: number; height: number } | undefined,
    loaded: false, paused: !!p.paused, buffering: false, over: false, seeking: false }).current;
  // One view, one source: it never changes.
  const source = useRef<MpvProps['source']>({
    uri: p.source?.uri ?? '', hls: p.source?.type === 'm3u8', live: LIVE.indexOf(p.source?.type ?? '') >= 0,
    headers: p.source?.headers ?? {}, start: (p.source?.startPosition ?? 0) / 1000,
  }).current;
  const call = (f: (r: MpvRef) => Promise<unknown>): void => { const r = ref.current; if (r) f(r).catch(() => undefined); }; // the view is gone

  useLayoutEffect(() => {
    const me = ref.current;
    active = me;
    return () => { if (active === me) active = null; };
  }, []);
  useImperativeHandle(p.ref, (): VideoHandle => ({
    seek: (s) => { now.seeking = true; call((r) => r.seek(s)); },
    pause: () => call((r) => r.setPaused(true)),
    resume: () => call((r) => r.setPaused(false)),
    // Without its answer the close is not confirmed: no idle is reported.
    setSource: () => { now.over = true; call((r) => r.stop().then((ok) => { if (ok) props.current.onIdle?.(); })); },
    getCurrentPosition: () => Promise.resolve(now.at),
  }), []);

  const aid = p.selectedAudioTrack?.value, sid = p.selectedTextTrack;
  useEffect(() => { if (aid !== undefined) call((r) => r.select('aid', String(aid))); }, [aid]);
  useEffect(() => { if (now.loaded) call((r) => r.select('sid', textOf(now.text, sid))); }, [sid?.type, sid?.value]);

  const playing = (): void => props.current.onPlaybackStateChanged?.({ isPlaying: now.loaded && !now.paused && !now.buffering });
  const onState: MpvProps['onState'] = ({ nativeEvent: { state } }) => {
    const on = props.current;
    if (now.over) return;
    switch (state) {
      case 'started': on.onLoadStart?.(); break;
      case 'playing':                                           // the first picture, and after every seek
        now.buffering = false;
        if (!now.loaded) {
          now.loaded = true;
          on.onLoad?.({ ...(now.duration && !source.live ? { duration: now.duration } : {}), currentTime: now.at, ...(now.size ? { naturalSize: now.size } : {}), audioTracks: now.audio, textTracks: now.text, videoTracks: [] });
          if (sid && sid.type !== 'disabled') call((r) => r.select('sid', textOf(now.text, sid)));
        }
        on.onBuffer?.({ isBuffering: false });
        playing();
        if (now.seeking) { now.seeking = false; on.onSeek?.({ currentTime: now.at }); }
        on.onReadyForDisplay?.();
        break;
      case 'paused': case 'resumed': now.paused = state === 'paused'; if (now.loaded) playing(); break;
      case 'buffering': case 'buffered':
        now.buffering = state === 'buffering';
        if (now.loaded) { playing(); on.onBuffer?.({ isBuffering: now.buffering }); }
        break;
      case 'ended': on.onEnd?.(); break;
      case 'hidden': now.over = true; break;                    // closed by the module; the app's controller ends the session
      default:
    }
  };
  return (
    <MpvView
      ref={ref} source={source} paused={!!p.paused} muted={!!p.muted} style={p.style} testID={p.testID} onState={onState}
      onFailure={({ nativeEvent: { kind, status, code } }) => { if (!now.over) props.current.onError?.({ error: { kind, ...(status !== undefined ? { status } : {}), ...(code !== undefined ? { code } : {}) } }); }}
      onDuration={({ nativeEvent }) => { now.duration = nativeEvent.seconds; }}
      onTime={({ nativeEvent: { seconds } }) => {
        now.at = seconds;
        if (now.loaded && !now.over) props.current.onProgress?.({ currentTime: seconds, ...(now.duration && !source.live ? { seekableDuration: now.duration } : {}) });
      }}
      onTracks={({ nativeEvent: { json } }) => {
        const all = JSON.parse(json) as MpvTrack[];
        const of = (type: string): Track[] => all.filter((t) => t.type === type).map((t) => ({
          index: t.id, selected: !!t.selected, ...(t.title ? { title: t.title } : {}), ...(t.lang ? { language: t.lang } : {}), ...(t.codec ? { type: t.codec } : {}),
        }));
        const v = all.find((t) => t.type === 'video' && !t.albumart);
        now.audio = of('audio');
        now.text = of('sub');
        if (v?.['demux-w'] && v['demux-h']) now.size = { width: v['demux-w'], height: v['demux-h'] };
        if (!now.loaded || now.over) return;
        props.current.onAudioTracks?.({ audioTracks: now.audio });
        props.current.onTextTracks?.({ textTracks: now.text });
      }}
    />
  );
}
