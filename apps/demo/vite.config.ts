import { defineConfig } from 'vite';
// Q6: per-branch https publishing sets DEMO_BASE (e.g. /player/<branch>/). Config only: no deploy step here.
// Q1 web targets. No preset-specific defines: the demo imports presets/web like any web app.
export default defineConfig({
  base: process.env.DEMO_BASE ?? './',
  build: { target: ['chrome68', 'edge79', 'firefox78', 'safari15'], outDir: 'dist', sourcemap: true },
  server: { port: 5173 },
});
