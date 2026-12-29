// Every kind of source a user adds by hand, and what they do with it afterwards: a playlist by link with a guide link,
// a Stremio add-on with subtitle files, Jellyfin, Emby and Plex servers, editing and refreshing a source, a failed update, start
// over, and the parental PIN. Clicks like a touch screen, at 1920×1080, against the mocks (fixtures.ts).
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { start as startJellyfin } from '../../../../tests/jellyfin-mock/server.ts';
import { start as startPlex } from '../../../../tests/plex-mock/server.ts';
import { STREAMS } from '../../../../tests/test-streams.ts';
import { expect, test } from './fixtures';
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
  plexTv,
  press,
  putKv,
  quiet,
  resetStats,
  restartWith,
  saveSettings,
  shot,
  stats,
  waitSynced,
} from './helpers';

test.use({ viewport: { width: 1920, height: 1080 } });

const stremio = (): string => process.env.MONKTV_E2E_STREMIO!;
const jellyfin = (): string => process.env.MONKTV_E2E_JELLYFIN!;
/** What a media server mock plays. */
const VIDEO = STREAMS && join(STREAMS, 'mp4_h264_aac.mp4');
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

test('S1. a playlist by link, with a guide link: it syncs, the guide fills, a channel plays', async ({ page }) => {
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
  await quiet(page);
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

test('S1b. a source’s form shows its link and sign-in, copies each of them, and the panel’s one link', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page);
  await addPanel(page);
  await openSourcePage(page);
  await page.getByTestId('src-edit').click();
  await expect(page.getByTestId('add-url')).toHaveValue(mock());
  await expect(page.getByTestId('add-user')).toHaveValue(USER);
  await expect(page.getByTestId('add-pass')).toHaveValue(PASS);
  await expect(page.getByTestId('add-pass')).toHaveAttribute('type', 'password');
  await shot(page, 'S1b-edit');
  const copied = (): Promise<string> => page.evaluate(() => navigator.clipboard.readText());
  await page.getByTestId('add-url-copy').click();
  expect(await copied()).toBe(mock());
  await page.getByTestId('add-pass-copy').click();
  expect(await copied()).toBe(PASS);
  await page.getByTestId('add-copy').click();
  expect(await copied()).toBe(panelLink());
  // On a phone the word for it never covers Save.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId('add-user-copy').click();
  const said = await page.getByText('Copied').boundingBox();
  const save = await page.getByTestId('add-go').boundingBox();
  expect(said!.y + said!.height).toBeLessThan(save!.y);
  await shot(page, 'S1b-edit-phone');
  // Saved as it is: the same source, still working.
  await page.getByTestId('add-go').click();
  await expect(page.getByTestId('settings-form')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByTestId('src-page')).toBeVisible();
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

test('S4. a Stremio add-on: its stream plays and its subtitle file shows on the video', async ({ page }) => {
  await openApp(page);
  await addSource(page, `${stremio()}/subtitles/manifest.json`);
  await expect(page.getByTestId('src-0-status')).toContainText('Add-on', { timeout: 30_000 });
  await playFromSources(page);
  await expectVideoPlays(page, 1);
  if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity !== '1'))
    await press(page, 'i', 1, 400);
  await page.getByTestId('player-subtitles').click();
  // Its own file of the stream, named by its language, from the add-on, for the deaf and hard of hearing ("[CC]").
  await expect(page.getByTestId('player-sub-lang-1')).toContainText('English');
  await expect(page.getByTestId('player-sub-lang-1')).toContainText('SDH');
  await shot(page, 'S4-stremio-subtitle-sheet');
  // Picked: it plays and the panel closes.
  await page.getByTestId('player-sub-lang-1').click();
  await expect(page.getByTestId('player-subtitles-sheet')).toHaveCount(0);
  // The file is fetched on selection, turned into cues, and drawn by the browser over the video.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const v = document.querySelector('video')!;
          const t = Array.from(v.textTracks).find((x) => x.mode !== 'disabled');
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
          const t = Array.from(document.querySelector('video')!.textTracks).find((x) => x.mode !== 'disabled');
          return t && t.activeCues && t.activeCues.length ? (t.activeCues[0] as VTTCue).text : '';
        }),
      { timeout: 10_000 },
    )
    .toBe('First cue');
  // Drawn by MonkTV over the picture, not by the browser.
  await expect(page.getByTestId('subtitle-lines')).toHaveText('First cue');
  await page.evaluate(() => document.querySelector('video')!.pause());
  await page.evaluate(() => {
    const v = document.querySelector('video')!;
    v.currentTime = 1.5;
  });
  await shot(page, 'S4-stremio-subtitles');
});

test('S4b. two subtitle languages at once: English, then Italian as the second line, both drawn at the bottom', async ({
  page,
}) => {
  await openApp(page);
  await addSource(page, `${stremio()}/subtitles/manifest.json`);
  await expect(page.getByTestId('src-0-status')).toContainText('Add-on', { timeout: 30_000 });
  await playFromSources(page);
  await expectVideoPlays(page, 1);
  const subtitles = async () => {
    if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity !== '1'))
      await press(page, 'i', 1, 400);
    await page.getByTestId('player-subtitles').click();
  };
  await subtitles();
  // No first line yet: no second line to pick.
  await expect(page.getByTestId('player-sub-second')).toHaveCount(0);
  await page.getByTestId('player-sub-lang-1').click(); // English
  await subtitles();
  await page.getByTestId('player-sub-second').click();
  // The second line's list: English is the first line, so it is not offered again.
  await expect(page.getByTestId('player-subtitles-sheet')).not.toContainText('English');
  await page.getByTestId('player-subtitles-sheet').getByText('Italian').click();
  await expect(page.getByTestId('player-subtitles-sheet')).toHaveCount(0);
  await page.evaluate(() => {
    const v = document.querySelector('video')!;
    v.pause();
    v.currentTime = 1.5;
  });
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            Array.from(document.querySelector('video')!.textTracks).filter(
              (t) => t.mode !== 'disabled' && t.activeCues && t.activeCues.length,
            ).length,
        ),
      { timeout: 15_000 },
    )
    .toBe(2);
  // One block: the second language (Italian) above the first, smaller.
  const drawn = page.getByTestId('subtitle-lines').locator(':scope > *');
  await expect(drawn).toHaveCount(2);
  const [top, bottom] = await drawn.evaluateAll((s) => s.map((e) => parseFloat(getComputedStyle(e).fontSize)));
  expect(top).toBeLessThan(bottom!);
  await shot(page, 'S4b-two-subtitle-lines');
  // Subtitles off: the second line goes too.
  await subtitles();
  await page.getByTestId('player-sub-lang-0').click();
  await expect
    .poll(() =>
      page.evaluate(
        () => Array.from(document.querySelector('video')!.textTracks).filter((t) => t.mode !== 'disabled').length,
      ),
    )
    .toBe(0);
});

test('S9. add-ons: any manifest is taken by what it offers; the built-in OpenSubtitles gives subtitles to what plays, until it is switched off', async ({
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
  await expect(page.getByTestId('src-0-status')).toContainText('Add-on · Movies · Series', { timeout: 30_000 });
  // A catalog-only add-on is added too, to Extras: it gives Home rows, never video.
  await addSource(page, `${stremio()}/catalog/manifest.json`);
  await expect(page.getByTestId('ext-1-status')).toContainText('Add-on · 1 Home row', { timeout: 30_000 });
  await expect(page.getByTestId('src-1')).toHaveCount(0);
  await expect(page.getByTestId('ext-0')).toContainText('Built-in · Subtitles');
  await expect(page.getByTestId('ext-0')).toHaveAttribute('aria-checked', 'true');
  await shot(page, 'S9-sources-builtin');
  await playFromSources(page);
  await expectVideoPlays(page, 1);
  expect(subs.some((u) => /\/opensubs\/subtitles\/movie\/tt\d+\.json/.test(u))).toBe(true);
  if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity !== '1'))
    await press(page, 'i', 1, 400);
  await page.getByTestId('player-subtitles').click();
  // The device's language (English) first; the others follow (S19).
  const sheet = page.getByTestId('player-subtitles-sheet');
  await expect(sheet).toContainText('English');
  await shot(page, 'S9-builtin-subtitles');
  for (let i = 0; i < 4 && (await page.getByTestId('screen-player').count()); i++) await press(page, 'Escape', 1, 400);
  await expect(page.getByTestId('screen-player')).toHaveCount(0);
  // Switched off: kept, and nothing more is asked of it.
  await openSources(page);
  await page.getByTestId('ext-0').click();
  await expect(page.getByTestId('ext-0')).toHaveAttribute('aria-checked', 'false');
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

/** The media server mocks' films are "Mock Film n" with TMDB id 100000 + n: the catalog mock learns film 2. */
async function mockFilm(page: Page): Promise<void> {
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
}
/** Finds that film in Search and plays it from the first source. */
async function playMockFilm(page: Page, name: string): Promise<void> {
  await page.getByTestId('menu-search').click();
  await page.getByTestId('search-input').fill('Mock Film');
  await page.locator('[data-testid^="card-search-row-"][aria-label="Mock Film 2"]').first().click();
  await expect(page.getByTestId('screen-title')).toBeVisible();
  await page.getByTestId('title-sources').click();
  const candidate = page.locator('[data-testid^="title-src-0-"]').first();
  await expect(candidate).toBeVisible({ timeout: 30_000 });
  await shot(page, `${name}-sources`);
  await candidate.click();
  await expectVideoPlays(page, 1);
  await shot(page, `${name}-play`);
}
async function signInToServer(page: Page): Promise<void> {
  await expect(page.getByTestId('add-user')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('add-user').fill(JF_USER);
  await page.getByTestId('add-pass').fill(JF_PASS);
  await page.getByTestId('add-go').click();
}

test('S5. a Jellyfin server: sign in, find a film, play it', async ({ page }) => {
  await openApp(page);
  await mockFilm(page);
  await addSource(page, jellyfin());
  // The form puts the keyboard on the first sign-in field by itself: type once it has.
  await expect(page.getByTestId('add-user')).toBeFocused({ timeout: 20_000 });
  await signInToServer(page);
  await expect(page.getByTestId('src-0-status')).toContainText('Jellyfin', { timeout: 30_000 });
  await playMockFilm(page, 'S5-jellyfin');
});

test('S5b. an Emby server, chosen in the list: sign in, find a film, play it', async ({ page }) => {
  const emby = await startJellyfin({ emby: true, movies: 30, file: VIDEO });
  await openApp(page);
  await mockFilm(page);
  await openSources(page);
  await page.getByTestId('settings-add').click();
  await expect(page.getByTestId('add-kind-emby')).toBeVisible();
  await quiet(page);
  await shot(page, 'S5b-kinds');
  await page.getByTestId('add-kind-emby').click();
  await page.getByTestId('add-url').fill(emby.url);
  await shot(page, 'S5b-form');
  await signInToServer(page);
  await expect(page.getByTestId('src-0-status')).toContainText('Emby', { timeout: 30_000 });
  await playMockFilm(page, 'S5b-emby');
  await emby.close();
});

for (const [device, viewport] of [
  ['phone', { width: 390, height: 844 }],
  ['wide', { width: 1920, height: 1080 }],
] as const)
  test(`S5c. ${device}: Plex signs in with a code, opened on its page; the account's server is added and plays`, async ({
    page,
  }) => {
    const plex = await startPlex({ file: VIDEO });
    await page.setViewportSize(viewport);
    await openApp(page);
    await mockFilm(page);
    await plexTv(page, plex);
    const opened: string[] = [];
    await page.exposeFunction('__opened', (url: string) => void opened.push(url));
    await page.evaluate(() => {
      window.open = (url) => {
        (window as unknown as { __opened(u: string): void }).__opened(String(url));
        return null;
      };
    });
    await openSources(page);
    await page.getByTestId('settings-add').click();
    await page.getByTestId('add-kind-plex').click();
    await expect(page.getByTestId('code-code')).toHaveText('M0CK');
    await quiet(page);
    await shot(page, `S5c-${device}-code`);
    await page.getByTestId('code-open').click();
    await expect.poll(() => opened).toEqual(['https://www.plex.tv/link/?pin=M0CK']);
    plex.signIn();
    await expect(page.getByTestId('src-0-status')).toContainText('Plex', { timeout: 30_000 });
    await quiet(page);
    await shot(page, `S5c-${device}-added`);
    await playMockFilm(page, `S5c-${device}-plex`);
    await plex.close();
  });

test('S5d. a Plex account with several servers asks which one, and with none says so; signed in again it keeps its server', async ({
  page,
}) => {
  const plex = await startPlex({ resources: [] });
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  await plexTv(page, plex);
  await openSources(page);
  await page.getByTestId('settings-add').click();
  await page.getByTestId('add-kind-plex').click();
  await expect(page.getByTestId('code-code')).toBeVisible();
  plex.signIn();
  await expect(page.getByTestId('code-message')).toContainText('no server', { timeout: 20_000 });
  await shot(page, 'S5d-none');
  plex.options.resources = [
    plex.resource(),
    plex.resource({ name: 'Another house', clientIdentifier: 'mockplex0002', owned: false }),
  ];
  await page.getByTestId('code-again').click();
  await expect(page.getByTestId('code-code')).toBeVisible();
  plex.signIn();
  await expect(page.getByTestId('code-server-1')).toContainText('Another house', { timeout: 20_000 });
  await shot(page, 'S5d-choose');
  await page.getByTestId('code-server-0').click();
  await expect(page.getByTestId('src-0-status')).toContainText('Plex', { timeout: 30_000 });
  await openSourcePage(page);
  await shot(page, 'S5d-page');
  await page.getByTestId('src-edit').click();
  await expect(page.getByTestId('code-code')).toBeVisible();
  plex.signIn();
  await expect(page.getByTestId('src-page')).toBeVisible({ timeout: 20_000 });
  await openSources(page);
  await expect(page.getByTestId('src-1')).toHaveCount(0);
  await plex.close();
});

test('S7. parental PIN: adult content needs the PIN to show', async ({ page }) => {
  await openApp(page);
  await openSettings(page);
  await page.getByTestId('settings-tab-adult').click();
  await page.getByTestId('settings-pin').click();
  await page.getByTestId('pin-input').fill('2468');
  await page.getByTestId('pin-ok').click();
  await expect(page.getByTestId('settings-pin')).toContainText('Change PIN');
  await page.getByTestId('settings-adult').click();
  await expect(page.getByTestId('pin-dialog')).toBeVisible();
  await page.getByTestId('pin-input').fill('1111');
  await page.getByTestId('pin-ok').click();
  await expect(page.getByTestId('pin-dialog')).toContainText('Wrong PIN');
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
  // To search again is offered first.
  await expect(
    page
      .locator('[data-testid^="player-"][role="button"]')
      .filter({ hasText: /Try again|Other sources/ })
      .first(),
  ).toHaveText('Try again');
  await shot(page, 'S8-play-not-ready');
  await page.getByTestId('player-other').click();
  await expect(page.getByTestId('title-sources-sheet')).toBeVisible();
  // The line of its sync says it, not a sentence too.
  await expect(page.getByTestId('title-src-group-0')).toContainText(/% · (Channels|Movies)/);
  await expect(page.getByTestId('title-src-group-0')).not.toContainText('Its list has not loaded yet');
  await expect(page.getByTestId('title-src-empty')).toHaveCount(0);
  await shot(page, 'S8-sources-not-ready');
  // The sync ends: the open sheet searches again by itself.
  release();
  const candidate = page.locator('[data-testid^="title-src-0-"]').first();
  await expect(candidate).toBeVisible({ timeout: 30_000 });
  await shot(page, 'S8-sources-after-sync');
  expect((await stats()).streamOpens).toBe(0);
});

test('S16. cards say a release still to come and a title none of the sources has: a panel from its lists, an add-on for the card rested on; no stream', async ({
  page,
}) => {
  await openApp(page);
  await resetStats();
  await page.getByTestId('menu-movies').click();
  // Page 1 of a mock list: the titles in no library are every 4th; the second of them comes out next year.
  const card = (pos: number) => page.getByTestId(`card-browse-trending-${pos}`);
  await expect(card(7).getByTestId('upcoming')).toHaveText(`15 Mar ${new Date().getUTCFullYear() + 1}`);
  // No source yet: nothing is said of what sources have.
  await expect(card(3)).toBeVisible();
  await expect(page.getByTestId('no-source')).toHaveCount(0);
  await addSource(page, panelLink());
  await waitSynced(page);
  await page.getByTestId('menu-movies').click();
  await expect(card(3).getByTestId('no-source')).toHaveText('No source');
  await expect(card(0)).toBeVisible();
  await expect(card(0).getByTestId('no-source')).toHaveCount(0);
  // The date says more than "No source".
  await expect(card(7).getByTestId('upcoming')).toBeVisible();
  await expect(card(7).getByTestId('no-source')).toHaveCount(0);
  await shot(page, 'S16-movies-notes');
  // An add-on can say only over the network: no note while browsing, and it is asked only for the card rested on.
  await addSource(page, `${stremio()}/empty/manifest.json`);
  await expect(page.getByTestId('src-1-status')).toContainText('Add-on', { timeout: 30_000 });
  await page.getByTestId('menu-movies').click();
  await expect(card(3)).toBeVisible();
  await page.waitForTimeout(500);
  await expect(card(3).getByTestId('no-source')).toHaveCount(0);
  const asked = async (): Promise<string[]> =>
    ((await (await fetch(`${stremio()}/__stats`)).json()) as { requests: { name: string; path: string }[] }).requests
      .filter((r) => r.name === 'empty' && r.path.indexOf('/stream/') >= 0)
      .map((r) => r.path);
  expect(await asked()).toEqual([]);
  for (let i = 0; i < 6 && !/^card-browse-trending-/.test((await focusedTestId(page)) ?? ''); i++)
    await press(page, 'ArrowDown');
  while (((await focusedTestId(page)) ?? '') < 'card-browse-trending-3') await press(page, 'ArrowRight');
  expect(await focusedTestId(page)).toBe('card-browse-trending-3');
  await expect(card(3).getByTestId('no-source')).toBeVisible({ timeout: 10_000 });
  // The one title outside the panel, by the IMDb id the catalog gives (Quartz Meridian).
  expect(await asked()).toEqual(['/empty/stream/movie/tt9000001.json']);
  await shot(page, 'S16-rested-addon');
  expect((await stats()).streamOpens).toBe(0);
});

/** The titles of the mock's public lists that are in no library (fixtures/iptv/lib/meta.ts OUTSIDE). */
const OUTSIDE = /Quartz Meridian|The Paper Lighthouse|Vela Nona|Zephyr Protocol|Kumquat Season/;

test('S20. Hide unavailable with a remote: Movies shows without what the panel lacks, never a card that goes once shown; a title opened from the row comes back to the same card; no stream', async ({
  page,
}) => {
  await openApp(page);
  await resetStats();
  await addSource(page, panelLink());
  await waitSynced(page);
  await page.getByTestId('menu-movies').click();
  const card = (pos: number) => page.getByTestId(`card-browse-trending-${pos}`);
  const label = async (pos: number): Promise<string> => (await card(pos).getAttribute('aria-label')) ?? '';
  // Off (the default): the panel's films and, every 4th, those it lacks.
  await expect(card(3)).toHaveAttribute('aria-label', 'Quartz Meridian');
  const fifth = await label(4);
  expect(fifth).not.toMatch(OUTSIDE);
  // On, by the remote: Settings › Sources, the line under the Play order.
  await openSection(page, 'settings');
  await expect.poll(() => focusedTestId(page)).toBe('settings-tab-sources');
  await press(page, 'ArrowRight', 1, 300);
  await press(page, 'ArrowDown', 2, 300);
  expect(await focusedTestId(page)).toBe('src-hide-missing');
  await expect(page.getByTestId('src-hide-missing')).toHaveAttribute('aria-checked', 'false');
  await press(page, 'Enter', 1, 300);
  await expect(page.getByTestId('src-hide-missing')).toHaveAttribute('aria-checked', 'true');
  await shot(page, 'S20-tv-hide-on');
  // Movies: the row shows its titles once known, the missing ones never among them (watched while it loads).
  await openSection(page, 'movies');
  const cards = page.locator('[data-testid^="card-browse-"]');
  const labels = (): Promise<string[]> =>
    cards.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  // Sampled every 50 ms until the row has its cards (a read that does not wait for them).
  const seen: string[] = [];
  for (let i = 0; i < 40; i++) {
    const now = await labels();
    seen.push(...now);
    if (await card(3).count()) break;
    await page.waitForTimeout(50);
  }
  await expect(card(3)).toHaveAttribute('aria-label', fifth);
  seen.push(...(await labels()));
  expect(seen.filter((l) => OUTSIDE.test(l))).toEqual([]);
  await expect(page.getByTestId('no-source')).toHaveCount(0);
  await shot(page, 'S20-tv-movies-hidden');
  // The fourth card by keys, its page, Back: the same card has the focus.
  for (let i = 0; i < 6 && !/^card-browse-trending-/.test((await focusedTestId(page)) ?? ''); i++)
    await press(page, 'ArrowDown');
  while (((await focusedTestId(page)) ?? '') < 'card-browse-trending-3') await press(page, 'ArrowRight');
  expect(await focusedTestId(page)).toBe('card-browse-trending-3');
  await press(page, 'Enter', 1, 600);
  await expect(page.getByTestId('screen-title')).toBeVisible();
  await press(page, 'Escape', 1, 800);
  await expect.poll(() => focusedTestId(page)).toBe('card-browse-trending-3');
  await expect(card(3)).toHaveAttribute('aria-label', fifth);
  // Off again: the row as before.
  await openSection(page, 'settings');
  await expect.poll(() => focusedTestId(page)).toBe('settings-tab-sources');
  await press(page, 'ArrowRight', 1, 300);
  await press(page, 'ArrowDown', 2, 300);
  await press(page, 'Enter', 1, 300);
  await expect(page.getByTestId('src-hide-missing')).toHaveAttribute('aria-checked', 'false');
  await openSection(page, 'movies');
  await expect(card(3)).toHaveAttribute('aria-label', 'Quartz Meridian');
  expect((await stats()).streamOpens).toBe(0);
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

test('S12. Sources: no sources, Extras still shown; only extras on, Play says to add a source', async ({ page }) => {
  await openApp(page);
  await openSources(page);
  await expect(page.getByTestId('src-play-empty')).toContainText('No sources yet');
  await expect(page.getByTestId('ext-0')).toContainText('Built-in · Subtitles');
  await shot(page, 'S12-empty-tv');
  // A subtitles-only add-on joins Extras: Play still has nothing to play from.
  await addSource(page, `${stremio()}/opensubs/manifest.json`);
  await expect(page.getByTestId('ext-1-status')).toContainText('Add-on · Subtitles', { timeout: 30_000 });
  await expect(page.getByText('Source added')).toBeVisible();
  await expect(page.getByTestId('src-play-empty')).toBeVisible();
  await page.getByTestId('menu-home').click();
  await page.getByTestId('home-play').click();
  await expect(page.getByText('Add a source first')).toBeVisible();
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
  await expect(page.getByTestId('src-0-moving')).toBeVisible();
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
  await expect(page.getByTestId('src-page')).toContainText('Movies · Series');
});

test('S15. an add-on to set up first: Set up instead of its switch, its page opens, the new link turns it on; Update reads it again', async ({
  page,
}) => {
  await openApp(page);
  await addSource(page, `${stremio()}/config/manifest.json`);
  await expect(page.getByTestId('src-0-status')).toContainText('Add-on · Movies · Series', { timeout: 30_000 });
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
  await expect(page.getByTestId('src-0-status')).toContainText('Add-on · Movies · Series');
  await expect(page.getByTestId('src-0-on')).toHaveAttribute('aria-checked', 'true');
  // Update: the manifest once more, nothing else.
  await openSourcePage(page, 0);
  await page.getByTestId('src-update').click();
  await expect(page.getByText('Updated: Mock config')).toBeVisible();
  await expect(page.getByTestId('src-refresh')).toHaveCount(0);
  expect((await stats()).streamOpens).toBe(0);
});

test('S16. a big panel syncing says how far it is: count and percentage on its row, its page and TV, wide and on a phone', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await openApp(page);
  // 300k channels, streamed gzipped with no length and slowed down: a sync that lasts.
  await addSource(page, panelLink('scale=huge;drip=1500'));
  await expect(page.getByTestId('settings-form')).toHaveCount(0, { timeout: 30_000 });
  await openSources(page);
  const counted = /\d+% · Channels \d{1,3}(,\d{3})+/;
  await expect(page.getByTestId('src-0-status')).toHaveText(counted, { timeout: 60_000 });
  const first = await page.getByTestId('src-0-status').innerText();
  await expect(page.getByTestId('src-0-status-bar')).toBeVisible();
  await shot(page, 'S16-sync-row', false);
  // The count moves while the row stays.
  await expect.poll(() => page.getByTestId('src-0-status').innerText()).not.toBe(first);
  await openSourcePage(page, 0);
  await expect(page.getByTestId('src-page-sync')).toHaveText(counted);
  await shot(page, 'S16-sync-page');
  await page.getByTestId('menu-tv').click();
  const tv = page.locator('[data-testid$="sync-line"]');
  await expect(tv).toHaveText(counted);
  await shot(page, 'S16-sync-tv');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(tv).toHaveText(counted);
  await shot(page, 'S16-sync-tv-phone');
  await openSources(page);
  await expect(page.getByTestId('src-0-status')).toHaveText(counted);
  await shot(page, 'S16-sync-row-phone', false);
  // Nothing was ever opened as a stream.
  expect((await stats()).streamOpens).toBe(0);
});

test('S25. a source updates in the background beside a video that plays on; a zap stops it before the next stream opens', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await openApp(page);
  // Every answer of the panel comes 2 s late: an update that lasts.
  await addPanel(page, 'click', 'ttfb=2000');
  // Never updated on this device: it updates at start, until a stream opens; then beside the video after 30 s.
  await restartWith(page, () => putKv(page, 'app:sync', {}));
  await page.getByTestId('menu-tv').click();
  await expect(page.getByTestId('tv-row-0')).toBeVisible({ timeout: 30_000 });
  await quiet(page);
  await press(page, 'ArrowRight', 1, 400);
  await press(page, 'Enter', 1, 300);
  await expectVideoPlays(page, 1);
  const opened = await stats();
  expect(opened.streams[opened.streams.length - 1]!.api).toBe(0);
  await expect
    .poll(async () => (await stats()).apiByAction.get_live_streams ?? 0, { timeout: 60_000 })
    .toBeGreaterThan(opened.apiByAction.get_live_streams ?? 0);
  // The video goes on beside it.
  await expectVideoPlays(page, 3);
  await shot(page, 'S25-playing-while-updating', false);
  // A zap while one of its requests is out: the update stops first, so the stream opens alone.
  await expect.poll(async () => (await stats()).inFlight.api, { timeout: 30_000 }).toBeGreaterThan(0);
  const zap = await stats();
  await press(page, 'PageUp', 1, 100);
  await expect.poll(async () => (await stats()).streamOpens, { timeout: 30_000 }).toBe(zap.streamOpens + 1);
  await expectVideoPlays(page, 1);
  const s = await stats();
  expect(s.streams[s.streams.length - 1]!.api).toBe(0);
  expect(s.maxStreams).toBe(1);
});

test('S17. the guide says where it comes from: the panel’s own, a playlist’s header link, none, or why the user’s link fails; TV points to it', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await openApp(page);
  const status = page.getByTestId('src-guide-status');
  // The add form does not push a link: the source's own guide comes by itself, a link is an extra below Add.
  await openSources(page);
  await page.getByTestId('settings-add').click();
  await page.getByTestId('add-kind-link').click();
  await expect(page.getByTestId('add-guide-extra')).toContainText('Add guide link');
  await expect(page.getByTestId('add-epg')).toHaveCount(0);
  await shot(page, 'S17-add-form');
  await page.getByTestId('add-url').fill(panelLink());
  await page.getByTestId('add-go').click();
  // A panel: its own guide (xmltv.php), some channels of all.
  await waitSynced(page, 0);
  await openSourcePage(page, 0);
  await expect(status).toHaveText(/^[\d,]+\/[\d,]+ channels · until \w{3} \d+ \w{3}$/);
  await expect(page.getByTestId('src-guide')).toContainText('Provider');
  await shot(page, 'S17-guide-panel');
  // A playlist with url-tvg in its header.
  await addSource(page, `${mock()}/lists/bom-crlf.m3u`);
  await waitSynced(page, 1);
  await openSourcePage(page, 1);
  await expect(status).toHaveText(/ channels? · until /);
  await expect(page.getByTestId('src-guide')).toContainText('Playlist');
  // A playlist without any guide: its page and its row say so.
  await addSource(page, `${mock()}/lists/plain.m3u`);
  await waitSynced(page, 2);
  await expect(page.getByTestId('src-2-status')).toContainText('No guide');
  await shot(page, 'S17-rows');
  await openSourcePage(page, 2);
  await expect(status).toHaveText('No guide');
  await expect(page.getByTestId('src-guide')).toContainText('None');
  await shot(page, 'S17-guide-none');
  // A link of the user's that is not there: why, and the link row says it is the user's.
  await page.getByTestId('src-guide').click();
  await expect(page.getByTestId('guide-reset')).toHaveCount(0);
  await page.getByTestId('guide-input').fill(`${mock()}/lists/missing.xml`);
  await page.getByTestId('guide-save').click();
  await expect(status).toHaveText('Link not found', { timeout: 60_000 });
  await expect(page.getByTestId('src-guide')).toContainText('Yours');
  await shot(page, 'S17-guide-broken');
  // With only that playlist on, TV says its guide did not load and takes the remote to its guide link.
  for (const pos of [0, 1]) {
    await openSources(page);
    await openSourcePage(page, pos);
    await page.getByTestId('src-use').click();
  }
  await page.getByTestId('menu-tv').click();
  await expect(page.getByTestId('tv-no-guide')).toContainText('Guide not loaded');
  await shot(page, 'S17-tv-banner', false);
  // By remote: from the categories into the guide, then Up reaches the banner's button.
  await quiet(page);
  await press(page, 'ArrowRight', 1, 300);
  for (let i = 0; i < 4 && (await focusedTestId(page)) !== 'tv-open-sources'; i++) await press(page, 'ArrowUp', 1, 300);
  expect(await focusedTestId(page)).toBe('tv-open-sources');
  await expect(page.getByTestId('tv-open-sources')).toContainText('Details');
  await press(page, 'Enter', 1, 400);
  await expect(page.getByTestId('src-page')).toBeVisible();
  await expect.poll(() => focusedTestId(page)).toBe('src-guide');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(status).toBeVisible();
  await shot(page, 'S17-guide-broken-phone', false);
  // A phone shows it over a category's channels.
  await page.getByTestId('menu-tv').click();
  await page.getByText('All channels').first().click();
  await expect(page.getByTestId('tv-no-guide')).toContainText('Guide not loaded');
  await shot(page, 'S17-tv-banner-phone', false);
  expect((await stats()).streamOpens).toBe(0);
});

/** The billboard's film, its Sources sheet open and answered: by keys (TV) or taps. */
async function openSourcesSheet(page: Page, keys: boolean): Promise<void> {
  await page.getByTestId('menu-home').click();
  if (keys) {
    await expect(page.getByTestId('home-play')).toBeVisible();
    for (let i = 0; i < 4 && (await focusedTestId(page)) !== 'home-info'; i++) await press(page, 'ArrowRight');
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe('title-play');
    await press(page, 'ArrowRight');
    await expect.poll(() => focusedTestId(page)).toBe('title-sources');
    await press(page, 'Enter');
  } else {
    await page.getByTestId('home-info').click();
    await page.getByTestId('title-sources').click();
  }
  await expect(page.getByTestId('title-sources-sheet')).toBeVisible();
  await expect(page.getByTestId('title-src-progress')).toHaveCount(0, { timeout: 30_000 });
}

for (const mode of ['light', 'dark'] as const) {
  for (const device of ['phone', 'tv'] as const) {
    test(`S18. ${device}, ${mode === 'light' ? 'Day' : 'Night'}: the Sources sheet says what each copy is and marks the one Play opens first; a quality filter hides a copy`, async ({
      page,
    }) => {
      if (device === 'phone') await page.setViewportSize({ width: 390, height: 844 });
      await openApp(page);
      // The billboard stays the catalogue's #1 (a film) after the reload.
      await saveSettings(page, { mode }, ['app:home:heroes']);
      await expect(page.getByTestId('home-play')).toBeVisible();
      await addPanel(page);
      await expect(page.getByText('Source added')).toHaveCount(0, { timeout: 10_000 });
      await resetStats();
      await openSourcesSheet(page, device === 'tv');
      // What the panel says of its films (get_vod_info): API calls only, no stream.
      await expect(page.getByTestId('title-src-0-0')).toBeVisible();
      const s = await stats();
      expect(s.apiByAction.get_vod_info ?? 0).toBeGreaterThan(0);
      expect(s.streamOpens).toBe(0);
      const first = page.getByTestId('title-src-0-0');
      // Its resolution, codecs and container, from what the panel sends; the chips in their fixed order.
      await expect(first).toContainText(/4K|1080p|720p|SD/);
      await expect(first).toContainText(/H264|HEVC/);
      await expect(first).toContainText(/MP4|MKV|TS|AVI/);
      if (device === 'tv') expect(await focusedTestId(page)).toBe('title-src-0-0');
      await shot(page, `S18-sources-${device}-${mode === 'light' ? 'day' : 'night'}`);
      if (device === 'phone' || mode === 'dark') return;
      // A quality filter that matches the first copy's name hides it on this device.
      const label = (await first.getAttribute('aria-label')) ?? '';
      expect(label).not.toBe('');
      await press(page, 'Escape');
      const pattern = `^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?: |$)`;
      await saveSettings(page, { qualityFilters: [{ id: 'f1', name: 'This copy', pattern, on: true }] }, [
        'app:home:heroes',
      ]);
      await expect(page.getByTestId('home-play')).toBeVisible();
      await openSourcesSheet(page, true);
      await expect(page.getByTestId('title-sources-sheet').getByLabel(label, { exact: true })).toHaveCount(0);
      expect((await stats()).streamOpens).toBe(0);
    });
  }
}

for (const mode of ['light', 'dark'] as const) {
  for (const device of ['phone', 'tv'] as const) {
    test(`S19. ${device}, ${mode === 'light' ? 'Day' : 'Night'}: the Subtitles panel names each language once, opens a language of several files on its own page, and lists every language the add-ons answered`, async ({
      page,
    }) => {
      if (device === 'phone') await page.setViewportSize({ width: 390, height: 844 });
      await openApp(page);
      await saveSettings(page, { mode });
      // The built-in add-on's host answers from the mock's subtitles-only add-on: 5 English files, 11 other languages.
      await page.context().route(/^https:\/\/opensubtitles-v3\.strem\.io\//, async (r) => {
        const url = r.request().url().replace('https://opensubtitles-v3.strem.io/', `${stremio()}/opensubs/`);
        await r.fulfill({ response: await r.fetch({ url }) });
      });
      await addSource(page, `${stremio()}/simple/manifest.json`);
      await expect(page.getByTestId('src-0-status')).toContainText('Add-on', { timeout: 30_000 });
      await expect(page.getByText('Source added')).toHaveCount(0, { timeout: 10_000 });
      await playFromSources(page);
      await expectVideoPlays(page, 1);
      await page.evaluate(() => document.querySelector('video')!.pause());
      if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity !== '1'))
        await press(page, 'i', 1, 400);
      await page.getByTestId('player-subtitles').click();
      // A remote's first key shows the focus where the panel put it.
      if (device === 'tv') await press(page, 'ArrowUp');
      const sheet = page.getByTestId('player-subtitles-sheet');
      // Off first, chosen; then the device's language once: its five files are on its own page.
      await expect(page.getByTestId('player-sub-lang-0')).toContainText('Off');
      await expect(page.getByTestId('player-sub-lang-1')).toContainText('English');
      await expect(page.getByTestId('player-sub-lang-1')).toContainText('5');
      await expect(sheet).toContainText('Other languages');
      if (device === 'tv') await expect.poll(() => focusedTestId(page)).toBe('player-sub-lang-0');
      await shot(page, `S19-tracks-${device}-${mode === 'light' ? 'day' : 'night'}`);
      // English: its page, titled with its name; each file says the release it was made for. The video's name says
      // none: the add-on's order, none noted as matching.
      if (device === 'tv') {
        await press(page, 'ArrowDown');
        await expect.poll(() => focusedTestId(page)).toBe('player-sub-lang-1');
        await press(page, 'Enter', 1, 400);
        await expect.poll(() => focusedTestId(page)).toBe('player-sub-version-0');
      } else await page.getByTestId('player-sub-lang-1').click();
      await expect(page.getByTestId('player-sub-version-0')).toContainText('OpenSubtitles v3');
      await expect(page.getByTestId('player-sub-version-0')).not.toContainText('File');
      await expect(page.getByTestId('player-sub-version-1')).toContainText('WEB-DL · OTHER');
      await expect(page.getByTestId('player-sub-version-4')).toContainText('HDTV · TVGRP');
      await expect(sheet).not.toContainText('Matches this source');
      await expect(sheet).not.toContainText('Other languages');
      await shot(page, `S19-tracks-${device}-${mode === 'light' ? 'day' : 'night'}-english`);
      // Back: the languages again, on English; the panel stays.
      if (device === 'tv') await press(page, 'Escape', 1, 400);
      else await page.getByTestId('sheet-back').click();
      await expect(page.getByTestId('player-sub-lang-1')).toContainText('English');
      await expect(sheet).toContainText('Other languages');
      if (device === 'tv') await expect.poll(() => focusedTestId(page)).toBe('player-sub-lang-1');
      // Every other language once, by name: none is left out (the list mounts what is in view: scroll to the end).
      // Its region where it reads differently, next to its language; languages no engine table had (Hermes: CLDR's).
      const others = [
        'Arabic',
        'French',
        'German',
        'Italian',
        'Japanese',
        'Persian',
        'Portuguese (Brazil)',
        'Sinhala',
        'Spanish',
        'Spanish (Latin America)',
        'Urdu',
      ];
      const names: string[] = [];
      for (let pos = 2; pos < 2 + others.length; pos++) {
        if (device === 'tv') {
          await press(page, 'ArrowDown');
          await expect.poll(() => focusedTestId(page)).toBe(`player-sub-lang-${pos}`);
        } else
          await page
            .getByTestId('player-sub-lang-list')
            .locator('div')
            .evaluateAll((els) => els.forEach((e) => e.scrollHeight > e.clientHeight + 4 && (e.scrollTop += 64)));
        const row = page.getByTestId(`player-sub-lang-${pos}`);
        await expect(row).toBeVisible();
        names.push(((await row.innerText()).split('\n')[0] ?? '').trim());
      }
      expect(names).toEqual(others);
      // Spanish has two files: its count, and its page.
      await expect(page.getByTestId('player-sub-lang-10')).toContainText('2');
      await shot(page, `S19-tracks-${device}-${mode === 'light' ? 'day' : 'night'}-others`);
      // Back closes the panel.
      if (device === 'tv') {
        await press(page, 'Escape', 1, 400);
        await expect(sheet).toHaveCount(0);
      }
    });
  }
}

for (const device of ['phone', 'tv'] as const) {
  test(`S21. ${device}: inside a language, each version says the release it was made for; the one found by the stream's hash comes first, noted, and plays by itself`, async ({
    page,
  }) => {
    // A phone held sideways, as when watching; a TV at 1920×1080.
    if (device === 'phone') await page.setViewportSize({ width: 844, height: 390 });
    await openApp(page);
    await saveSettings(page, { textLanguages: ['en'] });
    // The built-in OpenSubtitles answers from the mock: 5 English files, two of them made for the stream's release.
    await page.context().route(/^https:\/\/opensubtitles-v3\.strem\.io\//, async (r) => {
      const url = r.request().url().replace('https://opensubtitles-v3.strem.io/', `${stremio()}/opensubs/`);
      await r.fulfill({ response: await r.fetch({ url }) });
    });
    await addSource(page, `${stremio()}/releases/manifest.json`);
    await expect(page.getByTestId('src-0-status')).toContainText('Add-on', { timeout: 30_000 });
    await expect(page.getByText('Source added')).toHaveCount(0, { timeout: 10_000 });
    await playFromSources(page);
    await expectVideoPlays(page, 1);
    await page.evaluate(() => document.querySelector('video')!.pause());
    await showHud(page);
    // The profile's language plays by itself: the file OpenSubtitles found by the stream's hash (the add-on gave it),
    // exact, so first; it has no name of its own.
    if (device === 'phone') await expect(page.getByTestId('player-subtitles')).toHaveText('English');
    await page.getByTestId('player-subtitles').click();
    await expect(page.getByTestId('player-sub-lang-1')).toContainText('English');
    await expect(page.getByTestId('player-sub-lang-1')).toContainText('Matches this source');
    await expect(page.getByTestId('player-sub-lang-1')).not.toContainText('File');
    if (device === 'tv') {
      // The focus starts on what plays: a key moves it from there, even while the panel slides in. Only my
      // languages: Off and English, then the line right under them, Second language (not the farther Delay).
      await press(page, 'ArrowDown');
      await expect.poll(() => focusedTestId(page)).toBe('player-sub-second');
      await press(page, 'ArrowUp');
      await expect.poll(() => focusedTestId(page)).toBe('player-sub-lang-1');
      await press(page, 'Enter', 1, 400);
      await expect.poll(() => focusedTestId(page)).toBe('player-sub-version-0');
    } else await page.getByTestId('player-sub-lang-1').click();
    // Its page: the file found by the hash first (the one that matches), then the two made for this release (the
    // plain one, then SDH), then the add-on's order.
    const version = (i: number) => page.getByTestId(`player-sub-version-${i}`);
    await expect(version(0)).toContainText('Matches this source');
    await expect(version(0)).not.toContainText('BluRay');
    await expect(version(1)).toContainText('BluRay · MOCKRG');
    await expect(version(1)).not.toContainText('SDH');
    await expect(version(1)).not.toContainText('Matches');
    await expect(version(2)).toContainText('SDH · BluRay · MOCKRG');
    await expect(version(3)).toContainText('OpenSubtitles v3');
    await expect(version(3)).not.toContainText('·');
    await expect(version(4)).toContainText('WEB-DL · OTHER');
    await expect(version(5)).toContainText('HDTV · TVGRP');
    await expect(page.getByTestId('player-subtitles-sheet')).not.toContainText('File');
    await shot(page, `S21-subtitle-versions-${device}`);
    // Another version plays when picked; the language's row says which.
    if (device === 'tv') {
      await press(page, 'ArrowDown', 4);
      await expect.poll(() => focusedTestId(page)).toBe('player-sub-version-4');
      await press(page, 'Enter', 1, 400);
    } else await version(4).click();
    await expect(page.getByTestId('player-subtitles-sheet')).toHaveCount(0);
    await showHud(page);
    await page.getByTestId('player-subtitles').click();
    await expect(page.getByTestId('player-sub-lang-1')).toContainText('WEB-DL · OTHER');
  });
}

test('S22. phone: the Subtitles panel stays where the finger leaves it: scrolled past the rows it draws, it never moves back by itself', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  // The built-in OpenSubtitles answers 40 languages, as for a popular film: far longer than the panel, whose rows
  // mount only near the view.
  await page.context().route(/^https:\/\/opensubtitles-v3\.strem\.io\//, async (r) => {
    const url = r.request().url().replace('https://opensubtitles-v3.strem.io/', `${stremio()}/polyglot/`);
    await r.fulfill({ response: await r.fetch({ url }) });
  });
  await addSource(page, `${stremio()}/simple/manifest.json`);
  await expect(page.getByTestId('src-0-status')).toContainText('Add-on', { timeout: 30_000 });
  await expect(page.getByText('Source added')).toHaveCount(0, { timeout: 10_000 });
  await playFromSources(page);
  await expectVideoPlays(page, 1);
  await page.evaluate(() => document.querySelector('video')!.pause());
  await showHud(page);
  await page.getByTestId('player-subtitles').click();
  await expect(page.getByTestId('player-sub-lang-0')).toContainText('Off');
  // Scrolled down step by step to the end, as a finger does: each offset holds. Before, the row with the focus (Off)
  // unmounted once out of the drawn rows, norigin gave its focus to another row, and the list scrolled to that one.
  const moved = await page.evaluate(async () => {
    const list = document.querySelector('[data-testid="player-sub-lang-list"]')!;
    const el = Array.from(list.querySelectorAll<HTMLElement>('div')).find((e) => e.scrollHeight > e.clientHeight + 4)!;
    for (let n = 0; n < 60 && el.scrollTop + el.clientHeight < el.scrollHeight - 2; n++) {
      el.scrollTop += 80;
      const at = el.scrollTop;
      for (let i = 0; i < 6; i++) {
        await new Promise((r) => setTimeout(r, 100));
        if (Math.abs(el.scrollTop - at) > 1) return `${at} → ${el.scrollTop}`;
      }
    }
    return '';
  });
  expect(moved).toBe('');
  // The last language is in view: the whole list was reached.
  await expect(page.getByTestId('player-sub-lang-40')).toBeInViewport();
  await shot(page, 'S22-subtitles-scrolled-phone');
});

for (const device of ['phone', 'tv'] as const) {
  for (const mode of ['light', 'dark'] as const) {
    test(`S23. ${device}, ${mode === 'light' ? 'Day' : 'Night'}: only my languages: the Subtitles panel shows the profile's first and second subtitle languages, its switch shows them all, and Settings sets both languages and the switch`, async ({
      page,
    }) => {
      if (device === 'phone') await page.setViewportSize({ width: 390, height: 844 });
      const day = `${device}-${mode === 'light' ? 'day' : 'night'}`;
      await openApp(page);
      // Italian first, English second; the switch is on by default.
      await saveSettings(page, { mode, textLanguages: ['it', 'en'] });
      await page.context().route(/^https:\/\/opensubtitles-v3\.strem\.io\//, async (r) => {
        const url = r.request().url().replace('https://opensubtitles-v3.strem.io/', `${stremio()}/polyglot/`);
        await r.fulfill({ response: await r.fetch({ url }) });
      });
      await addSource(page, `${stremio()}/simple/manifest.json`);
      await expect(page.getByTestId('src-0-status')).toContainText('Add-on', { timeout: 30_000 });
      await expect(page.getByText('Source added')).toHaveCount(0, { timeout: 10_000 });
      await playFromSources(page);
      await expectVideoPlays(page, 1);
      await page.evaluate(() => document.querySelector('video')!.pause());
      await showHud(page);
      await page.getByTestId('player-subtitles').click();
      const sheet = page.getByTestId('player-subtitles-sheet');
      const names = (): Promise<string[]> =>
        page.evaluate(() =>
          Array.from(document.querySelectorAll<HTMLElement>('[data-testid^="player-sub-lang-"]'))
            .filter((e) => /^player-sub-lang-\d+$/.test(e.dataset.testid ?? ''))
            .map((e) => (e.innerText.split('\n')[0] ?? '').trim()),
        );
      // 40 languages answered: Off, then Italian (it plays, the profile's first) and English, nothing else.
      await expect(page.getByTestId('player-sub-lang-1')).toContainText('Italian');
      expect(await names()).toEqual(['Off', 'Italian', 'English']);
      await expect(sheet).not.toContainText('Other languages');
      const filter = page.getByTestId('player-sub-filter');
      await expect(filter).toContainText('Only my languages');
      await shot(page, `S23-subtitles-mine-${day}`);
      // Its switch, one press (Down past the rows on a TV): every language, by name after the profile's.
      if (device === 'tv') {
        await press(page, 'ArrowDown');
        await expect.poll(() => focusedTestId(page)).not.toBe('player-sub-lang-1');
        for (let i = 0; i < 6 && (await focusedTestId(page)) !== 'player-sub-filter'; i++)
          await press(page, 'ArrowDown');
        await expect.poll(() => focusedTestId(page)).toBe('player-sub-filter');
        await press(page, 'Enter', 1, 400);
      } else await filter.click();
      if (device === 'tv') {
        // The rows came above the switch: the list scrolled to its end, the switch keeps the focus in view.
        await expect(filter).toBeInViewport();
        await expect.poll(names).toContain('Vietnamese');
      } else {
        await expect(sheet).toContainText('Other languages');
        await expect.poll(async () => (await names()).slice(0, 4)).toEqual(['Off', 'Italian', 'English', 'Arabic']);
      }
      await shot(page, `S23-subtitles-all-${day}`);
      // On again: the profile's two.
      if (device === 'tv') await press(page, 'Enter', 1, 400);
      else await filter.click();
      await expect.poll(names).toEqual(['Off', 'Italian', 'English']);
      await press(page, 'Escape', 1, 400);
      await expect(sheet).toHaveCount(0);

      // Settings › Audio and subtitles: the second language under the first, then the switch, the same setting.
      for (let i = 0; i < 3 && (await page.getByTestId('screen-player').count()); i++)
        await press(page, 'Escape', 1, 400);
      await expect(page.getByTestId('screen-player')).toHaveCount(0);
      await openSettings(page);
      const go = page.getByTestId('settings-go-tracks');
      if (await go.count()) await go.click();
      else await page.getByTestId('settings-tab-tracks').click();
      await expect(page.getByTestId('settings-subtitles')).toContainText('Italian');
      const second = page.getByTestId('settings-subtitles-second');
      await expect(second).toContainText('Second subtitle language');
      await expect(second).toContainText('Used when the first is missing');
      await expect(second).toContainText('English');
      await expect(page.getByTestId('settings-subtitle-filter')).toContainText('Only my languages');
      await shot(page, `S23-settings-${day}`);
      // A second language: its choices leave out the first.
      await second.click();
      await expect(page.getByTestId('settings-choice')).toBeVisible();
      await expect(page.getByTestId('choice-it')).toHaveCount(0);
      await page.getByTestId('choice-fr').click();
      await expect(second).toContainText('French');
      // Off: no subtitles, so no second language and nothing to filter.
      await page.getByTestId('settings-subtitles').click();
      await page.getByTestId('choice-off').click();
      await expect(second).toHaveCount(0);
      await expect(page.getByTestId('settings-subtitle-filter')).toHaveCount(0);
    });
  }
}

test('S24. phone: only my languages with none of them answered shows every language, and the switch only where it changes the list', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  // Swahili and Welsh: none of the 40 languages answered.
  await saveSettings(page, { textLanguages: ['sw', 'cy'] });
  await page.context().route(/^https:\/\/opensubtitles-v3\.strem\.io\//, async (r) => {
    const url = r.request().url().replace('https://opensubtitles-v3.strem.io/', `${stremio()}/polyglot/`);
    await r.fulfill({ response: await r.fetch({ url }) });
  });
  await addSource(page, `${stremio()}/simple/manifest.json`);
  await expect(page.getByTestId('src-0-status')).toContainText('Add-on', { timeout: 30_000 });
  await expect(page.getByText('Source added')).toHaveCount(0, { timeout: 10_000 });
  await playFromSources(page);
  await expectVideoPlays(page, 1);
  await page.evaluate(() => document.querySelector('video')!.pause());
  await showHud(page);
  await page.getByTestId('player-subtitles').click();
  const sheet = page.getByTestId('player-subtitles-sheet');
  await expect(page.getByTestId('player-sub-lang-1')).toContainText('English');
  await expect(sheet).toContainText('Other languages');
  await expect(page.getByTestId('player-sub-filter')).toBeAttached();
  await press(page, 'Escape', 1, 400);
  await expect(sheet).toHaveCount(0);
  // Subtitles off in Settings: no languages to keep to, no switch in the panel.
  await saveSettings(page, { textLanguages: 'off' });
  await playFromSources(page);
  await expectVideoPlays(page, 1);
  await page.evaluate(() => document.querySelector('video')!.pause());
  await showHud(page);
  await page.getByTestId('player-subtitles').click();
  await expect(sheet).toContainText('Other languages');
  await expect(page.getByTestId('player-sub-filter')).toHaveCount(0);
});

/** Shows the player's controls when they hid. */
async function showHud(page: Page): Promise<void> {
  if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity !== '1'))
    await press(page, 'i', 1, 400);
}

test.describe('a touch tablet', () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });
  test('S20c. A touch tablet, which focuses no button to show its label, says what plays under the bar as a phone does', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const one = { id: '1', label: '', language: 'en', kind: 'main', enabled: true };
      const list = Object.assign(new EventTarget(), { length: 1, 0: one });
      Object.defineProperty(HTMLMediaElement.prototype, 'audioTracks', { get: () => list, configurable: true });
    });
    await openApp(page);
    await addSource(page, `${stremio()}/subtitles/manifest.json`);
    await expect(page.getByTestId('src-0-status')).toContainText('Add-on', { timeout: 30_000 });
    await expect(page.getByText('Source added')).toHaveCount(0, { timeout: 10_000 });
    await playFromSources(page);
    await expectVideoPlays(page, 1);
    await page.evaluate(() => document.querySelector('video')!.pause());
    await showHud(page);
    // Under the bar what plays, in place of the wide controls' buttons.
    await expect(page.getByTestId('player-audio')).toHaveText('English');
    await expect(page.getByTestId('player-subtitles')).toBeVisible();
    await shot(page, 'S20c-tablet', false);
    await page.getByTestId('player-audio').tap();
    await expect(page.getByTestId('player-audio-sheet')).toBeVisible();
  });
});

for (const device of ['phone', 'tv'] as const) {
  test(`S20. ${device}: Audio, Subtitles and Speed each open their own panel, a list stays still while tracks arrive, the gear holds the rest`, async ({
    page,
  }) => {
    // A phone held sideways, as when watching.
    if (device === 'phone') await page.setViewportSize({ width: 844, height: 390 });
    // Chromium lists no audio tracks of a file (Safari and the native engines do): the file's one English track, as
    // the browser's own list would give it.
    await page.addInitScript(() => {
      const one = { id: '1', label: '', language: 'en', kind: 'main', enabled: true };
      const list = Object.assign(new EventTarget(), { length: 1, 0: one });
      Object.defineProperty(HTMLMediaElement.prototype, 'audioTracks', { get: () => list, configurable: true });
    });
    await openApp(page);
    await addSource(page, `${stremio()}/subtitles/manifest.json`);
    await expect(page.getByTestId('src-0-status')).toContainText('Add-on', { timeout: 30_000 });
    await expect(page.getByText('Source added')).toHaveCount(0, { timeout: 10_000 });
    await playFromSources(page);
    await expectVideoPlays(page, 1);
    await page.evaluate(() => document.querySelector('video')!.pause());
    const name = (part: string): string => `S20-${device}-${part}`;

    // Audio: its one track, checked.
    await showHud(page);
    if (device === 'phone') await expect(page.getByTestId('player-audio')).toHaveText('English');
    await page.getByTestId('player-audio').click();
    const audio = page.getByTestId('player-audio-sheet');
    await expect(audio).toContainText('Audio');
    await expect(page.getByTestId('player-audio-track-0')).toContainText('English');
    await expect(page.getByTestId('player-audio-track-1')).toHaveCount(0);
    await expect(page.getByTestId('player-subtitles-sheet')).toHaveCount(0);
    await shot(page, name('audio'));
    await press(page, 'Escape', 1, 400);
    await expect(audio).toHaveCount(0);

    // Subtitles: the stream's own files; tracks the file shows later (the engine finds them as it reads) arrive
    // while the panel is open and move nothing.
    await showHud(page);
    if (device === 'phone') await expect(page.getByTestId('player-subtitles')).toHaveText('Off');
    await page.getByTestId('player-subtitles').click();
    const subs = page.getByTestId('player-subtitles-sheet');
    await expect(page.getByTestId('player-sub-lang-1')).toContainText('English');
    await expect(page.getByTestId('player-sub-lang-1')).toContainText('SDH');
    const rows = (): Promise<string[]> =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLElement>('[data-testid^="player-sub-lang-"]'))
          .filter((e) => /^player-sub-lang-\d+$/.test(e.dataset.testid ?? ''))
          .map((e) => e.innerText),
      );
    const before = await rows();
    await page.evaluate(() => {
      const v = document.querySelector('video')!;
      for (const [label, lang] of [
        ['', 'en'],
        ['', 'de'],
        ['Signs', 'ja'],
      ])
        v.addTextTrack('subtitles', label, lang);
    });
    await expect(page.getByTestId('player-fresh')).toHaveText('3 new');
    expect(await rows()).toEqual(before);
    await shot(page, name('subtitles-new'));
    await page.getByTestId('player-fresh').click();
    await expect(page.getByTestId('player-fresh')).toHaveCount(0);
    // English now has the file's track too: a count, and its page (the file's first).
    await expect(page.getByTestId('player-sub-lang-1')).toContainText('2');
    await shot(page, name('subtitles'));
    await page.getByTestId('player-sub-lang-1').click();
    await expect(subs).toContainText('English');
    await expect(page.getByTestId('player-sub-version-0')).toContainText('In the file');
    await expect(page.getByTestId('player-sub-version-1')).toContainText('Mock subtitles');
    await expect(page.getByTestId('player-sub-version-1')).toContainText('SDH');
    await shot(page, name('subtitles-english'));
    if (device === 'phone') await page.getByTestId('sheet-back').click();
    else await press(page, 'Escape', 1, 400);
    await expect(subs).toContainText('Other languages');
    // The look: a page with a sample line.
    await page.getByTestId('player-sub-look').click();
    await expect(subs).toContainText('Appearance');
    await expect(page.getByTestId('subtitle-sample')).toBeVisible();
    await page.getByTestId('player-sub-size-more').click();
    await expect(page.getByTestId('player-sub-size-value')).toHaveText('110%');
    await shot(page, name('subtitles-look'));
    await press(page, 'Escape', 1, 400);
    await expect(subs).toContainText('Other languages');
    // A pick plays it and closes the panel.
    await page.getByTestId('player-sub-lang-1').click();
    await page.getByTestId('player-sub-version-1').click();
    await expect(subs).toHaveCount(0);
    await showHud(page);
    if (device === 'phone') await expect(page.getByTestId('player-subtitles')).toHaveText('English');

    // Speed: its panel alone.
    await showHud(page);
    await page.getByTestId('player-speed').click();
    const speed = page.getByTestId('player-speed-sheet');
    await expect(speed).toBeVisible();
    await expect(page.getByTestId('player-playback-sheet')).toHaveCount(0);
    await expect(page.getByTestId('player-audio-sheet')).toHaveCount(0);
    await page.getByTestId('player-speed-1.5').click();
    await expect.poll(() => page.evaluate(() => document.querySelector('video')!.playbackRate)).toBe(1.5);
    await shot(page, name('speed'));
    await press(page, 'Escape', 1, 400);
    if (device === 'phone') {
      await showHud(page);
      await expect(page.getByTestId('player-speed')).toHaveText('1.5×');
    }

    // The gear: the picture, the next episode, skipping; no speed, look or delay.
    await showHud(page);
    await page.getByTestId('player-playback').click();
    const gear = page.getByTestId('player-playback-sheet');
    await expect(page.getByTestId('player-fit')).toBeVisible();
    await expect(page.getByTestId('player-auto-skip')).toBeVisible();
    // A film has no next episode.
    await expect(page.getByTestId('player-autoplay')).toHaveCount(0);
    await expect(gear).not.toContainText('Speed');
    await expect(
      gear.locator('[data-testid^="player-speed"], [data-testid*="delay"], [data-testid^="player-sub"]'),
    ).toHaveCount(0);
    await shot(page, name('playback'));
    await press(page, 'Escape', 1, 400);
    await expect(gear).toHaveCount(0);
    // The controls: one chip (a phone) or one button (a wide screen) for each panel.
    await showHud(page);
    await expect(page.getByTestId('player-subtitles')).toBeVisible();
    await shot(page, name('controls'), false);

    // Settings › Audio and subtitles: the languages, then the look the Subtitles panel changed, with its sample.
    for (let i = 0; i < 3 && (await page.getByTestId('screen-player').count()); i++)
      await press(page, 'Escape', 1, 400);
    await expect(page.getByTestId('screen-player')).toHaveCount(0);
    await openSettings(page);
    const go = page.getByTestId('settings-go-tracks');
    if (await go.count()) await go.click();
    else await page.getByTestId('settings-tab-tracks').click();
    await expect(page.getByTestId('settings-audio')).toBeVisible();
    await expect(page.getByTestId('settings-subtitles')).toBeVisible();
    await expect(page.getByTestId('settings-sub-size-value')).toHaveText('110%');
    await shot(page, name('settings'));
    // The app's language is in Appearance now.
    await expect(page.getByTestId('settings-lang')).toHaveCount(0);
  });
}
