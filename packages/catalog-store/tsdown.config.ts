import { defineConfig } from 'tsdown';
// Q1: dist is already lowered for Tizen 2020+/webOS 5+ (Chromium 68) and Safari 15: ?. ?? and class fields are
// transpiled, dynamic import() is kept. Consumers never need to transpile node_modules.
// Peers and dependencies are never bundled: the app's bundler dedupes them.
export default defineConfig({
  entry: { 'index': 'src/index.ts', 'memory': 'src/memory.ts', 'idb': 'src/idb.ts' },
  format: ['esm'],
  target: ['es2017', 'chrome68', 'safari15'],
  dts: true,
  platform: 'neutral',
  clean: true,
  deps: { neverBundle: [/^@tuo\/source-core/, /^@leeoniya\/ufuzzy/, /^idb/] },
  outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
});
