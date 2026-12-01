// What the tests share: the app opened offline, a remote's keys, the mock's counters and screenshots.
import { expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const mock = (): string => process.env.MONKTV_E2E_MOCK!;
/** Synthetic mock credentials (tests/iptv-mock defaults), never real ones. */
export const USER = 'u1',
  PASS = 'p@ss/1';
/** The panel link a user pastes: get.php with the credentials in it. */
export const panelLink = (): string =>
  `${mock()}/get.php?username=${USER}&password=${encodeURIComponent(PASS)}&type=m3u_plus&output=ts`;

const SHOTS = process.env.MONKTV_E2E_SHOTS || join(process.cwd(), 'test-results', 'e2e-shots');
mkdirSync(SHOTS, { recursive: true });
export async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: join(SHOTS, `e2e-${name}.png`) });
}

const hue = (s: string): number => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % 360;
};
/** A flat placeholder per image URL, so posters and backdrops differ on screen without the network. */
const art = (url: string): string => {
  const h = hue(url);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900" viewBox="0 0 600 900"><rect width="600" height="900" fill="hsl(${h},30%,30%)"/>` +
    `<circle cx="300" cy="380" r="150" fill="hsl(${(h + 60) % 360},35%,42%)"/></svg>`
  );
};

/** No real network: TMDB and Cinemeta go to the mock, images are drawn locally (logos fail, so names show), anything
 *  else off this machine is refused. */
export async function offline(page: Page): Promise<void> {
  const ctx = page.context();
  await ctx.route(/^https:\/\/api\.themoviedb\.org\/3\//, async (r) =>
    r.fulfill({
      response: await r.fetch({ url: r.request().url().replace('https://api.themoviedb.org/3/', `${mock()}/tmdb/3/`) }),
    }),
  );
  await ctx.route(/^https:\/\/v3-cinemeta\.strem\.io\//, async (r) =>
    r.fulfill({
      response: await r.fetch({
        url: r.request().url().replace('https://v3-cinemeta.strem.io/', `${mock()}/cinemeta/`),
      }),
    }),
  );
  await ctx.route(/^https:\/\/(image\.tmdb\.org|images\.metahub\.space)\//, (r) => {
    const url = r.request().url();
    if (/\.png($|\?)/.test(url) || /\/logo\//.test(url)) return r.fulfill({ status: 404, body: '' });
    return r.fulfill({ status: 200, contentType: 'image/svg+xml', body: art(url) });
  });
  // Registered last, so it runs first (Playwright): it lets the routes above handle their hosts.
  await ctx.route(
    (u) =>
      !/^(https?:\/\/(localhost|127\.0\.0\.1)[:/]|data:|blob:)/.test(u.href) &&
      !/^https:\/\/(api\.themoviedb\.org|image\.tmdb\.org|v3-cinemeta\.strem\.io|images\.metahub\.space)\//.test(
        u.href,
      ),
    (r) => r.abort('blockedbyclient'),
  );
}

/** A first run: no saved state, Home with its rows. */
export async function openApp(page: Page): Promise<void> {
  await offline(page);
  await page.goto('/');
  await expect(page.getByTestId('home-play')).toBeVisible();
  // The billboard takes the focus once its title is known; a remote user sees the screen before pressing.
  await page.waitForTimeout(700);
}

/** Keys like a remote: one press each, `gap` ms apart. */
export async function press(page: Page, key: string, times = 1, gap = 160): Promise<void> {
  for (let i = 0; i < times; i++) {
    await page.keyboard.press(key);
    if (gap) await page.waitForTimeout(gap);
  }
}

/** The test id of what shows the focus: the saffron ring is drawn inside the focused control (the nearest node with a
 *  test id). What the user sees, not norigin's internal state. */
export async function focusedTestId(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    // The ring is a child view with a saffron border: its parent is the focused control.
    const all = Array.from(document.querySelectorAll<HTMLElement>('div'));
    const ring = all.find(
      (d) => getComputedStyle(d).borderTopColor === 'rgb(244, 166, 42)' && getComputedStyle(d).position === 'absolute',
    );
    let el: HTMLElement | null = ring ? ring.parentElement : null;
    while (el && !el.getAttribute('data-testid')) el = el.parentElement;
    return el ? el.getAttribute('data-testid') : null;
  });
}

export interface MockStats {
  maxStreams: number;
  streamOpens: number;
  inFlight: { api: number; streams: number };
  apiByAction: Record<string, number>;
}
export async function stats(): Promise<MockStats> {
  return (await fetch(`${mock()}/__stats`)).json() as Promise<MockStats>;
}
export async function resetStats(): Promise<void> {
  await fetch(`${mock()}/__reset`);
}

/** The <video> plays: its time moves on by at least `seconds`. */
export async function expectVideoPlays(page: Page, seconds = 1.5): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => document.querySelector('video')?.currentTime ?? 0), { timeout: 30_000 })
    .toBeGreaterThan(0.2);
  const t0 = await page.evaluate(() => document.querySelector('video')!.currentTime);
  await expect
    .poll(() => page.evaluate(() => document.querySelector('video')!.currentTime), { timeout: 20_000 })
    .toBeGreaterThan(t0 + seconds);
  const box = await page.evaluate(() => {
    const r = document.querySelector('video')!.getBoundingClientRect();
    return { w: r.width, h: r.height };
  });
  expect(box.w).toBeGreaterThan(300);
  expect(box.h).toBeGreaterThan(150);
}

/** Settings → Add a source → paste the panel link → Add. Clicks (touch-like) or keys (remote). */
export async function addPanel(page: Page, by: 'click' | 'keys' = 'click'): Promise<void> {
  if (by === 'click') {
    await page.getByTestId('menu-settings').click();
    await page.getByTestId('settings-add').click();
    await page.getByTestId('add-url').fill(panelLink());
    await page.getByTestId('add-go').click();
  } else {
    await page.getByTestId('add-url').fill(panelLink());
    await press(page, 'ArrowDown');
    await press(page, 'Enter');
  }
  await expect(page.getByTestId('src-0')).toBeVisible({ timeout: 30_000 });
  // The first sync: the row says when it last updated.
  await expect(page.getByTestId('src-0')).toContainText(/Updated|aggiornamento/, { timeout: 60_000 });
}
