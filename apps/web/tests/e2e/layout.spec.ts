// Settings › Appearance › Layout as a user meets it on a TV (keys at 1920×1080) and a phone (taps at 390×844). MonkTV
// (the default): the side rail and Home's billboard and posters. Cards (ARVIO's TV home): the menu is a bar along the
// top with the profile on its left, no billboard, rows of large posters; the focused one opens into a 16:9 card of its
// height once the keys rest, its row says under the cards what the title is, and it then plays its trailer inside
// (YouTube's stand-in: tests/iptv-mock /youtube/iframe_api), which stops as soon as the focus moves. Phones look the
// same in both.
import { expect, test, type Page } from '@playwright/test';
import {
  addPanel,
  expectVideoPlays,
  focusedTestId,
  mock,
  openApp,
  press,
  resetStats,
  saveSettings,
  shot,
  stats,
} from './helpers';

/** YouTube's API script from the mock's stand-in (after openApp: the newest route runs first). */
async function youtubeStub(page: Page): Promise<void> {
  const body = await (await fetch(`${mock()}/youtube/iframe_api`)).text();
  await page
    .context()
    .route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'text/javascript', body }));
}
/** The stand-in's beacons since the last reset: 'yt:mute', 'yt:play', 'yt:destroy'. */
const beacons = async (): Promise<string[]> =>
  ((await stats()) as unknown as { requests: Array<{ cls: string; action?: string }> }).requests
    .filter((r) => r.cls === 'youtube')
    .map((r) => `yt:${r.action}`);

/** The app in the Cards layout (a returning user: the setting saved, the app opened again). */
async function cardsApp(page: Page): Promise<void> {
  await openApp(page);
  await saveSettings(page, { layout: 'cards' }, ['app:home:heroes']);
  await page.reload();
  await expect(page.getByTestId('screen-home')).toBeVisible();
}

const box = async (page: Page, id: string) => (await page.getByTestId(id).boundingBox())!;

test.describe('TV', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('MonkTV: the side rail, Play first, posters; Cards is offered in Settings › Appearance', async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId('home-play')).toBeVisible();
    const rail = await box(page, 'menu-home');
    expect(rail.x).toBeLessThan(120);
    expect(rail.y).toBeGreaterThan(200); // in the rail's middle, not along the top
    expect(await page.locator('[data-testid^="card-home-trending-"]').count()).toBeGreaterThan(0);
    const poster = await box(page, 'card-home-trending-1');
    expect(poster.height).toBeGreaterThan(poster.width); // 2:3
    await shot(page, 'layout-monktv-home');
  });

  test('Cards: the top bar by keys, large posters, the focused one opens and plays its trailer, which stops on a move', async ({
    page,
  }) => {
    await cardsApp(page);
    await youtubeStub(page);
    // The remote starts in the rows: no Play button, the first card focused (Left there moves nothing; the web draws
    // the ring once a key was used).
    await page.waitForTimeout(1500);
    await shot(page, 'layout-cards-start', false);
    await press(page, 'ArrowLeft', 1, 300);
    await expect.poll(() => focusedTestId(page), { timeout: 10_000 }).toMatch(/^card-home-[a-z0-9-]+-0$/);
    expect(await page.getByTestId('home-play').count()).toBe(0);
    expect(await page.getByTestId('home-billboard').count()).toBe(0);
    const first = (await focusedTestId(page))!;
    const row = first.replace(/^card-home-(.+)-0$/, '$1');
    // The top bar: the profile on the left, the sections in a row along the top, Home marked.
    const home = await box(page, 'menu-home');
    expect((await box(page, 'menu-profile')).x).toBeLessThan(home.x);
    const movies = await box(page, 'menu-movies');
    expect(home.y).toBeLessThan(100);
    expect(Math.abs(movies.y - home.y)).toBeLessThan(2);
    expect(movies.x).toBeGreaterThan(home.x);
    await expect(page.getByTestId('menu-home')).toHaveAttribute('aria-selected', 'true');

    // Large posters right under the bar; the focused one opens at rest into a 16:9 card of the same height, pushing
    // the next one; under the row, what the title is.
    const card = (pos: number) => page.getByTestId(`card-home-${row}-${pos}`);
    const before = (await card(1).boundingBox())!;
    expect(before.height).toBeGreaterThan(before.width * 1.4);
    expect(before.y).toBeLessThan(330);
    await resetStats();
    await expect(page.getByTestId(`open-home-${row}-0`)).toBeVisible();
    const opened = (await page.getByTestId(`open-home-${row}-0`).boundingBox())!;
    expect(Math.abs(opened.height - before.height)).toBeLessThan(before.height * 0.06); // the focus grows it 5 %
    expect(opened.width).toBeGreaterThan(opened.height * 1.7);
    expect((await card(1).boundingBox())!.x).toBeGreaterThan(before.x + before.width);
    await expect(page.getByTestId('home-about-facts')).toBeVisible();
    expect((await box(page, 'home-about-facts')).y).toBeGreaterThan(opened.y + opened.height);
    // Its trailer inside, muted, the bare picture (YouTube's chrome outside the card's box).
    await expect.poll(beacons, { timeout: 10_000 }).toEqual(['yt:mute', 'yt:play']);
    const frame = page.locator(`[data-testid="open-home-${row}-0-trailer"] iframe`);
    await expect(frame).toBeVisible();
    const f = (await frame.boundingBox())!;
    expect(opened.y - f.y).toBeGreaterThan(48);
    expect(f.y + f.height - (opened.y + opened.height)).toBeGreaterThan(48);
    await page.waitForTimeout(400);
    await shot(page, 'layout-cards-trailer');

    // Right: the trailer stops at once, the first card closes, the next one opens at rest.
    await press(page, 'ArrowRight', 1, 0);
    await expect.poll(beacons).toEqual(['yt:mute', 'yt:play', 'yt:destroy']);
    expect(await focusedTestId(page)).toBe(`card-home-${row}-1`);
    await expect(page.getByTestId(`open-home-${row}-0`)).toHaveCount(0);
    await expect(page.getByTestId(`open-home-${row}-1`)).toBeVisible();

    // Keys held: no card opens and no trailer starts until they rest.
    await resetStats();
    for (let i = 0; i < 6; i++) await press(page, 'ArrowRight', 1, 90);
    expect(await page.locator('[data-testid^="open-home-"]').count()).toBe(0);
    expect(await beacons()).toEqual([]);

    // Up to the top bar, along it, and Movies opens.
    await press(page, 'ArrowUp', 1, 250);
    await expect.poll(() => focusedTestId(page)).toMatch(/^menu-/);
    expect(await page.locator('[data-testid*="-trailer"] iframe').count()).toBe(0);
    await shot(page, 'layout-cards-bar');
    const at = (await focusedTestId(page))!;
    if (at !== 'menu-movies') {
      const order = ['menu-search', 'menu-home', 'menu-movies'];
      const i = order.indexOf(at);
      await press(page, i < 2 ? 'ArrowRight' : 'ArrowLeft', Math.abs(2 - i), 200);
    }
    expect(await focusedTestId(page)).toBe('menu-movies');
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('screen-browse')).toBeVisible();
    await expect(page.getByTestId('menu-movies')).toHaveAttribute('aria-selected', 'true');
    // Down from the bar into the screen, which starts under the bar.
    await press(page, 'ArrowDown', 1, 400);
    expect(await focusedTestId(page)).not.toMatch(/^menu-/);
    await shot(page, 'layout-cards-movies');
  });
});

test('Cards on TV: the section starts under the bar and its preview plays in its own box', async ({ page }) => {
  await openApp(page);
  await addPanel(page);
  await saveSettings(page, { layout: 'cards' });
  await page.reload();
  await expect(page.getByTestId('screen-home')).toBeVisible();
  await press(page, 'ArrowLeft', 1, 300);
  await page.getByTestId('menu-tv').click();
  await expect(page.getByTestId('tv-row-0')).toBeVisible({ timeout: 30_000 });
  await press(page, 'ArrowRight', 1, 400);
  await expect.poll(() => focusedTestId(page)).toMatch(/^tv-ch-\d+$/);
  await press(page, 'Enter', 1, 400);
  await expectVideoPlays(page);
  // The picture is where the band draws its card (the shell adds the bar above the screen's box).
  const v = await page.evaluate(() => {
    const r = document.querySelector('video')!.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  const card = (await page.getByTestId('tv-preview').boundingBox())!;
  expect(Math.abs(v.y - card.y)).toBeLessThan(3);
  expect(Math.abs(v.x - card.x)).toBeLessThan(3);
  expect(card.y).toBeGreaterThan((await box(page, 'menu-tv')).y + 40);
  await shot(page, 'layout-cards-tv');
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('@phone Cards is offered on a phone too: no billboard, large cards, the bar stays at the bottom', async ({
    page,
  }) => {
    await openApp(page);
    await expect(page.getByTestId('home-play')).toBeVisible();
    const tab = await box(page, 'menu-home');
    expect(tab.y).toBeGreaterThan(700);
    const small = (await page.locator('[data-testid^="card-home-trending-"]').first().boundingBox())!;
    // Settings › Appearance offers it on a phone.
    await page.getByTestId('menu-settings').click();
    await page.getByTestId('settings-go-appearance').click();
    await page.getByTestId('settings-layout-cards').click();
    await shot(page, 'layout-phone-setting', false);
    await page.getByTestId('menu-home').click();
    await expect(page.getByTestId('home-play')).toHaveCount(0);
    const big = (await page.locator('[data-testid^="card-home-trending-"]').first().boundingBox())!;
    expect(big.height).toBeGreaterThan(small.height);
    expect((await box(page, 'menu-home')).y).toBeGreaterThan(700);
    await shot(page, 'layout-cards-phone', false);
  });
});
