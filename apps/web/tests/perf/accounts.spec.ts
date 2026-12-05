// A Trakt account's first sync on a slow TV (the webOS build): a large account (200 films listed, 300 films and 300
// episodes watched, 30 paused) comes in while Home is shown. Long tasks from the user's confirmation until the account
// says Synced, at each CPU throttle rate; the longest must stay within the same budget as a source's first sync.
import { expect, test } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { join } from 'node:path';
import { mock, offline, putKv, SET_UP, trackers } from '../e2e/helpers';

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

/** TMDB ids the IPTV mock's catalog knows. */
async function ids(kind: 'movie' | 'tv', n: number): Promise<number[]> {
  const out = new Set<number>();
  for (let c = 1; out.size < n && c < 200; c++)
    for (let page = 1; page <= 3; page++) {
      const r = (await (
        await fetch(`${mock()}/tmdb/3/discover/${kind}?api_key=tmdb-test-key&with_companies=${c}&page=${page}`)
      ).json()) as { results: { id: number }[] };
      for (const x of r.results) if (x.id > 0) out.add(x.id);
    }
  return [...out].slice(0, n);
}

async function seed(): Promise<void> {
  await fetch(`${trackers()}/__reset`);
  const films = await ids('movie', 530);
  const series = await ids('tv', 30);
  const day = 86_400_000;
  const now = Date.now();
  const watched = films.slice(200, 500).map((tmdb, i) => ({ kind: 'movie', ids: { tmdb }, at: now - i * day }));
  for (const [i, tmdb] of series.entries())
    for (let e = 1; e <= 10; e++)
      watched.push({ kind: 'show', ids: { tmdb }, season: 1, episode: e, at: now - (i * 10 + e) * 3600_000 } as never);
  await fetch(`${trackers()}/trakt/__seed`, {
    method: 'POST',
    body: JSON.stringify({
      watchlist: films.slice(0, 200).map((tmdb, i) => ({ kind: 'movie', ids: { tmdb }, at: now - i * day })),
      watched,
      playback: films.slice(500, 530).map((tmdb, i) => ({ kind: 'movie', ids: { tmdb }, progress: 40, at: now - i })),
    }),
  });
}

for (const rate of RATES)
  test(`slow-TV Trakt first sync at ${rate}x`, async ({ page }) => {
    test.setTimeout(15 * 60_000);
    await seed();
    await page.addInitScript(() => {
      window.__tasks = [];
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) window.__tasks.push([e.startTime, e.duration]);
      }).observe({ entryTypes: ['longtask'] });
    });
    await offline(page);
    // A device set up (one profile, its guided setup done): Home first, not "Who's watching?".
    await page.goto('/icon.png');
    await putKv(page, 'app:profiles', SET_UP);
    await putKv(page, 'app:settings', { hints: ['home-hold', 'tv-hold', 'player-gestures', 'live-keys'] });
    await page.goto('/');
    await expect(page.getByTestId('home-play')).toBeVisible({ timeout: 60_000 });
    await page.getByTestId('menu-settings').click();
    await page.getByTestId('settings-tab-accounts').click();
    await page.getByTestId('settings-account-trakt').click();
    await expect(page.getByTestId('account-code')).toBeVisible();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    const t0 = await page.evaluate(() => performance.now());
    await fetch(`${trackers()}/trakt/__approve`, { method: 'POST', body: '{}' });
    await expect(page.getByTestId('settings-account-trakt')).toContainText('Synced', { timeout: 600_000 });
    const t1 = await page.evaluate(() => performance.now());
    const tasks = (await page.evaluate(() => window.__tasks)).filter(([s]) => s >= t0);
    const r = {
      syncMs: Math.round(t1 - t0),
      tasks: tasks.length,
      total: Math.round(tasks.reduce((a, t) => a + t[1], 0)),
      longest: Math.round(Math.max(0, ...tasks.map((t) => t[1]))),
      load: `${loadavg()[0]!.toFixed(1)} on ${cpus().length} cores`,
    };
    console.log(
      `\n${rate}x Trakt first sync: ${r.syncMs} ms; ${r.tasks} long tasks, ${r.total} ms in all, longest ${r.longest} ms (load ${r.load})\n`,
    );
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await page.getByTestId('menu-home').click();
    await expect(page.getByTestId('row-list')).toBeVisible();
    mkdirSync(OUT, { recursive: true });
    const file = join(OUT, 'accounts-results.json');
    const all = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
    writeFileSync(file, JSON.stringify({ ...all, [rate]: r }, null, 1));
    const b = BUDGET[rate];
    if (b) expect(r.longest, `${rate}x: the longest task during the account's first sync`).toBeLessThanOrEqual(b);
  });
