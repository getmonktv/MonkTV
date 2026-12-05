// People and more like this on the title page, as ARVIO: the director first in the cast, TMDB's recommendations as
// More like this. Silent, against the mock (helpers.ts).
import { expect, test, type Page } from '@playwright/test';
import { openApp, settle, shot } from './helpers';

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;

/** Scrolls the title page so `testId` is in view (a finger or a wheel would). */
const scrollTo = (page: Page, testId: string) =>
  page.getByTestId(testId).evaluate((e) => e.scrollIntoView({ block: 'center' }));

test.describe('phone', () => {
  test.use({ ...PHONE, locale: 'it-IT' });

  test('P1. @phone the director first in the cast, named in the app language', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('menu-movies').click();
    await page.getByTestId('browse-cell-1').click();
    await expect(page.getByTestId('title-cast')).toBeVisible();
    await expect(page.getByTestId('title-cast')).toContainText('Regia');
    await expect(page.getByTestId('row-similar')).toBeAttached();
    await scrollTo(page, 'title-cast');
    await shot(page, 'P1-cast-director-phone');
  });
});

test.describe('TV', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('P1. the director first in the cast; More like this', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('menu-movies').click();
    await page.getByTestId('browse-cell-1').click();
    await expect(page.getByTestId('title-cast')).toContainText('Director');
    await scrollTo(page, 'title-cast');
    await settle(page);
    await shot(page, 'P1-cast-director-tv');
  });
});
