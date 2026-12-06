// Navigation as a user meets it: the phone bar (five tabs and the round search apart, drawn per device: the dock on the
// web, Material 3 under ?look=material; an iPhone's holds four, Settings being Home's gear, and is the system's own on
// iOS 26.1+, which cannot be drawn here: ?look=apple-glass draws the dock iPhones use before it), each section opening
// at its root, the TV rail (Search on top, Settings at the bottom), global Search ("Search everything") and the search
// scoped to Movies or Series, by taps on a phone and by keys on a TV; the Discover filters by keys in Movies and in Search;
// the first focus of a section whose catalog is slow. Mocks only; nothing here opens a stream.
import { expect, test } from './fixtures';
import { focusedTestId, mock, openApp, openSection, press, shot } from './helpers';

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;

/** A word of the first trending title of a type in the mock catalog: it finds that title and few others. */
async function aWord(type: 'movie' | 'tv'): Promise<string> {
  const r = (await (
    await fetch(`${mock()}/tmdb/3/trending/${type}/week?api_key=tmdb-test-key&language=en-US`)
  ).json()) as { results: { title?: string; name?: string }[] };
  const name = r.results[0]!.title ?? r.results[0]!.name!;
  return name.split(/\s+/).sort((a, b) => b.length - a.length)[0]!;
}

test.describe('phone', () => {
  test.use(PHONE);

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
    await expect(page.getByTestId('card-browse-trending-0')).toBeVisible();
  });
});

test.describe('TV', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('N11. keys: Movies › Filters › a genre and a sort › the grid of that type › a title › Back keeps them', async ({
    page,
  }) => {
    const asked: string[] = [];
    page.on('request', (r) => {
      const m = /api\.themoviedb\.org\/3\/(discover\/[a-z]+\?.*)$/.exec(r.url());
      if (m) asked.push(decodeURIComponent(m[1]!));
    });
    await openApp(page);
    await openSection(page, 'movies');
    await expect.poll(() => focusedTestId(page)).toBe('browse-play');
    // The header: Search, then Filters, which opens the grid on its filter chips.
    await press(page, 'ArrowUp', 1, 300);
    await press(page, 'ArrowRight', 1, 300);
    expect(await focusedTestId(page)).toBe('browse-filters');
    await press(page, 'Enter', 1, 600);
    await expect.poll(() => focusedTestId(page)).toBe('browse-f-genre');
    // Genre: the dialog on AND, Down to the genres, Right to Action (the mock's 28, "Azione"); it applies at once.
    await press(page, 'Enter', 1, 500);
    await expect(page.getByTestId('browse-dialog')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe('browse-genre-all');
    await press(page, 'ArrowDown', 1, 300);
    for (let i = 0; i < 6 && (await focusedTestId(page)) !== 'browse-genre-28'; i++) await press(page, 'ArrowRight');
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('browse-genre-28')).toHaveAttribute('aria-selected', 'true');
    await shot(page, 'N11-tv-filters');
    // Back closes the dialog, on its chip, which shows the genre; then Sort: Top rated.
    await press(page, 'Escape', 1, 400);
    await expect(page.getByTestId('browse-dialog')).toHaveCount(0);
    expect(await focusedTestId(page)).toBe('browse-f-genre');
    await expect(page.getByTestId('browse-f-genre')).toHaveText('Azione');
    await press(page, 'ArrowRight', 1, 300);
    await press(page, 'Enter', 1, 500);
    await press(page, 'ArrowRight', 1, 250);
    expect(await focusedTestId(page)).toBe('browse-sort-rated');
    await press(page, 'Enter', 1, 300);
    await press(page, 'Escape', 1, 400);
    await expect(page.getByTestId('browse-f-sort')).toHaveText('Top rated');
    await expect(page.getByTestId('browse-cell-0')).toBeVisible();
    expect(asked.some((q) => /^discover\/movie\?.*with_genres=28&.*sort_by=vote_average\.desc/.test(q))).toBe(true);
    expect(asked.some((q) => q.indexOf('discover/tv') === 0)).toBe(false);
    // Down to the grid, a title, Back: the same filters and poster.
    await press(page, 'ArrowDown', 1, 300);
    await press(page, 'ArrowRight', 1, 300);
    expect(await focusedTestId(page)).toBe('browse-cell-1');
    await shot(page, 'N11-tv-grid');
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await press(page, 'Escape', 1, 600);
    await expect.poll(() => focusedTestId(page)).toBe('browse-cell-1');
    await expect(page.getByTestId('browse-f-genre')).toHaveText('Azione');
    // Back leaves the grid for the first screen, on Filters.
    await press(page, 'Escape', 1, 600);
    await expect(page.getByTestId('browse-heading')).toHaveCount(0);
    await expect.poll(() => focusedTestId(page)).toBe('browse-filters');
  });

  test('N12. keys: Search › Series › Sort: Top rated › the filtered grid; Up to the filters, Back to the field; a query ranks', async ({
    page,
  }) => {
    const asked: string[] = [];
    page.on('request', (r) => {
      const m = /api\.themoviedb\.org\/3\/(discover\/[a-z]+\?.*)$/.exec(r.url());
      if (m) asked.push(decodeURIComponent(m[1]!));
    });
    await openApp(page);
    await openSection(page, 'search');
    await expect(page.getByTestId('card-search-row-trending-0')).toBeVisible();
    // The field has the focus; Down: the type (Movies), Right: Series; then Right to Sort.
    await press(page, 'ArrowDown', 1, 300);
    expect(await focusedTestId(page)).toBe('search-type-movie');
    await press(page, 'ArrowRight', 1, 250);
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('search-type-series')).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => asked.some((q) => /^discover\/tv\?/.test(q))).toBe(true);
    for (let i = 0; i < 4 && (await focusedTestId(page)) !== 'search-f-sort'; i++) await press(page, 'ArrowRight');
    await press(page, 'Enter', 1, 500);
    await press(page, 'ArrowRight', 1, 250);
    await press(page, 'Enter', 1, 300);
    await press(page, 'Escape', 1, 400);
    // A set filter: the chip says its value, the rows give way to the grid.
    await expect(page.getByTestId('search-f-sort')).toHaveText('Top rated');
    await expect(page.getByTestId('search-t-0')).toBeVisible();
    await expect(page.getByTestId('card-search-row-trending-0')).toHaveCount(0);
    expect(asked.some((q) => /^discover\/tv\?.*sort_by=vote_average\.desc/.test(q))).toBe(true);
    await press(page, 'ArrowDown', 1, 300);
    expect(await focusedTestId(page)).toBe('search-t-0');
    await shot(page, 'N12-tv-grid');
    await press(page, 'ArrowUp', 1, 300);
    expect(await focusedTestId(page)).toBe('search-f-sort');
    // Back: the grid goes to the filters, the filters to the field.
    await press(page, 'ArrowDown', 1, 300);
    await press(page, 'Escape', 1, 300);
    expect(await focusedTestId(page)).toBe('search-f-sort');
    await press(page, 'Escape', 1, 300);
    expect(await focusedTestId(page)).not.toMatch(/^search-/);
    // Down from the field: the chips, on the one last used.
    await press(page, 'ArrowDown', 1, 300);
    expect(await focusedTestId(page)).toBe('search-f-sort');
    await press(page, 'ArrowUp', 1, 300);
    // A query: rows of results, the best match first.
    const word = await aWord('movie');
    await page.getByTestId('search-input').fill(word);
    await expect(page.getByTestId('card-search-row-top-0')).toBeVisible();
    await expect(page.getByTestId('card-search-row-top-0')).toHaveAttribute('aria-label', new RegExp(word, 'i'));
    await expect(page.getByTestId('search-filters')).toHaveCount(0);
    await shot(page, 'N12-tv-typed');
  });

  test('N13. keys: Movies with a slow catalog waits for its first focus, then keys pressed at once reach the rows', async ({
    page,
  }) => {
    // Trending movies, the featured title's row, answers after Popular, as on a slow TV. Home's copy fails, so that the
    // catalog keeps none and Movies asks for its own.
    let opened = false;
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    await page.route(/api\.themoviedb\.org\/3\/trending\/movie\//, async (route) => {
      if (!opened) return route.abort();
      await gate;
      return route.fallback();
    });
    await openApp(page);
    opened = true;
    await openSection(page, 'movies');
    await expect(page.getByTestId('card-browse-popular-0')).toBeVisible();
    // No featured title yet: the focus stays on the menu, and never visits a row on its way to Play.
    await page.waitForTimeout(500);
    expect(await focusedTestId(page)).toBe('menu-movies');
    release();
    await expect.poll(() => focusedTestId(page), { intervals: [20] }).toBe('browse-play');
    await press(page, 'ArrowDown', 2);
    await press(page, 'ArrowRight', 2);
    expect(await focusedTestId(page)).toBe('card-browse-popular-2');
    await shot(page, 'N13-tv-slow-catalog');
  });
});
