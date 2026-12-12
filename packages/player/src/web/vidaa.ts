import type { Extra } from './engine';
import { extra as mse } from './mse';

/** Hisense VIDAA: its guide lists the MPEG-TS container for its own player, which can show broadcast H.264 that its MSE
 *  does not (no IDR frames: docs/architecture.md › Traps). Taken there when its <video> says it plays video/mp2t. HLS stays with the
 *  add-on until a set shows that its <video> asks nothing more after a refusal. */
export const extra: Extra = { ...mse, pipeline: ['ts'] };
