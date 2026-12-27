// The Library as a user meets it: Continue watching first (every title in progress, a tap plays, a held card's menu
// with More info and Remove, its empty line), the Watchlist's grid with the focused title's spotlight, My lists as
// covers that open their titles, Back closing a list, the poster kept when coming back; the user's own lists (made in
// the Library, filled from a title page, never on Home). Keys like a remote at 1920×1080, and a phone's touch. Offline
// against the mocks (helpers.ts).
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

/** Moves with `key` until `id` has the focus (at most `max` presses). */
async function focusTo(page: Page, id: string, key: string, max = 8): Promise<void> {
  for (let i = 0; i < max && (await focusedTestId(page)) !== id; i++) await press(page, key, 1, 250);
  expect(await focusedTestId(page)).toBe(id);
}

test.describe('TV size', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('L2. TV keys: the Library from the rail, the spotlight follows the focus, a title and back, My lists', async ({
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
    await expect(page.getByTestId('screen-library')).toBeVisible();
    // It opens on Continue watching, empty here: its own line, the focus on its section. Right, OK: the Watchlist.
    await expect(page.getByTestId('library-empty')).toContainText('Nothing to continue');
    await expect.poll(() => focusedTestId(page)).toBe('library-continue');
    await shot(page, 'L2-tv-continue-empty');
    await press(page, 'ArrowRight', 1, 300);
    await press(page, 'Enter', 1, 400);
    await press(page, 'ArrowDown', 1, 400);
    await expect.poll(() => focusedTestId(page)).toBe('library-cell-0');
    await expect(page.getByTestId('library-cell-8')).toBeAttached();
    await expect(page.getByTestId('library-spotlight')).toContainText(names[0]!);
    await press(page, 'ArrowRight', 1, 500);
    expect(await focusedTestId(page)).toBe('library-cell-1');
    await expect(page.getByTestId('library-spotlight')).toContainText(names[1]!);
    await shot(page, 'L2-tv-watchlist');
    // The chips say what is set; the × takes it away.
    await focusTo(page, 'library-watchlist', 'ArrowUp');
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
    await expect.poll(() => focusedTestId(page)).toBe('library-f-kind');
    await press(page, 'ArrowDown', 1, 400);
    await focusTo(page, 'library-cell-1', 'ArrowLeft');
    // A title, and Back to the same poster.
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('title-name')).toBeVisible();
    await press(page, 'Escape', 1, 600);
    await expect.poll(() => focusedTestId(page)).toBe('library-cell-1');
    // Up to the sections, Right past Favourites to My lists: its cover; OK opens it, Back closes it onto its cover.
    await press(page, 'ArrowUp', 1, 300);
    expect(await focusedTestId(page)).toBe('library-watchlist');
    await press(page, 'ArrowRight', 2, 300);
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
    // An open list's menu, over its titles: deleted there, the lists again.
    await focusTo(page, 'library-list-0', 'ArrowRight');
    await press(page, 'Enter', 1, 300);
    await expect.poll(() => focusedTestId(page)).toBe('library-cell-0');
    await press(page, 'ArrowUp', 1, 300);
    expect(await focusedTestId(page)).toBe('library-edit');
    await press(page, 'Enter', 1, 400);
    await focusTo(page, 'list-delete', 'ArrowDown');
    await press(page, 'Enter', 1, 400);
    await focusTo(page, 'list-delete-confirm', 'ArrowRight');
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('library-empty')).toContainText('No lists yet');
    await expect.poll(() => focusedTestId(page)).toBe('library-new-empty');
  });

  test('L5. TV keys: a new list in the Library, a title added from its page, in the list and not on Home', async ({
    page,
  }) => {
    await openApp(page);
    await openSection(page, 'library');
    await page.getByTestId('library-watchlist').click();
    await expect(page.getByTestId('library-empty')).toContainText('No titles yet');
    // My lists: none yet; New list asks a name in a centred dialog.
    await page.getByTestId('library-lists').click();
    await expect(page.getByTestId('library-empty')).toContainText('No lists yet');
    await focusTo(page, 'library-new-empty', 'ArrowDown');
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
    await expect(page.getByTestId('library-list-0')).toContainText('Sunday films');
    // A title from Home: Add to list, the new list ticked; the picker stays open.
    await openSection(page, 'home');
    await press(page, 'ArrowDown', 1, 400);
    await press(page, 'Enter', 1, 600);
    const name = (await page.getByTestId('title-name').textContent())!;
    await focusTo(page, 'title-lists', 'ArrowRight');
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('title-picker-lists')).toBeVisible();
    const line = page.getByTestId('title-picker-list-2');
    await expect(line).toContainText('Sunday films');
    await focusTo(page, 'title-picker-list-2', 'ArrowDown');
    await press(page, 'Enter', 1, 300);
    await expect(line).toHaveAttribute('aria-selected', 'true');
    await shot(page, 'L5-tv-picker');
    await press(page, 'Escape', 1, 400);
    expect(await focusedTestId(page)).toBe('title-lists');
    // Home has no row for it.
    await press(page, 'Escape', 1, 600);
    await expect(page.getByTestId('screen-home')).toBeVisible();
    await expect(page.getByTestId('screen-home')).not.toContainText('Sunday films');
    // The Library's list holds it.
    await openSection(page, 'library');
    await page.getByTestId('library-lists').click();
    await page.getByTestId('library-list-0').click();
    await expect(page.getByTestId('library-cell-1')).toHaveCount(0);
    await expect(page.getByTestId('library-grid')).toContainText(name.replace(/^\[\w+\] /, '').slice(0, 8));
    await shot(page, 'L5-tv-list-open');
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
    await expect.poll(() => focusedTestId(page)).toBe('library-cell-0');
    await expect(page.getByTestId('library-continue')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('library-cell-2')).toHaveCount(0);
    const grid = page.getByTestId('library-continue-grid');
    await expect(page.getByTestId('library-cell-0')).toContainText(names.series);
    await expect(page.getByTestId('library-cell-0')).toContainText('S2 E5 · 23 min left');
    await expect(page.getByTestId('library-cell-1')).toContainText(names.film);
    await expect(page.getByTestId('library-cell-1')).toContainText('1 h 20 min left');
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
      'library-card-watchlist',
      'library-card-add-list',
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
    await expect.poll(() => focusedTestId(page)).toBe('library-cell-0');
    // Held OK, Remove (its line has the focus): the film takes its place and the focus.
    await holdOk(page);
    await expect(page.getByTestId('library-card-dismiss')).toBeVisible();
    expect(await focusedTestId(page)).toBe('library-card-dismiss');
    await press(page, 'Enter', 1, 400);
    await expect(grid).not.toContainText(names.series);
    await expect(page.getByTestId('library-cell-1')).toHaveCount(0);
    await expect.poll(() => focusedTestId(page)).toBe('library-cell-0');
    await expect(page.getByTestId('library-cell-0')).toContainText(names.film);
    // The last one: its empty line, the focus on the sections.
    await holdOk(page);
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('library-empty')).toContainText('Nothing to continue');
    await expect.poll(() => focusedTestId(page)).toBe('library-continue');
    await shot(page, 'L6-tv-continue-emptied');
  });
});

test.describe('phone', () => {
  test.use(PHONE);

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
    await expect(page.getByTestId('library-continue')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('library-cell-0')).toContainText('S2 E5 · 23 min left');
    await expect(page.getByTestId('library-cell-1')).toContainText('1 h 20 min left');
    await shot(page, 'L7-phone-continue');
    // A tap plays (no source yet: it says so).
    await page.getByTestId('library-cell-1').click();
    await expect(page.getByText('Add a source first')).toBeVisible();
    // Held: More info opens the film's page; Back to the Library.
    await holdTouch(page, 'library-cell-1');
    await expect(page.getByTestId('library-card-details')).toBeVisible();
    await shot(page, 'L7-phone-menu');
    await page.getByTestId('library-card-details').click();
    await expect(page.getByTestId('title-name')).toContainText(names.film);
    await shot(page, 'L7-phone-info');
    await page.goBack();
    await expect(page.getByTestId('library-continue-grid')).toBeVisible();
    // Pulled down from its top: Search on My library, which finds what is in progress.
    await page.waitForTimeout(800);
    await pullDown(page, 400, 560);
    await expect(page.getByTestId('search-scope')).toHaveText('Library');
    await page.getByTestId('search-input').fill(names.film.slice(0, 6));
    await expect(page.getByTestId('card-search-row-lib-0')).toBeVisible();
    await page.getByTestId('menu-library').click();
    // Removed, one by one: then its empty line.
    for (const name of [names.series, names.film]) {
      await holdTouch(page, 'library-cell-0');
      await page.getByTestId('library-card-dismiss').click();
      await expect(page.getByTestId('library-card-actions')).toHaveCount(0);
      await expect(page.getByTestId('screen-library')).not.toContainText(name);
    }
    await expect(page.getByTestId('library-empty')).toContainText('Nothing to continue');
    await shot(page, 'L7-phone-continue-empty');
  });
});
