// The Library as a user meets it: a row each for Continue watching (a tap plays, a held card's menu with More info and
// Remove) and every list, the fixed ones and the user's alike, the spotlight of the focused title, a row's whole page
// (sort and type, the list's menu) from its heading or its last tile, the poster kept when coming back; the user's own
// lists (made in the Library, filled with Save on a title page, never on Home). Keys like a remote at 1920×1080, and a
// phone's touch. Offline against the mocks (helpers.ts).
import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import {
  SEEN_HINTS,
  aSeriesWithSeason2,
  focusedTestId,
  holdOk,
  holdTouch,
  mock,
  openApp,
  openSection,
  press,
  pullDown,
  putKv,
  quiet,
  restartWith,
  shot,
} from './helpers';

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;

/** Continue watching with two titles: a series at S2 E5 (23 min left), the newest, then a film 20 min in (80 left). */
async function seedContinue(page: Page): Promise<{ series: string; film: string }> {
  const get = async (
    path: string,
  ): Promise<Array<{ id: number; name?: string; title?: string; backdrop_path?: string }>> =>
    (
      (await (await fetch(`${mock()}/tmdb/3/${path}?api_key=tmdb-test-key&language=en-US&page=1`)).json()) as {
        results: Array<{ id: number; name?: string; title?: string; backdrop_path?: string }>;
      }
    ).results;
  const s = await aSeriesWithSeason2();
  const m = (await get('movie/popular')).find((x) => x.backdrop_path)!;
  await putKv(page, 'app:user', [
    {
      key: `tmdb:tv:${s.id}:2:5`,
      at: Date.now(),
      title: {
        id: `tmdb:tv:${s.id}`,
        type: 'series',
        tmdb: s.id,
        name: s.name,
        backdrop: `https://image.tmdb.org/t/p/w780${s.backdrop_path}`,
      },
      season: 2,
      episode: 5,
      position: 600,
      duration: 2000,
    },
    {
      key: `tmdb:movie:${m.id}`,
      at: Date.now() - 60_000,
      title: {
        id: `tmdb:movie:${m.id}`,
        type: 'movie',
        tmdb: m.id,
        name: m.title,
        backdrop: `https://image.tmdb.org/t/p/w780${m.backdrop_path}`,
      },
      position: 1200,
      duration: 6000,
    },
  ]);
  return { series: s.name, film: m.title! };
}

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

/** A list of the user's own, 'Comedy night', with the first two titles of the mock's popular films. */
async function seedList(page: Page): Promise<void> {
  const res = (await (
    await fetch(`${mock()}/tmdb/3/movie/popular?api_key=tmdb-test-key&language=en-US&page=1`)
  ).json()) as { results: Array<Record<string, unknown>> };
  const items = res.results.slice(0, 2).map((r, i) => ({
    at: Date.now() - i * 1000,
    title: {
      id: `tmdb:movie:${r.id}`,
      type: 'movie',
      tmdb: r.id,
      name: r.title,
      ...(r.poster_path ? { poster: `https://image.tmdb.org/t/p/w342${r.poster_path as string}` } : {}),
      ...(r.backdrop_path ? { backdrop: `https://image.tmdb.org/t/p/w780${r.backdrop_path as string}` } : {}),
    },
  }));
  await putKv(page, 'app:lists', [
    { id: 'favourites', name: '', items: [] },
    { id: 'l-lib1', name: 'Comedy night', items },
  ]);
}

/** A Library with a great deal in it: 2000 titles to watch, 1000 in progress, 40 lists of 300, and 330 downloads, 200
 *  of them the episodes of one series. */
async function seedMuch(page: Page): Promise<void> {
  const now = Date.now();
  const film = (n: number, name = 'Film') => ({
    id: `tmdb:movie:${n}`,
    type: 'movie',
    tmdb: n,
    name: `${name} ${n}`,
    year: 1950 + (n % 75),
    rating: (n % 100) / 10,
    poster: `https://image.tmdb.org/t/p/w342/${n}.jpg`,
    backdrop: `https://image.tmdb.org/t/p/w780/${n}.jpg`,
  });
  const many = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));
  await putKv(page, 'app:user', [
    ...many(2000, (i) => ({
      key: `tmdb:movie:${10_000 + i}`,
      at: now - i * 1000,
      fav: true,
      favAt: now - i * 1000,
      title: film(10_000 + i, 'Saved'),
    })),
    ...many(1000, (i) => ({
      key: `tmdb:movie:${20_000 + i}`,
      at: now - i * 1000,
      title: film(20_000 + i, 'Begun'),
      position: 1200,
      duration: 6000,
    })),
  ]);
  await putKv(page, 'app:lists', [
    { id: 'favourites', name: '', items: [] },
    ...many(40, (l) => ({
      id: `l-many-${l}`,
      name: `List ${l}`,
      items: many(300, (i) => ({ title: film(30_000 + l * 300 + i), at: now - l * 60_000 - i })),
    })),
  ]);
  const series = { ...film(50_000, 'Series'), id: 'tmdb:tv:50000', type: 'series' };
  await putKv(page, 'app:downloads', [
    ...many(130, (i) => ({
      id: `film-${i}`,
      key: `tmdb:movie:${60_000 + i}`,
      profile: 'main',
      title: film(60_000 + i, 'Kept'),
      at: now - 1000 - i,
      state: 'paused',
      received: 4e8,
      size: 1e9,
    })),
    ...many(200, (i) => ({
      id: `ep-${i}`,
      key: `tmdb:tv:50000:${1 + Math.floor(i / 20)}:${1 + (i % 20)}`,
      profile: 'main',
      title: series,
      season: 1 + Math.floor(i / 20),
      episode: 1 + (i % 20),
      name: `Chapter ${i + 1}`,
      at: now,
      state: 'paused',
      received: 1e8,
      size: 4e8,
    })),
  ]);
  await putKv(page, 'app:settings', SEEN_HINTS);
}

/** How many cards or cells the page has drawn. */
const drawn = (page: Page): Promise<number> =>
  page.locator('[data-testid^="card-library-"], [data-testid^="library-cell-"]').count();

/** Moves with `key` until `id` has the focus (at most `max` presses). */
async function focusTo(page: Page, id: string, key: string, max = 8): Promise<void> {
  for (let i = 0; i < max && (await focusedTestId(page)) !== id; i++) await press(page, key, 1, 250);
  expect(await focusedTestId(page)).toBe(id);
}

test.describe('TV size', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('L2. TV keys: the Library from the rail, the spotlight follows the focus, a title and back, a list on its page', async ({
    page,
  }) => {
    await openApp(page);
    let names: string[] = [];
    await restartWith(page, async () => {
      names = await seedWatchlist(page, 9);
      await seedList(page);
      await putKv(page, 'app:settings', SEEN_HINTS);
    });
    await openSection(page, 'library');
    // Only rows with something in them: the Watchlist, then the user's list.
    await expect(page.getByTestId('row-library-watchlist')).toContainText('Watchlist');
    await expect(page.getByTestId('row-library-l-lib1')).toContainText('Comedy night');
    await expect(page.getByTestId('row-library-continue')).toHaveCount(0);
    await expect(page.getByTestId('row-library-favourites')).toHaveCount(0);
    await expect.poll(() => focusedTestId(page)).toBe('card-library-watchlist-0');
    await expect(page.getByTestId('library-spotlight')).toContainText(names[0]!);
    await press(page, 'ArrowRight', 1, 500);
    await expect(page.getByTestId('library-spotlight')).toContainText(names[1]!);
    await shot(page, 'L2-tv-rows');
    // A title, and Back to the same card.
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('title-name')).toBeVisible();
    await press(page, 'Escape', 1, 600);
    await expect.poll(() => focusedTestId(page)).toBe('card-library-watchlist-1');
    // The last tile: the whole list, with its chips. They say what is set; the × takes it away.
    await focusTo(page, 'card-library-watchlist-9', 'ArrowRight', 9);
    await shot(page, 'L2-tv-view-all');
    await press(page, 'Enter', 1, 500);
    await expect(page.getByTestId('shelf-name')).toHaveText('Watchlist');
    await expect.poll(() => focusedTestId(page)).toBe('library-cell-0');
    await expect(page.getByTestId('library-cell-8')).toBeAttached();
    await shot(page, 'L2-tv-watchlist');
    await press(page, 'ArrowUp', 1, 300);
    expect(await focusedTestId(page)).toBe('library-f-kind');
    await focusTo(page, 'library-f-sort', 'ArrowRight');
    await press(page, 'Enter', 1, 400);
    expect(await focusedTestId(page)).toBe('library-sort-added');
    await press(page, 'ArrowDown', 1, 200);
    await press(page, 'Enter', 1, 300);
    await press(page, 'Escape', 1, 400);
    await expect.poll(() => focusedTestId(page)).toBe('library-f-sort');
    await expect(page.getByTestId('library-f-sort')).toHaveText('Title A–Z');
    await shot(page, 'L2-tv-sorted');
    await focusTo(page, 'library-f-clear', 'ArrowLeft');
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('library-f-clear')).toHaveCount(0);
    await expect(page.getByTestId('library-f-sort')).toHaveText('Sort');
    await press(page, 'Escape', 1, 500);
    await expect.poll(() => focusedTestId(page)).toBe('card-library-watchlist-9');
    // Down: the user's list, the same kind of row; its page has its menu.
    await press(page, 'ArrowDown', 1, 500);
    expect(await focusedTestId(page)).toBe('card-library-l-lib1-0');
    await focusTo(page, 'card-library-l-lib1-2', 'ArrowRight');
    await press(page, 'Enter', 1, 500);
    await expect(page.getByTestId('shelf-name')).toHaveText('Comedy night');
    await expect.poll(() => focusedTestId(page)).toBe('library-cell-0');
    await shot(page, 'L2-tv-list-open');
    // Deleted there: its page closes, its row is gone.
    await press(page, 'ArrowUp', 1, 300);
    expect(await focusedTestId(page)).toBe('library-edit');
    await press(page, 'Enter', 1, 400);
    await focusTo(page, 'list-delete', 'ArrowDown');
    await press(page, 'Enter', 1, 400);
    await focusTo(page, 'list-delete-confirm', 'ArrowRight');
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('screen-shelf')).toHaveCount(0);
    await expect(page.getByTestId('row-library-l-lib1')).toHaveCount(0);
    await expect.poll(() => focusedTestId(page)).toBe('card-library-watchlist-0');
    // Back: the menu.
    await press(page, 'Escape', 1, 400);
    expect(await focusedTestId(page)).toBe('menu-library');
  });

  test('L5. TV keys: Save makes a list from a title page and in the Library; an empty one is a line, a filled one a row, never on Home', async ({
    page,
  }) => {
    await openApp(page);
    await restartWith(page, () => putKv(page, 'app:settings', SEEN_HINTS));
    await openSection(page, 'library');
    await expect(page.getByTestId('library-empty')).toContainText('No titles yet');
    await expect.poll(() => focusedTestId(page)).toBe('library-find');
    await shot(page, 'L5-tv-empty');
    // A title from Home: Save, one list ticked; the picker stays open and the button says so.
    await openSection(page, 'home');
    await press(page, 'ArrowDown', 1, 400);
    await press(page, 'Enter', 1, 600);
    const name = (await page.getByTestId('title-name').textContent())!;
    await focusTo(page, 'title-save', 'ArrowRight');
    await expect(page.getByTestId('title-save')).toContainText('Save');
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('title-picker-lists')).toBeVisible();
    await expect(page.getByTestId('title-picker-list-0')).toContainText('Watchlist');
    await focusTo(page, 'title-picker-list-0', 'ArrowDown');
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('title-picker-list-0')).toHaveAttribute('aria-selected', 'true');
    await shot(page, 'L5-tv-picker');
    await press(page, 'Escape', 1, 400);
    expect(await focusedTestId(page)).toBe('title-save');
    await expect(page.getByTestId('title-save')).toContainText('Saved');
    // The Library: a new list under the rows, empty.
    await openSection(page, 'library');
    await expect.poll(() => focusedTestId(page)).toBe('card-library-watchlist-0');
    await press(page, 'ArrowDown', 1, 500);
    expect(await focusedTestId(page)).toBe('library-new');
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('list-name-dialog')).toBeVisible();
    if (!(await page.getByTestId('list-name-input').evaluate((e) => e === document.activeElement)))
      await press(page, 'Enter', 1, 300);
    await page.keyboard.type('Sunday films');
    await shot(page, 'L5-tv-new-list');
    // Done, then Create (the focus is on it).
    await press(page, 'Enter', 1, 300);
    await expect.poll(() => focusedTestId(page)).toBe('list-name-save');
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('list-name-dialog')).toHaveCount(0);
    await expect(page.getByTestId('library-line-0')).toContainText('Sunday films');
    expect(await focusedTestId(page)).toBe('library-new');
    await press(page, 'ArrowDown', 1, 300);
    expect(await focusedTestId(page)).toBe('library-line-0');
    await shot(page, 'L5-tv-new-empty');
    await press(page, 'Enter', 1, 500);
    await expect(page.getByTestId('library-empty')).toContainText('No titles yet');
    await expect.poll(() => focusedTestId(page)).toBe('library-edit');
    await press(page, 'Escape', 1, 500);
    await expect.poll(() => focusedTestId(page)).toBe('library-line-0');
    // The card's own menu saves it there too: a row like the others.
    await press(page, 'ArrowUp', 2, 400);
    expect(await focusedTestId(page)).toBe('card-library-watchlist-0');
    await press(page, 'm', 1, 400);
    await focusTo(page, 'library-card-save', 'ArrowUp');
    await shot(page, 'L5-tv-card-menu');
    await press(page, 'Enter', 1, 400);
    await focusTo(page, 'library-card-list-2', 'ArrowDown');
    await press(page, 'Enter', 1, 300);
    // And off the Watchlist, whose row goes: the focus is on the nearest.
    await focusTo(page, 'library-card-list-0', 'ArrowUp');
    await press(page, 'Enter', 1, 300);
    await press(page, 'Escape', 1, 600);
    await expect(page.getByTestId('row-library-watchlist')).toHaveCount(0);
    await expect(page.getByTestId('library-line-0')).toHaveCount(0);
    await expect(page.locator('[data-testid^="row-library-l"]').first()).toContainText('Sunday films');
    await expect.poll(() => focusedTestId(page)).toMatch(/^card-library-l.*-0$/);
    await expect(page.getByTestId('screen-library')).toContainText(name.replace(/^\[\w+\] /, '').slice(0, 8));
    // Home has no row for it.
    await openSection(page, 'home');
    await expect(page.getByTestId('screen-home')).toBeVisible();
    await expect(page.getByTestId('screen-home')).not.toContainText('Sunday films');
  });

  test('L6. TV keys: Continue watching in the Library: in progress newest first, OK plays, More info, Remove', async ({
    page,
  }) => {
    await openApp(page);
    let names = { series: '', film: '' };
    await restartWith(page, async () => {
      names = await seedContinue(page);
      await putKv(page, 'app:settings', SEEN_HINTS);
    });
    await openSection(page, 'library');
    await expect.poll(() => focusedTestId(page)).toBe('card-library-continue-0');
    await expect(page.getByTestId('card-library-continue-2')).toHaveCount(0);
    const grid = page.getByTestId('row-library-continue');
    await expect(page.getByTestId('card-library-continue-0')).toContainText(names.series);
    await expect(page.getByTestId('card-library-continue-0')).toContainText('S2 E5 · 23 min left');
    await expect(page.getByTestId('card-library-continue-1')).toContainText(names.film);
    await expect(page.getByTestId('card-library-continue-1')).toContainText('1 h 20 min left');
    await expect(page.getByTestId('library-spotlight')).toContainText(names.series);
    await shot(page, 'L6-tv-continue');
    // OK plays, as on Home (here: no source yet, so it says so).
    await press(page, 'Enter');
    await expect(page.getByText('Add a source first')).toBeVisible();
    await expect(page.getByTestId('library-card-actions')).toHaveCount(0);
    // Menu: Home's menu, More info second; it opens the series on the episode's season.
    await press(page, 'm', 1, 400);
    const sheet = page.getByTestId('library-card-actions');
    await expect(sheet).toContainText(names.series);
    const lines = await sheet
      .locator('[data-testid^="library-card-"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    expect(lines.filter((x) => x !== 'library-card-actions')).toEqual([
      'library-card-restart',
      'library-card-details',
      'library-card-save',
      'library-card-dismiss',
    ]);
    await shot(page, 'L6-tv-menu');
    for (let i = 0; i < 6 && (await focusedTestId(page)) !== 'library-card-details'; i++)
      await press(page, 'ArrowUp', 1, 200);
    expect(await focusedTestId(page)).toBe('library-card-details');
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('title-name')).toContainText(names.series);
    await expect(page.getByTestId('title-season-2')).toHaveAttribute('aria-selected', 'true');
    await shot(page, 'L6-tv-info');
    // Back: the same card.
    await press(page, 'Escape', 1, 600);
    await expect.poll(() => focusedTestId(page)).toBe('card-library-continue-0');
    // Held OK, Remove (its line has the focus): the film takes its place and the focus.
    await holdOk(page);
    await expect(page.getByTestId('library-card-dismiss')).toBeVisible();
    expect(await focusedTestId(page)).toBe('library-card-dismiss');
    await press(page, 'Enter', 1, 400);
    await expect(grid).not.toContainText(names.series);
    await expect(page.getByTestId('card-library-continue-1')).toHaveCount(0);
    await expect.poll(() => focusedTestId(page)).toBe('card-library-continue-0');
    await expect(page.getByTestId('card-library-continue-0')).toContainText(names.film);
    // The last one: nothing is left to show.
    await holdOk(page);
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('library-empty')).toContainText('No titles yet');
    await expect.poll(() => focusedTestId(page)).toBe('library-find');
    await shot(page, 'L6-tv-continue-emptied');
  });

  test('L8. TV keys: thousands of titles and forty lists: a short page, only what shows is drawn', async ({ page }) => {
    await openApp(page);
    await restartWith(page, () => seedMuch(page));
    const at = Date.now();
    await openSection(page, 'library');
    await expect(page.getByTestId('card-library-continue-0')).toBeVisible();
    test.info().annotations.push({ type: 'library opens, ms', description: String(Date.now() - at) });
    await expect(page.getByTestId('row-library-continue')).toContainText('1,000');
    await expect(page.getByTestId('row-library-watchlist')).toContainText('2,000');
    // The five lists used last have a row; the others are lines, after New list.
    await expect(page.locator('[data-testid^="row-library-l-many-"]:not([data-testid$="-all"])')).toHaveCount(5);
    await expect(page.getByTestId('library-line-34')).toBeAttached();
    await expect(page.getByTestId('library-line-0')).toContainText('List 5');
    await expect(page.getByTestId('library-line-0')).toContainText('300');
    expect(await drawn(page)).toBeLessThan(150);
    await shot(page, 'L8-tv-rows');
    // A series' downloads are one card, then a page of their own.
    await press(page, 'ArrowDown', 1, 400);
    await expect.poll(() => focusedTestId(page)).toBe('card-library-downloads-0');
    await expect(page.getByTestId('card-library-downloads-0')).toContainText('Series 50000');
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('shelf-name')).toHaveText('Series 50000');
    await expect(page.getByTestId('library-cell-0')).toContainText('S1 E1 · Chapter 1');
    expect(await drawn(page)).toBeLessThan(60);
    await shot(page, 'L8-tv-series');
    await press(page, 'Escape', 1, 500);
    // Every download: a row a title.
    await focusTo(page, 'card-library-downloads-30', 'ArrowRight', 31);
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('shelf-name')).toHaveText('Downloads');
    await expect(page.getByTestId('library-cell-0')).toContainText('Series 50000');
    await expect(page.getByTestId('library-cell-1')).toContainText('Kept 60000');
    await shot(page, 'L8-tv-downloads');
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('shelf-name')).toHaveText('Series 50000');
    await press(page, 'Escape', 2, 600);
    await expect.poll(() => focusedTestId(page)).toBe('card-library-downloads-30');
    // The whole Watchlist, sorted.
    await press(page, 'ArrowDown', 1, 500);
    await expect.poll(() => focusedTestId(page)).toMatch(/^card-library-watchlist-/);
    await focusTo(page, 'card-library-watchlist-30', 'ArrowRight', 31);
    await press(page, 'Enter', 1, 600);
    await expect.poll(() => focusedTestId(page)).toBe('library-cell-0');
    await press(page, 'ArrowDown', 30, 0);
    await quiet(page);
    expect(await drawn(page)).toBeLessThan(150);
    await shot(page, 'L8-tv-deep');
  });
});

test.describe('phone', () => {
  test.use(PHONE);

  test('L9. @phone Forty lists: the picker by use, a big list pulled down searches the Library', async ({ page }) => {
    await openApp(page);
    await restartWith(page, () => seedMuch(page));
    await page.getByTestId('menu-library').click();
    await expect(page.getByTestId('card-library-continue-0')).toBeVisible();
    await shot(page, 'L9-phone-rows');
    await page.getByTestId('library-new').scrollIntoViewIfNeeded();
    await quiet(page);
    await shot(page, 'L9-phone-lines');
    await page.getByTestId('library-line-0').click();
    await expect(page.getByTestId('shelf-name')).toContainText('List 5');
    await expect(page.getByTestId('library-cell-0')).toBeVisible();
    await shot(page, 'L9-phone-list');
    await holdTouch(page, 'library-cell-0');
    await page.getByTestId('library-card-save').click();
    await expect(page.getByTestId('library-card-list-2')).toContainText('List 0');
    // A tick does not move the lines under the finger.
    await page.getByTestId('library-card-list-4').click();
    await expect(page.getByTestId('library-card-list-4')).toContainText('List 2');
    await expect(page.getByTestId('library-card-list-4')).toHaveAttribute('aria-selected', 'true');
    await shot(page, 'L9-phone-picker');
    await page.getByTestId('sheet-close').last().click();
    await expect(page.getByTestId('library-card-lists')).toHaveCount(0);
    await page.waitForTimeout(800);
    await pullDown(page, 400, 560);
    await expect(page.getByTestId('search-scope')).toHaveText('Library');
    await page.getByTestId('search-input').fill('Saved 11999');
    await expect(page.getByTestId('card-search-row-lib-0')).toBeVisible();
    await shot(page, 'L9-phone-search');
  });

  test('L7. @phone Continue watching in the Library: a tap plays, held: More info and Remove, then empty; pull to search', async ({
    page,
  }) => {
    await openApp(page);
    let names = { series: '', film: '' };
    await restartWith(page, async () => {
      names = await seedContinue(page);
      await putKv(page, 'app:settings', SEEN_HINTS);
    });
    await page.getByTestId('menu-library').click();
    await expect(page.getByTestId('card-library-continue-0')).toContainText('S2 E5 · 23 min left');
    await expect(page.getByTestId('card-library-continue-1')).toContainText('1 h 20 min left');
    await shot(page, 'L7-phone-rows');
    // Its heading: all of them, as a grid.
    await page.getByTestId('row-library-continue-all').click();
    await expect(page.getByTestId('shelf-name')).toContainText('Continue watching');
    await expect(page.getByTestId('library-cell-1')).toContainText('1 h 20 min left');
    await shot(page, 'L7-phone-continue');
    // A tap plays (no source yet: it says so).
    await page.getByTestId('library-cell-1').click();
    await expect(page.getByText('Add a source first')).toBeVisible();
    // Held: More info opens the film's page; Back to the grid, then to the Library.
    await holdTouch(page, 'library-cell-1');
    await expect(page.getByTestId('library-card-details')).toBeVisible();
    await shot(page, 'L7-phone-menu');
    await page.getByTestId('library-card-details').click();
    await expect(page.getByTestId('title-name')).toContainText(names.film);
    await shot(page, 'L7-phone-info');
    await page.goBack();
    await expect(page.getByTestId('library-continue-grid')).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId('screen-shelf')).toHaveCount(0);
    // Pulled down from its top: Search on My library, which finds what is in progress.
    await page.waitForTimeout(800);
    await pullDown(page, 400, 560);
    await expect(page.getByTestId('search-scope')).toHaveText('Library');
    await page.getByTestId('search-input').fill(names.film.slice(0, 6));
    await expect(page.getByTestId('card-search-row-lib-0')).toBeVisible();
    await page.getByTestId('menu-library').click();
    // Removed, one by one: then the Library is empty.
    for (const name of [names.series, names.film]) {
      await holdTouch(page, 'card-library-continue-0');
      await page.getByTestId('library-card-dismiss').click();
      await expect(page.getByTestId('library-card-actions')).toHaveCount(0);
      await expect(page.getByTestId('screen-library')).not.toContainText(name);
    }
    await expect(page.getByTestId('library-empty')).toContainText('No titles yet');
    await shot(page, 'L7-phone-empty');
  });
});
