// People, as ARVIO: the director first in the cast, TMDB's recommendations as More like this; a person opens their
// page (photo, facts, biography, Known for, Filmography), whose titles open their own page; Back returns to the same
// card. Silent, against the mock (helpers.ts).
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
});
