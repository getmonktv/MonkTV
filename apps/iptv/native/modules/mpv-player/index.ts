// libmpv for iPhone (Swift: ios/). A progressive source is read with one HTTP request at a time.
import { requireNativeView } from 'expo';
import type { ComponentType, Ref } from 'react';
import type { ViewProps } from 'react-native';

export interface MpvSource { uri: string; hls?: boolean; live?: boolean; headers?: Record<string, string>; start?: number; options?: Record<string, string> }
export interface MpvRef {
  setPaused(paused: boolean): Promise<void>; seek(seconds: number): Promise<void>; select(type: 'aid' | 'sid', id: string): Promise<void>;
  /** True once mpv has ended the file and its requests are closed. False: not in time, so nothing else may be opened. */
  stop(): Promise<boolean>;
}
type On<T> = (e: { nativeEvent: T }) => void;
export interface MpvProps extends ViewProps {
  ref?: Ref<MpvRef>; source: MpvSource; paused?: boolean; muted?: boolean;
  onState?: On<{ state: 'started' | 'loaded' | 'playing' | 'paused' | 'resumed' | 'buffering' | 'buffered' | 'ended'
    /** 'ended': the source ended by itself (not after stop()). 'hidden': the app went to the background: the module closes the stream by itself, and the view plays nothing more. */
    | 'hidden' }>;
  onFailure?: On<{ kind: 'http' | 'tls' | 'media' | 'source' | 'player' | 'stillOpen'; status?: number; code?: number }>;
  onTime?: On<{ seconds: number }>; onDuration?: On<{ seconds: number }>;
  /** mpv's `track-list`, as JSON. */
  onTracks?: On<{ json: string }>;
}
export const MpvView: ComponentType<MpvProps> = requireNativeView('MpvPlayer');
