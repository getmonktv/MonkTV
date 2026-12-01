import { makeShakaAdapter } from './shaka-shared';

/** Shaka Player full build (DASH + HLS + DRM), shaka-player/dist/shaka-player.compiled.js. */
export const shakaEngine = makeShakaAdapter(['dash', 'hls'], () => import('shaka-player/dist/shaka-player.compiled.js'));
export default shakaEngine;
