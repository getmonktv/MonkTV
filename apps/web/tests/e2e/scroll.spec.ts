// A finger's scroll stays where the finger left it: closing a sheet or a list that grows never moves the page (a focus
// that code restores scrolls only on a TV or after a key).
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openApp, shot } from './helpers';

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;

/** The scroll view inside `root` (the first element that scrolls vertically). */
async function scrollerOf(
  page: Page,
  root: Locator,
): Promise<{ top(): Promise<number>; max(): Promise<number>; by(dy: number): Promise<void> }> {
  const handle = await root.evaluateHandle((r) => {
    const all = [r, ...Array.from(r.querySelectorAll('*'))] as HTMLElement[];
    return all.find((e) => e.scrollHeight > e.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(e).overflowY))!;
  });
  return {
    top: () => handle.evaluate((e) => (e as HTMLElement).scrollTop),
    max: () => handle.evaluate((e) => (e as HTMLElement).scrollHeight - (e as HTMLElement).clientHeight),
    by: async (dy) => {
      const box = (await handle.asElement()!.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, dy);
      await page.waitForTimeout(250);
    },
  };
}

test.describe('phone', () => {
  test.use(PHONE);

  test('SC1. @phone a title page scrolled down stays put when the Sources sheet closes', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('card-home-trending-1').click();
    await expect(page.getByTestId('title-name')).toBeVisible();
    await page.waitForTimeout(800);
    const s = await scrollerOf(page, page.getByTestId('screen-title'));
    await s.by(180);
    const before = await s.top();
    expect(before).toBeGreaterThan(100);
    await page.getByTestId('title-sources').click();
    await expect(page.getByTestId('sheet-close')).toBeVisible();
    await page.getByTestId('sheet-close').click();
    await expect(page.getByTestId('sheet-close')).toHaveCount(0);
    await page.waitForTimeout(500);
    expect(await s.top()).toBe(before);
    await shot(page, 'SC1-after-close');
  });

  test('SC2. @phone the Movies grid never jumps back while it loads more', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('menu-movies').click();
    await expect(page.getByTestId('browse-grid')).toBeVisible();
    // A list of many pages.
    await page.getByRole('button', { name: 'Popular movies' }).click();
    await page.waitForTimeout(1200);
    const s = await scrollerOf(page, page.getByTestId('browse-grid'));
    let last = await s.top();
    for (let i = 0; i < 12; i++) {
      await s.by(600);
      const now = await s.top();
      // The whole swipe, never less: a list that snaps back to a row's edge loses part of it.
      expect(now, `step ${i}: ${last} → ${now}`).toBeGreaterThanOrEqual(Math.min(last + 598, (await s.max()) - 2));
      last = now;
    }
    expect(last).toBeGreaterThan(3000);
    await shot(page, 'SC2-deep');
  });
});
