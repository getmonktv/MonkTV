// The guided setup: a new device starts with it instead of Home (name and colour, sources with who sees them, done: it
// asks nothing about the look, which Settings › Appearance has), and every profile made later gets its own the first time it opens. A source is global (every profile)
// or a profile's own: another profile never sees a personal one. By keys on a TV, by taps on a phone.
import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import {
  SEEN_HINTS,
  finishSetup,
  focusedTestId,
  getKv,
  offline,
  openApp,
  openSettings,
  panelLink,
  press,
  putKv,
  quiet,
  shot,
  themeSettings,
} from './helpers';

test.describe('guided setup', () => {
  test('G1. TV keys: a new device is set up step by step; a personal source stays with its profile', async ({
    page,
  }) => {
    await openApp(page, '/', { setup: true });
    await expect(page.getByTestId('menu-home')).toHaveCount(0);
    // "Who's watching?" with only Add profile, as ARVIO on a new device; the remote starts on it.
    await quiet(page);
    await press(page, 'ArrowDown');
    await expect.poll(() => focusedTestId(page)).toBe('profile-add');
    await shot(page, 'G1-tv-picker');
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('profile-maker')).toBeVisible();
    await page.getByTestId('profile-maker-name').fill('Marco');
    await page.getByTestId('profile-avatar-rabbit').click();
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
    // By keys: down to Continue, OK.
    for (let i = 0; i < 4 && (await focusedTestId(page)) !== 'setup-next'; i++) await press(page, 'ArrowDown');
    await press(page, 'Enter', 1, 400);

    // Done at once: the setup asks nothing about the look (docs/decisions.md), the monk wakes; OK on Start watching.
    await expect(page.getByTestId('setup-done')).toBeVisible();
    await expect(page.getByTestId('setup-look')).toHaveCount(0);
    await expect.poll(() => focusedTestId(page)).toBe('setup-next');
    await expect(page.getByTestId('setup-done').getByTestId('mark-awake')).toBeVisible();
    await shot(page, 'G1-tv-done');
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('screen-home')).toBeVisible();
    // The look lives in Settings › Appearance: a pigment, then the Cards layout by keys.
    await openSettings(page);
    await page.getByTestId('settings-tab-appearance').click();
    await page.getByTestId('settings-accent-pine').click();
    for (let i = 0; i < 8; i++) {
      const at = (await focusedTestId(page)) ?? '';
      if (at.startsWith('settings-layout-')) break;
      await press(page, /^settings-(theme|mode|oled|accent)/.test(at) ? 'ArrowDown' : 'ArrowUp');
    }
    if ((await focusedTestId(page)) === 'settings-layout-monktv') await press(page, 'ArrowRight');
    expect(await focusedTestId(page)).toBe('settings-layout-cards');
    await press(page, 'Enter', 1, 300);
    await shot(page, 'G1-tv-look');
    // Home from the top bar, the Cards layout's menu.
    await page.getByTestId('menu-home').click();
    // Home in the Cards layout: the menu along the top, no Play button, large posters.
    await expect(page.getByTestId('screen-home')).toBeVisible();
    await expect(page.getByTestId('menu-home')).toBeVisible();
    expect((await page.getByTestId('menu-home').boundingBox())!.y).toBeLessThan(100);
    await expect(page.locator('[data-testid^="card-home-"]').first()).toBeVisible({ timeout: 10_000 });
    expect(await page.getByTestId('home-play').count()).toBe(0);
    // A card the focus is not on (the focused one widens to its backdrop once the remote rests).
    const card = page.getByTestId('card-home-trending-1');
    await expect.poll(async () => ((b) => b.height / b.width)((await card.boundingBox())!)).toBeGreaterThan(1.4);
    await shot(page, 'G1-tv-home-cards', false);
    const saved = (await getKv(page, 'app:profiles')) as { list: { name: string; setup?: boolean }[] };
    expect(saved.list[0]).toMatchObject({ name: 'Marco' });
    expect(saved.list[0]!.setup).toBeUndefined();
    expect(await getKv(page, 'app:settings')).toMatchObject({ accent: 'pine', layout: 'cards' });

    // A second profile: its own setup, where Marco's source is not offered; its settings are its own.
    await openSettings(page);
    await page.getByTestId('settings-tab-profiles').click();
    await page.getByTestId('settings-profile-add').click();
    await page.getByTestId('profile-maker-name').fill('Anna');
    await page.getByTestId('profile-maker-ok').click();
    // Stored, then the app opened again.
    await expect.poll(async () => ((await getKv(page, 'app:profiles')) as { list: unknown[] }).list.length).toBe(2);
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
});

/** The top of a setup step on touch: the ‹, the step bars on their own line under it, the monk under them, none on
 *  another (with room to spare: iOS's glass ‹ draws wider than its box). */
async function cleanTop(page: Page): Promise<void> {
  const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
  const back = await box('setup-back');
  const bars = await box('setup-steps');
  const mark = await box('setup-mark');
  type B = { x: number; y: number; width: number; height: number };
  const apart = (a: B, b: B): boolean =>
    a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
  expect(apart(back, bars), 'the bars under the ‹').toBe(true);
  expect(apart(back, mark), 'the ‹ above the monk').toBe(true);
  expect(apart(bars, mark), 'the bars above the monk').toBe(true);
  expect(back.y).toBeGreaterThanOrEqual(0);
  // The bars on a line of their own, clear of the ‹ by more than its glass can spill.
  expect(bars.y - (back.y + back.height)).toBeGreaterThanOrEqual(6);
}

// Small, mid and large iPhones, Day and Night: the ‹ never covers the step bars.
for (const [w, h] of [
  [375, 667],
  [390, 844],
  [430, 932],
] as const)
  for (const look of ['warm-day', 'warm-night'] as const)
    test.describe(`phone ${w}×${h} ${look}`, () => {
      test.use({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });

      test(`G2. @phone the steps' top: the ‹, the bars and the monk apart (${w}×${h} ${look})`, async ({ page }) => {
        await offline(page);
        await page.goto('/icon.png');
        // A profile just made, its setup ahead, in the look under test.
        await putKv(page, 'app:profiles', {
          list: [{ id: 'main', name: 'Marco', color: 0, setup: true }],
          current: 'main',
        });
        await putKv(page, 'app:settings', { ...SEEN_HINTS, ...themeSettings(look) });
        await page.goto('/');
        await expect(page.getByTestId('setup-sources')).toBeVisible();
        await quiet(page);
        await cleanTop(page);
        await shot(page, `G2-sources-${w}x${h}-${look}`);
        await page.getByTestId('setup-next').click();
        await expect(page.getByTestId('setup-done').getByTestId('mark-awake')).toBeVisible();
        await cleanTop(page);
        await shot(page, `G2-done-${w}x${h}-${look}`);
      });
    });
