// The shared core as a user meets it: theme families, modes and Pure black (by remote and by touch, Auto following
// the device), media surfaces that stay dark, the
// motion limits (≤ 300 ms, reduced motion, Animations off), row skeletons in the cards' exact places, the page an
// edge-swipe device keeps below, and the screenshots of every theme at both sizes.
import { expect, test, type Page } from '@playwright/test';
import {
  addPanel,
  expectVideoPlays,
  focusedTestId,
  openApp,
  openSection,
  press,
  resetStats,
  saveSettings,
  settle,
  shot,
  stats,
  THEME,
  themeSettings,
} from './helpers';

/** A few families in both modes (and Navy on black): the screenshots looked at. */
const THEMES = [
  'navy',
  'navy-light',
  'navy-dark-oled',
  'graphite',
  'graphite-light',
  'ember',
  'ember-light',
  'rose-light',
  'ocean',
] as const;
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;

const htmlBackground = (page: Page): Promise<string> =>
  page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
/** A swatch's aria-checked. */
const checkedOf = (page: Page, id: string): Promise<string | null> => page.getByTestId(id).getAttribute('aria-checked');
const themeColor = (page: Page): Promise<string | null> =>
  page.evaluate(() => document.querySelector('meta[name=theme-color]')!.getAttribute('content'));

/** Every animation now: finite ones with their length (duration + delay), and whether the infinite ones are pulses. */
const animations = (page: Page) =>
  page.evaluate(() =>
    document.getAnimations().map((a) => {
      const t = a.effect!.getComputedTiming();
      const kf = (a.effect as KeyframeEffect).getKeyframes();
      return {
        total: Number(t.duration) + Number(t.delay ?? 0),
        infinite: t.iterations === Infinity,
        // The pulse is the only infinite one: it only changes opacity, to 0.55.
        pulse: kf.some((k) => k.opacity === '0.55'),
        transform: kf.some((k) => !!k.transform && k.transform !== 'none'),
        transition: a instanceof CSSTransition,
      };
    }),
  );
/** No animation lasts more than 300 ms; the only endless one is the skeleton pulse. */
async function within300(page: Page, when: string): Promise<void> {
  for (const a of await animations(page)) {
    if (a.infinite) expect(a.pulse, `${when}: an endless animation that is not the pulse`).toBe(true);
    else expect(a.total, `${when}: an animation longer than 300 ms`).toBeLessThanOrEqual(300);
  }
}

/** The kv value the app saved under 'app:settings'. */
const savedTheme = (page: Page): Promise<string | undefined> =>
  page.evaluate(
    () =>
      new Promise<string | undefined>((ok) => {
        const r = indexedDB.open('monktv');
        r.onsuccess = () => {
          const g = r.result.transaction('kv').objectStore('kv').get('app:settings');
          g.onsuccess = () => {
            const s = g.result ? (JSON.parse(g.result as string) as { theme?: string; mode?: string }) : undefined;
            ok(s ? `${s.theme}-${s.mode}` : undefined);
          };
        };
      }),
  );

/** Drops the catalog's kept first pages (kv 'catalog'), so the next start is a cold one. */
const forgetCatalog = (page: Page): Promise<void> =>
  page.evaluate(
    () =>
      new Promise<void>((done) => {
        const open = indexedDB.open('monktv');
        open.onsuccess = () => {
          const tx = open.result.transaction('kv', 'readwrite');
          tx.objectStore('kv').delete('catalog');
          tx.oncomplete = () => {
            open.result.close();
            done();
          };
        };
      }),
  );

/** Delays the catalog's first trending page, so Home shows its skeleton first. */
async function slowTrending(page: Page, ms: number): Promise<void> {
  await page.context().route(/\/3\/trending\//, async (r) => {
    await new Promise((f) => setTimeout(f, ms));
    await r.fallback();
  });
}

const rect = (page: Page, sel: string) =>
  page
    .locator(sel)
    .first()
    .evaluate((e) => {
      const r = e.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    });

/** The skeleton box of a row's first card stands exactly where the card shows (±1 px). */
async function skeletonMatchesCards(page: Page, name: string): Promise<void> {
  await forgetCatalog(page);
  await slowTrending(page, 2500);
  await page.reload();
  const skel = page.locator('[data-testid="skeleton-row-trending"] > div').first();
  await expect(skel).toBeVisible();
  await shot(page, `shared-cold-home-${name}`);
  const before = await rect(page, '[data-testid="skeleton-row-trending"] > div');
  await expect(page.getByTestId('card-home-trending-0')).toBeVisible({ timeout: 20_000 });
  await settle(page);
  const after = await rect(page, '[data-testid="card-home-trending-0"]');
  for (const k of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(after[k] - before[k]), k).toBeLessThanOrEqual(1);
}

test.describe('TV', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('T1. themes by remote: a family, a mode and Pure black; the whole app turns at once, the ring stays, it is kept; no stream', async ({
    page,
  }) => {
    test.skip(!!THEME && THEME !== 'navy', 'it starts from the default theme and walks the others itself');
    await openApp(page);
    await resetStats();
    await openSection(page, 'settings');
    await expect(page.getByTestId('settings-root')).toBeVisible();
    await page.waitForTimeout(400);
    // Sources, Home, Playback, Languages, Appearance.
    await press(page, 'ArrowDown', 4, 400);
    expect(await focusedTestId(page)).toBe('settings-tab-appearance');
    await expect(page.getByTestId('settings-appearance')).toBeVisible();
    await press(page, 'ArrowRight', 1, 300);
    expect(await focusedTestId(page)).toBe('settings-theme-navy');
    expect(await htmlBackground(page)).toBe('rgb(10, 16, 32)');
    // Down to the mode: Auto, Dark, Light side by side, entered on the chosen one.
    await press(page, 'ArrowDown', 1, 300);
    expect(await focusedTestId(page)).toBe('settings-mode-dark');
    for (let i = 0; i < 3 && (await focusedTestId(page)) !== 'settings-mode-light'; i++)
      await press(page, 'ArrowRight');
    await press(page, 'Enter', 1, 600);
    expect(await htmlBackground(page)).toBe('rgb(243, 245, 249)');
    expect(await themeColor(page)).toBe('#F3F5F9');
    await expect.poll(() => focusedTestId(page)).toBe('settings-mode-light');
    // Pure black is a switch of the dark mode: not offered in Light.
    await expect(page.getByTestId('settings-oled')).toHaveCount(0);
    await shot(page, 'shared-T1-tv-light');
    // Home's cards sit on Light's stone.
    await openSection(page, 'home');
    await expect(page.getByTestId('card-home-trending-0')).toBeVisible();
    const stone = await page
      .getByTestId('card-home-trending-0')
      .evaluate((card) =>
        Array.from(card.querySelectorAll('div')).some(
          (d) => getComputedStyle(d).backgroundColor === 'rgb(233, 236, 242)',
        ),
      );
    expect(stone).toBe(true);
    // Kept: a reload draws Light.
    await page.reload();
    await expect(page.getByTestId('home-play')).toBeVisible();
    expect(await htmlBackground(page)).toBe('rgb(243, 245, 249)');
    expect(await savedTheme(page)).toBe('navy-light');
    // Graphite, the next family: its light page, its own accent (violet) and square buttons.
    await openSection(page, 'settings');
    await page.waitForTimeout(400);
    await press(page, 'ArrowDown', 4, 400);
    await press(page, 'ArrowRight', 2, 300);
    expect(await focusedTestId(page)).toBe('settings-theme-graphite');
    await press(page, 'Enter', 1, 600);
    expect(await htmlBackground(page)).toBe('rgb(245, 245, 246)');
    await expect.poll(() => focusedTestId(page)).toBe('settings-theme-graphite');
    expect(await checkedOf(page, 'settings-accent-violet')).toBe('true');
    await shot(page, 'shared-T1-tv-graphite-light');
    // Dark, then Pure black: the remote enters the mode on the chosen one.
    await press(page, 'ArrowDown', 1, 300);
    expect(await focusedTestId(page)).toBe('settings-mode-light');
    for (let i = 0; i < 3 && (await focusedTestId(page)) !== 'settings-mode-dark'; i++) await press(page, 'ArrowLeft');
    await press(page, 'Enter', 1, 600);
    expect(await htmlBackground(page)).toBe('rgb(16, 17, 19)');
    await press(page, 'ArrowDown', 1, 300);
    expect(await focusedTestId(page)).toBe('settings-oled');
    await press(page, 'Enter', 1, 600);
    expect(await htmlBackground(page)).toBe('rgb(0, 0, 0)');
    await expect.poll(() => focusedTestId(page)).toBe('settings-oled');
    await press(page, 'Enter', 1, 600);
    // Back to Navy.
    await press(page, 'ArrowUp', 2, 300);
    for (let i = 0; i < 8 && (await focusedTestId(page)) !== 'settings-theme-navy'; i++) await press(page, 'ArrowLeft');
    await press(page, 'Enter', 1, 600);
    expect(await htmlBackground(page)).toBe('rgb(10, 16, 32)');
    expect((await stats()).streamOpens).toBe(0);
  });

  test('T4. every transition is 300 ms or less: push, pop, a section, a sheet, a cold Home', async ({ page }) => {
    await openApp(page);
    await within300(page, 'Home');
    await press(page, 'ArrowRight');
    await press(page, 'Enter', 1, 0);
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await within300(page, 'push');
    await page.waitForTimeout(500);
    await press(page, 'Escape', 1, 0);
    await expect(page.getByTestId('screen-home')).toBeVisible();
    await within300(page, 'pop');
    await openSection(page, 'movies');
    await within300(page, 'section');
    await openSection(page, 'settings');
    await page.waitForTimeout(400);
    await press(page, 'ArrowDown', 3, 400);
    await press(page, 'ArrowRight', 1, 300);
    await press(page, 'ArrowDown', 3, 250);
    await press(page, 'Enter', 1, 0);
    await expect(page.getByTestId('settings-choice')).toBeVisible();
    await within300(page, 'sheet');
    await forgetCatalog(page);
    await slowTrending(page, 1500);
    await page.reload();
    await expect(page.locator('[data-testid="skeleton-row-trending"]')).toBeVisible();
    await within300(page, 'cold Home');
    // The skeleton pulses (one animation per row).
    expect((await animations(page)).filter((a) => a.infinite).length).toBeGreaterThan(0);
  });

  test('T8. a row skeleton has its cards exact geometry', async ({ page }) => {
    await openApp(page);
    await skeletonMatchesCards(page, 'tv');
  });
});

test.describe('phone', () => {
  test.use(PHONE);

  test('T2. @phone themes by touch: the page stays open, the app turns at once; Auto follows the device', async ({
    page,
  }) => {
    await openApp(page);
    await page.getByTestId('menu-settings').click();
    await page.getByTestId('settings-go-appearance').click();
    await expect(page.getByTestId('settings-appearance')).toBeVisible();
    await page.getByTestId('settings-mode-light').click();
    await expect.poll(() => htmlBackground(page)).toBe('rgb(243, 245, 249)');
    await expect(page.getByTestId('settings-appearance')).toBeVisible();
    await shot(page, 'shared-T2-phone-light');
    await page.getByTestId('settings-theme-ember').click();
    await expect.poll(() => htmlBackground(page)).toBe('rgb(250, 245, 240)');
    await expect(page.getByTestId('settings-accent-orange')).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('settings-mode-dark').click();
    await expect.poll(() => htmlBackground(page)).toBe('rgb(21, 14, 12)');
    await page.getByTestId('settings-oled').click();
    await expect.poll(() => htmlBackground(page)).toBe('rgb(0, 0, 0)');
    await page.getByTestId('settings-oled').click();
    // Auto: the device's appearance, now and when it changes.
    await page.emulateMedia({ colorScheme: 'light' });
    await page.getByTestId('settings-mode-auto').click();
    await expect.poll(() => htmlBackground(page)).toBe('rgb(250, 245, 240)');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(() => htmlBackground(page)).toBe('rgb(21, 14, 12)');
    await page.getByTestId('settings-theme-navy').click();
    await page.getByTestId('settings-mode-dark').click();
    await expect.poll(() => htmlBackground(page)).toBe('rgb(10, 16, 32)');
  });

  test('T3. @phone Light keeps media dark: a playing preview, and the title page draws names, not white logos', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await saveSettings(page, themeSettings('navy-light'));
    await expect(page.getByTestId('home-play')).toBeVisible();
    const logos: string[] = [];
    page.on('request', (r) => {
      if (/\.png($|\?)|\/logo\//.test(r.url()) && /image\.tmdb\.org|metahub/.test(r.url())) logos.push(r.url());
    });
    await page.getByTestId('home-info').click();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await page.waitForTimeout(800);
    expect(logos).toEqual([]);
    await page.getByTestId('menu-tv').click();
    await page.getByTestId('tv-tile-all').click();
    await expect(page.getByTestId('live-row-0')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('live-row-0').click();
    await expectVideoPlays(page);
    const name = await page.getByTestId('tv-mini').evaluate((box) => {
      const texts = Array.from(box.querySelectorAll('div')).filter(
        (d) => d.childElementCount === 0 && (d.textContent ?? '').trim().length > 2,
      );
      return texts.map((d) => getComputedStyle(d).color);
    });
    expect(name).toContain('rgb(241, 244, 249)');
    await shot(page, 'shared-T3-light-preview');
  });

  test('T5. @phone reduced motion: a push fades without moving; no pulse', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openApp(page);
    await page.getByTestId('home-info').click();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    const now = await animations(page);
    expect(now.some((a) => a.transform)).toBe(false);
    await forgetCatalog(page);
    await slowTrending(page, 1500);
    await page.reload();
    await expect(page.locator('[data-testid="skeleton-row-trending"]')).toBeVisible();
    expect((await animations(page)).some((a) => a.infinite)).toBe(false);
  });

  test('T6. @phone Animations off: nothing animates', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('menu-settings').click();
    await page.getByTestId('settings-go-appearance').click();
    await page.getByTestId('settings-motion').click();
    await expect(page.getByTestId('settings-motion')).toHaveAttribute('aria-checked', 'false');
    await page.getByTestId('menu-home').click();
    await expect(page.getByTestId('home-play')).toBeVisible();
    await page.getByTestId('home-info').click();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    expect(await animations(page)).toEqual([]);
    const lift = await page.getByTestId('title-play').evaluate((e) => getComputedStyle(e).transitionDuration);
    expect(lift).toBe('0s');
  });

  test('T8. @phone a row skeleton has its cards exact geometry', async ({ page }) => {
    await openApp(page);
    await skeletonMatchesCards(page, 'phone');
  });

  test("b'. @phone an edge-swipe device keeps the page below: Back shows Home at once, where it was", async ({
    page,
  }) => {
    await openApp(page, '/?look=apple');
    await expect(page.getByTestId('row-top10-movie')).toBeVisible();
    const scroller = page
      .getByTestId('screen-home')
      .locator('div')
      .filter({ has: page.getByTestId('row-trending') });
    const top = await page.getByTestId('screen-home').evaluate((home) => {
      const el = Array.from(home.querySelectorAll<HTMLElement>('div')).find(
        (d) => d.scrollHeight > d.clientHeight + 10 && /auto|scroll/.test(getComputedStyle(d).overflowY),
      )!;
      el.scrollTop = 600;
      return el.scrollTop;
    });
    expect(top).toBeGreaterThan(0);
    expect(await scroller.count()).toBeGreaterThan(0);
    // Marks Home's node: the same node after Back proves the page was kept, not made again.
    await page.getByTestId('screen-home').evaluate((e) => ((e as unknown as { kept: boolean }).kept = true));
    await page.waitForTimeout(400);
    const asked: string[] = [];
    page.on('request', (r) => {
      if (/api\.themoviedb\.org\/3\/(trending|movie\/popular|tv\/popular|discover)/.test(r.url())) asked.push(r.url());
    });
    await page.locator('[data-testid^="card-home-"]').nth(6).click();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await page.waitForTimeout(500);
    await page.getByTestId('header-back').click();
    await expect(page.getByTestId('screen-home')).toBeVisible();
    await expect(page.getByTestId('screen-title')).toHaveCount(0);
    const back = await page.getByTestId('screen-home').evaluate((home) => {
      const el = Array.from(home.querySelectorAll<HTMLElement>('div')).find(
        (d) => d.scrollHeight > d.clientHeight + 10 && /auto|scroll/.test(getComputedStyle(d).overflowY),
      )!;
      return el.scrollTop;
    });
    expect(await page.getByTestId('screen-home').evaluate((e) => (e as unknown as { kept?: boolean }).kept)).toBe(true);
    // Where it was: Home may bring the tapped card's row fully into view, never back to the top.
    expect(Math.abs(back - top)).toBeLessThan(120);
    expect(asked).toEqual([]);
  });
});

/** Home, a title page, Live with a preview and Settings › Appearance in a few families and modes, at one size. */
async function themeShots(page: Page, size: 'tv' | 'phone'): Promise<void> {
  await openApp(page);
  await addPanel(page);
  for (const theme of THEMES) {
    await saveSettings(page, themeSettings(theme));
    await expect(page.getByTestId('home-play')).toBeVisible();
    await expect(page.getByTestId('card-home-trending-0')).toBeVisible();
    await page.waitForTimeout(800);
    await shot(page, `shared-home-${size}-${theme}`);
    await page.getByTestId('home-info').click();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await page.waitForTimeout(800);
    await shot(page, `shared-title-${size}-${theme}`);
    await page.getByTestId('menu-tv').click();
    if (size === 'phone') await page.getByTestId('tv-tile-all').click();
    await expect(page.getByTestId(size === 'phone' ? 'live-row-0' : 'tv-ch-0')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId(size === 'phone' ? 'live-row-0' : 'tv-ch-0').click();
    await expectVideoPlays(page, 1);
    await shot(page, `shared-live-${size}-${theme}`);
    await page.getByTestId('menu-settings').click();
    if (size === 'phone') await page.getByTestId('settings-go-appearance').click();
    else await page.getByTestId('settings-tab-appearance').click();
    await expect(page.getByTestId('settings-appearance')).toBeVisible();
    await page.waitForTimeout(400);
    await shot(page, `shared-appearance-${size}-${theme}`);
  }
  await saveSettings(page, themeSettings('navy'));
  expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
}

test.describe('screens in every theme', () => {
  test('TV 1920×1080', async ({ page }) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await themeShots(page, 'tv');
  });

  test.describe('phone', () => {
    test.use(PHONE);
    test('@phone 390×844, and the phone chrome of iOS 26 and Android', async ({ page }) => {
      test.setTimeout(300_000);
      await themeShots(page, 'phone');
      for (const look of ['apple-glass', 'material']) {
        await openApp(page, `/?look=${look}`);
        await expect(page.getByTestId('card-home-trending-0')).toBeVisible();
        await page.waitForTimeout(800);
        await shot(page, `shared-look-${look}-home`);
      }
    });
  });
});
