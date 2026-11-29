import { defineConfig } from 'tsdown';
// Q1: dist is already lowered for Tizen 2020+/webOS 5+ (Chromium 68) and Safari 15: ?. ?? and class fields are
// transpiled, dynamic import() is kept. Consumers never need to transpile node_modules.
// Peers and dependencies are never bundled: the app's bundler dedupes them. tsdown keeps every declared dependency and
// peerDependency external (subpaths too), so a package's runtime imports must be declared there.
export const lib = (entry: Record<string, string>, platform: 'neutral' | 'browser' = 'neutral') =>
  defineConfig({
    entry,
    format: ['esm'],
    target: ['es2017', 'chrome68', 'safari15'],
    dts: true,
    platform,
    clean: true,
    outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
  });
