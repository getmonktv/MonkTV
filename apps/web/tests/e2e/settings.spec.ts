// Settings as a user meets it: the root list on a phone (English and Italian), the add form above a keyboard, a source
// row on one line, sign-in fields that follow the link, a source's page (rename, order, remove, guide time), its
// channel groups (hide, order, filter), overlays over the tab bar, the remote on a TV (two panes, pages, a modal sheet)
// and the account check turned off; Hide unavailable. Taps at 390×844 (@phone also runs in WebKit as an iPhone), keys at 1920×1080.
// Offline against the mocks; every playing test ends with at most one stream.
import { expect, test } from './fixtures';
import type { Page, Route } from '@playwright/test';
import {
  addPanel,
  expectVideoPlays,
  focusedTestId,
  getKv,
  mock,
  openApp,
  openSection,
  openSettings,
  openSourcePage,
  openSources,
  press,
  putKv,
  quiet,
  restartWith,
  shot,
  stats,
} from './helpers';

test.describe('pages', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('SET8b. @phone hidden and moved groups apply in Live, the Guide and Search, also after a restart', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await openSourcePage(page);
    await page.getByTestId('src-groups').click();
    await expect(page.getByTestId('groups-page')).toBeVisible();
    const names = await page
      .locator('[data-testid^="grp-"]')
      .evaluateAll((els) =>
        els
          .filter((e) => /^grp-\d+$/.test(e.getAttribute('data-testid')!))
          .map((e) => (e as HTMLElement).innerText.split('\n')[0]!),
      );
    const sport = names.findIndex((n) => /Sport$/.test(n));
    expect(sport).toBeGreaterThanOrEqual(0);
    const last = names.length - 1;
    // Hide Sport; move the last group to the top.
    await page.getByTestId(`grp-${sport}-on`).click();
    await page.getByTestId(`grp-${last}`).click();
    await page.getByTestId('grp-top').click();
    await expect(page.getByTestId('grp-0')).toContainText(names[last]!);

    const check = async (): Promise<void> => {
      // TV's categories page lists the groups in their order, without the hidden one.
      await page.getByTestId('menu-tv').click();
      if (await page.getByTestId('tv-back').isVisible()) await page.getByTestId('tv-back').click();
      const list = page.locator('[data-testid^="tv-cat-g:"]');
      await expect(list.first()).toBeVisible({ timeout: 30_000 });
      const groups = await list.evaluateAll((els) => els.map((e) => (e as HTMLElement).innerText.split('\n')[0]!));
      expect(groups[0]).toBe(names[last]);
      expect(groups).not.toContain(names[sport]);
      await page.getByTestId('menu-search').click();
      // Search (everything, from any page): Sport's category and channels (found by "Sport" while it shows) are gone,
      // and the catalog has no such title either.
      await expect(page.getByTestId('search-scope')).toHaveCount(0);
      await page.getByTestId('search-input').fill('Sport');
      await expect(page.getByTestId('search-note')).toHaveText('No results', { timeout: 20_000 });
    };
    await check();
    await shot(page, 'SET8b-search-hidden');
    await page.reload();
    await expect(page.getByTestId('home-play')).toBeVisible();
    await check();
  });

  test('SET20. @phone Hide unavailable: a film none of the sources has leaves Home, Browse and Search; My list and the Library keep it', async ({
    page,
  }) => {
    await openApp(page);
    // The Watchlist holds a film the panel lacks: the mock's Quartz Meridian, in no library (fixtures/iptv/lib/meta.ts).
    const quartz = { id: 'tmdb:movie:900001', type: 'movie', tmdb: 900001, name: 'Quartz Meridian', year: 2020 };
    const now = Date.now();
    await restartWith(page, () =>
      putKv(page, 'app:user', [{ key: quartz.id, at: now, fav: true, favAt: now, title: quartz }]),
    );
    await addPanel(page);
    // Off (the default): fourth in Home's Top 10 films and Browse's trending films (the mock's every 4th of a films'
    // list; Home's Trending today mixes films and series), found by Search.
    await page.getByTestId('menu-home').click();
    const home = (pos: number) => page.getByTestId(`card-home-top10-movie-${pos}`);
    await expect(home(3)).toHaveAttribute('aria-label', 'Quartz Meridian');
    const homeNext = (await home(4).getAttribute('aria-label')) ?? '';
    await page.getByTestId('menu-browse').click();
    const movies = page.getByTestId('browse-side-movie');
    const browse = (pos: number) => movies.getByTestId(`card-browse-movie-trending-${pos}`);
    await expect(browse(3)).toHaveAttribute('aria-label', 'Quartz Meridian');
    const browseNext = (await browse(4).getAttribute('aria-label')) ?? '';
    await page.getByTestId('menu-search').click();
    await page.getByTestId('search-input').fill('Quartz');
    await expect(page.getByTestId('card-search-row-top-0')).toHaveAttribute('aria-label', /Quartz/);
    await page.getByTestId('search-input').fill('');

    // On: Settings › Sources, the line under the Play order.
    await openSources(page);
    const toggle = page.getByTestId('src-hide-missing');
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await shot(page, 'SET20-phone-sources');
    const quartzCards = '[data-testid^="card-"][aria-label="Quartz Meridian"]';
    // Home: the row goes on with the panel's next film; My list keeps it.
    await page.getByTestId('menu-home').click();
    await expect(home(3)).toHaveAttribute('aria-label', homeNext);
    await expect(page.locator(`[data-testid^="card-home-top10-movie-"][aria-label="Quartz Meridian"]`)).toHaveCount(0);
    await expect(page.getByTestId('card-home-list-0')).toHaveAttribute('aria-label', 'Quartz Meridian');
    await shot(page, 'SET20-phone-home');
    // Browse: the same.
    await page.getByTestId('menu-browse').click();
    await expect(browse(3)).toHaveAttribute('aria-label', browseNext);
    await expect(movies.locator(quartzCards)).toHaveCount(0);
    await shot(page, 'SET20-phone-browse');
    // Search: a film the panel has is found; Quartz is in no library, and the note says so.
    await page.getByTestId('menu-search').click();
    await page.getByTestId('search-input').fill(browseNext);
    await expect(page.getByTestId('card-search-row-top-0')).toHaveAttribute(
      'aria-label',
      new RegExp(browseNext.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
    );
    await page.getByTestId('search-input').fill('Quartz');
    await expect(page.getByTestId('search-note')).toHaveText('Not in your sources', { timeout: 20_000 });
    await expect(page.locator(quartzCards)).toHaveCount(0);
    await shot(page, 'SET20-phone-search');
    await page.getByTestId('search-input').fill('');
    // The Library: the user's own list keeps it.
    await page.getByTestId('menu-library').click();
    await expect(page.getByTestId('card-library-watchlist-0')).toHaveAttribute('aria-label', 'Quartz Meridian');
    await shot(page, 'SET20-phone-library');
  });

  test('SET22. @phone Hide unavailable: a new list waits for all its answers, even when its first title is known', async ({
    page,
  }) => {
    const tmdb = async (path: string): Promise<Record<string, unknown>[]> =>
      (
        (await (await fetch(`${mock()}/tmdb/3/${path}api_key=tmdb-test-key&language=en-US`)).json()) as {
          results: Record<string, unknown>[];
        }
      ).results;
    // Known first: Home's Top 10 films' first. Then films no row asked about yet (the panel has them all).
    const [known] = await tmdb('trending/movie/day?');
    const later = (await tmdb('movie/popular?page=2&')).slice(0, 15);
    const [exact] = await tmdb('movie/upcoming?page=3&');
    const name = exact!.title as string;
    const fulfill = (r: Route, results: Record<string, unknown>[]) =>
      r.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: { page: 1, total_pages: 1, total_results: results.length, results },
      });
    // Movies' first row (its billboard's titles) starts with the known film; a search for a film's exact name finds
    // the known one first (TMDB's order), the film named second.
    await page.route(/^https:\/\/api\.themoviedb\.org\/3\/trending\/movie\/week\?/, (r) =>
      fulfill(r, [known!, ...later]),
    );
    await page.route(/^https:\/\/api\.themoviedb\.org\/3\/search\/multi\?/, (r) =>
      new URL(r.request().url()).searchParams.get('query') === name
        ? fulfill(
            r,
            [known!, exact!].map((x) => ({ ...x, media_type: 'movie' })),
          )
        : r.fallback(),
    );
    await openApp(page);
    await addPanel(page);
    await openSources(page);
    await page.getByTestId('src-hide-missing').click();
    await expect(page.getByTestId('src-hide-missing')).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('menu-home').click();
    await expect(page.getByTestId('card-home-top10-movie-0')).toHaveAttribute('aria-label', known!.title as string);
    // Movies: the visit's billboard comes from the whole first page, not from its known first film alone.
    await page.getByTestId('menu-browse').click();
    const movies = page.getByTestId('browse-side-movie');
    await expect(movies.locator('[data-testid$="-dots"]')).toHaveAttribute('aria-label', /^Title \d of 6$/);
    await shot(page, 'SET22-phone-browse');
    // Search: the top results show once every title found is known, the exact name first, and never change.
    await page.getByTestId('menu-search').click();
    await page.evaluate(() => {
      const w = window as unknown as { firsts: (string | null)[] };
      w.firsts = [];
      // At every change of the page, painted or not.
      new MutationObserver(() => {
        const at = document.querySelector('[data-testid="card-search-row-top-0"]')?.getAttribute('aria-label') ?? null;
        if (at !== w.firsts[w.firsts.length - 1]) w.firsts.push(at);
      }).observe(document.body, { subtree: true, childList: true, attributes: true });
    });
    await page.getByTestId('search-input').fill(name);
    await expect(page.getByTestId('card-search-row-top-0')).toHaveAttribute('aria-label', name);
    await expect(page.getByTestId('card-search-row-top-1')).toHaveAttribute('aria-label', known!.title as string);
    await page.waitForTimeout(500);
    const firsts = await page.evaluate(() => (window as unknown as { firsts: (string | null)[] }).firsts);
    expect(firsts.filter((x) => x !== null)).toEqual([name]);
    await shot(page, 'SET22-phone-search');
  });

  test('SET24. @phone what is not undone asks first: a quality filter, a profile’s PIN', async ({ page }) => {
    await openApp(page);
    await openSettings(page);
    await page.getByTestId('settings-go-playback').click();
    await page.getByTestId('settings-filter-add').click();
    await page.getByTestId('settings-filter-preset-0').click();
    await page.getByTestId('settings-filter-save').click();
    await page.getByTestId('settings-filter-0').click();
    await page.getByTestId('settings-filter-delete').click();
    await expect(page.getByTestId('settings-filter-delete-dialog')).toContainText('Remove Below 1080p?');
    await shot(page, 'SET24-phone-filter');
    await page.getByTestId('settings-filter-delete-confirm').click();
    await expect(page.getByTestId('settings-filter-dialog')).toHaveCount(0);
    await expect(page.getByTestId('settings-filter-0')).toHaveCount(0);
    await page.getByTestId('header-back').click();
    await page.getByTestId('settings-go-profiles').click();
    await page.getByTestId('settings-profile-main').click();
    await page.getByTestId('settings-profile-pin').click();
    await page.getByTestId('pin-input').fill('1234');
    await page.getByTestId('pin-ok').click();
    await expect(page.getByTestId('settings-profile-pin')).toHaveText('Change PIN');
    await shot(page, 'SET24-phone-profile');
    await page.getByTestId('settings-profile-pin-remove').click();
    await page.getByTestId('profile-pin-remove-confirm').click();
    await expect(page.getByTestId('settings-profile-pin')).toHaveText('Set PIN');
    await expect(page.getByTestId('settings-profile-pin-remove')).toHaveCount(0);
  });

  test('SET25. @phone the app changes language at once, and starts in it', async ({ page }) => {
    await openApp(page);
    await openSettings(page);
    await page.getByTestId('settings-go-appearance').click();
    for (const [endonym, tag, home] of [
      ['Português (Brasil)', 'pt-BR', 'Início'],
      ['日本語', 'ja', 'ホーム'],
    ] as const) {
      await page.getByTestId('settings-lang').click();
      await page.getByText(endonym, { exact: true }).last().click();
      await expect(page.getByTestId('settings-lang')).toContainText(endonym);
      await expect(page.locator('html')).toHaveAttribute('lang', new RegExp(`^${tag}`));
      await expect(page.getByTestId('menu-home')).toContainText(home);
    }
    await restartWith(page, async () => undefined);
    await expect(page.getByTestId('menu-home')).toContainText('ホーム');
    // A film: it has the most buttons.
    await page.getByTestId('menu-browse').click();
    await page.getByTestId('card-browse-movie-trending-0').click();
    // Its widest label, on one line.
    const label = page.getByTestId('title-download').getByText('ダウンロード');
    expect((await label.boundingBox())!.height).toBeLessThan(20);
    await quiet(page);
    await shot(page, 'SET25-phone-title-ja');
  });

  test('SET23. @phone About: Privacy policy, Community and the authors open their pages in the browser', async ({
    page,
  }) => {
    await openApp(page);
    await openSettings(page);
    await page.getByTestId('settings-go-about').click();
    await expect(page.getByTestId('settings-privacy')).toBeVisible();
    await shot(page, 'SET23-phone-about');
    // Offline, the new tab only asks for the page (the app's own tab stays).
    const asked = page.context().waitForEvent('request', (r) => r.url().includes('getmonktv.github.io'));
    await page.getByTestId('settings-privacy').click();
    expect((await asked).url()).toBe('https://getmonktv.github.io/website/privacy/');
    const community = page.context().waitForEvent('request', (r) => r.url().includes('reddit.com'));
    await page.getByTestId('settings-community').click();
    expect((await community).url()).toBe('https://www.reddit.com/r/MonkTV/');
    const author = page.context().waitForEvent('request', (r) => r.url().includes('github.com'));
    await page.getByTestId('settings-author-edomod').click();
    expect((await author).url()).toBe('https://github.com/edomod');
    await expect(page.getByTestId('settings-about')).toBeVisible();
  });
});

test.describe('TV', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  /** Settings by the remote, from another section: OK on the menu opens it with the focus on its first category. */
  const settingsByKeys = async (page: Page): Promise<void> => {
    await openSection(page, 'home');
    await openSection(page, 'settings');
  };

  test('SET10. TV keys: two panes, a page and back to the same row', async ({ page }) => {
    await openApp(page);
    await addPanel(page);
    await settingsByKeys(page);
    await expect(page.getByTestId('settings-root')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe('settings-tab-sources');
    await expect(page.locator('[data-testid^="settings-tab-"]')).toHaveCount(8);
    // The rail marks Settings while the focus is elsewhere: its brush mark, never a fill.
    await expect(page.getByTestId('menu-settings').getByTestId('menu-current')).toBeVisible();
    await shot(page, 'SET10-tv-root');
    // Sources, then Playback.
    await press(page, 'ArrowDown', 1, 400);
    expect(await focusedTestId(page)).toBe('settings-tab-playback');
    await expect(page.getByTestId('settings-playback')).toBeVisible();
    await press(page, 'ArrowRight', 1, 300);
    expect(await focusedTestId(page)).toBe('settings-autoplay');
    await press(page, 'ArrowDown', 1, 300);
    expect(await focusedTestId(page)).toBe('settings-auto-skip');
    await press(page, 'ArrowDown', 1, 300);
    expect(await focusedTestId(page)).toBe('settings-check-in-use');
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('settings-check-in-use')).toHaveAttribute('aria-checked', 'false');
    await shot(page, 'SET10-tv-playback');
    // The section's rows are one block: its last and first rows focused, their ring whole and no hairline beside them.
    await press(page, 'ArrowDown', 1, 300);
    expect(await focusedTestId(page)).toBe('settings-trailers');
    await expect(page.getByTestId('settings-trailers').getByTestId('rule')).toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)',
    );
    await shot(page, 'SET10-tv-playback-block-last');
    await press(page, 'ArrowUp', 3, 300);
    expect(await focusedTestId(page)).toBe('settings-autoplay');
    await expect(page.getByTestId('settings-auto-skip').getByTestId('rule')).not.toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)',
    );
    await shot(page, 'SET10-tv-playback-block-first');
    await press(page, 'Escape', 1, 300);
    expect(await focusedTestId(page)).toBe('settings-tab-playback');
    await press(page, 'ArrowUp', 1, 400);
    await expect(page.getByTestId('settings-sources')).toBeVisible();
    await press(page, 'ArrowRight', 1, 300);
    expect(await focusedTestId(page)).toBe('settings-add');
    // The pane's first line: its whole ring shows (shot checks it).
    await shot(page, 'SET10-tv-add');
    await press(page, 'ArrowDown', 1, 300);
    expect(await focusedTestId(page)).toBe('src-0');
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('src-page')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe('src-use');
    await shot(page, 'SET10-tv-source-page');
    await press(page, 'Escape', 1, 600);
    await expect(page.getByTestId('settings-sources')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe('src-0');
    await shot(page, 'SET10-tv-sources');
  });

  test('SET21. Hide unavailable: a Home row with none of its titles stays hidden while the rows around it page on', async ({
    page,
  }) => {
    // Popular movies' first page: only films no library has (the mock's outsiders), with more pages to come.
    const outside = ['Quartz Meridian', 'The Paper Lighthouse', 'Vela Nona', 'Zephyr Protocol', 'Kumquat Season'];
    await page.route(/^https:\/\/api\.themoviedb\.org\/3\/movie\/popular\?/, (r) =>
      r.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: {
          page: 1,
          total_pages: 3,
          total_results: 60,
          results: outside.map((title, k) => ({
            id: 900001 + k,
            title,
            original_title: title,
            release_date: `${k === 1 ? new Date().getUTCFullYear() + 1 : 2020 + k}-03-15`,
            adult: false,
            vote_average: 6.5,
            vote_count: 100,
          })),
        },
      }),
    );
    await openApp(page);
    await addPanel(page);
    await page.getByTestId('src-hide-missing').click();
    await expect(page.getByTestId('src-hide-missing')).toHaveAttribute('aria-checked', 'true');
    // Stored before the restart: the switch turns at once, the store a few ms later (a reload in between loses it).
    await expect
      .poll(async () => (await getKv<{ hideMissing?: boolean }>(page, 'app:settings'))?.hideMissing)
      .toBe(true);
    // A new start with the setting on: the rows come from the device's store, their titles asked again.
    await page.reload();
    await expect(page.getByTestId('row-popular-series')).toBeAttached();
    await expect(page.getByTestId('row-popular-movie')).toHaveCount(0);
    // Down to the rows below it by the remote: they load, and it is known to have none.
    await press(page, 'ArrowDown', 1, 400);
    await expect.poll(() => focusedTestId(page)).toBe('card-home-trending-0');
    for (let i = 0; i < 12 && (await focusedTestId(page)) !== 'card-home-on-the-air-0'; i++)
      await press(page, 'ArrowDown', 1, 400);
    expect(await focusedTestId(page)).toBe('card-home-on-the-air-0');
    await page.waitForTimeout(800);
    // From here, Home's height and the focused row's place, frame by frame.
    await page.evaluate(() => {
      const w = window as unknown as { seen: string[] };
      w.seen = [];
      const look = (): void => {
        const row = document.querySelector('[data-testid="row-on-the-air"]')!;
        let el = row.parentElement;
        while (el && el.scrollHeight <= el.clientHeight + 4) el = el.parentElement;
        const now = `${el?.scrollHeight} ${Math.round(row.getBoundingClientRect().top)}`;
        if (now !== w.seen[w.seen.length - 1]) w.seen.push(now);
        requestAnimationFrame(look);
      };
      look();
    });
    // That row to its end: its next pages load, one after another.
    await press(page, 'ArrowRight', 30, 150);
    await page.waitForTimeout(800);
    const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
    // Nothing above it came back: Home's height and the row's place never changed.
    expect(seen).toHaveLength(1);
    await expect(page.getByTestId('row-popular-movie')).toHaveCount(0);
    await shot(page, 'SET21-tv-home');
  });

  test('SET12. the account check off: CH+ opens at once and the provider decides', async ({ page }) => {
    await openApp(page);
    await addPanel(page, 'click', 'maxcons=1;maxconn=1;tslag=4000');
    await page.getByTestId('settings-tab-playback').click();
    await page.getByTestId('settings-check-in-use').click();
    await expect(page.getByTestId('settings-check-in-use')).toHaveAttribute('aria-checked', 'false');
    await page.getByTestId('menu-tv').click();
    await expect(page.getByTestId('tv-row-0')).toBeVisible({ timeout: 30_000 });
    await quiet(page);
    await press(page, 'ArrowRight', 1, 400);
    await press(page, 'Enter', 1, 300);
    await expectVideoPlays(page, 1);
    const checks = (await stats()).apiByAction.auth ?? 0;
    await press(page, 'PageUp', 1, 100);
    await expect(page.getByTestId('live-failure')).toContainText('may be in use', { timeout: 15_000 });
    await expect(page.getByTestId('inuse-dialog')).toHaveCount(0);
    const s = await stats();
    expect(s.apiByAction.auth ?? 0).toBe(checks);
    expect(s.stream458).toBe(1);
    expect(s.maxStreams).toBeLessThanOrEqual(1);
  });
});
