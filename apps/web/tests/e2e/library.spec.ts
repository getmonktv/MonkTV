// The Watchlist and the Library as a user meets them: one name and a bookmark for saved titles (the title page's
// toggle with its toast, Home's Watchlist row); the Library section (the Watchlist's grid with the focused title's
// spotlight, My lists as covers that open their titles, Back closing a list, the poster kept when coming back); phones
// open Settings from Home's gear and an iPhone's Movies tab holds Series too. Keys like a remote at 1920×1080, touch at
// 390×844. Offline against the mocks (helpers.ts).
import { expect, test, type Page } from '@playwright/test';
import {
  SEEN_HINTS,
  focusedTestId,
  holdOk,
  holdTouch,
  mock,
  openApp,
  openSection,
  press,
  putKv,
  restartWith,
  shot,
} from './helpers';

/** Saves `n` titles of the mock catalog to the Watchlist (films and series), the newest first; their names. */
async function seedWatchlist(page: Page, n = 5): Promise<string[]> {
  const get = async (path: string): Promise<Array<Record<string, unknown>>> =>
    (
      (await (await fetch(`${mock()}/tmdb/3/${path}?api_key=tmdb-test-key&language=en-US&page=1`)).json()) as {
        results: Array<Record<string, unknown>>;
      }
    ).results;
  const films = (await get('movie/popular')).slice(0, Math.ceil(n / 2));
  const shows = (await get('tv/popular')).slice(0, Math.floor(n / 2));
  const now = Date.now();
  const all = [
    ...films.map((r) => ({ id: `tmdb:movie:${r.id}`, type: 'movie', name: r.title as string, r })),
    ...shows.map((r) => ({ id: `tmdb:tv:${r.id}`, type: 'series', name: r.name as string, r })),
  ];
  await putKv(
    page,
    'app:user',
    all.map((x, i) => ({
      key: x.id,
      at: now - i * 1000,
      fav: true,
      favAt: now - i * 1000,
      title: {
        id: x.id,
        type: x.type,
        tmdb: x.r.id,
        name: x.name,
        year: 2000 + i,
        rating: 5 + i,
        overview: `Overview of ${x.name}.`,
        ...(x.r.poster_path ? { poster: `https://image.tmdb.org/t/p/w342${x.r.poster_path as string}` } : {}),
        ...(x.r.backdrop_path ? { backdrop: `https://image.tmdb.org/t/p/w780${x.r.backdrop_path as string}` } : {}),
      },
    })),
  );
  return all.map((x) => x.name);
}

/** A list of the user's own (a custom Home row of comedies). */
const LIST = {
  home: {
    custom: [
      {
        id: 'c-lib1',
        name: 'Comedy night',
        def: { kind: 'discover', type: 'movie', genre: 35, sort: 'popular' },
        style: 'poster',
      },
    ],
  },
};

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;

/** Moves with `key` until `id` has the focus (at most `max` presses). */
async function focusTo(page: Page, id: string, key: string, max = 8): Promise<void> {
  for (let i = 0; i < max && (await focusedTestId(page)) !== id; i++) await press(page, key, 1, 250);
  expect(await focusedTestId(page)).toBe(id);
}

test.describe('phone', () => {
  test.use(PHONE);

  test('L1. @phone the title page’s Watchlist toggle says what it did; Home’s Watchlist row shows the title', async ({
    page,
  }) => {
    await openApp(page);
    const card = page.getByTestId('card-home-trending-0');
    await card.click();
    const name = (await page.getByTestId('title-name').textContent())!;
    const toggle = page.getByTestId('title-fav');
    await expect(toggle).toContainText('Watchlist');
    await toggle.click();
    await expect(page.getByText('Added to your Watchlist')).toBeVisible();
    await expect(toggle).toContainText('In watchlist');
    await shot(page, 'L1-phone-title-added');
    await page.getByTestId('header-back').click();
    const row = page.getByTestId('row-list');
    await expect(row).toContainText('Watchlist');
    await expect(row).toContainText(name.replace(/^\[\w+\] /, '').slice(0, 8));
    await row.scrollIntoViewIfNeeded();
    await shot(page, 'L1-phone-home-row');
    // Off again: the row goes.
    await page.getByTestId('card-home-list-0').click();
    await page.getByTestId('title-fav').click();
    await expect(page.getByText('Removed from your Watchlist')).toBeVisible();
    await page.getByTestId('header-back').click();
    await expect(page.getByTestId('row-list')).toHaveCount(0);
  });

  test('L2. @phone the Library tab: the Watchlist with its spotlight, a title and back, My lists; Settings on Home', async ({
    page,
  }) => {
    await openApp(page);
    let names: string[] = [];
    await restartWith(page, async () => {
      names = await seedWatchlist(page);
      await putKv(page, 'app:settings', { ...SEEN_HINTS, ...LIST });
    });
    // Settings is Home's gear, Library has its tab.
    await expect(page.getByTestId('menu-settings')).toHaveCount(0);
    await expect(page.getByTestId('home-settings')).toBeVisible();
    await page.getByTestId('menu-library').click();
    await expect(page.getByTestId('screen-library')).toBeVisible();
    await expect(page.getByTestId('library-count')).toHaveText('5 titles');
    await expect(page.getByTestId('library-spotlight')).toContainText(names[0]!);
    await expect(page.getByTestId('library-cell-4')).toBeVisible();
    await shot(page, 'L2-phone-watchlist');
    // A title, and back to the same place.
    await page.getByTestId('library-cell-2').click();
    await expect(page.getByTestId('title-name')).toBeVisible();
    await page.getByTestId('header-back').click();
    await expect(page.getByTestId('library-count')).toHaveText('5 titles');
    // My lists: the covers; one opens its titles; Back closes it.
    await page.getByTestId('library-lists').click();
    await expect(page.getByTestId('library-count')).toHaveText('1 list');
    await expect(page.getByTestId('library-list-0')).toContainText('Comedy night');
    await shot(page, 'L2-phone-lists');
    await page.getByTestId('library-list-0').click();
    await expect(page.getByTestId('library-back')).toBeVisible();
    await expect(page.getByTestId('library-cell-0')).toBeVisible();
    await shot(page, 'L2-phone-list-open');
    await page.getByTestId('library-back').click();
    await expect(page.getByTestId('library-list-0')).toBeVisible();
    // Home's gear opens Settings in Home's tab.
    await page.getByTestId('menu-home').click();
    await page.getByTestId('home-settings').click();
    await expect(page.getByTestId('settings-root')).toBeVisible();
    await expect(page.getByTestId('menu-home')).toHaveAttribute('aria-selected', 'true');
  });

  test('L3. @phone a held card’s actions on Home and in the Library: watched (its tick), Watchlist off and on', async ({
    page,
  }) => {
    await openApp(page);
    let names: string[] = [];
    await restartWith(page, async () => (names = await seedWatchlist(page, 3)));
    const card = page.getByTestId('card-home-list-0');
    await card.scrollIntoViewIfNeeded();
    // A film of the Watchlist: watched, then its tick.
    await holdTouch(page, 'card-home-list-0');
    const sheet = page.getByTestId('home-actions');
    await expect(sheet).toContainText(names[0]!);
    await expect(page.getByTestId('home-watchlist')).toHaveText('Remove from Watchlist');
    await expect(page.getByTestId('screen-home')).toBeVisible();
    await shot(page, 'L3-phone-home-actions');
    await page.getByTestId('home-watched').click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByText('Marked as watched')).toBeVisible();
    await expect(card.getByTestId('watched')).toBeVisible();
    await shot(page, 'H1-phone-home-tick');
    // Off the Watchlist: the row loses it.
    await holdTouch(page, 'card-home-list-0');
    await page.getByTestId('home-watchlist').click();
    await expect(page.getByText('Removed from your Watchlist')).toBeVisible();
    await expect(page.getByTestId('row-list')).not.toContainText(names[0]!);
    // A catalog card: onto the Watchlist.
    await holdTouch(page, 'card-home-trending-0');
    await expect(page.getByTestId('home-watchlist')).toHaveText('Add to Watchlist');
    await expect(page.getByTestId('home-dismiss')).toHaveCount(0);
    await page.getByTestId('home-watchlist').click();
    await expect(page.getByText('Added to your Watchlist')).toBeVisible();
    // The Library's grid takes the same hold.
    await page.getByTestId('menu-library').click();
    await expect(page.getByTestId('library-count')).toHaveText('3 titles');
    // A film watched from the grid: its tick.
    await holdTouch(page, 'library-cell-1');
    await page.getByTestId('library-card-watched').click();
    await expect(page.getByTestId('library-cell-1').getByTestId('watched')).toBeVisible();
    await shot(page, 'H1-phone-library-tick');
    await holdTouch(page, 'library-cell-0');
    await expect(page.getByTestId('library-card-actions')).toBeVisible();
    await shot(page, 'L3-phone-library-actions');
    await page.getByTestId('library-card-watchlist').click();
    await expect(page.getByTestId('library-count')).toHaveText('2 titles');
  });

  test('L3b. @phone the first Home with a Watchlist says once that a held card has options', async ({ page }) => {
    await openApp(page);
    await restartWith(page, async () => {
      await seedWatchlist(page, 2);
      await putKv(page, 'app:settings', { hints: ['tv-hold', 'player-gestures'] });
    });
    await expect(page.getByText('Hold a card for its options', { exact: false })).toBeVisible();
    await shot(page, 'L3-phone-hint', false);
    await page.reload();
    await expect(page.getByTestId('home-play')).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(page.getByText('Hold a card for its options', { exact: false })).toHaveCount(0);
  });

  test('L4. @phone Filters (Series, a sort that closes them) and the search; nothing matching says so', async ({
    page,
  }) => {
    await openApp(page);
    let names: string[] = [];
    await restartWith(page, async () => (names = await seedWatchlist(page, 5)));
    await page.getByTestId('menu-library').click();
    await expect(page.getByTestId('library-count')).toHaveText('5 titles');
    await page.getByTestId('library-filters').click();
    await page.getByTestId('library-kind-series').click();
    await expect(page.getByTestId('library-count')).toHaveText('2 titles');
    await shot(page, 'L4-phone-filters');
    await page.getByTestId('library-sort-title').click();
    await expect(page.getByTestId('library-filters-sheet')).toHaveCount(0);
    const series = names.slice(3).sort((a, b) => a.localeCompare(b));
    await expect(page.getByTestId('library-cell-0')).toContainText(series[0]!);
    await expect(page.getByTestId('library-filters')).toHaveAttribute('aria-selected', 'true');
    // Reset, then the search.
    await page.getByTestId('library-filters').click();
    await page.getByTestId('library-reset').click();
    await expect(page.getByTestId('library-count')).toHaveText('5 titles');
    await page.getByTestId('library-search').click();
    await page.getByTestId('library-q').fill(names[2]!.split(' ').pop()!);
    await expect(page.getByTestId('library-count')).toHaveText(/^[12] titles?$/);
    await expect(page.getByTestId('library-grid')).toContainText(names[2]!);
    await shot(page, 'L4-phone-search');
    await page.getByTestId('library-q').fill('zzzz nothing');
    await expect(page.getByTestId('library-empty')).toContainText('Nothing matches');
    await shot(page, 'L4-phone-no-match');
    await page.getByTestId('library-clear').click();
    await expect(page.getByTestId('library-count')).toHaveText('5 titles');
    await expect(page.getByTestId('library-q')).toHaveCount(0);
  });

  test('L2b. @phone an empty Watchlist says how to fill it; Find something opens Search', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('menu-library').click();
    await expect(page.getByTestId('library-empty')).toContainText('Your Watchlist is empty');
    await shot(page, 'L2-phone-empty');
    await page.getByTestId('library-find').click();
    await expect(page.getByTestId('screen-search')).toBeVisible();
  });
});

test.describe('iPhone chrome', () => {
  test.use(PHONE);

  test('L2c. @phone an iPhone’s bar: Home, Movies, Library, TV and Search; Movies switches to Series', async ({
    page,
  }) => {
    await openApp(page, '/?look=apple');
    const tabs = await page
      .locator('[data-testid="tabs"] [data-testid^="menu-"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    expect(tabs).toEqual(['menu-home', 'menu-movies', 'menu-library', 'menu-tv', 'menu-search']);
    await page.getByTestId('menu-movies').click();
    await page.getByTestId('browse-kind-series').click();
    await expect(page.getByTestId('menu-movies')).toContainText('Series');
    await expect(page.getByTestId('browse-kind-series')).toHaveAttribute('aria-checked', 'true');
    await shot(page, 'L2-iphone-series');
    await page.getByTestId('menu-library').click();
    await expect(page.getByTestId('screen-library')).toBeVisible();
    await shot(page, 'L2-iphone-library');
    // Back to the Movies tab: Series, as it was left.
    await page.getByTestId('menu-movies').click();
    await expect(page.getByTestId('browse-kind-series')).toHaveAttribute('aria-checked', 'true');
  });
});

test.describe('TV size', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test.describe('in Italian', () => {
    test.use({ locale: 'it-IT' });
    test('L1. TV keys: the Watchlist tile toggles with a toast, in Italian too', async ({ page }) => {
      await openApp(page);
      await press(page, 'ArrowDown', 1, 400);
      expect(await focusedTestId(page)).toMatch(/^card-home-/);
      await press(page, 'Enter', 1, 600);
      await expect(page.getByTestId('title-name')).toBeVisible();
      await focusTo(page, 'title-fav', 'ArrowRight');
      await expect(page.getByTestId('title-fav')).toContainText('Da vedere');
      await press(page, 'Enter');
      await expect(page.getByText('Aggiunto alla lista Da vedere')).toBeVisible();
      await expect(page.getByTestId('title-fav')).toContainText('Nella lista');
      await shot(page, 'L1-tv-title-added-it');
      await press(page, 'Escape', 1, 500);
      await expect(page.getByTestId('row-list')).toContainText('Da vedere');
    });
  });

  test('L2. TV keys: the Library from the rail, the spotlight follows the focus, a title and back, My lists @smoke', async ({
    page,
  }) => {
    await openApp(page);
    let names: string[] = [];
    await restartWith(page, async () => {
      names = await seedWatchlist(page, 9);
      await putKv(page, 'app:settings', { ...SEEN_HINTS, ...LIST });
    });
    await openSection(page, 'library');
    await expect(page.getByTestId('screen-library')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe('library-cell-0');
    await expect(page.getByTestId('library-count')).toHaveText('9 titles');
    await expect(page.getByTestId('library-spotlight')).toContainText(names[0]!);
    await press(page, 'ArrowRight', 1, 500);
    expect(await focusedTestId(page)).toBe('library-cell-1');
    await expect(page.getByTestId('library-spotlight')).toContainText(names[1]!);
    await shot(page, 'L2-tv-watchlist');
    // A title, and Back to the same poster.
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('title-name')).toBeVisible();
    await press(page, 'Escape', 1, 600);
    await expect.poll(() => focusedTestId(page)).toBe('library-cell-1');
    // Up to the sections, Right to My lists: its cover; OK opens it, Back closes it onto its cover.
    await press(page, 'ArrowUp', 1, 300);
    expect(await focusedTestId(page)).toBe('library-watchlist');
    await press(page, 'ArrowRight', 1, 300);
    await press(page, 'Enter', 1, 500);
    await expect(page.getByTestId('library-list-0')).toContainText('Comedy night');
    await press(page, 'ArrowDown', 1, 300);
    expect(await focusedTestId(page)).toBe('library-list-0');
    await shot(page, 'L2-tv-lists');
    await press(page, 'Enter', 1, 300);
    await expect.poll(() => focusedTestId(page)).toBe('library-cell-0');
    await shot(page, 'L2-tv-list-open');
    await press(page, 'Escape', 1, 400);
    await expect.poll(() => focusedTestId(page)).toBe('library-list-0');
    // Back again: the menu.
    await press(page, 'Escape', 1, 400);
    expect(await focusedTestId(page)).toBe('menu-library');
  });

  test('L3. TV keys: OK held on a poster opens its actions in a centred dialog; Menu too; the focus stays in place', async ({
    page,
  }) => {
    await openApp(page);
    let names: string[] = [];
    await restartWith(page, async () => {
      names = await seedWatchlist(page, 5);
    });
    await openSection(page, 'library');
    await expect.poll(() => focusedTestId(page)).toBe('library-cell-0');
    await press(page, 'ArrowRight', 1, 300);
    // A short OK still opens the title.
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('title-name')).toBeVisible();
    await press(page, 'Escape', 1, 600);
    await expect.poll(() => focusedTestId(page)).toBe('library-cell-1');
    await holdOk(page);
    const dialog = page.getByTestId('library-card-actions');
    await expect(dialog).toContainText(names[1]!);
    expect(await focusedTestId(page)).toBe('library-card-watchlist');
    await shot(page, 'L3-tv-library-actions');
    // Back closes it, the poster keeps the focus.
    await press(page, 'Escape', 1, 300);
    await expect(dialog).toHaveCount(0);
    expect(await focusedTestId(page)).toBe('library-cell-1');
    // Menu: the same actions; off the Watchlist, the next poster takes the focus.
    await press(page, 'ContextMenu', 1, 300);
    await expect(dialog).toBeVisible();
    await press(page, 'Enter', 1, 500);
    await expect(page.getByTestId('library-count')).toHaveText('4 titles');
    await expect(page.getByTestId('library-grid')).not.toContainText(names[1]!);
    await expect.poll(() => focusedTestId(page)).toBe('library-cell-1');
    // Home: Menu on a catalog card.
    await openSection(page, 'home');
    await press(page, 'ArrowDown', 1, 400);
    const at = (await focusedTestId(page))!;
    expect(at).toMatch(/^card-home-/);
    await press(page, 'ContextMenu', 1, 300);
    await expect(page.getByTestId('home-actions')).toBeVisible();
    await shot(page, 'L3-tv-home-actions');
    await press(page, 'Escape', 1, 300);
    expect(await focusedTestId(page)).toBe(at);
  });

  test('L4. TV keys: Filters in a centred dialog (Highest rated), the search from the header; Back closes it', async ({
    page,
  }) => {
    await openApp(page);
    let names: string[] = [];
    await restartWith(page, async () => (names = await seedWatchlist(page, 5)));
    await openSection(page, 'library');
    await expect.poll(() => focusedTestId(page)).toBe('library-cell-0');
    await press(page, 'ArrowUp', 1, 300);
    await focusTo(page, 'library-filters', 'ArrowRight');
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('library-filters-sheet')).toBeVisible();
    await focusTo(page, 'library-sort-rating', 'ArrowDown');
    await press(page, 'Enter', 1, 300);
    await shot(page, 'L4-tv-filters');
    await press(page, 'Escape', 1, 400);
    await expect(page.getByTestId('library-filters-sheet')).toHaveCount(0);
    // The seeded ratings grow with the position: the last one leads.
    await expect(page.getByTestId('library-cell-0')).toContainText(names[4]!);
    // The search: OK on ⌕, type, Down to the grid; Back closes it.
    await focusTo(page, 'library-search', 'ArrowLeft');
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('library-q')).toBeVisible();
    // OK on the field opens the IME, as Browse's.
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('library-q')).toBeFocused();
    await page.keyboard.type(names[0]!.split(' ').pop()!);
    await expect(page.getByTestId('library-grid')).toContainText(names[0]!);
    await shot(page, 'L4-tv-search');
    // Back closes the IME, then the search.
    for (let i = 0; i < 2 && (await page.getByTestId('library-q').count()); i++) await press(page, 'Escape', 1, 400);
    await expect(page.getByTestId('library-q')).toHaveCount(0);
    await expect(page.getByTestId('library-count')).toHaveText('5 titles');
    expect(await focusedTestId(page)).toBe('library-search');
  });
});
