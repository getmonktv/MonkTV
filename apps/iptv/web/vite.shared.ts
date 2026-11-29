// Shared pieces of the three Vite builds (app, data worker, EPG addon). DESIGN §2.7 "Worker build recipe", §5.9.
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const WEB_DIR = fileURLToPath(new URL('.', import.meta.url));
export const TARGETS = ['web', 'tizen', 'webos'] as const;
export type TargetId = (typeof TARGETS)[number];

export function targetOf(mode: string): TargetId {
  if ((TARGETS as readonly string[]).indexOf(mode) < 0) throw new Error(`unknown --mode ${mode}: use web, tizen or webos`);
  return mode as TargetId;
}
export const targetFile = (t: TargetId, file: string): string => resolve(WEB_DIR, 'targets', t, file);
export const outDirOf = (t: TargetId): string => resolve(WEB_DIR, 'dist', t);
