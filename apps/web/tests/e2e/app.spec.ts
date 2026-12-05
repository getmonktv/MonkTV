// The app as a user meets it: first run, a title without sources, adding a panel, playing a film, every section by
// remote keys (1920×1080) and by clicks on a phone (390×844), and an account whose streams are all in use. Live, the
// Guide and Search have their own file (live.spec.ts).
import { expect, test } from '@playwright/test';
import {
  addPanel,
  backToMenu,
  expectVideoPlays,
  focusedTestId,
  holdStream,
  openApp,
  openSection,
  openSettings,
  panelLink,
  press,
  resetStats,
  settle,
  shot,
  stats,
  waitSynced,
} from './helpers';

test.use({ viewport: { width: 1920, height: 1080 } });

test('1. first run lands on Home with rows, no onboarding @smoke', async ({ page }) => {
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
  await expect(page.getByTestId('title-add-sheet')).toContainText('No sources yet');
  await shot(page, '02-title-no-source');
  // Its button opens the kind chooser, a page of its own: no menu, the focus on the first kind.
  expect(await focusedTestId(page)).toBe('title-add-go');
  await press(page, 'Enter', 1, 600);
  await expect(page.getByTestId('settings-chooser')).toBeVisible();
  await expect(page.getByTestId('menu-home')).toHaveCount(0);
  await expect.poll(() => focusedTestId(page)).toBe('add-kind-link');
  await shot(page, '02-add-chooser');
  await press(page, 'ArrowDown', 1, 300);
  expect(await focusedTestId(page)).toBe('add-kind-xtream');
  // OK opens that kind's form, with every field at once.
  await press(page, 'Enter', 1, 600);
  await expect(page.getByTestId('settings-form')).toBeVisible();
  await expect(page.getByTestId('settings-form')).toContainText('Xtream panel');
  await expect(page.getByTestId('add-user')).toBeVisible();
  await expect(page.getByTestId('add-pass')).toBeVisible();
  await shot(page, '02-add-form');
  // Not a TV: the keyboard is on the link at once. Back closes the keyboard, one more goes back to the chooser (on the
  // same kind), one more to the title.
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('add-url');
  await press(page, 'Escape', 1, 300);
  expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null)).toBe(null);
  await expect(page.getByTestId('settings-form')).toBeVisible();
  await press(page, 'Escape', 1, 600);
  await expect(page.getByTestId('settings-form')).toHaveCount(0);
  await expect(page.getByTestId('settings-chooser')).toBeVisible();
  await expect.poll(() => focusedTestId(page)).toBe('add-kind-xtream');
  await press(page, 'Escape', 1, 600);
  await expect(page.getByTestId('settings-chooser')).toHaveCount(0);
  await expect(page.getByTestId('screen-title')).toBeVisible();
});

test('3. Settings: the panel link as an M3U playlist, the source is added and syncs @smoke', async ({ page }) => {
  await openApp(page);
  await resetStats();
  await openSettings(page);
  await expect(page.getByTestId('settings-sources')).toContainText('Nothing to play from yet');
  await page.getByTestId('settings-add').click();
  await expect(page.getByTestId('settings-chooser')).toBeVisible();
  await addPanel(page, 'keys');
  await expect(page.getByTestId('settings-chooser')).toHaveCount(0);
  await expect(page.getByTestId('src-0')).toContainText('Xtream');
  const s = await stats();
  expect(s.apiByAction.get_live_streams ?? 0).toBeGreaterThan(0);
  expect(s.apiByAction.get_vod_streams ?? 0).toBeGreaterThan(0);
  expect(s.streamOpens).toBe(0);
  await shot(page, '03-settings-source');
});

test('4. the title page lists the mock candidates; Play and a picked candidate both show video @smoke', async ({ page }) => {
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

test('8. every section by remote keys, Back restores the focus, Back at the root asks before leaving @smoke', async ({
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

  await openSection(page, 'tv');
  await expect(page.getByTestId('screen-tv')).toBeVisible();
  await expect(page.getByTestId('live-add')).toBeVisible();
  await shot(page, '08-tv-empty');

  await openSection(page, 'search');
  await expect(page.getByTestId('screen-search')).toBeVisible();
  await shot(page, '08-search');

  await openSection(page, 'settings');
  await expect(page.getByTestId('screen-settings')).toBeVisible();
  await page.waitForTimeout(400);
  // Tabs: Down moves through the categories (Sources, Home, Playback, Languages…), Right enters the pane.
  await press(page, 'ArrowDown', 3, 400);
  await expect(page.getByTestId('settings-languages')).toBeVisible();
  expect(await focusedTestId(page)).toBe('settings-tab-languages');
  await press(page, 'ArrowRight', 1, 300);
  expect(await focusedTestId(page)).toBe('settings-lang-auto');
  await press(page, 'ArrowDown', 3, 250);
  expect(await focusedTestId(page)).toBe('settings-audio');
  await press(page, 'Enter', 1, 400);
  await expect(page.getByTestId('settings-choice')).toBeVisible();
  await shot(page, '08-settings-choice');
  await press(page, 'Escape', 1, 400);
  await expect(page.getByTestId('settings-choice')).toHaveCount(0);
  expect(await focusedTestId(page)).toBe('settings-audio');
  await press(page, 'Escape', 1, 300);
  expect(await focusedTestId(page)).toBe('settings-tab-languages');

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

test('10. a click leaves the remote in charge: arrows and OK work after it, no browser focus ring', async ({
  page,
}) => {
  await openApp(page);
  await resetStats();
  await addPanel(page);
  await page.getByTestId('menu-tv').click();
  await expect(page.getByTestId('tv-row-0')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(800);
  // TV opens on its drawer: Right goes to the channels.
  await press(page, 'ArrowRight', 1, 400);
  // The clicked tab keeps no DOM focus: the browser draws nothing, and Enter goes to the row with the accent ring.
  expect(await page.evaluate(() => document.activeElement === document.body || document.activeElement === null)).toBe(
    true,
  );
  await press(page, 'ArrowDown', 1, 300);
  await press(page, 'ArrowUp', 1, 300);
  expect(await focusedTestId(page)).toMatch(/^tv-ch-/);
  await press(page, 'Enter', 1, 300);
  await expectVideoPlays(page, 1);
  expect((await stats()).streamOpens).toBe(1);
  await shot(page, '10-click-then-keys');
});

const FULL = 'maxcons=1;maxconn=1;tslag=4000';
/** The calls to player_api without an action: the account checks (and the sync's first login). */
const checks = async (): Promise<number> => (await stats()).apiByAction.auth ?? 0;

test('11a-e, 11h. an account that looks full: the dialog asks, every answer is one open at most @smoke', async ({ page }) => {
  await openApp(page);
  await resetStats();
  await addPanel(page, 'click', FULL);
  await page.getByTestId('menu-tv').click();
  await expect(page.getByTestId('tv-row-0')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(800);
  // TV opens on its drawer: Right goes to the channels.
  await press(page, 'ArrowRight', 1, 400);
  await press(page, 'Enter', 1, 300);
  await expectVideoPlays(page, 1);
  expect((await stats()).streamOpens).toBe(1);

  await test.step('11a: CH+ right after our own stream: the panel still counts it, the dialog asks', async () => {
    await press(page, 'PageUp', 1, 100);
    await expect(page.getByTestId('inuse-dialog')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('inuse-dialog')).toContainText('1 of 1');
    await expect(page.getByTestId('inuse-dialog')).toContainText('probably the one you just left');
    await expect.poll(() => focusedTestId(page)).toBe('inuse-open');
    expect((await stats()).streamOpens).toBe(1);
    await shot(page, '11a-inuse-dialog');
  });

  await test.step('11b: Open anyway, the panel refuses: shown, never retried', async () => {
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('inuse-dialog')).toHaveCount(0);
    await expect(page.getByTestId('live-failure')).toContainText('may be in use', { timeout: 15_000 });
    expect((await stats()).stream458).toBe(1);
    const opens = (await stats()).streamOpens;
    await page.waitForTimeout(5000);
    const s = await stats();
    expect(s.streamOpens).toBe(opens);
    expect(s.stream458).toBe(1);
  });

  // Another device holds the only stream now, whatever the panel's lag.
  const other = await holdStream();
  await test.step('11c: Cancel (Back): nothing opens, Live says the account is in use', async () => {
    const opens = (await stats()).streamOpens;
    const before = await checks();
    await press(page, 'PageUp', 1, 100);
    await expect(page.getByTestId('inuse-dialog')).toBeVisible({ timeout: 15_000 });
    await press(page, 'Escape', 1, 300);
    await expect(page.getByTestId('inuse-dialog')).toHaveCount(0);
    await expect(page.getByTestId('live-failure')).toContainText('Nothing was opened');
    expect((await stats()).streamOpens).toBe(opens);
    expect((await checks()) - before).toBe(1);
  });

  await test.step('11d: Retry once the account is free: it plays', async () => {
    await press(page, 'PageUp', 1, 100);
    await expect(page.getByTestId('inuse-dialog')).toBeVisible({ timeout: 15_000 });
    other.release();
    // The test only: the panel forgets the other stream after its lag.
    await page.waitForTimeout(4500);
    await page.getByTestId('inuse-retry').click();
    await expect(page.getByTestId('inuse-dialog')).toHaveCount(0);
    await expectVideoPlays(page, 1);
    expect((await stats()).maxStreams).toBe(1);
  });

  await test.step('11e: CH± through the dialog never zaps twice; the arrows stay inside it', async () => {
    // Our own stream just closed: the panel counts it for 4 s more.
    await press(page, 'PageUp', 1, 100);
    await expect(page.getByTestId('inuse-dialog')).toBeVisible({ timeout: 15_000 });
    const opens = (await stats()).streamOpens;
    await press(page, 'ArrowUp', 1, 200);
    await press(page, 'ArrowDown', 1, 200);
    expect(await focusedTestId(page)).toMatch(/^inuse-/);
    await expect(page.getByTestId('inuse-dialog')).toBeVisible();
    // CH+ answers for the dialog: it goes, and comes back for the next channel (still counted).
    await press(page, 'PageUp', 1, 0);
    await expect(page.getByTestId('inuse-dialog')).toHaveCount(0, { timeout: 2000 });
    await expect(page.getByTestId('inuse-dialog')).toBeVisible({ timeout: 15_000 });
    expect((await stats()).streamOpens).toBe(opens);
  });

  await test.step('11h: hidden while asking opens nothing; then Back and leaving close everything', async () => {
    const opens = (await stats()).streamOpens;
    const setHidden = (hidden: boolean) =>
      page.evaluate((h) => {
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => (h ? 'hidden' : 'visible'),
        });
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
        document.dispatchEvent(new Event('visibilitychange'));
      }, hidden);
    await setHidden(true);
    await page.waitForTimeout(1000);
    await setHidden(false);
    await expect(page.getByTestId('inuse-dialog')).toBeVisible();
    // The dialog covers the menu: a tap on a tab lands on the dialog's scrim while it asks.
    const tab = (await page.getByTestId('menu-home').boundingBox())!;
    expect(
      await page.evaluate(
        ([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('[data-testid="inuse-dialog"]'),
        [tab.x + tab.width / 2, tab.y + tab.height / 2],
      ),
    ).toBe(true);
    await press(page, 'Escape', 1, 300);
    await expect(page.getByTestId('inuse-dialog')).toHaveCount(0);
    await page.getByTestId('menu-home').click();
    await expect(page.getByTestId('screen-home')).toBeVisible();
    await page.waitForTimeout(1500);
    const s = await stats();
    expect(s.streamOpens).toBe(opens);
    expect(s.inFlight.streams).toBe(0);
    expect(s.maxStreams).toBeLessThanOrEqual(1);
  });
});

test('11g. a title on an account someone else uses: the dialog says so; Cancel shows the error with Try again', async ({
  page,
}) => {
  await openApp(page);
  await addPanel(page, 'click', FULL);
  await resetStats();
  const other = await holdStream();
  try {
    // By keys, like a remote: Home's Info, then Play.
    await page.getByTestId('menu-home').click();
    await expect(page.getByTestId('home-play')).toBeVisible();
    await page.waitForTimeout(700);
    await press(page, 'ArrowRight');
    expect(await focusedTestId(page)).toBe('home-info');
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe('title-play');
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('inuse-dialog')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('inuse-dialog')).toContainText('someone may be watching on another device');
    await expect.poll(() => focusedTestId(page)).toBe('inuse-retry');
    expect((await stats()).streamOpens).toBe(1);
    await shot(page, '11g-inuse-title');
    await press(page, 'Escape', 1, 300);
    await expect(page.getByTestId('inuse-dialog')).toHaveCount(0);
    await expect(page.getByTestId('screen-player')).toContainText('Your account is in use');
    await expect.poll(() => focusedTestId(page)).toBe('player-retry');
    expect((await stats()).streamOpens).toBe(1);
  } finally {
    other.release();
  }
});

test('12. hidden closes the stream and nothing opens while hidden @smoke', async ({ page }) => {
  await openApp(page);
  await addPanel(page);
  await page.getByTestId('menu-tv').click();
  await expect(page.getByTestId('tv-row-0')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(800);
  // TV opens on its drawer: Right goes to the channels.
  await press(page, 'ArrowRight', 1, 400);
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

  test('9. @phone every section by taps at 390×844, add a source, play @smoke', async ({ page }) => {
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
    await settle(page);
    // The sheet covers the tabs: a tap there lands on the sheet's scrim, not on a tab.
    const tabs = (await page.getByTestId('tabs').boundingBox())!;
    expect(
      await page.evaluate(
        ([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('[data-testid="title-add-sheet"]'),
        [tabs.x + tabs.width / 2, tabs.y + tabs.height / 2],
      ),
    ).toBe(true);
    const go = (await page.getByTestId('title-add-go').boundingBox())!;
    expect(go.y + go.height).toBeLessThanOrEqual(844);
    await shot(page, '09-phone-add-sheet');
    await page.getByTestId('title-add-go').click();
    // The chooser and the form are pages of their own, over the title: no tabs.
    await expect(page.getByTestId('settings-chooser')).toBeVisible();
    await expect(page.getByTestId('menu-home')).toHaveCount(0);
    await page.getByTestId('add-kind-link').click();
    await expect(page.getByTestId('settings-form')).toBeVisible();
    await expect(page.getByTestId('menu-home')).toHaveCount(0);
    await page.getByTestId('add-url').fill(panelLink());
    await shot(page, '09-phone-form');
    await page.getByTestId('add-go').click();
    // Added: back on the title (the chooser went with the form).
    await expect(page.getByTestId('screen-title')).toBeVisible({ timeout: 30_000 });
    await waitSynced(page);
    await shot(page, '09-phone-settings');

    for (const id of ['movies', 'series', 'search'] as const) {
      await page.getByTestId(`menu-${id}`).click();
      await expect(page.getByTestId(`screen-${id === 'search' ? id : 'browse'}`)).toBeVisible();
      if (id === 'movies') await expect(page.getByTestId('browse-cell-0')).toBeVisible();
      await page.waitForTimeout(700);
      await shot(page, `09-phone-${id}`);
    }

    // A film: the title's sources, a candidate, video.
    await page.getByTestId('menu-home').click();
    await page.getByTestId('home-info').click();
    await page.getByTestId('title-sources').click();
    const candidate = page.locator('[data-testid^="title-src-0-"]').first();
    await expect(candidate).toBeVisible({ timeout: 30_000 });
    await shot(page, '09-phone-sources');
    // WebKit's <video> takes two connections for a progressive file (engine.ts overlapsRanges): Safari on the web
    // says so instead of playing the film. The native iPhone app plays it with mpv.
    if (test.info().project.name === 'webkit-iphone') {
      await expect(candidate).toContainText('This device cannot play MP4 files');
      return;
    }
    await candidate.click();
    await expectVideoPlays(page);
    await shot(page, '09-phone-video');
    expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
  });

  test('11p. @phone a second channel within seconds: the dialog is over everything, its buttons fit', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page, 'click', FULL);
    await resetStats();
    await page.getByTestId('menu-tv').click();
    await page.getByTestId('tv-tile-all').click();
    const rows = page.locator('[data-testid^="tv-list-"]');
    await expect(rows.first()).toBeVisible({ timeout: 30_000 });
    // A tap plays in the preview above the channels, not full screen.
    await rows.nth(0).click();
    await expect(page.getByTestId('tv-mini')).toBeVisible();
    await expectVideoPlays(page, 1);
    await expect(page.getByTestId('screen-player')).toHaveCount(0);
    await rows.nth(1).click();
    await expect(page.getByTestId('inuse-dialog')).toBeVisible({ timeout: 15_000 });
    await settle(page);
    const boxes = await Promise.all(
      ['inuse-retry', 'inuse-open', 'inuse-cancel'].map(async (id) => (await page.getByTestId(id).boundingBox())!),
    );
    for (const b of boxes) {
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(390);
      expect(b.y + b.height).toBeLessThanOrEqual(844);
      expect(b.height).toBeGreaterThanOrEqual(44);
    }
    // Stacked, full width.
    expect(boxes[1]!.y).toBeGreaterThan(boxes[0]!.y + boxes[0]!.height - 1);
    expect(boxes[2]!.y).toBeGreaterThan(boxes[1]!.y + boxes[1]!.height - 1);
    // Over the video and the tabs: the preview's and the Home tab's points belong to the dialog's layer.
    const video = (await page.getByTestId('tv-mini').boundingBox())!;
    const tab = (await page.getByTestId('menu-home').boundingBox())!;
    for (const [x, y] of [
      [video.x + video.width / 2, video.y + video.height / 2],
      [tab.x + tab.width / 2, tab.y + tab.height / 2],
    ])
      expect(
        await page.evaluate(
          ([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('[data-testid="inuse-dialog"]'),
          [x, y],
        ),
      ).toBe(true);
    expect((await stats()).streamOpens).toBe(1);
    await shot(page, '11p-inuse-phone');
    await page.getByTestId('inuse-open').click();
    await expect(page.getByTestId('live-failure')).toContainText('may be in use', { timeout: 15_000 });
    await expect(page.getByTestId('screen-player')).toHaveCount(0);
    expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
  });
});
