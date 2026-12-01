// Data worker: a separate Vite library build (DESIGN §2.7 "Worker build recipe"): one classic iife file,
// dist/<mode>/data-worker.js, global `MonkTVDataWorker`, target chrome68. Vite sets inlineDynamicImports for iife output
// itself, so the lazy streaming JSON parser is inlined. Polyfills are not injected into workers by plugin-legacy, so the
// entry imports the core-js modules it needs explicitly.
import { iifeBuild } from './vite.shared';

export default iifeBuild('src/worker/data.worker.ts', 'MonkTVDataWorker', 'data-worker.js');
