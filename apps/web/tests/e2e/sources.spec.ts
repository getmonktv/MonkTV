// Every kind of source a user adds by hand, and what they do with it afterwards: a playlist by link with a guide link,
// a Stremio add-on with subtitle files, a Jellyfin server, editing and refreshing a source, a failed update, start
// over, and the parental PIN. Clicks like a touch screen, at 1920×1080, against the mocks (global-setup.ts).
import { expect, test, type Page } from '@playwright/test';
import { PASS, USER, addPanel, expectVideoPlays, mock, openApp, press, resetStats, shot, stats } from './helpers';

test.use({ viewport: { width: 1920, height: 1080 } });

const stremio = (): string => process.env.MONKTV_E2E_STREMIO!;
const jellyfin = (): string => process.env.MONKTV_E2E_JELLYFIN!;
/** The Jellyfin mock's synthetic account (tests/jellyfin-mock). */
const JF_USER = 'mock user',
  JF_PASS = 'p"ä,ss=1';

/** Settings → Add a source → the link (and a guide link) → Add, by clicks. Stops where the form asks for more. */
async function openAdd(page: Page, url: string, guide?: string): Promise<void> {
  await page.getByTestId('menu-settings').click();
  await page.getByTestId('settings-add').click();
  await page.getByTestId('add-url').fill(url);
  if (guide) {
    await page.getByTestId('add-guide').click();
    await page.getByTestId('add-epg').fill(guide);
  }
  await page.getByTestId('add-go').click();
}

/** The billboard's title (first trending film) → Sources → the first candidate of the first source → the player. */
async function playFromSources(page: Page): Promise<void> {
  await page.getByTestId('menu-home').click();
  await page.getByTestId('home-info').click();
  await expect(page.getByTestId('screen-title')).toBeVisible();
  await page.getByTestId('title-sources').click();
  const candidate = page.locator('[data-testid^="title-src-0-"]').first();
  await expect(candidate).toBeVisible({ timeout: 30_000 });
  await candidate.click();
  await expect(page.getByTestId('screen-player')).toBeVisible();
}

test('S1. a playlist by link, with a guide link: it syncs, the guide fills, a channel plays', async ({ page }) => {
  await openApp(page);
  await resetStats();
  await openAdd(
    page,
    `${mock()}/lists/catalog.m3u`,
    `${mock()}/xmltv.php?username=${USER}&password=${encodeURIComponent(PASS)}`,
  );
  await expect(page.getByTestId('src-0')).toContainText('Playlist', { timeout: 30_000 });
  await expect(page.getByTestId('src-0-status')).toContainText(/Updated/, { timeout: 60_000 });
  expect((await stats()).apiByAction['xmltv.php'] ?? 0).toBeGreaterThan(0);
  await shot(page, 'S1-playlist-settings');
  await page.getByTestId('menu-guide').click();
  await expect(page.getByTestId('guide-row-0')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1000);
  // Most rows show programmes (a few channels of the fixture have no guide id).
  const rows = await page.locator('[data-testid^="guide-row-"]').allInnerTexts();
  expect(rows.filter((r) => !/No guide for this channel/.test(r)).length).toBeGreaterThan(rows.length / 2);
  await shot(page, 'S1-playlist-guide');
  await page.getByTestId('menu-live').click();
  await page.locator('[data-testid^="live-row-"]').first().click();
  await expectVideoPlays(page, 1);
  expect((await stats()).maxStreams).toBe(1);
  await shot(page, 'S1-playlist-live');
});

test('S2. a link that does not look like a list is asked about before anything is fetched', async ({ page }) => {
  await openApp(page);
  await resetStats();
  await openAdd(page, `${mock()}/tv/one`);
  await expect(page.getByTestId('add-playlist-ask')).toBeVisible();
  await shot(page, 'S2-playlist-question');
  const s = await stats();
  expect(s.streamOpens).toBe(0);
  expect(JSON.stringify(s)).not.toContain('/tv/one');
});

test('S3. the panel row shows its account; edit renames it in place, Update now syncs again, a failed update says why', async ({
  page,
}) => {
  await openApp(page);
  await addPanel(page);
  await expect(page.getByTestId('src-0-account')).toContainText(/Expires .* · 3 streams at a time/);
  // Edit: a name of the user's own; the source keeps its id (and so its favourites and history).
  const id = await page.evaluate(
    () =>
      new Promise<string>((ok) => {
        const r = indexedDB.open('monktv');
        r.onsuccess = () => {
          const g = r.result.transaction('kv').objectStore('kv').get('app:sources');
          g.onsuccess = () => ok(JSON.parse(g.result as string)[0].id);
        };
      }),
  );
  await page.getByTestId('src-0-edit').click();
  await expect(page.getByTestId('settings-add-sheet')).toContainText('Guide link');
  await page.getByTestId('add-name').fill('Living room panel');
  await shot(page, 'S3-edit-sheet');
  await page.getByTestId('add-go').click();
  await expect(page.getByTestId('src-0')).toContainText('Living room panel');
  const idAfter = await page.evaluate(
    () =>
      new Promise<string>((ok) => {
        const r = indexedDB.open('monktv');
        r.onsuccess = () => {
          const g = r.result.transaction('kv').objectStore('kv').get('app:sources');
          g.onsuccess = () => ok(JSON.parse(g.result as string)[0].id);
        };
      }),
  );
  expect(idAfter).toBe(id);
  // Update now: the lists are fetched again at once.
  await resetStats();
  await page.getByTestId('src-0-refresh').click();
  await expect
    .poll(async () => (await stats()).apiByAction.get_live_streams ?? 0, { timeout: 30_000 })
    .toBeGreaterThan(0);
  await expect(page.getByTestId('src-0-status')).toContainText(/Updated today/, { timeout: 60_000 });
  // The panel now refuses the login: the row says so instead of keeping the old date.
  await page.route(/\/player_api\.php/, (r) =>
    r.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ user_info: { auth: 0 } }),
    }),
  );
  await page.getByTestId('src-0-refresh').click();
  await expect(page.getByTestId('src-0-status')).toContainText('Update failed: the sign-in was not accepted', {
    timeout: 30_000,
  });
  await shot(page, 'S3-update-failed');
});

test('S4. a Stremio add-on: its stream plays and its subtitle file shows on the video', async ({ page }) => {
  await openApp(page);
  await openAdd(page, `${stremio()}/subtitles/manifest.json`);
  await expect(page.getByTestId('src-0')).toContainText('Stremio add-on', { timeout: 30_000 });
  await playFromSources(page);
  await expectVideoPlays(page, 1);
  if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity !== '1'))
    await press(page, 'i', 1, 400);
  await page.getByTestId('player-tracks').click();
  await expect(page.getByTestId('player-tracks-sheet')).toContainText('English [CC]');
  await page.getByTestId('player-tracks-sheet').getByText('English [CC]').click();
  // The file is fetched on selection, turned into cues, and drawn by the browser over the video.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const v = document.querySelector('video')!;
          const t = Array.from(v.textTracks).find((x) => x.mode === 'showing');
          return t && t.cues ? t.cues.length : 0;
        }),
      { timeout: 15_000 },
    )
    .toBeGreaterThan(1);
  await page.evaluate(() => {
    const v = document.querySelector('video')!;
    v.currentTime = 1.5;
  });
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const t = Array.from(document.querySelector('video')!.textTracks).find((x) => x.mode === 'showing');
          return t && t.activeCues && t.activeCues.length ? (t.activeCues[0] as VTTCue).text : '';
        }),
      { timeout: 10_000 },
    )
    .toBe('First cue');
  await page.evaluate(() => document.querySelector('video')!.pause());
  await shot(page, 'S4-stremio-subtitle-sheet');
  await press(page, 'Escape', 1, 300);
  await expect(page.getByTestId('player-tracks-sheet')).toHaveCount(0);
  await page.evaluate(() => {
    const v = document.querySelector('video')!;
    v.currentTime = 1.5;
  });
  await page.waitForTimeout(800);
  await shot(page, 'S4-stremio-subtitles');
});

test('S5. a Jellyfin server: sign in, find a film, play it', async ({ page }) => {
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
    if (/\/movie\/100002\b/.test(url)) {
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
    }
    return r.fulfill({
      json: {
        page: 1,
        results: /query=Mock/.test(url) ? [{ ...film, media_type: 'movie', vote_average: 7 }] : [],
        total_pages: 1,
        total_results: 1,
      },
    });
  });
  await openAdd(page, jellyfin());
  await expect(page.getByTestId('add-user')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('add-user').fill(JF_USER);
  await page.getByTestId('add-pass').fill(JF_PASS);
  await page.getByTestId('add-go').click();
  await expect(page.getByTestId('src-0')).toContainText('Jellyfin server', { timeout: 30_000 });
  await page.getByTestId('menu-search').click();
  await page.getByTestId('search-input').fill('Mock Film');
  await page.getByTestId('search-grid').getByText('Mock Film 2', { exact: true }).first().click();
  await expect(page.getByTestId('screen-title')).toBeVisible();
  await page.getByTestId('title-sources').click();
  const candidate = page.locator('[data-testid^="title-src-0-"]').first();
  await expect(candidate).toBeVisible({ timeout: 30_000 });
  await shot(page, 'S5-jellyfin-sources');
  await candidate.click();
  await expectVideoPlays(page, 1);
  await shot(page, 'S5-jellyfin-play');
});

test('S6. a title with saved progress offers Start over, which plays from the beginning', async ({ page: first }) => {
  let page = first;
  await openApp(page);
  await addPanel(page);
  // The first film of Movies, as its title page asks the catalog for it.
  await page.getByTestId('menu-movies').click();
  const asked = page.waitForRequest(/api\.themoviedb\.org\/3\/movie\/\d+\?/);
  await page.getByTestId('browse-cell-0').click();
  const tmdb = Number(/\/movie\/(\d+)\?/.exec((await asked).url())![1]);
  const name = await page.getByTestId('title-name').innerText();
  // Progress saved earlier on this device: 10 minutes into it.
  await page.evaluate(
    (f) =>
      new Promise<void>((ok) => {
        const entry = {
          key: `tmdb:movie:${f.tmdb}`,
          at: Date.now(),
          title: { id: `tmdb:movie:${f.tmdb}`, type: 'movie', tmdb: f.tmdb, name: f.name },
          position: 600,
          duration: 6000,
        };
        const o = indexedDB.open('monktv');
        o.onsuccess = () => {
          const tx = o.result.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(JSON.stringify([entry]), 'app:user');
          tx.oncomplete = () => ok();
        };
      }),
    { tmdb, name },
  );
  // A new tab reads it (reloading this one would save its own state over it first).
  page = await page.context().newPage();
  await page.goto('/');
  await expect(page.getByTestId('home-play')).toBeVisible();
  await expect(page.getByTestId('row-continue')).toBeVisible();
  await page.getByTestId('menu-movies').click();
  await page.getByTestId('browse-cell-0').click();
  await expect(page.getByTestId('title-name')).toContainText(name);
  await expect(page.getByTestId('title-play')).toContainText('Continue');
  await expect(page.getByTestId('title-restart')).toBeVisible();
  await shot(page, 'S6-title-start-over');
  await page.getByTestId('title-restart').click();
  await expect(page.getByTestId('screen-player')).toBeVisible();
  await expectVideoPlays(page, 1);
  // From the start: the 20 s test film would have ended at 600 s.
  expect(await page.evaluate(() => document.querySelector('video')!.currentTime)).toBeLessThan(15);
});

test('S7. parental PIN: adult content needs the PIN to show', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('menu-settings').click();
  await page.getByTestId('settings-tab-parental').click();
  await page.getByTestId('settings-pin').click();
  await page.getByTestId('pin-input').fill('2468');
  await page.getByTestId('pin-ok').click();
  await expect(page.getByTestId('settings-pin')).toContainText('Change the PIN');
  await page.getByTestId('settings-adult').click();
  await expect(page.getByTestId('settings-pin-dialog')).toBeVisible();
  await page.getByTestId('pin-input').fill('1111');
  await page.getByTestId('pin-ok').click();
  await expect(page.getByTestId('settings-pin-dialog')).toContainText('That PIN is not right.');
  await shot(page, 'S7-pin-wrong');
  await page.getByTestId('pin-input').fill('2468');
  await page.getByTestId('pin-ok').click();
  await expect(page.getByTestId('settings-pin-dialog')).toHaveCount(0);
  await expect(page.getByTestId('settings-adult')).toHaveAttribute('aria-checked', 'true');
  // Locked again after a restart.
  await page.reload();
  await expect(page.getByTestId('home-play')).toBeVisible();
  await page.getByTestId('menu-settings').click();
  await page.getByTestId('settings-tab-parental').click();
  await expect(page.getByTestId('settings-adult')).toHaveAttribute('aria-checked', 'false');
  await shot(page, 'S7-parental');
});
