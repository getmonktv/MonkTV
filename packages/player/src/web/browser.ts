// The web and VIDAA builds' entry: the DOM entry (index.ts, which Tizen and webOS use alone) plus trailers in YouTube's
// player, which only pages served over http(s) can have (YouTube refuses file://), so the Tizen and webOS bundles never
// carry their driver. These exports shadow index.ts's stubs.
import { animation, platform } from '@monktv/platform';
import { playback } from './index';
import { createTrailer } from './trailer';

export * from './index';
export const Trailer = createTrailer(playback, platform, () => animation.on);
export const trailers: boolean = !platform.lowEnd;
/** A page in a browser: what it cannot play (a format, CORS, http in https, headers) the MonkTV apps can. */
export const browser: boolean = true;
