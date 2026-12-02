import { platform } from '@monktv/platform';
import { createPlayback } from '../gate';
import type { Playback, TrailerProps } from '../types';
import { createNativeEngine } from './engine';
import { video } from './video';

export * from '../types';

const { engine, VideoSurface } = createNativeEngine(video);
export { VideoSurface };
export const support = video.support;
// No tab slot: one app instance per device.
export const playback: Playback = createPlayback(engine, platform);

/** No trailer driver yet: none plays. */
export const Trailer = (_p: TrailerProps): null => null;
export const trailers: boolean = false;
