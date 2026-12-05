// The guided setup: a new device starts with it instead of Home (name and colour, sources with who sees them, theme and
// accent, done), and every profile made later gets its own the first time it opens. A source is global (every profile)
// or a profile's own: another profile never sees a personal one. By keys on a TV, by taps on a phone.
import { expect, test } from '@playwright/test';
import {
  finishSetup,
  focusedTestId,
  getKv,
  makeProfile,
  putKv,
  openApp,
  openSettings,
  panelLink,
  press,
  shot,
} from './helpers';

test.describe('guided setup', () => {
  test('G1. TV keys: a new device is set up step by step; a personal source stays with its profile @smoke', async ({
    page,
  }) => {
    await openApp(page, '/', { setup: true });
    await expect(page.getByTestId('menu-home')).toHaveCount(0);
    // "Who's watching?" with only Add profile, as ARVIO on a new device; the remote starts on it.
    await page.waitForTimeout(300);
    await press(page, 'ArrowDown');
    await expect.poll(() => focusedTestId(page)).toBe('profile-add');
    await shot(page, 'G1-tv-picker');
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('profile-maker')).toBeVisible();
    await page.getByTestId('profile-maker-name').fill('Marco');
    await page.getByTestId('profile-avatar-2').click();
    await shot(page, 'G1-tv-maker');
    await page.getByTestId('profile-maker-ok').click();

    // Sources: none yet (Skip for now), then one only Marco sees.
    await expect(page.getByTestId('setup-sources')).toBeVisible();
    await expect(page.getByTestId('setup-next')).toContainText(/Skip/);
    await shot(page, 'G1-tv-sources-empty');
    await page.getByTestId('setup-add').click();
    await page.getByTestId('add-kind-link').click();
    await page.getByTestId('add-scope-me').click();
    await shot(page, 'G1-tv-add-scope');
    await page.getByTestId('add-url').fill(panelLink());
    await page.getByTestId('add-go').click();
    await expect(page.getByTestId('setup-sources')).toBeVisible({ timeout: 20_000 });
    const line = page.locator('[data-testid^="setup-source-"]');
    await expect(line).toHaveCount(1);
    await expect(line).toContainText('Only Marco');
    await expect(page.getByTestId('setup-next')).toContainText(/Continue/);
    await shot(page, 'G1-tv-sources-one');
    await page.getByTestId('setup-next').click();

    // The look: an accent, the Cards layout by keys (the layouts are tiles side by side, under the accents), then done.
    await expect(page.getByTestId('setup-look')).toBeVisible();
    await page.getByTestId('settings-accent-violet').click();
    for (let i = 0; i < 8; i++) {
      const at = (await focusedTestId(page)) ?? '';
      if (at.startsWith('settings-layout-')) break;
      await press(page, /^settings-(theme|mode|oled|accent)/.test(at) ? 'ArrowDown' : 'ArrowUp');
    }
    if ((await focusedTestId(page)) === 'settings-layout-monktv') await press(page, 'ArrowRight');
    expect(await focusedTestId(page)).toBe('settings-layout-cards');
    await press(page, 'Enter', 1, 300);
    await shot(page, 'G1-tv-look');
    // Down to Continue, OK; OK on Start watching.
    for (let i = 0; i < 4 && (await focusedTestId(page)) !== 'setup-next'; i++) await press(page, 'ArrowDown');
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('setup-done')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe('setup-next');
    await press(page, 'Enter', 1, 300);
    // Home in the Cards layout: the menu along the top, no Play button, large posters.
    await expect(page.getByTestId('screen-home')).toBeVisible();
    await expect(page.getByTestId('menu-home')).toBeVisible();
    expect((await page.getByTestId('menu-home').boundingBox())!.y).toBeLessThan(100);
    await expect(page.locator('[data-testid^="card-home-"]').first()).toBeVisible({ timeout: 10_000 });
    expect(await page.getByTestId('home-play').count()).toBe(0);
    const card = (await page.locator('[data-testid^="card-home-"]').first().boundingBox())!;
    expect(card.height).toBeGreaterThan(card.width * 1.4);
    await shot(page, 'G1-tv-home-cards', false);
    const saved = (await getKv(page, 'app:profiles')) as { list: { name: string; setup?: boolean }[] };
    expect(saved.list[0]).toMatchObject({ name: 'Marco' });
    expect(saved.list[0]!.setup).toBeUndefined();
    expect(await getKv(page, 'app:settings')).toMatchObject({ accent: 'violet', layout: 'cards' });

    // A second profile: its own setup, where Marco's source is not offered; its settings are its own.
    await openSettings(page);
    await page.getByTestId('settings-tab-profiles').click();
    await page.getByTestId('settings-profile-add').click();
    await page.getByTestId('profile-maker-name').fill('Anna');
    await page.getByTestId('profile-maker-ok').click();
    await page.reload();
    await expect(page.getByTestId('profile-picker')).toBeVisible();
    await page.locator('[data-testid^="profile-p-"]').click();
    await expect(page.getByTestId('setup-sources')).toBeVisible();
    await expect(page.locator('[data-testid^="setup-source-"]')).toHaveCount(0);
    await shot(page, 'G1-tv-second-sources');
    await finishSetup(page);
    await openSettings(page);
    await page.getByTestId('settings-tab-sources').click();
    await expect(page.locator('[data-testid^="src-0"]')).toHaveCount(0);
  });

  test("G2. @phone taps: a global source is every profile's", async ({ page }) => {
    await openApp(page, '/', { setup: true });
    await makeProfile(page, 'Io');
    await page.getByTestId('setup-add').click();
    await page.getByTestId('add-kind-link').click();
    await expect(page.getByTestId('add-scope-all')).toBeVisible();
    await shot(page, 'G2-phone-add');
    await page.getByTestId('add-url').fill(panelLink());
    await page.getByTestId('add-go').click();
    const line = page.locator('[data-testid^="setup-source-"]');
    await expect(line).toContainText('All profiles', { timeout: 20_000 });
    await shot(page, 'G2-phone-sources');
    // The look: each choice is a picture; a tap picks it at once.
    await page.getByTestId('setup-next').click();
    await expect(page.getByTestId('setup-look')).toBeVisible();
    await page.getByTestId('settings-layout-cards').click();
    await expect(page.getByTestId('settings-layout-cards')).toHaveAttribute('aria-checked', 'true');
    await shot(page, 'G2-phone-look');
    await page.getByTestId('settings-layout-monktv').click();
    await expect(page.getByTestId('settings-layout-monktv')).toHaveAttribute('aria-checked', 'true');
    await finishSetup(page);
    const kept = (await getKv(page, 'app:sources')) as { owner?: string }[];
    expect(kept).toHaveLength(1);
    expect(kept[0]!.owner).toBeUndefined();
  });

  test('G3. @phone an iPhone (Settings is a page of each tab): the setup shows at the first start, and again after a restart until it is done', async ({
    page,
  }) => {
    await openApp(page, '/?look=apple', { setup: true });
    await shot(page, 'G3-iphone-picker');
    await makeProfile(page, 'Io');
    await shot(page, 'G3-iphone-setup');
    // Killed before it was done, after the app wrote data of its own (an iPhone saves the user's data when it leaves):
    // the next start asks again.
    await putKv(page, 'app:user', { v: 1, entries: [] });
    await page.reload();
    await expect(page.getByTestId('setup-sources')).toBeVisible();
    await finishSetup(page);
    await page.reload();
    await expect(page.getByTestId('home-play')).toBeVisible();
  });
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'it-IT' });

  test('G5. @phone the look keeps its place when a switch redraws the theme; ‹ goes back a step, then to "Who\'s watching?"', async ({
    page,
  }) => {
    await openApp(page, '/?look=apple', { setup: true });
    await makeProfile(page, 'Io');
    await page.getByTestId('setup-next').click();
    await expect(page.getByTestId('setup-look')).toBeVisible();
    // The page's scroller, moved as a finger would (the switch near the top of the screen).
    const scroller = (dy?: number) =>
      page.getByTestId('setup-look').evaluate((r, by) => {
        const all = [r, ...Array.from(r.querySelectorAll('*'))] as HTMLElement[];
        const e = all.find((x) => x.scrollHeight > x.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(x).overflowY))!;
        if (by !== undefined) e.scrollTop += by;
        return e.scrollTop;
      }, dy);
    const top = () => scroller();
    const oled = page.getByTestId('settings-oled');
    await scroller((await oled.boundingBox())!.y - 160);
    await page.waitForTimeout(300);
    const before = await top();
    expect(before).toBeGreaterThan(100);
    await oled.click();
    await expect(page.getByTestId('settings-oled')).toHaveAttribute('aria-checked', 'true');
    await page.waitForTimeout(300);
    expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
    await shot(page, 'G5-phone-oled-kept');
    // Back: the sources, then the profiles (the one just made is there); picking it again resumes its setup.
    await page.getByTestId('setup-back').click();
    await expect(page.getByTestId('setup-sources')).toBeVisible();
    await page.getByTestId('setup-back').click();
    await expect(page.getByTestId('profile-add')).toBeVisible();
    await shot(page, 'G5-phone-back-picker');
    await page.getByText('Io', { exact: true }).click();
    await expect(page.getByTestId('setup-sources')).toBeVisible();
  });

  test('G4. @phone "Who\'s watching?" on a phone: Add profile\'s label shows whole, never cut', async ({ page }) => {
    await openApp(page, '/?look=apple', { setup: true });
    const add = page.getByTestId('profile-add');
    await expect(add).toContainText('Aggiungi profilo');
    const cut = await add.evaluate((e) =>
      [...e.querySelectorAll('div')].some((d) => d.childElementCount === 0 && d.scrollWidth > d.clientWidth + 1),
    );
    expect(cut).toBe(false);
    await shot(page, 'G4-phone-picker');
    // New profile with the room a keyboard leaves: the dialog stays on screen and scrolls; no keyboard opens by itself.
    await add.click();
    await expect(page.getByTestId('profile-maker')).toBeVisible();
    await expect(page.getByTestId('profile-maker-name')).not.toBeFocused();
    await page.setViewportSize({ width: 390, height: 480 });
    await page.waitForTimeout(400);
    await shot(page, 'G4-phone-maker-short');
    // The title at the top and the panel within the screen; Create is reached by scrolling the panel.
    const title = (await page.getByText('Nuovo profilo').boundingBox())!;
    expect(title.y).toBeGreaterThanOrEqual(0);
    await page.getByTestId('profile-maker-ok').scrollIntoViewIfNeeded();
    const ok = (await page.getByTestId('profile-maker-ok').boundingBox())!;
    expect(ok.y + ok.height).toBeLessThanOrEqual(481);
    await page.getByTestId('profile-maker-name').fill('Io');
    await page.getByTestId('profile-maker-ok').click();
    await expect(page.getByTestId('setup-sources')).toBeVisible();
  });
});
