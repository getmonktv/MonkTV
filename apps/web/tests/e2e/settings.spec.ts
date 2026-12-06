// Settings as a user meets it: the root list on a phone (English and Italian), the add form above a keyboard, a source
// row on one line, sign-in fields that follow the link, a source's page (rename, order, remove, guide time), its
// channel groups (hide, order, filter), overlays over the tab bar, the remote on a TV (two panes, pages, a modal sheet)
// and the account check turned off. Taps at 390×844 (@phone also runs in WebKit as an iPhone), keys at 1920×1080.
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
  press,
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
      // From TV, Search starts on Channels: Sport's category and channels (found by "Sport" while it shows) are gone;
      // and everywhere, the catalog has no such title either.
      await expect(page.getByTestId('search-scope')).toHaveText('Channels');
      await page.getByTestId('search-input').fill('Sport');
      await expect(page.getByTestId('search-note')).toHaveText('Nothing in Channels for “Sport”.', { timeout: 20_000 });
      await page.getByTestId('search-scope').click();
      await expect(page.getByTestId('search-note')).toHaveText('No results for “Sport”.', { timeout: 20_000 });
    };
    await check();
    await shot(page, 'SET8b-search-hidden');
    await page.reload();
    await expect(page.getByTestId('home-play')).toBeVisible();
    await check();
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
    // Accounts among them: the e2e build has Trakt and SIMKL keys.
    await expect(page.locator('[data-testid^="settings-tab-"]')).toHaveCount(9);
    // The rail marks Settings while the focus is elsewhere.
    await expect(page.getByTestId('menu-settings')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await shot(page, 'SET10-tv-root');
    // Sources, Home, Playback.
    await press(page, 'ArrowDown', 2, 400);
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
    await press(page, 'ArrowUp', 2, 400);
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
    await page.waitForTimeout(800);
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
