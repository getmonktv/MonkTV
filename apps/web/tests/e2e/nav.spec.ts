// Navigation as a user meets it: the phone bar (Home, Browse, TV, Library and Search apart at its end, drawn per device:
// the dock on the web, Material 3 under ?look=material; the system's own on iOS 26.1+, which cannot be drawn here:
// ?look=apple-glass draws the dock iPhones use before it), Browse's Movies | Series words keeping each side (a swipe
// never switches), the one Search (its button always on everything; a phone page pulled down from its top scopes it:
// its removable chip, "Also in", recent searches per scope), the TV rail (Search on top, Settings at the bottom), by
// taps on a phone and by keys on a TV; the Discover filters by keys in Movies and in Search; the first focus of a
// section whose catalog is slow. Mocks only; nothing here opens a stream.
import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import {
  focusedTestId,
  getKv,
  mock,
  openApp,
  openSection,
  press,
  pullDown,
  putKv,
  restartWith,
  saveSettings,
  shot,
} from './helpers';

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;

/** A word of the first trending title of a type in the mock catalog: it finds that title and few others. */
async function aWord(type: 'movie' | 'tv'): Promise<string> {
  const r = (await (
    await fetch(`${mock()}/tmdb/3/trending/${type}/week?api_key=tmdb-test-key&language=en-US`)
  ).json()) as { results: { title?: string; name?: string }[] };
  const name = r.results[0]!.title ?? r.results[0]!.name!;
  return name.split(/\s+/).sort((a, b) => b.length - a.length)[0]!;
}

/** The first popular film's longest word, set by `seedLibraryList`. */
const LIST_WORD = { value: '' };

/** A list of the user's own with the mock's first two popular films (the app restarts with it). */
async function seedLibraryList(page: Page): Promise<void> {
  const res = (await (
    await fetch(`${mock()}/tmdb/3/movie/popular?api_key=tmdb-test-key&language=en-US&page=1`)
  ).json()) as { results: Array<Record<string, unknown>> };
  const films = res.results.slice(0, 2);
  LIST_WORD.value = (films[0]!.title as string).split(/\s+/).sort((a, b) => b.length - a.length)[0]!;
  await restartWith(page, () =>
    putKv(page, 'app:lists', [
      { id: 'favourites', name: '', items: [] },
      {
        id: 'l-nav1',
        name: 'Weekend',
        items: films.map((r, i) => ({
          at: Date.now() - i * 1000,
          title: { id: `tmdb:movie:${r.id}`, type: 'movie', tmdb: r.id, name: r.title },
        })),
      },
    ]),
  );
}

test.describe('tablet', () => {
  test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true });

  /** The buttons in view smaller than a finger (40 px on their short side). */
  const small = (page: Page): Promise<string[]> =>
    page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('[role=button],[role=tab]'))
        .map((e) => ({ id: e.dataset.testid ?? e.ariaLabel ?? '?', r: e.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && r.bottom > 0 && r.top < innerHeight && Math.max(r.width, r.height) < 40)
        .map(({ id, r }) => `${id} ${Math.round(r.width)}x${Math.round(r.height)}`),
    );

  test('N18. a tablet on its side has the rail, upright the phone bar, where it was; nothing is too small to touch', async ({
    page,
  }) => {
    await openApp(page);
    await expect(page.getByTestId('menu-movies')).toBeVisible();
    expect(await small(page)).toEqual([]);
    const play = (await page.getByTestId('home-play').boundingBox())!;
    expect(play.height).toBeGreaterThanOrEqual(44);
    await page.getByTestId('menu-movies').click();
    await expect(page.getByTestId('screen-browse')).toBeVisible();
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(page.getByTestId('menu-browse')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('screen-browse')).toBeVisible();
    await shot(page, 'N18-tablet-upright');
    await page.setViewportSize({ width: 1024, height: 768 });
    await expect(page.getByTestId('menu-movies')).toHaveAttribute('aria-selected', 'true');
    // A title: its text ends before its picture starts.
    await page.getByTestId('menu-home').click();
    await page.getByTestId('home-info').click();
    const text = (await page.getByTestId('title-overview').boundingBox())!;
    const art = (await page.getByTestId('title-box').boundingBox())!;
    expect(text.x + text.width).toBeLessThanOrEqual(art.x);
    await shot(page, 'N18-tablet-title');
  });

  test('N19. a phone on its side shows a title’s name and Play without scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await openApp(page);
    await page.getByTestId('home-info').click();
    const play = page.getByTestId('title-play');
    await expect(play).toBeVisible();
    const bar = (await page.getByTestId('tabs').boundingBox())!;
    const box = (await play.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
    await shot(page, 'N19-title-landscape');
  });
});

test.describe('phone', () => {
  test.use(PHONE);

  test('N1. @phone the bar: Home, Browse, TV, Library and Search apart; Browse switches Movies | Series only with its words and keeps each side', async ({
    page,
    browserName,
  }) => {
    await openApp(page);
    for (const id of ['home', 'browse', 'tv', 'library', 'search'])
      await expect(page.getByTestId(`menu-${id}`)).toBeVisible();
    for (const id of ['movies', 'series', 'settings']) await expect(page.getByTestId(`menu-${id}`)).toHaveCount(0);
    // Search: a circle apart, after the bar's last tab.
    const last = (await page.getByTestId('menu-library').boundingBox())!;
    const bubble = (await page.getByTestId('menu-search').boundingBox())!;
    expect(bubble.x).toBeGreaterThan(last.x + last.width + 4);
    expect(Math.abs(bubble.width - bubble.height)).toBeLessThan(2);
    await shot(page, 'N1-phone-bar');

    await page.getByTestId('menu-browse').click();
    const movies = page.getByTestId('browse-side-movie');
    const series = page.getByTestId('browse-side-series');
    await expect(movies.getByTestId('card-browse-movie-trending-0')).toBeVisible();
    await expect(page.getByTestId('menu-browse')).toHaveAttribute('aria-selected', 'true');
    await shot(page, 'N1-phone-browse-movies');
    // The words: Series, then Movies again. The page shown is opaque and on top; the other one stays mounted, hidden.
    const scroller = (side: 'movie' | 'series') => page.getByTestId(`browse-${side}-scroll`);
    const shows = async (side: 'movie' | 'series') => {
      await expect(page.getByTestId(`browse-to-${side}`)).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByTestId(`browse-side-${side}`)).toHaveCSS('opacity', '1');
      await expect(page.getByTestId(`browse-side-${side === 'movie' ? 'series' : 'movie'}`)).toHaveCSS('opacity', '0');
    };
    await page.getByTestId('browse-to-series').click();
    await expect(series.getByTestId('card-browse-series-trending-0')).toBeInViewport();
    await shows('series');
    // No sideways slide: both pages sit in the same place.
    const at = async (side: 'movie' | 'series') => (await page.getByTestId(`browse-side-${side}`).boundingBox())!.x;
    expect(await at('series')).toBe(await at('movie'));
    await shot(page, 'N1-phone-browse-series');
    await page.getByTestId('browse-to-movie').click();
    await shows('movie');
    // Only the words switch sides: a finger swiping sideways anywhere on the page (the words' band, the billboard's
    // art, a row's posters), either way, never changes the side, and a row keeps its own swipe. Touch gestures come
    // only through Chromium's CDP: WebKit (e2e:iphone) checks the words alone.
    const cdp = browserName === 'chromium' ? await page.context().newCDPSession(page) : undefined;
    /** A finger across the page at y: to the left (towards Series, as the old swipe went) or to the right. */
    const swipe = async (y: number, way: 'left' | 'right') => {
      await cdp!.send('Input.synthesizeScrollGesture', {
        x: way === 'left' ? 330 : 60,
        y: Math.round(y),
        xDistance: way === 'left' ? -270 : 270,
        speed: 2000,
        gestureSourceType: 'touch',
        preventFling: true,
      });
      await page.waitForTimeout(400);
    };
    /** A third of the way down a side's billboard: its art, above the title and the buttons. */
    const artY = async (side: 'movie' | 'series') => {
      const b = (await page.getByTestId(`browse-${side}-billboard`).boundingBox())!;
      return b.y + b.height / 3;
    };
    if (cdp) {
      const card = movies.getByTestId('card-browse-movie-trending-0');
      await expect(card).toBeInViewport();
      const box = (await card.boundingBox())!;
      for (const y of [20, await artY('movie')]) {
        await swipe(y, 'left');
        await shows('movie');
      }
      await swipe(box.y + box.height / 2, 'left');
      await shows('movie');
      expect((await card.boundingBox())!.x).toBeLessThan(box.x - 50);
    }
    // Movies scrolled down, the words to Series (from its top), and back: Movies where it was left.
    await page.waitForTimeout(800);
    await scroller('movie').evaluate((el) => {
      el.scrollTop = 900;
    });
    await page.waitForTimeout(300);
    const kept = await scroller('movie').evaluate((el) => el.scrollTop);
    expect(kept).toBeGreaterThan(500);
    await page.getByTestId('browse-to-series').click();
    await shows('series');
    expect(await scroller('series').evaluate((el) => el.scrollTop)).toBe(0);
    if (cdp) {
      // The other way, from Series: still the side shown.
      for (const y of [20, await artY('series')]) {
        await swipe(y, 'right');
        await shows('series');
      }
    }
    await page.getByTestId('browse-to-movie').click();
    await shows('movie');
    expect(await scroller('movie').evaluate((el) => el.scrollTop)).toBe(kept);
    // Back from a title: the side and its place.
    await page.getByTestId('browse-to-series').click();
    await shows('series');
    await series.getByTestId('card-browse-series-trending-1').click();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId('browse-side-series').getByTestId('card-browse-series-trending-1')).toBeInViewport();
    await shows('series');
    // No per-page search: Browse's header has the switch only, the filter chips under the billboard.
    await expect(page.locator('[data-testid="browse-search"], [data-testid="browse-q"]')).toHaveCount(0);
  });

  test('N15. @phone Browse: the rows with no filter, one grid once any filter or sort is chosen (Popular too), the rows again after Clear; each side its own; the switch legible over the art', async ({
    page,
  }) => {
    await openApp(page);
    await page.getByTestId('menu-browse').click();
    const movies = page.getByTestId('browse-side-movie');
    const series = page.getByTestId('browse-side-series');
    await expect(movies.getByTestId('card-browse-movie-trending-0')).toBeVisible();
    // No round Filters button: the chips are the filters, the Sort chip unset.
    await expect(page.getByTestId('browse-movie-filters')).toBeVisible();
    await expect(movies.getByTestId('browse-movie-f-sort')).toHaveText('Sort');
    await expect(movies.getByTestId('browse-movie-play')).toBeVisible();
    // The words over the art: each one holds against the band under it at 4.5:1 or more (the art, worst case white,
    // under it), and the chosen one has the stroke.
    const contrast = await page.getByTestId('browse-switch').evaluate((band) => {
      const rgb = (c: string): number[] => (c.match(/[\d.]+/g) ?? []).map(Number);
      const over = (top: string, under: number[]): number[] => {
        const [r, g, b, a = 1] = rgb(top);
        return [r!, g!, b!].map((v, i) => v * a + under[i]! * (1 - a));
      };
      const lum = (c: number[]): number => {
        const l = c.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * l[0]! + 0.7152 * l[1]! + 0.0722 * l[2]!;
      };
      const ratio = (a: number[], b: number[]): number => {
        const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
        return (x! + 0.05) / (y! + 0.05);
      };
      return Array.from(band.querySelectorAll('[role="tab"]')).map((tab) => {
        const text = Array.from(tab.querySelectorAll('div')).find((d) => d.textContent && !d.children.length)!;
        let under: Element = text;
        while (getComputedStyle(under).backgroundColor === 'rgba(0, 0, 0, 0)') under = under.parentElement!;
        const fill = over(getComputedStyle(under).backgroundColor, [255, 255, 255]);
        return ratio(over(getComputedStyle(text).color, fill), fill);
      });
    });
    await expect(page.getByTestId('browse-to-movie').locator('svg')).toHaveCount(1);
    await expect(page.getByTestId('browse-to-series').locator('svg')).toHaveCount(0);
    expect(contrast).toHaveLength(2);
    for (const c of contrast) expect(c).toBeGreaterThanOrEqual(4.5);
    await shot(page, 'N15-phone-browse-rows');

    // Sort: Top rated. The page is one grid of it: no billboard, no rows.
    await movies.getByTestId('browse-movie-f-sort').click();
    await page.getByTestId('browse-movie-sort-rated').click();
    await expect(movies.getByTestId('browse-movie-cell-0')).toBeVisible();
    await expect(movies.getByTestId('browse-movie-play')).toHaveCount(0);
    await expect(movies.getByTestId('card-browse-movie-trending-0')).toHaveCount(0);
    await shot(page, 'N15-phone-browse-sheet', false);
    // Popular, picked by hand, is a choice too: still the grid.
    await page.getByTestId('browse-movie-sort-popular').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('browse-movie-dialog')).toHaveCount(0);
    await expect(movies.getByTestId('browse-movie-f-sort')).toHaveText('Popular');
    await expect(movies.getByTestId('browse-movie-cell-0')).toBeVisible();
    await expect(movies.getByTestId('card-browse-movie-trending-0')).toHaveCount(0);
    await shot(page, 'N15-phone-browse-grid');
    // Series keeps its own: no filter, its rows.
    await page.getByTestId('browse-to-series').click();
    await expect(series.getByTestId('card-browse-series-trending-0')).toBeInViewport();
    await expect(series.getByTestId('browse-series-f-sort')).toHaveText('Sort');
    await page.getByTestId('browse-to-movie').click();
    // Clear: the rows and the billboard again, the Sort chip unset.
    await movies.getByTestId('browse-movie-f-clear').click();
    await expect(movies.getByTestId('card-browse-movie-trending-0')).toBeVisible();
    await expect(movies.getByTestId('browse-movie-play')).toBeVisible();
    await expect(movies.getByTestId('browse-movie-f-sort')).toHaveText('Sort');
    await expect(movies.getByTestId('browse-movie-cell-0')).toHaveCount(0);
  });

  test('N16. @phone Search on Series: the rows with no filter; Top rated, then Popular picked by hand: one grid; Clear: the rows again', async ({
    page,
  }) => {
    await openApp(page);
    await page.getByTestId('menu-search').click();
    await page.getByTestId('search-type-series').click();
    await expect(page.getByTestId('card-search-row-trending-0')).toBeVisible();
    await expect(page.getByTestId('search-f-sort')).toHaveText('Sort');
    await expect(page.getByTestId('search-f-clear')).toHaveCount(0);
    await page.getByTestId('search-f-sort').click();
    await page.getByTestId('search-sort-rated').click();
    await expect(page.getByTestId('search-t-0')).toBeVisible();
    await expect(page.getByTestId('card-search-row-trending-0')).toHaveCount(0);
    await page.getByTestId('search-sort-popular').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('search-dialog')).toHaveCount(0);
    await expect(page.getByTestId('search-f-sort')).toHaveText('Popular');
    await expect(page.getByTestId('search-t-0')).toBeVisible();
    await expect(page.getByTestId('card-search-row-trending-0')).toHaveCount(0);
    // Clear is in view without a swipe: the first chip after the type.
    await expect(page.getByTestId('search-f-clear')).toBeInViewport();
    await shot(page, 'N16-phone-search-grid');
    await page.getByTestId('search-f-clear').click();
    await expect(page.getByTestId('card-search-row-trending-0')).toBeVisible();
    await expect(page.getByTestId('search-t-0')).toHaveCount(0);
    await expect(page.getByTestId('search-f-sort')).toHaveText('Sort');
    await shot(page, 'N16-phone-search-rows');
  });

  test("N2. @phone Search's button always searches everything; a page pulled down scopes it (a chip, × everything); recents per scope", async ({
    page,
  }) => {
    const word = await aWord('tv');
    await openApp(page);
    // Home: everything, no chip.
    await page.getByTestId('menu-search').click();
    await expect(page.getByTestId('screen-search')).toBeVisible();
    await expect(page.getByTestId('search-scope')).toHaveCount(0);
    // Browse on Series, the button: everything still; a search kept there.
    await page.getByTestId('menu-browse').click();
    await page.getByTestId('browse-to-series').click();
    await expect(page.getByTestId('card-browse-series-trending-0')).toBeVisible();
    await page.getByTestId('menu-search').click();
    await expect(page.getByTestId('search-scope')).toHaveCount(0);
    await page.getByTestId('search-input').fill(word);
    await expect(page.getByTestId('card-search-row-top-0')).toBeVisible();
    await page.getByTestId('search-input').press('Enter');
    await page.getByTestId('search-input').fill('');
    await expect(page.getByTestId('search-recent-0')).toHaveText(word);
    // Browse on Series pulled down: Series, Discover on series, its own recent searches (none yet).
    await page.getByTestId('menu-browse').click();
    await expect(page.getByTestId('card-browse-series-trending-0')).toBeInViewport();
    await page.waitForTimeout(800);
    await pullDown(page, 400, 560);
    await expect(page.getByTestId('search-scope')).toHaveText('Series');
    await expect(page.getByTestId('search-type-series')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('search-recent')).toHaveCount(0);
    await page.getByTestId('search-input').fill(word);
    await expect(page.getByTestId('card-search-row-series-0')).toHaveAttribute('aria-label', new RegExp(word, 'i'));
    await expect(page.getByTestId('card-search-row-movies-0')).toHaveCount(0);
    await expect(page.getByTestId('card-search-row-top-0')).toHaveCount(0);
    await shot(page, 'N2-phone-search-series');
    // Search's button on a scoped Search: everything, the same query.
    await page.getByTestId('menu-search').click();
    await expect(page.getByTestId('search-scope')).toHaveCount(0);
    await expect(page.getByTestId('search-input')).toHaveValue(word);
    await expect(page.getByTestId('card-search-row-top-0')).toBeVisible();
    await shot(page, 'N2-phone-search-button-unscopes');
    // Pulled down again, then ×: everything, with everything's recent searches.
    await page.getByTestId('menu-browse').click();
    await expect(page.getByTestId('card-browse-series-trending-0')).toBeInViewport();
    await page.waitForTimeout(800);
    await pullDown(page, 400, 560);
    await expect(page.getByTestId('search-scope')).toHaveText('Series');
    await page.getByTestId('search-scope').click();
    await expect(page.getByTestId('search-scope')).toHaveCount(0);
    await page.getByTestId('search-input').fill('');
    await expect(page.getByTestId('search-recent-0')).toHaveText(word);
    // TV, the button: everything.
    await page.getByTestId('menu-tv').click();
    await expect(page.getByTestId('screen-tv')).toBeVisible();
    await expect(page.getByTestId('tv-search')).toHaveCount(0);
    await page.getByTestId('menu-search').click();
    await expect(page.getByTestId('search-scope')).toHaveCount(0);
    await expect(page.getByTestId('search-recent-0')).toHaveText(word);
  });

  test('N17. @phone Library: the bar\'s Search opens on everything; the page pulled down opens it on My library, "Also in" one tap away', async ({
    page,
  }) => {
    await openApp(page);
    await seedLibraryList(page);
    await page.getByTestId('menu-library').click();
    await expect(page.getByTestId('screen-library')).toBeVisible();
    await expect(page.locator('[data-testid="library-search"], [data-testid="library-q"]')).toHaveCount(0);
    await page.getByTestId('menu-search').click();
    await expect(page.getByTestId('screen-search')).toBeVisible();
    await expect(page.getByTestId('search-scope')).toHaveCount(0);
    await shot(page, 'N17-phone-search-from-library');
    // A list of the user's pulled down: My library first; "Also in" for the rest.
    await page.getByTestId('menu-library').click();
    await page.getByTestId('library-lists').click();
    await page.getByTestId('library-list-0').click();
    await expect(page.getByTestId('library-cell-0')).toBeVisible();
    await page.waitForTimeout(800);
    await pullDown(page, 400, 560);
    await expect(page.getByTestId('search-scope')).toHaveText('Library');
    await page.getByTestId('search-input').fill(LIST_WORD.value);
    await expect(page.getByTestId('card-search-row-lib-0')).toBeVisible();
    await expect(page.getByTestId('search-also-movie')).toBeVisible();
    await shot(page, 'N17-phone-search-library');
    await page.getByTestId('search-also-movie').click();
    await expect(page.getByTestId('search-scope')).toHaveText('Movies');
    await expect(page.getByTestId('card-search-row-movies-0')).toBeVisible();
    await expect(page.getByTestId('search-also-library')).toBeVisible();
    // An empty section and the lists' covers pull down too: My library.
    await page.getByTestId('menu-library').click();
    await page.getByTestId('library-favourites').click();
    await expect(page.getByTestId('library-empty')).toBeVisible();
    await shot(page, 'N17-phone-library-empty');
    await pullDown(page, 400, 560);
    await expect(page.getByTestId('search-scope')).toHaveText('Library');
    await shot(page, 'N17-phone-search-from-empty');
    await page.getByTestId('menu-library').click();
    await page.getByTestId('library-lists').click();
    await expect(page.getByTestId('library-list-0')).toBeVisible();
    await page.waitForTimeout(800);
    await pullDown(page, 400, 560);
    await expect(page.getByTestId('search-scope')).toHaveText('Library');
  });

  test('N3. a phone page pulled down from its top opens Search, scoped to it; told once', async ({ page }) => {
    await openApp(page);
    // The hint, the first time a section's page shows on this profile.
    await saveSettings(page, { hints: ['home-hold', 'tv-hold', 'player-gestures', 'order-hold', 'live-keys'] });
    await expect(page.getByTestId('home-play')).toBeVisible();
    const tip = page.getByTestId('toast-tip');
    await expect(tip).toContainText('Pull down to search');
    await shot(page, 'N3-phone-pull-hint', false);
    // Within its 8 s it takes the tap: nothing under it opens. Seen only then, never again.
    expect(((await getKv<{ hints: string[] }>(page, 'app:settings'))?.hints ?? []).includes('pull-search')).toBe(false);
    // Only the card takes the touch: beside it, the page gets it.
    const beside = await tip.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return !!document.elementFromPoint(r.left / 2, r.top + r.height / 2)?.closest('[aria-live]');
    });
    expect(beside).toBe(false);
    await tip.tap();
    await expect(tip).toHaveCount(0);
    await expect(page.getByTestId('screen-home')).toBeVisible();
    await expect(page.getByTestId('screen-title')).toHaveCount(0);
    await expect
      .poll(async () => (await getKv<{ hints: string[] }>(page, 'app:settings'))?.hints)
      .toContain('pull-search');
    const drag = (from: number, to: number, held?: () => Promise<void>) => pullDown(page, from, to, held);
    // A short pull: nothing.
    await drag(300, 340);
    await page.waitForTimeout(400);
    await expect(page.getByTestId('screen-home')).toBeVisible();
    // Past the threshold: the magnifier shows while the finger holds; let go, Search, everything (from Home).
    await drag(300, 460, async () => {
      await expect(page.getByTestId('pull-search')).toBeVisible();
      await shot(page, 'N3-phone-pull-armed', false);
    });
    await expect(page.getByTestId('screen-search')).toBeVisible();
    // The keyboard is up. The × empties the field and stays on it.
    const field = page.getByTestId('search-input');
    await expect(field).toBeFocused();
    await expect(page.getByTestId('search-input-clear')).toHaveCount(0);
    await field.fill('zz');
    await page.getByTestId('search-input-clear').click();
    await expect(field).toHaveValue('');
    await expect(field).toBeFocused();
    await expect(page.getByTestId('search-scope')).toHaveCount(0);
    // From Browse's Series: Search on Series.
    await page.getByTestId('menu-browse').click();
    await page.getByTestId('browse-to-series').click();
    await expect(page.getByTestId('card-browse-series-trending-0')).toBeInViewport();
    await page.waitForTimeout(800);
    await drag(400, 560);
    await expect(page.getByTestId('search-scope')).toHaveText('Series');
    // A page scrolled down does not pull: the finger scrolls it. (Browse from the bar: on the side last shown.)
    await page.getByTestId('menu-browse').click();
    const series = page.getByTestId('browse-series-scroll');
    await expect(page.getByTestId('card-browse-series-trending-0')).toBeInViewport();
    await page.waitForTimeout(800);
    await series.evaluate((el) => {
      el.scrollTop = 900;
    });
    await page.waitForTimeout(300);
    await drag(400, 560);
    await page.waitForTimeout(500);
    await expect(page.getByTestId('screen-browse')).toBeVisible();
    await expect(page.getByTestId('screen-search')).toHaveCount(0);
  });
});

test.describe('TV', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('N14. a mouse hides the focus ring until the next key (as :focus-visible): the focus stays where it was', async ({
    page,
  }) => {
    await openApp(page);
    await press(page, 'ArrowRight');
    const focused = await focusedTestId(page);
    expect(focused).not.toBeNull();
    // A press of the mouse on nothing (the page's top edge): no ring, nothing moved.
    await page.mouse.click(960, 2);
    await expect.poll(() => focusedTestId(page)).toBeNull();
    // The next key shows the ring again, from where the focus was.
    await press(page, 'ArrowLeft');
    await expect.poll(() => focusedTestId(page)).not.toBeNull();
  });

  test('N11. keys: Movies › its chips › a genre and a sort: one grid on the page › a title › Back keeps them › Clear: the rows again', async ({
    page,
  }) => {
    const asked: string[] = [];
    page.on('request', (r) => {
      const m = /api\.themoviedb\.org\/3\/(discover\/[a-z]+\?.*)$/.exec(r.url());
      if (m) asked.push(decodeURIComponent(m[1]!));
    });
    await openApp(page);
    await openSection(page, 'movies');
    await expect.poll(() => focusedTestId(page)).toMatch(/^browse-(play|info)$/); // More info where the title is still to come
    // The header: the name and the chips, no Filters button; the Sort chip unset.
    await expect(page.getByTestId('browse-f-sort')).toHaveText('Sort');
    await shot(page, 'N11-tv-rows');
    await press(page, 'ArrowUp', 1, 300);
    for (let i = 0; i < 8 && (await focusedTestId(page)) !== 'browse-f-genre'; i++) await press(page, 'ArrowLeft');
    expect(await focusedTestId(page)).toBe('browse-f-genre');
    // Genre: the dialog on its first genre, Right to Action (the mock's 28, "Azione"); it applies at once and
    // the page turns into the grid behind the dialog.
    await press(page, 'Enter', 1, 500);
    await expect(page.getByTestId('browse-dialog')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toMatch(/^browse-genre-\d+$/);
    // All or any of them: asked from the second genre on.
    await expect(page.getByTestId('browse-genre-all')).toHaveCount(0);
    for (let i = 0; i < 6 && (await focusedTestId(page)) !== 'browse-genre-28'; i++) await press(page, 'ArrowRight');
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('browse-genre-28')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('browse-info')).toHaveCount(0);
    await shot(page, 'N11-tv-filters');
    // Back closes the dialog, on its chip, which shows the genre; then Sort: Top rated.
    await press(page, 'Escape', 1, 400);
    await expect(page.getByTestId('browse-dialog')).toHaveCount(0);
    expect(await focusedTestId(page)).toBe('browse-f-genre');
    await expect(page.getByTestId('browse-f-genre')).toHaveText('Azione');
    await press(page, 'ArrowRight', 1, 300);
    await press(page, 'Enter', 1, 500);
    for (let i = 0; i < 3 && (await focusedTestId(page)) !== 'browse-sort-rated'; i++) await press(page, 'ArrowRight');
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
    // Up to the chips, to Clear (first once a filter is set), OK: the rows and the billboard again.
    await press(page, 'ArrowUp', 1, 300);
    for (let i = 0; i < 8 && (await focusedTestId(page)) !== 'browse-f-clear'; i++) await press(page, 'ArrowLeft');
    expect(await focusedTestId(page)).toBe('browse-f-clear');
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('browse-info')).toBeVisible();
    await expect(page.getByTestId('browse-cell-0')).toHaveCount(0);
    await expect(page.getByTestId('browse-f-sort')).toHaveText('Sort');
    await expect.poll(() => focusedTestId(page)).toBe('browse-f-genre');
  });

  test("N4. keys: the rail's Search always searches everything (from Movies, from Library); pressed on Search it keeps it", async ({
    page,
  }) => {
    await openApp(page);
    await openSection(page, 'movies');
    await expect.poll(() => focusedTestId(page)).toMatch(/^browse-(play|info)$/); // More info where the title is still to come
    await expect(page.getByTestId('browse-search')).toHaveCount(0);
    await openSection(page, 'search');
    await expect(page.getByTestId('screen-search')).toBeVisible();
    await expect(page.getByTestId('search-scope')).toHaveCount(0);
    await shot(page, 'N4-tv-search-from-movies');
    await page.getByTestId('search-input').fill('a');
    await openSection(page, 'search');
    await expect(page.getByTestId('search-input')).toHaveValue('a');
    await openSection(page, 'library');
    await expect(page.getByTestId('screen-library')).toBeVisible();
    await openSection(page, 'search');
    await expect(page.getByTestId('search-scope')).toHaveCount(0);
    await shot(page, 'N4-tv-search-from-library');
  });

  test('N12. keys: Search › Series › Sort: Top rated › the filtered grid; Up to the filters, Back to the field; Popular keeps the grid, Clear brings the rows; a query ranks', async ({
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
    // Popular picked by hand is a choice too: still the grid (the rows are only for no filter at all).
    await press(page, 'Enter', 1, 500);
    await press(page, 'ArrowLeft', 1, 250);
    expect(await focusedTestId(page)).toBe('search-sort-popular');
    await press(page, 'Enter', 1, 300);
    await press(page, 'Escape', 1, 400);
    await expect(page.getByTestId('search-f-sort')).toHaveText('Popular');
    await expect(page.getByTestId('search-t-0')).toBeVisible();
    await expect(page.getByTestId('card-search-row-trending-0')).toHaveCount(0);
    // Clear (the first chip once a filter is set): the rows again, Sort unset.
    for (let i = 0; i < 4 && (await focusedTestId(page)) !== 'search-f-clear'; i++) await press(page, 'ArrowLeft');
    expect(await focusedTestId(page)).toBe('search-f-clear');
    await press(page, 'Enter', 1, 500);
    await expect(page.getByTestId('card-search-row-trending-0')).toBeVisible();
    await expect(page.getByTestId('search-t-0')).toHaveCount(0);
    await expect(page.getByTestId('search-f-sort')).toHaveText('Sort');
    await expect.poll(() => focusedTestId(page)).toBe('search-f-genre');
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
    await expect.poll(() => focusedTestId(page), { intervals: [20] }).toMatch(/^browse-(play|info)$/); // More info where the title is still to come
    await press(page, 'ArrowDown', 2);
    await press(page, 'ArrowRight', 2);
    expect(await focusedTestId(page)).toBe('card-browse-popular-2');
    await shot(page, 'N13-tv-slow-catalog');
  });

  test('N20. keys: with no catalog, a service, Movies and Search say so, and Try again brings each one back', async ({
    page,
  }) => {
    let down = false;
    await page.route(/api\.themoviedb\.org\/3\//, (route) => (down ? route.abort() : route.fallback()));
    const retry = async (id: string, button = `${id}-retry`): Promise<void> => {
      await expect(page.getByTestId(id)).toBeVisible({ timeout: 20_000 });
      await shot(page, `N20-${id}`);
      down = false;
      await expect(page.getByTestId(button)).toBeVisible();
      await expect.poll(() => focusedTestId(page)).toBe(button);
      await press(page, 'Enter');
      await expect(page.getByTestId(id)).toHaveCount(0, { timeout: 20_000 });
      down = true;
    };
    await openApp(page);
    down = true;
    await page.getByTestId('card-home-services-0').scrollIntoViewIfNeeded();
    await page.getByTestId('card-home-services-0').click();
    await expect(page.getByTestId('service-failed')).toBeVisible({ timeout: 20_000 });
    await press(page, 'ArrowRight'); // After a click, a key shows where the focus is.
    await retry('service-failed', 'service-retry');
    await expect.poll(() => focusedTestId(page)).toMatch(/^card-service-/);
    await page.goBack();
    await openSection(page, 'movies');
    await retry('browse-failed'); // The menu closes and the focus is on Try again, as the page's first thing to press.
    await expect.poll(() => focusedTestId(page)).toMatch(/^browse-(play|info)$/);
    await expect(page.getByTestId('card-browse-popular-0')).toBeVisible();
    await openSection(page, 'search');
    await page.getByTestId('search-input').fill('eco');
    await expect(page.getByTestId('search-failed')).toBeVisible({ timeout: 20_000 });
    await press(page, 'Enter'); // The keyboard closes.
    await press(page, 'ArrowDown');
    await retry('search-failed');
    await expect(page.getByTestId('card-search-row-top-0')).toBeVisible();
  });
});
