import { defineConfig } from 'vite';
import legacy from '@vitejs/plugin-legacy';
// Q1 TV build: packaged apps load from file:, where ES module scripts are not proven on device yet.
// @vitejs/plugin-legacy with renderModernChunks: false emits classic SystemJS chunks (code splitting kept,
// so lazy peers stay separate chunks) and usage-based polyfills for Chromium 68 (Tizen 2020+, webOS 5+).
export default defineConfig({
  base: './',
  plugins: [legacy({ targets: ['chrome 68'], renderModernChunks: false })],
  build: { outDir: 'dist', sourcemap: true, emptyOutDir: true },
});
