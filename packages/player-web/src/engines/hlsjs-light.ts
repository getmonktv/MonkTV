import { makeHlsAdapter } from './hlsjs-shared';

/** hls.js light build ('hls.js/light', exported by hls.js 1.7.4): no alternate audio, subtitles or EME. */
export const hlsjsLightEngine = makeHlsAdapter(() => import('hls.js/light'));
export default hlsjsLightEngine;
