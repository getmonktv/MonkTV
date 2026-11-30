// VLCKit for iPhone (Swift: ios/). A progressive source is read with one HTTP request at a time.
import { requireNativeView } from 'expo';
import type { ComponentType, Ref } from 'react';
import type { ViewProps } from 'react-native';

export interface VlcSource { uri: string; hls?: boolean; live?: boolean; headers?: Record<string, string>; options?: string[] }
export interface VlcRef {
  play(): Promise<void>; pause(): Promise<void>; seek(ms: number): Promise<void>;
  /** Resolves once VLC has stopped and its request has ended; false when that request did not end in time. */
  stop(): Promise<boolean>;
}
type On<T> = (e: { nativeEvent: T }) => void;
export interface VlcProps extends ViewProps {
  ref?: Ref<VlcRef>; source: VlcSource; muted?: boolean;
  onState?: On<{ state: 'opening' | 'playing' | 'paused' | 'stopped' | 'error' }>;
  onFailure?: On<{ kind: 'http' | 'network' | 'noRange' | 'stillOpen'; status?: number; code?: number }>;
  onTime?: On<{ ms: number }>; onLength?: On<{ ms: number }>;
  onTracks?: On<{ audio: { index: number; name: string; selected: boolean }[]; text: { index: number; name: string; selected: boolean }[] }>;
}
export const VlcView: ComponentType<VlcProps> = requireNativeView('VlcPlayer');
