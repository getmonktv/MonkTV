// The app as a user meets it: a title without sources, adding a panel, playing a film, every section by
// remote keys (1920×1080) and by clicks on a phone (390×844), and an account whose streams are all in use. Live, the
// Guide and Search have their own file (live.spec.ts).
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
  addPanel,
  backToMenu,
  expectVideoPlays,
  focusedTestId,
  holdStream,
  offline,
  openApp,
  openSection,
  openSettings,
  panelLink,
  pictureQuality,
  press,
  quiet,
  resetStats,
  settle,
  shot,
  stats,
  putKv,
  SEEN_HINTS,
  SET_UP,
  waitSynced,
} from './helpers';

test.use({ viewport: { width: 1920, height: 1080 } });

/** Opens the app with its script held until `release()`: the launch screen as the first frame shows it. */
async function launchHeld(page: Page): Promise<() => void> {
  await offline(page);
  await page.goto('/icon.png');
  await putKv(page, 'app:profiles', SET_UP);
  await putKv(page, 'app:settings', SEEN_HINTS);
  let release = (): void => undefined;
  const gate = new Promise<void>((r) => (release = r));
  await page.route(/\/assets\/index-[^/]+\.js$/, async (r) => {
    await gate;
    await r.fallback();
  });
  await page.goto('/', { waitUntil: 'commit' });
  await expect(page.locator('#splash .mark')).toBeVisible();
  return release;
}
const opacity = (page: Page, sel: string): Promise<number> =>
  page.locator(`#splash ${sel}`).evaluate((e) => Number(getComputedStyle(e).opacity));

test('1. launch: the icon’s drawing off, eyes closed; ready, he lights up, the Play is stamped, he wakes, the splash fades', async ({
  page,
}) => {
  const release = await launchHeld(page);
  // Off: the ink at .4, the Play Stone, the lids closed.
  expect(await opacity(page, '.lit')).toBeCloseTo(0.4);
  expect(await opacity(page, '.stone')).toBe(1);
  expect(await opacity(page, '.seal')).toBe(0);
  expect(await opacity(page, '.lids')).toBe(1);
  expect(await opacity(page, '.eyes')).toBe(0);
  await shot(page, 'launch-0-off', false);
  // Each frame of the sequence: its animations held at that time (the splash kept until they are let go).
  await page.evaluate(() => {
    const s = document.getElementById('splash')!;
    const w = window as unknown as { __remove: () => void; __gone: boolean };
    w.__remove = s.remove.bind(s);
    s.remove = () => void (w.__gone = true);
    // getAnimations() brings the style up to date first: the sequence's animations exist, held at 0.
    new MutationObserver(() => {
      for (const a of document.getAnimations())
        if ((a.effect as KeyframeEffect | null)?.target?.closest('#splash')) a.pause();
    }).observe(s, { attributes: true });
  });
  release();
  await expect(page.locator('#splash.awake')).toBeAttached();
  const held = (t: number): Promise<void> =>
    page.evaluate((t) => {
      for (const a of document.getAnimations())
        if ((a.effect as KeyframeEffect | null)?.target?.closest('#splash')) a.currentTime = t;
    }, t);
  for (const t of [100, 200, 300, 420, 520]) {
    await held(t);
    await shot(page, `launch-${t}`, false);
  }
  await held(200);
  expect(await opacity(page, '.lit')).toBe(1);
  await held(420);
  expect(await opacity(page, '.seal')).toBe(1);
  expect(await opacity(page, '.eyes')).toBe(1);
  expect(await opacity(page, '.lids')).toBe(0);
  expect(await opacity(page, '')).toBe(1);
  await held(620);
  expect(await opacity(page, '')).toBe(0);
  await page.evaluate(() => (window as unknown as { __remove: () => void }).__remove());
  await expect(page.getByTestId('home-play')).toBeVisible();
});

test('1b. launch under reduced motion: a cut from off to Awake, then the fade into Home', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const release = await launchHeld(page);
  expect(await opacity(page, '.lit')).toBeCloseTo(0.4);
  // The splash is kept until checked: its 200 ms fade can end before a busy test reads it.
  await page.evaluate(() => {
    const s = document.getElementById('splash')!;
    const w = window as unknown as { __remove: () => void; __gone: boolean };
    w.__remove = s.remove.bind(s);
    s.remove = () => void (w.__gone = true);
  });
  release();
  await expect(page.locator('#splash.awake')).toBeAttached();
  expect(await opacity(page, '.eyes')).toBe(1);
  expect(await opacity(page, '.lit')).toBe(1);
  // The app removes it once the fade ended.
  await page.waitForFunction(() => (window as unknown as { __gone: boolean }).__gone, undefined, { timeout: 5000 });
  await page.evaluate(() => (window as unknown as { __remove: () => void }).__remove());
  await expect(page.getByTestId('home-play')).toBeVisible();
});

test('2. a title without sources asks to add one', async ({ page }) => {
  await openApp(page);
  await press(page, 'ArrowRight');
  expect(await focusedTestId(page)).toBe('home-info');
  await press(page, 'Enter', 1, 600);
  await expect(page.getByTestId('screen-title')).toBeVisible();
  await expect(page.getByTestId('title-play')).toBeVisible();
  await expect.poll(() => focusedTestId(page)).toBe('title-play');
  // Trailer: full screen over the page; Back closes it and the focus is still on it.
  await press(page, 'ArrowRight', 2);
  expect(await focusedTestId(page)).toBe('title-trailer');
  await press(page, 'Enter', 1, 300);
  await expect(page.getByTestId('title-trailer-full')).toBeVisible();
  await press(page, 'Escape', 1, 300);
  await expect(page.getByTestId('title-trailer-full')).toHaveCount(0);
  expect(await focusedTestId(page)).toBe('title-trailer');
  await press(page, 'ArrowLeft', 2);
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

test('3. Settings: the panel link as an M3U playlist, the source is added and syncs', async ({ page }) => {
  await openApp(page);
  await resetStats();
  await openSettings(page);
  await expect(page.getByTestId('settings-sources')).toContainText('No sources yet');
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
  // The quality is the picture's own.
  await expect(page.getByTestId('player-tags')).toContainText(await pictureQuality(page));
  await shot(page, '04-video-play');
  expect((await stats()).maxStreams).toBe(1);
});

test('8. every section by remote keys, Back restores the focus, Back at the root asks before leaving', async ({
  page,
}) => {
  await openApp(page);
  // Home: down into the rows, OK opens a title, Back comes back to the same card.
  await press(page, 'ArrowDown', 2, 300);
  await press(page, 'ArrowRight', 2, 300);
  const card = await focusedTestId(page);
  expect(card).toMatch(/^card-home-/);
  // Posters and the backdrop load once the view rests.
  await expect.poll(() => page.locator('img[src*="image.tmdb.org"]').count()).toBeGreaterThan(5);
  await shot(page, '08-home-rows');
  await press(page, 'Enter', 1, 800);
  await expect(page.getByTestId('screen-title')).toBeVisible();
  await press(page, 'Escape', 1, 800);
  await expect(page.getByTestId('screen-home')).toBeVisible();
  await expect.poll(() => focusedTestId(page)).toBe(card);

  // Movies: the featured title, then rows; a poster, Back to the same poster.
  await openSection(page, 'movies');
  await expect(page.getByTestId('screen-browse')).toBeVisible();
  // A featured title still to come has no Play: More info alone.
  await expect.poll(() => focusedTestId(page)).toMatch(/^browse-(play|info)$/);
  await press(page, 'ArrowDown', 2, 400);
  await press(page, 'ArrowRight', 2, 250);
  const poster = await focusedTestId(page);
  expect(poster).toBe('card-browse-popular-2');
  await shot(page, '08-movies');
  await press(page, 'Enter', 1, 800);
  await expect(page.getByTestId('screen-title')).toBeVisible();
  await press(page, 'Escape', 1, 800);
  await expect(page.getByTestId('screen-browse')).toBeVisible();
  await expect.poll(() => focusedTestId(page)).toBe(poster);

  await openSection(page, 'series');
  await expect(page.getByTestId('screen-browse')).toBeVisible();
  await expect(page.getByTestId('card-browse-trending-0')).toBeVisible();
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
  await expect.poll(() => focusedTestId(page)).toBe('settings-tab-sources');
  // Tabs: Down moves through the categories (Sources, Playback, Audio and subtitles…), Right enters the pane.
  await press(page, 'ArrowDown', 2, 400);
  await expect(page.getByTestId('settings-tracks')).toBeVisible();
  expect(await focusedTestId(page)).toBe('settings-tab-tracks');
  await press(page, 'ArrowRight', 1, 300);
  expect(await focusedTestId(page)).toBe('settings-audio');
  await press(page, 'Enter', 1, 400);
  await expect(page.getByTestId('settings-choice')).toBeVisible();
  await shot(page, '08-settings-choice');
  await press(page, 'Escape', 1, 400);
  await expect(page.getByTestId('settings-choice')).toHaveCount(0);
  expect(await focusedTestId(page)).toBe('settings-audio');
  await press(page, 'Escape', 1, 300);
  expect(await focusedTestId(page)).toBe('settings-tab-tracks');

  await openSection(page, 'home');
  await expect(page.getByTestId('screen-home')).toBeVisible();
  await backToMenu(page);
  // A web page never leaves by Back (docs/platforms.md): the app stays, nothing asks.
  await press(page, 'Escape', 1, 300);
  await expect(page.getByTestId('exit-dialog')).toHaveCount(0);
  await expect(page.getByTestId('screen-home')).toBeVisible();
});

/** Our own closed stream stays counted 15 s: past the app's 3 quiet checks, so the dialog shows and stays. */
const FULL = 'maxcons=1;maxconn=1;tslag=15000';
/** The calls to player_api without an action: the account checks (and the sync's first login). */
const checks = async (): Promise<number> => (await stats()).apiByAction.auth ?? 0;

test('11a-e, 11h. an account that looks full: the dialog asks, every answer is one open at most', async ({ page }) => {
  await openApp(page);
  await resetStats();
  await addPanel(page, 'click', FULL);
  await page.getByTestId('menu-tv').click();
  await expect(page.getByTestId('tv-row-0')).toBeVisible({ timeout: 30_000 });
  // TV opens on its drawer: Right goes to the channels.
  await quiet(page);
  await press(page, 'ArrowRight', 1, 400);
  await press(page, 'Enter', 1, 300);
  await expectVideoPlays(page, 1);
  expect((await stats()).streamOpens).toBe(1);

  await test.step('11a: CH+ right after our own stream: asked again quietly for 3 s, then the dialog asks', async () => {
    await press(page, 'PageUp', 1, 100);
    await page.waitForTimeout(2000);
    await expect(page.getByTestId('inuse-dialog')).toHaveCount(0);
    await expect(page.getByTestId('inuse-dialog')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('inuse-dialog')).toContainText('The last stream is closing');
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

  // Another device holds the only stream now, once the panel let ours go.
  await expect
    .poll(async () => (await stats()).streams.filter((x) => x.t1 === null).length, { timeout: 20_000 })
    .toBe(0);
  const other = await holdStream();
  await test.step('11c: Cancel (Back): nothing opens, Live says the account is in use', async () => {
    const opens = (await stats()).streamOpens;
    const before = await checks();
    await press(page, 'PageUp', 1, 100);
    await expect(page.getByTestId('inuse-dialog')).toBeVisible({ timeout: 15_000 });
    await press(page, 'Escape', 1, 300);
    await expect(page.getByTestId('inuse-dialog')).toHaveCount(0);
    await expect(page.getByTestId('live-failure')).toContainText('Account in use');
    expect((await stats()).streamOpens).toBe(opens);
    expect((await checks()) - before).toBeGreaterThanOrEqual(1);
  });

  await test.step('11d: Retry once the account is free: it plays', async () => {
    await press(page, 'PageUp', 1, 100);
    await expect(page.getByTestId('inuse-dialog')).toBeVisible({ timeout: 15_000 });
    other.release();
    // The test only: the panel forgets the other stream after its lag.
    await expect
      .poll(async () => (await stats()).streams.filter((x) => x.t1 === null).length, { timeout: 20_000 })
      .toBe(0);
    // Within 30 s of our own stream the dialog goes by itself once the count frees; else Retry.
    await page
      .getByTestId('inuse-retry')
      .click({ timeout: 2000 })
      .catch(() => undefined);
    await expect(page.getByTestId('inuse-dialog')).toHaveCount(0);
    await expectVideoPlays(page, 1);
    expect((await stats()).maxStreams).toBe(1);
  });

  await test.step('11e: CH± through the dialog never zaps twice; the arrows stay inside it', async () => {
    // Our own stream just closed: the panel counts it for 15 s more.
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
    // Every stream is closed by the app (this panel counts one for 15 s more: that is the provider, not us).
    expect(s.streams.filter((x) => !x.closed && x.t1 === null)).toEqual([]);
    expect(s.maxStreams).toBeLessThanOrEqual(1);
  });
});

test('11i. zapping on a one-stream account: our own stream still counted, the next opens once freed', async ({
  page,
}) => {
  await openApp(page);
  // The panel counts our closed stream 5 s: past the 3 quiet checks, so the dialog shows, then goes by itself.
  await addPanel(page, 'click', 'maxcons=1;maxconn=1;tslag=5000');
  await page.getByTestId('menu-tv').click();
  await expect(page.getByTestId('tv-row-0')).toBeVisible({ timeout: 30_000 });
  await quiet(page);
  await press(page, 'ArrowRight', 1, 400);
  await press(page, 'Enter', 1, 300);
  await expectVideoPlays(page, 1);
  // Not resetStats(): it would forget the stream the panel still counts.
  const before = await stats();
  await press(page, 'PageUp', 1, 100);
  await expect(page.getByTestId('inuse-dialog')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('inuse-dialog')).toContainText('starts by itself');
  await shot(page, '11i-inuse-waiting');
  await expect(page.getByTestId('inuse-dialog')).toHaveCount(0, { timeout: 10_000 });
  await expect.poll(async () => (await stats()).streamOpens, { timeout: 15_000 }).toBe(before.streamOpens + 1);
  await expectVideoPlays(page, 1);
  const s = await stats();
  expect(s.streamOpens).toBe(before.streamOpens + 1);
  expect(s.stream458 ?? 0).toBe(before.stream458 ?? 0);
  expect(s.maxStreams).toBeLessThanOrEqual(1);
});

test('11j. zapping fast on a one-stream account: freed within the quiet checks, no dialog at all', async ({ page }) => {
  await openApp(page);
  await addPanel(page, 'click', 'maxcons=1;maxconn=1;tslag=2000');
  await page.getByTestId('menu-tv').click();
  await expect(page.getByTestId('tv-row-0')).toBeVisible({ timeout: 30_000 });
  await quiet(page);
  await press(page, 'ArrowRight', 1, 400);
  await press(page, 'Enter', 1, 300);
  await expectVideoPlays(page, 1);
  for (let i = 0; i < 2; i++) {
    const before = await stats();
    await press(page, 'PageUp', 1, 100);
    await expect.poll(async () => (await stats()).streamOpens, { timeout: 15_000 }).toBe(before.streamOpens + 1);
    await expectVideoPlays(page, 1);
    const s = await stats();
    expect(s.streamOpens).toBe(before.streamOpens + 1);
    expect(s.stream458 ?? 0).toBe(before.stream458 ?? 0);
    // Asked again quietly while the panel still counted ours: more than one check.
    expect((s.apiByAction.auth ?? 0) - (before.apiByAction.auth ?? 0)).toBeGreaterThan(1);
    expect(s.maxStreams).toBeLessThanOrEqual(1);
  }
  await expect(page.getByTestId('inuse-dialog')).toHaveCount(0);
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
    await quiet(page);
    await press(page, 'ArrowRight');
    expect(await focusedTestId(page)).toBe('home-info');
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe('title-play');
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('inuse-dialog')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('inuse-dialog')).toContainText('Opening may stop whoever is watching');
    await expect.poll(() => focusedTestId(page)).toBe('inuse-retry');
    expect((await stats()).streamOpens).toBe(1);
    await shot(page, '11g-inuse-title');
    await press(page, 'Escape', 1, 300);
    await expect(page.getByTestId('inuse-dialog')).toHaveCount(0);
    // The dialog said it all: the player closes, back on Play.
    await expect(page.getByTestId('screen-player')).toHaveCount(0);
    await expect.poll(() => focusedTestId(page)).toBe('title-play');
    expect((await stats()).streamOpens).toBe(1);
  } finally {
    other.release();
  }
});

test('12. hidden closes the stream and nothing opens while hidden', async ({ page }) => {
  await openApp(page);
  await addPanel(page);
  await page.getByTestId('menu-tv').click();
  await expect(page.getByTestId('tv-row-0')).toBeVisible({ timeout: 30_000 });
  // TV opens on its drawer: Right goes to the channels.
  await quiet(page);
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

test('12a. back from hidden, the channel that played opens again: one stream, after the old one closed', async ({
  page,
}) => {
  await openApp(page);
  await addPanel(page);
  await page.getByTestId('menu-tv').click();
  await expect(page.getByTestId('tv-row-0')).toBeVisible({ timeout: 30_000 });
  await quiet(page);
  await press(page, 'ArrowRight', 1, 400);
  await press(page, 'Enter', 1, 300);
  await expectVideoPlays(page, 1);
  const opens = (await stats()).streamOpens;
  const setHidden = (hidden: boolean) =>
    page.evaluate((h) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await setHidden(true);
  await expect.poll(async () => (await stats()).inFlight.streams, { timeout: 10_000 }).toBe(0);
  // The panel counts a closed stream for 4 s more (the account check would ask): back once it forgot it.
  await expect.poll(async () => (await stats()).streams.filter((x) => x.t1 === null).length).toBe(0);
  expect((await stats()).streamOpens).toBe(opens);
  await setHidden(false);
  await expectVideoPlays(page, 1);
  const s = await stats();
  expect(s.streamOpens).toBe(opens + 1);
  expect(s.maxStreams).toBeLessThanOrEqual(1);
  await shot(page, '12a-back-from-hidden');
});

test('12b. picture in picture: the floating stream plays on while hidden, and closes with its window', async ({
  page,
}) => {
  await openApp(page);
  await addPanel(page);
  await openSection(page, 'search');
  await page.getByTestId('search-input').fill('Aurora');
  await page.getByTestId('card-search-row-ch-0').click();
  await expect(page.getByTestId('screen-player')).toBeVisible();
  await expectVideoPlays(page, 1);
  // The HUD shows (a tap on the picture, once it has hidden), then its button.
  if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity !== '1'))
    await page.getByTestId('player-tap').click();
  await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '1');
  await page.getByTestId('player-pip').click();
  await expect.poll(() => page.evaluate(() => document.pictureInPictureElement?.tagName)).toBe('VIDEO');
  await shot(page, '12b-pip');
  const before = await stats();
  expect(before.inFlight.streams).toBe(1);
  const setHidden = (hidden: boolean) =>
    page.evaluate((h) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await setHidden(true);
  // Still read while it floats: no close, no second stream.
  await page.waitForTimeout(2000);
  expect((await stats()).inFlight.streams).toBe(1);
  expect((await stats()).streamOpens).toBe(before.streamOpens);
  // The user closes the small window while the page stays hidden: the stream closes.
  await page.evaluate(() => document.exitPictureInPicture());
  await expect.poll(async () => (await stats()).inFlight.streams, { timeout: 10_000 }).toBe(0);
  expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('9. @phone every section by taps at 390×844, add a source, play', async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId('tabs')).toBeVisible();
    await shot(page, '09-phone-home');
    // A title without a source, from a card.
    await page.getByTestId('card-home-trending-1').click();
    await expect(page.getByTestId('screen-title')).toBeVisible();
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
    // On the screen's left, right and bottom edges, as classic bottom sheets.
    const panel = (await page.getByTestId('title-add-sheet-panel').boundingBox())!;
    expect([panel.x, panel.width, panel.y + panel.height]).toEqual([0, 390, 844]);
    // The screen's height changes while it is open (a keyboard, a resized window): it stays on the screen, never
    // sliding in again from below it.
    await page.evaluate(() => {
      const w = window as unknown as { below: number; watch: boolean };
      w.below = -Infinity;
      w.watch = true;
      const step = (): void => {
        const p = document.querySelector('[data-testid="title-add-sheet-panel"]');
        if (!p || !w.watch) return;
        w.below = Math.max(w.below, p.getBoundingClientRect().top - window.innerHeight);
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    await page.setViewportSize({ width: 390, height: 600 });
    await settle(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await settle(page);
    expect(await page.evaluate(() => (window as unknown as { below: number }).below)).toBeLessThan(0);
    await page.evaluate(() => {
      (window as unknown as { watch: boolean }).watch = false;
    });
    // ✕ slides it down off the screen, never back up first; Play opens it again.
    await page.evaluate(() => {
      const w = window as unknown as { tops: number[] };
      w.tops = [];
      const step = (): void => {
        const x = document.querySelector('[data-testid="title-add-sheet"] [data-testid="sheet-close"]');
        if (!x) return;
        w.tops.push(x.getBoundingClientRect().top);
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    await page.getByTestId('sheet-close').click();
    await expect(page.getByTestId('title-add-sheet')).toHaveCount(0);
    const tops = await page.evaluate(() => (window as unknown as { tops: number[] }).tops);
    expect(tops.every((y, i) => !i || y >= tops[i - 1]!)).toBe(true);
    expect(tops[tops.length - 1]!).toBeGreaterThan(tops[0]! + 50);
    await page.getByTestId('title-play').click();
    await expect(page.getByTestId('title-add-sheet')).toBeVisible();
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

    // Browse: Movies, then Series by its switch; Search apart.
    await page.getByTestId('menu-browse').click();
    await expect(page.getByTestId('card-browse-movie-trending-0')).toBeVisible();
    await shot(page, '09-phone-movies');
    await page.getByTestId('browse-to-series').click();
    await expect(page.getByTestId('card-browse-series-trending-0')).toBeInViewport();
    await shot(page, '09-phone-series');
    await page.getByTestId('menu-search').click();
    await expect(page.getByTestId('screen-search')).toBeVisible();
    await shot(page, '09-phone-search');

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
});
