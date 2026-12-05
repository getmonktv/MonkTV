// Settings as a user meets it: the root list on a phone (English and Italian), the add form above a keyboard, a source
// row on one line, sign-in fields that follow the link, a source's page (rename, order, remove, guide time), its
// channel groups (hide, order, filter), overlays over the tab bar, the remote on a TV (two panes, pages, a modal sheet)
// and the account check turned off. Taps at 390×844 (@phone also runs in WebKit as an iPhone), keys at 1920×1080.
// Offline against the mocks; every playing test ends with at most one stream.
import { expect, test, type Page } from '@playwright/test';
import {
  addPanel,
  addSource,
  expectVideoPlays,
  focusedTestId,
  mock,
  openApp,
  openSection,
  openSettings,
  openSourcePage,
  openSources,
  panelLink,
  press,
  resetStats,
  settle,
  shot,
  stats,
  waitSynced,
} from './helpers';

/** What the app saved under `key` (IndexedDB, as the web build stores it). */
const saved = <T>(page: Page, key: string): Promise<T> =>
  page.evaluate(
    (k) =>
      new Promise<T>((ok) => {
        const r = indexedDB.open('monktv');
        r.onsuccess = () => {
          const g = r.result.transaction('kv').objectStore('kv').get(k);
          g.onsuccess = () => ok(JSON.parse(g.result as string) as T);
        };
      }),
    key,
  );

/** The guide on a phone: TV, its categories page, then All channels as the guide. */
async function openPhoneGuide(page: Page): Promise<void> {
  await page.getByTestId('menu-tv').click();
  if (await page.getByTestId('tv-back').isVisible()) await page.getByTestId('tv-back').click();
  await page.getByTestId('tv-tile-all').click();
  if (await page.getByTestId('tv-list').isVisible()) await page.getByTestId('tv-view').click();
  await expect(page.getByTestId('tv-ruler')).toBeVisible();
}

type Box = { x: number; y: number; width: number; height: number };
const box = async (page: Page, id: string): Promise<Box> => (await page.getByTestId(id).boundingBox())!;

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('SET1. @phone the root lists nine categories (Accounts: the e2e build has keys) with their values, no chips', async ({
    page,
  }) => {
    await openApp(page);
    await page.getByTestId('menu-settings').click();
    await expect(page.getByTestId('settings-root')).toBeVisible();
    const ids = ['sources', 'home', 'playback', 'languages', 'appearance', 'adult', 'profiles', 'accounts', 'about'];
    for (const id of ids) await expect(page.getByTestId(`settings-go-${id}`)).toBeVisible();
    // In this order, top to bottom.
    const ys = await Promise.all(ids.map(async (id) => (await box(page, `settings-go-${id}`)).y));
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
    await expect(page.locator('[data-testid^="settings-tab-"]')).toHaveCount(0);
    await expect(page.getByTestId('settings-go-sources')).toContainText('None');
    await expect(page.getByTestId('settings-go-home')).toContainText(/\d+ rows/);
    await expect(page.getByTestId('settings-go-appearance')).toContainText(
      /(Navy|Graphite|Nord|Ocean|Forest|Ember|Rosé) · (Auto|Dark|Light) · \w+/,
    );
    await expect(page.getByTestId('settings-go-adult')).toContainText('Hidden');
    await expect(page.getByTestId('settings-go-profiles')).toContainText('Me');
    await expect(page.getByTestId('menu-settings')).toContainText('Settings');
    // Nothing runs off the side.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await shot(page, 'SET1-root-en');
  });

  test.describe('Italian', () => {
    test.use({ locale: 'it-IT' });
    test('SET1-it. @phone the root in Italian: "Opzioni"', async ({ page }) => {
      await openApp(page);
      await page.getByTestId('menu-settings').click();
      await expect(page.getByTestId('settings-root')).toContainText('Opzioni');
      await expect(page.getByTestId('menu-settings')).toContainText('Opzioni');
      await expect(page.getByTestId('settings-go-sources')).toContainText('Fonti');
      await expect(page.getByTestId('settings-go-sources')).toContainText('Nessuna');
      await expect(page.getByTestId('settings-go-adult')).toContainText('Contenuti per adulti');
      await shot(page, 'SET1-root-it');
    });
  });

  test('SET2. @phone the form sits above the keyboard; the new source is one row with its switch', async ({ page }) => {
    await openApp(page);
    await openSources(page);
    await page.getByTestId('settings-add').click();
    await page.getByTestId('add-kind-link').click();
    await expect(page.getByTestId('settings-form')).toBeVisible();
    // A page of its own: no tabs, a close button.
    await expect(page.getByTestId('menu-home')).toHaveCount(0);
    await expect(page.getByTestId('header-back')).toBeVisible();
    // A 300 pt keyboard: the field and the button stay above it.
    await page.setViewportSize({ width: 390, height: 544 });
    await page.waitForTimeout(300);
    const url = await box(page, 'add-url'),
      go = await box(page, 'add-go');
    expect(url.y).toBeGreaterThanOrEqual(0);
    expect(url.y + url.height).toBeLessThanOrEqual(544);
    expect(go.y + go.height).toBeLessThanOrEqual(544);
    expect(go.y).toBeGreaterThan(url.y + url.height);
    await page.getByTestId('add-url').fill(panelLink());
    await shot(page, 'SET2-form-keyboard');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('add-go').click();
    await expect(page.getByTestId('settings-form')).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByTestId('settings-sources')).toBeVisible();
    await expect(page.getByTestId('src-0-status')).toContainText(/Xtream · Expires .* · Channels · Films · Series/, { timeout: 30_000 });
    const row = await box(page, 'src-0'),
      on = await box(page, 'src-0-on'),
      status = await box(page, 'src-0-status');
    expect(row.height).toBeLessThanOrEqual(72);
    expect(on.y + on.height / 2).toBeGreaterThan(row.y);
    expect(on.y + on.height / 2).toBeLessThan(row.y + row.height);
    expect(on.x).toBeGreaterThan(row.x + row.width - 10);
    expect(on.x + on.width).toBeLessThanOrEqual(390);
    expect(status.height).toBeLessThanOrEqual(20);
    // Nothing of the row wraps under it.
    const below = await page.evaluate(
      (bottom) =>
        Array.from(document.querySelectorAll('[data-testid^="src-0-"]')).filter(
          (e) => e.getBoundingClientRect().top >= bottom,
        ).length,
      row.y + row.height,
    );
    expect(below).toBe(0);
    await shot(page, 'SET2-sources-row');
    // The switch turns it off where it is.
    await page.getByTestId('src-0-on').click();
    await expect(page.getByTestId('src-0-on')).toHaveAttribute('aria-checked', 'false');
    expect((await saved<{ enabled: boolean }[]>(page, 'app:sources'))[0]!.enabled).toBe(false);
  });

  test('SET3. @phone sign-in fields belong to the link they were asked for', async ({ page }) => {
    await openApp(page);
    const logins: string[] = [];
    page.on('request', (r) => {
      if (/\/player_api\.php/.test(r.url())) logins.push(r.url());
    });
    await addSource(page, mock());
    await expect(page.getByTestId('add-user')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('add-pass')).toBeVisible();
    // The eye shows the password.
    await page.getByTestId('add-pass').fill('secret');
    await expect(page.getByTestId('add-pass')).toHaveAttribute('type', 'password');
    await page.getByTestId('add-pass-eye').click();
    await expect(page.getByTestId('add-pass')).not.toHaveAttribute('type', 'password');
    // The full link carries its own sign-in: the fields go before Add is pressed, and one press adds it.
    await page.getByTestId('add-url').fill(panelLink());
    await expect(page.getByTestId('add-user')).toHaveCount(0);
    await expect(page.getByTestId('add-pass')).toHaveCount(0);
    await page.getByTestId('add-go').click();
    await expect(page.getByTestId('settings-form')).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByTestId('src-0')).toBeVisible();
    // No login was tried with the empty or stale fields.
    expect(logins.filter((u) => /[?&](username|password)=(&|$)/.test(u) || /password=secret/.test(u))).toEqual([]);
  });

  test('SET4. @phone a text that is not a link is refused before any request', async ({ page }) => {
    await openApp(page);
    await resetStats();
    await addSource(page, 'not a link');
    await expect(page.getByTestId('add-error')).toContainText('not a link to');
    await expect(page.getByTestId('add-user')).toHaveCount(0);
    expect((await stats()).apiByAction).toEqual({});
  });
});

test.describe('pages', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('SET5. @phone a source page: its account, a new name, the same id', async ({ page }) => {
    await openApp(page);
    await addPanel(page);
    const id = (await saved<{ id: string }[]>(page, 'app:sources'))[0]!.id;
    await openSourcePage(page);
    await expect(page.getByTestId('src-page-kind')).toContainText('Xtream panel');
    await expect(page.getByTestId('src-page-sync')).toContainText('Updated today');
    await expect(page.getByTestId('src-page-account')).toContainText('Expires on');
    await expect(page.getByTestId('src-page-account')).toContainText('3 streams at a time');
    await expect(page.getByTestId('src-groups')).toContainText('12 groups');
    await shot(page, 'SET5-source-page');
    await page.getByTestId('src-rename').click();
    await expect(page.getByTestId('rename-dialog')).toBeVisible();
    await page.getByTestId('rename-input').fill('Living room');
    await shot(page, 'SET5-rename');
    await page.getByTestId('rename-save').click();
    await expect(page.getByTestId('rename-dialog')).toHaveCount(0);
    await expect(page.getByTestId('src-page')).toContainText('Living room');
    await page.getByTestId('header-back').click();
    await expect(page.getByTestId('src-0')).toContainText('Living room');
    const after = (await saved<{ id: string; name: string }[]>(page, 'app:sources'))[0]!;
    expect(after).toMatchObject({ id, name: 'Living room' });
  });

  test('SET6. @phone order and remove from the source page', async ({ page }) => {
    await openApp(page);
    await addPanel(page);
    await addSource(page, `${mock()}/lists/catalog.m3u`);
    await waitSynced(page, 1);
    const before = (await saved<{ id: string }[]>(page, 'app:sources')).map((e) => e.id);
    await expect(page.getByTestId('settings-sources')).toContainText('Play tries these from the top');
    await openSourcePage(page, 1);
    // The fallback for a remote with no held OK: Order · 2 of 2 › a centred choice.
    await expect(page.getByTestId('src-order')).toContainText('2 of 2');
    await page.getByTestId('src-order').click();
    await expect(page.getByTestId('choice-0')).toContainText('1st · before');
    await page.getByTestId('choice-0').click();
    await expect(page.getByTestId('src-order')).toContainText('1 of 2');
    // The order is the profile's own.
    expect((await saved<Record<string, string[]>>(page, 'app:sources:order')).main).toEqual([before[1], before[0]]);
    // The guide time is saved at once.
    await page.getByTestId('src-shift').click();
    await page.getByTestId('choice-60').click();
    await expect(page.getByTestId('src-shift')).toContainText('+1 h');
    await page.getByTestId('src-remove').click();
    await expect(page.getByTestId('remove-dialog')).toBeVisible();
    await shot(page, 'SET6-remove');
    await page.getByTestId('remove-confirm').click();
    await expect(page.getByText(/^Source removed: /)).toBeVisible();
    await expect(page.getByTestId('settings-sources')).toBeVisible();
    await expect(page.locator('[data-testid^="src-"][data-testid$="-on"]')).toHaveCount(1);
    expect((await saved<{ id: string }[]>(page, 'app:sources')).map((e) => e.id)).toEqual([before[0]]);
  });

  test('SET7. @phone the guide time: +1 h moves every programme of the guide one hour later', async ({ page }) => {
    await openApp(page);
    await addPanel(page);
    /** The first guide row's programmes (TV › All channels › guide): start (s) → title. */
    const row = async (): Promise<Map<number, string>> => {
      await openPhoneGuide(page);
      await expect(page.locator('[data-testid^="tv-cell-0-"]').first()).toBeVisible({ timeout: 30_000 });
      const cells = await page
        .locator('[data-testid^="tv-cell-0-"]')
        .evaluateAll((els) =>
          els.map((e) => [
            Number(e.getAttribute('data-testid')!.split('-').pop()),
            (e as HTMLElement).innerText.split('\n')[0]!,
          ]),
        );
      return new Map(cells as [number, string][]);
    };
    const before = await row();
    await shot(page, 'SET7-guide-before');
    await openSources(page);
    await openSourcePage(page);
    await page.getByTestId('src-shift').click();
    await page.getByTestId('choice-60').click();
    await expect(page.getByTestId('src-shift')).toContainText('+1 h');
    let after = await row();
    await expect.poll(async () => [...(after = await row()).keys()].join()).not.toBe([...before.keys()].join());
    await shot(page, 'SET7-guide-after');
    // Each programme now starts an hour after the time the guide gave it before.
    // A cell cut by the window's edge can be too narrow to show its title: only titled cells are compared.
    const moved = [...after].filter(([at, title]) => title && before.get(at - 3600));
    expect(moved.length).toBeGreaterThan(0);
    for (const [at, title] of moved) expect(title, `${at}`).toBe(before.get(at - 3600));
  });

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
      // Sport's category and channels (found by "Sport" while it shows) are gone; the catalog has no such title.
      await page.getByTestId('search-input').fill('Sport');
      await expect(page.getByTestId('search-note')).toHaveText('No results for “Sport”.', { timeout: 20_000 });
    };
    await check();
    await shot(page, 'SET8b-search-hidden');
    await page.reload();
    await expect(page.getByTestId('home-play')).toBeVisible();
    await check();
  });

  test('SET8. @phone channel groups: hide, move to the top, filter, reset', async ({ page }) => {
    await openApp(page);
    // A real-sized panel: 90 groups.
    await addPanel(page, 'click', 'scale=user');
    await openSourcePage(page);
    await expect(page.getByTestId('src-groups')).toContainText('90 groups');
    await page.getByTestId('src-groups').click();
    await expect(page.getByTestId('groups-page')).toBeVisible();
    await expect(page.getByTestId('groups-filter')).toBeVisible();
    await expect(page.getByTestId('grp-2')).toContainText('Sport');
    // The switch hides Sport where it is.
    await page.getByTestId('grp-2-on').click();
    await expect(page.getByTestId('grp-2')).toContainText('hidden');
    await expect(page.getByTestId('grp-2-on')).toHaveAttribute('aria-checked', 'false');
    // The sheet moves it to the top; the focus follows it.
    await page.getByTestId('grp-2').click();
    await expect(page.getByTestId('grp-sheet')).toBeVisible();
    await page.getByTestId('grp-top').click();
    await expect(page.getByTestId('grp-sheet')).toHaveCount(0);
    await expect(page.getByTestId('grp-0')).toContainText('🌍 Sport');
    await expect(page.getByTestId('groups-reset')).toBeVisible();
    await shot(page, 'SET8-groups');
    const id = (await saved<{ id: string }[]>(page, 'app:sources'))[0]!.id;
    const prefs = (
      await saved<{ groups: Record<string, { order?: string[]; hidden?: string[] }> }>(page, 'app:settings')
    ).groups[id]!;
    expect(prefs.hidden).toEqual(['🌍 Sport']);
    expect(prefs.order![0]).toBe('🌍 Sport');
    // Kept after a restart.
    await page.reload();
    await expect(page.getByTestId('home-play')).toBeVisible();
    await openSources(page);
    await openSourcePage(page);
    await expect(page.getByTestId('src-groups')).toContainText('90 groups · 1 hidden');
    await page.getByTestId('src-groups').click();
    await expect(page.getByTestId('grp-0')).toContainText('🌍 Sport');
    await expect(page.getByTestId('grp-0')).toContainText('hidden');
    // The filter keeps the order and hides the moves.
    await page.getByTestId('groups-filter').fill('spo');
    await expect(page.locator('[data-testid^="grp-"][data-testid$="-on"]')).toHaveCount(5);
    for (let i = 0; i < 5; i++) await expect(page.getByTestId(`grp-${i}`)).toContainText('Sport');
    await page.getByTestId('grp-1').click();
    await expect(page.getByTestId('grp-hide')).toBeVisible();
    await expect(page.getByTestId('grp-top')).toHaveCount(0);
    await page.getByTestId('sheet-close').click();
    await page.getByTestId('groups-filter').fill('zzz');
    await expect(page.getByTestId('groups-state')).toContainText('No group matches “zzz”.');
    await page.getByTestId('groups-filter').fill('');
    // Reset: the provider's order, nothing hidden.
    await page.getByTestId('groups-reset').click();
    await page.getByTestId('groups-reset-confirm').click();
    await expect(page.getByTestId('grp-0')).toContainText('Intrattenimento');
    await expect(page.getByTestId('grp-2')).not.toContainText('hidden');
    await expect(page.getByTestId('groups-reset')).toHaveCount(0);
  });

  test('SET9. @phone a sheet covers the tab bar', async ({ page }) => {
    await openApp(page);
    await openSettings(page);
    await page.getByTestId('settings-go-languages').click();
    await page.getByTestId('settings-audio').click();
    await expect(page.getByTestId('settings-choice')).toBeVisible();
    await settle(page);
    const tab = await box(page, 'menu-home');
    // The tab's lowest point: under the sheet's last line, on its bottom padding.
    const at: [number, number] = [tab.x + tab.width / 2, tab.y + tab.height - 2];
    expect(
      await page.evaluate(
        ([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('[data-testid="settings-choice"]'),
        at,
      ),
    ).toBe(true);
    await shot(page, 'SET9-sheet-over-tabs');
    // A tap there lands on the sheet: nothing navigates. A tap on the scrim above closes it.
    await page.mouse.click(at[0], at[1]);
    await expect(page.getByTestId('settings-choice')).toBeVisible();
    await expect(page.getByTestId('settings-languages')).toBeVisible();
    await page.mouse.click(195, 120);
    await expect(page.getByTestId('settings-choice')).toHaveCount(0);
    await expect(page.getByTestId('settings-languages')).toBeVisible();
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

  test('SET11. TV keys: a sheet keeps the remote until Back, then gives the focus back', async ({ page }) => {
    await openApp(page);
    await addPanel(page);
    await settingsByKeys(page);
    await expect.poll(() => focusedTestId(page)).toBe('settings-tab-sources');
    await press(page, 'ArrowRight', 1, 300);
    await press(page, 'ArrowDown', 1, 300);
    expect(await focusedTestId(page)).toBe('src-0');
    await press(page, 'Enter', 1, 600);
    await expect.poll(() => focusedTestId(page)).toBe('src-use');
    for (let i = 0; i < 8 && (await focusedTestId(page)) !== 'src-shift'; i++) await press(page, 'ArrowDown', 1, 250);
    expect(await focusedTestId(page)).toBe('src-shift');
    const at = await box(page, 'src-shift');
    await press(page, 'Enter', 1, 500);
    await expect(page.getByTestId('settings-choice')).toBeVisible();
    expect(await focusedTestId(page)).toBe('choice-0');
    await press(page, 'ArrowDown', 2, 250);
    expect(await focusedTestId(page)).toBe('choice-60');
    await press(page, 'ArrowLeft', 1, 250);
    expect(await focusedTestId(page)).toMatch(/^choice-/);
    await shot(page, 'SET11-tv-sheet');
    await press(page, 'Escape', 1, 500);
    await expect(page.getByTestId('settings-choice')).toHaveCount(0);
    expect(await focusedTestId(page)).toBe('src-shift');
    await expect(page.getByTestId('src-shift')).toContainText('None');
    expect((await box(page, 'src-shift')).y).toBe(at.y);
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
