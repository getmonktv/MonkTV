// Each web/TV build contains only what it can use, in the right thread. Reads the builds' sourcemaps.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;

const APP_DIST = resolve(root, 'apps/iptv/web/dist');
const pnpmPkg = (name) => new RegExp(`node_modules/${name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}/`);
const ROOT_ENTRY = (pkg) => new RegExp(`packages/${pkg}/(dist|src)/(?!descriptor\\.|resolver\\.)`);
/** Never in web/TV, either thread: the Stalker client, native-only packages, the SQLite backend. */
const WEB_TV_DENY = [
  ['source-stalker root entry', ROOT_ENTRY('source-stalker')], ['expo-*', /node_modules\/expo(-[^/]+)?\//],
  ['react-navigation', /node_modules\/@react-navigation\//], ['catalog-store ./sqlite', /packages\/catalog-store\/(dist|src)\/sqlite/],
];
/** Never in a UI-thread bundle: sync clients (source root entries), parsers that live in the worker. */
const UI_DENY = [
  ['source-xtream root entry', ROOT_ENTRY('source-xtream')], ['source-m3u root entry', ROOT_ENTRY('source-m3u')],
  ['source-jellyfin root entry', ROOT_ENTRY('source-jellyfin')],
  ['htmlparser2', pnpmPkg('htmlparser2')], ['fflate', pnpmPkg('fflate')], ['@streamparser/json', pnpmPkg('@streamparser/json')],
  ['source-core ./json-stream', /packages\/source-core\/(dist|src)\/json-stream\./], ['epg-xmltv', /packages\/epg-xmltv\//],
  // The app has no ASS support yet. DESIGN §1.4 allows web to load subs-ass lazily: the change that adds it must move both rules back to TV_DENY.
  ['jassub', pnpmPkg('jassub')], ['subs-ass', /packages\/player-subs-ass\//],
];
const TV_DENY = [['shaka-player', pnpmPkg('shaka-player')], ['features/pip|airplay', /packages\/player-web\/(dist|src)\/features\/(pip|airplay)/]];
/** Add-ons stay on the UI thread: their URLs and streams never go to the worker. */
const WORKER_DENY = [['stremio-addon', /packages\/stremio-addon\//], ['react', pnpmPkg('react')], ['react-dom', pnpmPkg('react-dom')], ['react-native-web', pnpmPkg('react-native-web')], ['@monktv/player-web', /packages\/player-web\/(dist|src)\//]];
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
  for (const p of ['source-xtream', 'source-jellyfin']) if (!wk.some((x) => x.includes(`packages/${p}/dist/index.`))) errs.push(`worker: ${p} root entry missing`);
  if (!(sourcesOf(resolve(dir, 'epg-addon.js')) ?? []).some((x) => /node_modules\/htmlparser2\//.test(x))) errs.push('epg-addon.js: htmlparser2 missing');
  if (errs.length) { failed++; console.error(`FAIL iptv ${t}:\n  ${[...new Set(errs)].join('\n  ')}`); }
  else console.log(`ok   iptv ${t}: ${ui.length} UI chunks + data-worker.js + epg-addon.js (${n} sources checked)`);
}
process.exit(failed ? 1 : 0);
