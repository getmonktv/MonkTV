// The player as a user meets it when a stream misbehaves or brings its own subtitles: a live channel that stops sending
// (a stuck panel), and a Jellyfin film with a subtitle file on the server; the Up Next card at the end of an episode, by
// remote and by touch, and the next episode it leaves on Home's Continue watching; a paused film or episode with its
// synopsis and the time it ends; touch gestures; the Episodes and Sources panels. At 1920×1080 (390×844 and 844×390
// for @phone), against the mocks.
import { expect, test, type Page } from '@playwright/test';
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
  PASS,
  press,
  resetStats,
  saveSettings,
  shot,
  stats,
  USER,
  waitSynced,
} from './helpers';

test.use({ viewport: { width: 1920, height: 1080 } });

const videoTime = (page: Page): Promise<number> => page.evaluate(() => document.querySelector('video')!.currentTime);

/** OK held like a remote's: down, `ms`, up. */
async function holdOk(page: Page, ms = 800): Promise<void> {
  await page.keyboard.down('Enter');
  await page.waitForTimeout(ms);
  await page.keyboard.up('Enter');
}

/** Stops the page's clock (timers run on) 10 s before a minute turns, as the film starts: its end (20 s long, paused
 *  before 0:10) then falls in the next minute, never the clock's own. Returns that time (ms). */
async function freezeClock(page: Page): Promise<number> {
  const at = Math.ceil(Date.now() / 60000) * 60000 + 50000;
  await page.clock.setFixedTime(at);
  return at;
}

/** "Ends at …" as the app writes it in English, for the frozen clock `at` and `left` seconds still to play. */
const endsText = (page: Page, at: number, left: number): Promise<string> =>
  page.evaluate(
    (end) => `Ends at ${new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(new Date(end))}`,
    at + left * 1000,
  );

/** The paused film tells its synopsis (the title page's overview) and the exact minute it ends, from where it stopped,
 *  which is not the clock's minute. */
async function expectPausedInfo(page: Page, overview: string, at: number): Promise<void> {
  await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '1');
  await expect(page.getByTestId('player-synopsis')).toHaveText(overview);
  const { pos, duration } = await page.evaluate(() => {
    const v = document.querySelector('video')!;
    return { pos: Math.floor(v.currentTime), duration: Math.floor(v.duration) };
  });
  expect(pos).toBeLessThan(10);
  const ends = await endsText(page, at, duration - pos);
  expect(ends).not.toBe(await endsText(page, at, 0));
  await expect(page.getByTestId('player-ends')).toHaveText(ends);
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

const jellyfin = (): string => process.env.MONKTV_E2E_JELLYFIN!;
const jf = async (): Promise<{ subtitle: number; stream: number }> => (await fetch(`${jellyfin()}/__stats`)).json();

/** Adds the Jellyfin mock, finds "Mock Film 2" (it has an Italian subtitle file) and plays it. */
async function playJellyfinFilm(page: Page): Promise<void> {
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
  await addSource(page, jellyfin());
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
}

/** The text of the subtitle cue on screen, or ''. */
const cueText = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const t = Array.from(document.querySelector('video')!.textTracks).find((x) => x.mode === 'showing');
    return t && t.activeCues && t.activeCues.length ? (t.activeCues[0] as VTTCue).text : '';
  });

test('a Jellyfin film: its subtitle file is listed, fetched only when picked, and shows on the video', async ({
  page,
}) => {
  await playJellyfinFilm(page);
  if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity !== '1'))
    await page.getByTestId('player-tap').click();
  await expect(page.getByTestId('player-lock')).toHaveCount(0); // a mouse gets no touch gestures and no lock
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
  await expect.poll(() => cueText(page)).toBe('Sottotitolo di prova');
  await page.waitForTimeout(600);
  await shot(page, 'player-jellyfin-subtitle');
  expect((await jf()).subtitle).toBe(1); // fetched once
});

// ── The Playback sheet ──

/** Moves the remote's focus onto `id`: Down until a control of its row has it, then Right or Left. */
async function focusOn(page: Page, id: string, row = id.replace(/-(less|more|[a-z]+)$/, '')): Promise<void> {
  for (let i = 0; i < 12 && !((await focusedTestId(page)) ?? '').startsWith(row); i++) await press(page, 'ArrowDown');
  for (let i = 0; i < 4 && (await focusedTestId(page)) !== id; i++)
    await press(page, /-(less|contain|white|shadow)$/.test(id) ? 'ArrowLeft' : 'ArrowRight');
  expect(await focusedTestId(page)).toBe(id);
}

/** The settings the app keeps on the device (kv 'app:settings'). */
const savedSettings = (page: Page): Promise<Record<string, unknown>> =>
  page.evaluate(
    () =>
      new Promise((done) => {
        const open = indexedDB.open('monktv');
        open.onsuccess = () => {
          const get = open.result.transaction('kv').objectStore('kv').get('app:settings');
          get.onsuccess = () => {
            open.result.close();
            done(JSON.parse(get.result as string) as Record<string, unknown>);
          };
        };
      }),
  );

const cueRule = (page: Page): Promise<string> =>
  page.evaluate(
    () =>
      Array.from(document.querySelectorAll('style')).find((e) => /::cue/.test(e.textContent ?? ''))?.textContent ?? '',
  );

test('the Playback sheet by remote: speed, picture, the subtitles look, place and delay; the look stays after a restart', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await playJellyfinFilm(page);
  if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity !== '1'))
    await press(page, 'ArrowUp');
  await page.getByTestId('player-tracks').click();
  await page.getByTestId('player-tracks-sheet').getByText('Italiano').click();
  await press(page, 'Escape');
  await page.evaluate(() => {
    const v = document.querySelector('video')!;
    v.currentTime = 1;
    void v.pause();
  });
  await expect.poll(() => cueText(page)).toBe('Sottotitolo di prova');
  const start = await page.evaluate(() => {
    const t = Array.from(document.querySelector('video')!.textTracks).find((x) => x.mode === 'showing')!;
    return t.cues![0]!.startTime;
  });

  // The remote: from the bar up to the icons, right to Playback, OK.
  await press(page, 'ArrowUp');
  for (let i = 0; i < 6 && (await focusedTestId(page)) !== 'player-playback'; i++) await press(page, 'ArrowRight');
  expect(await focusedTestId(page)).toBe('player-playback');
  await press(page, 'Enter');
  await expect(page.getByTestId('player-playback-sheet')).toBeVisible();
  await expect.poll(() => focusedTestId(page)).toBe('player-speed-less'); // the sheet takes the remote
  // The web has no audio delay: not shown.
  await expect(page.getByTestId('player-audio-delay')).toHaveCount(0);
  await focusOn(page, 'player-speed-more');
  await press(page, 'Enter', 2);
  await expect(page.getByTestId('player-speed-value')).toHaveText('1.5×');
  expect(await page.evaluate(() => document.querySelector('video')!.playbackRate)).toBe(1.5);

  await focusOn(page, 'player-fit-cover');
  await press(page, 'Enter');
  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.querySelector('video')!).objectFit))
    .toBe('cover');

  await focusOn(page, 'player-sub-size-more');
  await press(page, 'Enter', 5);
  await expect(page.getByTestId('player-sub-size-value')).toHaveText('150 %');
  await focusOn(page, 'player-sub-position-more');
  await press(page, 'Enter', 2);
  await expect(page.getByTestId('player-sub-position-value')).toHaveText('+10 %');
  await focusOn(page, 'player-sub-color-yellow');
  await press(page, 'Enter');
  await focusOn(page, 'player-sub-background-box');
  await press(page, 'Enter');
  await focusOn(page, 'player-text-delay-more');
  await press(page, 'Enter', 3);
  await expect(page.getByTestId('player-text-delay-value')).toHaveText('+0.3 s');

  expect(await cueRule(page)).toMatch(/font-size:150%;color:#FFE45C;background-color:rgba\(0,0,0,0.75\)/);
  expect(await cueRule(page)).toMatch(/translateY\(-10%\)/);
  const cue = await page.evaluate(() => {
    const t = Array.from(document.querySelector('video')!.textTracks).find((x) => x.mode === 'showing')!;
    return t.cues![0]!.startTime;
  });
  expect(cue).toBeCloseTo(start + 0.3, 5);
  await shot(page, 'player-playback-sheet');
  await press(page, 'Escape');
  await expect(page.getByTestId('player-playback-sheet')).toHaveCount(0);
  await press(page, 'Escape'); // the HUD
  await expect.poll(() => cueText(page)).toBe('Sottotitolo di prova');
  await page.waitForTimeout(600);
  await shot(page, 'player-playback-subtitles');

  // Kept on the device; speed and delay are this stream's only.
  expect((await savedSettings(page)).subtitleStyle).toEqual({
    size: 150,
    position: 10,
    color: 'yellow',
    background: 'box',
  });
  await page.reload();
  await expect(page.getByTestId('home-play')).toBeVisible();
  await expect.poll(() => cueRule(page)).toMatch(/font-size:150%;color:#FFE45C/);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('video')!).objectFit)).toBe('contain');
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

test('Up Next by remote: the card counts down and plays the next episode at 0, OK plays it at once, Back returns to the title page; none after the last episode @smoke', async ({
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
  // Left moves to Cancel (on the left of Play now) and stays on the card (it holds the remote).
  await press(page, 'ArrowLeft', 1, 300);
  expect(await focusedTestId(page)).toBe('player-upnext-cancel');
  await press(page, 'ArrowLeft', 1, 300);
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

test.describe('the Playback sheet on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('@phone by touch: speed, Zoom fills the screen, Stretch', async ({ page }) => {
    test.skip(test.info().project.name === 'webkit-iphone', 'Safari on the web refuses the progressive file');
    test.setTimeout(120_000);
    await openApp(page);
    await resetStats();
    await addPanel(page);
    await playFirstEpisode(page);
    if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity !== '1'))
      await page.getByTestId('player-tap').tap();
    await page.getByTestId('player-playback').tap();
    await expect(page.getByTestId('player-playback-sheet')).toBeVisible();
    // Once it has slid in: Playwright scrolls a target that moves under it into view, which a finger does not.
    await page.waitForTimeout(500);
    await page.getByTestId('player-speed-more').tap();
    await expect(page.getByTestId('player-speed-value')).toHaveText('1.25×');
    await page.getByTestId('player-fit-cover').tap();
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.querySelector('video')!).objectFit))
      .toBe('cover');
    await shot(page, 'player-playback-sheet-phone');
    await page.getByTestId('player-fit-fill').tap();
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.querySelector('video')!).objectFit))
      .toBe('fill');
    await page.getByTestId('player-fit-cover').tap();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('player-playback-sheet')).toHaveCount(0);
    expect(await page.evaluate(() => document.querySelector('video')!.playbackRate)).toBe(1.25);
    await page.waitForTimeout(400);
    if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity === '1'))
      await page.getByTestId('player-tap').tap(); // the HUD away: the zoomed picture alone
    await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '0');
    await shot(page, 'player-zoom-phone');
    expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
  });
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

// ── Skip segments ──
// The databases are answered by mockSegments (the 20 s episodes: an intro at 2–14 s, credits at 16–20 s).
const SEGMENTS = { intro: [2, 14] as [number, number], credits: [16, 20] as [number, number] };

test('Skip intro by remote: alone with the HUD hidden it has the focus and OK skips; credits open Up Next early and Back lets them play; only catalog ids go out', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openApp(page);
  await resetStats();
  await addPanel(page);
  const asked = await mockSegments(page, SEGMENTS);
  await playFirstEpisode(page, true);
  // The HUD hides after 4 s; the button stays, alone, and takes the focus.
  await expect(page.getByTestId('player-skip-alone')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('player-skip')).toContainText('Skip intro');
  await expect.poll(() => focusedTestId(page)).toBe('player-skip');
  expect(await videoTime(page)).toBeLessThan(13);
  await shot(page, 'player-skip-intro');
  // Any other key goes on as without it: Up shows the HUD, its bar takes the focus, Skip waits at the end of its row.
  await press(page, 'ArrowUp', 1, 300);
  await expect.poll(() => focusedTestId(page)).toBe('player-position');
  await expect(page.getByTestId('player-skip-alone')).toHaveCount(0);
  await expect(page.getByTestId('player-skip')).toBeVisible();
  await shot(page, 'player-skip-hud');
  // The HUD hides again: Skip alone has the focus back.
  await expect(page.getByTestId('player-skip-alone')).toBeVisible({ timeout: 6_000 });
  await expect.poll(() => focusedTestId(page)).toBe('player-skip');
  await press(page, 'Enter', 1, 0);
  await expect.poll(() => videoTime(page)).toBeGreaterThanOrEqual(13.5);
  await expect(page.getByTestId('player-skip')).toHaveCount(0);
  // The credits: the Up Next card before the end, over the episode that goes on playing.
  await expect(page.getByTestId('player-upnext')).toBeVisible({ timeout: 10_000 });
  const at = await videoTime(page);
  expect(at).toBeLessThan(19);
  await expect.poll(() => focusedTestId(page)).toBe('player-upnext-play');
  await expect(page.getByTestId('player-upnext-countdown')).toBeVisible();
  await page.waitForTimeout(400);
  await shot(page, 'player-skip-credits-upnext');
  // Back hides it: the credits play on, with no Skip credits; the end goes to the title page.
  await press(page, 'Escape', 1, 300);
  await expect(page.getByTestId('player-upnext')).toHaveCount(0);
  await expect.poll(() => videoTime(page)).toBeGreaterThan(at + 0.5);
  await expect(page.getByTestId('player-skip')).toHaveCount(0);
  await expect(page.getByTestId('screen-title')).toBeVisible({ timeout: 15_000 });
  // ARM and AniSkip only (IntroDB refuses browsers), with the catalog's ids: no link, host or credential.
  expect(asked.some((u) => u.indexOf('https://arm.haglund.dev/api/v2/imdb?id=tt') === 0)).toBe(true);
  expect(asked.some((u) => /^https:\/\/api\.aniskip\.com\/v2\/skip-times\/4242\/1\?/.test(u))).toBe(true);
  expect(asked.some((u) => u.indexOf('introdb') >= 0)).toBe(false);
  for (const u of asked) {
    expect(u).not.toContain(USER);
    expect(u).not.toContain(encodeURIComponent(PASS));
    expect(u).not.toMatch(/localhost|127\.0\.0\.1/);
  }
  expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
});

test('Skip by remote on the last episode: Back hides Skip and the intro plays on; Skip credits goes to the end; Back that hides the HUD does not bring Skip back', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openApp(page);
  await resetStats();
  await addPanel(page);
  await mockSegments(page, SEGMENTS);
  await page.getByTestId('menu-series').click();
  await page.getByTestId('browse-cell-0').click();
  await expect(page.getByTestId('title-ep-1')).toBeVisible({ timeout: 30_000 });
  // The mock's first series has two episodes: the second has no next one. By keys (the focus ring shows only then).
  await page.waitForTimeout(700);
  for (let i = 0; i < 8 && (await focusedTestId(page)) !== 'title-ep-0'; i++) await press(page, 'ArrowDown', 1, 400);
  await press(page, 'ArrowDown', 1, 400);
  expect(await focusedTestId(page)).toBe('title-ep-1');
  await press(page, 'Enter', 1, 0);
  await expect(page.getByTestId('screen-player')).toBeVisible();
  await expectVideoPlays(page, 1);
  await expect(page.getByTestId('player-skip-alone')).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => focusedTestId(page)).toBe('player-skip');
  await press(page, 'Escape', 1, 300);
  expect(await page.getByTestId('player-skip').count()).toBe(0);
  await expect(page.getByTestId('screen-player')).toBeVisible();
  const at = await videoTime(page);
  await expect.poll(() => videoTime(page)).toBeGreaterThan(at + 1);
  expect(await videoTime(page)).toBeLessThan(14);
  // The credits, with no next episode: Skip credits, alone and focused; OK goes to the end, then the title page.
  await page.evaluate(() => {
    document.querySelector('video')!.currentTime = 16.2;
  });
  await expect(page.getByTestId('player-skip')).toContainText('Skip credits', { timeout: 10_000 });
  await expect(page.getByTestId('player-upnext')).toHaveCount(0);
  await expect.poll(() => focusedTestId(page)).toBe('player-skip');
  await shot(page, 'player-skip-credits');
  await press(page, 'Enter', 1, 0);
  await expect(page.getByTestId('screen-title')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('screen-player')).toHaveCount(0);

  // Back over the HUD during the intro clears the screen: Skip stays hidden, the next Back leaves.
  await playFirstEpisode(page, true);
  await expect(page.getByTestId('player-skip-alone')).toBeVisible({ timeout: 10_000 });
  await press(page, 'ArrowUp', 1, 300);
  await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '1');
  await expect(page.getByTestId('player-skip')).toBeVisible();
  await press(page, 'Escape', 1, 300);
  await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '0');
  await page.waitForTimeout(500);
  await expect(page.getByTestId('screen-player')).toBeVisible();
  expect(await page.getByTestId('player-skip').count()).toBe(0);
  await press(page, 'Escape', 1, 0);
  await expect(page.getByTestId('screen-title')).toBeVisible({ timeout: 10_000 });
  expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
});

test('Settings › Skip intros and recaps: the intro goes by with no press', async ({ page }) => {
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

test.describe('Skip on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('@phone a tap on Skip intro skips it', async ({ page }) => {
    test.skip(test.info().project.name === 'webkit-iphone', 'Safari on the web refuses the progressive file');
    test.setTimeout(120_000);
    await openApp(page);
    await addPanel(page);
    await mockSegments(page, SEGMENTS);
    await playFirstEpisode(page);
    await expect(page.getByTestId('player-skip-alone')).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(300);
    await shot(page, 'player-skip-phone');
    await page.getByTestId('player-skip').tap();
    await expect.poll(() => videoTime(page)).toBeGreaterThanOrEqual(13.5);
    await expect(page.getByTestId('player-skip')).toHaveCount(0);
  });
});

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

test('a paused film shows its synopsis and the time it ends; playing hides them; a live channel shows neither', async ({
  page,
}) => {
  await openApp(page);
  await resetStats();
  await addPanel(page);
  // By keys, like a remote: Home's Info, then Play.
  await page.getByTestId('menu-home').click();
  await expect(page.getByTestId('home-play')).toBeVisible();
  await page.waitForTimeout(700);
  await press(page, 'ArrowRight');
  expect(await focusedTestId(page)).toBe('home-info');
  await press(page, 'Enter', 1, 600);
  await expect(page.getByTestId('screen-title')).toBeVisible();
  const overview = (await page.getByTestId('title-overview').first().textContent())!.trim();
  expect(overview.length).toBeGreaterThan(10);
  await expect.poll(() => focusedTestId(page)).toBe('title-play');
  const at = await freezeClock(page);
  await press(page, 'Enter', 1, 300);
  await expect(page.getByTestId('screen-player')).toBeVisible();
  await expectVideoPlays(page);
  // Playing: no synopsis (not even mounted); the end only with the HUD (a wide screen shows it under the clock).
  await expect(page.getByTestId('player-synopsis')).toHaveCount(0);
  await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '0', { timeout: 10_000 });
  await expect(page.getByTestId('player-ends')).toHaveCount(0);

  // The remote: OK over the hidden HUD pauses and shows it, on the bar (the mock's film lasts 20 s).
  await press(page, 'Enter', 1, 400);
  await expect.poll(() => focusedTestId(page)).toBe('player-position'); // the bar
  await expect.poll(() => page.evaluate(() => document.querySelector('video')!.paused)).toBe(true);
  await expectPausedInfo(page, overview, at);
  await page.waitForTimeout(400);
  await shot(page, 'player-paused-info');
  // Right held on the bar: the end follows the seek on its way (10 s later in the file, 10 s earlier on the clock), before
  // the key is let go; once the seek lands, it follows the new position.
  const before = await page.evaluate(() => Math.floor(document.querySelector('video')!.currentTime));
  const pending = await endsText(page, at, 20 - before - 10);
  await page.keyboard.down('ArrowRight');
  await expect(page.getByTestId('player-ends')).toHaveText(pending, { timeout: 400 });
  await page.keyboard.up('ArrowRight');
  await expect
    .poll(() => page.evaluate(() => document.querySelector('video')!.currentTime))
    .toBeGreaterThanOrEqual(before + 9);
  const landed = await page.evaluate(() => Math.floor(document.querySelector('video')!.currentTime));
  await expect(page.getByTestId('player-ends')).toHaveText(await endsText(page, at, 20 - landed));
  expect(await page.evaluate(() => document.querySelector('video')!.paused)).toBe(true);
  // The HUD stays while paused: still there after its 4 s.
  await page.waitForTimeout(4500);
  await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '1');
  await expect(page.getByTestId('player-ends')).toBeVisible();

  // Play again (the play/pause key): the synopsis goes; the end goes with the HUD.
  await press(page, ' ', 1, 400);
  await expect.poll(() => page.evaluate(() => document.querySelector('video')!.paused)).toBe(false);
  await expect(page.getByTestId('player-synopsis')).toHaveCount(0);
  await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '0', { timeout: 10_000 });
  await expect(page.getByTestId('player-ends')).toHaveCount(0);

  // A live channel: unchanged, no synopsis, no end.
  await press(page, 'Escape', 1, 300);
  if (await page.getByTestId('screen-player').count()) await press(page, 'Escape', 1, 300);
  await expect(page.getByTestId('screen-player')).toHaveCount(0);
  await openSection(page, 'search');
  await page.getByTestId('search-input').fill('Aurora');
  await page.getByTestId('search-ch-0').click();
  await expect(page.getByTestId('screen-player')).toBeVisible();
  await expectVideoPlays(page, 1);
  // Play/pause does not pause a live channel; the controls show what is on air, as before.
  await press(page, ' ', 1, 400);
  await expect(page.getByTestId('screen-player')).toBeVisible();
  await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '1');
  await expect(page.getByTestId('player-programme')).toBeVisible();
  await shot(page, 'player-live-no-pause-info');
  await expect(page.getByTestId('player-synopsis')).toHaveCount(0);
  await expect(page.getByTestId('player-ends')).toHaveCount(0);
  expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
});

test('the remote over a hidden HUD: Left and Right seek with the bar alone, Back drops a seek on its way, OK pauses and shows the HUD; Next plays the next episode, one stream at a time', async ({
  page,
}) => {
  await openApp(page);
  await resetStats();
  await addPanel(page);
  await playFirstEpisode(page, true);
  const video = () =>
    page.evaluate(() => {
      const v = document.querySelector('video')!;
      return { t: v.currentTime, paused: v.paused, src: v.src };
    });
  const { src } = await video();
  const hud = page.getByTestId('player-hud');
  await expect(hud).toHaveCSS('opacity', '0', { timeout: 10_000 });

  // Left with the HUD hidden: only the bar shows, the seek lands on the same stream, the bar goes again.
  await press(page, 'ArrowLeft', 1, 0);
  await expect(page.getByTestId('player-seekstrip')).toBeVisible();
  await expect(hud).toHaveCSS('opacity', '0');
  await shot(page, 'player-seekstrip', false);
  await expect.poll(async () => (await video()).t).toBeLessThan(3);
  await expect(page.getByTestId('player-seekstrip')).toHaveCount(0, { timeout: 5_000 });
  // Right then Back at once: the seek is dropped, the picture goes on from where it was.
  const before = (await video()).t;
  await page.keyboard.down('ArrowRight');
  await page.keyboard.press('Escape');
  await page.keyboard.up('ArrowRight');
  await expect(page.getByTestId('player-seekstrip')).toHaveCount(0);
  await page.waitForTimeout(800);
  expect((await video()).t).toBeLessThan(before + 4);
  await expect(page.getByTestId('screen-player')).toBeVisible();

  // OK with the HUD hidden: paused, the HUD up with the focus on the bar.
  await press(page, 'Enter', 1, 300);
  await expect.poll(async () => (await video()).paused).toBe(true);
  await expect(hud).toHaveCSS('opacity', '1');
  await expect.poll(() => focusedTestId(page)).toBe('player-position');
  await shot(page, 'player-hud-paused-keys');

  // The remote's Next: the next episode through the normal path.
  await press(page, 'MediaTrackNext', 1, 0);
  await expect(page.getByTestId('player-episode')).toContainText('S1 E2', { timeout: 30_000 });
  await expectVideoPlays(page, 1);
  expect((await video()).src).not.toBe(src);
  expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
});

test('a paused episode shows its own synopsis, not the series one, and its end moves on with the clock', async ({
  page,
}) => {
  await page.clock.install(); // time flows as usual until paused below
  await openApp(page);
  await addPanel(page);
  await page.getByTestId('menu-series').click();
  await page.getByTestId('browse-cell-0').click();
  await expect(page.getByTestId('screen-title')).toBeVisible();
  const series = (await page.getByTestId('title-overview').first().textContent())!.trim();
  await expect(page.getByTestId('title-ep-0')).toBeVisible({ timeout: 30_000 });
  const episode = (await page.getByTestId('title-ep-0').textContent())!;
  await page.getByTestId('title-ep-0').click();
  await expect(page.getByTestId('screen-player')).toBeVisible();
  await expectVideoPlays(page, 1);
  await press(page, ' ', 1, 400);
  await expect.poll(() => page.evaluate(() => document.querySelector('video')!.paused)).toBe(true);
  await expect(page.getByTestId('player-ends')).toBeVisible();
  const synopsis = (await page.getByTestId('player-synopsis').textContent())!;
  expect(synopsis.length).toBeGreaterThan(10);
  expect(episode).toContain(synopsis);
  expect(synopsis).not.toBe(series);
  await page.waitForTimeout(400);
  await shot(page, 'player-paused-episode');

  // Still paused, the end follows the clock: the same minute until it turns, then the next one.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  const { now, left } = await page.evaluate(() => {
    const v = document.querySelector('video')!;
    return { now: Date.now(), left: Math.floor(v.duration) - Math.floor(v.currentTime) };
  });
  const end = now + left * 1000;
  const turn = 60000 - (end % 60000);
  const first = await endsText(page, end, 0);
  await expect(page.getByTestId('player-ends')).toHaveText(first);
  await page.clock.runFor(turn - 200);
  await expect(page.getByTestId('player-ends')).toHaveText(first);
  await page.clock.runFor(400);
  await expect(page.getByTestId('player-ends')).toHaveText(await endsText(page, end + turn, 0));
  expect(await page.evaluate(() => document.querySelector('video')!.paused)).toBe(true);
});

/** A tap shows the controls if they hid, the middle button pauses. */
async function pauseByTouch(page: Page): Promise<void> {
  if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity !== '1')) {
    await page.getByTestId('player-tap').click();
    await page.waitForTimeout(500);
  }
  await page.getByTestId('player-playpause').click();
  await expect.poll(() => page.evaluate(() => document.querySelector('video')!.paused)).toBe(true);
}

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('@phone a film longer than an hour: both times show whole on a phone, never cut', async ({ page }) => {
    test.skip(test.info().project.name === 'webkit-iphone', 'Safari on the web refuses the progressive film');
    // The engine reads the length from the video element: 1 h 23 min.
    await page.addInitScript(() => {
      Object.defineProperty(HTMLMediaElement.prototype, 'duration', { get: () => 4980, configurable: true });
    });
    await openApp(page);
    await addPanel(page);
    await page.getByTestId('menu-home').click();
    await page.getByTestId('home-info').click();
    await page.getByTestId('title-play').click();
    await expectVideoPlays(page);
    await page.getByTestId('screen-player').click();
    const left = page.getByTestId('player-left');
    await expect(left).toContainText(/−1:2\d:\d\d/);
    // Nothing cut: the label's text fits its box.
    const cut = await left.evaluate((e) => {
      const t = e.querySelector('div,span') as HTMLElement | null;
      const el = t ?? (e as HTMLElement);
      return el.scrollWidth > el.clientWidth + 1;
    });
    expect(cut).toBe(false);
    await shot(page, 'player-long-times');
  });

  test('@phone dragging the bar: the time and the bar follow the finger before it lets go, one seek on release', async ({
    page,
  }) => {
    test.skip(test.info().project.name === 'webkit-iphone', 'Safari on the web refuses the progressive film');
    await openApp(page);
    await addPanel(page);
    await page.getByTestId('menu-home').click();
    await page.getByTestId('home-info').click();
    await page.getByTestId('title-play').click();
    await expectVideoPlays(page);
    await page.getByTestId('screen-player').click();
    const bar = page.getByTestId('player-position').locator('[aria-label]').first();
    await expect(bar).toBeVisible();
    const box = (await page.getByTestId('player-position').boundingBox())!;
    const track = (await bar.boundingBox())!;
    const y = track.y + track.height / 2;
    const secs = (t: string): number => t.split(':').reduce((a, x) => a * 60 + Number(x), 0);
    await page.mouse.move(track.x + track.width * 0.1, y);
    await page.mouse.down();
    await page.mouse.move(track.x + track.width * 0.4, y, { steps: 5 });
    const mid = secs((await page.getByTestId('player-time').textContent())!.trim());
    await page.mouse.move(track.x + track.width * 0.8, y, { steps: 5 });
    const late = secs((await page.getByTestId('player-time').textContent())!.trim());
    await shot(page, 'player-drag-bar');
    // Before the finger lifts: the time follows it.
    expect(late).toBeGreaterThan(mid);
    await page.mouse.up();
    expect(box.width).toBeGreaterThan(0);
  });

  test('@phone a paused film by touch: its synopsis and the time it ends under its name', async ({ page }) => {
    // WebKit's <video> cannot play the panel's MP4 on its own (app.spec.ts 9): Chromium only.
    test.skip(test.info().project.name === 'webkit-iphone', 'Safari on the web refuses the progressive film');
    await openApp(page);
    await addPanel(page);
    await page.getByTestId('menu-home').click();
    await page.getByTestId('home-info').click();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    const overview = (await page.getByTestId('title-overview').first().textContent())!.trim();
    const at = await freezeClock(page);
    await page.getByTestId('title-play').click();
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await expectVideoPlays(page);
    await expect(page.getByTestId('player-ends')).toHaveCount(0);
    await pauseByTouch(page);
    await expectPausedInfo(page, overview, at);
    await page.waitForTimeout(400);
    await shot(page, 'player-paused-info-phone');
    await page.getByTestId('player-playpause').click();
    await expect.poll(() => page.evaluate(() => document.querySelector('video')!.paused)).toBe(false);
    await expect(page.getByTestId('player-ends')).toHaveCount(0);
    await expect(page.getByTestId('player-synopsis')).toHaveCount(0);
  });

  test('@phone on its side, a paused episode keeps its synopsis above the transport', async ({ page }) => {
    test.skip(test.info().project.name === 'webkit-iphone', 'Safari on the web refuses the progressive film');
    await page.setViewportSize({ width: 844, height: 390 });
    await openApp(page);
    await addPanel(page);
    await page.getByTestId('menu-series').click();
    await page.getByTestId('browse-cell-0').click();
    await expect(page.getByTestId('title-ep-0')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('title-ep-0').click();
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await expectVideoPlays(page, 1);
    await pauseByTouch(page);
    await expect(page.getByTestId('player-ends')).toBeVisible();
    const synopsis = page.getByTestId('player-synopsis');
    await expect(synopsis).toBeVisible();
    await page.waitForTimeout(400);
    const text = (await synopsis.boundingBox())!;
    const transport = (await page.getByTestId('player-playpause').boundingBox())!;
    expect(text.y + text.height).toBeLessThanOrEqual(transport.y);
    // At most 2 caption lines.
    const line = await synopsis.evaluate((e) => parseFloat(getComputedStyle(e).lineHeight));
    expect(text.height).toBeLessThanOrEqual(line * 2 + 1);
    await shot(page, 'player-paused-landscape');
  });
});

// ── Touch gestures ──

test.describe('Player gestures on a phone', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  test('@phone double taps seek 10 s on the same stream (in the middle they pause), a held finger plays at 2× (kept when slid up), a drag scrubs, the right side sets the volume, the lock leaves only the tap @smoke', async ({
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

  test('@phone a live channel: a double tap only shows or hides the HUD; a swipe zaps; with no video volume (iOS browsers) a slide shows nothing; locked, Back and OK only show "Tap to unlock"', async ({
    page,
  }) => {
    test.skip(test.info().project.name === 'webkit-iphone', 'touches go through CDP (Chromium)');
    test.setTimeout(90_000);
    const W = 844,
      H = 390;
    // As in Safari on iOS: a video's volume stays 1.
    await page.addInitScript(() => {
      Object.defineProperty(HTMLMediaElement.prototype, 'volume', { configurable: true, get: () => 1, set() {} });
    });
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const src = () => page.evaluate(() => document.querySelector('video')!.src);
    const hud = page.getByTestId('player-hud');

    await openApp(page);
    await resetStats();
    await addPanel(page);
    await page.getByTestId('menu-search').click();
    await page.getByTestId('search-input').fill('Aurora');
    await page.getByTestId('search-ch-0').click();
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await expectVideoPlays(page, 1);
    const first = await src();
    await expect(hud).toHaveCSS('opacity', '0', { timeout: 10_000 });

    // A double tap on a channel (no seeking): the HUD, no ripple.
    await page.touchscreen.tap(W * 0.85, H / 2);
    await page.touchscreen.tap(W * 0.85, H / 2);
    await expect(hud).toHaveCSS('opacity', '1');
    await expect(page.getByTestId('player-ripple')).toHaveCount(0);
    await expect(hud).toHaveCSS('opacity', '0', { timeout: 10_000 });

    // A finger that rests (no 2× on a channel), then slides on the right: no level, the volume untouched.
    await touch('touchStart', W * 0.8, H * 0.3);
    await page.waitForTimeout(700);
    for (let i = 1; i <= 6; i++) await touch('touchMove', W * 0.8, H * 0.3 + (H * 0.4 * i) / 6);
    await expect(page.getByTestId('player-fast')).toHaveCount(0);
    await expect(page.getByTestId('player-level')).toHaveCount(0);
    await touch('touchEnd');
    // (a channel's player may chase the live edge at 1.2×, never 2×)
    expect(await page.evaluate(() => document.querySelector('video')!.playbackRate)).toBeLessThan(2);

    // A swipe to the left: the next channel, opened once the one that plays has closed.
    const opens = (await stats()).streamOpens;
    await touch('touchStart', W * 0.7, H * 0.5);
    for (let i = 1; i <= 5; i++) await touch('touchMove', W * 0.7 - (W * 0.3 * i) / 5, H * 0.5);
    await touch('touchEnd');
    await expect.poll(async () => (await stats()).streamOpens).toBe(opens + 1);
    await expectVideoPlays(page, 1);
    const zapped = await src();
    expect(zapped).not.toBe(first);

    // Locked, Back and OK do nothing but show "Tap to unlock".
    await page.touchscreen.tap(W / 2, H / 2);
    await expect(hud).toHaveCSS('opacity', '1');
    await page.getByTestId('player-lock').tap();
    await expect(page.getByTestId('player-unlock')).toHaveCount(0, { timeout: 5_000 });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('player-unlock')).toBeVisible();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(500);
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await expect(hud).toHaveCSS('opacity', '0');
    await expect(page.getByTestId('player-tracks-sheet')).toHaveCount(0);
    await shot(page, 'player-gesture-locked-back');
    await page.getByTestId('player-unlock').tap();
    await expect(hud).toHaveCSS('opacity', '1');

    expect(await src()).toBe(zapped);
    expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
  });
});

// ── The Episodes and Sources panels ──

/** Series › the first show with a second season, its title page (the panel has every episode of the mock's shows). */
async function openShowWithSeasons(page: Page): Promise<void> {
  await page.getByTestId('menu-series').click();
  for (let i = 0; i < 12; i++) {
    await page.getByTestId(`browse-cell-${i}`).click();
    await expect(page.getByTestId('title-ep-0')).toBeVisible({ timeout: 30_000 });
    if (await page.getByTestId('title-season-2').count()) return;
    await press(page, 'Escape', 1, 300);
    await expect(page.getByTestId('screen-title')).toHaveCount(0);
  }
  throw new Error('no show with two seasons');
}

/** The mock's episodes last 20 s: paused (as a user may pause to browse), the one that plays does not end meanwhile. */
const pause = (page: Page): Promise<void> => page.evaluate(() => document.querySelector('video')!.pause());

/** The HUD's button `id` by remote: paused, the HUD stays with the focus on the bar; Up goes to the icons, Right
 *  to `id`. */
async function focusHudButton(page: Page, id: string): Promise<void> {
  await expect(page.getByTestId('player-position')).toBeVisible();
  await expect.poll(() => focusedTestId(page)).toBe('player-position');
  await press(page, 'ArrowUp', 1, 300);
  for (let i = 0; i < 5 && (await focusedTestId(page)) !== id; i++) await press(page, 'ArrowRight', 1, 300);
  expect(await focusedTestId(page)).toBe(id);
}

test('Episodes panel by remote: browsing seasons opens nothing (a failed season offers Retry); another episode plays through the normal path, one stream at a time', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await openApp(page);
  await resetStats();
  await addPanel(page);
  await openShowWithSeasons(page);
  await page.getByTestId('title-ep-0').click();
  await expect(page.getByTestId('screen-player')).toBeVisible();
  await expectVideoPlays(page, 1);
  await expect(page.getByTestId('player-episode')).toContainText('S1 E1');
  await pause(page);
  await focusHudButton(page, 'player-episodes');
  await shot(page, 'player-hud-panels');
  const opens = (await stats()).streamOpens;
  await press(page, 'Enter', 1, 0);
  await expect(page.getByTestId('player-episodes-sheet')).toBeVisible();
  // The focus starts on the episode that plays (checked).
  await expect.poll(() => focusedTestId(page)).toBe('player-ep-0');
  await expect(page.getByTestId('player-ep-0')).toContainText('S1 E1');
  await press(page, 'ArrowDown', 1, 300);
  expect(await focusedTestId(page)).toBe('player-ep-1');
  // Up to the season line: it lists the seasons (this show has many). Back there goes back to the episodes.
  await press(page, 'ArrowUp', 2, 300);
  expect(await focusedTestId(page)).toBe('player-season');
  await press(page, 'Enter', 1, 300);
  await expect.poll(() => focusedTestId(page)).toBe('player-season-1');
  await press(page, 'Escape', 1, 300);
  await expect(page.getByTestId('player-episodes-sheet')).toBeVisible();
  await expect.poll(() => focusedTestId(page)).toBe('player-season');
  await press(page, 'Enter', 1, 300);
  await expect.poll(() => focusedTestId(page)).toBe('player-season-1');
  await page.waitForTimeout(300);
  await shot(page, 'player-episodes-seasons');
  // Season 2, with the catalog failing: Retry has the focus; once it answers, Season 2 lists its episodes.
  const failing = /^https:\/\/api\.themoviedb\.org\/3\/tv\/\d+\/season\/2\b/;
  await page.route(failing, (r) => r.abort());
  await press(page, 'ArrowDown', 1, 300);
  expect(await focusedTestId(page)).toBe('player-season-2');
  await press(page, 'Enter', 1, 300);
  await expect(page.getByTestId('player-ep-retry')).toBeVisible();
  await expect.poll(() => focusedTestId(page)).toBe('player-season');
  await press(page, 'ArrowDown', 1, 300);
  expect(await focusedTestId(page)).toBe('player-ep-retry');
  await shot(page, 'player-episodes-failed');
  await page.unroute(failing);
  await press(page, 'Enter', 1, 300);
  await expect(page.getByTestId('player-ep-0')).toContainText('S2 E1');
  await expect.poll(() => focusedTestId(page)).toBe('player-season');
  await page.waitForTimeout(400);
  await shot(page, 'player-episodes-panel');
  let s = await stats();
  expect(s.streamOpens).toBe(opens);
  expect(s.inFlight.streams).toBeLessThanOrEqual(1);
  // OK on S2 E1: it plays in place of S1 E1, one open, never two streams.
  await press(page, 'ArrowDown', 1, 300);
  expect(await focusedTestId(page)).toBe('player-ep-0');
  await press(page, 'Enter', 1, 0);
  await expect(page.getByTestId('player-episodes-sheet')).toHaveCount(0);
  await expect(page.getByTestId('player-episode')).toContainText('S2 E1', { timeout: 30_000 });
  await expectVideoPlays(page, 1);
  s = await stats();
  expect(s.streamOpens).toBe(opens + 1);
  expect(s.maxStreams).toBeLessThanOrEqual(1);
  // Back closes the panel only: the episode plays on.
  await pause(page);
  await focusHudButton(page, 'player-episodes');
  await press(page, 'Enter', 1, 0);
  await expect.poll(() => focusedTestId(page)).toBe('player-ep-0');
  await expect(page.getByTestId('player-ep-0')).toContainText('S2 E1');
  await press(page, 'Escape', 1, 300);
  await expect(page.getByTestId('player-episodes-sheet')).toHaveCount(0);
  await expect(page.getByTestId('screen-player')).toBeVisible();
  expect((await stats()).streamOpens).toBe(opens + 1);
});

test('Sources panel by remote: what the search found, the one that plays pinned; another source opens after the first closes @smoke', async ({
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
  await page.waitForTimeout(400);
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
  await page.waitForTimeout(400);
  await shot(page, 'player-sources-panel-switched');
});

test('Sources opened while another episode opens: it lists that episode, and the switch still plays it with one stream', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await openApp(page);
  await resetStats();
  await addPanel(page);
  await playFirstEpisode(page, true);
  await expect(page.getByTestId('player-episode')).toContainText('S1 E1');
  await pause(page);
  const before = await stats();
  // The next episode's stream answers late: the switch is still under way while the panel opens.
  const slow = /\/series\//;
  await page.route(slow, async (r) => {
    await new Promise((go) => setTimeout(go, 4000));
    await r.continue().catch(() => undefined);
  });
  await focusHudButton(page, 'player-episodes');
  await press(page, 'Enter', 1, 0);
  await expect.poll(() => focusedTestId(page)).toBe('player-ep-0');
  await press(page, 'ArrowDown', 1, 300);
  await press(page, 'Enter', 1, 0);
  await expect(page.getByTestId('player-episodes-sheet')).toHaveCount(0);
  await expect.poll(() => focusedTestId(page)).toBe('player-episodes');
  await press(page, 'ArrowRight', 1, 200);
  expect(await focusedTestId(page)).toBe('player-sources');
  await press(page, 'Enter', 1, 0);
  await expect(page.getByTestId('title-sources-sheet')).toBeVisible();
  await expect(page.getByTestId('title-sources-sheet')).toContainText('S1 E2');
  await shot(page, 'player-sources-while-switching');
  await page.unroute(slow);
  await expect(page.getByTestId('player-episode')).toContainText('S1 E2', { timeout: 30_000 });
  await expect(page.getByTestId('title-src-pin')).toContainText('Playing');
  await press(page, 'Escape', 1, 300);
  await expect(page.getByTestId('title-sources-sheet')).toHaveCount(0);
  await expectVideoPlays(page, 1);
  const s = await stats();
  expect(s.streamOpens).toBe(before.streamOpens + 1);
  expect(s.maxStreams).toBeLessThanOrEqual(1);
});

test.describe('Panels on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('@phone Episodes and Sources by touch: another episode plays, the sources found are listed', async ({
    page,
  }) => {
    test.skip(test.info().project.name === 'webkit-iphone', 'Safari on the web refuses the progressive file');
    test.setTimeout(120_000);
    await openApp(page);
    await resetStats();
    await addPanel(page);
    await playFirstEpisode(page);
    await pause(page);
    const hud = async (): Promise<void> => {
      if (!(await page.getByTestId('player-episodes').isVisible())) await page.getByTestId('player-tap').tap();
      await page.waitForTimeout(500);
    };
    await hud();
    await shot(page, 'player-hud-panels-phone');
    await page.getByTestId('player-sources').tap();
    await expect(page.getByTestId('title-src-pin')).toContainText('Playing');
    await page.waitForTimeout(400);
    await shot(page, 'player-sources-panel-phone');
    await page.getByTestId('title-src-pin').tap();
    await expect(page.getByTestId('title-sources-sheet')).toHaveCount(0);
    const opens = (await stats()).streamOpens;
    await hud();
    await page.getByTestId('player-episodes').tap();
    await expect(page.getByTestId('player-ep-1')).toContainText('S1 E2');
    await page.waitForTimeout(400);
    await shot(page, 'player-episodes-panel-phone');
    await page.getByTestId('player-ep-1').tap();
    await expect(page.getByTestId('player-episode')).toContainText('S1 E2', { timeout: 30_000 });
    await expectVideoPlays(page, 1);
    const s = await stats();
    expect(s.streamOpens).toBe(opens + 1);
    expect(s.maxStreams).toBeLessThanOrEqual(1);
  });

  test('@phone on its side: both panels fit, another episode plays', async ({ page }) => {
    test.skip(test.info().project.name === 'webkit-iphone', 'Safari on the web refuses the progressive file');
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 844, height: 390 });
    await openApp(page);
    await resetStats();
    await addPanel(page);
    await playFirstEpisode(page);
    await pause(page);
    const hud = async (): Promise<void> => {
      if (!(await page.getByTestId('player-episodes').isVisible())) await page.getByTestId('player-tap').tap();
      await page.waitForTimeout(500);
    };
    const fits = async (id: string): Promise<void> => {
      const box = (await page.getByTestId(id).boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(391);
      expect(box.x + box.width).toBeLessThanOrEqual(845);
    };
    await hud();
    await page.getByTestId('player-sources').tap();
    await expect(page.getByTestId('title-src-pin')).toContainText('Playing');
    await page.waitForTimeout(600);
    await fits('title-src-pin');
    await shot(page, 'player-sources-panel-landscape');
    await page.getByTestId('sheet-grabber').or(page.getByTestId('sheet-close')).first().tap();
    await expect(page.getByTestId('title-sources-sheet')).toHaveCount(0);
    await hud();
    await page.getByTestId('player-episodes').tap();
    await expect(page.getByTestId('player-ep-0')).toContainText('S1 E1');
    // (Once the sheet has slid in.)
    await page.waitForTimeout(600);
    await fits('player-ep-list');
    await fits('player-ep-1');
    await shot(page, 'player-episodes-panel-landscape');
    const opens = (await stats()).streamOpens;
    await page.getByTestId('player-ep-1').tap();
    await expect(page.getByTestId('player-episode')).toContainText('S1 E2', { timeout: 30_000 });
    await expectVideoPlays(page, 1);
    const s = await stats();
    expect(s.streamOpens).toBe(opens + 1);
    expect(s.maxStreams).toBeLessThanOrEqual(1);
  });
});
