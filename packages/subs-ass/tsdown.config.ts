import { defineConfig } from 'tsdown';
export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: ['esm'],
  target: ['es2017', 'chrome68', 'safari15'],
  dts: true,
  platform: 'browser',
  clean: true,
  // jassub is a regular dependency loaded with import(); its worker and WASM files are never inlined.
  deps: { neverBundle: [/^@tuo\/player-core/, /^jassub/] },
  outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
});
