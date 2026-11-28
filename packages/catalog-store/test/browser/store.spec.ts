import { expect, test } from '@playwright/test';

interface Out {
  results: { name: string; ok: boolean; error?: string; ms: number }[];
  bench: { packMs: number; writeMs: number; readMs: number; openMs: number; bytes: number }[];
}

test('store contract on real IndexedDB + user-scale snapshot write/read', async ({ page, browserName }) => {
  page.on('console', (m) => { if (m.text().startsWith('[contract]')) console.log(`${browserName} ${m.text()}`); });
  page.on('pageerror', (e) => console.log(`${browserName} pageerror ${e.message}`));
  await page.goto('/');
  await expect(page.locator('#out')).toHaveText('ready');
  const out = await page.evaluate(() => (window as unknown as { __run(): Promise<Out> }).__run());
  const failed = out.results.filter((r) => !r.ok).map((r) => `${r.name}: ${r.error}`);
  expect(failed).toEqual([]);
  expect(out.results.length).toBeGreaterThanOrEqual(12);
  const med = (k: keyof Out['bench'][number]): number => out.bench.map((b) => b[k]).sort((a, b) => a - b)[1]!;
  const r = { packMs: med('packMs'), writeMs: med('writeMs'), readMs: med('readMs'), openMs: med('openMs'), bytes: med('bytes') };
  console.log(`[report] ${browserName} user-scale snapshot (median of 3): ${JSON.stringify(r)} (budget write ≤ 60 ms, read ≤ 40 ms)`);
  test.info().annotations.push({ type: 'idb-bench', description: JSON.stringify(r) });
  expect(r.bytes).toBeLessThanOrEqual(6 * 1024 * 1024);
  if (browserName === 'chromium') {
    expect(r.writeMs).toBeLessThanOrEqual(60);
    expect(r.readMs).toBeLessThanOrEqual(40);
  }
});
