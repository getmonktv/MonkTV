// Node (tests and tools): no video. Every open fails as 'unsupported' and nothing runs at import.
import { platform } from '@monktv/platform';
import { createPlayback, type Engine } from './gate';
import { StreamError } from './types';
import type { Format, Playback, Support, TrailerProps, VideoSurfaceProps } from './types';

export * from './types';

const none: Engine = {
  open: () => Promise.reject(new StreamError('unsupported', 'This environment cannot play video')),
  close: () => Promise.resolve(true),
  seek: () => undefined,
  pause: () => undefined,
  resume: () => undefined,
  selectAudio: () => undefined,
  selectText: () => undefined,
  setRate: () => undefined,
  setVolume: () => undefined,
  volumeControl: false,
};

export const playback: Playback = createPlayback(none, platform);
export const support = (_format: Format): Support => 'no';
export const VideoSurface = (_props: VideoSurfaceProps) => null;
export const Trailer = (_p: TrailerProps): null => null;
export const trailers: boolean = false;
