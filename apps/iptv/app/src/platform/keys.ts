// Key map of the running target (constants per target, §5.14). BuildTarget.id is a per-build constant.
import type { BuildTarget, KeyMap } from '../contracts';
import { webKeys, registerKeys as registerWeb } from './keys.web';
import { tizenKeys, registerKeys as registerTizen } from './keys.tizen';
import { webosKeys, registerKeys as registerWebos } from './keys.webos';

export function keyMapFor(target: Pick<BuildTarget, 'id'>): KeyMap {
  return target.id === 'tizen' ? tizenKeys : target.id === 'webos' ? webosKeys : webKeys;
}
export function registerTargetKeys(target: Pick<BuildTarget, 'id'>): string[] {
  return target.id === 'tizen' ? registerTizen() : target.id === 'webos' ? registerWebos() : registerWeb();
}
