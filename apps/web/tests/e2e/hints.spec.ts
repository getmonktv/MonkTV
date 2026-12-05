// One-time hints: what a user could not guess (the player's gestures, a held press) is told once per profile, the first
// time it is there, and never again.
import { expect, test, type Page } from '@playwright/test';
import {
  addPanel,
  addSource,
  expectVideoPlays,
  getKv,
  openApp,
  openSources,
  restartWith,
  saveSettings,
  shot,
} from './helpers';

/** A profile that has seen no hint yet. */
async function fresh(page: Page): Promise<void> {
  await openApp(page);
  await restartWith(page, () => saveSettings(page, { hints: [] }));
}
const seen = async (page: Page): Promise<string[]> =>
  ((await getKv(page, 'app:settings')) as { hints?: string[] }).hints ?? [];

test.describe('phone', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  test("H1. @phone the first video tells the gestures over the picture until a tap; the next doesn't", async ({
    page,
  }) => {
    test.skip(test.info().project.name === 'webkit-iphone', 'Safari on the web refuses the progressive file');
    await fresh(page);
    await addPanel(page);
    await page.getByTestId('menu-series').click();
    await page.getByTestId('browse-cell-0').click();
    await expect(page.getByTestId('title-ep-0')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('title-ep-0').click();
    await expectVideoPlays(page, 1);
    const guide = page.getByTestId('player-guide');
    await expect(guide).toBeVisible();
    await expect(guide).toContainText('Double tap a side');
    await expect(guide).toContainText('Volume');
    await shot(page, 'H1-phone-guide', false);
    await guide.click();
    await expect(guide).toHaveCount(0);
    await expect.poll(() => seen(page)).toContain('player-gestures');
    // Another start: no guide.
    await page.reload();
    await page.getByTestId('menu-series').click();
    await page.getByTestId('browse-cell-0').click();
    await page.getByTestId('title-ep-0').click();
    await expectVideoPlays(page, 1);
    await page.waitForTimeout(500);
    await expect(guide).toHaveCount(0);
  });

  test('H5. @phone Sources says once, when two sources play, that a held row moves', async ({ page }) => {
    await fresh(page);
    const stremio = process.env.MONKTV_E2E_STREMIO!;
    await addSource(page, `${stremio}/simple/manifest.json`);
    await expect(page.getByTestId('src-0')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Hold a row to move it')).toHaveCount(0);
    await addSource(page, `${stremio}/object/manifest.json`);
    await expect(page.getByText('Hold a row to move it')).toBeVisible({ timeout: 30_000 });
    await shot(page, 'H5-phone-order-hint', false);
    await expect.poll(() => seen(page)).toContain('order-hold');
    await page.reload();
    await openSources(page);
    await page.waitForTimeout(1500);
    await expect(page.getByText('Hold a row to move it')).toHaveCount(0);
  });

  test('H2. @phone the TV section says once that a held channel or category has options', async ({ page }) => {
    await fresh(page);
    await addPanel(page);
    await page.getByTestId('menu-tv').click();
    const hint = page.getByText('Hold a channel to add it to your favourites', { exact: false });
    await expect(hint).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('toast-tip')).toContainText('Tip');
    await page.waitForTimeout(2500);
    await shot(page, 'H2-phone-tv-hint', false);
    await expect.poll(() => seen(page)).toContain('tv-hold');
    await page.getByTestId('menu-home').click();
    await expect(hint).toHaveCount(0, { timeout: 10_000 });
    await page.getByTestId('menu-tv').click();
    await page.waitForTimeout(1500);
    await expect(hint).toHaveCount(0);
  });
});
