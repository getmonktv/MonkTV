// Keep-awake seam of the running target (DESIGN §5.13).
import type { BuildTarget } from '../contracts';
import { createWebKeepAwake, type KeepAwake } from './keepAwake.web';
import { createTizenKeepAwake } from './keepAwake.tizen';
import { createWebosKeepAwake } from './keepAwake.webos';

export type { KeepAwake };
export function keepAwakeFor(target: Pick<BuildTarget, 'id'>): KeepAwake {
  return target.id === 'tizen' ? createTizenKeepAwake() : target.id === 'webos' ? createWebosKeepAwake() : createWebKeepAwake();
}
