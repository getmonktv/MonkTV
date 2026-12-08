// Settings as a user meets it: the root list on a phone (English and Italian), the add form above a keyboard, a source
// row on one line, sign-in fields that follow the link, a source's page (rename, order, remove, guide time), its
// channel groups (hide, order, filter), overlays over the tab bar, the remote on a TV (two panes, pages, a modal sheet)
// and the account check turned off; Hide unavailable. Taps at 390×844 (@phone also runs in WebKit as an iPhone), keys at 1920×1080.
// Offline against the mocks; every playing test ends with at most one stream.
import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import {
  addPanel,
  expectVideoPlays,
  focusedTestId,
  openApp,
  openSection,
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
      await expect(page.getByTestId('search-note')).toHaveText('No results for “Sport”.', { timeout: 20_000 });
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
    // Search: a film the panel has is found; Quartz finds nothing (both Quartz titles are in no library).
    await page.getByTestId('menu-search').click();
    await page.getByTestId('search-input').fill(browseNext);
    await expect(page.getByTestId('card-search-row-top-0')).toHaveAttribute(
      'aria-label',
      new RegExp(browseNext.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
    );
    await page.getByTestId('search-input').fill('Quartz');
    await expect(page.getByTestId('search-note')).toHaveText('No results for “Quartz”.', { timeout: 20_000 });
    await expect(page.locator(quartzCards)).toHaveCount(0);
    await shot(page, 'SET20-phone-search');
    await page.getByTestId('search-input').fill('');
    // The Library: the user's own list keeps it.
    await page.getByTestId('menu-library').click();
    await expect(page.getByTestId('library-grid')).toContainText('Quartz Meridian');
    await shot(page, 'SET20-phone-library');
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
    // Sources, Playback (ARVIO's order).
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
