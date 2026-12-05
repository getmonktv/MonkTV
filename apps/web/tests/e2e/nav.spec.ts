// Navigation as a user meets it: the phone bar (five tabs and the round search apart, drawn per device: the dock on the
// web, Material 3 under ?look=material; an iPhone's holds four, Settings being Home's gear, and is the system's own on
// iOS 26.1+, which cannot be drawn here: ?look=apple-glass draws the dock iPhones use before it), each section opening
// at its root, the TV rail (Search on top, Settings at the bottom), global Search ("Search everything") and the search
// scoped to Movies or Series, by taps on a phone and by keys on a TV. Mocks only; nothing here opens a stream.
import { expect, test } from './fixtures';
import { mock, openApp } from './helpers';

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
    await expect(page.getByTestId('browse-list-0')).toBeVisible();
  });
});
