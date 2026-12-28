// TV (live channels and their guide on one screen), Search and the live player as a user meets them: by taps on a
// phone (390×844, @phone: also WebKit as an iPhone) and by remote keys at 1920×1080. Every test that plays ends with
// at most one stream at the mock.
import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import {
  SET_UP,
  aMovieName,
  addPanel,
  expectVideoPlays,
  focusedTestId,
  getKv,
  mock,
  openApp,
  openSection,
  pictureQuality,
  press,
  pullDown,
  putKv,
  resetStats,
  restartWith,
  saveSettings,
  shot,
  stats,
  holdTouch,
  holdOk,
} from './helpers';
const oneStream = async (): Promise<void> => expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
/** Catch-up streams the mock opened. */
const timeshifts = async (): Promise<number> =>
  (
    (await (await fetch(`${mock()}/__stats`)).json()) as { requests: Array<{ cls: string; action: string }> }
  ).requests.filter((r) => r.cls === 'stream' && r.action === 'timeshift').length;

/** The video's box on the page. */
const videoBox = (page: Page) =>
  page.evaluate(() => {
    const r = document.querySelector('video')!.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  });

/** The player's controls, shown. */
async function showHud(page: Page): Promise<void> {
  if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity !== '1'))
    await page.getByTestId('player-tap').click();
  await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '1');
}

/** Full screen from the phone's preview: a tap on the video (the first tap shows its controls when they had faded). */
async function tapPreview(page: Page): Promise<void> {
  await page.getByTestId('tv-mini-video').click();
  const opened = await expect(page.getByTestId('screen-player'))
    .toBeVisible({ timeout: 1500 })
    .then(
      () => true,
      () => false,
    );
  if (!opened) await page.getByTestId('tv-mini-video').click();
  await expect(page.getByTestId('screen-player')).toBeVisible();
}

/** The phone preview's controls, shown: they fade 4 s after the stream plays, and a tap on the video brings them back. */
async function showPreviewControls(page: Page): Promise<void> {
  if (!(await page.getByTestId('tv-mini-stop').isVisible())) await page.getByTestId('tv-mini-video').click();
  await expect(page.getByTestId('tv-mini-stop')).toBeVisible();
}

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('T20b. @phone Sport is the other side of TV: its word shows the day, TV comes back as it was', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await page.getByTestId('menu-tv').click();
    await expect(page.getByTestId('tv-switch')).toBeVisible();
    await shot(page, 'T20b-tv-phone');
    await page.getByTestId('tv-to-sport').click();
    await expect(page.getByTestId('screen-sports')).toBeVisible();
    await expect(page.getByTestId('sports-channel-of-0')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('sports-home-0')).toHaveText('Granito');
    await expect(page.getByTestId('sports-back')).toHaveCount(0);
    await shot(page, 'T20b-sports-phone');
    // Tomorrow, one tap away; TV and back keep it.
    await page.getByTestId('sports-day-1').click();
    await expect(page.getByTestId('sports-home-0')).toHaveText('Salvia');
    await shot(page, 'T20b-sports-phone-tomorrow');
    await page.getByTestId('sports-day-0').click();
    await expect(page.getByTestId('sports-home-0')).toHaveText('Granito');
    await page.getByTestId('tv-to-tv').click();
    await expect(page.getByTestId('tv-tile-all')).toBeVisible();
    // Sport shows no video: the preview playing when the word is tapped closes, nothing plays behind it.
    await page.getByTestId('tv-tile-all').click();
    await page.getByTestId('tv-list-0').click();
    await expectVideoPlays(page);
    await page.getByTestId('tv-back').click();
    await page.getByTestId('tv-to-sport').click();
    await expect(page.getByTestId('screen-sports')).toBeVisible();
    await expect.poll(async () => (await stats()).inFlight.streams).toBe(0);
    await page.getByTestId('tv-to-tv').click();
    await expect(page.getByTestId('tv-mini-video')).toHaveCount(0);
    // A category's page has its own bar (Back and its name), not the words.
    await page.locator('[data-testid^="tv-cat-g:"]').first().click();
    await expect(page.getByTestId('tv-back')).toBeVisible();
    await expect(page.getByTestId('tv-switch')).toHaveCount(0);
  });

  test('T25b. @phone Sport: a sport shows its competitions under it; a heading opens its own, with its star and its table', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await page.getByTestId('menu-tv').click();
    await page.getByTestId('tv-to-sport').click();
    await expect(page.getByTestId('sports-channel-of-0')).toBeVisible({ timeout: 30_000 });
    await shot(page, 'T25b-sports');
    // The first row stays as it is; the competitions come under it.
    await page.getByTestId('sports-chip-soccer').click();
    await expect(page.getByTestId('sports-chip-soccer/uefa.champions')).toHaveText('Champions League1');
    await expect(page.getByTestId('sports-chip-basketball')).toBeVisible();
    await shot(page, 'T25b-sports-football');
    // Another sport, in one tap: with one competition there is nothing to choose, its star and its table are there.
    await page.getByTestId('sports-chip-basketball').click();
    await expect(page.getByTestId('sports-home-0')).toHaveText('Owls');
    await expect(page.getByTestId('sports-chip-leagues')).toHaveCount(0);
    await expect(page.getByTestId('sports-league-name')).toHaveText('NBA');
    await page.getByTestId('sports-chip-all').click();
    await page.getByTestId('sports-open-soccer/ita.1/').click();
    await expect(page.getByTestId('sports-chip-soccer')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('sports-chip-soccer/ita.1')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('sports-home-3')).toHaveCount(0);
    await page.getByTestId('sports-star').click();
    await shot(page, 'T25b-sports-league');
    await page.getByTestId('sports-table').click();
    await expect(page.getByTestId('league-table-0-row')).toHaveCount(20);
    await shot(page, 'T25b-table');
    await page.getByTestId('header-back').click();
    await page.getByTestId('sports-chip-leagues').click();
    await expect(page.getByTestId('sports-home-3')).toHaveText('Tiglio');
    await expect(page.getByTestId('sports-star')).toHaveCount(0);
  });

  test('T21b. @phone Sport: a game held opens its page, the pitch upright', async ({ page }) => {
    await openApp(page);
    await addPanel(page);
    await page.getByTestId('menu-tv').click();
    await page.getByTestId('tv-to-sport').click();
    await expect(page.getByTestId('sports-channel-of-0')).toBeVisible({ timeout: 30_000 });
    // A finger held: the page opens while it is still down (the row is gone when it lifts).
    const row = page.getByTestId('sports-row-0');
    const box = (await row.boundingBox())!;
    const finger = { identifier: 1, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
    await row.dispatchEvent('touchstart', { touches: [finger], targetTouches: [finger], changedTouches: [finger] });
    await expect(page.getByTestId('screen-match')).toBeVisible();
    await expect(page.getByTestId('match-player-home')).toHaveCount(11);
    await expect(page.getByTestId('match-score')).toHaveText('1–0');
    const pitch = (await page.getByTestId('match-pitch').boundingBox())!;
    expect(pitch.height).toBeGreaterThan(pitch.width);
    await shot(page, 'T21b-match-phone');
    await page.getByTestId('match-pitch').scrollIntoViewIfNeeded();
    await shot(page, 'T21b-match-phone-pitch');
    await page.getByTestId('match-moments-1').scrollIntoViewIfNeeded();
    await shot(page, 'T21b-match-phone-moments');
    await page.getByTestId('match-table-row').last().scrollIntoViewIfNeeded();
    await shot(page, 'T21b-match-phone-table');
  });

  test('T1b. @phone a held category opens its menu; a tap outside closes it', async ({ page }) => {
    await openApp(page);
    await addPanel(page);
    await page.getByTestId('menu-tv').click();
    const cat = page.locator('[data-testid^="tv-cat-g:"]', { hasText: 'Calcio Arena' });
    await expect(cat).toBeVisible();
    await holdTouch(page, (await cat.getAttribute('data-testid'))!);
    await expect(page.getByTestId('tv-cat-menu')).toBeVisible();
    // Above the card: the dimmed page, which closes it.
    await page.mouse.click(195, 40);
    await expect(page.getByTestId('tv-cat-menu')).toHaveCount(0);
  });

  test("T1c. @phone TV: the bar's Search opens on everything; the categories page pulled down opens it on Channels, a category's on that category", async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await page.getByTestId('menu-tv').click();
    await expect(page.locator('[data-testid^="tv-cat-g:"]').first()).toBeVisible();
    await page.getByTestId('menu-search').click();
    await expect(page.getByTestId('screen-search')).toBeVisible();
    await expect(page.getByTestId('search-scope')).toHaveCount(0);
    await page.getByTestId('menu-tv').click();
    await expect(page.getByTestId('tv-tile-all')).toBeVisible();
    await page.waitForTimeout(800);
    await pullDown(page, 400, 560);
    await expect(page.getByTestId('search-type-channels')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('search-scope')).toHaveCount(0);
    await expect(page.getByTestId('search-input')).toHaveAttribute('placeholder', 'Channels, numbers, programmes');
    await shot(page, 'T1c-phone-search-channels');
    // A category's page pulled down: "Channels · Calcio Arena", a typed number's channel first.
    await page.getByTestId('menu-tv').click();
    await page.locator('[data-testid^="tv-cat-g:"]', { hasText: 'Calcio Arena' }).click();
    await expect(page.getByTestId('live-row-0')).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(800);
    await pullDown(page, 420, 600);
    await expect(page.getByTestId('search-scope')).toHaveText(/^Channels · .*Calcio Arena$/);
    await page.getByTestId('search-input').fill('7');
    await expect(page.getByTestId('card-search-row-ch-0')).toContainText(/^7 /, { timeout: 20_000 });
    await shot(page, 'T1c-phone-search-category');
    // Search's button there: everything, the query kept.
    await page.getByTestId('menu-search').click();
    await expect(page.getByTestId('search-scope')).toHaveCount(0);
    await expect(page.getByTestId('search-input')).toHaveValue('7');
    expect((await stats()).streamOpens).toBe(0);
  });

  test("T1d. @phone Search's switch: Channels only with a source of channels; picked, only channels and programmes, with their own recent searches; a tap plays one", async ({
    page,
  }) => {
    await openApp(page);
    // No source of channels: Movies | Series | Anime only.
    await page.getByTestId('menu-search').click();
    await expect(page.getByTestId('search-type-anime')).toBeVisible();
    await expect(page.getByTestId('search-type-channels')).toHaveCount(0);
    await addPanel(page);
    await page.getByTestId('menu-search').click();
    await expect(page.getByTestId('search-scope')).toHaveCount(0);
    // Channels: the Channels scope, no filters and no Discover rows.
    await page.getByTestId('search-type-channels').click();
    await expect(page.getByTestId('search-type-channels')).toHaveAttribute('aria-checked', 'true');
    // The switch says it: no chip until something is typed.
    await expect(page.getByTestId('search-scope')).toHaveCount(0);
    await expect(page.getByTestId('search-input')).toHaveAttribute('placeholder', 'Channels, numbers, programmes');
    await expect(page.getByTestId('search-f-sort')).toHaveCount(0);
    await expect(page.getByTestId('card-search-row-trending-0')).toHaveCount(0);
    await shot(page, 'T1d-phone-search-switch-channels');
    // Movies again: everything, its rows and filters.
    await page.getByTestId('search-type-movie').click();
    await expect(page.getByTestId('search-scope')).toHaveCount(0);
    await expect(page.getByTestId('card-search-row-trending-0')).toBeVisible();
    await expect(page.getByTestId('search-f-sort')).toBeVisible();
    // Channels, a name typed: only channels (and their programmes), no titles; kept in Channels' recent searches.
    await page.getByTestId('search-type-channels').click();
    await page.getByTestId('search-input').fill('Aurora');
    await expect(page.getByTestId('card-search-row-ch-0')).toContainText('Aurora', { timeout: 20_000 });
    await expect(page.getByTestId('card-search-row-top-0')).toHaveCount(0);
    await expect(page.getByTestId('search-scope')).toHaveText('Channels');
    await expect(page.getByTestId('card-search-row-movies-0')).toHaveCount(0);
    await expect(page.getByTestId('card-search-row-series-0')).toHaveCount(0);
    await shot(page, 'T1d-phone-search-channels-typed');
    await page.getByTestId('search-input').press('Enter');
    await page.getByTestId('search-input').fill('');
    await expect(page.getByTestId('search-recent-0')).toHaveText('Aurora');
    await page.getByTestId('search-type-series').click();
    await expect(page.getByTestId('search-recent')).toHaveCount(0);
    await page.getByTestId('search-type-channels').click();
    // Another word typed since: a recent search picked finds its channels too.
    await page.getByTestId('search-input').fill('zzzz');
    await expect(page.getByTestId('search-note')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('search-input').fill('');
    await page.getByTestId('search-recent-0').click();
    await expect(page.getByTestId('card-search-row-ch-0')).toContainText('Aurora', { timeout: 20_000 });
    expect((await stats()).streamOpens).toBe(0);
    await page.getByTestId('card-search-row-ch-0').click();
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await expectVideoPlays(page, 1);
    await oneStream();
  });

  test('T1. @phone the categories page, a category under the preview: a tap plays; a burst ends on the last; full screen and back keep it', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await page.getByTestId('menu-tv').click();
    await expect(page.getByTestId('screen-tv')).toBeVisible();
    // The touch home: the title and 🔍, the All channels tile, then every category.
    await expect(page.getByTestId('tv-tile-all')).toBeVisible();
    await expect(page.locator('[data-testid^="tv-cat-g:"]').first()).toBeVisible();
    await shot(page, 'T1-categories');
    await page.locator('[data-testid^="tv-cat-g:"]', { hasText: 'Calcio Arena' }).click();
    await expect(page.getByTestId('live-row-0')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('screen-tv')).toContainText('Calcio Arena');
    // Back: the categories again; nothing opened.
    await page.getByTestId('tv-back').click();
    await expect(page.getByTestId('tv-tile-all')).toBeVisible();
    expect((await stats()).streamOpens).toBe(0);
    await page.getByTestId('tv-tile-all').click();
    await expect(page.getByTestId('live-row-0')).toBeVisible();

    await test.step('a tap plays in the preview above the list', async () => {
      await page.getByTestId('tv-list-0').click();
      await expect(page.getByTestId('tv-mini')).toBeVisible();
      await expectVideoPlays(page);
      const pv = (await page.getByTestId('tv-mini').boundingBox())!;
      const list = (await page.getByTestId('tv-list').boundingBox())!;
      expect(pv.y + pv.height).toBeLessThanOrEqual(list.y);
      const v = await videoBox(page);
      expect(Math.abs(v.y - pv.y)).toBeLessThan(3);
      expect((await stats()).streamOpens).toBe(1);
      await shot(page, 'T1-preview');
    });

    await test.step('four taps 20 ms apart: the last one plays, never two streams', async () => {
      for (const i of [1, 2, 3, 2]) {
        await page.getByTestId(`tv-list-${i}`).click({ delay: 0 });
        await page.waitForTimeout(20);
      }
      await expect(page.getByTestId('live-num-2-seal')).toBeVisible({ timeout: 15_000 });
      await expectVideoPlays(page, 1);
      await oneStream();
      // The channel on air has its number sealed; the others keep a plain square.
      await expect(page.getByTestId('live-num-1')).toBeVisible();
      await expect(page.locator('[data-testid^="live-num-"][data-testid$="-seal"]')).toHaveCount(1);
      await shot(page, 'T1-sealed');
    });

    await test.step('the preview goes full screen and Back comes back to it, with the same stream', async () => {
      const opens = (await stats()).streamOpens;
      await tapPreview(page);
      await expectVideoPlays(page, 1);
      await showHud(page);
      await page.getByTestId('player-back').click();
      await expect(page.getByTestId('screen-tv')).toBeVisible();
      await expect(page.getByTestId('tv-mini')).toBeVisible();
      await expect(page.getByTestId('live-num-2-seal')).toBeVisible();
      await expectVideoPlays(page, 1);
      expect((await stats()).streamOpens).toBe(opens);
      await shot(page, 'T1-back');
    });

    await test.step('✕ stops the stream', async () => {
      await showPreviewControls(page);
      await page.getByTestId('tv-mini-stop').click();
      await expect(page.getByTestId('tv-mini')).toHaveCount(0);
      await expect.poll(async () => (await stats()).inFlight.streams).toBe(0);
    });
    await oneStream();
  });

  test('T2. @phone live controls by touch: play/pause in the middle keeps the one connection; Restart without catch-up opens the channel again', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await page.getByTestId('menu-tv').click();
    await page.getByTestId('tv-tile-all').click();
    await page.getByTestId('tv-list-0').click();
    await expectVideoPlays(page, 1);
    await tapPreview(page);
    await expectVideoPlays(page, 1);
    const paused = () => page.evaluate(() => document.querySelector('video')!.paused);

    await showHud(page);
    await page.getByTestId('player-playpause').click();
    expect(await paused()).toBe(true);
    await expect(page.getByTestId('player-behind')).toBeVisible();
    await shot(page, 'T2-paused');
    expect((await stats()).inFlight.streams).toBe(1);
    await page.getByTestId('player-playpause').click();
    expect(await paused()).toBe(false);
    await expectVideoPlays(page, 1);
    // Pause and play stayed on the one connection. (Back 10 s and Back to live: L22 by remote; every web engine in
    // pnpm e2e:player.)
    expect((await stats()).streamOpens).toBe(1);

    await showHud(page);
    await page.getByTestId('player-restart').click();
    // No catch-up: the channel opens again (closed first), live, never two at once.
    await expect.poll(async () => (await stats()).streamOpens).toBe(2);
    await expect(page.getByTestId('player-live')).toBeVisible();
    await expectVideoPlays(page, 1);
    await oneStream();
  });
});

// ── TV ──

/** TV by the remote: the section opens on its drawer, the category chosen focused. */
async function openTv(page: Page): Promise<void> {
  await openSection(page, 'tv');
  await expect(page.getByTestId('screen-tv')).toBeVisible();
  await expect(page.getByTestId('tv-row-0')).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => focusedTestId(page)).toMatch(/^live-rail-/);
}
/** From the drawer to the channel column. */
async function toRows(page: Page): Promise<void> {
  await press(page, 'ArrowRight', 1, 400);
  await expect.poll(() => focusedTestId(page)).toMatch(/^tv-ch-\d+$/);
}
/** From TV, the rail's Search (everything) by keys: `text` typed, its first channel played full screen. */
async function searchChannel(page: Page, text: string, name: string): Promise<void> {
  await openSection(page, 'search');
  await expect(page.getByTestId('search-scope')).toHaveCount(0);
  await press(page, 'Enter', 1, 200);
  await page.keyboard.type(text, { delay: 30 });
  await press(page, 'Escape', 1, 300);
  await expect(page.getByTestId('card-search-row-ch-0')).toContainText(name, { timeout: 20_000 });
  for (let i = 0; i < 8 && (await focusedTestId(page)) !== 'card-search-row-ch-0'; i++) await press(page, 'ArrowDown');
  await press(page, 'Enter', 1, 400);
  await expect(page.getByTestId('screen-player')).toBeVisible();
}
const focusedRow = async (page: Page): Promise<number> =>
  Number(/^tv-(?:ch|cell|epg)-(\d+)/.exec((await focusedTestId(page)) ?? '')![1]);

/** A remote's key by its name (MediaPlayPause, MediaRewind…), as a TV's browser sends it: down then up. */
async function remote(page: Page, key: string, rest = 600): Promise<void> {
  for (const type of ['keydown', 'keyup'])
    await page.evaluate(
      ([t, k]) => window.dispatchEvent(new KeyboardEvent(t!, { key: k, bubbles: true })),
      [type, key],
    );
  await page.waitForTimeout(rest);
}
/** The player's controls on screen (a hidden HUD shows with Info). */
async function controls(page: Page): Promise<void> {
  if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity !== '1'))
    await press(page, 'i', 1, 400);
  await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '1');
}
/** The focus on the HUD's button `id`, moving with `key`. */
async function toButton(page: Page, id: string, key: 'ArrowLeft' | 'ArrowRight'): Promise<void> {
  await controls(page);
  for (let i = 0; i < 10 && (await focusedTestId(page)) !== id; i++) await press(page, key, 1, 200);
  expect(await focusedTestId(page)).toBe(id);
}

test.describe('TV', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('T20. Sport heads the categories: the day by the remote, its competitions with a game on first; OK plays the channel that shows a game, on another opens its page, which searches the channels for it', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await openTv(page);
    await expect(page.getByTestId('live-rail-sport')).toBeVisible();
    // At the top of the drawer.
    await press(page, 'ArrowUp', 6, 150);
    await expect.poll(() => focusedTestId(page)).toBe('live-rail-sport');
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('screen-sports')).toBeVisible();
    // Serie A, its games playing, to come, ended; the mock guide airs the first ('Serie A: Granito - Ebano'). Then the
    // NBA, on too; then what starts later.
    await expect(page.getByTestId('sports-channel-of-0')).toBeVisible({ timeout: 30_000 });
    const homes = ['Granito', 'Lavanda', 'Mirto', 'Owls'];
    for (let i = 0; i < homes.length; i++) await expect(page.getByTestId(`sports-home-${i}`)).toHaveText(homes[i]!);
    await expect.poll(() => focusedTestId(page)).toMatch(/^sports-row-[01]$/);
    await expect(page.getByTestId('sports-score-home-0')).toHaveText('1');
    await expect(page.getByTestId('sports-score-away-0')).toHaveText('0');
    await expect(page.getByTestId('sports-time-0')).toHaveText("67'");
    await expect(page.getByTestId('sports-row-2')).toContainText("Noce 12', 58'");
    await expect(page.getByTestId('sports-score-home-3')).toHaveText('104');
    await expect(page.getByTestId('sports-head-racing/f1/Granito Grand Prix')).toBeAttached();
    await shot(page, 'T20-sports');
    // A sport's chip leaves its events only.
    await page.getByTestId('sports-chip-basketball').click();
    await expect(page.getByTestId('sports-home-0')).toHaveText('Owls');
    await expect(page.getByTestId('sports-home-1')).toHaveCount(0);
    await page.getByTestId('sports-chip-motor').click();
    await expect(page.getByTestId('sports-home-0')).toHaveText('Race');
    await expect(page.getByTestId('sports-order-1')).toContainText('1 Rovere');
    await page.getByTestId('sports-row-1').click();
    await expect(page.getByTestId('match-result-0')).toContainText('Betulla');
    await shot(page, 'T20-race');
    await press(page, 'Escape', 1, 300);
    await page.getByTestId('sports-chip-all').click();
    // A game no guide names: its page, whose button searches the channels for it; nothing plays; Back comes back.
    await resetStats();
    await page.getByTestId('sports-row-1').click();
    await expect(page.getByTestId('screen-match')).toBeVisible();
    await expect(page.getByTestId('match-home')).toHaveText('Lavanda');
    await shot(page, 'T20-match-to-come');
    await page.getByTestId('match-find').click();
    await expect(page.getByTestId('screen-search')).toBeVisible();
    await expect(page.getByTestId('search-input')).toHaveValue('Lavanda');
    await press(page, 'Escape', 1, 300);
    await expect(page.getByTestId('screen-match')).toBeVisible();
    await press(page, 'Escape', 1, 300);
    await expect(page.getByTestId('screen-sports')).toBeVisible();
    expect((await stats()).streamOpens).toBe(0);
    // OK on the game the guide names plays its channel: one stream.
    await page.getByTestId('sports-row-0').click();
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await expectVideoPlays(page, 1);
    expect((await stats()).streamOpens).toBe(1);
  });

  test('T21. Sport: OK held on a game opens its page: the score, who scored, the channel to watch it on, the line-ups on a pitch, the numbers, what happened, the table; Watch plays it', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await openSection(page, 'sports');
    await expect(page.getByTestId('sports-channel-of-0')).toBeVisible({ timeout: 30_000 });
    await press(page, 'ArrowRight', 1, 300);
    await expect.poll(() => focusedTestId(page)).toMatch(/^sports-row-/);
    for (let i = 0; i < 4 && (await focusedTestId(page)) !== 'sports-row-0'; i++) await press(page, 'ArrowUp', 1, 200);
    await expect.poll(() => focusedTestId(page)).toBe('sports-row-0');
    await holdOk(page);
    await expect(page.getByTestId('screen-match')).toBeVisible();
    await expect(page.getByTestId('match-score')).toHaveText('1–0');
    await expect(page.getByTestId('match-home')).toHaveText('Granito');
    await expect(page.getByTestId('match-status')).toHaveText("67'");
    await expect(page.getByTestId('match-marks')).toHaveText("Granito 23'");
    // The line-ups: 11 a side on the pitch.
    await expect(page.getByTestId('match-pitch')).toBeVisible();
    await expect(page.getByTestId('match-player-home')).toHaveCount(11);
    await expect(page.getByTestId('match-player-away')).toHaveCount(11);
    await expect(page.getByTestId('match-pitch')).toContainText('Granito · 4-3-3');
    await expect(page.getByTestId('match-stat').first()).toContainText('Possession');
    await expect(page.getByTestId('match-moment').nth(0)).toContainText('assist Abete');
    await expect(page.getByTestId('match-moment').nth(2)).toContainText('↓ Salice');
    await expect(page.getByTestId('match-table-row')).toHaveCount(20);
    await expect.poll(() => focusedTestId(page)).toBe('match-watch-0');
    await shot(page, 'T21-match');
    // Down reads the page a section at a time, none taller than the screen; the last row of the table is seen whole.
    const stops = ['lineups', 'stats', 'moments-0', 'moments-1', 'table-0', 'table-1'];
    for (const s of stops) {
      await press(page, 'ArrowDown', 1, 450);
      await expect.poll(() => focusedTestId(page)).toBe(`match-${s}`);
      await shot(page, `T21-match-${s}`);
      const box = (await page.getByTestId(`match-${s}`).boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(1080);
    }
    await press(page, 'ArrowUp', stops.length, 300);
    await expect.poll(() => focusedTestId(page)).toBe('match-watch-0');
    await resetStats();
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await expectVideoPlays(page, 1);
    expect((await stats()).streamOpens).toBe(1);
  });

  test('T22. Sport by the remote: the other days, up from the list; a day with no games keeps the focus on its name', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await openSection(page, 'sports');
    await expect(page.getByTestId('sports-home-0')).toHaveText('Granito');
    const to = async (key: string, id: string): Promise<void> => {
      for (let i = 0; i < 6 && (await focusedTestId(page)) !== id; i++) await press(page, key, 1, 250);
      expect(await focusedTestId(page)).toBe(id);
    };
    await press(page, 'ArrowRight', 1, 300);
    // Up: the sports, then the days, on today's.
    await to('ArrowUp', 'sports-chip-all');
    await to('ArrowUp', 'sports-day-0');
    await press(page, 'ArrowRight', 1, 250);
    await press(page, 'Enter', 1, 500);
    await expect(page.getByTestId('sports-home-0')).toHaveText('Salvia');
    await expect(page.getByTestId('sports-day-1')).toHaveAttribute('aria-selected', 'true');
    // Yesterday: a cup game won on penalties, who lost in grey; one put off, with no score.
    await to('ArrowLeft', 'sports-day--1');
    await press(page, 'Enter', 1, 500);
    const row = (home: string) => page.locator('[data-testid^="sports-row-"]', { hasText: home });
    await expect(row('Mirto')).toContainText('On pens');
    await expect(row('Mirto')).toContainText('(5)');
    await expect(row('Quarzo')).toContainText('Postponed');
    await expect(row('Quarzo').locator('[data-testid^="sports-score-home"]')).toHaveText('');
    await press(page, 'ArrowDown', 1, 400);
    await shot(page, 'T22-sports-yesterday');
    await to('ArrowUp', 'sports-day--1');
    // Three days on: nothing.
    await to('ArrowRight', 'sports-day-3');
    await press(page, 'Enter', 1, 500);
    await expect(page.getByTestId('sports-empty')).toBeVisible();
    expect(await focusedTestId(page)).toBe('sports-day-3');
    await shot(page, 'T22-sports-empty');
  });

  test('T23. Sport: a star on a team puts its games first, its next one last; it is still there after a restart', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await openSection(page, 'sports');
    await expect(page.getByTestId('sports-home-1')).toHaveText('Lavanda');
    await page.getByTestId('sports-row-1').click();
    await page.getByTestId('match-star-home').click();
    await expect(page.getByTestId('match-star-home')).toHaveAttribute('aria-label', 'Stop following Lavanda');
    await shot(page, 'T23-star');
    await press(page, 'Escape', 1, 400);
    await expect(page.getByTestId('sports-home-0')).toHaveText('Lavanda');
    // Salvia plays tomorrow: today its game closes the list.
    await page.getByTestId('sports-day-1').click();
    await page.getByTestId('sports-row-0').click();
    await expect(page.getByTestId('match-home')).toHaveText('Salvia');
    await page.getByTestId('match-star-home').click();
    await press(page, 'Escape', 1, 400);
    await page.getByTestId('sports-day-0').click();
    await expect(page.getByTestId('sports-head-next')).toBeAttached({ timeout: 10_000 });
    await shot(page, 'T23-your-teams');
    await page.reload();
    await openSection(page, 'sports');
    await expect(page.getByTestId('sports-head-yours')).toHaveText('Your teams');
    await expect(page.getByTestId('sports-home-0')).toHaveText('Lavanda');
  });

  test('T25. Sport by the remote: what plays now; a sport, then a competition; its star, its table, its next day', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await openSection(page, 'sports');
    await expect(page.getByTestId('sports-channel-of-0')).toBeVisible({ timeout: 30_000 });
    const to = async (key: string, id: string): Promise<void> => {
      for (let i = 0; i < 9 && (await focusedTestId(page)) !== id; i++) await press(page, key, 1, 250);
      expect(await focusedTestId(page)).toBe(id);
    };
    await press(page, 'ArrowRight', 1, 300);
    await to('ArrowUp', 'sports-chip-all');
    // On now: one of football's, one of basketball's.
    await expect(page.getByTestId('sports-chip-live')).toHaveText('Live2');
    await to('ArrowRight', 'sports-chip-live');
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('sports-home-1')).toHaveText('Owls');
    await expect(page.getByTestId('sports-home-2')).toHaveCount(0);
    await shot(page, 'T25-sports-live');
    await to('ArrowLeft', 'sports-chip-all');
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('sports-home-3')).toHaveText('Owls');
    // Football, then, under it, Serie A; the focus stays on what was pressed, the other sports stay where they were.
    await to('ArrowRight', 'sports-chip-soccer');
    await press(page, 'Enter', 1, 400);
    expect(await focusedTestId(page)).toBe('sports-chip-soccer');
    await expect(page.getByTestId('sports-chip-motor')).toBeVisible();
    await to('ArrowDown', 'sports-chip-leagues');
    await to('ArrowRight', 'sports-chip-soccer/ita.1');
    await expect(page.getByTestId('sports-chip-soccer/ita.1')).toHaveText('Serie A3');
    await shot(page, 'T25-sports-football');
    await press(page, 'Enter', 1, 400);
    expect(await focusedTestId(page)).toBe('sports-chip-soccer/ita.1');
    await to('ArrowDown', 'sports-star');
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('sports-star')).toHaveAttribute('aria-label', 'Stop following Serie A');
    await shot(page, 'T25-sports-league');
    await to('ArrowRight', 'sports-table');
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('league-table-0-row')).toHaveCount(20);
    await expect(page.getByTestId('league-table-0-row').first()).toContainText('+20');
    await shot(page, 'T25-table');
    await press(page, 'Escape', 1, 500);
    await expect.poll(() => focusedTestId(page)).toBe('sports-table');
    // Down to the games, and up again to its line, the competitions, the sports.
    await press(page, 'ArrowDown', 1, 300);
    expect(await focusedTestId(page)).toBe('sports-row-0');
    await to('ArrowUp', 'sports-star');
    await to('ArrowUp', 'sports-chip-soccer/ita.1');
    await to('ArrowUp', 'sports-chip-soccer');
    // A day without a game of it: its next one is a press away.
    await page.getByTestId('sports-day--2').click();
    await expect(page.getByTestId('sports-empty')).toBeVisible();
    await page.getByTestId('sports-next').click();
    await expect(page.getByTestId('sports-day-0')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('sports-home-0')).toHaveText('Granito');
    // Two tables side by side.
    await page.getByTestId('sports-chip-basketball').click();
    await page.getByTestId('sports-table').click();
    await expect(page.getByTestId('league-table-1-row')).toHaveCount(15);
    await shot(page, 'T25-table-two');
  });

  test('T24. Sport: a game that ended plays again from the archive of the channel that aired it', async ({ page }) => {
    await openApp(page);
    await addPanel(page);
    await openSection(page, 'sports');
    await page.getByTestId('sports-day--1').click();
    const row = page.locator('[data-testid^="sports-row-"]', { hasText: 'Mirto' });
    await expect(row.locator('[data-testid^="sports-channel-of-"]')).toBeVisible({ timeout: 30_000 });
    await row.click();
    await expect(page.getByTestId('match-how')).toHaveText('4–5 on penalties');
    await shot(page, 'T24-ended');
    await resetStats();
    await page.getByTestId('match-again').click();
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await expect.poll(async () => (await stats()).streamOpens).toBe(1);
    await expectVideoPlays(page, 1);
  });

  test('T9. a one-time tip stays until a key, which still does its own job; seen only then', async ({ page }) => {
    await openApp(page);
    await addPanel(page);
    // TV's held press not told yet.
    await saveSettings(page, { hints: ['home-hold', 'player-gestures', 'order-hold', 'live-keys', 'pull-search'] });
    await openTv(page);
    const tip = page.getByTestId('toast-tip');
    await expect(tip).toBeVisible();
    await shot(page, 'T9-tip');
    const seen = async (): Promise<boolean> =>
      ((await getKv<{ hints: string[] }>(page, 'app:settings'))?.hints ?? []).includes('tv-hold');
    expect(await seen()).toBe(false);
    // Past its first second (a press already on its way leaves it), Down closes it and walks the drawer too.
    await page.waitForTimeout(1200);
    const before = await focusedTestId(page);
    await press(page, 'ArrowDown');
    await expect(tip).toHaveCount(0);
    await expect.poll(() => focusedTestId(page)).not.toBe(before);
    await expect.poll(seen).toBe(true);
  });

  test('T10. the drawer, the band and the guide in their places; focus alone opens nothing', async ({ page }) => {
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await openTv(page);
    const drawer = (await page.getByTestId('tv-drawer').boundingBox())!;
    const preview = (await page.getByTestId('tv-preview').boundingBox())!;
    const ruler = (await page.getByTestId('tv-ruler').boundingBox())!;
    const ch = (await page.getByTestId('tv-ch-0').boundingBox())!;
    // The drawer on the left (232 dp), the preview on the top right (304 × 147 dp), the guide under them.
    expect(drawer.width).toBeGreaterThan(440);
    expect(drawer.width).toBeLessThan(480);
    expect(preview.x + preview.width).toBeGreaterThan(1860);
    expect(Math.round(preview.width)).toBe(523);
    expect(Math.round(preview.height)).toBe(294);
    expect(ruler.y).toBeGreaterThan(preview.y + preview.height);
    expect(ch.x).toBeGreaterThan(drawer.x + drawer.width);
    // Searching is Search's (the rail's), not a drawer entry.
    await expect(page.getByTestId('live-rail-search')).toHaveCount(0);
    await shot(page, 'T10-drawer');
    // Down walks the categories: nothing changes until OK.
    const title = await page.getByTestId('tv-ch-0').innerText();
    await press(page, 'ArrowDown', 2, 250);
    await page.waitForTimeout(600);
    expect(await page.getByTestId('tv-ch-0').innerText()).toBe(title);
    await press(page, 'ArrowUp', 2, 250);
    // Right: the channel column; the drawer closes and the guide takes its room.
    await toRows(page);
    await expect(page.getByTestId('tv-drawer')).toHaveCount(0);
    expect((await page.getByTestId('tv-ch-0').boundingBox())!.x).toBeLessThan(drawer.x + 200);
    // The guide: rows in view never move the list; the focused channel is the inverted row: the solid fill (the
    // text colour: Paper by night, Ink by day; Warm unless MONKTV_E2E_THEME says otherwise).
    const scrolled = () =>
      page.getByTestId('tv-rows').evaluate((r) => {
        const all = [r, ...Array.from(r.querySelectorAll('*'))] as HTMLElement[];
        return all.find(
          (e) => e.scrollHeight > e.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(e).overflowY),
        )!.scrollTop;
      });
    const top = await scrolled();
    await press(page, 'ArrowDown', 3, 200);
    await page.waitForTimeout(800);
    expect(await scrolled()).toBe(top);
    const card = await page
      .getByTestId(`tv-ch-${await focusedRow(page)}`)
      .evaluate((e) => getComputedStyle(e.firstElementChild as HTMLElement).backgroundColor);
    expect(card).toMatch(/^rgb\((242, 235, 221|27, 23, 19)\)$/);
    // The band tells the focused channel's programme.
    const name = (await page.getByTestId(`tv-ch-${await focusedRow(page)}`).innerText()).trim();
    await expect(page.getByTestId('tv-summary')).toContainText(name.split('\n').pop()!.trim());
    await shot(page, 'T10-rows');
    expect((await stats()).streamOpens).toBe(0);
  });

  test('T11. OK plays in the preview, again full screen; Back comes back to the row; CH+ once; eight fast CH+ one open', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await openTv(page);
    await toRows(page);
    await press(page, 'ArrowDown', 1, 250);
    await press(page, 'Enter', 1, 300);
    await expectVideoPlays(page, 1);
    const box = (await page.getByTestId('tv-preview').boundingBox())!;
    const v = await videoBox(page);
    // The picture fits inside the preview's box.
    expect(v.x).toBeGreaterThanOrEqual(box.x - 2);
    expect(v.x + v.w).toBeLessThanOrEqual(box.x + box.width + 2);
    expect(Math.abs(v.y - box.y)).toBeLessThan(3);
    expect((await stats()).streamOpens).toBe(1);
    // The playing bars stay at the end of its cell, focused or not (accentOnSolid on the inverted cell).
    await expect(page.getByTestId('tv-ch-1').getByTestId('tv-playing')).toHaveCount(1);
    // Its number is sealed (on the inverted cell too); the others keep a plain square.
    await expect(page.getByTestId('tv-num-1-seal')).toBeVisible();
    await expect(page.getByTestId('tv-num-0')).toBeVisible();
    await expect(page.locator('[data-testid^="tv-num-"][data-testid$="-seal"]')).toHaveCount(1);
    await shot(page, 'T11-band');
    await press(page, 'ArrowDown', 1, 300);
    await shot(page, 'T11-sealed-unfocused');
    await press(page, 'ArrowUp', 1, 300);
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await press(page, 'Escape', 1, 300);
    await press(page, 'Escape', 1, 300);
    await expect(page.getByTestId('screen-tv')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe('tv-ch-1');
    await expectVideoPlays(page, 1);
    expect((await stats()).streamOpens).toBe(1);
    await press(page, 'PageUp', 1, 100);
    await expect.poll(async () => (await stats()).streamOpens).toBe(2);
    await expectVideoPlays(page, 1);
    // The focus follows the channel CH± opened.
    await expect.poll(() => focusedTestId(page)).not.toBe('tv-ch-1');
    const opens = (await stats()).streamOpens;
    await press(page, 'PageUp', 8, 60);
    await page.waitForTimeout(2500);
    await expectVideoPlays(page, 1);
    const s = await stats();
    expect(s.maxStreams).toBe(1);
    expect(s.streamOpens - opens).toBe(1);
    await oneStream();
  });

  test('T14. a held OK or Menu opens the channel menu; favourite fills Favourites; a category’s menu hides it; Info the schedule', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await openTv(page);
    await toRows(page);
    // A held OK: the menu, and its release presses nothing.
    await page.keyboard.down('Enter');
    await page.waitForTimeout(800);
    await page.keyboard.up('Enter');
    await expect(page.getByTestId('tv-menu')).toBeVisible();
    await expect(page.getByTestId('tv-menu')).toContainText('Aurora Uno');
    await shot(page, 'T14-menu');
    expect((await stats()).streamOpens).toBe(0);
    await expect.poll(() => focusedTestId(page)).toMatch(/^tv-menu-/);
    for (let i = 0; i < 5 && (await focusedTestId(page)) !== 'tv-menu-fav'; i++) await press(page, 'ArrowDown', 1, 150);
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('tv-menu')).toHaveCount(0);
    expect(await focusedTestId(page)).toBe('tv-ch-0');
    // Info: the channel's schedule; Back returns the focus.
    await press(page, 'i', 1, 400);
    await expect(page.getByTestId('schedule')).toBeVisible();
    await press(page, 'Escape', 1, 400);
    await expect(page.getByTestId('schedule')).toHaveCount(0);
    expect(await focusedTestId(page)).toBe('tv-ch-0');
    // The drawer lists Favourites now.
    await press(page, 'ArrowLeft', 1, 400);
    await expect(page.getByTestId('live-rail-fav')).toBeVisible();
    // Menu on a group: hide it; it leaves the drawer.
    for (let i = 0; i < 20 && !/^live-rail-g:/.test((await focusedTestId(page)) ?? ''); i++)
      await press(page, 'ArrowDown', 1, 150);
    const group = (await focusedTestId(page))!;
    await press(page, 'm', 1, 400);
    await expect(page.getByTestId('tv-cat-menu')).toBeVisible();
    await shot(page, 'T14-category-menu');
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId(group)).toHaveCount(0);
    expect((await stats()).streamOpens).toBe(0);
  });

  test('T16. a category locked with the profile PIN leaves All channels; opening it asks the PIN, then shows it; nothing opens', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await restartWith(page, () =>
      putKv(page, 'app:profiles', { ...SET_UP, list: [{ ...SET_UP.list[0], pin: '2468' }] }),
    );
    await resetStats();
    await openTv(page);
    const count = async (id: string): Promise<number> =>
      Number(/(\d[\d.,]*)\s*$/.exec(await page.getByTestId(id).innerText())![1]!.replace(/\D/g, ''));
    const all = (await page.locator('[data-testid^="live-rail-all:"]').first().getAttribute('data-testid'))!;
    const before = await count(all);
    // A held press (Menu) on a group: Lock with PIN, the profile's PIN.
    for (let i = 0; i < 20 && !/^live-rail-g:/.test((await focusedTestId(page)) ?? ''); i++)
      await press(page, 'ArrowDown', 1, 150);
    const group = (await focusedTestId(page))!;
    const name = (await page.getByTestId(group).innerText()).split('\n')[0]!.trim();
    const size = await count(group);
    await press(page, 'm', 1, 400);
    for (let i = 0; i < 5 && (await focusedTestId(page)) !== 'tv-cat-menu-lock'; i++)
      await press(page, 'ArrowDown', 1, 150);
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('pin-dialog')).toBeVisible();
    await page.keyboard.type('2468');
    // Done, then OK (the focus is on it).
    await press(page, 'Enter', 1, 300);
    await expect.poll(() => focusedTestId(page)).toBe('pin-ok');
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('pin-dialog')).toHaveCount(0);
    // Still listed, with its lock; its channels are gone from All channels.
    await expect(page.getByTestId(group.replace('live-rail-', 'live-rail-lock-'))).toBeVisible();
    await expect.poll(() => count(all)).toBe(before - size);
    await shot(page, 'T16-locked');
    // Choosing it asks the PIN: a wrong one says so, the right one shows its channels.
    await expect.poll(() => focusedTestId(page)).toBe(group);
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('pin-dialog')).toBeVisible();
    await page.keyboard.type('1111');
    // Done, then OK.
    await press(page, 'Enter', 1, 300);
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('pin-dialog')).toContainText('Wrong PIN');
    await shot(page, 'T16-pin');
    await page.getByTestId('pin-input').fill('2468');
    await press(page, 'Enter', 1, 300);
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('pin-dialog')).toHaveCount(0);
    await expect.poll(() => focusedTestId(page)).toBe('tv-ch-0');
    await expect(page.getByTestId('tv-drawer')).toHaveCount(0);
    await expect(page.locator('[data-testid="tv-categories"], [data-testid="tv-category-title"]')).toContainText(name);
    await expect(page.getByTestId('tv-row-0')).toBeVisible();
    // Open this session: All channels has them again.
    await press(page, 'ArrowLeft', 1, 400);
    await expect.poll(() => count(all)).toBe(before);
    expect((await stats()).streamOpens).toBe(0);
  });

  test('7. Search finds a title and a channel', async ({ page }) => {
    const name = await aMovieName();
    await openApp(page);
    await addPanel(page);
    await openSection(page, 'search');
    await expect(page.getByTestId('screen-search')).toBeVisible();
    await page.getByTestId('search-input').fill(name);
    // The exact title first.
    await expect(page.getByTestId('card-search-row-top-0')).toHaveAttribute('aria-label', name, { timeout: 20_000 });
    await page.getByTestId('search-input').fill('Aurora');
    await expect(page.getByTestId('card-search-row-ch-0')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('card-search-row-ch-0')).toContainText('Aurora');
    await page.getByTestId('card-search-row-ch-0').click();
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await expectVideoPlays(page, 1);
    await oneStream();
  });

  test("7b. the rail's Search from a TV category: everything, no chip; a typed number finds its channel", async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await openTv(page);
    // A group of the panel, opened (Down past Favourites, Recent and All channels).
    for (let i = 0; i < 8 && !/^live-rail-g:/.test((await focusedTestId(page)) ?? ''); i++)
      await press(page, 'ArrowDown');
    await press(page, 'Enter', 1, 600);
    await openSection(page, 'search');
    await expect(page.getByTestId('search-scope')).toHaveCount(0);
    await page.getByTestId('search-input').fill('7');
    await expect(page.getByTestId('card-search-row-ch-0')).toContainText(/^7 /, { timeout: 20_000 });
    await shot(page, '7b-search-channels');
    expect((await stats()).streamOpens).toBe(0);
  });

  test("7c. keys: Search's switch › Channels: only channels; a name typed, OK on its channel plays it", async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await openSection(page, 'search');
    await expect(page.getByTestId('card-search-row-trending-0')).toBeVisible();
    // The field has the focus; Down: the switch (Movies); Right to its end, Channels; OK.
    await press(page, 'ArrowDown', 1, 300);
    expect(await focusedTestId(page)).toBe('search-type-movie');
    for (let i = 0; i < 4 && (await focusedTestId(page)) !== 'search-type-channels'; i++)
      await press(page, 'ArrowRight', 1, 250);
    expect(await focusedTestId(page)).toBe('search-type-channels');
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('search-type-channels')).toHaveAttribute('aria-checked', 'true');
    // The switch says it: no chip until something is typed.
    await expect(page.getByTestId('search-scope')).toHaveCount(0);
    await expect(page.getByTestId('search-f-sort')).toHaveCount(0);
    await expect(page.getByTestId('card-search-row-trending-0')).toHaveCount(0);
    expect(await focusedTestId(page)).toBe('search-type-channels');
    await shot(page, '7c-search-switch-channels');
    // Back: the field; a name typed.
    await press(page, 'Escape', 1, 300);
    expect(await focusedTestId(page)).not.toMatch(/^search-/);
    await press(page, 'Enter', 1, 200);
    await page.keyboard.type('Aurora', { delay: 30 });
    await press(page, 'Escape', 1, 300);
    await expect(page.getByTestId('card-search-row-ch-0')).toContainText('Aurora', { timeout: 20_000 });
    await expect(page.getByTestId('card-search-row-top-0')).toHaveCount(0);
    await expect(page.getByTestId('search-scope')).toHaveText('Channels');
    await expect(page.getByTestId('card-search-row-movies-0')).toHaveCount(0);
    for (let i = 0; i < 8 && (await focusedTestId(page)) !== 'card-search-row-ch-0'; i++)
      await press(page, 'ArrowDown');
    expect(await focusedTestId(page)).toBe('card-search-row-ch-0');
    await shot(page, '7c-search-channels-typed');
    expect((await stats()).streamOpens).toBe(0);
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await expectVideoPlays(page, 1);
    await oneStream();
  });

  test('L16. player: digits open a channel by number at rest; "0" goes back to the previous one', async ({ page }) => {
    await openApp(page);
    await addPanel(page);
    await openTv(page);
    await toRows(page);
    await press(page, 'Enter', 1, 400);
    await expectVideoPlays(page, 1);
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('screen-player')).toBeVisible();
    // A channel's quality is its picture's own, whatever its name says.
    await expect(page.getByTestId('player-name')).toContainText(await pictureQuality(page));
    const first = (await page.getByTestId('player-name').innerText()).trim();
    await shot(page, 'L16-quality', false);
    await resetStats();
    // The new channel's stream answers late: while it opens, the name line is already the new channel's, its logo too.
    await page.route(/\/live\/.*\.(ts|m3u8)/, async (r) => {
      await new Promise((go) => setTimeout(go, 2500));
      await r.fallback();
    });
    await press(page, '1', 1, 100);
    await press(page, '2', 1, 100);
    await expect(page.getByTestId('live-number')).toContainText('12');
    await expect(page.getByTestId('player-name')).toContainText('12');
    await shot(page, 'L16-zapping', false);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await expect.poll(async () => (await stats()).streamOpens, { timeout: 10_000 }).toBe(1);
    await expectVideoPlays(page, 1);
    await press(page, '0', 1, 100);
    await expect.poll(async () => (await stats()).streamOpens, { timeout: 10_000 }).toBe(2);
    await expect.poll(async () => (await page.getByTestId('player-name').innerText()).trim()).toBe(first);
    await expectVideoPlays(page, 1);
    await oneStream();
  });

  test('L22. live controls by remote: pause keeps the one connection, behind live, Rewind and Back to live in what it holds, CH buttons', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await openTv(page);
    await toRows(page);
    await resetStats();
    await press(page, 'Enter', 1, 400);
    await expectVideoPlays(page, 1);
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('screen-player')).toBeVisible();
    // Opens since the channel first played (in Live's preview).
    const opens = async (): Promise<number> => (await stats()).streamOpens - 1;
    const paused = () => page.evaluate(() => document.querySelector('video')!.paused);

    await test.step('OK shows the controls on play/pause; OK pauses: the stream stays open, behind live grows', async () => {
      // Back hides the controls (as they fade by themselves after a while).
      if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity !== '0'))
        await press(page, 'Escape', 1, 300);
      await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '0');
      await press(page, 'Enter', 1, 400);
      await expect.poll(() => focusedTestId(page)).toBe('player-playpause');
      await expect(page.getByTestId('player-live')).toBeVisible();
      await expect(page.getByTestId('player-restart')).toBeVisible();
      await expect(page.getByTestId('player-prev-ch')).toBeVisible();
      await expect(page.getByTestId('player-next-ch')).toBeVisible();
      await shot(page, 'L22-live-controls');
      await press(page, 'Enter', 1, 400);
      expect(await paused()).toBe(true);
      await expect(page.getByTestId('player-behind')).toHaveText(/^−0:/, { timeout: 5000 });
      await expect(page.getByTestId('player-behind')).toHaveText(/^−0:1\d$/, { timeout: 20_000 });
      await expect(page.getByTestId('player-tolive')).toBeVisible();
      // The stream waits on the server, still open.
      const s = await stats();
      expect(s.inFlight.streams).toBe(1);
      expect(await opens()).toBe(0);
      await shot(page, 'L22-paused-behind');
    });

    await test.step('the Play/Pause key plays on from where it stopped, still behind live; Rewind goes back 10 s in what it holds', async () => {
      await remote(page, 'MediaPlayPause');
      expect(await paused()).toBe(false);
      await expectVideoPlays(page, 1);
      await expect(page.getByTestId('player-behind')).toBeVisible();
      // The stream holds what played since it opened: 10 s of it, for a whole step back.
      const time = () => page.evaluate(() => document.querySelector('video')!.currentTime);
      await expect.poll(time, { timeout: 20_000 }).toBeGreaterThan(10);
      const t0 = await time();
      await remote(page, 'MediaRewind', 800);
      const t1 = await page.evaluate(() => document.querySelector('video')!.currentTime);
      expect(t1).toBeLessThan(t0 - 7);
      await expectVideoPlays(page, 1);
      expect(await opens()).toBe(0);
    });

    await test.step('Back to live: a seek to what the stream holds, no new connection', async () => {
      await toButton(page, 'player-tolive', 'ArrowRight');
      await shot(page, 'L22-tolive');
      await press(page, 'Enter', 1, 800);
      await expect(page.getByTestId('player-live')).toBeVisible();
      await expect(page.getByTestId('player-tolive')).toHaveCount(0);
      await expect.poll(() => focusedTestId(page)).toBe('player-playpause');
      await expectVideoPlays(page, 1);
      expect(await opens()).toBe(0);
      expect((await stats()).maxStreams).toBe(1);
    });

    await test.step('the next and previous channel buttons zap, one stream at a time', async () => {
      const name = (await page.getByTestId('player-name').innerText()).trim();
      await toButton(page, 'player-next-ch', 'ArrowRight');
      await press(page, 'Enter', 1, 300);
      await expect.poll(opens).toBe(1);
      await expect.poll(async () => (await page.getByTestId('player-name').innerText()).trim()).not.toBe(name);
      await expectVideoPlays(page, 1);
      await toButton(page, 'player-prev-ch', 'ArrowLeft');
      await press(page, 'Enter', 1, 300);
      await expect.poll(opens).toBe(2);
      await expect.poll(async () => (await page.getByTestId('player-name').innerText()).trim()).toBe(name);
      await expectVideoPlays(page, 1);
      await oneStream();
    });
  });

  test('L21. catch-up, once each: Restart plays the programme on air from its start, Back to live opens the channel after it closed; in the full screen guide OK on a programme that ended', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await openTv(page);
    // GRANITO UNO HD keeps its programmes (catch-up): found with Search from TV, played full screen.
    await searchChannel(page, 'granito uno hd', 'GRANITO UNO HD');
    await expectVideoPlays(page, 1);
    const opens = async (): Promise<number> => (await stats()).streamOpens;
    const base = await opens();
    const shifts = await timeshifts();
    await toButton(page, 'player-restart', 'ArrowLeft');
    await press(page, 'Enter', 1, 300);
    await expect.poll(opens).toBe(base + 1);
    expect(await timeshifts()).toBe(shifts + 1);
    await expectVideoPlays(page, 1);
    await toButton(page, 'player-tolive', 'ArrowRight');
    await shot(page, 'L21-catchup');
    await press(page, 'Enter', 1, 300);
    await expect.poll(opens).toBe(base + 2);
    await expect(page.getByTestId('player-live')).toBeVisible();
    await expectVideoPlays(page, 1);
    await oneStream();

    await resetStats();
    const before = await timeshifts();
    await press(page, 'g', 1, 600);
    await expect.poll(() => focusedTestId(page)).toMatch(/^ov-prog-/);
    await shot(page, 'L21-channels');
    await press(page, 'ArrowLeft', 1, 300);
    await press(page, 'ArrowUp', 1, 300);
    await press(page, 'Enter', 1, 600);
    await expect(page.locator('[data-testid^="ov-day-"][aria-selected="true"]')).toHaveText('Yesterday');
    await expect.poll(() => focusedTestId(page)).toBe('ov-prog-0');
    expect((await stats()).streamOpens).toBe(0);
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('channels')).toHaveCount(0);
    await expect.poll(async () => (await stats()).streamOpens).toBe(1);
    await expectVideoPlays(page, 1);
    expect(await timeshifts()).toBe(before + 1);
    await oneStream();
  });
});
