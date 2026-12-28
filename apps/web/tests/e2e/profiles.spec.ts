// Profiles as a user meets them: the single user's Continue watching kept in the first profile, a second profile
// added in Settings › Profiles through its first run (then kids, a photo then an avatar, its own empty Continue
// watching), an avatar of before
// (an emoji) shown as its image, "Who's watching?" at start with a remote, a
// kids profile's Settings (Switch profile only), switching back from Settings, a profile's PIN (taps on a phone, at
// every start), what a kids profile never sees (adult groups, source buttons), recent searches kept per profile and a
// profile removed with its data.
// Offline against the mocks.
import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import {
  aMovieName,
  addPanel,
  finishSetup,
  focusedTestId,
  getKv,
  mock,
  openApp,
  openSection,
  openSettings,
  press,
  putKv,
  quiet,
  restartWith,
  shot,
} from './helpers';

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;

/** A film of the mock catalog, 10 minutes in, as the app stored it before profiles (kv 'app:user'). */
async function seedFilm(page: Page): Promise<void> {
  const r = (await (
    await fetch(`${mock()}/tmdb/3/movie/popular?api_key=tmdb-test-key&language=en-US&page=1`)
  ).json()) as {
    results: { id: number; title: string; backdrop_path?: string }[];
  };
  const m = r.results.find((x) => x.backdrop_path)!;
  const id = `tmdb:movie:${m.id}`;
  await putKv(page, 'app:user', [
    {
      key: id,
      at: Date.now(),
      title: {
        id,
        type: 'movie',
        tmdb: m.id,
        name: m.title,
        backdrop: `https://image.tmdb.org/t/p/w780${m.backdrop_path}`,
      },
      position: 600,
      duration: 6000,
    },
  ]);
}

/** Picks a profile in "Who's watching?" with the remote (from the one focused, by Right). */
async function pickByKeys(page: Page, id: string): Promise<void> {
  await expect(page.getByTestId('profile-picker')).toBeVisible();
  // The ring shows once a key is used; Left on the first profile stays there.
  await quiet(page);
  if (!(await focusedTestId(page))) await press(page, 'ArrowLeft');
  await expect.poll(() => focusedTestId(page)).toMatch(/^profile-/);
  const order = await page
    .locator('[data-testid^="profile-"]:not([data-testid="profile-picker"])')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  const from = order.indexOf(await focusedTestId(page));
  const to = order.indexOf(`profile-${id}`);
  await press(page, to > from ? 'ArrowRight' : 'ArrowLeft', Math.abs(to - from), 200);
  expect(await focusedTestId(page)).toBe(`profile-${id}`);
  await press(page, 'Enter', 1, 400);
}

test.describe('TV', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('P1. the single user’s data stays in the first profile; a profile added in Settings, made kids; the picker by keys', async ({
    page,
  }) => {
    await openApp(page);
    await restartWith(page, () => seedFilm(page));
    // One profile: no picker, and what the user watched before profiles is there.
    await expect(page.getByTestId('profile-picker')).toHaveCount(0);
    await expect(page.getByTestId('card-home-continue-0')).toBeVisible();

    await openSettings(page);
    await page.getByTestId('settings-tab-profiles').click();
    await expect(page.getByTestId('settings-profile-main')).toContainText('Me');
    await expect(page.getByTestId('settings-profile-main')).toContainText('In use');
    await expect(page.getByTestId('settings-profile-switch')).toHaveCount(0);
    // Add profile: Anna's first run (her name, the picture shown, Later), ending in her own Home.
    await page.getByTestId('settings-profile-add').click();
    await page.getByTestId('setup-name').fill('Anna');
    await finishSetup(page);
    await expect(page.getByTestId('card-home-continue-0')).toHaveCount(0);
    // Me again, through the picker; Anna is made kids from Me's Settings.
    await openSettings(page);
    await page.getByTestId('settings-tab-profiles').click();
    await page.getByTestId('settings-profile-switch').click();
    await expect(page.getByTestId('profile-picker')).toBeVisible();
    await page.getByTestId('profile-main').click();
    await expect(page.getByTestId('card-home-continue-0')).toBeVisible();
    await openSettings(page);
    await page.getByTestId('settings-tab-profiles').click();
    const anna = page.locator('[data-testid^="settings-profile-p-"]');
    await expect(anna).toContainText('Anna');
    const annaId = (await anna.getAttribute('data-testid'))!.slice('settings-profile-'.length);
    await anna.click();
    await expect(page.getByTestId('settings-profile-page')).toBeVisible();
    await page.getByTestId('settings-profile-kids').click();
    await shot(page, 'P1-profile-page');
    // Its avatar, by keys first: Right from the buttons goes into the rows, which follow the focus.
    await page.getByTestId('settings-profile-avatar').click();
    await expect(page.getByTestId('profile-avatar-dialog')).toBeVisible();
    await shot(page, 'P1-avatar-dialog');
    await press(page, 'ArrowRight', 1, 200);
    await expect.poll(() => focusedTestId(page)).toMatch(/^profile-avatar-(?!initial$|photo$|dialog)[a-z]+$/);
    await press(page, 'ArrowRight', 10, 120);
    await expect.poll(() => focusedTestId(page)).toMatch(/^profile-avatar-(?!initial$|photo$|dialog)[a-z]+$/);
    await shot(page, 'P1-avatar-keys');
    // A photo from the computer (Yours › Photo): cut to its centre square and kept at the avatar's size.
    const png = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 640;
      c.height = 400;
      const g = c.getContext('2d')!;
      const grad = g.createLinearGradient(0, 0, 640, 400);
      grad.addColorStop(0, '#f76b15');
      grad.addColorStop(1, '#2f6fed');
      g.fillStyle = grad;
      g.fillRect(0, 0, 640, 400);
      return c.toDataURL('image/png').split(',')[1]!;
    });
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('profile-avatar-photo').click();
    await (await chooser).setFiles({ name: 'anna.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await expect(page.getByTestId('profile-avatar-photo').getByTestId('avatar-chosen')).toBeVisible();
    await shot(page, 'P1-avatar-photo');
    await page.getByTestId('profile-avatar-dialog-ok').click();
    await expect.poll(() => getKv<string>(page, `app:photo:${annaId}`)).toMatch(/^data:image\/jpeg;base64,/);
    const stored = (await getKv<string>(page, `app:photo:${annaId}`))!;
    const size = await page.evaluate(async (src) => {
      const i = new Image();
      i.src = src;
      await i.decode();
      return [i.naturalWidth, i.naturalHeight];
    }, stored);
    expect(size).toEqual([256, 256]);
    // An avatar instead (the bonsai, the last of its row): the photo goes.
    await page.getByTestId('settings-profile-avatar').click();
    await page.getByTestId('profile-avatar-bonsai').click();
    await expect(page.getByTestId('profile-avatar-photo').getByTestId('avatar-chosen')).toHaveCount(0);
    await expect(page.getByTestId('profile-avatar-bonsai').getByTestId('avatar-chosen')).toBeVisible();
    await page.getByTestId('profile-avatar-dialog-ok').click();
    await expect.poll(() => getKv(page, `app:photo:${annaId}`)).toBeUndefined();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId(`settings-profile-${annaId}`)).toContainText('Kids');
    await shot(page, 'P1-settings-profiles');

    // Two profiles: "Who's watching?" first, on the profile in use.
    await page.reload();
    await expect(page.getByTestId('profile-picker')).toBeVisible();
    await quiet(page);
    await press(page, 'ArrowLeft');
    await expect.poll(() => focusedTestId(page)).toBe('profile-main');
    await expect(page.getByTestId('menu-home')).toHaveCount(0);
    await shot(page, 'P1-picker');
    await pickByKeys(page, annaId);
    await expect(page.getByTestId('profile-picker')).toHaveCount(0);
    // Her first run was done when she was added: her Home at once.
    await expect(page.getByTestId('home-play')).toBeVisible();
    await expect(page.getByTestId('setup-step-name')).toHaveCount(0);
    await expect(page.getByTestId('row-continue')).toHaveCount(0);
    await shot(page, 'P1-kids-home');

    // A kids profile's Settings: Switch profile only, even when a page asks for Sources.
    await openSettings(page);
    await expect(page.getByTestId('settings-tab-profiles')).toBeVisible();
    await expect(page.getByTestId('settings-tab-sources')).toHaveCount(0);
    await expect(page.getByTestId('settings-tab-adult')).toHaveCount(0);
    await expect(page.getByTestId('settings-profile-switch')).toBeVisible();
    await expect(page.getByTestId('settings-profile-add')).toHaveCount(0);
    await shot(page, 'P1-kids-settings');

    // Switch profile from Settings: Back keeps the one in use; Me brings its Continue watching back.
    await page.getByTestId('settings-profile-switch').click();
    await expect(page.getByTestId('profile-picker')).toBeVisible();
    await press(page, 'Escape', 1, 300);
    await expect(page.getByTestId('profile-picker')).toHaveCount(0);
    await expect(page.getByTestId('settings-profile-switch')).toBeVisible();
    await page.getByTestId('settings-profile-switch').click();
    await pickByKeys(page, 'main');
    await expect(page.getByTestId('home-play')).toBeVisible();
    await expect(page.getByTestId('card-home-continue-0')).toBeVisible();
    await expect(page.getByTestId('menu-settings')).toBeVisible();
  });

  test('P3. a kids profile: no adult groups even when shown, no source buttons, its own searches; removed with its data', async ({
    page,
  }) => {
    // A first run: Home would offer Get started.
    await openApp(page, '/');
    const kidId = 'p-kid';
    await restartWith(
      page,
      () =>
        putKv(page, 'app:profiles', {
          list: [
            { id: 'main', name: '', color: 0 },
            { id: kidId, name: 'Anna', color: 2, kids: true },
          ],
          current: kidId,
        }),
      false,
    );
    await page.getByTestId(`profile-${kidId}`).click();
    await expect(page.getByTestId('home-play')).toBeVisible();
    // No source on the device: a kids profile is not offered to add one (TV's button).
    await openSection(page, 'tv');
    await expect(page.getByTestId('screen-tv')).toBeVisible();
    await expect(page.getByTestId('live-add')).toHaveCount(0);
    await shot(page, 'P3-kids-live-empty');
    // A search of the kids profile (everything, from any page).
    await openSection(page, 'search');
    await expect(page.getByTestId('search-scope')).toHaveCount(0);
    // Kept once it found something (a title of the mock's catalog).
    const found = await aMovieName();
    await page.getByTestId('search-input').fill(found);
    await expect(page.getByTestId('card-search-row-top-0')).toBeVisible();
    await page.getByTestId('search-input').press('Enter');
    await page.getByTestId('search-input').fill('');
    await expect(page.getByTestId('search-recent')).toContainText(found);

    // Me: its own recent searches; a panel with adult groups, adult content shown.
    await openSettings(page);
    await page.getByTestId('settings-profile-switch').click();
    await page.getByTestId('profile-main').click();
    await expect(page.getByTestId('home-play')).toBeVisible();
    await openSection(page, 'search');
    await expect(page.getByTestId('search-input')).toBeVisible();
    await expect(page.getByTestId('search-recent')).toHaveCount(0);
    await addPanel(page, 'click', 'adult=1');
    await page.getByTestId('settings-tab-adult').click();
    await page.getByTestId('settings-adult').click();
    await expect(page.getByTestId('settings-adult')).toHaveAttribute('aria-checked', 'true');
    await openSection(page, 'tv');
    await expect(page.getByTestId('tv-drawer')).toContainText('XXX Adulti', { timeout: 30_000 });

    // Anna: the same device and setting, no adult group.
    await openSettings(page);
    await page.getByTestId('settings-tab-profiles').click();
    await page.getByTestId('settings-profile-switch').click();
    await page.getByTestId(`profile-${kidId}`).click();
    await expect(page.getByTestId('home-play')).toBeVisible();
    await openSection(page, 'tv');
    await expect(page.getByTestId('tv-drawer')).toContainText('Sport', { timeout: 30_000 });
    await expect(page.getByTestId('tv-drawer')).not.toContainText('XXX Adulti');
    await expect(page.getByTestId('tv-drawer')).not.toContainText('Adult 18+');
    await shot(page, 'P3-kids-live');

    // Back to Me, Anna is removed with her data.
    await openSettings(page);
    await page.getByTestId('settings-profile-switch').click();
    await page.getByTestId('profile-main').click();
    await expect(page.getByTestId('home-play')).toBeVisible();
    expect(await getKv(page, `app:search:recent:${kidId}`)).toEqual([found]);
    await openSettings(page);
    await page.getByTestId('settings-tab-profiles').click();
    await page.getByTestId(`settings-profile-${kidId}`).click();
    await page.getByTestId('settings-profile-remove').click();
    await page.getByTestId('profile-remove-confirm').click();
    await expect(page.getByTestId(`settings-profile-${kidId}`)).toHaveCount(0);
    await expect.poll(() => getKv(page, `app:search:recent:${kidId}`)).toBeUndefined();
    expect(await getKv(page, `app:user:${kidId}`)).toBeUndefined();
    await page.reload();
    await expect(page.getByTestId('home-play')).toBeVisible();
    await expect(page.getByTestId('profile-picker')).toHaveCount(0);
  });
});

test.describe('phone', () => {
  test.use(PHONE);

  test('P2. @phone a profile with a PIN opens only with it; its page asks it too', async ({ page }) => {
    await openApp(page);
    await restartWith(
      page,
      () =>
        putKv(page, 'app:profiles', {
          list: [
            { id: 'main', name: '', color: 0 },
            // An avatar of before (an emoji): one of today's now, without a prompt.
            { id: 'p-luca', name: 'Luca', color: 4, pin: '2468', avatar: '🐼' },
          ],
          current: 'main',
        }),
      false,
    );
    await expect(page.getByTestId('profile-picker')).toBeVisible();
    await shot(page, 'P2-picker-phone');
    await page.getByTestId('profile-p-luca').click();
    await expect(page.getByTestId('pin-dialog')).toContainText('Luca’s PIN');
    await page.getByTestId('pin-input').fill('1111');
    await page.getByTestId('pin-ok').click();
    await expect(page.getByTestId('pin-dialog')).toContainText('Wrong PIN');
    await shot(page, 'P2-pin-wrong');
    await page.getByTestId('pin-cancel').click();
    await expect(page.getByTestId('profile-picker')).toBeVisible();
    await page.getByTestId('profile-p-luca').click();
    await page.getByTestId('pin-input').fill('2468');
    await page.getByTestId('pin-ok').click();
    await expect(page.getByTestId('profile-picker')).toHaveCount(0);
    await expect(page.getByTestId('home-play')).toBeVisible();

    // Started again on Luca (the profile used last): its PIN is asked again.
    await page.reload();
    await expect(page.getByTestId('profile-picker')).toBeVisible();
    await page.getByTestId('profile-p-luca').click();
    await expect(page.getByTestId('pin-dialog')).toContainText('Luca’s PIN');
    await page.getByTestId('pin-input').fill('2468');
    await page.getByTestId('pin-ok').click();
    await expect(page.getByTestId('home-play')).toBeVisible();

    // From Luca, Me's page opens at once (no PIN); Luca's own page too (in use).
    await openSettings(page);
    await page.getByTestId('settings-go-profiles').click();
    await expect(page.getByTestId('settings-profile-p-luca')).toContainText('In use');
    await shot(page, 'P2-settings-profiles-phone');
    await page.getByTestId('settings-profile-main').click();
    await expect(page.getByTestId('settings-profile-page')).toBeVisible();
    await expect(page.getByTestId('settings-profile-remove')).toBeVisible();
    await page.getByTestId('settings-profile-avatar').click();
    await expect(page.getByTestId('profile-avatar-dialog')).toBeVisible();
    await shot(page, 'P2-avatar-phone');
    await page.getByTestId('profile-avatar-dialog-cancel').click();
    await page.getByTestId('header-back').click();

    // Switch profile, then ✕ (a phone has no Back key): Luca stays.
    await page.getByTestId('settings-profile-switch').click();
    await expect(page.getByTestId('profile-picker')).toBeVisible();
    await shot(page, 'P2-switch-phone');
    await page.getByTestId('profiles-close').click();
    await expect(page.getByTestId('profile-picker')).toHaveCount(0);
    await expect(page.getByTestId('settings-profile-p-luca')).toContainText('In use');

    // Back to Me: Luca's page now asks for Luca's PIN; Cancel stays on the list.
    await page.getByTestId('settings-profile-switch').click();
    await page.getByTestId('profile-main').click();
    await expect(page.getByTestId('home-play')).toBeVisible();
    await openSettings(page);
    await page.getByTestId('settings-go-profiles').click();
    await page.getByTestId('settings-profile-p-luca').click();
    await expect(page.getByTestId('pin-dialog')).toContainText('Luca’s PIN');
    await page.getByTestId('pin-cancel').click();
    await expect(page.getByTestId('settings-profile-p-luca')).toBeVisible();
    await expect(page.getByTestId('settings-profile-page')).toHaveCount(0);
  });
});

// The edit dialog's card is narrower than a page: its six tiles a row shrink to fit, with no sideways scroll.
for (const [w, h] of [
  [375, 667],
  [390, 844],
] as const)
  test.describe(`phone ${w}×${h}`, () => {
    test.use({ ...PHONE, viewport: { width: w, height: h } });

    test(`P4. @phone the avatar dialog holds six tiles a row (${w}×${h})`, async ({ page }) => {
      await openApp(page);
      await openSettings(page);
      await page.getByTestId('settings-go-profiles').click();
      await page.getByTestId('settings-profile-main').click();
      await page.getByTestId('settings-profile-avatar').click();
      await expect(page.getByTestId('profile-avatar-dialog')).toBeVisible();
      const tiles = page.getByTestId('profile-avatars').locator('[data-testid^="profile-avatar-"]');
      expect(await tiles.count()).toBeGreaterThanOrEqual(20);
      // The tiles take their width once the dialog's is known, a frame after it opens.
      await expect(async () => {
        const rows = (await page.getByTestId('profile-avatar-dialog').getByTestId('profile-avatars').boundingBox())!;
        for (const b of await tiles.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().right)))
          expect(b).toBeLessThanOrEqual(rows.x + rows.width + 0.5);
      }).toPass({ timeout: 5000 });
      await shot(page, `P4-avatar-dialog-${w}`);
    });
  });
