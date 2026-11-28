// Contents check per thread (DESIGN §1.4, §7.3): the UI bundle (dist/<t>/assets) never contains a source plugin root
// entry, htmlparser2, fflate or @streamparser/json; the data worker never contains htmlparser2/fflate (they live in the
// EPG addon). Reads the sourcemaps' `sources`. Usage: node apps/iptv/web/scripts/check-contents.mjs [web tizen webos]
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const UI_DENY = [
  /source-xtream\/(dist|src)\/index\./, /source-xtream\/(dist|src)\/(sync|normalize)\./,
  /source-m3u\/(dist|src)\/index\./, /source-m3u\/(dist|src)\/(scan|sync|ingest)\./,
  /source-stalker\/(dist|src)\/index\./,
  /\/htmlparser2\//, /\/fflate\//, /@streamparser\/json/, /source-core\/(dist|src)\/json-stream\./,
  /\/epg-xmltv\//, /\/subs-ass\//, /\/jassub\//,
];
const TV_DENY = [/shaka-player/, /features\/(pip|airplay)/];
const WORKER_DENY = [/\/htmlparser2\//, /\/fflate\//, /\/react-dom\//, /react-native-web/];

const sourcesOf = (file) => (existsSync(`${file}.map`) ? JSON.parse(readFileSync(`${file}.map`, 'utf8')).sources : []);
let bad = 0;
for (const t of process.argv.slice(2).length ? process.argv.slice(2) : ['web', 'tizen', 'webos']) {
  const dir = join(DIST, t);
  if (!existsSync(dir)) { console.error(`missing ${dir}: build first`); bad++; continue; }
  const assets = readdirSync(join(dir, 'assets')).filter((f) => f.endsWith('.js'));
  const deny = t === 'web' ? UI_DENY : UI_DENY.concat(TV_DENY);
  for (const f of assets) {
    for (const s of sourcesOf(join(dir, 'assets', f))) {
      for (const re of deny) if (re.test(s)) { console.error(`${t}/assets/${f}: forbidden UI source ${s}`); bad++; }
    }
  }
  for (const s of sourcesOf(join(dir, 'data-worker.js'))) {
    for (const re of WORKER_DENY) if (re.test(s)) { console.error(`${t}/data-worker.js: forbidden worker source ${s}`); bad++; }
  }
  const epg = sourcesOf(join(dir, 'epg-addon.js'));
  if (!epg.some((s) => /\/htmlparser2\//.test(s))) { console.error(`${t}/epg-addon.js: htmlparser2 missing`); bad++; }
  console.log(`${t}: ${assets.length} UI chunks checked, data-worker.js, epg-addon.js`);
}
if (bad) { console.error(`check-contents: ${bad} problem(s)`); process.exit(1); }
console.log('check-contents: ok');
