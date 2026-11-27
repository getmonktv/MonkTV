import { defineConfig } from 'tsdown';
const entries = [
  'engines/html-video', 'engines/hlsjs', 'engines/hlsjs-light', 'engines/shaka', 'engines/shaka-dash', 'engines/mpegts',
  'presets/web', 'presets/tizen', 'presets/webos',
  'features/fullscreen', 'features/media-session', 'features/pip', 'features/airplay',
];
// Q1: lowered for Chromium 68 (Tizen 2020+, webOS 5+) and Safari 15; import() stays (lazy peers).
export default defineConfig({
  entry: { index: 'src/index.ts', probe: 'src/probe.ts', ...Object.fromEntries(entries.map((e) => [e, `src/${e}.ts`])) },
  format: ['esm'],
  target: ['es2017', 'chrome68', 'safari15'],
  dts: true,
  platform: 'browser',
  clean: true,
  deps: { neverBundle: [/^@tuo\/player-core/, /^hls\.js/, /^shaka-player/, /^mpegts\.js/] },
  outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
});
