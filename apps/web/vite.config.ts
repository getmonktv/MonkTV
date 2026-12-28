// Web shell: `vite build --mode web|tizen|webos|vidaa|desktop` → dist/<mode>/. Platform code is chosen by export
// conditions ([mode, ...defaults]); 'react-native' is react-native-web.
// - web: ES modules for current browsers.
// - desktop: the same, for the Qt WebEngine page of apps/desktop (run from file://).
// - tizen/webos/vidaa: classic scripts (plugin-legacy with usage-based core-js polyfills), base './', no crossorigin
//   attributes (a file: page has origin "null"), no source maps. Tizen and VIDAA: Chromium 68, every chunk lowered to
//   ES2017. webOS: down to webOS 3's Chromium 38, every chunk ES5 (src/webos3-polyfills.ts adds what core-js does not:
//   fetch, AbortController, ResizeObserver), unminified. All three keep the engine's JSON and Array methods where
//   core-js would replace them for nothing the app uses (src/legacy-natives.ts). VIDAA opens the files from a URL (http://, on the owner's
//   network: it has no packaged apps).
// - Every target: the sync worker (src/sync-worker.ts) is a classic script of its own, on @monktv/platform/worker
//   (workerPlatform); on TVs lowered and given its own polyfills (lowerWorker), since plugin-legacy handles no worker.
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { transformAsync } from '@babel/core';
import {
  build,
  defineConfig,
  defaultClientConditions,
  defaultServerConditions,
  loadEnv,
  transformWithEsbuild,
  type Plugin,
} from 'vite';
import react from '@vitejs/plugin-react';
import legacy, { detectPolyfills } from '@vitejs/plugin-legacy';
import pkg from './package.json' with { type: 'json' };

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const TARGETS = ['web', 'tizen', 'webos', 'vidaa', 'desktop'] as const;
type Target = (typeof TARGETS)[number];
/** The build's target is its mode; any other mode is an error (a mistyped one would build the web target). */
const targetOf = (mode: string): Target => {
  const target = TARGETS.find((t) => t === mode);
  if (!target) throw new Error(`vite --mode must be one of ${TARGETS.join(', ')}, not ${mode}`);
  return target;
};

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

/** First in every legacy polyfill chunk: core-js keeps the engine's JSON and Array methods (see the file). */
const natives = fileURLToPath(new URL('./src/legacy-natives.ts', import.meta.url));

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

/** The sync worker's platform (packages/platform/src/worker.ts: fetch and the page's storage, no DOM). The worker
 *  resolves with the page's export conditions, which would give it the page's platform; a worker plugin's resolveId
 *  is the one hook that changes the worker alone. */
const workerPlatform = (): Plugin => ({
  name: 'monktv-worker-platform',
  enforce: 'pre',
  resolveId(id, importer) {
    return id === '@monktv/platform' ? this.resolve('@monktv/platform/worker', importer, { skipSelf: true }) : null;
  },
});

const HERE = fileURLToPath(new URL('.', import.meta.url));
const PRELUDE = '\0monktv-worker-prelude';
/** The sync worker on a TV's engine. Once its bundle is complete (oxc minifies after renderChunk and would write
 *  modern syntax back), it is lowered as the page's chunks are (Chromium 38: ES5 by Babel, as plugin-legacy does; 68:
 *  ES2017) and preceded by what its code uses and the engine lacks: legacy-natives first as in the page, the core-js
 *  modules its lowered code calls for, and on 38 AbortController and fetch (webos3-polyfills.ts reads `window`, which a
 *  worker has not). */
const lowerWorker = (engine: 'chrome 38' | 'chrome 68'): Plugin => {
  const lower = async (code: string, file: string): Promise<string> => {
    if (engine === 'chrome 68')
      return (
        await transformWithEsbuild(code, file, { loader: 'js', target: 'es2017', format: 'iife', sourcemap: false })
      ).code;
    const r = await transformAsync(code, {
      babelrc: false,
      configFile: false,
      cwd: HERE,
      sourceType: 'script',
      // What Babel does by itself past 500 KB, said so: no note in the build's output.
      compact: true,
      presets: [['@babel/preset-env', { targets: engine, modules: false }]],
    });
    if (!r?.code) throw new Error(`${file}: Babel gave no code`);
    return r.code;
  };
  /** The imports, in order, as one classic script (plugin-legacy builds its polyfill chunk the same way). */
  const prelude = async (imports: string[]): Promise<string> => {
    const res = await build({
      root: HERE,
      configFile: false,
      envDir: false,
      logLevel: 'silent',
      plugins: [
        {
          name: 'monktv-worker-prelude',
          resolveId: (id) => (id === PRELUDE ? id : null),
          load: (id) => (id === PRELUDE ? imports.map((i) => `import ${JSON.stringify(i)};`).join('\n') : null),
        },
      ],
      build: {
        write: false,
        minify: engine === 'chrome 68',
        rolldownOptions: { input: PRELUDE, output: { format: 'iife' } },
      },
    });
    const out = Array.isArray(res) ? res[0] : res;
    const chunk = out && 'output' in out ? out.output.find((c) => c.type === 'chunk') : undefined;
    if (!chunk) throw new Error('the sync worker prelude did not build');
    return lower(chunk.code, 'prelude.js');
  };
  return {
    name: 'monktv-lower-worker',
    apply: 'build',
    async generateBundle(_, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue;
        const code = await lower(chunk.code, chunk.fileName);
        const found = new Set<string>();
        await detectPolyfills(code, [engine], {}, found);
        const webApis =
          engine === 'chrome 38' ? ['abortcontroller-polyfill/dist/abortcontroller-polyfill-only', 'whatwg-fetch'] : [];
        chunk.code = `${await prelude([natives, ...found, ...webApis])}\n${code}`;
      }
    },
  };
};

/** The font's licence ships beside the files in every web build (docs/design.md › Type): licenses/OFL.txt. */
const fontLicence = (): Plugin => ({
  name: 'monktv-font-licence',
  apply: 'build',
  generateBundle() {
    const source = readFileSync(new URL('../../packages/app/fonts/OFL.txt', import.meta.url), 'utf8');
    this.emitFile({ type: 'asset', fileName: 'licenses/OFL.txt', source });
  },
});

/** The launch screen (docs/motion.md › Launch): the app icon's drawing, off (the ink at .4, the Play Stone), drawn from
 *  the mark's masters into `#splash`, and an inline script that adds `go` to <html> above this build's lowEnd cut (the
 *  cuts of platform/src/{webos,tizen,vidaa}.ts), under which index.html's CSS lights him up, stamps the Play and wakes
 *  him when the app is ready (platform.ready()). webOS starts lit and large (`still`): its own splash (splash.png)
 *  comes first and LG rejects one that reads as a black screen, so both draw Still at 40 vh and only the wake is left. */
const splash = (target: string): Plugin => {
  const read = (f: string): string =>
    readFileSync(new URL(`../../docs/design/mark/${f}.svg`, import.meta.url), 'utf8')
      .split('#1B1713')
      .join('#F2EBDD');
  const layer = (f: string, id: string, fill?: string): string => {
    const g = new RegExp(`<g id="${id}"[^>]*>[\\s\\S]*?</g>`).exec(read(f));
    if (!g) throw new Error(`${f}.svg has no #${id}`);
    return `<svg viewBox="0 0 200 200">${fill ? g[0].replace(/fill="[^"]+"/, `fill="${fill}"`) : g[0]}</svg>`;
  };
  const mark =
    `<div class="mark${target === 'webos' ? ' still' : ''}"><div class="lit">${layer('still', 'enso')}` +
    `<div class="lids">${layer('still', 'lids')}</div><div class="eyes">${layer('awake', 'eyes')}</div></div>` +
    `<div class="stone">${layer('still', 'seal', '#7A7166')}</div><div class="seal">${layer('still', 'seal')}</div></div>`;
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
        .replace('<div id="splash"></div>', `<div id="splash">${mark}</div>`)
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

/** The web target's service worker (src/service-worker.ts), with every file of the build but the source maps. */
const serviceWorker = (): Plugin => ({
  name: 'monktv-service-worker',
  apply: 'build',
  enforce: 'post',
  async generateBundle(_, bundle) {
    const files = Object.keys(bundle).filter((f) => !/\.map$|\.html$|^licenses\//.test(f));
    const src = fileURLToPath(new URL('./src/service-worker.ts', import.meta.url));
    const { code } = await transformWithEsbuild(readFileSync(src, 'utf8'), src, {
      format: 'iife',
      minify: true,
      sourcemap: false,
      define: {
        __FILES__: JSON.stringify([...files, 'manifest.webmanifest', 'icon.png', 'favicon.svg']),
        __BUILD__: JSON.stringify(createHash('sha256').update(files.join()).digest('hex').slice(0, 12)),
      },
    });
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: code });
  },
});

/** Tizen's TV APIs (screensaver control, AVPlay) come from the device. */
const tizenWebapis = (): Plugin => ({
  name: 'monktv-tizen-webapis',
  transformIndexHtml: {
    order: 'post',
    handler: () => [{ tag: 'script', attrs: { src: '$WEBAPIS/webapis/webapis.js' }, injectTo: 'head-prepend' }],
  },
});

/**
 * VIDAA's "Type on your phone" (packages/platform/src/vidaa.ts): the computer that serves the VIDAA build on the
 * owner's network carries a TV form's page to the phone and the phone's answer back, as Android TV's own server does.
 * One form at a time, in memory only: `POST /phone` (the TV, with the page) opens it at a random path; the phone GETs
 * the page and POSTs one answer there; the TV takes it from `<path>/answer` (held up to 25 s, then 204) and the form is
 * gone; `DELETE <path>` closes it, and it closes by itself after 10 minutes. Answers are never logged.
 */
const vidaaPhone = (): Plugin => {
  type Form = { path: string; page: string; answer?: string; waiting?: (body: string | undefined) => void };
  let form: Form | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  const close = (): void => {
    const f = form;
    form = undefined;
    clearTimeout(expiry);
    f?.waiting?.(undefined);
  };
  const read = (req: IncomingMessage, max: number): Promise<string | undefined> =>
    new Promise((done) => {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', (c: string) => {
        body += c;
        if (body.length > max) req.destroy();
      });
      req.on('end', () => done(body));
      req.on('error', () => done(undefined));
      req.on('close', () => done(undefined));
    });
  const send = (res: ServerResponse, status: number, body = '', type = 'text/plain'): void => {
    res.writeHead(status, {
      'Content-Type': `${type}; charset=utf-8`,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    });
    res.end(body);
  };
  return {
    name: 'monktv-vidaa-phone',
    configurePreviewServer(server) {
      server.middlewares.use('/phone', (req, res) => {
        void (async () => {
          const at = (req.url ?? '/').split('?')[0]!.replace(/\/+$/, '');
          if (at === '' && req.method === 'POST') {
            const page = await read(req, 256 * 1024);
            if (!page) return send(res, 400);
            close();
            form = { path: `/phone/${randomUUID()}`, page };
            expiry = setTimeout(close, 10 * 60_000);
            return send(res, 200, JSON.stringify({ path: form.path }), 'application/json');
          }
          const f = form;
          const mine = f && `/phone${at}`.startsWith(f.path) ? `/phone${at}`.slice(f.path.length) : undefined;
          if (!f || mine === undefined) return send(res, 404);
          if (mine === '' && req.method === 'GET') return send(res, 200, f.page, 'text/html');
          if (mine === '' && req.method === 'POST') {
            if (f.answer !== undefined) return send(res, 404);
            const body = await read(req, 64 * 1024);
            if (body === undefined || form !== f || f.answer !== undefined) return send(res, 404);
            f.answer = body;
            f.waiting?.(body);
            return send(res, 200);
          }
          if (mine === '' && req.method === 'DELETE') {
            close();
            return send(res, 204);
          }
          if (mine === '/answer' && req.method === 'GET') {
            const got = (body: string | undefined): void => {
              clearTimeout(hold);
              if (f.waiting === got) f.waiting = undefined;
              if (body === undefined) return send(res, form === f ? 204 : 404);
              close();
              send(res, 200, body, 'application/json');
            };
            if (f.answer !== undefined) return got(f.answer);
            f.waiting?.(undefined);
            const hold = setTimeout(() => got(undefined), 25_000);
            f.waiting = got;
            req.on('close', () => {
              if (f.waiting === got) {
                f.waiting = undefined;
                clearTimeout(hold);
              }
            });
            return;
          }
          send(res, 404);
        })();
      });
    },
  };
};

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
      // The sync worker's platform.cors (the page's comes from its target): apps/desktop turns Chromium's CORS off for
      // workers too; whether Samsung's and LG's leave reaches one is not known, so there a refusal is tried in the page.
      __MONKTV_CORS__: JSON.stringify(target !== 'desktop'),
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
    // react-native-svg's elements import its fabric/NativeSvg*Module files, which import TurboModuleRegistry from
    // 'react-native'; react-native-web has none, and nothing on the web runs them. Without shimMissingExports, here
    // and in build, every build stops on MISSING_EXPORT. The shim covers every module, ours too: a platform or player
    // entry missing an export the app imports builds with `undefined` in its place, and only a typecheck of that entry
    // against its contract catches it.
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
              additionalLegacyPolyfills: [
                natives,
                fileURLToPath(new URL('./src/webos3-polyfills.ts', import.meta.url)),
              ],
            }),
            noCrossorigin(),
            lowerToEs5(),
          ]
        : []),
      // Tizen and VIDAA: Chromium 68.
      ...(target === 'tizen' || target === 'vidaa'
        ? [
            legacy({ targets: ['chrome 68'], renderModernChunks: false, additionalLegacyPolyfills: [natives] }),
            noCrossorigin(),
            lowerToEs2017(),
          ]
        : []),
      ...(target === 'tizen' ? [tizenWebapis()] : []),
      ...(target === 'web' ? [webManifest(), serviceWorker()] : []),
      ...(target === 'vidaa' ? [vidaaPhone()] : []),
    ],
    // A classic script (a module worker would not start from file://), a fresh one for each source's sync.
    worker: {
      format: 'iife',
      plugins: () => [
        workerPlatform(),
        ...(target === 'webos' ? [lowerWorker('chrome 38')] : tv ? [lowerWorker('chrome 68')] : []),
      ],
    },
    build: {
      outDir: `dist/${target}`,
      emptyOutDir: true,
      sourcemap: !tv,
      // The minifier writes modern syntax (template literals, arrows) back into Babel's ES5.
      ...(target === 'webos' ? { minify: false } : {}),
      // react-native-svg's TurboModuleRegistry import (optimizeDeps above).
      rolldownOptions: { shimMissingExports: true },
      ...(tv ? {} : { target: ['chrome87', 'edge88', 'firefox78', 'safari15'] }),
    },
  };
});
