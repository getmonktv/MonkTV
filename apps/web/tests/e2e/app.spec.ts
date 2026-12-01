// The app as a user meets it: first run, a title without sources, adding a panel, playing a film and live channels,
// the guide, search, and every section by remote keys (1920×1080) and by clicks on a phone (390×844).
import { expect, test, type Page } from '@playwright/test';
import {
  PASS,
  USER,
  addPanel,
  expectVideoPlays,
  focusedTestId,
  mock,
  openApp,
  press,
  resetStats,
  shot,
  stats,
} from './helpers';

test.use({ viewport: { width: 1920, height: 1080 } });

/** Presses Back until the section menu has the focus (screens step back through their own panes first). */
async function backToMenu(page: Page): Promise<void> {
  for (let i = 0; i < 5; i++) {
    const f = await focusedTestId(page);
    if (f && f.indexOf('menu-') === 0) return;
    await press(page, 'Escape', 1, 250);
  }
  expect(await focusedTestId(page)).toMatch(/^menu-/);
}

const SECTIONS = ['home', 'movies', 'series', 'live', 'guide', 'search', 'settings'] as const;

/** From the menu, moves to `id` with Up/Down and opens it with OK. */
async function openSection(page: Page, id: (typeof SECTIONS)[number]): Promise<void> {
  await backToMenu(page);
  const from = SECTIONS.indexOf(((await focusedTestId(page)) ?? 'menu-home').slice(5) as (typeof SECTIONS)[number]);
  const to = SECTIONS.indexOf(id);
  await press(page, to > from ? 'ArrowDown' : 'ArrowUp', Math.abs(to - from), 200);
  expect(await focusedTestId(page)).toBe(`menu-${id}`);
  await press(page, 'Enter', 1, 400);
}

/** The first title of the mock catalog's trending movies, as TMDB names it. */
async function aMovieName(): Promise<string> {
  const r = (await (
    await fetch(`${mock()}/tmdb/3/trending/movie/week?api_key=tmdb-test-key&language=en-US`)
  ).json()) as { results: { title: string }[] };
  return r.results[0]!.title;
}

test('1. first run lands on Home with rows, no onboarding', async ({ page }) => {
  await openApp(page);
  await expect(page.getByTestId('home-billboard')).toBeVisible();
  await expect(page.getByTestId('home-play')).toBeVisible();
  await expect(page.getByTestId('card-home-trending-0')).toBeVisible();
  await expect(page.getByTestId('row-top10-movie')).toBeVisible();
  await expect(page.getByTestId('screen-settings')).toHaveCount(0);
  // Posters and the backdrop load once the view rests.
  await expect.poll(() => page.locator('img[src*="image.tmdb.org"]').count()).toBeGreaterThan(5);
  await page.waitForTimeout(600);
  await shot(page, '01-home');
});

test('2. a title without sources asks to add one', async ({ page }) => {
  await openApp(page);
  await press(page, 'ArrowRight');
  expect(await focusedTestId(page)).toBe('home-info');
  await press(page, 'Enter', 1, 600);
  await expect(page.getByTestId('screen-title')).toBeVisible();
  await expect(page.getByTestId('title-play')).toBeVisible();
  await page.waitForTimeout(500);
  expect(await focusedTestId(page)).toBe('title-play');
  await press(page, 'Enter', 1, 600);
  await expect(page.getByTestId('title-add-sheet')).toBeVisible();
  await expect(page.getByTestId('title-add-sheet')).toContainText('Add a source to watch');
  await shot(page, '02-title-no-source');
  // Its button leads to Settings with the add form open.
  expect(await focusedTestId(page)).toBe('title-add-go');
  await press(page, 'Enter', 1, 600);
  await expect(page.getByTestId('screen-settings')).toBeVisible();
  await expect(page.getByTestId('settings-add-sheet')).toBeVisible();
  // Back closes the form (the focus goes to Add a source), then steps out of the pane, then returns to the title.
  await press(page, 'Escape', 1, 400);
  await expect(page.getByTestId('settings-add-sheet')).toHaveCount(0);
  await expect.poll(() => focusedTestId(page)).toBe('settings-add');
  await press(page, 'Escape', 1, 400);
  expect(await focusedTestId(page)).toBe('settings-tab-sources');
  await press(page, 'Escape', 1, 600);
  await expect(page.getByTestId('screen-title')).toBeVisible();
});

test('3. Settings: paste the panel link, the source is added and syncs', async ({ page }) => {
  await openApp(page);
  await resetStats();
  await page.getByTestId('menu-settings').click();
  await expect(page.getByTestId('settings-sources')).toContainText('Add a source to watch');
  await page.getByTestId('settings-add').click();
  await expect(page.getByTestId('settings-add-sheet')).toBeVisible();
  await addPanel(page, 'keys');
  await expect(page.getByTestId('src-0')).toContainText('Xtream');
  const s = await stats();
  expect(s.apiByAction.get_live_streams ?? 0).toBeGreaterThan(0);
  expect(s.apiByAction.get_vod_streams ?? 0).toBeGreaterThan(0);
  expect(s.streamOpens).toBe(0);
  await shot(page, '03-settings-source');
});

test('4. the title page lists the mock candidates; Play and a picked candidate both show video', async ({ page }) => {
  await openApp(page);
  await resetStats();
  await addPanel(page);
  // The billboard's title (the first trending one): the mock library has it.
  await page.getByTestId('menu-home').click();
  await page.getByTestId('home-info').click();
  await expect(page.getByTestId('screen-title')).toBeVisible();
  await page.getByTestId('title-sources').click();
  await expect(page.getByTestId('title-sources-sheet')).toBeVisible();
  const candidate = page.locator('[data-testid^="title-src-0-"]').first();
  await expect(candidate).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('title-src-group-0')).toContainText('found');
  await shot(page, '04-sources');
  await candidate.click();
  await expect(page.getByTestId('screen-player')).toBeVisible();
  await expectVideoPlays(page);
  await shot(page, '04-video-candidate');
  // Back to the title, then Play (the play controller walks the sources).
  await press(page, 'Escape', 1, 300);
  if (await page.getByTestId('screen-player').count()) await press(page, 'Escape', 1, 300);
  await expect(page.getByTestId('screen-title')).toBeVisible();
  // Leaving the player closed the stream.
  await expect.poll(async () => (await stats()).inFlight.streams).toBe(0);
  await page.getByTestId('title-play').click();
  await expect(page.getByTestId('screen-player')).toBeVisible();
  await expectVideoPlays(page);
  // Info shows the controls when they are hidden.
  if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity !== '1'))
    await press(page, 'i', 1, 400);
  await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '1');
  await shot(page, '04-video-play');
  expect((await stats()).maxStreams).toBe(1);
});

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
});

test('8. every section by remote keys, Back restores the focus, Back at the root asks before leaving', async ({
  page,
}) => {
  await openApp(page);
  await page.waitForTimeout(600);
  // Home: down into the rows, OK opens a title, Back comes back to the same card.
  await press(page, 'ArrowDown', 2, 300);
  await press(page, 'ArrowRight', 2, 300);
  const card = await focusedTestId(page);
  expect(card).toMatch(/^card-home-/);
  await page.waitForTimeout(600);
  await shot(page, '08-home-rows');
  await press(page, 'Enter', 1, 800);
  await expect(page.getByTestId('screen-title')).toBeVisible();
  await press(page, 'Escape', 1, 800);
  await expect(page.getByTestId('screen-home')).toBeVisible();
  await expect.poll(() => focusedTestId(page)).toBe(card);

  // Movies: the grid, a poster, Back to the same poster.
  await openSection(page, 'movies');
  await expect(page.getByTestId('screen-browse')).toBeVisible();
  await expect(page.getByTestId('browse-cell-0')).toBeVisible();
  await expect.poll(() => focusedTestId(page)).toBe('browse-cell-0');
  await press(page, 'ArrowRight', 2, 250);
  await press(page, 'ArrowDown', 1, 400);
  const poster = await focusedTestId(page);
  expect(poster).toMatch(/^browse-cell-\d+$/);
  await shot(page, '08-movies');
  await press(page, 'Enter', 1, 800);
  await expect(page.getByTestId('screen-title')).toBeVisible();
  await press(page, 'Escape', 1, 800);
  await expect(page.getByTestId('screen-browse')).toBeVisible();
  await expect.poll(() => focusedTestId(page)).toBe(poster);
  // Left reaches the lists; another list after a rest.
  await press(page, 'ArrowLeft', 3, 250);
  expect(await focusedTestId(page)).toMatch(/^browse-list-\d+$/);
  await press(page, 'ArrowDown', 1, 600);

  await openSection(page, 'series');
  await expect(page.getByTestId('screen-browse')).toBeVisible();
  await expect(page.getByTestId('browse-cell-0')).toBeVisible();
  await shot(page, '08-series');

  await openSection(page, 'live');
  await expect(page.getByTestId('screen-live')).toBeVisible();
  await expect(page.getByTestId('live-add')).toBeVisible();
  await shot(page, '08-live-empty');

  await openSection(page, 'guide');
  await expect(page.getByTestId('screen-guide')).toBeVisible();

  await openSection(page, 'search');
  await expect(page.getByTestId('screen-search')).toBeVisible();
  await shot(page, '08-search');

  await openSection(page, 'settings');
  await expect(page.getByTestId('screen-settings')).toBeVisible();
  await page.waitForTimeout(400);
  // Tabs: Down moves through the sections, Right enters the pane.
  await press(page, 'ArrowDown', 2, 400);
  await expect(page.getByTestId('settings-playback')).toBeVisible();
  expect(await focusedTestId(page)).toBe('settings-tab-playback');
  await press(page, 'ArrowRight', 1, 300);
  expect(await focusedTestId(page)).toBe('settings-audio');
  await press(page, 'Enter', 1, 400);
  await expect(page.getByTestId('settings-choice')).toBeVisible();
  await shot(page, '08-settings-choice');
  await press(page, 'Escape', 1, 400);
  await expect(page.getByTestId('settings-choice')).toHaveCount(0);
  expect(await focusedTestId(page)).toBe('settings-audio');
  await press(page, 'Escape', 1, 300);
  expect(await focusedTestId(page)).toBe('settings-tab-playback');

  await openSection(page, 'home');
  await expect(page.getByTestId('screen-home')).toBeVisible();
  await backToMenu(page);
  await press(page, 'Escape', 1, 300);
  await expect(page.getByTestId('exit-prompt')).toBeVisible();
  await shot(page, '08-exit-prompt');
  // Any other key keeps the app.
  await press(page, 'ArrowRight', 1, 300);
  await expect(page.getByTestId('exit-prompt')).toHaveCount(0);
});

/** Adds the mock panel with toggles (a full account, a slow release) by clicks. */
async function addPanelWith(page: Page, toggles: string): Promise<void> {
  const link = `${mock()}/x/${encodeURIComponent(toggles)}/get.php?username=${USER}&password=${encodeURIComponent(PASS)}&type=m3u_plus&output=ts`;
  await page.getByTestId('menu-settings').click();
  await page.getByTestId('settings-add').click();
  await page.getByTestId('add-url').fill(link);
  await page.getByTestId('add-go').click();
  await expect(page.getByTestId('src-0')).toContainText(/Updated/, { timeout: 60_000 });
}

test('10. a click leaves the remote in charge: arrows and OK work after it, no browser focus ring', async ({
  page,
}) => {
  await openApp(page);
  await resetStats();
  await addPanel(page);
  await page.getByTestId('menu-live').click();
  await expect(page.locator('[data-testid^="live-row-"]').first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(800);
  // The clicked tab keeps no DOM focus: the browser draws nothing, and Enter goes to the row with the saffron ring.
  expect(await page.evaluate(() => document.activeElement === document.body || document.activeElement === null)).toBe(
    true,
  );
  await press(page, 'ArrowDown', 1, 300);
  await press(page, 'ArrowUp', 1, 300);
  expect(await focusedTestId(page)).toMatch(/^live-row-/);
  await press(page, 'Enter', 1, 300);
  await expectVideoPlays(page, 1);
  expect((await stats()).streamOpens).toBe(1);
  await shot(page, '10-click-then-keys');
});

test('11. a full account: a refused CH+ is shown on Live, and CH+ then leaving opens nothing behind Home', async ({
  page,
}) => {
  await openApp(page);
  await resetStats();
  await addPanelWith(page, 'maxcons=1;maxconn=1;tslag=4000');
  await page.getByTestId('menu-live').click();
  await expect(page.locator('[data-testid^="live-row-"]').first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(800);
  await press(page, 'Enter', 1, 300);
  await expectVideoPlays(page, 1);
  // The panel still counts the first stream: the next one is refused, and the user reads it where they look.
  await press(page, 'PageUp', 1, 100);
  await expect(page.getByTestId('live-failure')).toBeVisible({ timeout: 15_000 });
  await shot(page, '11-live-refused');
  expect((await stats()).maxStreams).toBe(1);
  // Once the panel forgot it: CH+ and leave at once. The pending zap dies with the screen.
  await page.waitForTimeout(5000);
  await resetStats();
  await press(page, 'PageUp', 1, 0);
  await page.getByTestId('menu-home').click();
  await page.waitForTimeout(3000);
  await expect(page.getByTestId('screen-home')).toBeVisible();
  const s = await stats();
  expect(s.streamOpens).toBe(0);
  expect(s.inFlight.streams).toBe(0);
});

test('12. hidden closes the stream and nothing opens while hidden', async ({ page }) => {
  await openApp(page);
  await addPanel(page);
  await page.getByTestId('menu-live').click();
  await expect(page.locator('[data-testid^="live-row-"]').first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(800);
  await press(page, 'Enter', 1, 300);
  await expectVideoPlays(page, 1);
  await resetStats();
  const setHidden = (hidden: boolean) =>
    page.evaluate((h) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await setHidden(true);
  await expect.poll(async () => (await stats()).inFlight.streams, { timeout: 10_000 }).toBe(0);
  await press(page, 'PageUp', 1, 100);
  await page.waitForTimeout(2000);
  expect((await stats()).streamOpens).toBe(0);
  await setHidden(false);
  await page.waitForTimeout(2000);
  expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('9. every section by taps at 390×844, add a source, play', async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId('tabs')).toBeVisible();
    await page.waitForTimeout(800);
    await shot(page, '09-phone-home');
    // A title without a source, from a card.
    await page.getByTestId('card-home-trending-1').click();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await page.waitForTimeout(500);
    await shot(page, '09-phone-title');
    await page.getByTestId('title-play').click();
    await expect(page.getByTestId('title-add-sheet')).toBeVisible();
    // The sheet ends above the tabs.
    const sheet = await page.getByTestId('title-add-go').boundingBox();
    const tabs = await page.getByTestId('tabs').boundingBox();
    expect(sheet!.y + sheet!.height).toBeLessThanOrEqual(tabs!.y);
    await shot(page, '09-phone-add-sheet');
    await page.getByTestId('title-add-go').click();
    await expect(page.getByTestId('settings-add-sheet')).toBeVisible();
    // Settings pushed over the title: its tab is the active one.
    await expect(page.getByTestId('menu-settings')).toHaveAttribute('aria-selected', 'true');
    await addPanel(page, 'keys');
    await shot(page, '09-phone-settings');

    for (const id of ['movies', 'series', 'live', 'search'] as const) {
      await page.getByTestId(`menu-${id}`).click();
      await expect(page.getByTestId(`screen-${id === 'movies' || id === 'series' ? 'browse' : id}`)).toBeVisible();
      if (id === 'live')
        await expect(page.locator('[data-testid^="live-row-"]').first()).toBeVisible({ timeout: 30_000 });
      if (id === 'movies') await expect(page.getByTestId('browse-cell-0')).toBeVisible();
      await page.waitForTimeout(700);
      await shot(page, `09-phone-${id}`);
    }

    // Phones have six tabs: the Guide opens from Live, which stays the active tab.
    await page.getByTestId('menu-live').click();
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

    // A film: the title's sources, a candidate, video.
    await page.getByTestId('menu-home').click();
    await page.getByTestId('home-info').click();
    await page.getByTestId('title-sources').click();
    const candidate = page.locator('[data-testid^="title-src-0-"]').first();
    await expect(candidate).toBeVisible({ timeout: 30_000 });
    await shot(page, '09-phone-sources');
    await candidate.click();
    await expectVideoPlays(page);
    await shot(page, '09-phone-video');
    expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
  });
});
