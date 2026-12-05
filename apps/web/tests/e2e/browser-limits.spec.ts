// In a browser, what only the browser cannot do is said precisely (headers, CORS, format, http in https), with one
// button to the MonkTV app for this device: when a stream cannot play, and when a source cannot be added.
import { expect, test, type Page } from '@playwright/test';
import { addSource, openApp, shot } from './helpers';

const stremio = (): string => process.env.MONKTV_E2E_STREMIO!;

async function playFirst(page: Page): Promise<void> {
  await page.getByTestId('menu-home').click();
  await page.getByTestId('home-info').click();
  await page.getByTestId('title-play').click();
}

test('B1. a stream that needs request headers: "this provider needs the app", and the app for this computer @smoke', async ({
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

test('B2. a source whose server lets no browser in: the reason, and the app button, instead of an empty source', async ({
  page,
}) => {
  await openApp(page);
  await addSource(page, `${stremio()}/nocors/manifest.json`);
  await expect(page.getByTestId('add-error')).toContainText('does not let browsers connect', { timeout: 30_000 });
  await expect(page.getByTestId('add-app')).toContainText('Use the MonkTV app');
  await shot(page, 'B2-browser-cors-add');
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'it-IT' });
  test('B3. @phone Italian, on an iPhone: the same reason in Italian, the app button leads to the iPhone app', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'userAgent', {
        get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
      });
    });
    await openApp(page);
    await addSource(page, `${stremio()}/headers/manifest.json`);
    await expect(page.getByTestId('src-0-status')).toContainText('Add-on', { timeout: 30_000 });
    await playFirst(page);
    await expect(page.getByTestId('player-error')).toContainText('Questo provider richiede l’app', { timeout: 30_000 });
    await expect(page.getByTestId('player-app')).toContainText('Usa l’app MonkTV');
    await shot(page, 'B3-phone-browser-headers');
    const asked = page.context().waitForEvent('request', (r) => r.url().startsWith('https://example.org/monktv/'));
    await page.getByTestId('player-app').click();
    expect((await asked).url()).toBe('https://example.org/monktv/ios');
  });
});
