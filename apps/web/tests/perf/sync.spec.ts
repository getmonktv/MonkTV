// A source's first sync on a slow TV (the webOS build, scale 'user': about 9k channels, 31k movies, 7k series and their
// guide): the app stays usable while the lists download and parse. Long tasks from Add until the sync is done, at each
// CPU throttle rate; the longest must stay within budget (a parser working through a whole network chunk at once held
// an old TV for seconds per chunk). The build syncs in a worker, so these are the page's own tasks while it does (its
// steps and progress); the parse itself is the worker's, and an engine where the worker fails syncs in the page again.
import { expect, test } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { addSource, offline, openSourcePage, openSources, panelLink, putKv, SEEN_HINTS, SET_UP } from '../e2e/helpers';

const RATES = (process.env.MONKTV_PERF_RATES || '1,6,20').split(',').map(Number);
const BUDGET: Record<number, number> = { 1: 100, 6: 200 };
const OUT = join(process.cwd(), 'test-results', 'perf');
const UA68 =
  'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/68.0.3440.106 Safari/537.36 WebAppManager';

test.use({ viewport: { width: 1920, height: 1080 }, userAgent: UA68 });

declare global {
  interface Window {
    __tasks: Array<[number, number]>;
  }
}

for (const rate of RATES)
  test(`slow-TV first sync at ${rate}x`, async ({ page }) => {
    test.setTimeout(15 * 60_000);
    await page.addInitScript(() => {
      window.__tasks = [];
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) window.__tasks.push([e.startTime, e.duration]);
      }).observe({ entryTypes: ['longtask'] });
    });
    await offline(page);
    // A device set up (one profile, its first run done): Home first, not "Who's watching?".
    await page.goto('/icon.png');
    await putKv(page, 'app:profiles', SET_UP);
    await putKv(page, 'app:settings', SEEN_HINTS);
    await page.goto('/');
    await expect(page.getByTestId('home-play')).toBeVisible({ timeout: 60_000 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    const t0 = await page.evaluate(() => performance.now());
    await addSource(page, panelLink());
    await expect(page.getByTestId('settings-form')).toHaveCount(0, { timeout: 120_000 });
    await openSources(page);
    await openSourcePage(page, 0);
    await expect(page.getByTestId('src-page-sync')).toContainText(/Updated|Aggiornata/, { timeout: 600_000 });
    const t1 = await page.evaluate(() => performance.now());
    const tasks = (await page.evaluate(() => window.__tasks)).filter(([s]) => s >= t0);
    const r = {
      syncMs: Math.round(t1 - t0),
      tasks: tasks.length,
      total: Math.round(tasks.reduce((a, t) => a + t[1], 0)),
      longest: Math.round(Math.max(0, ...tasks.map((t) => t[1]))),
    };
    console.log(
      `\n${rate}x first sync: ${r.syncMs} ms; ${r.tasks} long tasks, ${r.total} ms in all, longest ${r.longest} ms\n`,
    );
    mkdirSync(OUT, { recursive: true });
    const file = join(OUT, 'sync-results.json');
    const all = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
    writeFileSync(file, JSON.stringify({ ...all, [rate]: r }, null, 1));
    const b = BUDGET[rate];
    if (b) expect(r.longest, `${rate}x: the longest task during the first sync`).toBeLessThanOrEqual(b);
  });
