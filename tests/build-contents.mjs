// Each web/TV build contains only what it can use, in the right thread. Reads the builds' sourcemaps.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;

const APP_DIST = resolve(root, 'apps/iptv/web/dist');
const pnpmPkg = (name) => new RegExp(`node_modules/${name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}/`);
const ROOT_ENTRY = (pkg) => new RegExp(`packages/${pkg}/src/(?!descriptor\\.|resolver\\.)`);
/** Never in web/TV, either thread: the Stalker client, native-only packages, the SQLite backend. */
const WEB_TV_DENY = [
  ['source-stalker root entry', ROOT_ENTRY('source-stalker')], ['expo-*', /node_modules\/expo(-[^/]+)?\//],
  ['react-navigation', /node_modules\/@react-navigation\//], ['catalog-store ./sqlite', /packages\/catalog-store\/src\/sqlite/],
];
/** Never in a UI-thread bundle: sync clients (source root entries), parsers that live in the worker. */
const UI_DENY = [
  ['source-xtream root entry', ROOT_ENTRY('source-xtream')], ['source-m3u root entry', ROOT_ENTRY('source-m3u')],
  ['source-jellyfin root entry', ROOT_ENTRY('source-jellyfin')],
  ['htmlparser2', pnpmPkg('htmlparser2')], ['fflate', pnpmPkg('fflate')], ['@streamparser/json', pnpmPkg('@streamparser/json')],
  ['source-core ./json-stream', /packages\/source-core\/src\/json-stream\./], ['epg-xmltv', /packages\/epg-xmltv\//],
];
const TV_DENY = [['shaka-player', pnpmPkg('shaka-player')]];
/** Add-ons stay on the UI thread: their URLs and streams never go to the worker. */
const WORKER_DENY = [['stremio-addon', /packages\/stremio-addon\//], ['react', pnpmPkg('react')], ['react-dom', pnpmPkg('react-dom')], ['react-native-web', pnpmPkg('react-native-web')], ['@monktv/player-web', /packages\/player-web\/src\//]];
/** Only in the EPG addon, never in the data worker. */
const DATA_WORKER_DENY = [['htmlparser2', pnpmPkg('htmlparser2')], ['fflate', pnpmPkg('fflate')]];
const sourcesOf = (file) => {
  if (!existsSync(`${file}.map`)) return null;
  const j = JSON.parse(readFileSync(`${file}.map`, 'utf8'));
  return (j.sources ?? []).map((x) => resolve(dirname(file), j.sourceRoot ?? '', x).replace(/\\/g, '/'));
};
for (const t of ['web', 'tizen', 'webos']) {
  const dir = resolve(APP_DIST, t);
  if (!existsSync(dir)) { console.error(`FAIL iptv ${t}: no build (run pnpm --filter @monktv-app/iptv-web build)`); failed++; continue; }
  const tv = t !== 'web';
  const errs = [];
  const check = (thread, file, rulesList) => {
    const src = sourcesOf(file);
    if (src === null) { errs.push(`${thread}: no sourcemap for ${file}`); return 0; }
    for (const x of src) for (const [label, re] of rulesList) if (re.test(x)) errs.push(`${thread} ${file.slice(dir.length + 1)}: ${label} (${x.slice(x.indexOf('packages/') >= 0 ? x.indexOf('packages/') : 0)})`);
    return src.length;
  };
  let n = 0;
  const ui = readdirSync(resolve(dir, 'assets')).filter((f) => f.endsWith('.js'));
  for (const f of ui) n += check('ui', resolve(dir, 'assets', f), [...WEB_TV_DENY, ...UI_DENY, ...(tv ? TV_DENY : [])]);
  for (const f of ['data-worker.js', 'epg-addon.js']) n += check('worker', resolve(dir, f), [...WEB_TV_DENY, ...WORKER_DENY, ...(f === 'data-worker.js' ? DATA_WORKER_DENY : [])]);
  // The worker must carry the sync clients and the EPG addon htmlparser2 (else the split is wrong the other way).
  const wk = sourcesOf(resolve(dir, 'data-worker.js')) ?? [];
  for (const p of ['source-xtream', 'source-jellyfin']) if (!wk.some((x) => x.includes(`packages/${p}/src/index.`))) errs.push(`worker: ${p} root entry missing`);
  if (!(sourcesOf(resolve(dir, 'epg-addon.js')) ?? []).some((x) => /node_modules\/htmlparser2\//.test(x))) errs.push('epg-addon.js: htmlparser2 missing');
  if (errs.length) { failed++; console.error(`FAIL iptv ${t}:\n  ${[...new Set(errs)].join('\n  ')}`); }
  else console.log(`ok   iptv ${t}: ${ui.length} UI chunks + data-worker.js + epg-addon.js (${n} sources checked)`);
}

// The new app (apps/web): TV builds have no sourcemaps, so the built code is searched for each target's markers. A build
// carries only its own target's keys and device APIs.
const WEB_DIST = resolve(root, 'apps/web/dist');
const MARK = {
  tizen: [['tizen.tvinputdevice', /tvinputdevice/], ['Tizen webapis', /webapis/], ['Tizen Back key', /XF86Back|\b10009:/]],
  webos: [['webOS relaunch', /webOSRelaunch/], ['webOS Back key', /GoBack|[{,]461:/]],
  web: [['Wake Lock', /wakeLock/]],
};
const NEW_DENY = { web: [...MARK.tizen, ...MARK.webos], tizen: [...MARK.webos, ...MARK.web], webos: [...MARK.tizen, ...MARK.web] };
for (const t of ['web', 'tizen', 'webos']) {
  const dir = resolve(WEB_DIST, t, 'assets');
  if (!existsSync(dir)) { console.error(`FAIL app ${t}: no build (run pnpm --filter @monktv/web build)`); failed++; continue; }
  const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
  const errs = [];
  for (const f of files) {
    const code = readFileSync(resolve(dir, f), 'utf8');
    for (const [label, re] of NEW_DENY[t]) if (re.test(code)) errs.push(`${f}: ${label}`);
  }
  // Its own markers must be there, or the search proves nothing.
  const all = files.map((f) => readFileSync(resolve(dir, f), 'utf8')).join('\n');
  for (const [label, re] of MARK[t]) if (!re.test(all)) errs.push(`own marker missing: ${label}`);
  if (errs.length) { failed++; console.error(`FAIL app ${t}:\n  ${errs.join('\n  ')}`); }
  else console.log(`ok   app ${t}: ${files.length} chunks, no other target's code`);
}

// The native bundles (apps/native: pnpm --filter @monktv/native export): no web engines, no DOM storage, no TV web APIs.
const NATIVE_DIST = resolve(root, 'apps/native/dist/_expo/static/js');
const NATIVE_DENY = [['hls.js', /hls\.js/], ['mpegts.js', /mpegts/], ['react-native-web', /react-native-web/], ['indexedDB', /indexedDB/],
  ['localStorage', /localStorage/], ...MARK.tizen, ...MARK.webos];
if (existsSync(NATIVE_DIST)) {
  for (const os of readdirSync(NATIVE_DIST)) {
    const errs = [];
    for (const f of readdirSync(resolve(NATIVE_DIST, os)).filter((x) => x.endsWith('.hbc') || x.endsWith('.js'))) {
      const code = readFileSync(resolve(NATIVE_DIST, os, f)).toString('latin1');
      for (const [label, re] of NATIVE_DENY) if (re.test(code)) errs.push(`${f}: ${label}`);
    }
    if (errs.length) { failed++; console.error(`FAIL native ${os}:\n  ${errs.join('\n  ')}`); }
    else console.log(`ok   native ${os}: no web engines or DOM storage`);
  }
} else console.log('skip native: no export (pnpm --filter @monktv/native export)');

process.exit(failed ? 1 : 0);
