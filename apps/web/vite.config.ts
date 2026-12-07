// Web shell: `vite build --mode web|tizen|webos|vidaa|desktop` → dist/<mode>/. Platform code is chosen by export
// conditions ([mode, ...defaults]); 'react-native' is react-native-web.
// - web: ES modules for current browsers.
// - desktop: the same, for the Qt WebEngine page of apps/desktop (run from file://).
// - tizen/webos/vidaa: classic scripts (plugin-legacy with usage-based core-js polyfills), base './', no crossorigin
//   attributes (a file: page has origin "null"), no source maps. Tizen and VIDAA: Chromium 68, every chunk lowered to
//   ES2017. webOS: down to webOS 3's Chromium 38, every chunk ES5 (src/webos3-polyfills.ts adds what core-js does not:
//   fetch, AbortController, ResizeObserver), unminified. VIDAA opens the files from a URL (http://, on the owner's
//   network: it has no packaged apps).
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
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

/** Tizen's TV APIs (screensaver control) come from the device. */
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
      ...(target === 'vidaa' ? [vidaaPhone()] : []),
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
