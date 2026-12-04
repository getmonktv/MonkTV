// The guided setup: a new device starts with it instead of Home (name and colour, sources with who sees them, theme and
// accent, done), and every profile made later gets its own the first time it opens. A source is global (every profile)
// or a profile's own: another profile never sees a personal one. By keys on a TV, by taps on a phone.
import { expect, test } from '@playwright/test';
import { finishSetup, getKv, openApp, openSettings, panelLink, press, shot } from './helpers';

test.describe('guided setup', () => {
  test('G1. TV keys: a new device is set up step by step; a personal source stays with its profile', async ({
    page,
  }) => {
    await openApp(page, '/', { setup: true });
    await expect(page.getByTestId('menu-home')).toHaveCount(0);
    // The remote starts on the name, ready to type; Down is the colours.
    await expect(page.getByTestId('setup-name')).toBeFocused();
    await page.getByTestId('setup-name').fill('Marco');
    await shot(page, 'G1-tv-profile');
    // OK on the keyboard: the next step.
    await press(page, 'Enter', 1, 300);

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

    // The look: an accent, then done.
    await expect(page.getByTestId('setup-look')).toBeVisible();
    await page.getByTestId('settings-accent-violet').click();
    await shot(page, 'G1-tv-look');
    await page.getByTestId('setup-next').click();
    await expect(page.getByTestId('setup-done')).toBeVisible();
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('home-play')).toBeVisible();
    await expect(page.getByTestId('menu-home')).toBeVisible();
    const saved = (await getKv(page, 'app:profiles')) as { list: { name: string; setup?: boolean }[] };
    expect(saved.list[0]).toMatchObject({ name: 'Marco' });
    expect(saved.list[0]!.setup).toBeUndefined();
    expect(((await getKv(page, 'app:settings')) as { accent: string }).accent).toBe('violet');

    // A second profile: its own setup, where Marco's source is not offered; its settings are its own.
    await openSettings(page);
    await page.getByTestId('settings-tab-profiles').click();
    await page.getByTestId('settings-profile-add').click();
    await page.getByTestId('profile-name-input').fill('Anna');
    await page.getByTestId('profile-name-save').click();
    await page.reload();
    await expect(page.getByTestId('profile-picker')).toBeVisible();
    await page.locator('[data-testid^="profile-p-"]').click();
    await expect(page.getByTestId('setup-profile')).toBeVisible();
    await expect(page.getByTestId('setup-name')).toHaveValue('Anna');
    await page.getByTestId('setup-next').click();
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
    await page.getByTestId('setup-name').fill('Io');
    await page.getByTestId('setup-next').click();
    await page.getByTestId('setup-add').click();
    await page.getByTestId('add-kind-link').click();
    await expect(page.getByTestId('add-scope-all')).toBeVisible();
    await shot(page, 'G2-phone-add');
    await page.getByTestId('add-url').fill(panelLink());
    await page.getByTestId('add-go').click();
    const line = page.locator('[data-testid^="setup-source-"]');
    await expect(line).toContainText('All profiles', { timeout: 20_000 });
    await shot(page, 'G2-phone-sources');
    await finishSetup(page);
    const kept = (await getKv(page, 'app:sources')) as { owner?: string }[];
    expect(kept).toHaveLength(1);
    expect(kept[0]!.owner).toBeUndefined();
  });
});
