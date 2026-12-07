// The Library as a user meets it: the Watchlist's grid with the focused title's spotlight, My lists as covers that open
// their titles, Back closing a list, the poster kept when coming back; the user's own lists (made in the Library,
// filled from a title page, never on Home). Keys like a remote at 1920×1080. Offline against the mocks (helpers.ts).
import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import { SEEN_HINTS, focusedTestId, mock, openApp, openSection, press, putKv, restartWith, shot } from './helpers';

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
  });

  test('L5. TV keys: a new list in the Library, a title added from its page, in the list and not on Home', async ({
    page,
  }) => {
    await openApp(page);
    await openSection(page, 'library');
    await expect(page.getByTestId('library-empty')).toContainText('Your Watchlist is empty');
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
    await expect(page.getByText('Added to Sunday films')).toBeVisible();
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
    await expect(page.getByTestId('library-count')).toHaveText('1 title');
    await expect(page.getByTestId('library-grid')).toContainText(name.replace(/^\[\w+\] /, '').slice(0, 8));
    await shot(page, 'L5-tv-list-open');
  });
});
