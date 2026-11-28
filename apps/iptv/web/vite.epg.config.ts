// EPG addon: a second iife library build (DESIGN §2.7): epg-xmltv (htmlparser2 behind its SAX adapter) + ./gunzip
// (fflate or native DecompressionStream) → dist/<mode>/epg-addon.js, global `TuoEpgAddon`. The data worker loads it with
// importScripts('./epg-addon.js') on the first EPG ingest, so it is not part of the worker's start cost.
import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { WEB_DIR, outDirOf, resolveFromApp, targetOf } from './vite.shared';

export default defineConfig(({ mode }) => {
  const t = targetOf(mode);
  return {
    root: WEB_DIR,
    publicDir: false,
    plugins: [resolveFromApp()],
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
      outDir: outDirOf(t),
      emptyOutDir: false,
      sourcemap: true,
      // chrome68 + es2017: es-check es2017 is the gate for both worker files (DESIGN §7.3).
      target: ['es2017', 'chrome68'],
      minify: 'esbuild',
      lib: { entry: resolve(WEB_DIR, 'src/worker/epg-addon.ts'), formats: ['iife'], name: 'TuoEpgAddon', fileName: () => 'epg-addon.js' },
    },
  };
});
