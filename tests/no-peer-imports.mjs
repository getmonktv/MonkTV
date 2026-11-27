// The base entries must never reference an optional peer (only registered engine adapters import a library)
// nor a caps table (Q9: the table comes from the preset or the app, never from '.' or './probe').
// Follows the relative chunks each base entry imports, so a shared chunk cannot smuggle a peer in.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = resolve(dirname(fileURLToPath(import.meta.url)), '../packages/web/dist');
const PEER = /(?:import\s*\(\s*|from\s*|import\s*)["'](hls\.js|shaka-player|mpegts\.js|media-captions|jassub|@tuo\/player-core\/caps\/[a-z]+)(?:\/[^"']*)?["']/;
let failed = false;
for (const entry of ['index.js', 'probe.js', 'engines/html-video.js']) {
  const seen = new Set();
  const queue = [resolve(dist, entry)];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file) || !existsSync(file)) continue;
    seen.add(file);
    const src = readFileSync(file, 'utf8');
    const m = PEER.exec(src);
    if (m) { console.error(`FAIL ${entry}: ${file.slice(dist.length + 1)} references '${m[1]}'`); failed = true; }
    for (const r of src.matchAll(/["'](\.{1,2}\/[^"']+\.js)["']/g)) queue.push(resolve(dirname(file), r[1]));
  }
  if (!failed) console.log(`ok   ${entry} (${seen.size} files, no optional peer or caps table referenced)`);
}
process.exit(failed ? 1 : 0);
