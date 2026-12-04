// Navigation as a user meets it: the phone bar (five tabs and the round search apart, drawn per device: the dock on the
// web, Material 3 under ?look=material; an iPhone's holds four, Settings being Home's gear, and is the system's own on
// iOS 26.1+, which cannot be drawn here: ?look=apple-glass draws the dock iPhones use before it), each section opening
// at its root, the TV rail (Search on top, Settings at the bottom), global Search ("Search everything") and the search
// scoped to Movies or Series, by taps on a phone and by keys on a TV. Mocks only; nothing here opens a stream.
import { expect, test, type Page } from '@playwright/test';
import {
  addPanel,
  backToMenu,
  focusedTestId,
  mock,
  openApp,
  openSection,
  press,
  SECTIONS,
  settle,
  shot,
  stats,
} from './helpers';

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;
const TABS = ['home', 'movies', 'series', 'live', 'settings'] as const;

/** A word of the first trending title of a type in the mock catalog: it finds that title and few others. */
async function aWord(type: 'movie' | 'tv'): Promise<string> {
  const r = (await (
    await fetch(`${mock()}/tmdb/3/trending/${type}/week?api_key=tmdb-test-key&language=en-US`)
  ).json()) as { results: { title?: string; name?: string }[] };
  const name = r.results[0]!.title ?? r.results[0]!.name!;
  return name.split(/\s+/).sort((a, b) => b.length - a.length)[0]!;
}

/** The catalog searches the page asked for (the path after /3/). */
function searches(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (r) => {
    const m = /api\.themoviedb\.org\/3\/(search\/[a-z]+)/.exec(r.url());
    if (m) seen.push(m[1]!);
  });
  return seen;
}

const box = async (page: Page, id: string) => (await page.getByTestId(id).boundingBox())!;

/** The remote's focus is on the text field `id`: its ring is drawn around the field's input. */
async function ringOnField(page: Page, id: string): Promise<boolean> {
  return page.evaluate((testId) => {
    const input = document.querySelector(`[data-testid="${testId}"]`);
    const ring = Array.from(document.querySelectorAll<HTMLElement>('div')).find(
      (d) =>
        ['rgb(247, 128, 42)', 'rgb(194, 65, 12)'].indexOf(getComputedStyle(d).borderTopColor) >= 0 &&
        getComputedStyle(d).position === 'absolute',
    );
    if (!input || !ring) return false;
    const a = input.getBoundingClientRect(),
      b = ring.getBoundingClientRect();
    return b.left <= a.left + 1 && b.right >= a.right - 1 && b.top <= a.top + 1 && b.bottom >= a.bottom - 1;
  }, id);
}

test.describe('phone', () => {
  test.use(PHONE);

  test('N1. @phone five tabs and the round search apart; Settings by its tab; the circle searches everything', async ({
    page,
  }) => {
    await openApp(page);
    for (const id of TABS) await expect(page.getByTestId(`menu-${id}`)).toBeVisible();
    await expect(page.getByTestId('menu-guide')).toHaveCount(0);
    await expect(page.getByTestId('menu-search')).toHaveAttribute('aria-label', 'Search everything');
    // The tabs in one line, the circle after them.
    const tabs = await Promise.all(TABS.map((id) => box(page, `menu-${id}`)));
    const circle = await box(page, 'menu-search');
    for (let i = 1; i < tabs.length; i++) {
      expect(tabs[i]!.x).toBeGreaterThan(tabs[i - 1]!.x);
      expect(Math.abs(tabs[i]!.y - tabs[0]!.y)).toBeLessThan(2);
    }
    expect(circle.x).toBeGreaterThan(tabs[4]!.x + tabs[4]!.width);
    expect(Math.round(circle.width)).toBe(Math.round(circle.height));
    expect(circle.x + circle.width).toBeLessThanOrEqual(390 - 15);
    await shot(page, 'N1-phone-bar');
    await page.getByTestId('menu-settings').click();
    await expect(page.getByTestId('settings-root')).toBeVisible();
    await expect(page.getByTestId('menu-settings')).toHaveAttribute('aria-selected', 'true');
    await page.getByTestId('menu-search').click();
    await expect(page.getByTestId('screen-search')).toBeVisible();
    await expect(page.getByTestId('search-title')).toHaveText('Search everything');
    await expect(page.getByTestId('menu-search')).toHaveAttribute('aria-selected', 'true');
    await shot(page, 'N1-phone-search');
  });

  test('N8. @phone iPhone: four sections and Search; the gear on Home opens Settings in Home, Back returns', async ({
    page,
  }) => {
    await openApp(page, '/?look=apple-glass');
    const ids = ['home', 'movies', 'series', 'live', 'search'];
    await expect(page.getByTestId('tabs').getByRole('tab')).toHaveCount(ids.length);
    for (const id of ids) await expect(page.getByTestId(`menu-${id}`)).toBeVisible();
    await expect(page.getByTestId('menu-settings')).toHaveCount(0);
    // The gear: top right, on the hero, named for assistive technology.
    const gear = page.getByTestId('home-settings');
    await expect(gear).toHaveAttribute('aria-label', 'Settings');
    const g = await box(page, 'home-settings');
    const hero = await box(page, 'home-billboard');
    expect([Math.round(g.width), Math.round(g.height)]).toEqual([44, 44]);
    expect(g.x + g.width).toBeLessThanOrEqual(390 - 15);
    expect(g.x).toBeGreaterThan(390 / 2);
    expect(g.y).toBeGreaterThanOrEqual(hero.y);
    expect(g.y + g.height).toBeLessThan(hero.y + 80);
    await shot(page, 'N8-iphone-home-gear');
    await gear.click();
    await expect(page.getByTestId('settings-root')).toBeVisible();
    // A page of Home: the bar stays, Home stays marked, Back is there.
    await expect(page.getByTestId('menu-home')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('header-back')).toBeVisible();
    await shot(page, 'N8-iphone-settings');
    await page.getByTestId('settings-go-playback').click();
    await expect(page.getByTestId('settings-playback')).toBeVisible();
    // Settings stays below (an edge-swipe device keeps the page under the top one): the top page's Back.
    await page.getByTestId('settings-playback-page').getByTestId('header-back').click();
    await expect(page.getByTestId('settings-root')).toBeVisible();
    await page.getByTestId('header-back').click();
    await expect(page.getByTestId('screen-home')).toBeVisible();
    await expect(page.getByTestId('settings-root')).toHaveCount(0);
    await expect(gear).toBeVisible();
    // Movies has no gear; Home's tab from Settings goes back to Home.
    await gear.click();
    await page.getByTestId('menu-movies').click();
    await expect(page.getByTestId('screen-browse')).toBeVisible();
    await expect(page.getByTestId('home-settings')).toHaveCount(0);
    await page.getByTestId('menu-home').click();
    await expect(page.getByTestId('screen-home')).toBeVisible();
  });

  test("N9. @phone iPhone: a player error's Open settings shows Settings in the player's place, Back returns", async ({
    page,
  }) => {
    await openApp(page, '/?look=apple-glass');
    await addPanel(page);
    // A title no source has (one of the mock's public titles outside every library): the player offers Settings.
    await page.getByTestId('menu-search').click();
    await page.getByTestId('search-input').fill('Quartz Meridian');
    await page.getByTestId('search-grid').getByText('Quartz Meridian').first().click();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await page.getByTestId('title-play').click();
    await expect(page.getByTestId('player-settings')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('player-settings').click();
    await expect(page.getByTestId('settings-root')).toBeVisible();
    // A page of the section it was opened in.
    await expect(page.getByTestId('menu-search')).toHaveAttribute('aria-selected', 'true');
    await shot(page, 'N9-iphone-player-settings');
    await page.getByTestId('settings-root').getByTestId('header-back').click();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
  });

  test('N10. @phone iPhone: Add a source and Manage groups open Settings in their own section; Back returns', async ({
    page,
  }) => {
    await openApp(page, '/?look=apple-glass');
    // The title page's "Add a source": the chooser over the title, Back to the title, Home still marked.
    await page.getByTestId('card-home-trending-1').click();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await page.getByTestId('title-play').click();
    await page.getByTestId('title-add-go').click();
    await expect(page.getByTestId('settings-chooser')).toBeVisible();
    await page.getByTestId('settings-chooser').getByTestId('header-back').click();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await expect(page.getByTestId('menu-home')).toHaveAttribute('aria-selected', 'true');
    // Live without channels: its Add opens the chooser, Back returns to Live.
    await page.getByTestId('menu-live').click();
    await page.getByTestId('live-add').click();
    await expect(page.getByTestId('settings-chooser')).toBeVisible();
    await page.getByTestId('settings-chooser').getByTestId('header-back').click();
    await expect(page.getByTestId('live-add')).toBeVisible();
    await expect(page.getByTestId('menu-live')).toHaveAttribute('aria-selected', 'true');
    // With a panel: the category picker's Manage groups is a page of Live, Back returns to Live.
    await addPanel(page);
    await page.getByTestId('menu-live').click();
    await page.getByTestId('live-groups').click();
    await page.getByTestId('group-manage').click();
    await expect(page.getByTestId('groups-page')).toBeVisible();
    await expect(page.getByTestId('menu-live')).toHaveAttribute('aria-selected', 'true');
    await page.getByTestId('groups-page').getByTestId('header-back').click();
    await expect(page.getByTestId('screen-live')).toBeVisible();
    await expect(page.getByTestId('menu-live')).toHaveAttribute('aria-selected', 'true');
    expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
  });

  test.describe('Italian', () => {
    test.use({ locale: 'it-IT' });
    test('N8-it. @phone iPhone: the gear reads "Opzioni"', async ({ page }) => {
      await openApp(page, '/?look=apple-glass');
      await expect(page.getByTestId('home-settings')).toHaveAttribute('aria-label', 'Opzioni');
      await page.getByTestId('home-settings').click();
      await expect(page.getByTestId('settings-root')).toContainText('Opzioni');
    });
  });

  test('N2. @phone Movies 🔍 searches movies only, and "Search … everywhere" opens global Search with the text', async ({
    page,
  }) => {
    const word = await aWord('movie');
    const asked = searches(page);
    await openApp(page);
    await page.getByTestId('menu-movies').click();
    await expect(page.getByTestId('screen-browse')).toBeVisible();
    await page.getByTestId('browse-search').click();
    const field = page.getByTestId('browse-q');
    await expect(field).toBeVisible();
    await expect(field).toHaveAttribute('placeholder', 'Search movies');
    // The chips give way to the field.
    await expect(page.getByTestId('browse-list-0')).toHaveCount(0);
    await field.fill(word);
    await expect.poll(() => asked).toContain('search/movie');
    await expect(page.getByTestId('browse-grid')).toContainText(new RegExp(word, 'i'), { timeout: 20_000 });
    await expect(page.getByTestId('browse-everywhere')).toContainText(`Search “${word}” everywhere`);
    expect(asked).not.toContain('search/multi');
    expect(asked).not.toContain('search/tv');
    await shot(page, 'N2-movies-search');
    // Nothing matches: said in the section's words.
    await field.fill('zzqx');
    await expect(page.getByTestId('browse-empty')).toHaveText('No movies match “zzqx”.', { timeout: 20_000 });
    await field.fill(word);
    await expect(page.getByTestId('browse-grid')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('browse-everywhere').click();
    await expect(page.getByTestId('screen-search')).toBeVisible();
    await expect(page.getByTestId('search-input')).toHaveValue(word);
    expect(asked).toContain('search/multi');
  });

  test('N2b. @phone a title from the results and Back: the same results; Back clears the field, then closes it', async ({
    page,
  }) => {
    const word = await aWord('tv');
    await openApp(page);
    await page.getByTestId('menu-series').click();
    await page.getByTestId('browse-search').click();
    await page.getByTestId('browse-q').fill(word);
    const first = page.locator('[data-testid="browse-grid"] [data-testid^="browse-cell-"]').first();
    await expect(page.getByTestId('browse-everywhere')).toBeVisible();
    await expect(first).toContainText(new RegExp(word, 'i'), { timeout: 20_000 });
    const name = (await first.innerText()).trim();
    await first.click();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId('screen-browse')).toBeVisible();
    await expect(page.getByTestId('browse-q')).toHaveValue(word);
    // Back with results: no keyboard over them.
    await expect(page.getByTestId('browse-q')).not.toBeFocused();
    await expect(page.locator('[data-testid^="browse-cell-"]').first()).toHaveText(name);
    await page.goBack();
    await expect(page.getByTestId('browse-q')).toHaveValue('');
    await page.goBack();
    await expect(page.getByTestId('browse-q')).toHaveCount(0);
    await expect(page.getByTestId('browse-list-0')).toBeVisible();
  });

  test('N4. @phone a tab opens its section at its root; Back stays inside the section', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('card-home-trending-0').click();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await page.getByTestId('menu-movies').click();
    await expect(page.getByTestId('screen-browse')).toBeVisible();
    await expect(page.getByTestId('menu-movies')).toHaveAttribute('aria-selected', 'true');
    await page.getByTestId('menu-home').click();
    await expect(page.getByTestId('screen-home')).toBeVisible();
    await expect(page.getByTestId('screen-title')).toHaveCount(0);
    await expect(page.getByTestId('menu-home')).toHaveAttribute('aria-selected', 'true');
    await shot(page, 'N4-home-root');
    // From Movies' title, Back is Movies, never Home.
    await page.getByTestId('menu-movies').click();
    await page.locator('[data-testid^="browse-cell-"]').first().click();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId('screen-browse')).toBeVisible();
  });

  test('N5. @phone Material 3 look: a 64 dp bar with the pill behind the chosen icon and a tonal search circle', async ({
    page,
  }) => {
    await openApp(page, '/?look=material');
    const bar = await box(page, 'tabs');
    expect(Math.round(bar.height)).toBe(64);
    expect(Math.round(bar.x)).toBe(0);
    expect(Math.round(bar.width)).toBe(390);
    expect(Math.round(bar.y + bar.height)).toBe(844);
    const pill = await box(page, 'tabs-indicator');
    expect([Math.round(pill.width), Math.round(pill.height)]).toEqual([56, 32]);
    await expect(page.getByTestId('menu-home').getByTestId('tabs-indicator')).toBeVisible();
    const circle = await box(page, 'menu-search');
    expect(Math.round(circle.width)).toBe(48);
    expect(circle.y).toBeGreaterThan(bar.y);
    await shot(page, 'look-material-bar');
    await page.getByTestId('menu-settings').click();
    await expect(page.getByTestId('menu-settings').getByTestId('tabs-indicator')).toBeVisible();
    await expect(page.getByTestId('tabs-indicator')).toHaveCount(1);
  });

  test('N6. @phone Movies while a list loads: posters pulse in the grid places, then the grid fades in', async ({
    page,
  }) => {
    await openApp(page);
    // A genre's first page waits until the shot is taken.
    let release = (): void => undefined;
    const held = new Promise<void>((ok) => (release = ok));
    await page.context().route(/\/3\/discover\/movie/, async (r) => {
      await held;
      await r.fallback();
    });
    await page.getByTestId('menu-movies').click();
    await expect(page.getByTestId('browse-list-0')).toBeVisible();
    // A genre (after the lists): no first page of it is kept from Home.
    await expect.poll(() => page.locator('[data-testid^="browse-list-"]').count()).toBeGreaterThan(8);
    const chip = page.locator('[data-testid^="browse-list-"]').last();
    await chip.scrollIntoViewIfNeeded();
    await chip.click();
    await expect(page.getByTestId('browse-loading')).toBeVisible();
    await shot(page, 'N6-browse-skeleton');
    release();
    await expect(page.getByTestId('browse-grid')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('browse-loading')).toHaveCount(0);
  });
});

test.describe('TV', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('N1. the rail: Search first, Settings last, and Up/Down walk them in order', async ({ page }) => {
    await openApp(page);
    await backToMenu(page);
    await press(page, 'ArrowUp', SECTIONS.length, 200);
    expect(await focusedTestId(page)).toBe('menu-search');
    const walked = [await focusedTestId(page)];
    for (let i = 1; i < SECTIONS.length; i++) {
      await press(page, 'ArrowDown', 1, 200);
      walked.push(await focusedTestId(page));
    }
    expect(walked).toEqual(SECTIONS.map((s) => `menu-${s}`));
    // One group in the rail's middle: Search, a small gap, the main sections, a small gap, Settings.
    const search = await box(page, 'menu-search');
    const home = await box(page, 'menu-home');
    const movies = await box(page, 'menu-movies');
    const guide = await box(page, 'menu-guide');
    const settings = await box(page, 'menu-settings');
    const step = movies.y - (home.y + home.height);
    for (const gap of [home.y - (search.y + search.height), settings.y - (guide.y + guide.height)]) {
      expect(gap).toBeGreaterThan(step);
      expect(gap).toBeLessThan(80);
    }
    expect(Math.abs(search.y - (1080 - (settings.y + settings.height)))).toBeLessThan(16);
    await press(page, 'ArrowUp', SECTIONS.length - 1, 200);
    await expect(page.getByTestId('menu-search')).toHaveAttribute('aria-label', 'Search everything');
    await settle(page);
    await shot(page, 'N1-tv-rail-open');
  });

  test('N3. keys: Series › Search series › type › Down to the grid › OK opens a title › Back restores it', async ({
    page,
  }) => {
    const word = await aWord('tv');
    const asked = searches(page);
    await openApp(page);
    await openSection(page, 'series');
    await expect(page.getByTestId('screen-browse')).toBeVisible();
    await expect(page.locator('[data-testid^="browse-cell-"]').first()).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(600);
    // From the grid: Left to the lists, Up to the search entry above them.
    await press(page, 'ArrowLeft', 1, 300);
    expect(await focusedTestId(page)).toMatch(/^browse-list-/);
    for (let i = 0; i < 12 && (await focusedTestId(page)) !== 'browse-search'; i++) await press(page, 'ArrowUp');
    expect(await focusedTestId(page)).toBe('browse-search');
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('browse-q')).toHaveAttribute('placeholder', 'Search series');
    expect(await ringOnField(page, 'browse-q')).toBe(true);
    // OK opens the IME; the user types, and Back closes it.
    await press(page, 'Enter', 1, 200);
    await expect(page.getByTestId('browse-q')).toBeFocused();
    await page.keyboard.type(word, { delay: 60 });
    await press(page, 'Escape', 1, 300);
    const first = page.locator('[data-testid="browse-grid"] [data-testid^="browse-cell-"]').first();
    await expect(first).toContainText(new RegExp(word, 'i'), { timeout: 20_000 });
    expect(asked).toContain('search/tv');
    expect(asked).not.toContain('search/multi');
    // Down: "Search … everywhere", then the results.
    for (let i = 0; i < 3 && !/^browse-cell-/.test((await focusedTestId(page)) ?? ''); i++)
      await press(page, 'ArrowDown', 1, 300);
    expect(await focusedTestId(page)).toBe('browse-cell-0');
    await press(page, 'ArrowRight', 1, 300);
    expect(await focusedTestId(page)).toBe('browse-cell-1');
    await shot(page, 'N3-tv-series-search');
    const name = (await page.getByTestId('browse-cell-1').innerText()).trim();
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await press(page, 'Escape', 1, 600);
    await expect(page.getByTestId('screen-browse')).toBeVisible();
    await expect(page.getByTestId('browse-q')).toHaveValue(word);
    await expect.poll(() => focusedTestId(page)).toBe('browse-cell-1');
    await expect(page.getByTestId('browse-cell-1')).toHaveText(name);
    // Back: the field, then the search entry, then the menu.
    await press(page, 'Escape', 1, 300);
    expect(await ringOnField(page, 'browse-q')).toBe(true);
    await press(page, 'Escape', 1, 300);
    expect(await focusedTestId(page)).toBe('browse-search');
    // A list entry closes the search and shows its list.
    await press(page, 'ArrowDown', 1, 600);
    await expect(page.getByTestId('browse-q')).toHaveCount(0);
  });

  test('N7. Live › the Guide key: the Guide opens as its own section and the rail marks it', async ({ page }) => {
    await openApp(page);
    await addPanel(page);
    await openSection(page, 'live');
    await expect(page.locator('[data-testid^="live-row-"]').first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(600);
    await press(page, 'g', 1, 600);
    await expect(page.getByTestId('screen-guide')).toBeVisible();
    await expect(page.getByTestId('screen-live')).toHaveCount(0);
    await expect(page.getByTestId('menu-guide')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('menu-live')).toHaveAttribute('aria-selected', 'false');
    await shot(page, 'N7-tv-guide-key');
    // Back at the Guide's root goes to the rail, on the Guide.
    await backToMenu(page);
    expect(await focusedTestId(page)).toBe('menu-guide');
  });
});
