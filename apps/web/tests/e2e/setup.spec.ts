// The first run: three questions, then in. A new device opens on it (no "Who's watching?"), and every profile added
// later (from the picker or Settings › Profiles) answers the same: Name, Avatar, List (a first source, or Later), the
// monk's ensō drawn by thirds above them. It resumes where it was left; Back steps back, and on an added profile's Name
// it cancels the profile. A source added there is the profile's own or every profile's; another profile never sees a
// personal one. By keys on a wide screen, by taps on a phone.
import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import {
  SEEN_HINTS,
  addSource,
  focusedTestId,
  getKv,
  offline,
  openApp,
  openSettings,
  openSources,
  panelLink,
  press,
  putKv,
  quiet,
  restartWith,
  shot,
  themeSettings,
  waitSynced,
} from './helpers';

type Stored = {
  list: { id: string; name: string; avatar?: string; setup?: string; kids?: boolean }[];
  current: string;
};
const profilesKv = (page: Page) => getKv<Stored>(page, 'app:profiles');

/** From now on, whether an element with test id `id` ever shows (a hand-off lasts half a second). */
async function watchFor(page: Page, id: string): Promise<() => Promise<boolean>> {
  await page.evaluate((id) => {
    const w = window as unknown as Record<string, boolean>;
    const look = (): void => {
      if (document.querySelector(`[data-testid="${id}"]`)) w[`seen:${id}`] = true;
    };
    look();
    new MutationObserver(look).observe(document, { subtree: true, childList: true });
  }, id);
  return () => page.evaluate((id) => !!(window as unknown as Record<string, boolean>)[`seen:${id}`], id);
}

/** From now on, whether the monk shown now draws his ring: the same node (not one mounted anew, which shows the new
 *  third at once) starts an animation. */
async function watchSweep(page: Page): Promise<() => Promise<{ same: boolean; drawn: number }>> {
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="setup-mark"]') as HTMLElement & { seen?: number };
    el.seen = 0;
    el.addEventListener('animationstart', () => (el.seen! += 1));
  });
  return () =>
    page.evaluate(() => {
      const el = document.querySelector('[data-testid="setup-mark"]') as (HTMLElement & { seen?: number }) | null;
      return { same: el?.seen !== undefined, drawn: el?.seen ?? 0 };
    });
}

/** How many lines the step's question takes (one on wide screens: no word left alone on a second line). */
const questionLines = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const el = document.querySelector('[data-testid^="setup-step-"] [role="heading"]') as HTMLElement;
    return Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight));
  });

/** Down (or Up) until the focus is on `id`, as a remote would. */
async function keysTo(page: Page, id: string, key = 'ArrowDown', most = 8): Promise<void> {
  for (let i = 0; i < most && (await focusedTestId(page)) !== id; i++) await press(page, key);
  expect(await focusedTestId(page)).toBe(id);
}

test.describe('first run', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('G1. keys: a new device answers Name, Avatar and a personal source, then is in Home', async ({ page }) => {
    await openApp(page, '/', { setup: true });
    // No picker and no menu: the first question at once, the monk's ring a third drawn.
    await expect(page.getByTestId('profile-picker')).toHaveCount(0);
    await expect(page.getByTestId('menu-home')).toHaveCount(0);
    await expect(page.getByTestId('setup-step-name')).toContainText('What should I call you?');
    await expect(page.getByTestId('mark-drawn-1')).toBeVisible();
    expect(await questionLines(page)).toBe(1);
    await quiet(page);
    await shot(page, 'G1-name');
    // The field has the keyboard's focus: the name types at once; Return is Done and Continue takes the focus.
    await page.keyboard.type('Marco', { delay: 40 });
    await press(page, 'Enter');
    await expect.poll(() => focusedTestId(page)).toBe('setup-next');
    await shot(page, 'G1-name-typed');
    const sweep = await watchSweep(page);
    await press(page, 'Enter', 1, 400);

    // Avatar: two thirds, drawn by the monk who stays (not cut in); the remote starts on the picture shown (the first
    // profile's: the cat).
    await expect(page.getByTestId('setup-step-avatar')).toBeVisible();
    await expect(page.getByTestId('mark-drawn-2')).toBeVisible();
    expect((await sweep()).same).toBe(true);
    expect((await sweep()).drawn).toBeGreaterThan(0);
    expect(await questionLines(page)).toBe(1);
    await expect.poll(() => focusedTestId(page)).toBe('profile-avatar-cat');
    await press(page, 'ArrowRight', 2);
    await expect.poll(() => focusedTestId(page)).toBe('profile-avatar-rabbit');
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('profile-avatar-rabbit').getByTestId('avatar-chosen')).toBeVisible();
    await expect(page.getByTestId('profile-avatar-cat').getByTestId('avatar-chosen')).toHaveCount(0);
    await expect.poll(async () => (await profilesKv(page))?.list[0]?.avatar).toBe('rabbit');
    await shot(page, 'G1-avatar');
    await keysTo(page, 'setup-next');
    await press(page, 'Enter', 1, 400);

    // List: the ring whole, still no Play; the chooser as Settings has it, from Paste any link.
    await expect(page.getByTestId('setup-step-list')).toContainText('Add your first source');
    await expect(page.getByTestId('mark-drawn-3')).toBeVisible();
    await expect(page.getByTestId('setup-next')).toContainText('Later');
    expect(await questionLines(page)).toBe(1);
    await expect.poll(() => focusedTestId(page)).toBe('add-kind-link');
    await shot(page, 'G1-list');
    // The chooser and Later are taller than 1080 with the TV safe area: only the answer's column scrolls to Later, the
    // monk and the question stand still (the hand-off starts where he is).
    const still = async () => (await page.getByTestId('setup-mark').boundingBox())!.y;
    const was = await still();
    await keysTo(page, 'setup-next');
    expect(await still()).toBe(was);
    const later = (await page.getByTestId('setup-next').boundingBox())!;
    expect(later.y + later.height).toBeLessThanOrEqual(1080 - 54);
    await keysTo(page, 'add-kind-link', 'ArrowUp');
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('settings-form')).toBeVisible();
    // One profile: nobody else to keep it from.
    await expect(page.getByTestId('add-scope')).toHaveCount(0);
    await page.getByTestId('add-url').fill(panelLink());
    const handoff = await watchFor(page, 'setup-handoff');
    await page.getByTestId('add-go').click();

    // A source added: straight into Home, its toast over it (the sync goes on there); over Home the monk wakes, his
    // Play stamped, and the page fades: then nothing of it is left.
    await expect(page.getByTestId('home-play')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('setup-step-list')).toHaveCount(0);
    await expect.poll(handoff).toBe(true);
    await expect(page.getByTestId('setup-handoff')).toHaveCount(0);
    await expect(page.getByText(/Added/).first()).toBeVisible();
    await shot(page, 'G1-home', false);
    const saved = (await profilesKv(page))!;
    expect(saved.list).toHaveLength(1);
    expect(saved.list[0]).toMatchObject({ id: 'main', name: 'Marco', avatar: 'rabbit' });
    expect(saved.list[0]!.setup).toBeUndefined();
    const sources = (await getKv<{ owner?: string }[]>(page, 'app:sources'))!;
    expect(sources.map((e) => e.owner)).toEqual([undefined]);
  });

  test('G3. a first run cut short resumes at its step; a kids profile left at List goes to Home', async ({ page }) => {
    await offline(page);
    await page.goto('/icon.png');
    await putKv(page, 'app:profiles', {
      list: [{ id: 'main', name: 'Marco', color: 0, avatar: 'rabbit', setup: 'avatar' }],
      current: 'main',
    });
    await putKv(page, 'app:settings', SEEN_HINTS);
    await page.goto('/');
    await expect(page.getByTestId('setup-step-avatar')).toBeVisible();
    await expect(page.getByTestId('profile-avatar-rabbit').getByTestId('avatar-chosen')).toBeVisible();
    await expect(page.getByTestId('setup-picture')).toContainText('Marco');
    await page.getByTestId('setup-next').click();
    await expect(page.getByTestId('setup-step-list')).toBeVisible();
    await expect.poll(async () => (await profilesKv(page))?.list[0]?.setup).toBe('list');
    await page.reload();
    await expect(page.getByTestId('setup-step-list')).toBeVisible();
    // Back from List: Avatar, as it was.
    await press(page, 'Escape', 1, 300);
    await expect(page.getByTestId('setup-step-avatar')).toBeVisible();
    await expect(page.getByTestId('mark-drawn-2')).toBeVisible();

    // A kids profile has no List: one left there (made kids meanwhile) is done at once.
    await restartWith(
      page,
      () =>
        putKv(page, 'app:profiles', {
          list: [{ id: 'main', name: 'Kid', color: 0, kids: true, setup: 'list' }],
          current: 'main',
        }),
      false,
    );
    await expect(page.getByTestId('home-play')).toBeVisible();
    await expect(page.getByTestId('setup-step-list')).toHaveCount(0);
    await expect.poll(async () => (await profilesKv(page))?.list[0]?.setup).toBeUndefined();
  });

  test("G4. Add from the picker: Back on its Name drops it; it never sees another's personal source", async ({
    page,
  }) => {
    await openApp(page);
    // Marco's sources: one every profile sees, one his own.
    await addSource(page, panelLink());
    await waitSynced(page);
    const global = (await getKv<{ id: string; name: string }[]>(page, 'app:sources'))![0]!;
    await restartWith(
      page,
      async () => {
        await putKv(page, 'app:sources', [
          global,
          { ...global, id: `${global.id}-own`, name: 'Marco only', owner: 'main' },
        ]);
        await putKv(page, 'app:profiles', {
          list: [
            { id: 'main', name: 'Marco', color: 0 },
            { id: 'p-luca', name: 'Luca', color: 1 },
          ],
          current: 'main',
        });
      },
      false,
    );
    await expect(page.getByTestId('profile-picker')).toBeVisible();

    // Add, then Back on its Name: "Who's watching?" again, and the draft is gone.
    await page.getByTestId('profile-add').click();
    await expect(page.getByTestId('setup-step-name')).toContainText('Who’s joining?');
    await expect.poll(async () => (await profilesKv(page))?.list.length).toBe(3);
    await shot(page, 'G4-name-added');
    // Esc closes the field's typing first (it has the keyboard), then goes back.
    await press(page, 'Escape', 2, 400);
    await expect(page.getByTestId('profile-picker')).toBeVisible();
    await expect.poll(async () => (await profilesKv(page))?.list.length).toBe(2);
    expect((await profilesKv(page))!.current).toBe('main');

    // Add Anna; Back from Avatar keeps her name.
    await page.getByTestId('profile-add').click();
    await page.getByTestId('setup-name').fill('Anna');
    await page.getByTestId('setup-next').click();
    await expect(page.getByTestId('setup-step-avatar')).toBeVisible();
    await press(page, 'Escape', 1, 400);
    await expect(page.getByTestId('setup-name')).toHaveValue('Anna');
    await page.getByTestId('setup-next').click();
    await page.getByTestId('setup-next').click();
    // List: Marco's source for every profile is already here; his own is not.
    await expect(page.getByTestId('setup-step-list')).toContainText('Add one of your own');
    await expect(page.getByTestId('setup-help')).toContainText(`Already here: ${global.name}`);
    await expect(page.getByTestId('setup-help')).not.toContainText('Marco only');
    await shot(page, 'G4-list-shared');
    await expect(page.getByTestId('setup-next')).toContainText('Start watching');
    await page.getByTestId('setup-next').click();

    await expect(page.getByTestId('home-play')).toBeVisible();
    const saved = (await profilesKv(page))!;
    const anna = saved.list.find((p) => p.name === 'Anna')!;
    expect(saved.current).toBe(anna.id);
    expect(anna.setup).toBeUndefined();
    await openSources(page);
    await expect(page.getByTestId('src-0')).toBeVisible();
    await expect(page.getByTestId('src-1')).toHaveCount(0);
  });

  test('G5. Add from Settings › Profiles ends in the new profile; ✕ on its Name comes back to Add profile', async ({
    page,
  }) => {
    await openApp(page);
    await openSettings(page);
    await page.getByTestId('settings-tab-profiles').click();
    await page.getByTestId('settings-profile-add').click();
    await expect(page.getByTestId('setup-step-name')).toContainText('Who’s joining?');
    await page.getByTestId('setup-name').fill('Anna');
    await page.getByTestId('setup-next').click();
    await page.getByTestId('setup-next').click();
    await expect(page.getByTestId('setup-next')).toContainText('Later');
    await page.getByTestId('setup-next').click();
    await expect(page.getByTestId('home-play')).toBeVisible();
    const saved = (await profilesKv(page))!;
    const anna = saved.list.find((p) => p.name === 'Anna')!;
    expect(saved.current).toBe(anna.id);

    // Again, then ✕ on its Name: Settings › Profiles as it was, in Anna, the remote on Add profile.
    await openSettings(page);
    await page.getByTestId('settings-tab-profiles').click();
    await page.getByTestId('settings-profile-add').click();
    await expect(page.getByTestId('setup-step-name')).toBeVisible();
    await page.getByTestId('setup-back').click();
    await expect(page.getByTestId('settings-profiles')).toBeVisible();
    await expect(page.getByTestId('setup-step-name')).toHaveCount(0);
    await expect.poll(async () => (await profilesKv(page))?.list.length).toBe(2);
    expect((await profilesKv(page))!.current).toBe(anna.id);
    // The app puts the focus back on its next frame; a key before that counts as the user moving first.
    await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
    // A key shows the focus: on Add profile, the pane's last line (Down goes nowhere).
    await press(page, 'ArrowDown');
    await expect.poll(() => focusedTestId(page)).toBe('settings-profile-add');
  });
});

test.describe('first run, Animations off', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('G6. every third still drawn; no hand-off, Home at once', async ({ page }) => {
    await offline(page);
    await page.goto('/icon.png');
    await putKv(page, 'app:profiles', {
      list: [{ id: 'main', name: '', color: 0, avatar: 'cat', setup: 'name' }],
      current: 'main',
    });
    await putKv(page, 'app:settings', { ...SEEN_HINTS, motion: false });
    await page.goto('/');
    await expect(page.getByTestId('mark-drawn-1')).toBeVisible();
    await shot(page, 'G6-name-still');
    await page.getByTestId('setup-name').fill('Marco');
    await page.getByTestId('setup-next').click();
    await expect(page.getByTestId('mark-drawn-2')).toBeVisible();
    await shot(page, 'G6-avatar-still');
    await page.getByTestId('setup-next').click();
    await expect(page.getByTestId('mark-drawn-3')).toBeVisible();
    await shot(page, 'G6-list-still');
    const handoff = await watchFor(page, 'setup-handoff');
    await page.getByTestId('setup-next').click();
    await expect(page.getByTestId('home-play')).toBeVisible();
    expect(await handoff()).toBe(false);
  });
});

/** The top of a first-run step on a phone: the header row (‹ or empty) and the monk apart and in view. */
async function cleanTop(page: Page, back: boolean): Promise<void> {
  const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
  const mark = await box('setup-mark');
  expect(mark.y).toBeGreaterThanOrEqual(0);
  await expect(page.getByTestId('setup-steps')).toHaveCount(0);
  if (!back) {
    await expect(page.getByTestId('setup-back')).toHaveCount(0);
    return;
  }
  const b = await box('setup-back');
  expect(b.y).toBeGreaterThanOrEqual(0);
  // The monk under the ‹, clear of what iOS's glass can spill past its box.
  expect(mark.y - (b.y + b.height)).toBeGreaterThanOrEqual(6);
}

// Small, mid and large iPhones, Day and Night.
for (const [w, h] of [
  [375, 667],
  [390, 844],
  [430, 932],
] as const)
  for (const look of ['warm-day', 'warm-night'] as const)
    test.describe(`phone ${w}×${h} ${look}`, () => {
      test.use({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });

      test(`G2. @phone the three questions by taps (${w}×${h} ${look})`, async ({ page }) => {
        await offline(page);
        await page.goto('/icon.png');
        // A new device's profile, in the look under test.
        await putKv(page, 'app:profiles', {
          list: [{ id: 'main', name: '', color: 0, avatar: 'cat', setup: 'name' }],
          current: 'main',
        });
        await putKv(page, 'app:settings', { ...SEEN_HINTS, ...themeSettings(look) });
        await page.goto('/');
        await expect(page.getByTestId('setup-step-name')).toBeVisible();
        await quiet(page);
        await cleanTop(page, false);
        // Continue in the bar at the bottom, in view (on the keyboard when it shows).
        const next = (await page.getByTestId('setup-next').boundingBox())!;
        expect(next.y + next.height).toBeLessThanOrEqual(h);
        expect(next.width).toBeGreaterThan(w * 0.8);
        await shot(page, `G2-name-${w}x${h}-${look}`);
        // An empty name: One eye open and the line, not a move.
        await page.getByTestId('setup-next').tap();
        await expect(page.getByTestId('mark-one-eye-open')).toBeVisible();
        await expect(page.getByText('Type a name.')).toBeVisible();
        await expect(page.getByTestId('setup-step-name')).toBeVisible();
        await shot(page, `G2-name-empty-${w}x${h}-${look}`);
        await page.getByTestId('setup-name').fill('Marco');
        await expect(page.getByTestId('mark-drawn-1')).toBeVisible();
        await page.getByTestId('setup-next').tap();
        await expect(page.getByTestId('setup-step-avatar')).toBeVisible();
        await quiet(page);
        await cleanTop(page, true);
        // Six tiles a row with no sideways scroll.
        const bear = (await page.getByTestId('profile-avatar-bear').boundingBox())!;
        expect(bear.x + bear.width).toBeLessThanOrEqual(w);
        await shot(page, `G2-avatar-${w}x${h}-${look}`);
        await page.getByTestId('setup-next').tap();
        await expect(page.getByTestId('setup-step-list')).toBeVisible();
        await quiet(page);
        await cleanTop(page, true);
        await shot(page, `G2-list-${w}x${h}-${look}`);
        await expect(page.getByTestId('setup-next')).toContainText('Later');
        await page.getByTestId('setup-next').tap();
        await expect(page.getByTestId('home-play')).toBeVisible();
        expect((await profilesKv(page))!.list[0]).toMatchObject({ name: 'Marco' });
      });
    });
