import { defineConfig } from 'vite';
// Q1 web targets: evergreen + Safari 15 (iOS 15-17.0 best effort). Sourcemaps feed tests/preset-contents.mjs.
export default defineConfig({
  base: './',
  build: { target: ['chrome68', 'edge79', 'firefox78', 'safari15'], outDir: 'dist', sourcemap: true, emptyOutDir: true },
});
