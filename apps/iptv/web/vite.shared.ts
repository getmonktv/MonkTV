// Shared pieces of the three Vite builds (app, data worker, EPG addon). DESIGN §2.7 "Worker build recipe", §5.9.
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

export const WEB_DIR = fileURLToPath(new URL('.', import.meta.url));
export const APP_DIR = resolve(WEB_DIR, '../app');
export const TARGETS = ['web', 'tizen', 'webos'] as const;
export type TargetId = (typeof TARGETS)[number];

export function targetOf(mode: string): TargetId {
  if ((TARGETS as readonly string[]).indexOf(mode) < 0) throw new Error(`unknown --mode ${mode}: use web, tizen or webos`);
  return mode as TargetId;
}
export const targetFile = (t: TargetId, file: string): string => resolve(WEB_DIR, 'targets', t, file);
export const outDirOf = (t: TargetId): string => resolve(WEB_DIR, 'dist', t);

/**
 * The plugin registries in targets/<t>/ import the @tuo/* packages the shared app depends on (source plugins, meta,
 * catalog-store). They are dependencies of @tuo-app/iptv, not of this package, so bare @tuo/* imports from files of
 * this package are resolved as if imported from the app (documented Vite plugin API: `this.resolve` with another
 * importer). Same packages, same versions, one copy in the bundle.
 */
export function resolveFromApp(): Plugin {
  const anchor = resolve(APP_DIR, 'src/main.tsx');
  return {
    name: 'tuo-resolve-from-app',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!importer || !source.startsWith('@tuo/') || !importer.startsWith(WEB_DIR) || importer.indexOf('/node_modules/') >= 0) return null;
      return this.resolve(source, anchor, Object.assign({}, options, { skipSelf: true }));
    },
  };
}
