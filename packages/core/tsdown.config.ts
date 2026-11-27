import { defineConfig } from 'tsdown';
export default defineConfig({
  entry: { index: 'src/index.ts', 'caps/web': 'src/caps/web.ts' },
  format: ['esm'],
  target: 'es2020',
  dts: true,
  platform: 'neutral',
  clean: true,
  outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
});
