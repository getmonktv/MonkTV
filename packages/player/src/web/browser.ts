// The web build's entry: the DOM entry (index.ts, which Tizen and webOS use alone) plus trailers, which only browsers
// play here, so the TV bundles never carry their driver. These exports shadow index.ts's stubs.
import { animation, platform } from '@monktv/platform';
import { playback } from './index';
import { createTrailer } from './trailer';

export * from './index';
export const Trailer = createTrailer(playback, platform, () => animation.on);
export const trailers: boolean = !platform.lowEnd;
