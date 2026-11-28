// Data worker: a separate Vite library build (DESIGN §2.7 "Worker build recipe"): one classic iife file,
// dist/<mode>/data-worker.js, global `TuoDataWorker`, target chrome68. Vite sets inlineDynamicImports for iife output
// itself, so the lazy streaming JSON parser is inlined. Polyfills are not injected into workers by plugin-legacy, so the
// entry imports the core-js modules it needs explicitly.
import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { WEB_DIR, outDirOf, resolveFromApp, targetFile, targetOf } from './vite.shared';

export default defineConfig(({ mode }) => {
  const t = targetOf(mode);
  return {
    root: WEB_DIR,
    publicDir: false,
    resolve: { alias: [{ find: /^#app-plugins\/worker$/, replacement: targetFile(t, 'plugins.worker.ts') }] },
    plugins: [resolveFromApp()],
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
      outDir: outDirOf(t),
      emptyOutDir: false,
      sourcemap: true,
      // chrome68 + es2017: es-check es2017 is the gate for both worker files (DESIGN §7.3).
      target: ['es2017', 'chrome68'],
      minify: 'esbuild',
      lib: { entry: resolve(WEB_DIR, 'src/worker/data.worker.ts'), formats: ['iife'], name: 'TuoDataWorker', fileName: () => 'data-worker.js' },
    },
  };
});
