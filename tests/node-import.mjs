// Imports every published entry point of every package in packages/* in plain Node (no DOM globals). Nothing may touch
// browser globals at import time. './sqlite' entries are skipped: they need expo-sqlite (React Native only, DESIGN §1.3).
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const SKIP = new Set(['./sqlite']);
let failed = 0;
for (const pkg of readdirSync(resolve(root, 'packages')).sort()) {
  const dir = resolve(root, 'packages', pkg);
  if (!existsSync(resolve(dir, 'package.json'))) continue;
  const json = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8'));
  if (!json.exports) continue;
  for (const [sub, target] of Object.entries(json.exports)) {
    if (typeof target !== 'object' || SKIP.has(sub)) continue;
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
