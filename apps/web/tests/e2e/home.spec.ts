// Home as a user meets it: rows in the user's order (moved, reset), rows of their own (TMDB filters, pasted TMDB links:
// a list, a person, a collection, a studio; an MDBList link refused on the web), the hero picked per visit (a phone
// swipes through the visit's heroes; a restart picks another), the TV heading of the focused row, Continue watching with
// the title logo and the minutes left, a title taken off Continue watching (a held finger, a held OK), its More info
// (the title page, a series' on the episode's season; a held finger, the Menu key), the billboard's
// skeleton, the launch screen, and a first run's Get started card (taps and keys). Offline against the mocks.
import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import {
  aSeriesWithSeason2,
  focusedTestId,
  getKv,
  holdOk,
  holdTouch,
  mock,
  openApp,
  openSettings,
  press,
  putKv,
  restartWith,
  shot,
} from './helpers';

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;

/** The ids of Home's rows, top to bottom. */
const homeRows = (page: Page): Promise<string[]> =>
  page
    .locator('[data-testid="screen-home"] [data-testid^="row-"]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!.slice(4)));

/** A series of the mock catalog, half watched at S2 E5 (23 min left), with a title logo. */
async function seedContinue(page: Page): Promise<string> {
  const s = await aSeriesWithSeason2();
  const id = `tmdb:tv:${s.id}`;
  await putKv(page, 'app:user', [
    {
      key: `${id}:2:5`,
      at: Date.now(),
      title: {
        id,
        type: 'series',
        tmdb: s.id,
        name: s.name,
        backdrop: `https://image.tmdb.org/t/p/w780${s.backdrop_path}`,
        logo: 'https://image.tmdb.org/t/p/w500/seeded-logo.png',
      },
      season: 2,
      episode: 5,
      position: 600,
      duration: 2000,
    },
  ]);
  return s.name;
}
/** Continue watching with two titles: the series of seedContinue (newest, first) and a film after it. */
async function seedTwo(page: Page): Promise<{ series: string; film: string }> {
  const r = (await (
    await fetch(`${mock()}/tmdb/3/movie/popular?api_key=tmdb-test-key&language=en-US&page=1`)
  ).json()) as {
    results: { id: number; title: string; backdrop_path?: string }[];
  };
  const m = r.results.find((x) => x.backdrop_path)!;
  const series = await seedContinue(page);
  const [episode] = (await getKv<object[]>(page, 'app:user'))!;
  await putKv(page, 'app:user', [
    episode,
    {
      key: `tmdb:movie:${m.id}`,
      at: Date.now() - 60_000,
      title: {
        id: `tmdb:movie:${m.id}`,
        type: 'movie',
        tmdb: m.id,
        name: m.title,
        backdrop: `https://image.tmdb.org/t/p/w780${m.backdrop_path}`,
      },
      position: 1200,
      duration: 6000,
    },
  ]);
  return { series, film: m.title };
}

/** Settings › Home (a phone: its page; a TV: the pane). */
async function openHomeRows(page: Page): Promise<void> {
  await openSettings(page);
  const go = page.getByTestId('settings-go-home');
  if (await go.count()) await go.click();
  else await page.getByTestId('settings-tab-home').click();
  await expect(page.getByTestId('settings-home')).toBeVisible();
}
const rowLine = (page: Page, name: string | RegExp) =>
  page.locator('[data-testid^="home-row-"][role="button"]').filter({ hasText: name });

test.describe('phone', () => {
  test.use(PHONE);

  test('H10. @phone a held Continue watching card: More info, second, opens the series on its season', async ({
    page,
  }) => {
    await openApp(page);
    let name = '';
    await restartWith(page, async () => (name = await seedContinue(page)));
    await holdTouch(page, 'card-home-continue-0');
    const sheet = page.getByTestId('home-actions');
    await expect(sheet).toContainText(name);
    const lines = await sheet
      .locator('[data-testid^="home-"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    expect(lines.filter((x) => x !== 'home-actions' && x !== 'home-actions-panel').slice(0, 2)).toEqual([
      'home-restart',
      'home-details',
    ]);
    await expect(page.getByTestId('home-details')).toContainText('More info');
    await shot(page, 'H10-phone-actions');
    await page.getByTestId('home-details').click();
    await expect(page.getByTestId('title-name')).toContainText(name);
    await expect(page.getByTestId('title-season-2')).toHaveAttribute('aria-selected', 'true');
    await shot(page, 'H10-phone-info');
    await page.goBack();
    await expect(page.getByTestId('card-home-continue-0')).toBeVisible();
  });

  test('H2. @phone a row of filters: preview, add after Continue watching, edit, remove', async ({ page }) => {
    await openApp(page);
    await restartWith(page, () => seedContinue(page));
    await expect(page.getByTestId('card-home-continue-0')).toBeVisible();
    const asked: string[] = [];
    page.on('request', (r) => {
      if (/api\.themoviedb\.org\/3\/discover\/tv\?/.test(r.url())) asked.push(r.url());
    });
    await openHomeRows(page);
    await page.getByTestId('settings-home-add').click();
    await expect(page.getByTestId('settings-row-form')).toBeVisible();
    await expect(page.getByTestId('menu-home')).toHaveCount(0);
    // A preview of popular movies first; nothing can be added before a preview shows titles.
    await expect(page.getByTestId('row-preview')).toBeVisible();
    await page.getByTestId('row-type-series').click();
    await page.getByTestId('row-genre').click();
    await page.getByTestId('choice-35').click();
    await page.getByTestId('row-order').click();
    await page.getByTestId('choice-rated').click();
    await expect(page.getByTestId('row-genre')).toContainText('Commedia');
    await expect(page.getByTestId('row-order')).toContainText('Best rated');
    await expect(page.getByTestId('row-name')).toHaveValue('Commedia');
    await expect
      .poll(() => asked.some((u) => /with_genres=35/.test(u) && /sort_by=vote_average\.desc/.test(u)))
      .toBe(true);
    await expect(page.getByTestId('row-preview')).toBeVisible();
    await expect(page.getByTestId('row-go')).toBeEnabled();
    await shot(page, 'H2-row-form');
    await page.getByTestId('row-go').click();
    await expect(page.getByTestId('settings-home')).toBeVisible();
    // After the own rows: Continue watching, Watchlist, Favourite channels.
    await expect(page.getByTestId('home-row-3')).toContainText('Commedia');
    await expect(page.getByTestId('home-row-3')).toContainText('Yours');
    await page.getByTestId('menu-home').click();
    const rows = await homeRows(page);
    expect(rows[0]).toBe('continue');
    expect(rows[1]).toMatch(/^c-/);
    const own = page.getByTestId(`row-${rows[1]}`);
    await expect(own).toContainText('Commedia');
    await own.scrollIntoViewIfNeeded();
    await expect(page.getByTestId(`card-home-${rows[1]}-0`)).toBeVisible();
    await shot(page, 'H2-home-custom');
    // Edit: the form comes back with its choices; a new name.
    await openHomeRows(page);
    await page.getByTestId('home-row-3').click();
    await page.getByTestId('home-edit').click();
    await expect(page.getByTestId('row-genre')).toContainText('Commedia');
    await expect(page.getByTestId('row-preview')).toBeVisible();
    await page.getByTestId('row-name').fill('Comedies I like');
    await page.getByTestId('row-go').click();
    await expect(page.getByTestId('home-row-3')).toContainText('Comedies I like');
    // Remove asks first.
    await page.getByTestId('home-row-3').click();
    await page.getByTestId('home-remove').click();
    await expect(page.getByTestId('home-remove-dialog')).toContainText('Remove “Comedies I like” from Home?');
    await page.getByTestId('home-remove-confirm').click();
    await expect(page.getByTestId('home-remove-dialog')).toHaveCount(0);
    await expect(rowLine(page, 'Comedies I like')).toHaveCount(0);
    await page.getByTestId('menu-home').click();
    await expect(page.getByTestId('card-home-trending-0')).toBeVisible();
    expect((await homeRows(page)).filter((r) => r.indexOf('c-') === 0)).toEqual([]);
  });
});

test.describe('TV size', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('H9. TV keys: OK held on a Continue watching card removes the title; the focus goes to its neighbour', async ({
    page,
  }) => {
    await openApp(page);
    let names = { series: '', film: '' };
    await restartWith(page, async () => (names = await seedTwo(page)));
    const row = page.getByTestId('row-continue');
    await expect(row).toContainText(names.series);
    await expect(row).toContainText(names.film);
    await press(page, 'ArrowDown', 1, 400);
    expect(await focusedTestId(page)).toBe('card-home-continue-0');
    // A short OK still plays (here: no source yet).
    await press(page, 'Enter');
    await expect(page.getByText('Add a source in Settings to watch.')).toBeVisible();
    await expect(page.getByTestId('home-actions')).toHaveCount(0);
    // Held: the actions, with the focus on Remove. Back closes them and keeps the title.
    await holdOk(page);
    const sheet = page.getByTestId('home-actions');
    await expect(sheet).toContainText(names.series);
    expect(await focusedTestId(page)).toBe('home-dismiss');
    await shot(page, 'H9-tv-actions');
    await press(page, 'Escape');
    await expect(sheet).toHaveCount(0);
    expect(await focusedTestId(page)).toBe('card-home-continue-0');
    await expect(row).toContainText(names.series);
    // Removed: the film takes its place and the focus.
    await holdOk(page);
    await expect(page.getByTestId('home-dismiss')).toBeVisible();
    await press(page, 'Enter');
    await expect(sheet).toHaveCount(0);
    await expect(row).not.toContainText(names.series);
    await expect(row).toContainText(names.film);
    expect(await focusedTestId(page)).toBe('card-home-continue-0');
    await shot(page, 'H9-tv-removed');
    // The last one, a film half watched: Start over is offered too. The row goes, the focus moves to the row below.
    await holdOk(page);
    await expect(page.getByTestId('home-restart')).toBeVisible();
    await press(page, 'Enter');
    await expect(row).toHaveCount(0);
    await expect.poll(() => focusedTestId(page)).toMatch(/^card-home-(?!continue)[\w-]+-0$/);
    // User data is written 1.5 s after a change.
    await page.waitForTimeout(2000);
    await restartWith(page, async () => undefined);
    await expect(page.getByTestId('card-home-trending-0')).toBeVisible();
    await expect(page.getByTestId('row-continue')).toHaveCount(0);
  });

  test('H11. TV keys: the Menu key on a Continue watching card, More info: the title page, Back to the card', async ({
    page,
  }) => {
    await openApp(page);
    let names = { series: '', film: '' };
    await restartWith(page, async () => (names = await seedTwo(page)));
    await press(page, 'ArrowDown', 1, 400);
    await press(page, 'ArrowRight', 1, 300);
    expect(await focusedTestId(page)).toBe('card-home-continue-1');
    await press(page, 'm', 1, 400);
    await expect(page.getByTestId('home-actions')).toContainText(names.film);
    await expect(page.getByTestId('home-details')).toBeVisible();
    for (let i = 0; i < 6 && (await focusedTestId(page)) !== 'home-details'; i++) await press(page, 'ArrowUp', 1, 200);
    expect(await focusedTestId(page)).toBe('home-details');
    await shot(page, 'H11-tv-info-focused');
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('title-name')).toContainText(names.film);
    await shot(page, 'H11-tv-title');
    await press(page, 'Escape', 1, 600);
    await expect.poll(() => focusedTestId(page)).toBe('card-home-continue-1');
  });
});
