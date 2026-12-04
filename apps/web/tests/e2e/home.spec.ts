// Home as a user meets it: rows in the user's order (moved, reset), rows of their own (TMDB filters, pasted TMDB links:
// a list, a person, a collection, a studio; an MDBList link refused on the web), the hero picked per visit (a phone
// swipes through the visit's heroes; a restart picks another), the TV heading of the focused row, Continue watching with
// the title logo and the minutes left, a title taken off Continue watching (a held finger, a held OK), the billboard's
// skeleton, the launch screen, and a first run's Get started card (taps and keys). Offline against the mocks.
import { expect, test, type Page } from '@playwright/test';
import {
  focusedTestId,
  getKv,
  mock,
  openApp,
  openSection,
  openSourcePage,
  openSources,
  panelLink,
  press,
  putKv,
  shot,
} from './helpers';

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;

/** The ids of Home's rows, top to bottom. */
const homeRows = (page: Page): Promise<string[]> =>
  page
    .locator('[data-testid="screen-home"] [data-testid^="row-"]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!.slice(4)));

/** Leaves the app for another page of its origin (the app writes its stores as it goes), runs `seed` there, and opens
 *  the app again. */
async function restartWith(page: Page, seed: () => Promise<unknown>): Promise<void> {
  await page.goto('/icon.png');
  await page.waitForTimeout(300);
  await seed();
  await page.goto('/');
  await expect(page.getByTestId('home-play')).toBeVisible();
  await page.waitForTimeout(700);
}

/** Home with nothing kept from the catalog (in the run's theme) and a catalog that answers late: its skeletons. */
async function coldHome(page: Page): Promise<void> {
  await openApp(page);
  await page.goto('/icon.png');
  await page.waitForTimeout(300);
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        const open = indexedDB.open('monktv');
        open.onsuccess = () => {
          const tx = open.result.transaction('kv', 'readwrite');
          tx.objectStore('kv').delete('catalog');
          tx.oncomplete = () => done();
        };
      }),
  );
  // Registered last, so it runs first.
  await page.context().route(/^https:\/\/api\.themoviedb\.org\/3\//, async (r) => {
    await new Promise((go) => setTimeout(go, 2500));
    await r.fallback();
  });
  await page.goto('/');
  await expect(page.getByTestId('home-billboard-loading')).toBeVisible();
}

/** A series of the mock catalog, half watched at S2 E5 (23 min left), with a title logo. */
async function seedContinue(page: Page): Promise<string> {
  const r = (await (await fetch(`${mock()}/tmdb/3/tv/popular?api_key=tmdb-test-key&language=en-US&page=1`)).json()) as {
    results: { id: number; name: string; backdrop_path?: string }[];
  };
  const s = r.results.find((x) => x.backdrop_path)!;
  const id = `tmdb:tv:${s.id}`;
  await putKv(page, 'app:user', [
    {
      key: `${id}:2:5`,
      at: Date.now(),
      title: {
        id,
        type: 'series',
        tmdb: s.id,
        name: s.name,
        backdrop: `https://image.tmdb.org/t/p/w780${s.backdrop_path}`,
        logo: 'https://image.tmdb.org/t/p/w500/seeded-logo.png',
      },
      season: 2,
      episode: 5,
      position: 600,
      duration: 2000,
    },
  ]);
  return s.name;
}
/** Continue watching with two titles: the series of seedContinue (newest, first) and a film after it. */
async function seedTwo(page: Page): Promise<{ series: string; film: string }> {
  const r = (await (
    await fetch(`${mock()}/tmdb/3/movie/popular?api_key=tmdb-test-key&language=en-US&page=1`)
  ).json()) as {
    results: { id: number; title: string; backdrop_path?: string }[];
  };
  const m = r.results.find((x) => x.backdrop_path)!;
  const series = await seedContinue(page);
  const [episode] = (await getKv<object[]>(page, 'app:user'))!;
  await putKv(page, 'app:user', [
    episode,
    {
      key: `tmdb:movie:${m.id}`,
      at: Date.now() - 60_000,
      title: {
        id: `tmdb:movie:${m.id}`,
        type: 'movie',
        tmdb: m.id,
        name: m.title,
        backdrop: `https://image.tmdb.org/t/p/w780${m.backdrop_path}`,
      },
      position: 1200,
      duration: 6000,
    },
  ]);
  return { series, film: m.title };
}
/** A finger held on an element for `ms` (the touches are dispatched: Playwright only taps). */
async function holdTouch(page: Page, testId: string, ms = 800): Promise<void> {
  const el = page.getByTestId(testId);
  const box = (await el.boundingBox())!;
  const t = { identifier: 1, clientX: box.x + box.width / 2, clientY: box.y + box.height / 3 };
  await el.dispatchEvent('touchstart', { touches: [t], targetTouches: [t], changedTouches: [t] });
  await page.waitForTimeout(ms);
  await el.dispatchEvent('touchend', { touches: [], targetTouches: [], changedTouches: [t] });
}
/** OK held like a remote's: down, `ms`, up. */
async function holdOk(page: Page, ms = 800): Promise<void> {
  await page.keyboard.down('Enter');
  await page.waitForTimeout(ms);
  await page.keyboard.up('Enter');
}

/** The seeded logo draws (the other logos of the offline catalog fail, so names show). */
async function logoArt(page: Page): Promise<void> {
  await page.context().route('https://image.tmdb.org/t/p/w500/seeded-logo.png', (r) =>
    r.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="120"><text x="0" y="96" font-size="100" font-family="sans-serif" font-weight="800" fill="#ffffff">LOGO</text></svg>',
    }),
  );
}

/** Settings › Home (a phone: its page; a TV: the pane). */
async function openHomeRows(page: Page): Promise<void> {
  await page.getByTestId('menu-settings').click();
  await expect(page.getByTestId('settings-root')).toBeVisible();
  const go = page.getByTestId('settings-go-home');
  if (await go.count()) await go.click();
  else await page.getByTestId('settings-tab-home').click();
  await expect(page.getByTestId('settings-home')).toBeVisible();
}
const rowLine = (page: Page, name: string | RegExp) =>
  page.locator('[data-testid^="home-row-"]').filter({ hasText: name });

test.describe('phone', () => {
  test.use(PHONE);

  test('H1. @phone Settings › Home: a row moved to the top leads Home; Reset the order puts it back', async ({
    page,
  }) => {
    await openApp(page);
    expect((await homeRows(page))[0]).toBe('trending');
    await openHomeRows(page);
    await expect(page.getByTestId('home-reset')).toHaveCount(0);
    await rowLine(page, 'Top 10 movies').click();
    await expect(page.getByTestId('home-sheet')).toBeVisible();
    // A built-in row moves, but cannot be edited or removed.
    await expect(page.getByTestId('home-remove')).toHaveCount(0);
    await expect(page.getByTestId('home-edit')).toHaveCount(0);
    await page.getByTestId('home-top').click();
    await expect(page.getByTestId('home-sheet')).toHaveCount(0);
    await expect(page.getByTestId('home-row-0')).toContainText('Top 10 movies');
    await expect(page.getByTestId('home-row-0')).toContainText('Built-in');
    await shot(page, 'H1-rows-list');
    await page.getByTestId('menu-home').click();
    await expect(page.getByTestId('card-home-top10-movie-0')).toBeVisible();
    expect((await homeRows(page))[0]).toBe('top10-movie');
    await shot(page, 'H1-home-order');
    // The first row on the list cannot move up.
    await openHomeRows(page);
    await page.getByTestId('home-row-0').click();
    await expect(page.getByTestId('home-up')).toHaveCount(0);
    await expect(page.getByTestId('home-down')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('home-sheet')).toHaveCount(0);
    await page.getByTestId('home-reset').click();
    await expect(page.getByTestId('home-row-0')).toContainText('Continue watching');
    await expect(page.getByTestId('home-reset')).toHaveCount(0);
    await page.getByTestId('menu-home').click();
    await expect(page.getByTestId('card-home-trending-0')).toBeVisible();
    expect((await homeRows(page))[0]).toBe('trending');
  });

  test('H2. @phone a row of filters: preview, add after Continue watching, edit, remove', async ({ page }) => {
    await openApp(page);
    await restartWith(page, () => seedContinue(page));
    await expect(page.getByTestId('card-home-continue-0')).toBeVisible();
    const asked: string[] = [];
    page.on('request', (r) => {
      if (/api\.themoviedb\.org\/3\/discover\/tv\?/.test(r.url())) asked.push(r.url());
    });
    await openHomeRows(page);
    await page.getByTestId('settings-home-add').click();
    await expect(page.getByTestId('settings-row-form')).toBeVisible();
    await expect(page.getByTestId('menu-home')).toHaveCount(0);
    // A preview of popular movies first; nothing can be added before a preview shows titles.
    await expect(page.getByTestId('row-preview')).toBeVisible();
    await page.getByTestId('row-type-series').click();
    await page.getByTestId('row-genre').click();
    await page.getByTestId('choice-35').click();
    await page.getByTestId('row-order').click();
    await page.getByTestId('choice-rated').click();
    await expect(page.getByTestId('row-genre')).toContainText('Commedia');
    await expect(page.getByTestId('row-order')).toContainText('Best rated');
    await expect(page.getByTestId('row-name')).toHaveValue('Commedia');
    await expect
      .poll(() => asked.some((u) => /with_genres=35/.test(u) && /sort_by=vote_average\.desc/.test(u)))
      .toBe(true);
    await expect(page.getByTestId('row-preview')).toBeVisible();
    await expect(page.getByTestId('row-go')).toBeEnabled();
    await shot(page, 'H2-row-form');
    await page.getByTestId('row-go').click();
    await expect(page.getByTestId('settings-home')).toBeVisible();
    await expect(page.getByTestId('home-row-2')).toContainText('Commedia');
    await expect(page.getByTestId('home-row-2')).toContainText('Yours');
    await page.getByTestId('menu-home').click();
    const rows = await homeRows(page);
    expect(rows[0]).toBe('continue');
    expect(rows[1]).toMatch(/^c-/);
    const own = page.getByTestId(`row-${rows[1]}`);
    await expect(own).toContainText('Commedia');
    await own.scrollIntoViewIfNeeded();
    await expect(page.getByTestId(`card-home-${rows[1]}-0`)).toBeVisible();
    await shot(page, 'H2-home-custom');
    // Edit: the form comes back with its choices; a new name.
    await openHomeRows(page);
    await page.getByTestId('home-row-2').click();
    await page.getByTestId('home-edit').click();
    await expect(page.getByTestId('row-genre')).toContainText('Commedia');
    await expect(page.getByTestId('row-preview')).toBeVisible();
    await page.getByTestId('row-name').fill('Comedies I like');
    await page.getByTestId('row-go').click();
    await expect(page.getByTestId('home-row-2')).toContainText('Comedies I like');
    // Remove asks first.
    await page.getByTestId('home-row-2').click();
    await page.getByTestId('home-remove').click();
    await expect(page.getByTestId('home-remove-dialog')).toContainText('Remove “Comedies I like” from Home?');
    await page.getByTestId('home-remove-confirm').click();
    await expect(page.getByTestId('home-remove-dialog')).toHaveCount(0);
    await expect(rowLine(page, 'Comedies I like')).toHaveCount(0);
    await page.getByTestId('menu-home').click();
    await expect(page.getByTestId('card-home-trending-0')).toBeVisible();
    expect((await homeRows(page)).filter((r) => r.indexOf('c-') === 0)).toEqual([]);
  });

  test('H3. @phone a pasted link: its kind from the link, no key asked; a TMDB list is added; MDBList is for the apps', async ({
    page,
  }) => {
    await openApp(page);
    await openHomeRows(page);
    await page.getByTestId('settings-home-add').click();
    await page.getByTestId('row-kind-link').click();
    const link = page.getByTestId('row-link');
    const form = page.getByTestId('settings-row-form');
    await expect(link).toBeVisible();
    await expect(form).toContainText('MDBList lists work in the Android, Android TV, iPhone and iPad apps.');
    await expect(page.getByTestId('row-go')).toHaveCSS('opacity', '0.5');
    // Read once the text rests: no button to press.
    await link.fill('https://mdblist.com/lists/someone/top-watched-movies');
    await expect(form).toContainText('mdblist.com does not let browsers or Samsung and LG TVs read them');
    await shot(page, 'H3-link-mdblist-web');
    await link.fill('not a list');
    await expect(form).toContainText('This is not a TMDB or MDBList link.');
    await link.fill('https://trakt.tv/users/someone/lists/favourites');
    await expect(form).toContainText('MonkTV cannot read Trakt lists. Paste a TMDB or MDBList link instead.');
    await link.fill('https://www.themoviedb.org/movie/603-the-matrix');
    await expect(form).toContainText('This TMDB page is not a list.');
    await link.fill('https://www.themoviedb.org/list/9999');
    await expect(page.getByTestId('row-preview-failed')).toContainText(
      'Nothing was found at this link, or the list is private.',
    );
    await expect(page.getByTestId('row-go')).toHaveCSS('opacity', '0.5');
    // Return reads it at once.
    await link.fill('https://www.themoviedb.org/it/list/7001-mock');
    await link.press('Enter');
    await expect(page.getByTestId('row-preview')).toBeVisible();
    await expect(page.getByTestId('row-name')).toHaveValue('Mock list');
    await page.getByTestId('row-style-wide').click();
    await shot(page, 'H3-list-link');
    await page.getByTestId('row-go').click();
    await expect(rowLine(page, 'Mock list')).toBeVisible();
    await page.getByTestId('menu-home').click();
    const id = (await homeRows(page)).find((r) => r.indexOf('c-') === 0)!;
    await expect(page.getByTestId(`row-${id}`)).toContainText('Mock list');
    // Wide cards: a backdrop and the genre under it.
    await expect(page.getByTestId(`card-home-${id}-0`)).toBeVisible();
    const box = (await page.getByTestId(`card-home-${id}-0`).boundingBox())!;
    expect(box.width).toBeGreaterThan(200);
  });

  test('H3b. @phone a TMDB person, collection or studio link makes a row named by TMDB, shown on Home', async ({
    page,
  }) => {
    await openApp(page);
    await openHomeRows(page);
    for (const [url, name] of [
      ['https://www.themoviedb.org/it/person/7201-mock-person', 'Mock Person'],
      ['themoviedb.org/collection/7101-mock-saga', 'Mock saga'],
      ['https://www.themoviedb.org/company/7301-mock-studios/movie', 'Mock Studios'],
    ]) {
      await page.getByTestId('settings-home-add').click();
      await page.getByTestId('row-kind-link').click();
      await page.getByTestId('row-link').fill(url!);
      await expect(page.getByTestId('row-preview')).toBeVisible();
      await expect(page.getByTestId('row-name')).toHaveValue(name!);
      if (name === 'Mock Person') await shot(page, 'H3b-person-link');
      await page.getByTestId('row-go').click();
      await expect(rowLine(page, name!)).toBeVisible();
    }
    await page.getByTestId('menu-home').click();
    await expect(page.getByText('Row added: Mock Studios')).toHaveCount(0, { timeout: 10_000 });
    const ids = (await homeRows(page)).filter((r) => r.indexOf('c-') === 0);
    expect(ids.length).toBe(3);
    // A new row goes first among the rows: the last one added is at the top.
    for (const [k, name] of ['Mock Studios', 'Mock saga', 'Mock Person'].entries()) {
      await expect(page.getByTestId(`row-${ids[k]}`)).toContainText(name);
      await expect(page.getByTestId(`card-home-${ids[k]}-0`)).toBeVisible();
    }
    await shot(page, 'H3b-home');
  });

  test('H4. @phone the hero: a swipe turns the page and its dot, Play follows it, a restart picks another', async ({
    page,
  }) => {
    await openApp(page);
    const name = page.getByTestId('home-hero-name');
    const dots = page.getByTestId('home-dots');
    await expect(dots).toHaveAttribute('aria-label', /^Title 1 of [2-6]$/);
    const first = await name.textContent();
    // The visit's hero is remembered (openApp leaves a first run, themed or not).
    const before = (await getKv<string[]>(page, 'app:home:heroes'))!.length;
    expect(before).toBe(1);
    // A swipe: the pager scrolls one page (scroll snapping on the web).
    await page.getByTestId('home-pager').evaluate((el) => (el.scrollLeft = el.clientWidth));
    await expect(dots).toHaveAttribute('aria-label', /^Title 2 of /);
    await expect(name).not.toHaveText(first!);
    const second = await name.textContent();
    await shot(page, 'H4-hero-pages');
    await page.getByTestId('home-info').click();
    // The title page names it from its detail (the mock prefixes the language).
    await expect(page.getByTestId('title-name')).toContainText(second!);
    // Back: the same page.
    await page.getByTestId('header-back').click();
    await expect(dots).toHaveAttribute('aria-label', /^Title 2 of /);
    await expect(name).toHaveText(second!);
    // The next start picks a hero that is not among the last ones shown.
    await page.reload();
    await expect(name).toBeVisible();
    await expect(name).not.toHaveText(first!);
    await expect.poll(async () => (await getKv<string[]>(page, 'app:home:heroes'))?.length).toBe(before + 1);
  });

  test('H8. @phone a finger held on a Continue watching card removes the title from the row, after a restart too', async ({
    page,
  }) => {
    await openApp(page);
    let name = '';
    await restartWith(page, async () => (name = await seedContinue(page)));
    const card = page.getByTestId('card-home-continue-0');
    await card.scrollIntoViewIfNeeded();
    await holdTouch(page, 'card-home-continue-0');
    const sheet = page.getByTestId('home-actions');
    await expect(sheet).toContainText(name);
    await expect(page.getByTestId('home-dismiss')).toHaveText('Remove from Continue watching');
    // A held finger opens no title.
    await expect(page.getByTestId('screen-home')).toBeVisible();
    await shot(page, 'H8-phone-actions');
    // Closed: the title stays.
    await page.getByTestId('sheet-close').click();
    await expect(sheet).toHaveCount(0);
    await expect(card).toBeVisible();
    await holdTouch(page, 'card-home-continue-0');
    await page.getByTestId('home-dismiss').click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByTestId('row-continue')).toHaveCount(0);
    await shot(page, 'H8-phone-removed');
    // Kept: the progress (the title page still resumes), not watched. User data is written 1.5 s after a change.
    await page.waitForTimeout(2000);
    await restartWith(page, async () => {
      const [e] = (await getKv<Array<{ position?: number; watched?: boolean; dismissed?: boolean }>>(
        page,
        'app:user',
      ))!;
      expect(e).toMatchObject({ position: 600, dismissed: true });
      expect(e!.watched).toBeFalsy();
    });
    await expect(page.getByTestId('card-home-trending-0')).toBeVisible();
    await expect(page.getByTestId('row-continue')).toHaveCount(0);
  });

  test('H10. @phone a first run: Get started under the hero leads to adding a source; once one exists it is gone for good', async ({
    page,
  }) => {
    await openApp(page, '/', { getStarted: true });
    const card = page.getByTestId('home-start');
    await expect(card).toBeInViewport();
    await expect(card).toContainText('Get started');
    // The hero above it and the rows beneath it are Home as usual.
    await expect(page.getByTestId('home-play')).toBeVisible();
    await expect(page.getByTestId('row-trending')).toBeAttached();
    await shot(page, 'H10-phone-get-started');
    await page.getByTestId('home-start-add').click();
    await expect(page.getByTestId('settings-chooser')).toBeVisible();
    await page.getByTestId('add-kind-link').click();
    await page.getByTestId('add-url').fill(panelLink());
    await page.getByTestId('add-go').click();
    // Added: the form and the chooser go, back to Home, without the card.
    await expect(page.getByTestId('settings-form')).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByTestId('screen-home')).toBeVisible();
    await expect(page.getByTestId('home-play')).toBeVisible();
    await expect(card).toHaveCount(0);
    await shot(page, 'H10-phone-source-added');
    // The source removed: Home has no source again, and still no card.
    await openSources(page);
    await openSourcePage(page);
    await page.getByTestId('src-remove').click();
    await page.getByTestId('remove-confirm').click();
    await expect(page.getByTestId('src-0')).toHaveCount(0);
    await page.getByTestId('menu-home').click();
    await expect(page.getByTestId('home-play')).toBeVisible();
    await expect(card).toHaveCount(0);
  });

  test('H10b. @phone Get started: Not now takes it away, after a restart too', async ({ page }) => {
    await openApp(page, '/', { getStarted: true });
    const card = page.getByTestId('home-start');
    await expect(card).toBeVisible();
    await page.getByTestId('home-start-later').click();
    await expect(card).toHaveCount(0);
    await expect(page.getByTestId('row-trending')).toBeVisible();
    // Stored before the restart, so the restart proves it is read back.
    await expect.poll(() => getKv(page, 'app:home:started')).toBe(true);
    await restartWith(page, async () => undefined);
    await expect(card).toHaveCount(0);
  });

  test('H6. @phone the billboard has a skeleton before its first hero', async ({ page }) => {
    await coldHome(page);
    await expect(page.locator('[data-testid="skeleton-row-trending"]')).toBeVisible();
    await page.waitForTimeout(400);
    await shot(page, 'H6-cold-home-390');
    await expect(page.getByTestId('home-play')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('home-billboard-loading')).toHaveCount(0);
  });

  test('S1. @phone the launch screen is in the first HTML and fades out once Home shows', async ({ page }) => {
    const html = await (await page.request.get('/')).text();
    expect(html).toContain('<div id="splash">');
    // Every frame while it exists: its opacity, and whether it still covers the page.
    await page.addInitScript(() => {
      const seen: Array<{ o: number; cover: boolean }> = ((window as unknown as { __splash: unknown }).__splash = []);
      const frame = (): void => {
        const s = document.getElementById('splash');
        if (s) {
          const r = s.getBoundingClientRect();
          const cs = getComputedStyle(s);
          seen.push({ o: Number(cs.opacity), cover: cs.position === 'fixed' && r.top <= 0 && r.bottom >= innerHeight });
        }
        if (s || !seen.length) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    await openApp(page);
    await expect(page.locator('#splash')).toHaveCount(0, { timeout: 1000 });
    const seen = await page.evaluate(
      () => (window as unknown as { __splash: Array<{ o: number; cover: boolean }> }).__splash,
    );
    expect(seen.every((x) => x.cover)).toBe(true); // it fades where it was, over the page
    expect(seen.some((x) => x.o > 0 && x.o < 1)).toBe(true); // a fade, not a cut
  });
});

test.describe('TV size', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  // The focused row's bone heading is drawn by TV builds only (ui/Row.tsx: `u.tv`); the web build here keeps every
  // heading bone, so that part is checked on the webOS build (perf.spec.ts, the warm start).
  test('H5. TV keys: the visit’s hero with its synopsis, Continue watching with logo and minutes left', async ({
    page,
  }) => {
    await openApp(page);
    // The hero shown: the next visit picks another one.
    const shown = (await page.getByTestId('home-hero-name').textContent())!;
    await logoArt(page);
    let name = '';
    await restartWith(page, async () => (name = await seedContinue(page)));
    await expect(page.getByTestId('home-hero-name')).not.toHaveText(shown);
    await expect(page.getByTestId('home-overview')).toBeVisible();
    expect((await page.getByTestId('home-overview').textContent())!.length).toBeLessThanOrEqual(181);
    const card = page.getByTestId('card-home-continue-0');
    // The logo stands for the name in the caption, which keeps the episode and the minutes left. Light draws no title
    // logos (most are white): the name stays.
    const light = process.env.MONKTV_E2E_THEME === 'light';
    await expect(card.locator('img[src*="seeded-logo"]')).toHaveCount(light ? 0 : 1);
    const caption = card.locator('div[dir="auto"]', { hasText: '23 min left' }).last();
    await expect(caption).toHaveText('S2 E5 · 23 min left');
    await expect(card.locator('div[dir="auto"]', { hasText: name })).toHaveCount(light ? 2 : 1);
    // Down into the rows: Continue watching first; the billboard follows the focused title after a rest.
    await press(page, 'ArrowDown', 1, 400);
    expect(await focusedTestId(page)).toBe('card-home-continue-0');
    await expect(page.getByTestId('home-hero-name')).toHaveText(name);
    await page.waitForTimeout(600);
    await shot(page, 'H5-tv-home');
  });

  test('H9. TV keys: OK held on a Continue watching card removes the title; the focus goes to its neighbour', async ({
    page,
  }) => {
    await openApp(page);
    let names = { series: '', film: '' };
    await restartWith(page, async () => (names = await seedTwo(page)));
    const row = page.getByTestId('row-continue');
    await expect(row).toContainText(names.series);
    await expect(row).toContainText(names.film);
    await press(page, 'ArrowDown', 1, 400);
    expect(await focusedTestId(page)).toBe('card-home-continue-0');
    // A short OK still plays (here: no source yet).
    await press(page, 'Enter');
    await expect(page.getByText('Add a source in Settings to watch.')).toBeVisible();
    await expect(page.getByTestId('home-actions')).toHaveCount(0);
    // Held: the actions, with the focus on Remove. Back closes them and keeps the title.
    await holdOk(page);
    const sheet = page.getByTestId('home-actions');
    await expect(sheet).toContainText(names.series);
    expect(await focusedTestId(page)).toBe('home-dismiss');
    await shot(page, 'H9-tv-actions');
    await press(page, 'Escape');
    await expect(sheet).toHaveCount(0);
    expect(await focusedTestId(page)).toBe('card-home-continue-0');
    await expect(row).toContainText(names.series);
    // Removed: the film takes its place and the focus.
    await holdOk(page);
    await expect(page.getByTestId('home-dismiss')).toBeVisible();
    await press(page, 'Enter');
    await expect(sheet).toHaveCount(0);
    await expect(row).not.toContainText(names.series);
    await expect(row).toContainText(names.film);
    expect(await focusedTestId(page)).toBe('card-home-continue-0');
    await page.waitForTimeout(600);
    await shot(page, 'H9-tv-removed');
    // The last one: the row goes, the focus moves to the row below.
    await holdOk(page);
    await press(page, 'Enter');
    await expect(row).toHaveCount(0);
    await expect.poll(() => focusedTestId(page)).toMatch(/^card-home-(?!continue)[\w-]+-0$/);
    // User data is written 1.5 s after a change.
    await page.waitForTimeout(2000);
    await restartWith(page, async () => undefined);
    await expect(page.getByTestId('card-home-trending-0')).toBeVisible();
    await expect(page.getByTestId('row-continue')).toHaveCount(0);
  });

  test('H11. TV keys: a first run starts on Get started above the rows; OK opens the kind chooser; Not now removes it', async ({
    page,
  }) => {
    await openApp(page, '/', { getStarted: true });
    const card = page.getByTestId('home-start');
    await expect(card).toBeInViewport();
    // The focus starts on Add a source (the web draws it once a key is used): Right is Not now, Left back.
    await press(page, 'ArrowRight', 1, 300);
    expect(await focusedTestId(page)).toBe('home-start-later');
    await press(page, 'ArrowLeft', 1, 300);
    expect(await focusedTestId(page)).toBe('home-start-add');
    // The first row shows beneath it.
    await expect(page.getByTestId('row-trending')).toBeInViewport();
    await shot(page, 'H11-tv-get-started');
    // Down into the rows (the card scrolls away), Up back to it, Up again to the billboard, Down to the card.
    await press(page, 'ArrowDown', 1, 400);
    await expect.poll(() => focusedTestId(page)).toMatch(/^card-home-[\w-]+-0$/);
    await expect(card).not.toBeInViewport();
    await shot(page, 'H11-tv-get-started-rows');
    // A title opened from the row, then Back: the row has the focus at the top of the rows, the card above out of view.
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await press(page, 'Escape', 1, 600);
    await expect(page.getByTestId('screen-home')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toMatch(/^card-home-[\w-]+-0$/);
    await expect(card).not.toBeInViewport();
    await expect(page.getByTestId('row-trending')).toBeInViewport();
    await shot(page, 'H11-tv-get-started-back');
    await press(page, 'ArrowUp', 1, 400);
    await expect.poll(() => focusedTestId(page)).toBe('home-start-add');
    await expect(card).toBeInViewport();
    await press(page, 'ArrowUp', 1, 400);
    await expect.poll(() => focusedTestId(page)).toBe('home-play');
    await press(page, 'ArrowDown', 1, 400);
    await expect.poll(() => focusedTestId(page)).toBe('home-start-add');
    // OK: the kind chooser; Back: Home, on the card again.
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('settings-chooser')).toBeVisible();
    await press(page, 'Escape', 1, 400);
    await expect(card).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe('home-start-add');
    // Not now: the card goes and Play has the focus; a restart does not bring it back.
    await press(page, 'ArrowRight');
    expect(await focusedTestId(page)).toBe('home-start-later');
    await press(page, 'Enter', 1, 400);
    await expect(card).toHaveCount(0);
    await expect.poll(() => focusedTestId(page)).toBe('home-play');
    await shot(page, 'H11-tv-not-now');
    await expect.poll(() => getKv(page, 'app:home:started')).toBe(true);
    await restartWith(page, async () => undefined);
    await expect(card).toHaveCount(0);
  });

  test('H6. the billboard has a skeleton before its first hero at 1920', async ({ page }) => {
    await coldHome(page);
    await page.waitForTimeout(400);
    await shot(page, 'H6-cold-home-1920');
    await expect(page.getByTestId('home-play')).toBeVisible({ timeout: 20_000 });
  });

  test('H7. TV keys: Settings › Home in the pane, a row moved by its sheet keeps the focus; the row page', async ({
    page,
  }) => {
    await openApp(page);
    await openSection(page, 'settings');
    await press(page, 'ArrowDown', 1, 300);
    expect(await focusedTestId(page)).toBe('settings-tab-home');
    await press(page, 'Enter', 1, 500);
    await expect(page.getByTestId('settings-home')).toBeVisible();
    expect(await focusedTestId(page)).toBe('settings-home-add');
    await press(page, 'ArrowDown', 1, 250);
    expect(await focusedTestId(page)).toBe('home-row-0');
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('home-sheet')).toBeVisible();
    expect(await focusedTestId(page)).toBe('home-down');
    await press(page, 'Enter', 1, 500);
    await expect(page.getByTestId('home-sheet')).toHaveCount(0);
    await expect(page.getByTestId('home-row-1')).toContainText('Continue watching');
    await expect.poll(() => focusedTestId(page)).toBe('home-row-1');
    await shot(page, 'H7-tv-rows');
    // The row page: the kind first, then every control in order.
    await press(page, 'ArrowUp', 2, 250);
    expect(await focusedTestId(page)).toBe('settings-home-add');
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('settings-row-form')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe('row-kind-discover');
    await expect(page.getByTestId('row-preview')).toBeVisible();
    await press(page, 'ArrowDown', 1, 250);
    expect(await focusedTestId(page)).toMatch(/^row-type-/);
    await press(page, 'ArrowDown', 1, 250);
    expect(await focusedTestId(page)).toBe('row-genre');
    await shot(page, 'H7-tv-row-form');
    // A link typed with the remote's keyboard (OK opens the field, Return reads it), then the controls below it.
    await press(page, 'ArrowUp', 2, 250);
    expect(await focusedTestId(page)).toBe('row-kind-discover');
    await press(page, 'ArrowRight', 1, 250);
    await press(page, 'Enter', 1, 400);
    await press(page, 'ArrowDown', 1, 250);
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('row-link')).toBeFocused();
    await page.keyboard.type('themoviedb.org/collection/7101');
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('row-preview')).toBeVisible();
    await expect(page.getByTestId('row-name')).toHaveValue('Mock saga');
    await press(page, 'ArrowDown', 1, 250);
    expect(await focusedTestId(page)).toMatch(/^row-style-/);
    await shot(page, 'H7-tv-row-link');
    await press(page, 'Escape', 1, 600);
    await expect(page.getByTestId('settings-row-form')).toHaveCount(0);
    await expect(page.getByTestId('settings-home')).toBeVisible();
  });
});

test.describe('launch screen', () => {
  // No script runs: the first frame of index.html, as a slow device shows it before the app.
  test.use({ javaScriptEnabled: false });
  for (const [w, h] of [
    [390, 844],
    [1920, 1080],
  ] as const)
    test(`S2. the #splash first frame at ${w}`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await page.goto('/');
      const img = page.locator('#splash img');
      await expect(img).toBeVisible();
      await expect.poll(() => img.evaluate((e) => (e as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      const box = (await img.boundingBox())!;
      // As big as the phones' launch logo: 60 % of the width, at most 48 % of the height; centred.
      expect(Math.round(box.width)).toBe(Math.round(Math.min(w * 0.6, h * 0.48)));
      expect(Math.abs(box.x + box.width / 2 - w / 2)).toBeLessThan(2);
      await shot(page, `S2-splash-${w}`, false);
    });
});
