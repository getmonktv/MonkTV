// People: the director first in the cast, TMDB's recommendations as More like this; a person opens their
// page (photo, facts, biography, Known for, Filmography), whose titles open their own page; Back returns to the same
// card; the first focus of a person whose page answers late. Silent, against the mock (helpers.ts).
import { expect, test } from './fixtures';
import { focusedTestId, openApp, press, shot } from './helpers';

test.describe('TV', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('P2. keys: Down to the cast, Right, OK opens the person; OK on a title; Back, Back to the same card', async ({
    page,
  }) => {
    await openApp(page);
    await press(page, 'ArrowRight');
    await press(page, 'Enter');
    await expect.poll(() => focusedTestId(page)).toBe('title-play');
    await press(page, 'ArrowDown');
    await expect.poll(() => focusedTestId(page)).toBe('title-cast-0');
    await press(page, 'ArrowRight', 2);
    await expect.poll(() => focusedTestId(page)).toBe('title-cast-2');
    await shot(page, 'P2-cast-focus-tv');
    await press(page, 'Enter');
    await expect(page.getByTestId('screen-person')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe('card-person-known-0');
    await expect(page.getByTestId('person-bio')).toBeVisible();
    // Alive: the birthday and the age; died (every third mock person): both dates and the age reached.
    const born = await page.getByTestId('person-born').innerText();
    expect(born).toMatch(born.indexOf('–') >= 0 ? / · aged \d+$/ : / · \d+ years? old$/);
    await shot(page, 'P2-person-tv');
    await press(page, 'ArrowRight');
    await press(page, 'ArrowDown');
    await expect.poll(() => focusedTestId(page)).toMatch(/^card-person-all-/);
    await shot(page, 'P2-person-tv-filmography');
    const at = (await focusedTestId(page))!;
    await press(page, 'Enter');
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe('title-play');
    await press(page, 'Escape');
    await expect(page.getByTestId('screen-person')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe(at);
    await press(page, 'Escape');
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe('title-cast-2');
    await shot(page, 'P2-back-to-cast-tv');
  });

  test('P3. keys: a person whose page answers late still takes the focus on Known for; a key pressed at once moves along it', async ({
    page,
  }) => {
    // The person's page answers only when released, as on a slow TV.
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    await page.route(/api\.themoviedb\.org\/3\/person\/\d+/, async (route) => {
      await gate;
      return route.fallback();
    });
    await openApp(page);
    await press(page, 'ArrowRight');
    await press(page, 'Enter');
    await expect.poll(() => focusedTestId(page)).toBe('title-play');
    await press(page, 'ArrowDown');
    await expect.poll(() => focusedTestId(page)).toBe('title-cast-0');
    await press(page, 'Enter');
    await expect(page.getByTestId('person-loading')).toBeVisible();
    // The cast card is gone with the title page: norigin hands the focus to the person page's first child, Back. That
    // is not the user's move, so the page still takes its first focus once its rows come.
    await expect.poll(() => focusedTestId(page)).toBe('header-back');
    await shot(page, 'P3-person-loading-tv');
    release();
    await expect.poll(() => focusedTestId(page), { intervals: [20] }).toBe('card-person-known-0');
    await press(page, 'ArrowRight');
    expect(await focusedTestId(page)).toBe('card-person-known-1');
    await shot(page, 'P3-person-late-tv');
  });
});
