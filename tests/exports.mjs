// Exports matrix (P1): subpath -> required peer -> error code when the peer is missing.
// Every peer is made unresolvable with a Node resolve hook; importing any subpath must still succeed (libraries are
// lazy), and creating an adapter must reject with ENGINE_NOT_INSTALLED and params.package = the peer to install.
import { registerHooks } from 'node:module';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const BLOCKED = ['hls.js', 'shaka-player', 'mpegts.js', 'media-captions', 'jassub'];
registerHooks({
  resolve(spec, ctx, next) {
    const pkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
    if (BLOCKED.includes(pkg)) throw Object.assign(new Error(`Cannot find package '${spec}' (blocked by tests/exports.mjs)`), { code: 'ERR_MODULE_NOT_FOUND' });
    return next(spec, ctx);
  },
});

export const MATRIX = [
  // subpath, export, required peer (null = none), expected code when missing
  ['engines/html-video', 'htmlVideoEngine', null, null],
  ['engines/hlsjs', 'hlsjsEngine', 'hls.js', 'ENGINE_NOT_INSTALLED'],
  ['engines/hlsjs-light', 'hlsjsLightEngine', 'hls.js', 'ENGINE_NOT_INSTALLED'],
  ['engines/shaka', 'shakaEngine', 'shaka-player', 'ENGINE_NOT_INSTALLED'],
  ['engines/shaka-dash', 'shakaDashEngine', 'shaka-player', 'ENGINE_NOT_INSTALLED'],
  ['engines/mpegts', 'mpegtsEngine', 'mpegts.js', 'ENGINE_NOT_INSTALLED'],
];
const PRESET_PEERS = { web: ['hls.js', 'mpegts.js', 'shaka-player'], tizen: ['hls.js', 'mpegts.js'], webos: ['hls.js', 'mpegts.js'] };

const web = resolve(root, 'packages/player-web');
const exp = JSON.parse(readFileSync(resolve(web, 'package.json'), 'utf8')).exports;
const fakeCtx = { makeError: (code, partial = {}) => ({ code, ...partial }), options: {}, signal: { aborted: false, addEventListener() {}, removeEventListener() {} } };
let failed = 0;
const check = (ok, msg) => { if (ok) console.log(`ok   ${msg}`); else { failed++; console.error(`FAIL ${msg}`); } };

for (const [sub, name, peer, code] of MATRIX) {
  const mod = await import(resolve(web, exp[`./${sub}`].import));
  const adapter = mod[name];
  check(!!adapter, `${sub} imports with every peer missing`);
  if (!peer) continue;
  try {
    await adapter.create(fakeCtx);
    check(false, `${sub}: create() should reject without ${peer}`);
  } catch (e) {
    check(e.code === code && e.params?.package === peer, `${sub} -> ${peer} -> ${e.code} (params.package=${e.params?.package})`);
  }
}
for (const [p, peers] of Object.entries(PRESET_PEERS)) {
  const mod = await import(resolve(web, exp[`./presets/${p}`].import));
  check(Object.keys(mod).sort().join() === 'caps,engineOrder,engines', `presets/${p} exports exactly { caps, engineOrder, engines }`);
  const need = [...new Set(mod.engines.map((e) => MATRIX.find((m) => m[0] === `engines/${e.id === 'html-video' ? 'html-video' : e.id}`)?.[2]).filter(Boolean))].sort();
  check(need.join() === peers.slice().sort().join(), `presets/${p} needs peers: ${need.join(', ')}`);
  check(mod.caps.id === p, `presets/${p} uses caps table '${mod.caps.id}'`);
}
const ass = await import(resolve(root, 'packages/player-subs-ass/dist/index.js'));
check(typeof ass.assRenderer === 'function', '@monktv/player-subs-ass imports with jassub missing (jassub is loaded lazily)');

// Every package with an exports map: each subpath's files exist, the module imports, and it exports something
// (the player peers above stay blocked, so no entry may need one at import time).
for (const dir of readdirSync(resolve(root, 'packages')).sort()) {
  const pj = resolve(root, 'packages', dir, 'package.json');
  if (!existsSync(pj)) continue;
  const json = JSON.parse(readFileSync(pj, 'utf8'));
  if (!json.exports) continue;
  for (const [sub, target] of Object.entries(json.exports)) {
    if (typeof target !== 'object') continue;
    const label = `${json.name}${sub === '.' ? '' : sub.slice(1)}`;
    const js = resolve(root, 'packages', dir, target.import);
    const dts = resolve(root, 'packages', dir, target.types);
    if (!existsSync(js) || !existsSync(dts)) { check(false, `${label}: ${existsSync(js) ? '' : target.import + ' '}${existsSync(dts) ? '' : target.types} missing`); continue; }
    if (label === '@monktv/player-native/surface') { check(true, `${label} exists (imports react-native-video: Metro only)`); continue; }
    try {
      const mod = await import(js);
      check(Object.keys(mod).length > 0, `${label} imports and has exports (${Object.keys(mod).length})`);
    } catch (e) {
      check(false, `${label}: ${e.message}`);
    }
  }
}
process.exit(failed ? 1 : 0);
