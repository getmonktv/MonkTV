// Shared pieces of the three Vite builds (app, data worker, EPG addon). DESIGN §2.7 "Worker build recipe", §5.9.
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export const WEB_DIR = fileURLToPath(new URL('.', import.meta.url));
export const TARGETS = ['web', 'tizen', 'webos'] as const;
export type TargetId = (typeof TARGETS)[number];

export function targetOf(mode: string): TargetId {
  if ((TARGETS as readonly string[]).indexOf(mode) < 0) throw new Error(`unknown --mode ${mode}: use web, tizen or webos`);
  return mode as TargetId;
}
export const targetFile = (t: TargetId, file: string): string => resolve(WEB_DIR, 'targets', t, file);
export const outDirOf = (t: TargetId): string => resolve(WEB_DIR, 'dist', t);

/**
 * A classic-iife library build (data worker, EPG addon): one file per build in the UI build's outDir. The UI build runs
 * first and empties that folder, so emptyOutDir stays false here. Vite sets inlineDynamicImports for iife output itself.
 */
export const iifeBuild = (entry: string, name: string, file: string) =>
  defineConfig(({ mode }) => {
    const t = targetOf(mode);
    return {
      root: WEB_DIR,
      publicDir: false,
      // Only the data worker imports '#app-plugins/worker'; the EPG addon never matches this exact alias.
      resolve: { alias: [{ find: /^#app-plugins\/worker$/, replacement: targetFile(t, 'plugins.worker.ts') }] },
      define: { 'process.env.NODE_ENV': JSON.stringify('production') },
      build: {
        outDir: outDirOf(t),
        emptyOutDir: false,
        sourcemap: true,
        // chrome68 + es2017: es-check es2017 is the gate for both worker files (DESIGN §7.3).
        target: ['es2017', 'chrome68'],
        minify: 'esbuild',
        lib: { entry: resolve(WEB_DIR, entry), formats: ['iife'], name, fileName: () => file },
      },
    };
  });
