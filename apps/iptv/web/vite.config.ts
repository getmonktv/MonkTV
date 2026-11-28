// App build: `vite build --mode web|tizen|webos` → dist/<mode>/ (DESIGN §5.9, R-stack §5).
// - web: ES modules for the browsers in the support statement.
// - tizen/webos: @vitejs/plugin-legacy (chrome 68, renderModernChunks:false → classic SystemJS chunks + usage-based
//   core-js polyfills) plus the crossorigin strip of the player TV fixtures (a file: page has origin "null", so a
//   CORS-mode script load is blocked; the post-order transformIndexHtml hook drops the attribute from the two legacy tags).
import { existsSync } from 'node:fs';
import { defineConfig, transformWithEsbuild, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import legacy from '@vitejs/plugin-legacy';
import { WEB_DIR, outDirOf, resolveFromApp, targetFile, targetOf } from './vite.shared';

const noCrossoriginOnLegacyTags = (): Plugin => ({
  name: 'tv-no-crossorigin-legacy-tags',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler: (html) =>
      html.replace(/<script\b[^>]*\bid="vite-legacy-(?:polyfill|entry)"[^>]*>/g, (tag) => tag.replace(/\s+crossorigin(?:="[^"]*")?/, '')),
  },
});

// plugin-legacy's babel pass targets chrome 68, which parses object spread and optional catch binding, so those reach
// the legacy chunks from dependencies (idb's object spread, the commonjs interop helper's `catch {}`). es-check es2017 is
// the TV gate (DESIGN §7.3), so every legacy chunk gets one more syntax-lowering pass with Vite's documented
// transformWithEsbuild (target es2017; no polyfills, no minification change; source maps are chained by Rollup).
const lowerLegacyChunksToEs2017 = (): Plugin => ({
  name: 'tv-lower-legacy-chunks-es2017',
  apply: 'build',
  enforce: 'post',
  async renderChunk(code, chunk) {
    if (!/-legacy[-.]/.test(chunk.fileName)) return null;
    const r = await transformWithEsbuild(code, chunk.fileName, { loader: 'js', target: 'es2017', sourcemap: true });
    return { code: r.code, map: r.map };
  },
});

export default defineConfig(({ mode }) => {
  const t = targetOf(mode);
  const tv = t !== 'web';
  const pub = targetFile(t, 'public');
  return {
    root: WEB_DIR,
    base: './',
    publicDir: existsSync(pub) ? pub : false,
    resolve: {
      alias: [
        // Shared app code imports 'react-native'; on web/TV that is react-native-web (DESIGN §5.1).
        { find: /^react-native$/, replacement: 'react-native-web' },
        { find: /^#app-plugins\/ui$/, replacement: targetFile(t, 'plugins.ui.ts') },
        { find: /^#tuo-preset$/, replacement: `@tuo/player-web/presets/${t}` },
      ],
    },
    plugins: [
      resolveFromApp(),
      react(),
      ...(tv ? [legacy({ targets: ['chrome 68'], renderModernChunks: false }), noCrossoriginOnLegacyTags(), lowerLegacyChunksToEs2017()] : []),
    ],
    build: {
      outDir: outDirOf(t),
      emptyOutDir: true,
      sourcemap: true,
      // Lazy chunks get a `chunk-` prefix, so the entry is the only `index-*.js` (`index-legacy-*.js` on TV) and the
      // size-limit "initial UI JS" globs measure exactly the entry (screens are `screens/<id>/index.tsx` chunks).
      rollupOptions: { output: { chunkFileNames: 'assets/chunk-[name]-[hash].js' } },
      ...(tv ? {} : { target: ['chrome68', 'edge79', 'firefox78', 'safari15'] }),
    },
  };
});
