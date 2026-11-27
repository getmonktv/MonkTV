import { makeHlsAdapter } from './hlsjs-shared';

/** hls.js full build, loaded with a dynamic import inside create(). */
export const hlsjsEngine = makeHlsAdapter(() => import('hls.js'));
export default hlsjsEngine;
