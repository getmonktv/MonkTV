import { defineConfig } from 'tsdown';
// Q1: dist is already lowered for Tizen 2020+/webOS 5+ (Chromium 68) and Safari 15: ?. ?? and class fields are
// transpiled, dynamic import() is kept. Consumers never need to transpile node_modules.
export default defineConfig({
  entry: { index: 'src/index.ts', 'caps/web': 'src/caps/web.ts', 'caps/tizen': 'src/caps/tizen.ts', 'caps/webos': 'src/caps/webos.ts' },
  format: ['esm'],
  target: ['es2017', 'chrome68', 'safari15'],
  dts: true,
  platform: 'neutral',
  clean: true,
  outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
});
