import type { EngineId, PlayerError } from '@monktv/player-core';
import { mapMedia3Error, type NativeError } from './map-media3';
import { mapMpvError } from './map-mpv';

/** What differs between the engines behind the same view events. */
export interface NativeRuntime {
  engine: Extract<EngineId, 'media3' | 'mpv'>;
  platform: 'android' | 'ios';
  /** In messages. */
  name: string;
  mapError(e: NativeError | undefined): Pick<PlayerError, 'code' | 'message'> & Partial<PlayerError>;
}

export const MEDIA3: NativeRuntime = { engine: 'media3', platform: 'android', name: 'Media3 on Android', mapError: mapMedia3Error };
export const MPV: NativeRuntime = { engine: 'mpv', platform: 'ios', name: 'mpv on iPhone', mapError: mapMpvError };
