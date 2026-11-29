import { defineConfig } from 'vite';
import legacy from '@vitejs/plugin-legacy';
import { noCrossoriginOnLegacyTags } from '../../../scripts/lib/no-crossorigin';
// Q1 TV build: packaged apps (.wgt/.ipk) load index.html from file:, where ES module scripts are not proven on
// device yet. @vitejs/plugin-legacy with renderModernChunks: false emits classic SystemJS chunks (code splitting
// kept, so lazy peers stay separate chunks) and usage-based polyfills for Chromium 68 (Tizen 2020+, webOS 5+).

export default defineConfig({
  base: './',
  plugins: [legacy({ targets: ['chrome 68'], renderModernChunks: false }), noCrossoriginOnLegacyTags()],
  build: { outDir: 'dist', sourcemap: true, emptyOutDir: true },
});
