// Every kind of source a user adds by hand, and what they do with it afterwards: a playlist by link with a guide link,
// a Stremio add-on with subtitle files, a Jellyfin server, editing and refreshing a source, a failed update, start
// over, and the parental PIN. Clicks like a touch screen, at 1920×1080, against the mocks (global-setup.ts).
import { expect, test, type Page } from '@playwright/test';
import {
  PASS,
  USER,
  addPanel,
  addSource,
  expectVideoPlays,
  focusedTestId,
  getKv,
  mock,
  openApp,
  openSection,
  openSettings,
  openSourcePage,
  openSources,
  panelLink,
  press,
  resetStats,
  shot,
  stats,
  waitSynced,
} from './helpers';

test.use({ viewport: { width: 1920, height: 1080 } });

const stremio = (): string => process.env.MONKTV_E2E_STREMIO!;
const jellyfin = (): string => process.env.MONKTV_E2E_JELLYFIN!;
/** The Jellyfin mock's synthetic account (tests/jellyfin-mock). */
const JF_USER = 'mock user',
  JF_PASS = 'p"ä,ss=1';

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

test('S1. a playlist by link, with a guide link: it syncs, the guide fills, a channel plays @smoke', async ({ page }) => {
  await openApp(page);
  await resetStats();
  await addSource(
    page,
    `${mock()}/lists/catalog.m3u`,
    `${mock()}/xmltv.php?username=${USER}&password=${encodeURIComponent(PASS)}`,
  );
  await expect(page.getByTestId('src-0-status')).toContainText('M3U', { timeout: 30_000 });
  await waitSynced(page);
  expect((await stats()).apiByAction['xmltv.php'] ?? 0).toBeGreaterThan(0);
  await shot(page, 'S1-playlist-settings');
  await page.getByTestId('menu-tv').click();
  await expect(page.getByTestId('tv-row-0')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1000);
  // The guide filled: the channels the mock's guide lists programmes for show them (most fixture channels have none,
  // and say "No guide"). The first one, Aurora Uno, is listed.
  const rows = await page.locator('[data-testid^="tv-row-"]').allInnerTexts();
  expect(rows.filter((r) => !/No guide/.test(r)).length).toBeGreaterThan(1);
  await expect(page.locator('[data-testid^="tv-cell-0-"]').first()).toBeVisible();
  await expect(page.getByTestId('tv-row-0')).not.toContainText('No guide');
  await shot(page, 'S1-playlist-guide');
  await page.getByTestId('tv-ch-0').click();
  await expectVideoPlays(page, 1);
  expect((await stats()).maxStreams).toBe(1);
  await shot(page, 'S1-playlist-live');
});

test('S2. a link that does not look like a list is asked about before anything is fetched', async ({ page }) => {
  await openApp(page);
  await resetStats();
  await addSource(page, `${mock()}/tv/one`);
  await expect(page.getByTestId('add-playlist-ask')).toBeVisible();
  await shot(page, 'S2-playlist-question');
  const s = await stats();
  expect(s.streamOpens).toBe(0);
  expect(JSON.stringify(s)).not.toContain('/tv/one');
});

/** The id of the source at `pos`, as the app saved it. */
const sourceId = (page: Page, pos = 0): Promise<string> =>
  page.evaluate(
    (i) =>
      new Promise<string>((ok) => {
        const r = indexedDB.open('monktv');
        r.onsuccess = () => {
          const g = r.result.transaction('kv').objectStore('kv').get('app:sources');
          g.onsuccess = () => ok(JSON.parse(g.result as string)[i].id);
        };
      }),
    pos,
  );

test('S3. the panel page shows its account; a new link replaces it in place, Update now syncs again, a failed update says why', async ({
  page,
}) => {
  await openApp(page);
  await addPanel(page);
  await openSourcePage(page);
  await expect(page.getByTestId('src-page-account')).toContainText(/Expires on .*3 streams at a time/);
  const id = await sourceId(page);
  // Change link or sign-in: the source keeps its id (and so its favourites, history and groups) and its name.
  await page.getByTestId('src-edit').click();
  await expect(page.getByTestId('settings-form')).toContainText('Change link or sign-in');
  await page.getByTestId('add-url').fill(panelLink());
  await shot(page, 'S3-change-link');
  await page.getByTestId('add-go').click();
  await expect(page.getByTestId('src-page')).toBeVisible();
  expect(await sourceId(page)).toBe(id);
  // A replaced source syncs at once.
  await expect(page.getByTestId('src-page-sync')).toContainText(/Updated today/, { timeout: 60_000 });
  // Update now: the lists are fetched again at once.
  await resetStats();
  await page.getByTestId('src-refresh').click();
  await expect
    .poll(async () => (await stats()).apiByAction.get_live_streams ?? 0, { timeout: 30_000 })
    .toBeGreaterThan(0);
  await expect(page.getByTestId('src-page-sync')).toContainText(/Updated today/, { timeout: 60_000 });
  // The panel now refuses the login: the page says so instead of keeping the old date, and the list marks the row.
  await page.route(/\/player_api\.php/, (r) =>
    r.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ user_info: { auth: 0 } }),
    }),
  );
  await page.getByTestId('src-refresh').click();
  await expect(page.getByTestId('src-page-sync')).toContainText('Update failed: the sign-in was not accepted', {
    timeout: 30_000,
  });
  await shot(page, 'S3-update-failed');
  await openSources(page);
  await expect(page.getByTestId('src-0-status')).toContainText('Update failed');
});

test('S4. a Stremio add-on: its stream plays and its subtitle file shows on the video @smoke', async ({ page }) => {
  await openApp(page);
  await addSource(page, `${stremio()}/subtitles/manifest.json`);
  await expect(page.getByTestId('src-0-status')).toContainText('Add-on', { timeout: 30_000 });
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

test('S9. add-ons as ARVIO: any manifest is taken by what it offers; the built-in OpenSubtitles gives subtitles to what plays, until it is switched off', async ({
  page,
}) => {
  await openApp(page);
  // The built-in add-on's host answers from the mock's subtitles-only add-on.
  const subs: string[] = [];
  await page.context().route(/^https:\/\/opensubtitles-v3\.strem\.io\//, async (r) => {
    const url = r.request().url().replace('https://opensubtitles-v3.strem.io/', `${stremio()}/opensubs/`);
    subs.push(url);
    await r.fulfill({ response: await r.fetch({ url }) });
  });
  await addSource(page, `${stremio()}/simple/manifest.json`);
  await expect(page.getByTestId('src-0-status')).toContainText('Add-on · Films · Series', { timeout: 30_000 });
  // A catalog-only add-on is added too, to Extras: it gives Home rows, never video.
  await addSource(page, `${stremio()}/catalog/manifest.json`);
  await expect(page.getByTestId('ext-1-status')).toContainText('Add-on · 1 Home row', { timeout: 30_000 });
  await expect(page.getByTestId('src-1')).toHaveCount(0);
  await expect(page.getByTestId('ext-0-status')).toContainText('Built-in · Subtitles');
  await expect(page.getByTestId('ext-0-on')).toHaveAttribute('aria-checked', 'true');
  await shot(page, 'S9-sources-builtin');
  await playFromSources(page);
  await expectVideoPlays(page, 1);
  expect(subs.some((u) => /\/opensubs\/subtitles\/movie\/tt\d+\.json/.test(u))).toBe(true);
  if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity !== '1'))
    await press(page, 'i', 1, 400);
  await page.getByTestId('player-tracks').click();
  // The device's language (English) only: the German and Brazilian files are left out.
  const sheet = page.getByTestId('player-tracks-sheet');
  await expect(sheet).toContainText('English');
  await expect(sheet).not.toContainText(/Deutsch|German|Portugu/);
  await shot(page, 'S9-builtin-subtitles');
  for (let i = 0; i < 4 && (await page.getByTestId('screen-player').count()); i++) await press(page, 'Escape', 1, 400);
  await expect(page.getByTestId('screen-player')).toHaveCount(0);
  // Switched off: kept, and nothing more is asked of it.
  await openSources(page);
  await page.getByTestId('ext-0-on').click();
  await expect(page.getByTestId('ext-0-on')).toHaveAttribute('aria-checked', 'false');
  await expect.poll(() => getKv(page, 'app:addons')).toEqual({ 'builtin-opensubtitles': false });
  const before = subs.length;
  // The same title again: its last used stream heads the Sources panel.
  await page.getByTestId('menu-home').click();
  await page.getByTestId('home-info').click();
  await page.getByTestId('title-sources').click();
  await page
    .getByRole('button', { name: /Mock answer/ })
    .first()
    .click();
  await expectVideoPlays(page, 1);
  expect(subs.length).toBe(before);
});

test('S5. a Jellyfin server: sign in, find a film, play it @smoke', async ({ page }) => {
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
  await addSource(page, jellyfin());
  await expect(page.getByTestId('add-user')).toBeVisible({ timeout: 20_000 });
  // The form puts the keyboard on the first sign-in field by itself: type once it has.
  await expect(page.getByTestId('add-user')).toBeFocused();
  await page.getByTestId('add-user').fill(JF_USER);
  await page.getByTestId('add-pass').fill(JF_PASS);
  await page.getByTestId('add-go').click();
  await expect(page.getByTestId('src-0-status')).toContainText('Jellyfin', { timeout: 30_000 });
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
  await openSettings(page);
  await page.getByTestId('settings-tab-adult').click();
  await page.getByTestId('settings-pin').click();
  await page.getByTestId('pin-input').fill('2468');
  await page.getByTestId('pin-ok').click();
  await expect(page.getByTestId('settings-pin')).toContainText('Change the PIN');
  await page.getByTestId('settings-adult').click();
  await expect(page.getByTestId('pin-dialog')).toBeVisible();
  await page.getByTestId('pin-input').fill('1111');
  await page.getByTestId('pin-ok').click();
  await expect(page.getByTestId('pin-dialog')).toContainText('That PIN is not right.');
  await shot(page, 'S7-pin-wrong');
  await page.getByTestId('pin-input').fill('2468');
  await page.getByTestId('pin-ok').click();
  await expect(page.getByTestId('pin-dialog')).toHaveCount(0);
  await expect(page.getByTestId('settings-adult')).toHaveAttribute('aria-checked', 'true');
  // Locked again after a restart.
  await page.reload();
  await expect(page.getByTestId('home-play')).toBeVisible();
  await openSettings(page);
  await page.getByTestId('settings-tab-adult').click();
  await expect(page.getByTestId('settings-adult')).toHaveAttribute('aria-checked', 'false');
  await shot(page, 'S7-parental');
});

test('S8. before its first sync a panel is never "not found": the title page says it is loading, then finds', async ({
  page,
}) => {
  await openApp(page);
  await resetStats();
  // The panel's film list arrives only when the test lets it.
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  await page.route(/action=get_vod_streams/, async (route) => {
    await gate;
    await route.continue();
  });
  await addSource(page, panelLink());
  await expect(page.getByTestId('settings-form')).toHaveCount(0, { timeout: 30_000 });
  await page.getByTestId('menu-home').click();
  await page.getByTestId('home-info').click();
  await expect(page.getByTestId('screen-title')).toBeVisible();
  // Play: nothing to open yet, and the player says why.
  await page.getByTestId('title-play').click();
  await expect(page.getByTestId('player-error')).toContainText('Your source is still loading');
  await shot(page, 'S8-play-not-ready');
  await page.getByTestId('player-other').click();
  await expect(page.getByTestId('title-sources-sheet')).toBeVisible();
  await expect(page.getByTestId('title-src-group-0')).toContainText('Its list has not loaded yet');
  await expect(page.getByTestId('title-src-empty')).toHaveCount(0);
  await shot(page, 'S8-sources-not-ready');
  // The sync ends: the open sheet searches again by itself.
  release();
  const candidate = page.locator('[data-testid^="title-src-0-"]').first();
  await expect(candidate).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('title-src-group-0')).toContainText('found');
  await shot(page, 'S8-sources-after-sync');
  expect((await stats()).streamOpens).toBe(0);
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('A1. @phone add a source: the kind first, then its fields at once', async ({ page }) => {
    await openApp(page);
    await resetStats();
    await openSources(page);
    await page.getByTestId('settings-add').click();
    await expect(page.getByTestId('settings-chooser')).toContainText('What do you want to add?');
    for (const k of ['xtream', 'm3u', 'stalker', 'jellyfin', 'stremio', 'link'])
      await expect(page.getByTestId(`add-kind-${k}`)).toBeVisible();
    // The web cannot talk to portals: dimmed, and a press says why instead of opening a form.
    await expect(page.getByTestId('add-kind-stalker')).toContainText('Android and iOS apps only');
    await page.getByTestId('add-kind-stalker').click();
    await expect(page.getByText(/^Portals \(Stalker\) work only/)).toBeVisible();
    await expect(page.getByTestId('settings-form')).toHaveCount(0);
    await shot(page, 'A1-chooser');
    // Xtream: server, username and password at once. Left empty, the sign-in is marked before any request.
    await page.getByTestId('add-kind-xtream').click();
    await expect(page.getByTestId('settings-form')).toContainText('Server address');
    await page.getByTestId('add-url').fill(mock());
    await page.getByTestId('add-go').click();
    await expect(page.getByTestId('settings-form')).toContainText('Fill in every field to sign in.');
    expect((await stats()).apiByAction).toEqual({});
    await page.getByTestId('add-user').fill(USER);
    await page.getByTestId('add-pass').fill(PASS);
    await shot(page, 'A1-xtream-form');
    await page.getByTestId('add-go').click();
    // Added: the form and the chooser go, Sources shows the one new row.
    await expect(page.getByTestId('settings-sources')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('settings-chooser')).toHaveCount(0);
    await expect(page.locator('[data-testid^="src-"][data-testid$="-on"]')).toHaveCount(1);
    await expect(page.getByTestId('src-0-status')).toContainText('Xtream', { timeout: 30_000 });
    // An M3U playlist by its link.
    await page.getByTestId('settings-add').click();
    await page.getByTestId('add-kind-m3u').click();
    await expect(page.getByTestId('settings-form')).toContainText('Playlist link');
    await page.getByTestId('add-url').fill(`${mock()}/lists/catalog.m3u`);
    await page.getByTestId('add-go').click();
    await expect(page.getByTestId('src-1-status')).toContainText('M3U', { timeout: 30_000 });
    // A Stremio add-on by its base link: its manifest is asked for.
    await page.getByTestId('settings-add').click();
    await page.getByTestId('add-kind-stremio').click();
    await page.getByTestId('add-url').fill(`${stremio()}/subtitles`);
    await page.getByTestId('add-go').click();
    await expect(page.getByTestId('src-2-status')).toContainText('Add-on', { timeout: 30_000 });
    await expect(page.locator('[data-testid^="src-"][data-testid$="-on"]')).toHaveCount(3);
    expect((await stats()).streamOpens).toBe(0);
  });
});

test('A2. TV keys: the chooser, Jellyfin, its sign-in by Return, added', async ({ page }) => {
  await openApp(page);
  await openSection(page, 'home');
  await openSection(page, 'settings');
  await expect.poll(() => focusedTestId(page)).toBe('settings-tab-sources');
  await press(page, 'ArrowRight', 1, 300);
  expect(await focusedTestId(page)).toBe('settings-add');
  await press(page, 'Enter', 1, 600);
  await expect(page.getByTestId('settings-chooser')).toBeVisible();
  // Any link first, then the kinds under IPTV, Media server and Add-ons.
  await expect.poll(() => focusedTestId(page)).toBe('add-kind-link');
  await expect(page.getByTestId('settings-chooser')).toContainText('Media server');
  await press(page, 'ArrowDown', 4, 250);
  expect(await focusedTestId(page)).toBe('add-kind-jellyfin');
  await shot(page, 'A2-tv-chooser');
  await press(page, 'Enter', 1, 600);
  await expect(page.getByTestId('settings-form')).toContainText('Jellyfin server');
  await expect(page.getByTestId('settings-form')).toContainText('Password (optional)');
  // Return walks the fields in order; on the last one it adds.
  await expect(page.getByTestId('add-url')).toBeFocused();
  await page.keyboard.type(jellyfin());
  await press(page, 'Enter');
  await expect(page.getByTestId('add-user')).toBeFocused();
  await page.keyboard.type(JF_USER);
  await press(page, 'Enter');
  await expect(page.getByTestId('add-pass')).toBeFocused();
  await page.keyboard.type(JF_PASS);
  await shot(page, 'A2-tv-jellyfin-form');
  await press(page, 'Enter');
  await expect(page.getByTestId('src-0-status')).toContainText('Jellyfin', { timeout: 30_000 });
  await expect(page.getByTestId('settings-chooser')).toHaveCount(0);
  // Where it went, and the focus on its row.
  await expect(page.getByText('Added · 1st in Play order')).toBeVisible();
  await expect.poll(() => focusedTestId(page)).toBe('src-0');
});

/** Three add-ons by their links: two that give video (Play order), one with subtitles only (Extras). */
async function threeAddons(page: Page): Promise<void> {
  await addSource(page, `${stremio()}/simple/manifest.json`);
  await expect(page.getByTestId('src-0-status')).toContainText('Add-on', { timeout: 30_000 });
  await addSource(page, `${stremio()}/object/manifest.json`);
  await expect(page.getByTestId('src-1-status')).toContainText('Add-on · Series', { timeout: 30_000 });
  await addSource(page, `${stremio()}/opensubs/manifest.json`);
  await expect(page.getByTestId('ext-1-status')).toContainText('Add-on · Subtitles', { timeout: 30_000 });
}
const names = async (page: Page): Promise<string[]> =>
  page.locator('[data-testid="src-list"] [data-testid^="src-"][role="button"]').allInnerTexts();

test('S12. Sources & add-ons: no sources, Extras still shown; only extras on, Play says to add a source', async ({
  page,
}) => {
  await openApp(page);
  await openSources(page);
  await expect(page.getByTestId('src-play-empty')).toContainText('Nothing to play from yet');
  await expect(page.getByTestId('ext-0-status')).toContainText('Built-in · Subtitles');
  await shot(page, 'S12-empty-tv');
  // A subtitles-only add-on joins Extras: Play still has nothing to play from.
  await addSource(page, `${stremio()}/opensubs/manifest.json`);
  await expect(page.getByTestId('ext-1-status')).toContainText('Add-on · Subtitles', { timeout: 30_000 });
  await expect(page.getByText('Added to Extras · Subtitles')).toBeVisible();
  await expect(page.getByTestId('src-play-empty')).toBeVisible();
  await page.getByTestId('menu-home').click();
  await page.getByTestId('home-play').click();
  await expect(page.getByText('Add a source in Settings to watch.')).toBeVisible();
  expect((await stats()).streamOpens).toBe(0);
});

test('S13. TV: OK held lifts a Play order row, Down carries it, Back drops it there; one order saved', async ({
  page,
}) => {
  await openApp(page);
  await threeAddons(page);
  await openSources(page);
  expect(await names(page)).toEqual([expect.stringContaining('Mock simple'), expect.stringContaining('Mock object')]);
  // From the category to its pane, then down to the first row.
  await page.getByTestId('settings-tab-sources').click();
  await press(page, 'ArrowRight', 1, 300);
  await expect.poll(() => focusedTestId(page)).toBe('settings-add');
  await press(page, 'ArrowDown', 1, 300);
  await expect.poll(() => focusedTestId(page)).toBe('src-0');
  await page.keyboard.down('Enter');
  await page.waitForTimeout(800);
  await page.keyboard.up('Enter');
  await expect(page.getByTestId('src-0-moving')).toContainText('Moving');
  await press(page, 'ArrowDown', 1, 300);
  await expect.poll(() => focusedTestId(page)).toBe('src-1');
  await expect(page.getByTestId('src-1-moving')).toBeVisible();
  // Left and Right stay on the carried row; nothing is saved before the drop.
  await press(page, 'ArrowRight', 1, 200);
  expect(await focusedTestId(page)).toBe('src-1');
  expect(await getKv(page, 'app:sources:order')).toBeUndefined();
  await shot(page, 'S13-tv-moving');
  await press(page, 'Escape', 1, 300);
  await expect(page.getByTestId('src-1-moving')).toHaveCount(0);
  await expect(page.getByTestId('settings-sources')).toBeVisible();
  expect(await names(page)).toEqual([expect.stringContaining('Mock object'), expect.stringContaining('Mock simple')]);
  const order = (await getKv<Record<string, string[]>>(page, 'app:sources:order'))!.main!;
  expect(order).toHaveLength(3);
  // OK drops too: back to the first place.
  await page.keyboard.down('Enter');
  await page.waitForTimeout(800);
  await page.keyboard.up('Enter');
  await press(page, 'ArrowUp', 1, 300);
  await press(page, 'Enter', 1, 300);
  await expect(page.getByTestId('src-0-moving')).toHaveCount(0);
  expect(await names(page)).toEqual([expect.stringContaining('Mock simple'), expect.stringContaining('Mock object')]);
  // A short OK still opens the row's page.
  await press(page, 'Enter', 1, 300);
  await expect(page.getByTestId('src-page')).toContainText('Gives: Films · Series');
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('S14. @phone a row dragged by its number, and a row held then dragged, to a new place', async ({ page }) => {
    await openApp(page);
    await threeAddons(page);
    await openSources(page);
    await shot(page, 'S14-phone-sources');
    const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
    // A row held lifts, then follows the finger (touches dispatched: Playwright only taps).
    const row = await box('src-0');
    const el = page.getByTestId('src-0');
    const at = (dy: number) => {
      const x = row.x + row.width / 2,
        y = row.y + row.height / 2 + dy;
      return { identifier: 1, clientX: x, clientY: y, pageX: x, pageY: y };
    };
    await el.dispatchEvent('touchstart', { touches: [at(0)], targetTouches: [at(0)], changedTouches: [at(0)] });
    await page.waitForTimeout(800);
    await expect(page.getByTestId('src-0-moving')).toBeVisible();
    for (let i = 1; i <= 8; i++) {
      const t = at((i * row.height) / 6);
      await el.dispatchEvent('touchmove', { touches: [t], targetTouches: [t], changedTouches: [t] });
    }
    const end = at((8 * row.height) / 6);
    await el.dispatchEvent('touchend', { touches: [], targetTouches: [], changedTouches: [end] });
    await expect(page.getByTestId('src-1-moving')).toHaveCount(0);
    expect(await names(page)).toEqual([expect.stringContaining('Mock object'), expect.stringContaining('Mock simple')]);
    // The number is a grip: it drags at once.
    const grip = await box('src-1-grip');
    const first = await box('src-row-0');
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++)
      await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 - (i * first.height) / 8);
    await expect(page.getByTestId('src-0-moving')).toBeVisible();
    await shot(page, 'S14-phone-dragging', false);
    await page.mouse.up();
    await expect(page.getByTestId('src-0-moving')).toHaveCount(0);
    expect(await names(page)).toEqual([expect.stringContaining('Mock simple'), expect.stringContaining('Mock object')]);
    expect((await getKv<Record<string, string[]>>(page, 'app:sources:order'))!.main).toHaveLength(3);
    await expect(page.getByTestId('src-page')).toHaveCount(0);
  });
});

test('S15. an add-on to set up first: Set up instead of its switch, its page opens, the new link turns it on; Update reads it again', async ({
  page,
}) => {
  await openApp(page);
  await addSource(page, `${stremio()}/config/manifest.json`);
  await expect(page.getByTestId('src-0-status')).toContainText('Add-on · Needs setup', { timeout: 30_000 });
  const setUp = page.getByTestId('src-0-on');
  await expect(setUp).toContainText('Set up');
  await setUp.click();
  await expect(page.getByTestId('setup-dialog')).toBeVisible();
  await shot(page, 'S15-setup-dialog');
  // Its page opens in the browser (only the configure page: no stream, no manifest asked again).
  const [tab] = await Promise.all([page.context().waitForEvent('page'), page.getByTestId('setup-open').click()]);
  expect(tab.url()).toBe(`${stremio()}/config/configure`);
  await tab.close();
  await page.getByTestId('setup-link').fill(`${stremio()}/config/c0nf/manifest.json`);
  await page.getByTestId('setup-save').click();
  await expect(page.getByTestId('setup-dialog')).toHaveCount(0);
  await expect(page.getByTestId('src-0-status')).toContainText('Add-on · Films · Series');
  await expect(page.getByTestId('src-0-on')).toHaveAttribute('aria-checked', 'true');
  // Update: the manifest once more, nothing else.
  await openSourcePage(page, 0);
  await page.getByTestId('src-update').click();
  await expect(page.getByText('Updated: Mock config')).toBeVisible();
  await expect(page.getByTestId('src-refresh')).toHaveCount(0);
  expect((await stats()).streamOpens).toBe(0);
});
