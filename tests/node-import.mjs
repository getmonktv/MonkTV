// Imports every published entry point in plain Node (no DOM globals). Nothing may touch browser globals at import time.
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = dirname(dirname(fileURLToPath(import.meta.url)));
let failed = 0;
for (const pkg of ['core', 'web']) {
  const dir = resolve(root, 'packages', pkg);
  const json = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8'));
  for (const [sub, target] of Object.entries(json.exports)) {
    if (typeof target !== 'object') continue;
    const file = resolve(dir, target.import);
    try {
      await import(file);
      console.log(`ok   ${json.name}${sub === '.' ? '' : sub.slice(1)}`);
    } catch (e) {
      failed++;
      console.error(`FAIL ${json.name}${sub.slice(1)}: ${e.message}`);
    }
  }
}
if (typeof window !== 'undefined' || typeof document !== 'undefined') throw new Error('DOM globals present');
process.exit(failed ? 1 : 0);
