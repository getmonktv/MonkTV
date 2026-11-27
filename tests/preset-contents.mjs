// P5: every fixture bundle contains only what its target can use. Reads node_modules/<pkg>/ (and workspace
// package files) from all sourcemap `sources` of fixtures/apps/<app>/dist and checks them against allow/deny
// lists generated from the preset definitions (packages/web/src/presets/*.ts) and the caps tables. No bundler plugin.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundlePackages, walk } from '../scripts/lib/bundle-packages.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PEER_OF = { 'html-video': null, hlsjs: 'hls.js', 'hlsjs-light': 'hls.js', shaka: 'shaka-player', 'shaka-dash': 'shaka-player', mpegts: 'mpegts.js' };
const ALL_PEERS = ['hls.js', 'shaka-player', 'mpegts.js', 'media-captions', 'jassub'];
const TABLES = readdirSync(resolve(root, 'packages/core/src/caps')).map((f) => f.replace(/\.ts$/, '')).filter((t) => t !== 'base');
// Build-tool runtime that @vitejs/plugin-legacy adds to TV builds (classic scripts + usage-based polyfills).
const LEGACY_RUNTIME = ['core-js', 'systemjs', 'regenerator-runtime'];

/** Engines a preset registers, read from its static adapter imports. */
function presetEngines(target) {
  const src = readFileSync(resolve(root, `packages/web/src/presets/${target}.ts`), 'utf8');
  return [...src.matchAll(/from '\.\.\/engines\/([a-z-]+)'/g)].map((m) => m[1]);
}

function rules(app) {
  if (app === 'web-video-only') {
    return { allow: ['@tuo/player-core', '@tuo/player-web'], deny: ALL_PEERS, denyFiles: [/presets\//, /features\//, ...TABLES.filter((t) => t !== 'web').map((t) => new RegExp(`caps/${t}\\.`))] };
  }
  const engines = presetEngines(app);
  const peers = [...new Set(engines.map((e) => PEER_OF[e]).filter(Boolean))];
  const tv = app === 'tizen' || app === 'webos';
  return {
    engines,
    allow: ['@tuo/player-core', '@tuo/player-web', ...peers, ...(tv ? LEGACY_RUNTIME : [])],
    deny: ALL_PEERS.filter((p) => peers.indexOf(p) < 0).concat(tv ? ['shaka-player', 'jassub', '@tuo/player-subs-ass'] : []),
    denyFiles: [
      ...TABLES.filter((t) => t !== app).map((t) => new RegExp(`caps/${t}\\.`)),
      ...['web', 'tizen', 'webos'].filter((t) => t !== app).map((t) => new RegExp(`presets/${t}\\.`)),
      ...(tv ? [/features\/pip\./, /features\/airplay\./] : []),
    ],
  };
}

let failed = 0;
for (const app of ['web', 'web-video-only', 'tizen', 'webos']) {
  const dist = resolve(root, 'fixtures/apps', app, 'dist');
  if (!existsSync(dist)) { console.error(`FAIL ${app}: no build (run pnpm fixtures:build)`); failed++; continue; }
  const r = rules(app);
  const found = bundlePackages(dist);
  const errs = [];
  for (const [pkg, files] of found) {
    if (r.deny.indexOf(pkg) >= 0) errs.push(`denied package ${pkg}`);
    else if (r.allow.indexOf(pkg) < 0) errs.push(`package not in allow list: ${pkg}`);
    for (const f of files) for (const re of r.denyFiles) if (re.test(f)) errs.push(`denied file ${pkg}/${f}`);
  }
  // TV fixtures must never import the web preset, in source either.
  if (app === 'tizen' || app === 'webos') {
    for (const f of walk(resolve(root, 'fixtures/apps', app, 'src'), '.ts')) {
      if (/presets\/web['"]/.test(readFileSync(f, 'utf8'))) errs.push(`${f} imports presets/web`);
    }
  }
  const list = [...found.keys()].sort().join(', ');
  if (errs.length) { failed++; console.error(`FAIL ${app}: ${errs.join('; ')}\n     contains: ${list}`); }
  else console.log(`ok   ${app}${r.engines ? ` [engines: ${r.engines.join(', ')}]` : ''}: ${list}`);
}
process.exit(failed ? 1 : 0);
