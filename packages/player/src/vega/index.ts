// Vega (Fire TV): the native engine (one source per view, closed natively before the next) over the system's player.
import { platform } from '@monktv/platform';
import { createPlayback } from '../gate';
import { createNativeEngine } from '../native/engine';
import type { Downloads, Pip, Playback, TrailerProps, YouTubeStream } from '../types';
import { video } from './video';

export * from '../types';

const { engine, VideoSurface } = createNativeEngine(video);
export { VideoSurface };
export const support = video.support;
export const controls = video.controls;
// No tab slot: one app instance per device.
export const playback: Playback = createPlayback(engine, platform);

/** No trailers on Vega (no stream extraction or player for them in this build yet). */
export const Trailer = (_p: TrailerProps): null => null;
export const trailers: boolean = false;
/** The libraries this build's engine links in, with their licences (Settings › Licences): none of its own. */
export const licences: readonly string[] = [];
/** No YouTube streams here (docs/platforms.md › YouTube): add-ons' YouTube rows are not listed. */
export const youtube: YouTubeStream | undefined = undefined;
export const underPage: boolean = false;
/** A TV floats nothing. */
export const pip: Pip = false;
/** Not here: docs/platforms.md › Downloads. */
export const downloads: Downloads | undefined = undefined;
/** Not a page in a browser: see browser.ts. */
export const browser: boolean = false;
