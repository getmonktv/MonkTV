// The Watchlist and the Library as a user meets them: one name and a bookmark for saved titles (the title page's
// toggle with its toast, Home's Watchlist row). Keys like a remote at 1920×1080, touch at 390×844. Offline against the
// mocks (helpers.ts).
import { expect, test, type Page } from '@playwright/test';
import { focusedTestId, openApp, press, shot } from './helpers';

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;

/** Moves with `key` until `id` has the focus (at most `max` presses). */
async function focusTo(page: Page, id: string, key: string, max = 8): Promise<void> {
  for (let i = 0; i < max && (await focusedTestId(page)) !== id; i++) await press(page, key, 1, 250);
  expect(await focusedTestId(page)).toBe(id);
}

test.describe('phone', () => {
  test.use(PHONE);

  test('L1. @phone the title page’s Watchlist toggle says what it did; Home’s Watchlist row shows the title', async ({
    page,
  }) => {
    await openApp(page);
    const card = page.getByTestId('card-home-trending-0');
    await card.click();
    const name = (await page.getByTestId('title-name').textContent())!;
    const toggle = page.getByTestId('title-fav');
    await expect(toggle).toContainText('Watchlist');
    await toggle.click();
    await expect(page.getByText('Added to your Watchlist')).toBeVisible();
    await expect(toggle).toContainText('In watchlist');
    await shot(page, 'L1-phone-title-added');
    await page.getByTestId('header-back').click();
    const row = page.getByTestId('row-list');
    await expect(row).toContainText('Watchlist');
    await expect(row).toContainText(name.replace(/^\[\w+\] /, '').slice(0, 8));
    await row.scrollIntoViewIfNeeded();
    await shot(page, 'L1-phone-home-row');
    // Off again: the row goes.
    await page.getByTestId('card-home-list-0').click();
    await page.getByTestId('title-fav').click();
    await expect(page.getByText('Removed from your Watchlist')).toBeVisible();
    await page.getByTestId('header-back').click();
    await expect(page.getByTestId('row-list')).toHaveCount(0);
  });
});

test.describe('TV size', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test.describe('in Italian', () => {
    test.use({ locale: 'it-IT' });
    test('L1. TV keys: the Watchlist tile toggles with a toast, in Italian too', async ({ page }) => {
      await openApp(page);
      await press(page, 'ArrowDown', 1, 400);
      expect(await focusedTestId(page)).toMatch(/^card-home-/);
      await press(page, 'Enter', 1, 600);
      await expect(page.getByTestId('title-name')).toBeVisible();
      await focusTo(page, 'title-fav', 'ArrowRight');
      await expect(page.getByTestId('title-fav')).toContainText('Da vedere');
      await press(page, 'Enter');
      await expect(page.getByText('Aggiunto alla lista Da vedere')).toBeVisible();
      await expect(page.getByTestId('title-fav')).toContainText('Nella lista');
      await shot(page, 'L1-tv-title-added-it');
      await press(page, 'Escape', 1, 500);
      await expect(page.getByTestId('row-list')).toContainText('Da vedere');
    });
  });
});
