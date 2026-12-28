// Node (tests and tools): no video. Every open fails as 'unsupported' and nothing runs at import.
import { platform } from '@monktv/platform';
import { createPlayback, type Engine, NO_CONTROLS } from './gate';
import { StreamError } from './types';
import type {
  Controls,
  Downloads,
  Format,
  Pip,
  Playback,
  Support,
  TrailerProps,
  VideoSurfaceProps,
  YouTubeStream,
} from './types';

export * from './types';

const none: Engine = {
  open: () => Promise.reject(new StreamError('unsupported', 'This environment cannot play video')),
  close: () => Promise.resolve(true),
  seek: () => undefined,
  pause: () => undefined,
  resume: () => undefined,
  selectAudio: () => undefined,
  selectText: () => undefined,
  controls: NO_CONTROLS,
  adjust: () => undefined,
  style: () => undefined,
};

export const playback: Playback = createPlayback(none, platform);
export const support = (_format: Format): Support => 'no';
export const VideoSurface = (_props: VideoSurfaceProps) => null;
export const Trailer = (_p: TrailerProps): null => null;
export const trailers: boolean = false;
/** The libraries this build's engine links in, with their licences (Settings › Licences): none of its own. */
export const licences: readonly string[] = [];
/** No YouTube streams here (docs/platforms.md › YouTube): add-ons' YouTube rows are not listed. */
export const youtube: YouTubeStream | undefined = undefined;
export const underPage: boolean = false;
export const pip: Pip = false;
export const controls: Controls = none.controls;
/** Not here: docs/platforms.md › Downloads. */
export const downloads: Downloads | undefined = undefined;
/** Not a page in a browser: see browser.ts. */
export const browser: boolean = false;
