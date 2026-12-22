// The player as a user meets it when a stream misbehaves or brings its own subtitles: a live channel that stops sending
// (a stuck panel), and a Jellyfin film with a subtitle file on the server; the Up Next card at the end of an episode, by
// remote and by touch (over its credits only a Next episode button), and the next episode it leaves on Home's Continue
// watching; a paused film or episode with its synopsis and the time it ends; touch gestures; the Episodes and Sources
// panels. At 1920×1080 (390×844 and 844×390 for @phone), against the mocks.
import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import {
  addPanel,
  addSource,
  expectVideoPlays,
  focusedTestId,
  mock,
  mockSegments,
  openApp,
  openSettings,
  openSection,
  press,
  quiet,
  resetStats,
  shot,
  stats,
  waitSynced,
} from './helpers';

test.use({ viewport: { width: 1920, height: 1080 } });

const videoTime = (page: Page): Promise<number> => page.evaluate(() => document.querySelector('video')!.currentTime);

test('a live channel that stops sending ends after 20 s as "no answer", with Try again focused and nothing held', async ({
  page,
}) => {
  await openApp(page);
  await resetStats();
  // The panel sends for 3 s, then nothing, and keeps the connection open. At about the stream's own rate (1 Mbps, the
  // fixture is 0.9): with the mock's default 4 Mbps those 3 s would hold ~18 s of picture.
  await addPanel(page, 'click', 'tsstall=3000;drip=1000');
  // By remote, as a TV user (the focus and its ring, which a mouse never shows, go where the error screen puts them):
  // Search's field, the name typed, Back out of the field, down to the channel, OK.
  await openSection(page, 'search');
  await press(page, 'Enter', 1, 200);
  await page.keyboard.type('Aurora', { delay: 30 });
  await press(page, 'Escape', 1, 300);
  await expect(page.getByTestId('card-search-row-ch-0')).toBeVisible({ timeout: 20_000 });
  for (let i = 0; i < 5 && (await focusedTestId(page)) !== 'card-search-row-ch-0'; i++) await press(page, 'ArrowDown');
  await press(page, 'Enter', 1, 400);
  await expect(page.getByTestId('screen-player')).toBeVisible();
  await expectVideoPlays(page, 1);
  const playing = Date.now();

  // The picture stops with the data: the player waits.
  await expect
    .poll(
      async () => {
        const a = await videoTime(page);
        await page.waitForTimeout(1000);
        return (await videoTime(page)) - a;
      },
      { timeout: 15_000 },
    )
    .toBe(0);
  await expect(page.getByTestId('player-error')).toHaveCount(0);
  expect((await stats()).inFlight.streams).toBe(1);
  // 3 s into the wait the user is told why the picture stands still.
  await expect(page.getByTestId('player-waiting')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('player-waiting')).toHaveText('Waiting for the stream…');
  await shot(page, 'player-waiting');

  // 20 s without a picture: the stream is closed and the user is told, with Try again ready for OK.
  await expect(page.getByTestId('player-error')).toBeVisible({ timeout: 30_000 });
  expect(Date.now() - playing).toBeGreaterThan(19_000);
  await expect(page.getByTestId('player-error')).toContainText('Your provider did not answer');
  await expect.poll(() => focusedTestId(page)).toBe('player-retry');
  await expect.poll(async () => (await stats()).inFlight.streams).toBe(0);
  await shot(page, 'player-network');
  const s = await stats();
  expect(s.streamOpens).toBe(1); // nothing was opened again by itself
  expect(s.maxStreams).toBeLessThanOrEqual(1);
});

// ── Up Next ──
// The panel's episodes are the 20 s fixture: the test jumps the <video> to its last second instead of waiting.

/** Opens the first series' first episode from its title page and waits for the picture. `keys`: on the title page
 *  the remote goes down to the episode and presses OK. */
async function playFirstEpisode(page: Page, keys = false): Promise<void> {
  // Series: its rail section, or a phone's Browse on its Series side.
  if (await page.getByTestId('menu-series').count()) {
    await page.getByTestId('menu-series').click();
    await page.getByTestId('card-browse-trending-0').click();
  } else {
    await page.getByTestId('menu-browse').click();
    await page.getByTestId('browse-to-series').click();
    await page.getByTestId('card-browse-series-trending-0').click();
  }
  await expect(page.getByTestId('screen-title')).toBeVisible();
  await expect(page.getByTestId('title-ep-0')).toBeVisible({ timeout: 30_000 });
  if (keys) {
    await quiet(page);
    for (let i = 0; i < 8 && (await focusedTestId(page)) !== 'title-ep-0'; i++) await press(page, 'ArrowDown', 1, 400);
    expect(await focusedTestId(page)).toBe('title-ep-0');
    await press(page, 'Enter', 1, 0);
  } else await page.getByTestId('title-ep-0').click();
  await expect(page.getByTestId('screen-player')).toBeVisible();
  await expectVideoPlays(page, 1);
}

/** Jumps to the last second of what plays and waits for the Up Next card. Returns the next episode's "S1 E2" code. */
async function endEpisode(page: Page): Promise<string> {
  await page.evaluate(() => {
    const v = document.querySelector('video')!;
    v.currentTime = Math.max(0, v.duration - 0.5);
  });
  await expect(page.getByTestId('player-upnext')).toBeVisible({ timeout: 15_000 });
  const name = (await page.getByTestId('player-upnext-name').textContent())!;
  const code = /^S\d+ E\d+/.exec(name);
  expect(code).not.toBeNull();
  return code![0];
}

/** The player shows `code` as the episode that plays, and the picture moves. */
async function expectEpisode(page: Page, code: string): Promise<void> {
  await expect(page.getByTestId('player-upnext')).toHaveCount(0);
  await expect(page.getByTestId('player-episode')).toContainText(code, { timeout: 30_000 });
  await expectVideoPlays(page, 1);
}

test('Up Next by remote: the card counts down and plays the next episode at 0, OK plays it at once, Back returns to the title page; none after the last episode', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await openApp(page);
  await resetStats();
  await addPanel(page);
  // The mock's first series has two episodes.
  await playFirstEpisode(page, true);
  // The end: the card, with Play now focused (no key spent on showing the HUD), counting from 10.
  const second = await endEpisode(page);
  const shownAt = Date.now();
  await expect.poll(() => focusedTestId(page)).toBe('player-upnext-play');
  await expect(page.getByTestId('player-upnext-countdown')).toHaveText(/^Starts in (10|9) s$/);
  await expect(page.getByTestId('player-upnext')).toContainText('Next episode');
  await expect(page.getByTestId('player-hud')).toHaveCount(0);
  await shot(page, 'player-upnext');
  await expect(page.getByTestId('player-upnext-countdown')).toHaveText('Starts in 7 s', { timeout: 5000 });
  // At 0 it plays, never before.
  const opens = (await stats()).streamOpens;
  await expectEpisode(page, second);
  expect(Date.now() - shownAt).toBeGreaterThan(9_000);
  expect((await stats()).streamOpens).toBe(opens + 1);
  // The last episode: no card, back to the title page.
  await page.evaluate(() => {
    const v = document.querySelector('video')!;
    v.currentTime = Math.max(0, v.duration - 0.5);
  });
  await expect(page.getByTestId('screen-title')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('screen-player')).toHaveCount(0);

  // OK on the card plays at once (the episode by remote too: a mouse shows no focus ring).
  await quiet(page);
  for (let i = 0; i < 8 && (await focusedTestId(page)) !== 'title-ep-0'; i++) await press(page, 'ArrowDown', 1, 400);
  expect(await focusedTestId(page)).toBe('title-ep-0');
  await press(page, 'Enter', 1, 0);
  await expectVideoPlays(page, 1);
  await endEpisode(page);
  await expect.poll(() => focusedTestId(page)).toBe('player-upnext-play');
  const okAt = Date.now();
  await press(page, 'Enter', 1, 0);
  await expectEpisode(page, second);
  expect(Date.now() - okAt).toBeLessThan(8_000);
  await press(page, 'Escape', 1, 300);
  if (await page.getByTestId('screen-player').count()) await press(page, 'Escape', 1, 300);
  await expect(page.getByTestId('screen-title')).toBeVisible();

  // Back cancels: the title page, and nothing plays later.
  await quiet(page);
  for (let i = 0; i < 8 && (await focusedTestId(page)) !== 'title-ep-0'; i++) await press(page, 'ArrowDown', 1, 400);
  await press(page, 'Enter', 1, 0);
  await expectVideoPlays(page, 1);
  await endEpisode(page);
  const shown = Date.now();
  await expect.poll(() => focusedTestId(page)).toBe('player-upnext-play');
  // Left moves to Cancel (on the left of Play now) and stays on the card (it holds the remote).
  await press(page, 'ArrowLeft', 1, 300);
  expect(await focusedTestId(page)).toBe('player-upnext-cancel');
  await press(page, 'ArrowLeft', 1, 300);
  expect(await focusedTestId(page)).toBe('player-upnext-cancel');
  await press(page, 'Escape', 1, 0);
  await expect(page.getByTestId('screen-title')).toBeVisible();
  await expect(page.getByTestId('screen-player')).toHaveCount(0);
  const after = (await stats()).streamOpens;
  // Past the end of the card's 10 s countdown.
  await page.waitForTimeout(shown + 11_000 - Date.now());
  await expect(page.getByTestId('screen-player')).toHaveCount(0);
  await expect(page.getByTestId('screen-title')).toBeVisible();
  const s = await stats();
  expect(s.streamOpens).toBe(after);
  expect(s.inFlight.streams).toBe(0);
  expect(s.maxStreams).toBeLessThanOrEqual(1);
  await shot(page, 'player-upnext-cancelled', false);
});

test('Over the credits the episode plays on: Next episode in Skip’s place, nothing takes the screen; OK plays it, Back hides it and the card comes only at the end', async ({
  page,
}) => {
  test.setTimeout(120_000);
  // The page's media controls (the browser's previous track), to go back to an episode that ended.
  await page.addInitScript(() => {
    const w = window as unknown as { __media: Record<string, (() => void) | null> };
    w.__media = {};
    const ms = navigator.mediaSession;
    const set = ms.setActionHandler.bind(ms);
    ms.setActionHandler = (a, h) => {
      w.__media[a] = h as (() => void) | null;
      set(a, h);
    };
  });
  await openApp(page);
  await resetStats();
  await addPanel(page);
  await mockSegments(page, SEGMENTS);
  await playFirstEpisode(page, true);
  const toCredits = () =>
    page.evaluate((at) => {
      document.querySelector('video')!.currentTime = at;
    }, SEGMENTS.credits[0] + 0.2);
  // The credits: the button alone (the HUD hidden) and focused, the picture moving, no card.
  await toCredits();
  const alone = page.getByTestId('player-skip-alone');
  await expect(alone).toBeVisible({ timeout: 10_000 });
  await expect(alone).toContainText('Next episode');
  await expect.poll(() => focusedTestId(page)).toBe('player-skip');
  expect(await page.getByTestId('player-upnext').count()).toBe(0);
  const t0 = await videoTime(page);
  await expect.poll(() => videoTime(page)).toBeGreaterThan(t0 + 0.5);
  expect(await page.getByTestId('player-upnext').count()).toBe(0);
  await shot(page, 'player-credits-next', false);
  // OK plays the next episode at once (before this one could end and count down), with one stream.
  const opens = (await stats()).streamOpens;
  const okAt = Date.now();
  await press(page, 'Enter', 1, 0);
  await expect(page.getByTestId('player-episode')).toContainText('S1 E2', { timeout: 6_000 });
  expect(Date.now() - okAt).toBeLessThan(6_000);
  await expectEpisode(page, 'S1 E2');
  expect((await stats()).streamOpens).toBe(opens + 1);
  // Back over the credits hides the button; the episode plays to its end, and only then the card.
  await press(page, 'Escape', 1, 300);
  if (await page.getByTestId('screen-player').count()) await press(page, 'Escape', 1, 300);
  await expect(page.getByTestId('screen-title')).toBeVisible();
  await quiet(page);
  for (let i = 0; i < 8 && (await focusedTestId(page)) !== 'title-ep-0'; i++) await press(page, 'ArrowDown', 1, 400);
  await press(page, 'Enter', 1, 0);
  await expectVideoPlays(page, 1);
  await toCredits();
  await expect(alone).toBeVisible({ timeout: 10_000 });
  await press(page, 'Escape', 1, 0);
  await expect(alone).toHaveCount(0);
  await expect(page.getByTestId('screen-player')).toBeVisible();
  expect(await page.getByTestId('player-upnext').count()).toBe(0);
  await expect(page.getByTestId('player-upnext')).toBeVisible({ timeout: 15_000 });
  expect(await videoTime(page)).toBeGreaterThan(SEGMENTS.credits[1] - 1.5);
  // Its next episode, then this one again: it plays from its start with no card (the card was its end's).
  await expect.poll(() => focusedTestId(page)).toBe('player-upnext-play');
  await press(page, 'Enter', 1, 0);
  await expectEpisode(page, 'S1 E2');
  await page.evaluate(() => (window as unknown as { __media: Record<string, () => void> }).__media.previoustrack!());
  await expectEpisode(page, 'S1 E1');
  await expectVideoPlays(page, 1);
  expect(await page.getByTestId('player-upnext').count()).toBe(0);
  expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
});

// ── Continue watching after an episode ends ──

/** The first Continue watching card's caption line: "S1 E2 · Next episode" (no minutes left: it starts from 0). */
async function expectNextCard(page: Page, code: string): Promise<void> {
  const card = page.getByTestId('card-home-continue-0');
  await expect(card.locator('div[dir="auto"]', { hasText: 'Next episode' }).last()).toHaveText(
    `${code} · Next episode`,
  );
}

/** Back from a playing episode: the first press hides the HUD when it shows, the next reaches Home. */
async function backHome(page: Page): Promise<void> {
  if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity !== '0')) {
    await press(page, 'Escape', 1, 300);
    await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '0');
    await expect(page.getByTestId('screen-player')).toBeVisible();
  }
  await press(page, 'Escape', 1, 300);
  await expect(page.getByTestId('screen-player')).toHaveCount(0);
  await expect(page.getByTestId('screen-home')).toBeVisible();
}

// ── Skip segments ──
// The databases are answered by mockSegments (the 20 s episodes: an intro at 2–14 s, credits at 16–20 s).
const SEGMENTS = { intro: [2, 14] as [number, number], credits: [16, 20] as [number, number] };

test("the browser's own controls (its picture-in-picture window, media keys): 10 s steps over a title, the next and previous episodes", async ({
  page,
}) => {
  // What the page gives the browser's media controls, by action.
  await page.addInitScript(() => {
    const w = window as unknown as { __media: Record<string, (() => void) | null> };
    w.__media = {};
    const ms = navigator.mediaSession;
    const set = ms.setActionHandler.bind(ms);
    ms.setActionHandler = (a, h) => {
      w.__media[a] = h as (() => void) | null;
      set(a, h);
    };
  });
  const has = (a: string) =>
    page.evaluate((x) => !!(window as unknown as { __media: Record<string, unknown> }).__media[x], a);
  await openApp(page);
  await addPanel(page);
  await playFirstEpisode(page);
  const run = (a: string) =>
    page.evaluate((x) => (window as unknown as { __media: Record<string, () => void> }).__media[x]!(), a);
  await expect.poll(() => has('nexttrack')).toBe(true);
  expect(await has('previoustrack')).toBe(false); // the first episode
  expect(await has('seekforward')).toBe(true);
  expect(await has('pause')).toBe(true);
  await run('nexttrack');
  await expectEpisode(page, 'S1 E2');
  // The mock's first series has two episodes: the last one has no next, and a previous.
  await expect.poll(() => has('nexttrack')).toBe(false);
  await expect.poll(() => has('previoustrack')).toBe(true);
  await run('previoustrack');
  await expectEpisode(page, 'S1 E1');
});

test('Settings › Skip intros automatically: the intro goes by with no press', async ({ page }) => {
  test.setTimeout(120_000);
  await openApp(page);
  await addPanel(page);
  await mockSegments(page, SEGMENTS);
  await openSettings(page);
  await page.getByRole('tab', { name: 'Playback' }).click();
  const line = page.getByTestId('settings-auto-skip');
  await expect(line).toHaveAttribute('aria-checked', 'false');
  await line.click();
  await expect(line).toHaveAttribute('aria-checked', 'true');
  await shot(page, 'player-skip-setting');
  await playFirstEpisode(page);
  await expect.poll(() => videoTime(page), { timeout: 15_000 }).toBeGreaterThanOrEqual(13.5);
  expect(await page.getByTestId('player-skip').count()).toBe(0);
  expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
});

test('Continue watching by remote: an ended episode leaves its next one, played from the start by the card or the hero', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await openApp(page);
  await resetStats();
  await addPanel(page);
  await playFirstEpisode(page, true);
  const second = await endEpisode(page);
  // Back on the card: the title page; then Home.
  await press(page, 'Escape', 1, 0);
  await expect(page.getByTestId('screen-title')).toBeVisible();
  await openSection(page, 'home');
  await expect(page.getByTestId('screen-home')).toBeVisible();
  await expectNextCard(page, second);
  await press(page, 'ArrowDown', 1, 400);
  expect(await focusedTestId(page)).toBe('card-home-continue-0');
  // The hero follows the card: Play, not Resume, the next episode.
  await expect(page.getByTestId('home-play')).toContainText(`Play · ${second}`);
  await shot(page, 'continue-next-tv');
  // OK plays it from its start, with one stream.
  let opens = (await stats()).streamOpens;
  await press(page, 'Enter', 1, 0);
  await expectEpisode(page, second);
  expect(await videoTime(page)).toBeLessThan(8);
  expect((await stats()).streamOpens).toBe(opens + 1);
  expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
  // Back to Home: a few seconds of it change nothing.
  await backHome(page);
  await expectNextCard(page, second);
  await expect.poll(() => focusedTestId(page)).toBe('card-home-continue-0');
  // The hero's Play plays it from its start too.
  await press(page, 'ArrowUp', 1, 400);
  await expect.poll(() => focusedTestId(page)).toBe('home-play');
  await expect(page.getByTestId('home-play')).toContainText(`Play · ${second}`);
  opens = (await stats()).streamOpens;
  await press(page, 'Enter', 1, 0);
  await expectEpisode(page, second);
  expect(await videoTime(page)).toBeLessThan(8);
  expect((await stats()).streamOpens).toBe(opens + 1);
  expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
  await backHome(page);
  // (A held OK on the card takes the series off the row: home.spec.ts H9.)
  await expectNextCard(page, second);
  expect((await stats()).inFlight.streams).toBe(0);
});

// ── Touch gestures ──

test.describe('Player gestures on a phone', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  test('@phone double taps seek 10 s on the same stream (in the middle they pause), a held finger plays at 2× (kept when slid up), a drag scrubs, the right side sets the volume, the lock leaves only the tap', async ({
    page,
  }) => {
    test.skip(test.info().project.name === 'webkit-iphone', 'Safari on the web refuses the progressive file');
    test.setTimeout(120_000);
    const W = 844,
      H = 390;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const video = () =>
      page.evaluate(() => {
        const v = document.querySelector('video')!;
        return { t: v.currentTime, rate: v.playbackRate, volume: v.volume, src: v.src };
      });
    const hudHidden = () => expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '0', { timeout: 10_000 });

    await openApp(page);
    await resetStats();
    await addPanel(page);
    await playFirstEpisode(page);
    const { src } = await video();
    await hudHidden();

    // Double tap on the right: +10 s, with the ripple; again on the left: back.
    const t0 = (await video()).t;
    await page.touchscreen.tap(W * 0.85, H / 2);
    await page.touchscreen.tap(W * 0.85, H / 2);
    await expect(page.getByTestId('player-ripple')).toHaveText('+10 s');
    await expect.poll(async () => (await video()).t).toBeGreaterThan(t0 + 8);
    await shot(page, 'player-gesture-seek');
    await expect(page.getByTestId('player-ripple')).toHaveCount(0);
    const t1 = (await video()).t;
    await page.touchscreen.tap(W * 0.15, H / 2);
    await page.touchscreen.tap(W * 0.15, H / 2);
    await expect(page.getByTestId('player-ripple')).toHaveText('−10 s');
    await expect.poll(async () => (await video()).t).toBeLessThan(t1 - 5);
    await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '0'); // double taps leave the HUD alone
    expect((await video()).src).toBe(src);

    // A held finger: 2× until it lifts.
    await touch('touchStart', W / 2, H / 2);
    await expect.poll(async () => (await video()).rate).toBe(2);
    await expect(page.getByTestId('player-fast')).toBeVisible();
    await shot(page, 'player-gesture-fast', false);
    await touch('touchEnd');
    await expect.poll(async () => (await video()).rate).toBe(1);
    await expect(page.getByTestId('player-fast')).toHaveCount(0);
    // Held and slid up: 2× stays after the finger lifts; a tap on its pill ends it.
    await touch('touchStart', W / 2, H / 2);
    await expect.poll(async () => (await video()).rate).toBe(2);
    for (let i = 1; i <= 4; i++) await touch('touchMove', W / 2, H / 2 - 20 * i);
    await expect(page.getByTestId('player-fast')).toContainText('2× kept');
    await touch('touchEnd');
    await page.waitForTimeout(300);
    expect((await video()).rate).toBe(2);
    await shot(page, 'player-gesture-fast-kept', false);
    await page.getByTestId('player-fast').tap();
    await expect.poll(async () => (await video()).rate).toBe(1);
    await expect(page.getByTestId('player-fast')).toHaveCount(0);

    // A double tap in the middle pauses (the HUD stays up while paused); its play button plays again.
    await page.touchscreen.tap(W / 2, H / 2);
    await page.touchscreen.tap(W / 2, H / 2);
    await expect.poll(() => page.evaluate(() => document.querySelector('video')!.paused)).toBe(true);
    await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '1');
    await page.waitForTimeout(500);
    await page.getByTestId('player-playpause').tap();
    await expect.poll(() => page.evaluate(() => document.querySelector('video')!.paused)).toBe(false);
    await hudHidden();

    // A horizontal drag scrubs: where it goes shows while the finger moves, one seek when it lifts, the same stream.
    await page.evaluate(() => {
      const v = document.querySelector('video')!;
      v.currentTime = 2;
    });
    await page.waitForTimeout(300);
    const t3 = (await video()).t;
    await touch('touchStart', W * 0.3, H * 0.6);
    for (let i = 1; i <= 5; i++) await touch('touchMove', W * 0.3 + (W * 0.3 * i) / 5, H * 0.6);
    await expect(page.getByTestId('player-scrub-by')).toHaveText('+0:06');
    await shot(page, 'player-gesture-scrub', false);
    expect((await video()).t).toBeLessThan(t3 + 2); // nothing seeks while the finger moves
    await touch('touchEnd');
    await expect(page.getByTestId('player-scrub')).toHaveCount(0);
    await expect.poll(async () => (await video()).t).toBeGreaterThan(t3 + 5);
    expect((await video()).src).toBe(src);

    // A slide down on the right: the volume, with its level; the left (brightness) does nothing in a browser.
    await touch('touchStart', W * 0.8, H * 0.3);
    for (let i = 1; i <= 6; i++) await touch('touchMove', W * 0.8, H * 0.3 + (H * 0.4 * i) / 6);
    await expect(page.getByTestId('player-level')).toBeVisible();
    await shot(page, 'player-gesture-volume', false);
    await touch('touchEnd');
    expect((await video()).volume).toBeCloseTo(0.6, 1);
    await expect(page.getByTestId('player-level')).toHaveCount(0);
    await touch('touchStart', W * 0.2, H * 0.3);
    for (let i = 1; i <= 6; i++) await touch('touchMove', W * 0.2, H * 0.3 + (H * 0.4 * i) / 6);
    await expect(page.getByTestId('player-level')).toHaveCount(0);
    await touch('touchEnd');

    // The lock: no HUD, no gestures; a tap shows "Tap to unlock", which brings the HUD back.
    await page.touchscreen.tap(W / 2, H / 2);
    await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '1');
    await shot(page, 'player-gesture-hud', false);
    await page.getByTestId('player-lock').tap();
    await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '0');
    await expect(page.getByTestId('player-unlock')).toBeVisible();
    await shot(page, 'player-gesture-locked');
    await expect(page.getByTestId('player-unlock')).toHaveCount(0, { timeout: 5_000 });
    const t2 = (await video()).t;
    await page.touchscreen.tap(W * 0.85, H / 2);
    await page.touchscreen.tap(W * 0.85, H / 2);
    await expect(page.getByTestId('player-unlock')).toBeVisible();
    expect((await video()).t).toBeLessThan(t2 + 3); // no seek
    await expect(page.getByTestId('player-ripple')).toHaveCount(0);
    await page.getByTestId('player-unlock').tap();
    await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '1');

    expect((await video()).src).toBe(src);
    expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
  });
});

/** The mock's episodes last 20 s: paused (as a user may pause to browse), the one that plays does not end meanwhile. */
const pause = (page: Page): Promise<void> => page.evaluate(() => document.querySelector('video')!.pause());

/** The HUD's button `id` by remote: paused, the HUD stays with the focus on the bar; Up goes to the icons, Right
 *  to `id`. */
async function focusHudButton(page: Page, id: string): Promise<void> {
  await expect(page.getByTestId('player-position')).toBeVisible();
  await expect.poll(() => focusedTestId(page)).toBe('player-position');
  await shot(page, 'player-bar-focused'); // the ring around the bar, its knob inside it
  await press(page, 'ArrowUp', 1, 300);
  for (let i = 0; i < 5 && (await focusedTestId(page)) !== id; i++) await press(page, 'ArrowRight', 1, 300);
  expect(await focusedTestId(page)).toBe(id);
}

test('Episodes panel by remote: the episode that plays has its number sealed, the others a plain square', async ({
  page,
}) => {
  await openApp(page);
  await addPanel(page);
  await playFirstEpisode(page, true);
  await expect(page.getByTestId('player-episode')).toContainText('S1 E1');
  await pause(page);
  await focusHudButton(page, 'player-episodes');
  await press(page, 'Enter', 1, 0);
  await expect(page.getByTestId('player-episodes-sheet')).toBeVisible();
  await expect(page.getByTestId('player-ep-n-0-seal')).toBeVisible();
  await expect(page.getByTestId('player-ep-n-1')).toHaveText('2');
  await expect(page.locator('[data-testid^="player-ep-n-"][data-testid$="-seal"]')).toHaveCount(1);
  await shot(page, 'player-episodes-panel');
});

const fullScreen = (page: Page): Promise<boolean> => page.evaluate(() => !!document.fullscreenElement);
/** A click shows the HUD when it is hidden. */
async function showHud(page: Page): Promise<void> {
  if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity !== '1'))
    await page.getByTestId('player-tap').click();
  await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '1');
}

test('With a mouse the player stays in the window: F, the full screen button and a double-click turn it on and off, Esc leaves full screen before the player, and leaving the player leaves it', async ({
  page,
}) => {
  await openApp(page);
  await addPanel(page);
  await playFirstEpisode(page);
  await page.waitForTimeout(1000);
  expect(await fullScreen(page)).toBe(false);
  await page.keyboard.press('f');
  await expect.poll(() => fullScreen(page)).toBe(true);
  await page.keyboard.press('f');
  await expect.poll(() => fullScreen(page)).toBe(false);
  // The button, in the HUD's row; Esc then leaves full screen and the player stays.
  // On a busy machine the controls may leave between the two: shown again.
  await expect(async () => {
    await showHud(page);
    await page.getByTestId('player-fullscreen').click({ timeout: 1000 });
  }).toPass();
  await expect.poll(() => fullScreen(page)).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(() => fullScreen(page)).toBe(false);
  await expect(page.getByTestId('screen-player')).toBeVisible();
  // A double-click on the picture, on and off.
  await page.getByTestId('player-tap').dblclick();
  await expect.poll(() => fullScreen(page)).toBe(true);
  await page.getByTestId('player-tap').dblclick();
  await expect.poll(() => fullScreen(page)).toBe(false);
  await page.keyboard.press('f');
  await expect.poll(() => fullScreen(page)).toBe(true);
  await showHud(page);
  await page.getByTestId('player-back').click();
  await expect(page.getByTestId('screen-player')).toHaveCount(0);
  await expect.poll(() => fullScreen(page)).toBe(false);
});

test('Sources panel by remote: what the search found, the one that plays pinned; another source opens after the first closes', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await openApp(page);
  await resetStats();
  await addPanel(page);
  // A second source with the same shows: the mock's playlist.
  await addSource(page, `${mock()}/lists/catalog.m3u`);
  await waitSynced(page, 1);
  await playFirstEpisode(page, true);
  await expect(page.getByTestId('player-episode')).toContainText('S1 E1');
  await pause(page);
  await focusHudButton(page, 'player-sources');
  const before = await stats();
  await press(page, 'Enter', 1, 0);
  await expect(page.getByTestId('title-sources-sheet')).toBeVisible();
  await expect(page.getByTestId('title-src-pin')).toContainText('Playing');
  const other = page.locator('[data-testid^="title-src-1-"]').first();
  await expect(other).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => focusedTestId(page)).toBe('title-src-pin');
  await shot(page, 'player-sources-panel');
  // Showing it opened nothing.
  expect((await stats()).streamOpens).toBe(before.streamOpens);
  // Down to the playlist's first candidate, OK: it plays the same episode, after the panel's stream closed.
  for (let i = 0; i < 8 && (await focusedTestId(page))?.indexOf('title-src-1-') !== 0; i++)
    await press(page, 'ArrowDown', 1, 300);
  expect(await focusedTestId(page)).toMatch(/^title-src-1-/);
  await press(page, 'Enter', 1, 0);
  await expect(page.getByTestId('title-sources-sheet')).toHaveCount(0);
  await expect(page.getByTestId('player-episode')).toContainText('S1 E1');
  await expectVideoPlays(page, 1);
  await pause(page);
  const s = await stats();
  expect(s.streamOpens).toBe(before.streamOpens + 1);
  expect(s.maxStreams).toBeLessThanOrEqual(1);
  // Opened again, the panel pins the playlist's candidate as playing.
  await focusHudButton(page, 'player-sources');
  await press(page, 'Enter', 1, 0);
  await expect(page.getByTestId('title-src-pin')).toContainText('Playing');
  // (The playlist names it "… S01 E01", the panel "… - S01E01 - …".)
  await expect(page.getByTestId('title-src-pin')).toContainText('S01 E01');
  await shot(page, 'player-sources-panel-switched');
});
