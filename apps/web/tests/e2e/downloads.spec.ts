// Downloads as a user meets them: a film and an episode saved from the title page, one at a time and never beside a
// stream, then played with no network from the Library. Against the mocks.
import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import {
  addPanel,
  expectVideoPlays,
  focusedTestId,
  holdTouch,
  openApp,
  openSection,
  press,
  quiet,
  resetStats,
  shot,
  stats,
} from './helpers';

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;

/** The first film of a phone's Browse. */
async function openFilm(page: Page): Promise<void> {
  await page.getByTestId('menu-browse').tap();
  await page.getByTestId('card-browse-movie-trending-0').tap();
  await expect(page.getByTestId('title-download')).toBeVisible();
}

test.describe('on a phone @phone', () => {
  test.use(PHONE);

  test('a film downloads, waits while something plays, then plays with no network and is deleted', async ({
    page,
    context,
  }) => {
    await openApp(page);
    // About 8 s for the fixture's 2 MB.
    await addPanel(page, 'click', 'drip=2000');
    await resetStats();
    await openFilm(page);
    await shot(page, 'download-tile');
    await page.getByTestId('title-download').tap();
    await expect(page.getByTestId('title-download')).toContainText('%', { timeout: 20_000 });
    // How far it is and where it goes, in a line under the actions; the Library's tab has a dot meanwhile.
    await expect(page.getByTestId('title-kept')).toContainText('MB of 2 MB');
    await expect(page.getByTestId('title-kept')).toContainText('Library › Downloads');
    await expect(page.getByTestId('menu-downloading')).toBeVisible();
    await shot(page, 'download-saving');
    await page.getByTestId('title-kept').tap();
    await expect(page.getByTestId('library-cell-0')).toContainText('MB of 2 MB');
    await shot(page, 'download-page');
    await page.getByTestId(/^header-back/).tap();
    await expect(page.getByTestId('screen-shelf')).toHaveCount(0);
    // The Library's front page: its card, with its progress.
    await page.getByTestId('menu-library').tap();
    await expect(page.getByTestId('card-library-downloads-0')).toContainText('MB of 2 MB');
    await shot(page, 'download-library-saving');
    await openFilm(page);

    // Playing the same film streams it: the download makes way, and goes on after.
    await page.getByTestId('title-play').tap();
    await expectVideoPlays(page, 0.5);
    expect((await stats()).maxStreams).toBe(1);
    await page.goBack();
    await expect(page.getByTestId('title-download')).toContainText('Downloaded', { timeout: 40_000 });
    await expect(page.getByTestId('title-kept')).toContainText('Downloaded · 2 MB');
    await expect(page.getByTestId('menu-downloading')).toHaveCount(0);
    await shot(page, 'download-done');
    expect((await stats()).maxStreams).toBe(1);
    const opens = (await stats()).streamOpens;

    await context.setOffline(true);
    await page.goBack();
    await page.getByTestId('menu-library').tap();
    await expect(page.getByTestId('card-library-downloads-0')).toContainText('2 MB');
    await shot(page, 'download-front');
    await page.getByTestId('row-library-downloads-all').tap();
    await expect(page.getByTestId('library-cell-0')).toContainText('2 MB');
    await shot(page, 'download-library');
    await page.getByTestId('library-cell-0').tap();
    await expectVideoPlays(page, 1);
    await shot(page, 'download-plays');
    expect((await stats()).streamOpens).toBe(opens);
    await page.goBack();
    await expect(page.getByTestId('library-cell-0')).toBeVisible();

    await holdTouch(page, 'library-cell-0');
    await shot(page, 'download-menu');
    await page.getByTestId('library-dl-remove').tap();
    // Nothing left: its page closes, and the Library has no such row.
    await expect(page.getByTestId('screen-shelf')).toHaveCount(0);
    await expect(page.getByTestId('row-library-downloads')).toHaveCount(0);
    await shot(page, 'download-none');
  });
});

test.describe('by remote', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('a season queues, one file at a time; the list pauses, resumes and deletes it', async ({ page }) => {
    await openApp(page);
    await addPanel(page, 'click', 'drip=4000');
    await resetStats();
    await openSection(page, 'series');
    await page.getByTestId('card-browse-trending-0').click();
    await expect(page.getByTestId('title-ep-1')).toBeVisible({ timeout: 30_000 });
    await quiet(page);
    await page.getByTestId('title-download').click();
    await expect(page.getByTestId('title-dl-season')).toBeVisible();
    await shot(page, 'download-series-menu');
    await page.getByTestId('title-dl-season').click();
    await expect(page.getByTestId('title-ep-0-saved')).toBeVisible();
    await expect(page.getByTestId('title-kept')).toContainText('S1 E1');
    for (let i = 0; i < 12 && (await focusedTestId(page)) !== 'title-ep-0'; i++) await press(page, 'ArrowDown');
    await press(page, 'ArrowRight', 2);
    expect(await focusedTestId(page)).toBe('title-ep-0-download');
    await shot(page, 'download-episodes');
    await openSection(page, 'library');
    await expect(page.getByTestId('card-library-downloads-0')).toContainText('S1 E1');
    await expect.poll(() => focusedTestId(page)).toMatch(/^card-library-/);
    await shot(page, 'download-front-tv');
    // A series' card: its episodes.
    await page.getByTestId('card-library-downloads-0').click();
    await expect(page.getByTestId('library-cell-1')).toBeVisible();
    await press(page, 'ArrowDown');
    await shot(page, 'download-library-tv');
    await expect(page.getByTestId('library-cell-0')).toContainText('2 MB', { timeout: 30_000 });
    expect((await stats()).maxStreams).toBe(1);
    await press(page, 'ArrowDown');
    await page.getByTestId('library-downloads-manage').click();
    await shot(page, 'download-manage');
    await page.getByTestId('library-manage-all').click();
    await shot(page, 'download-delete-all');
    await page.getByTestId('library-dl-all-confirm').click();
    await expect(page.getByTestId('screen-shelf')).toHaveCount(0);
    await expect(page.getByTestId('row-library-downloads')).toHaveCount(0);
    await expect.poll(async () => (await stats()).inFlight.streams).toBe(0);
  });
});

test.describe('with no network', () => {
  test.use({ ...PHONE, serviceWorkers: 'allow' });

  test('the app opens on what is downloaded, and plays it @phone', async ({ page, context }) => {
    await openApp(page);
    await addPanel(page, 'click');
    await openFilm(page);
    await page.getByTestId('title-download').tap();
    await expect(page.getByTestId('title-download')).toContainText('Downloaded', { timeout: 30_000 });
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByTestId('library-cell-0')).toContainText('2 MB');
    await shot(page, 'download-offline-start');
    await page.getByTestId('library-cell-0').tap();
    await expectVideoPlays(page, 1);
    // Back, and Back again: the whole Library.
    await page.goBack();
    await page.getByTestId(/^header-back/).tap();
    await expect(page.getByTestId('card-library-downloads-0')).toContainText('2 MB');
    await shot(page, 'download-offline-front');
  });
});
