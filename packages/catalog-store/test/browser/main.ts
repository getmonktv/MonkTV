// Browser page for the store contract on real IndexedDB, plus the user-scale snapshot write/read benchmark.
// Served by the root Vite (playwright.config.ts webServer); imports src directly.
// @ts-expect-error: plain .mjs fixture module (browser-safe part of the w1 generator)
import { buildCatalog } from '../../../../fixtures/iptv/lib/catalog.mjs';
import { createIdbBackend } from '../../src/idb';
import { benchUserScale, runContract } from '../contract';
import { fixtureRows } from '../fixture-rows';

const uniq = Math.random().toString(36).slice(2);
const make = (n: string) => createIdbBackend({ name: `pw-${uniq}-${n}` });

async function run() {
  (window as unknown as { __contractTrace: boolean }).__contractTrace = true;
  const results = await runContract(make, 'idb');
  const fx = fixtureRows(buildCatalog({ seed: 1, scale: 'user' }), { locators: true });
  const bench = [];
  for (let i = 0; i < 3; i++) console.log(`[contract] bench ${i}`), bench.push(await benchUserScale(make, fx, `bench-${i}`));
  return { results, bench };
}

(window as unknown as { __run: typeof run }).__run = run;
(window as unknown as { __make: typeof make }).__make = make;
document.getElementById('out')!.textContent = 'ready';
