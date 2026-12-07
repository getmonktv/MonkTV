// Node (tests and tools): no video. Every open fails as 'unsupported' and nothing runs at import.
import { platform } from '@monktv/platform';
import { createPlayback, type Engine } from './gate';
import { StreamError } from './types';
import type { Controls, Format, Pip, Playback, Support, TrailerProps, VideoSurfaceProps } from './types';

export * from './types';

const none: Engine = {
  open: () => Promise.reject(new StreamError('unsupported', 'This environment cannot play video')),
  close: () => Promise.resolve(true),
  seek: () => undefined,
  pause: () => undefined,
  resume: () => undefined,
  selectAudio: () => undefined,
  selectText: () => undefined,
  setVolume: () => undefined,
  volumeControl: false,
  controls: {
    speed: false,
    textDelay: false,
    audioDelay: false,
    subtitleSize: false,
    subtitlePosition: false,
    subtitleColor: false,
    subtitleBackground: false,
  },
  adjust: () => undefined,
  style: () => undefined,
};

export const playback: Playback = createPlayback(none, platform);
export const support = (_format: Format): Support => 'no';
export const VideoSurface = (_props: VideoSurfaceProps) => null;
export const Trailer = (_p: TrailerProps): null => null;
export const trailers: boolean = false;
export const underPage: boolean = false;
export const pip: Pip = false;
export const controls: Controls = none.controls;
/** Not a page in a browser: see browser.ts. */
export const browser: boolean = false;
