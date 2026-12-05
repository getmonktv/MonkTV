// In a browser, what only the browser cannot do is said precisely (headers, CORS, format, http in https), with one
// button to the MonkTV app for this device: when a stream cannot play, and when a source cannot be added.
import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import { addSource, openApp, shot } from './helpers';

const stremio = (): string => process.env.MONKTV_E2E_STREMIO!;

async function playFirst(page: Page): Promise<void> {
  await page.getByTestId('menu-home').click();
  await page.getByTestId('home-info').click();
  await page.getByTestId('title-play').click();
}

test('B1. a stream that needs request headers: "this provider needs the app", and the app for this computer', async ({
  page,
}) => {
  await openApp(page);
  await addSource(page, `${stremio()}/headers/manifest.json`);
  await expect(page.getByTestId('src-0-status')).toContainText('Add-on', { timeout: 30_000 });
  await playFirst(page);
  const error = page.getByTestId('player-error');
  await expect(error).toBeVisible({ timeout: 30_000 });
  await expect(error).toContainText('This provider needs the app');
  const app = page.getByTestId('player-app');
  await expect(app).toContainText('Use the MonkTV app');
  await shot(page, 'B1-browser-headers');
  // This Mac's Chromium: the desktop app's link (the request goes nowhere: the tests are offline).
  const asked = page.context().waitForEvent('request', (r) => r.url().startsWith('https://example.org/monktv/'));
  await app.click();
  expect((await asked).url()).toBe('https://example.org/monktv/desktop');
});
