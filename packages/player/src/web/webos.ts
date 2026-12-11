import type { Extra } from './engine';

/** LG webOS: every stream plays in LG's media pipeline behind <video src> (LG lists HLS, and the MPEG-TS container among
 *  its formats), so the build carries no add-on. LG: "Playback speed other than 1.0: Not supported". */
export const extra: Extra = { pipeline: ['hls', 'ts'], controls: { speed: false } };
