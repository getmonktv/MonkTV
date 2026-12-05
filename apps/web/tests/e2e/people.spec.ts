// People, as ARVIO: the director first in the cast, TMDB's recommendations as More like this; a person opens their
// page (photo, facts, biography, Known for, Filmography), whose titles open their own page; Back returns to the same
// card. Silent, against the mock (helpers.ts).
import { expect, test, type Page } from '@playwright/test';
import { focusedTestId, mock, openApp, openSection, press, settle, shot } from './helpers';

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;

/** Every film opened from here on belongs to the mock's saga (TMDB collection 7101: five films). */
async function inSaga(page: Page): Promise<void> {
  await page.context().route(/^https:\/\/api\.themoviedb\.org\/3\/movie\/\d+\?/, async (r) => {
    const res = await r.fetch({ url: r.request().url().replace('https://api.themoviedb.org/3/', `${mock()}/tmdb/3/`) });
    const j = (await res.json()) as Record<string, unknown>;
    j.belongs_to_collection = { id: 7101, name: 'Mock saga' };
    await r.fulfill({ json: j });
  });
}

/** Scrolls the title page so `testId` is in view (a finger or a wheel would). */
const scrollTo = (page: Page, testId: string) =>
  page.getByTestId(testId).evaluate((e) => e.scrollIntoView({ block: 'center' }));

test.describe('phone', () => {
  test.use({ ...PHONE, locale: 'it-IT' });

  test('P4. @phone Search: a name gives rows of what those people are known for; a tap opens a title', async ({
    page,
  }) => {
    await openApp(page);
    await page.getByTestId('menu-search').click();
    await page.getByTestId('search-input').fill('Grigiotti');
    const rows = page.getByTestId('search-people');
    await expect(rows).toBeVisible();
    // No title has the name: no "nothing found".
    await expect(page.getByTestId('search-note')).toHaveCount(0);
    await shot(page, 'P4-search-people-phone');
    await rows.locator('[data-testid^="card-search-person-"]').first().click();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await page.getByTestId('header-back').click();
    await expect(page.getByTestId('search-people')).toBeVisible();
  });

  test("P3. @phone a film's saga as a row; a tap opens one of its films", async ({ page }) => {
    await openApp(page);
    await inSaga(page);
    await page.getByTestId('menu-movies').click();
    await page.getByTestId('browse-cell-2').click();
    const row = page.getByTestId('row-collection');
    await row.scrollIntoViewIfNeeded();
    await expect(row).toContainText('Mock saga');
    await shot(page, 'P3-saga-phone');
    const name = await page.getByTestId('title-name').textContent();
    await page.getByTestId('card-title-collection-3').click();
    // The page that goes fades out (140 ms) over the new one.
    await expect(page.getByTestId('screen-title')).toHaveCount(1);
    await expect(page.getByTestId('title-name')).not.toHaveText(name!);
  });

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

  test('P2. @phone a tap on an actor opens their page; a title there opens its page; Back, Back', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('menu-movies').click();
    await page.getByTestId('browse-cell-1').click();
    await expect(page.getByTestId('title-cast-2')).toBeVisible();
    const name = (await page.getByTestId('title-cast-2').locator('div[dir="auto"]').first().textContent())!;
    await page.getByTestId('title-cast-2').click();
    await expect(page.getByTestId('screen-person')).toBeVisible();
    await expect(page.getByTestId('person-name')).toHaveText(name);
    await expect(page.getByTestId('person-bio')).toBeVisible();
    await expect(page.getByTestId('row-person-known')).toBeVisible();
    await expect(page.getByTestId('person-born')).toContainText(/\d{4}/);
    await shot(page, 'P2-person-phone');
    await page.getByTestId('row-person-all').scrollIntoViewIfNeeded();
    await shot(page, 'P2-person-phone-rows');
    await page.getByTestId('card-person-known-1').click();
    // The page that goes fades out (140 ms) over the new one.
    await expect(page.getByTestId('screen-person')).toHaveCount(0);
    await expect(page.getByTestId('title-name')).toBeVisible();
    await page.getByTestId('header-back').click();
    await expect(page.getByTestId('screen-title')).toHaveCount(0);
    await expect(page.getByTestId('person-name')).toHaveText(name);
    await page.getByTestId('header-back').click();
    await expect(page.getByTestId('title-cast-2')).toBeVisible();
  });
});

test.describe('TV', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('P4. Search: a name gives a row of what each person is known for, after the titles; keys reach it', async ({
    page,
  }) => {
    await openApp(page);
    await openSection(page, 'search');
    await page.getByTestId('search-input').fill('Grigiotti');
    await page.getByTestId('search-input').press('Enter');
    const rows = page.getByTestId('search-people');
    await expect(rows).toBeVisible();
    await expect(rows.locator('[data-testid^="row-person-"]').first()).toContainText('Grigiotti');
    for (let i = 0; i < 6 && !/^card-search-person-/.test((await focusedTestId(page)) ?? ''); i++)
      await press(page, 'ArrowRight');
    await expect.poll(() => focusedTestId(page)).toMatch(/^card-search-person-\d+-0$/);
    const at = (await focusedTestId(page))!;
    await shot(page, 'P4-search-people-tv');
    await press(page, 'Enter');
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await press(page, 'Escape');
    await expect(page.getByTestId('screen-search')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe(at);
  });

  test("P3. a film's saga as a row named after it, in release order; OK opens one; Back to the same card", async ({
    page,
  }) => {
    await openApp(page);
    await inSaga(page);
    await page.getByTestId('menu-movies').click();
    await page.getByTestId('browse-cell-2').click();
    const row = page.getByTestId('row-collection');
    await expect(row).toContainText('Mock saga');
    await expect(row.locator('[data-testid^="card-title-collection-"]')).toHaveCount(5);
    // From Play: Down to the cast, Down to the saga.
    await press(page, 'ArrowDown');
    await expect.poll(() => focusedTestId(page)).toBe('title-cast-0');
    await press(page, 'ArrowDown');
    await expect.poll(() => focusedTestId(page)).toBe('card-title-collection-0');
    await press(page, 'ArrowRight');
    await shot(page, 'P3-saga-tv');
    await press(page, 'Enter');
    await expect.poll(() => focusedTestId(page)).toBe('title-play');
    await press(page, 'Escape');
    await expect.poll(() => focusedTestId(page)).toBe('card-title-collection-1');
  });

  test('P1. the director first in the cast; More like this', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('menu-movies').click();
    await page.getByTestId('browse-cell-1').click();
    await expect(page.getByTestId('title-cast')).toContainText('Director');
    await scrollTo(page, 'title-cast');
    await settle(page);
    await shot(page, 'P1-cast-director-tv');
  });

  test('P2. keys: Down to the cast, Right, OK opens the person; OK on a title; Back, Back to the same card @smoke', async ({
    page,
  }) => {
    await openApp(page);
    await press(page, 'ArrowRight');
    await press(page, 'Enter');
    await expect.poll(() => focusedTestId(page)).toBe('title-play');
    await press(page, 'ArrowDown');
    await expect.poll(() => focusedTestId(page)).toBe('title-cast-0');
    await press(page, 'ArrowRight', 2);
    await expect.poll(() => focusedTestId(page)).toBe('title-cast-2');
    await shot(page, 'P2-cast-focus-tv');
    await press(page, 'Enter');
    await expect(page.getByTestId('screen-person')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe('card-person-known-0');
    await expect(page.getByTestId('person-bio')).toBeVisible();
    await shot(page, 'P2-person-tv');
    await press(page, 'ArrowRight');
    await press(page, 'ArrowDown');
    await expect.poll(() => focusedTestId(page)).toMatch(/^card-person-all-/);
    await shot(page, 'P2-person-tv-filmography');
    const at = (await focusedTestId(page))!;
    await press(page, 'Enter');
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe('title-play');
    await press(page, 'Escape');
    await expect(page.getByTestId('screen-person')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe(at);
    await press(page, 'Escape');
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe('title-cast-2');
    await shot(page, 'P2-back-to-cast-tv');
  });
});
