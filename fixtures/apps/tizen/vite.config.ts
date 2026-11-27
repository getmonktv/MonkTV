import { defineConfig, type Plugin } from 'vite';
import legacy from '@vitejs/plugin-legacy';
// Q1 TV build: packaged apps (.wgt/.ipk) load index.html from file:, where ES module scripts are not proven on
// device yet. @vitejs/plugin-legacy with renderModernChunks: false emits classic SystemJS chunks (code splitting
// kept, so lazy peers stay separate chunks) and usage-based polyfills for Chromium 68 (Tizen 2020+, webOS 5+).
//
// plugin-legacy marks its two <script> tags `crossorigin`. A file: page has origin "null", so a CORS-mode script
// load is blocked (Chromium: "blocked by CORS policy", then "System is not defined"). The post-order
// transformIndexHtml hook below (documented Vite plugin API) drops the attribute from those two tags only.
// Whether real Tizen/webOS webviews need this is unverified until the spec-17 device gate; tests/e2e/tv-file.spec.ts
// checks it in desktop Chromium.
const noCrossoriginOnLegacyTags = (): Plugin => ({
  name: 'tv-no-crossorigin-legacy-tags',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler: (html) =>
      html.replace(/<script\b[^>]*\bid="vite-legacy-(?:polyfill|entry)"[^>]*>/g, (tag) => tag.replace(/\s+crossorigin(?:="[^"]*")?/, '')),
  },
});

export default defineConfig({
  base: './',
  plugins: [legacy({ targets: ['chrome 68'], renderModernChunks: false }), noCrossoriginOnLegacyTags()],
  build: { outDir: 'dist', sourcemap: true, emptyOutDir: true },
});
