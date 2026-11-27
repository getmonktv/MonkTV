import { defineConfig } from 'tsdown';
export default defineConfig({
  entry: {
    index: 'src/index.ts',
    probe: 'src/probe.ts',
    'engines/html-video': 'src/engines/html-video.ts',
    'engines/hlsjs': 'src/engines/hlsjs.ts',
    'engines/hlsjs-light': 'src/engines/hlsjs-light.ts',
    'engines/shaka': 'src/engines/shaka.ts',
    'engines/shaka-dash': 'src/engines/shaka-dash.ts',
    'engines/mpegts': 'src/engines/mpegts.ts',
  },
  format: ['esm'],
  target: 'es2020',
  dts: true,
  platform: 'browser',
  clean: true,
  deps: { neverBundle: [/^@tuo\/player-core/, /^hls\.js/, /^shaka-player/, /^mpegts\.js/] },
  outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
});
