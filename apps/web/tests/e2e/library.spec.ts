// The Watchlist and the Library as a user meets them: one name and a bookmark for saved titles (the title page's
// toggle with its toast, Home's Watchlist row); the Library section (the Watchlist's grid with the focused title's
// spotlight, My lists as covers that open their titles, Back closing a list, the poster kept when coming back); phones
// open Settings from Home's gear and an iPhone's Movies tab holds Series too. Keys like a remote at 1920×1080, touch at
// 390×844. Offline against the mocks (helpers.ts).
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

test.describe('TV size', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('L2. TV keys: the Library from the rail, the spotlight follows the focus, a title and back, My lists', async ({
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
});
