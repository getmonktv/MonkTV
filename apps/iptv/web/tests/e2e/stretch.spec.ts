// STRETCH specs (DESIGN §7.3, §8): Guide, Series → episodes, Search, PIN lock. Each one is skipped when its screen is
// still a placeholder (no screen test id), so the MUST set never depends on stretch screens.
import { expect, test, type Page } from '@playwright/test';
import { env, getPhp, key, onboardSource, webUrl } from './helpers';

async function openSection(page: Page, id: string): Promise<boolean> {
  const nav = page.getByTestId(`nav-${id}`);
  if (!(await nav.count())) return false;
  await nav.click();
  return page.getByTestId(`screen-${id}`).waitFor({ timeout: 15_000 }).then(() => true, () => false);
}

async function openFocused(page: Page): Promise<void> {
  if (!(await page.getByTestId('screen-detail').count())) { await page.waitForTimeout(200); if (!(await page.getByTestId('screen-detail').count())) await key(page, 'Enter'); }
}

test('stretch: Guide opens at now with the now-line', async ({ page }) => {
  await onboardSource(page, webUrl(), getPhp(env.mock()));
  test.skip(!(await openSection(page, 'guide')), 'Guide screen is a placeholder');
  await expect(page.getByTestId('guide-now-line')).toBeVisible();
  await expect(page.locator('[data-testid^="guide-row-"]').first()).toBeVisible();
});

test('stretch: Series → detail → episodes', async ({ page }) => {
  await onboardSource(page, webUrl(), getPhp(env.mock()));
  test.skip(!(await openSection(page, 'series')), 'Series screen is a placeholder');
  const first = page.locator('[data-testid^="poster-"]').first();
  await expect(first).toBeVisible();
  await first.click();
  await openFocused(page);
  await expect(page.getByTestId('screen-detail')).toBeVisible();
  await expect(page.locator('[data-testid^="episode-"]').first()).toBeVisible({ timeout: 30_000 });
});

test('stretch: Search returns results', async ({ page }) => {
  await onboardSource(page, webUrl(), getPhp(env.mock()));
  test.skip(!(await openSection(page, 'search')), 'Search screen is a placeholder');
  const name = await page.evaluate(() => { const d = window.__monktv!.data; const s = d.section(d.activeSource()!, 'movie') as unknown as { name(i: number): string }; return s.name(0); });
  const word = name.split(/\s+/).find((w) => w.length > 3) ?? name.slice(0, 4);
  await page.getByTestId('search-input').fill(word);
  await expect(page.locator('[data-testid^="hit-"]').first()).toBeVisible({ timeout: 15_000 });
  expect(await page.evaluate(() => performance.getEntriesByName('search:results').length)).toBeGreaterThan(0);
});

test('stretch: parental PIN can be set', async ({ page }) => {
  await onboardSource(page, webUrl(), getPhp(env.mock()));
  test.skip(!(await openSection(page, 'settings')), 'Settings screen is a placeholder');
  const tab = page.getByTestId('settings-tab-parental');
  test.skip(!(await tab.count()), 'no parental section');
  await tab.click();
  await expect(page.getByTestId('pin-new')).toBeVisible();
});
