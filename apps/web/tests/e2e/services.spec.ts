// Streaming services, as ARVIO's Services rail: a Home row of the services the region has (after the first three
// catalog rows), each opening a page of what it streams there; Settings › Home moves or hides the row. Silent, against
// the mock (helpers.ts).
import { expect, test, type Page } from '@playwright/test';
import { focusedTestId, mock, openApp, press, shot } from './helpers';

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;

/** Settings › Home (a phone: its page; a TV: the pane). */
async function openHomeRows(page: Page): Promise<void> {
  await page.getByTestId('menu-settings').click();
  await expect(page.getByTestId('settings-root')).toBeVisible();
  const go = page.getByTestId('settings-go-home');
  if (await go.count()) await go.click();
  else await page.getByTestId('settings-tab-home').click();
  await expect(page.getByTestId('settings-home')).toBeVisible();
}

test.describe('phone', () => {
  test.use({ ...PHONE, locale: 'it-IT' });

  test('S1. @phone the services of Italy on Home; a tap opens one; a title there; Back, Back', async ({ page }) => {
    await openApp(page);
    const row = page.getByTestId('row-services');
    await row.scrollIntoViewIfNeeded();
    await expect(row).toContainText('Servizi di streaming');
    // Italy: no Hulu; the store (Apple TV) is not a service; Prime Video first, as TMDB ranks it there.
    await expect(page.getByTestId('card-home-services-0')).toContainText('Prime Video');
    await expect(row).not.toContainText('Hulu');
    await expect(page.locator('[data-testid^="card-home-services-"]')).toHaveCount(4);
    await shot(page, 'S1-home-services-phone');
    await page.getByTestId('card-home-services-1').click();
    await expect(page.getByTestId('screen-service')).toBeVisible();
    await expect(page.getByTestId('service-name')).toHaveText('Netflix');
    await expect(page.getByTestId('service-source')).toContainText('JustWatch');
    await expect(page.getByTestId('card-service-popular-series-0')).toBeVisible();
    await shot(page, 'S1-service-phone');
    await page.getByTestId('card-service-popular-movie-2').click();
    // The page that goes fades out (140 ms) over the new one.
    await expect(page.getByTestId('screen-service')).toHaveCount(0);
    await page.getByTestId('header-back').click();
    await expect(page.getByTestId('screen-title')).toHaveCount(0);
    await expect(page.getByTestId('service-name')).toHaveText('Netflix');
    await page.getByTestId('header-back').click();
    await expect(page.getByTestId('row-services')).toBeVisible();
  });

  test('S2. @phone Settings › Home hides the services row and shows it again', async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId('row-services')).toBeAttached();
    await openHomeRows(page);
    const line = page.locator('[data-testid^="home-row-"][role="button"]').filter({ hasText: 'Servizi di streaming' });
    await line.click();
    await page.getByTestId('home-hide').click();
    await expect(line).toContainText('Nascosta');
    await shot(page, 'S2-rows-hidden');
    await page.getByTestId('menu-home').click();
    await expect(page.getByTestId('row-trending')).toBeVisible();
    await expect(page.getByTestId('row-services')).toHaveCount(0);
    await openHomeRows(page);
    await line.click();
    await expect(page.getByTestId('home-hide')).toHaveText('Mostra nella Home');
    await page.getByTestId('home-hide').click();
    await page.getByTestId('menu-home').click();
    await expect(page.getByTestId('row-services')).toBeAttached();
  });
});

test.describe('TV', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('S3. keys: Down to the services, OK opens one, OK on a title, Back, Back to the same tile', async ({ page }) => {
    await openApp(page);
    for (let i = 0; i < 8 && !/^card-home-services-/.test((await focusedTestId(page)) ?? ''); i++)
      await press(page, 'ArrowDown');
    await expect.poll(() => focusedTestId(page)).toBe('card-home-services-0');
    await press(page, 'ArrowRight');
    await expect.poll(() => focusedTestId(page)).toBe('card-home-services-1');
    await shot(page, 'S3-home-services-tv');
    await press(page, 'Enter');
    await expect(page.getByTestId('screen-service')).toBeVisible();
    await expect(page.getByTestId('service-name')).toHaveText('Disney+');
    await expect.poll(() => focusedTestId(page)).toBe('card-service-popular-series-0');
    await shot(page, 'S3-service-tv');
    await press(page, 'ArrowDown', 3);
    await press(page, 'ArrowRight');
    await expect.poll(() => focusedTestId(page)).toBe('card-service-new-movie-1');
    await shot(page, 'S3-service-tv-down');
    await press(page, 'Enter');
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await press(page, 'Escape');
    await expect.poll(() => focusedTestId(page)).toBe('card-service-new-movie-1');
    await press(page, 'Escape');
    await expect(page.getByTestId('screen-home')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe('card-home-services-1');
  });
});

/** Answers TMDB's movie details from the mock with `watch` as where it streams (TMDB relays JustWatch). */
async function streaming(page: Page, watch: Record<string, unknown>): Promise<void> {
  await page.context().route(/^https:\/\/api\.themoviedb\.org\/3\/movie\/\d+\?/, async (r) => {
    const res = await r.fetch({ url: r.request().url().replace('https://api.themoviedb.org/3/', `${mock()}/tmdb/3/`) });
    const j = (await res.json()) as Record<string, unknown>;
    j['watch/providers'] = { results: watch };
    await r.fulfill({ json: j });
  });
}
const offer = (id: number, name: string, prio: number) => ({
  provider_id: id,
  provider_name: name,
  logo_path: `/${id}.jpg`,
  display_priority: prio,
});
const ITALY = {
  IT: {
    flatrate: [offer(337, 'Disney Plus', 3), offer(8, 'Netflix', 1)],
    free: [offer(222, 'Rai Play', 9)],
    rent: [offer(2, 'Apple TV', 1)],
  },
};

test.describe('where it streams', () => {
  test('S4. @phone the title page shows where it streams in Italy, subscriptions first, with JustWatch', async ({
    browser,
  }) => {
    const page = await browser.newPage({ ...PHONE, locale: 'it-IT' });
    await openApp(page);
    await streaming(page, ITALY);
    await page.getByTestId('menu-movies').click();
    await page.getByTestId('browse-cell-1').click();
    const line = page.getByTestId('title-streams');
    await expect(line).toBeVisible();
    await expect(line).toContainText('Fonte: JustWatch');
    const ids = await line.locator('[data-testid^="title-stream-"]').evaluateAll((e) => e.map((x) => x.dataset.testid));
    expect(ids).toEqual(['title-stream-8', 'title-stream-337', 'title-stream-222']);
    await line.scrollIntoViewIfNeeded();
    await shot(page, 'S4-streams-phone');
    await page.close();
  });

  test('S5. TV: the logos under the actions, never focused; none where it streams nowhere', async ({ browser }) => {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, locale: 'it-IT' });
    await openApp(page);
    await streaming(page, ITALY);
    await page.getByTestId('menu-movies').click();
    await page.getByTestId('browse-cell-3').click();
    await expect(page.getByTestId('title-streams')).toBeVisible();
    // Down goes from the actions (Play has the focus) past the logos, to the cast.
    await press(page, 'ArrowDown');
    await expect.poll(() => focusedTestId(page)).toBe('title-cast-0');
    await press(page, 'ArrowUp');
    await expect.poll(() => focusedTestId(page)).toBe('title-play');
    await shot(page, 'S5-streams-tv');
    await page.close();
    const none = await browser.newPage({ viewport: { width: 1920, height: 1080 }, locale: 'it-IT' });
    await openApp(none);
    await streaming(none, { US: ITALY.IT });
    await none.getByTestId('menu-movies').click();
    await none.getByTestId('browse-cell-3').click();
    await expect(none.getByTestId('title-facts')).toBeVisible();
    await expect(none.getByTestId('title-cast')).toBeVisible();
    await expect(none.getByTestId('title-streams')).toHaveCount(0);
    await none.close();
  });
});
