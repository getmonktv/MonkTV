import { makeShakaAdapter } from './shaka-shared';

/** Shaka Player DASH-only build, shaka-player/dist/shaka-player.dash.js. */
export const shakaDashEngine = makeShakaAdapter(['dash'], () => import('shaka-player/dist/shaka-player.dash.js'));
export default shakaDashEngine;
