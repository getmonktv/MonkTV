// The base entries must never reference an optional peer (only registered engine adapters import a library)
// nor a caps table (Q9: the table comes from the preset or the app, never from '.' or './probe').
// Follows the relative chunks each base entry imports, so a shared chunk cannot smuggle a peer in.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgs = resolve(dirname(fileURLToPath(import.meta.url)), '../packages');
const dist = resolve(pkgs, 'player-web/dist');
const PEER = /(?:import\s*\(\s*|from\s*|import\s*)["'](hls\.js|shaka-player|mpegts\.js|media-captions|jassub|@monktv\/player-core\/caps\/[a-z]+)(?:\/[^"']*)?["']/;
let failed = false;

/** Every file reachable from `entry` through relative imports (static and dynamic). */
function reachable(entry) {
  const seen = new Set();
  const queue = [entry];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file) || !existsSync(file)) continue;
    seen.add(file);
    for (const r of readFileSync(file, 'utf8').matchAll(/["'](\.{1,2}\/[^"']+\.js)["']/g)) queue.push(resolve(dirname(file), r[1]));
  }
  return seen;
}

for (const entry of ['index.js', 'probe.js', 'engines/html-video.js']) {
  const files = reachable(resolve(dist, entry));
  for (const file of files) {
    const m = PEER.exec(readFileSync(file, 'utf8'));
    if (m) { console.error(`FAIL ${entry}: ${file.slice(dist.length + 1)} references '${m[1]}'`); failed = true; }
  }
  if (!failed) console.log(`ok   ${entry} (${files.size} files, no optional peer or caps table referenced)`);
}

// Second table (DESIGN §1.2-§1.4): data-layer roots stay dependency-free, descriptors are pure, subsrt-ts stays lazy.
const HEAVY = ['idb', 'fflate', 'htmlparser2', 'expo-sqlite', '@streamparser/json', 'subsrt-ts'];
const CONTRACTS = ['@monktv/source-core', '@monktv/player-core'];
/** Bare specifiers referenced by a file: [specifier, isDynamic]. */
function bare(src) {
  const out = [];
  for (const m of src.matchAll(/(?:\bfrom\s*|\bimport\s*)["']([^"'./][^"']*)["']/g)) out.push([m[1], false]);
  for (const m of src.matchAll(/\bimport\s*\(\s*["']([^"'./][^"']*)["']\s*\)/g)) out.push([m[1], true]);
  return out;
}
const pkgOf = (spec) => (spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]);
const RULES = [
  // [package dir, dist entry, predicate(spec, dynamic) → reason | null]
  ...['source-core', 'meta-core', 'catalog-store'].map((d) => [d, 'index.js', (s) => (HEAVY.includes(pkgOf(s)) ? `root references '${s}'` : null)]),
  // ./sqlite takes the opened database and the keystore from the app.
  ['catalog-store', 'sqlite.js', (s) => (HEAVY.includes(pkgOf(s)) || pkgOf(s).startsWith('expo') ? `references '${s}'` : null)],
  ...['source-m3u', 'source-xtream', 'source-stalker', 'source-jellyfin'].map((d) => [d, 'descriptor.js', (s, dyn) =>
    dyn ? `descriptor has a dynamic import of '${s}'` : s !== pkgOf(s) || !CONTRACTS.includes(s) ? `descriptor references '${s}' (only ${CONTRACTS.join(', ')} roots allowed)` : null]),
  ...['index.js', 'resolver.js'].map((e) => ['source-stalker', e, (s) => (pkgOf(s) !== '@monktv/source-core' ? `references '${s}'` : null)]),
  ['player-web', 'index.js', (s) => (pkgOf(s) === 'subsrt-ts' || /native/.test(s) ? `player-web root references '${s}'` : null)],
  // Each build has only its own runtime: no web engine in the native one, and React and react-native-video only in ./surface.
  ['player-native', 'index.js', (s) => (s !== '@monktv/player-core' ? `player-native root references '${s}'` : null)],
  ['player-native', 'surface.js', (s) => (!['react', 'react-native-video', '@monktv/player-core'].includes(s) ? `player-native surface references '${s}'` : null)],
  ['player-web', 'probe.js', (s) => (pkgOf(s) === 'subsrt-ts' ? `player-web probe references '${s}'` : null)],
  ['player-subs-srt', 'index.js', (s, dyn) => (pkgOf(s) === 'subsrt-ts' && !dyn ? `static import of '${s}' (must be a lazy import())` : null)],
  // epg-xmltv: htmlparser2 is its root dependency (src/sax.ts); fflate only through ./gunzip, and only as a lazy import().
  ['epg-xmltv', 'index.js', (s) => (pkgOf(s) === 'fflate' ? `root references '${s}'` : null)],
  ['epg-xmltv', 'gunzip.js', (s, dyn) => (pkgOf(s) === 'fflate' && !dyn ? `static import of '${s}' (must be a lazy import())` : null)],
];
for (const [dir, entry, rule] of RULES) {
  const base = resolve(pkgs, dir, 'dist');
  const start = resolve(base, entry);
  if (!existsSync(start)) { console.error(`FAIL ${dir}/${entry}: missing (run pnpm build)`); failed = true; continue; }
  const files = reachable(start);
  let bad = 0;
  for (const file of files) {
    for (const [spec, dyn] of bare(readFileSync(file, 'utf8'))) {
      const why = rule(spec, dyn);
      if (why) { console.error(`FAIL ${dir}/${entry}: ${file.slice(base.length + 1)} ${why}`); failed = true; bad++; }
    }
  }
  if (!bad) console.log(`ok   ${dir}/${entry} (${files.size} files)`);
}
process.exit(failed ? 1 : 0);
