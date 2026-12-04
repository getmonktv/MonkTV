// Trailers on the title page as a user meets them: YouTube's player starts muted after the page rests, nothing covers
// it, and it goes before any stream is requested. YouTube is never contacted: its API script is answered by the mock's
// stand-in (tests/iptv-mock /youtube/iframe_api), whose player beacons play, mute, unmute and destroy to the mock, so
// the mock's log orders them against stream requests. Other specs keep YouTube blocked (helpers.ts offline()).
import { expect, test, type Page } from '@playwright/test';
import {
  addPanel,
  aMovieName,
  expectVideoPlays,
  mock,
  openApp,
  openSection,
  press,
  resetStats,
  saveSettings,
  settle,
  shot,
  stats,
} from './helpers';

/** YouTube's API script from the mock's stand-in, in `mode` (ok, error150-first, error153, never-ready). After openApp:
 *  Playwright runs the newest route first, so this one comes before offline()'s refusal. Returns how many streams the
 *  mock counted when the script was asked for. */
async function youtubeStub(page: Page, mode = 'ok'): Promise<{ streamsAtLoad: number[] }> {
  const body = await (await fetch(`${mock()}/youtube/iframe_api`)).text();
  const seen = { streamsAtLoad: [] as number[] };
  await page.context().route('https://www.youtube.com/iframe_api', async (r) => {
    seen.streamsAtLoad.push((await stats()).inFlight.streams);
    await r.fulfill({ contentType: 'text/javascript', body });
  });
  await page.addInitScript((m) => ((window as unknown as { __ytMode: string }).__ytMode = m), mode);
  await page.evaluate((m) => ((window as unknown as { __ytMode: string }).__ytMode = m), mode);
  return seen;
}
interface Logged {
  cls: string;
  action?: string;
  id?: string;
}
/** The mock's log from the last reset: YouTube beacons ('yt:play') and stream requests ('stream'), in arrival order. */
const log = async (): Promise<string[]> =>
  ((await stats()) as unknown as { requests: Logged[] }).requests
    .filter((r) => r.cls === 'youtube' || (r.cls === 'stream' && r.action !== 'denied'))
    .map((r) => (r.cls === 'youtube' ? `yt:${r.action}` : 'stream'));
const beacons = async (): Promise<Logged[]> =>
  ((await stats()) as unknown as { requests: Logged[] }).requests.filter((r) => r.cls === 'youtube');
const player = (page: Page) => page.locator('[data-testid="title-box"] iframe');
/** The trailer's box, which clips YouTube's larger player frame (iframe → its holder → the box). */
const trailerBox = (page: Page) => player(page).locator('xpath=../..');

/** Of 25 points spread over the trailer's box, those where the player is not the first thing (pointers are off on the
 *  box: turned on only to ask), plus the stand-in's title bar or logo (48 px at its frame's top and bottom) inside it. */
const coveredTrailer = (page: Page): Promise<number> =>
  player(page).evaluate((f) => {
    const box = f.parentElement!.parentElement!;
    if (getComputedStyle(box).pointerEvents !== 'none' || getComputedStyle(box).overflow !== 'hidden') return 99;
    box.style.pointerEvents = 'auto';
    const r = box.getBoundingClientRect();
    const o = f.getBoundingClientRect();
    let bad = r.top - o.top > 48 && o.bottom - r.bottom > 48 ? 0 : 50;
    for (let i = 0; i < 5; i++)
      for (let j = 0; j < 5; j++)
        if (document.elementFromPoint(r.left + ((i + 0.5) * r.width) / 5, r.top + ((j + 0.5) * r.height) / 5) !== f)
          bad++;
    box.style.pointerEvents = '';
    return bad;
  });

/** The trailer shows on screen: the stand-in's picture changes colour every 50 ms, the art under it does not. */
async function moving(page: Page): Promise<boolean> {
  const box = page.getByTestId('title-box');
  const a = await box.screenshot();
  await page.waitForTimeout(300);
  return !a.equals(await box.screenshot());
}

test.describe('TV', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  /** Home's billboard → its title page by keys, the focus on Play (inside the actions). */
  async function openTitle(page: Page): Promise<void> {
    await press(page, 'ArrowRight');
    await press(page, 'Enter', 1, 0);
    await expect(page.getByTestId('title-box')).toBeVisible();
    await expect(page.getByTestId('title-trailer')).toBeVisible();
  }

  test('1. after 2 s of rest the trailer plays muted, and nothing covers it', async ({ page }) => {
    await openApp(page);
    await youtubeStub(page);
    await resetStats();
    await openTitle(page);
    await expect(player(page)).toBeVisible({ timeout: 10_000 });
    await expect.poll(log).toEqual(['yt:mute', 'yt:play']);
    await settle(page);
    expect(await coveredTrailer(page)).toBe(0);
    expect(await moving(page)).toBe(true);
    await expect(page.getByTestId('title-trailer')).toContainText('Sound on');
    await shot(page, 'trailer-tv');
  });

  test('2. keys in the first 2 s delay it; the focus leaving the actions stops it and the backdrop shows', async ({
    page,
  }) => {
    await openApp(page);
    await youtubeStub(page);
    await resetStats();
    await openTitle(page);
    // Three keys 1 s apart inside the actions: the 2 s count starts again at each.
    for (const k of ['ArrowRight', 'ArrowRight', 'ArrowLeft']) {
      await page.waitForTimeout(1000);
      await press(page, k, 1, 0);
    }
    const last = Date.now();
    await expect(player(page)).toBeVisible({ timeout: 10_000 });
    expect(Date.now() - last).toBeGreaterThanOrEqual(1900);
    await expect.poll(log).toEqual(['yt:mute', 'yt:play']);
    // Left past Play leaves the actions (to the bar's Back): the trailer stops at once.
    await press(page, 'ArrowLeft', 2, 300);
    await expect.poll(log).toEqual(['yt:mute', 'yt:play', 'yt:destroy']);
    await expect(player(page)).toHaveCount(0);
    await expect(page.getByTestId('title-box').locator('img')).toHaveCount(1);
    await shot(page, 'trailer-tv-stopped');
  });

  test('3. Play stops the trailer before the first stream request, the film plays; Back does not replay it', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await youtubeStub(page);
    await page.getByTestId('menu-home').click();
    await resetStats();
    await page.getByTestId('home-info').click();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await expect.poll(log, { timeout: 10_000 }).toEqual(['yt:mute', 'yt:play']);
    await page.getByTestId('title-play').click();
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await expectVideoPlays(page);
    const order = await log();
    expect(order.slice(0, 4)).toEqual(['yt:mute', 'yt:play', 'yt:destroy', 'stream']);
    await shot(page, 'trailer-then-film');
    await press(page, 'Escape', 1, 300);
    if (await page.getByTestId('screen-player').count()) await press(page, 'Escape', 1, 300);
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await page.waitForTimeout(3500);
    expect((await log()).filter((x) => x === 'yt:play')).toHaveLength(1);
    expect((await stats()).maxStreams).toBe(1);
  });

  test('4. a Live preview plays, then a title from Search: the trailer loads only after the stream closed', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    const yt = await youtubeStub(page);
    await openSection(page, 'tv');
    await expect(page.getByTestId('tv-row-0')).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(600);
    await press(page, 'ArrowRight', 1, 400);
    await press(page, 'Enter', 1, 400);
    await expectVideoPlays(page, 1);
    const name = await aMovieName();
    await openSection(page, 'search');
    await page.getByTestId('search-input').fill(name);
    await expect(page.getByTestId('search-t-0')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('search-t-0').click();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await expect(player(page)).toBeVisible({ timeout: 15_000 });
    expect(yt.streamsAtLoad).toEqual([0]);
  });

  test('5. a refused id plays the next one; YouTube refusing this app (153) leaves the backdrop and stops trying', async ({
    page,
  }) => {
    await openApp(page);
    await youtubeStub(page, 'error150-first');
    await resetStats();
    await openTitle(page);
    await expect.poll(log, { timeout: 10_000 }).toEqual(['yt:mute', 'yt:play']);
    const b = await beacons();
    expect(b[1]!.id).not.toBe(b[0]!.id); // created with the first id, played the second
    await press(page, 'Escape', 1, 400);

    // Another title (the first card of the row is the billboard's, already played).
    await page.evaluate(() => ((window as unknown as { __ytMode: string }).__ytMode = 'error153'));
    await resetStats();
    await press(page, 'ArrowDown', 1, 300);
    await press(page, 'ArrowRight', 1, 300);
    await press(page, 'Enter', 1, 0);
    await expect(page.getByTestId('title-trailer')).toBeVisible();
    await expect.poll(log, { timeout: 10_000 }).toEqual(['yt:mute', 'yt:destroy']); // made, refused, removed
    await expect(player(page)).toHaveCount(0);
    await expect(page.getByTestId('title-box').locator('img')).toHaveCount(1);
    await press(page, 'Escape', 1, 400);
    await resetStats();
    await press(page, 'ArrowRight', 1, 300);
    await press(page, 'Enter', 1, 0);
    await expect(page.getByTestId('title-trailer')).toBeVisible();
    await page.waitForTimeout(3500);
    await page.getByTestId('title-trailer').click(); // asked for, too
    await page.waitForTimeout(1500);
    expect(await log()).toEqual([]); // no player is made on this device any more
  });

  test('6. the Sources sheet stops the trailer; closing it does not start it again', async ({ page }) => {
    await openApp(page);
    await addPanel(page);
    await page.getByTestId('menu-home').click();
    await youtubeStub(page);
    await resetStats();
    await page.getByTestId('home-info').click();
    await expect.poll(log, { timeout: 10_000 }).toEqual(['yt:mute', 'yt:play']);
    await page.getByTestId('title-sources').click();
    await expect(page.getByTestId('title-sources-sheet')).toBeVisible();
    await expect.poll(log).toEqual(['yt:mute', 'yt:play', 'yt:destroy']);
    await press(page, 'Escape', 1, 400);
    await expect(page.getByTestId('title-sources-sheet')).toHaveCount(0);
    await page.waitForTimeout(3500);
    expect(await log()).toEqual(['yt:mute', 'yt:play', 'yt:destroy']);
  });

  test('7. the Trailer action plays with sound and toggles it; with autoplay off it still plays on demand', async ({
    page,
  }) => {
    await openApp(page);
    // No hero history: the reload shows the catalogue's #1 again (a random other one may have no trailer).
    await saveSettings(page, { trailers: false }, ['app:home:heroes']);
    await expect(page.getByTestId('home-play')).toBeVisible();
    await page.waitForTimeout(700);
    await youtubeStub(page);
    await resetStats();
    await openTitle(page);
    await page.waitForTimeout(3500);
    expect(await log()).toEqual([]); // no autoplay
    await expect(page.getByTestId('title-trailer')).toContainText('Trailer');
    await page.getByTestId('title-trailer').click();
    await expect.poll(log, { timeout: 10_000 }).toEqual(['yt:unmute', 'yt:play']);
    await expect(page.getByTestId('title-trailer')).toContainText('Sound off');
    await page.getByTestId('title-trailer').click();
    await expect.poll(log).toEqual(['yt:unmute', 'yt:play', 'yt:mute']);
    await expect(page.getByTestId('title-trailer')).toContainText('Sound on');
  });
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('8. @phone the trailer under the top bar; Sound on; scrolled under half out of view it stops; Back works', async ({
    page,
  }) => {
    await openApp(page);
    await youtubeStub(page);
    await resetStats();
    // A series: its episodes make the page long enough to scroll the box out of view.
    await page.getByTestId('menu-series').click();
    await page.getByTestId('browse-cell-0').click();
    await expect(page.getByTestId('title-box')).toBeVisible();
    await expect(player(page)).toBeVisible({ timeout: 10_000 });
    await expect.poll(log).toEqual(['yt:mute', 'yt:play']);
    const bar = (await page.getByTestId('title-bar').boundingBox())!;
    const box = (await trailerBox(page).boundingBox())!;
    expect(Math.round(box.y)).toBe(Math.round(bar.y + bar.height));
    expect(Math.round(box.width)).toBe(390);
    await settle(page);
    expect(await coveredTrailer(page)).toBe(0);
    expect(await moving(page)).toBe(true);
    await shot(page, 'trailer-phone');
    await page.getByTestId('title-trailer').click();
    await expect.poll(log).toEqual(['yt:mute', 'yt:play', 'yt:unmute']);
    // Scrolled so that less than half of the box shows: it stops.
    const scrolled = await page.getByTestId('screen-title').evaluate((root) => {
      const s = Array.from(root.querySelectorAll<HTMLElement>('*'))
        .filter((e) => /^(auto|scroll)$/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight)
        .sort((a, b) => b.scrollHeight - a.scrollHeight)[0]!;
      s.scrollTop = 160;
      return s.scrollTop;
    });
    expect(scrolled).toBe(160);
    await expect.poll(log).toEqual(['yt:mute', 'yt:play', 'yt:unmute', 'yt:destroy']);
    await expect(player(page)).toHaveCount(0);
    await page.getByTestId('header-back').click();
    await expect(page.getByTestId('screen-browse')).toBeVisible();
  });
});
