// Live, the Guide and Search as a user meets them: by remote keys at 1920×1080 and by taps on a phone (390×844).
import { expect, test } from '@playwright/test';
import {
  aMovieName,
  addPanel,
  expectVideoPlays,
  focusedTestId,
  openApp,
  openSection,
  press,
  resetStats,
  shot,
  stats,
} from './helpers';

test.use({ viewport: { width: 1920, height: 1080 } });

test('5. Live: OK plays a channel; eight fast CH+ open one stream at a time', async ({ page }) => {
  await openApp(page);
  await resetStats();
  await addPanel(page);
  await openSection(page, 'live');
  await expect(page.getByTestId('screen-live')).toBeVisible();
  await expect(page.locator('[data-testid^="live-row-"]').first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(600);
  const focused = await focusedTestId(page);
  expect(focused).toMatch(/^live-row-/);
  await press(page, 'Enter', 1, 300);
  await expectVideoPlays(page);
  await expect(page.locator(`[data-testid="${focused}"]`)).toContainText('Live');
  await shot(page, '05-live-playing');
  // Zapping: eight presses 60 ms apart become one open after the keys rest.
  const opens = (await stats()).streamOpens;
  await press(page, 'PageUp', 8, 60);
  await page.waitForTimeout(2500);
  await expectVideoPlays(page, 1);
  const s = await stats();
  expect(s.maxStreams).toBe(1);
  expect(s.streamOpens - opens).toBe(1);
  await shot(page, '05-live-zapped');
});

test('6. Guide opens with channels and programmes', async ({ page }) => {
  await openApp(page);
  await addPanel(page);
  await openSection(page, 'guide');
  await expect(page.getByTestId('screen-guide')).toBeVisible();
  await expect(page.getByTestId('guide-row-0')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('guide-ruler')).toBeVisible();
  await page.waitForTimeout(800);
  await press(page, 'ArrowDown', 2);
  await press(page, 'ArrowRight', 1, 600);
  await shot(page, '06-guide');
  expect((await stats()).inFlight.streams).toBe(0);
});

test('7. Search finds a title and a channel', async ({ page }) => {
  const name = await aMovieName();
  await openApp(page);
  await addPanel(page);
  await openSection(page, 'search');
  await expect(page.getByTestId('screen-search')).toBeVisible();
  await page.getByTestId('search-input').fill(name);
  await expect(page.getByTestId('search-t-0')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('search-grid')).toContainText(name);
  await shot(page, '07-search-title');
  await page.getByTestId('search-input').fill('Aurora');
  await expect(page.getByTestId('search-ch-0')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('search-ch-0')).toContainText('Aurora');
  await shot(page, '07-search-channel');
  // OK on the channel plays it.
  await page.getByTestId('search-ch-0').click();
  await expect(page.getByTestId('screen-player')).toBeVisible();
  await expectVideoPlays(page, 1);
  expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('9b. @phone Live and the Guide by taps: a channel plays full screen, Back returns to Live', async ({ page }) => {
    await openApp(page);
    await resetStats();
    await addPanel(page);
    await page.getByTestId('menu-live').click();
    await expect(page.getByTestId('screen-live')).toBeVisible();
    await expect(page.locator('[data-testid^="live-row-"]').first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(700);
    await shot(page, '09-phone-live');

    // Phones have six tabs: the Guide opens from Live, which stays the active tab.
    await page.getByTestId('live-guide').click();
    await expect(page.getByTestId('screen-guide')).toBeVisible();
    await expect(page.getByTestId('menu-live')).toHaveAttribute('aria-selected', 'true');
    await page.waitForTimeout(700);
    await shot(page, '09-phone-guide');
    await expect(page.getByTestId('menu-guide')).toHaveCount(0);

    // A channel plays full screen from a tap; Back returns to Live.
    await page.getByTestId('menu-live').click();
    await page.locator('[data-testid^="live-row-"]').first().click();
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await expectVideoPlays(page, 1);
    await shot(page, '09-phone-live-player');
    // A tap shows the controls when they are hidden.
    if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity !== '1'))
      await page.getByTestId('player-tap').click();
    await page.getByTestId('player-back').click();
    await expect(page.getByTestId('screen-live')).toBeVisible();
    expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
  });
});
