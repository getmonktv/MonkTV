// The player as a user meets it when a stream misbehaves or brings its own subtitles: a live channel that stops sending
// (a stuck panel), and a Jellyfin film with a subtitle file on the server; the Up Next card at the end of an episode, by
// remote and by touch, and the next episode it leaves on Home's Continue watching. At 1920×1080 (390×844 and 844×390 for @phone), against the mocks.
import { expect, test, type Page } from '@playwright/test';
import {
  addPanel,
  addSource,
  expectVideoPlays,
  focusedTestId,
  openApp,
  openSection,
  press,
  resetStats,
  saveSettings,
  shot,
  stats,
} from './helpers';

test.use({ viewport: { width: 1920, height: 1080 } });

const videoTime = (page: Page): Promise<number> => page.evaluate(() => document.querySelector('video')!.currentTime);

/** OK held like a remote's: down, `ms`, up. */
async function holdOk(page: Page, ms = 800): Promise<void> {
  await page.keyboard.down('Enter');
  await page.waitForTimeout(ms);
  await page.keyboard.up('Enter');
}

test('a live channel that stops sending ends after 20 s as "no answer", with Try again focused and nothing held', async ({
  page,
}) => {
  await openApp(page);
  await resetStats();
  // The panel sends for 3 s, then nothing, and keeps the connection open. At about the stream's own rate (1 Mbps, the
  // fixture is 0.9): with the mock's default 4 Mbps those 3 s would hold ~18 s of picture.
  await addPanel(page, 'click', 'tsstall=3000;drip=1000');
  await openSection(page, 'search');
  await page.getByTestId('search-input').fill('Aurora');
  await page.getByTestId('search-ch-0').click();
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

test('a Jellyfin film: its subtitle file is listed, fetched only when picked, and shows on the video', async ({
  page,
}) => {
  const jellyfin = process.env.MONKTV_E2E_JELLYFIN!;
  const jf = async (): Promise<{ subtitle: number; stream: number }> => (await fetch(`${jellyfin}/__stats`)).json();
  // The mock library's films are "Mock Film n" with TMDB id 100000 + n: the catalog mock learns film 2.
  const film = {
    id: 100002,
    title: 'Mock Film 2',
    original_title: 'Mock Film 2',
    release_date: '1952-01-01',
    overview: 'A synthetic film.',
    runtime: 90,
    genres: [],
    poster_path: '/mock2.jpg',
  };
  await openApp(page);
  // Registered after the offline routes, so it answers first.
  await page.context().route(/^https:\/\/api\.themoviedb\.org\/3\/(movie\/100002|search\/(multi|movie))\b/, (r) => {
    const url = r.request().url();
    if (/\/movie\/100002\b/.test(url))
      return r.fulfill({
        json: {
          ...film,
          external_ids: { imdb_id: 'tt1000002' },
          credits: { cast: [], crew: [] },
          images: { logos: [], backdrops: [], posters: [] },
          translations: { translations: [] },
          alternative_titles: { titles: [] },
          videos: { results: [] },
          release_dates: { results: [] },
          recommendations: { results: [] },
          similar: { results: [] },
        },
      });
    return r.fulfill({
      json: {
        page: 1,
        results: /query=Mock/.test(url) ? [{ ...film, media_type: 'movie', vote_average: 7 }] : [],
        total_pages: 1,
        total_results: 1,
      },
    });
  });
  await addSource(page, jellyfin);
  // The form puts the keyboard on the first sign-in field by itself: type once it has.
  await expect(page.getByTestId('add-user')).toBeFocused();
  await page.getByTestId('add-user').fill('mock user');
  await page.getByTestId('add-pass').fill('p"ä,ss=1');
  await page.getByTestId('add-go').click();
  await expect(page.getByTestId('src-0')).toContainText('Mock JF', { timeout: 30_000 });
  await page.getByTestId('menu-search').click();
  await page.getByTestId('search-input').fill('Mock Film');
  await page.getByTestId('search-grid').getByText('Mock Film 2', { exact: true }).first().click();
  await page.getByTestId('title-sources').click();
  await page.locator('[data-testid^="title-src-0-"]').first().click();
  await expectVideoPlays(page, 1);

  if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity !== '1'))
    await page.getByTestId('player-tap').click();
  await page.getByTestId('player-tracks').click();
  await expect(page.getByTestId('player-tracks-sheet')).toContainText('Italiano');
  expect((await jf()).subtitle).toBe(0); // listed, not fetched
  await page.getByTestId('player-tracks-sheet').getByText('Italiano').click();
  await expect.poll(async () => (await jf()).subtitle).toBe(1);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('player-tracks-sheet')).toHaveCount(0);
  await page.evaluate(() => {
    const v = document.querySelector('video')!;
    v.currentTime = 1;
    void v.pause();
  });
  // The browser draws the cue over the video.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const t = Array.from(document.querySelector('video')!.textTracks).find((x) => x.mode === 'showing');
        return t && t.activeCues && t.activeCues.length ? (t.activeCues[0] as VTTCue).text : '';
      }),
    )
    .toBe('Sottotitolo di prova');
  await page.waitForTimeout(600);
  await shot(page, 'player-jellyfin-subtitle');
  expect((await jf()).subtitle).toBe(1); // fetched once
});

// ── Up Next ──
// The panel's episodes are the 20 s fixture: the test jumps the <video> to its last second instead of waiting.

/** Opens the first series' first episode from its title page and waits for the picture. `keys`: on the title page
 *  the remote goes down to the episode and presses OK. */
async function playFirstEpisode(page: Page, keys = false): Promise<void> {
  await page.getByTestId('menu-series').click();
  await page.getByTestId('browse-cell-0').click();
  await expect(page.getByTestId('screen-title')).toBeVisible();
  await expect(page.getByTestId('title-ep-0')).toBeVisible({ timeout: 30_000 });
  if (keys) {
    await page.waitForTimeout(700);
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
  await page.waitForTimeout(400);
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

  // OK on the card plays at once.
  await page.getByTestId('title-ep-0').click();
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
  await page.getByTestId('title-ep-0').click();
  await expectVideoPlays(page, 1);
  await endEpisode(page);
  await expect.poll(() => focusedTestId(page)).toBe('player-upnext-play');
  // Right moves to Cancel and stays on the card (it holds the remote).
  await press(page, 'ArrowRight', 1, 300);
  expect(await focusedTestId(page)).toBe('player-upnext-cancel');
  await press(page, 'ArrowRight', 1, 300);
  expect(await focusedTestId(page)).toBe('player-upnext-cancel');
  await press(page, 'Escape', 1, 0);
  await expect(page.getByTestId('screen-title')).toBeVisible();
  await expect(page.getByTestId('screen-player')).toHaveCount(0);
  const after = (await stats()).streamOpens;
  await page.waitForTimeout(11_000);
  await expect(page.getByTestId('screen-player')).toHaveCount(0);
  await expect(page.getByTestId('screen-title')).toBeVisible();
  const s = await stats();
  expect(s.streamOpens).toBe(after);
  expect(s.inFlight.streams).toBe(0);
  expect(s.maxStreams).toBeLessThanOrEqual(1);
  await shot(page, 'player-upnext-cancelled');
});

test('Up Next with "Play the next episode" off: no countdown, the card waits for OK', async ({ page }) => {
  test.setTimeout(120_000);
  await openApp(page);
  await addPanel(page);
  await saveSettings(page, { autoplayNext: false });
  await playFirstEpisode(page, true);
  const second = await endEpisode(page);
  await expect(page.getByTestId('player-upnext-countdown')).toHaveCount(0);
  await page.waitForTimeout(400);
  await shot(page, 'player-upnext-no-countdown');
  await page.waitForTimeout(11_000);
  await expect(page.getByTestId('player-upnext')).toBeVisible();
  await expect.poll(() => focusedTestId(page)).toBe('player-upnext-play');
  await press(page, 'Enter', 1, 0);
  await expectEpisode(page, second);
  expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
});

test.describe('Up Next on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('@phone Up Next by touch: Play now plays the next episode', async ({ page }) => {
    // WebKit's <video> cannot play the panel's MP4 on its own (app.spec.ts 9): Chromium only.
    test.skip(test.info().project.name === 'webkit-iphone', 'Safari on the web refuses the progressive file');
    test.setTimeout(120_000);
    await openApp(page);
    await resetStats();
    await addPanel(page);
    await playFirstEpisode(page);
    const second = await endEpisode(page);
    await page.waitForTimeout(400);
    await shot(page, 'player-upnext-phone');
    await page.getByTestId('player-upnext-play').tap();
    await expectEpisode(page, second);
    expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
  });

  test('@phone on its side, Cancel on the card returns to the title page and nothing plays later', async ({ page }) => {
    test.skip(test.info().project.name === 'webkit-iphone', 'Safari on the web refuses the progressive file');
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 844, height: 390 });
    await openApp(page);
    await resetStats();
    await addPanel(page);
    await playFirstEpisode(page);
    await endEpisode(page);
    await page.waitForTimeout(400);
    const card = (await page.getByTestId('player-upnext').boundingBox())!;
    expect(card.y + card.height).toBeLessThanOrEqual(390);
    expect(card.x + card.width).toBeLessThanOrEqual(844);
    await shot(page, 'player-upnext-landscape');
    await page.getByTestId('player-upnext-cancel').tap();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await page.waitForTimeout(11_000);
    await expect(page.getByTestId('screen-player')).toHaveCount(0);
    const s = await stats();
    expect(s.inFlight.streams).toBe(0);
    expect(s.maxStreams).toBeLessThanOrEqual(1);
  });
});

// ── Continue watching after an episode ends ──

/** The first Continue watching card's caption line: "S1 E2 · Next episode" (no minutes left: it starts from 0). */
async function expectNextCard(page: Page, code: string): Promise<void> {
  const card = page.getByTestId('card-home-continue-0');
  await expect(card.locator('div[dir="auto"]', { hasText: 'Next episode' }).last()).toHaveText(
    `${code} · Next episode`,
  );
}

/** Back from a playing episode once its HUD has hidden: one press reaches Home. */
async function backHome(page: Page): Promise<void> {
  await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '0', { timeout: 10_000 });
  await press(page, 'Escape', 1, 300);
  await expect(page.getByTestId('screen-player')).toHaveCount(0);
  await expect(page.getByTestId('screen-home')).toBeVisible();
}

test('Continue watching by remote: an ended episode leaves its next one, played from the start by the card or the hero; a held OK removes it', async ({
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
  await page.waitForTimeout(600);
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
  // A held OK takes the series off the row.
  await expectNextCard(page, second);
  for (let i = 0; i < 4 && (await focusedTestId(page)) !== 'card-home-continue-0'; i++)
    await press(page, 'ArrowDown', 1, 400);
  expect(await focusedTestId(page)).toBe('card-home-continue-0');
  await holdOk(page);
  await expect(page.getByTestId('home-dismiss')).toBeVisible();
  await press(page, 'Enter');
  await expect(page.getByTestId('row-continue')).toHaveCount(0);
  expect((await stats()).inFlight.streams).toBe(0);
});

test.describe('Continue watching on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('@phone an ended episode leaves its next one on Continue watching; a tap plays it from the start', async ({
    page,
  }) => {
    test.skip(test.info().project.name === 'webkit-iphone', 'Safari on the web refuses the progressive file');
    test.setTimeout(120_000);
    await openApp(page);
    await resetStats();
    await addPanel(page);
    await playFirstEpisode(page);
    const second = await endEpisode(page);
    await page.getByTestId('player-upnext-cancel').tap();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await page.getByTestId('menu-home').tap();
    await expect(page.getByTestId('screen-home')).toBeVisible();
    await expectNextCard(page, second);
    await page.getByTestId('card-home-continue-0').scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await shot(page, 'continue-next-phone');
    await page.getByTestId('card-home-continue-0').tap();
    await expectEpisode(page, second);
    expect(await videoTime(page)).toBeLessThan(8);
    expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
  });
});

test('an episode marked watched on the title page leaves its next one on Continue watching, with no stream opened', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openApp(page);
  await resetStats();
  await addPanel(page);
  await page.getByTestId('menu-series').click();
  await page.getByTestId('browse-cell-0').click();
  await expect(page.getByTestId('title-ep-0-watched')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('title-ep-0-watched').click();
  await openSection(page, 'home');
  await expect(page.getByTestId('screen-home')).toBeVisible();
  await expectNextCard(page, 'S1 E2');
  const s = await stats();
  expect(s.streamOpens).toBe(0);
  expect(s.inFlight.streams).toBe(0);
});

test('no Up Next after a film: its end goes back to its title page', async ({ page }) => {
  test.setTimeout(120_000);
  await openApp(page);
  await addPanel(page);
  await page.getByTestId('menu-home').click();
  await page.getByTestId('home-info').click();
  await expect(page.getByTestId('screen-title')).toBeVisible();
  await page.getByTestId('title-play').click();
  await expect(page.getByTestId('screen-player')).toBeVisible();
  await expectVideoPlays(page, 1);
  await page.evaluate(() => {
    const v = document.querySelector('video')!;
    v.currentTime = Math.max(0, v.duration - 0.5);
  });
  await expect(page.getByTestId('screen-title')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('player-upnext')).toHaveCount(0);
});
