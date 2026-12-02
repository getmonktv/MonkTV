// The player as a user meets it when a stream misbehaves or brings its own subtitles: a live channel that stops sending
// (a stuck panel), and a Jellyfin film with a subtitle file on the server. At 1920×1080, against the mocks.
import { expect, test, type Page } from '@playwright/test';
import {
  addPanel,
  addSource,
  expectVideoPlays,
  focusedTestId,
  openApp,
  openSection,
  resetStats,
  shot,
  stats,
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
