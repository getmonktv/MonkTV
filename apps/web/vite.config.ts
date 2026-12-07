// Web shell: `vite build --mode web|tizen|webos|vidaa|desktop` → dist/<mode>/. Platform code is chosen by export
// conditions ([mode, ...defaults]); 'react-native' is react-native-web.
// - web: ES modules for current browsers.
// - desktop: the same, for the Qt WebEngine page of apps/desktop (run from file://).
// - tizen/webos/vidaa: classic scripts (plugin-legacy with usage-based core-js polyfills), base './', no crossorigin
//   attributes (a file: page has origin "null"), no source maps. Tizen and VIDAA: Chromium 68, every chunk lowered to
//   ES2017. webOS: down to webOS 3's Chromium 38, every chunk ES5 (src/webos3-polyfills.ts adds what core-js does not:
//   fetch, AbortController, ResizeObserver), unminified. VIDAA opens the files from a URL (http://, on the owner's
//   network: it has no packaged apps).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  defineConfig,
  defaultClientConditions,
  defaultServerConditions,
  loadEnv,
  transformWithEsbuild,
  type Plugin,
} from 'vite';
import react from '@vitejs/plugin-react';
import legacy from '@vitejs/plugin-legacy';
import pkg from './package.json' with { type: 'json' };

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const TARGETS = ['web', 'tizen', 'webos', 'vidaa', 'desktop'] as const;
type Target = (typeof TARGETS)[number];
const targetOf = (mode: string): Target => TARGETS.find((t) => t === mode) ?? 'web';

/** plugin-legacy marks its two <script> tags `crossorigin`: a file: page (origin "null") then blocks them. */
const noCrossorigin = (): Plugin => ({
  name: 'monktv-no-crossorigin',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler: (html) => html.replace(/<script\b[^>]*>/g, (tag) => tag.replace(/\s+crossorigin(?:="[^"]*")?/, '')),
  },
});

/** The legacy pass targets chrome 68, which parses object spread and `catch {}`; the TV gate is ES2017, so every
 *  legacy chunk is lowered once more. esbuild, not oxc: oxc imports its helpers with require(), which a SystemJS chunk
 *  does not have; esbuild inlines them. */
const lowerToEs2017 = (): Plugin => ({
  name: 'monktv-lower-es2017',
  apply: 'build',
  enforce: 'post',
  async renderChunk(code, chunk) {
    if (!/-legacy[-.]/.test(chunk.fileName)) return null;
    // iife: the inlined helpers stay inside the chunk (classic scripts share one global scope).
    const r = await transformWithEsbuild(code, chunk.fileName, {
      loader: 'js',
      target: 'es2017',
      format: 'iife',
      sourcemap: false,
    });
    return { code: r.code, map: null };
  },
});

/** webOS 3.x (Chromium 38): Babel's chunks are ES5, but plugin-legacy's polyfill chunk carries Rolldown's runtime
 *  (arrow functions). Every legacy file is lowered to ES5 once the bundle is complete. */
const lowerToEs5 = (): Plugin => ({
  name: 'monktv-lower-es5',
  apply: 'build',
  enforce: 'post',
  async generateBundle(_, bundle) {
    for (const file of Object.values(bundle)) {
      if (!/-legacy[-.].*\.js$/.test(file.fileName)) continue;
      const code = file.type === 'chunk' ? file.code : String(file.source);
      const r = await transformWithEsbuild(code, file.fileName, { loader: 'js', target: 'es5', sourcemap: false });
      if (file.type === 'chunk') file.code = r.code;
      else file.source = r.code;
    }
  },
});

/** The font's licence ships beside the files in every web build (docs/design.md › Type): licenses/OFL.txt. */
const fontLicence = (): Plugin => ({
  name: 'monktv-font-licence',
  apply: 'build',
  generateBundle() {
    const source = readFileSync(new URL('../../packages/app/fonts/OFL.txt', import.meta.url), 'utf8');
    this.emitFile({ type: 'asset', fileName: 'licenses/OFL.txt', source });
  },
});

/** The launch screen (docs/motion.md › Launch): the Still lockup drawn from the mark's masters into `#splash`, and an
 *  inline script that adds `go` to <html> above this build's lowEnd cut (the cuts of platform/src/{webos,tizen,vidaa}.ts),
 *  under which index.html's CSS wipes the ensō, fades the lids in and stamps the Play. */
const splash = (target: string): Plugin => {
  const read = (f: string): string =>
    readFileSync(new URL(`../../docs/design/mark/${f}.svg`, import.meta.url), 'utf8')
      .split('#1B1713')
      .join('#F2EBDD');
  const layer = (f: string, id: string): string => {
    const g = new RegExp(`<g id="${id}"[^>]*>[\\s\\S]*?</g>`).exec(read(f));
    if (!g) throw new Error(`${f}.svg has no #${id}`);
    return `<svg viewBox="0 0 200 200">${g[0]}</svg>`;
  };
  const word = read('wordmark-night')
    .replace(/<title>[\s\S]*?<\/title>/, '')
    .replace(/ width="\d+" height="\d+"/, '');
  const enso = layer('brush-still', 'enso');
  // Each half: a clip holding a rotor that turns 180°, holding the ensō turned back (docs/motion.md › Wipe).
  const half = (n: number): string =>
    `<div class="h h${n}"><div class="r"><div class="c"><div class="i"><div class="b">${enso}</div></div></div></div></div>`;
  const mark =
    `<div class="mark"><div class="enso">${half(1)}${half(2)}</div>` +
    `<div class="lids">${layer('brush-still', 'lids')}</div><div class="eyes">${layer('brush-awake', 'eyes')}</div>` +
    `<div class="seal">${layer('brush-still', 'seal')}</div></div>`;
  const chrome = (n: number): string => `var m=/Chrome\\/(\\d+)/.exec(navigator.userAgent);go=!!m&&+m[1]>${n};`;
  const cut =
    target === 'webos'
      ? chrome(79)
      : target === 'vidaa'
        ? chrome(88)
        : target === 'tizen'
          ? "try{go=parseFloat(tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version'))>=6.5}catch(e){}"
          : 'go=true;';
  return {
    name: 'monktv-splash',
    transformIndexHtml: (html) =>
      html
        .replace('<div id="splash"></div>', `<div id="splash"><div class="lock">${mark}${word}</div></div>`)
        .replace(
          '<!-- splash: go -->',
          `<script>(function(){var go=false;${cut}if(go)document.documentElement.className+=' go'})()</script>`,
        ),
  };
};

/** The web target is an installable web app: its manifest (targets/web/manifest.webmanifest). */
const webManifest = (): Plugin => ({
  name: 'monktv-manifest',
  transformIndexHtml: () => [
    { tag: 'link', attrs: { rel: 'manifest', href: './manifest.webmanifest' }, injectTo: 'head' },
  ],
});

/** Tizen's TV APIs (screensaver control) come from the device. */
const tizenWebapis = (): Plugin => ({
  name: 'monktv-tizen-webapis',
  transformIndexHtml: {
    order: 'post',
    handler: () => [{ tag: 'script', attrs: { src: '$WEBAPIS/webapis/webapis.js' }, injectTo: 'head-prepend' }],
  },
});

/** react-native-web packages ship `.web.js` files beside their native ones. */
const EXTENSIONS = [
  '.web.tsx',
  '.web.ts',
  '.web.mjs',
  '.web.js',
  '.mjs',
  '.js',
  '.mts',
  '.ts',
  '.jsx',
  '.tsx',
  '.json',
];

export default defineConfig(({ mode, command }) => {
  const target = targetOf(mode);
  const tv = target !== 'web' && target !== 'desktop';
  const env = loadEnv(mode, ROOT, 'MONKTV_');
  return {
    base: './',
    // Each target's own files: TV manifests and every target's icon.png.
    publicDir: `targets/${target}`,
    envDir: false,
    define: {
      // The bundled TMDB key (repo-root .env.local). It ships in the build by design; it is never logged.
      __MONKTV_TMDB_KEY__: JSON.stringify(env.MONKTV_TMDB_KEY || ''),
      __MONKTV_VERSION__: JSON.stringify(pkg.version),
      // Where a browser user gets the MonkTV app (MONKTV_APP_URL_DESKTOP / _IOS / _ANDROID in .env.local): offered when
      // the browser cannot play or reach what the app can. The web target only: TVs and the desktop app are apps.
      __MONKTV_APP_LINKS__: JSON.stringify(
        target === 'web'
          ? { desktop: env.MONKTV_APP_URL_DESKTOP, ios: env.MONKTV_APP_URL_IOS, android: env.MONKTV_APP_URL_ANDROID }
          : {},
      ),
      // `?look=apple|apple-glass|material` draws a phone's chrome and `?phone=1` stands in for Android TV's phone input:
      // under the dev server and in the e2e tests' build (MONKTV_E2E_BUILD=1), never in a shipped build.
      __MONKTV_DEV_LOOK__: JSON.stringify(command === 'serve' || env.MONKTV_E2E_BUILD === '1'),
    },
    resolve: {
      conditions: [target, ...defaultClientConditions],
      alias: [
        { find: /^react-native$/, replacement: 'react-native-web' },
        // react-native-svg's web image helper: react-native-web keeps the asset registry.
        {
          find: /^@react-native\/assets-registry\/registry$/,
          replacement: 'react-native-web/dist/modules/AssetRegistry',
        },
      ],
      extensions: EXTENSIONS,
      dedupe: ['react', 'react-dom', 'react-native-web'],
    },
    ssr: { resolve: { conditions: [target, ...defaultServerConditions] } },
    // react-native-svg's web code imports TurboModuleRegistry, which react-native-web does not have (it is unused there).
    optimizeDeps: { rolldownOptions: { resolve: { extensions: EXTENSIONS }, shimMissingExports: true } },
    plugins: [
      react(),
      fontLicence(),
      splash(target),
      // webOS 3.x (2016-2017) runs Chromium 38: its build is ES5 from Babel, nothing left to lower.
      ...(target === 'webos'
        ? [
            legacy({
              targets: ['chrome 38'],
              renderModernChunks: false,
              additionalLegacyPolyfills: [fileURLToPath(new URL('./src/webos3-polyfills.ts', import.meta.url))],
            }),
            noCrossorigin(),
            lowerToEs5(),
          ]
        : []),
      // Tizen and VIDAA: Chromium 68.
      ...(target === 'tizen' || target === 'vidaa'
        ? [legacy({ targets: ['chrome 68'], renderModernChunks: false }), noCrossorigin(), lowerToEs2017()]
        : []),
      ...(target === 'tizen' ? [tizenWebapis()] : []),
      ...(target === 'web' ? [webManifest()] : []),
    ],
    build: {
      outDir: `dist/${target}`,
      emptyOutDir: true,
      sourcemap: !tv,
      // The profile avatars stay files (packages/app/src/ui/avatars): inlined, all 84 would sit in the code's memory.
      assetsInlineLimit: (file: string) => (/[\\/]avatars[\\/]/.test(file) ? false : undefined),
      // The minifier writes modern syntax (template literals, arrows) back into Babel's ES5.
      ...(target === 'webos' ? { minify: false } : {}),
      rolldownOptions: { shimMissingExports: true },
      ...(tv ? {} : { target: ['chrome87', 'edge88', 'firefox78', 'safari15'] }),
    },
  };
});
