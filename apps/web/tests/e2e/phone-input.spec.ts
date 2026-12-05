// Typing a TV form on a phone (Android TV's Platform.phoneInput). The browser has none: under the dev server
// `?phone=1` stands in for it (packages/platform/src/web.ts) with the real phone page and the real handling of its
// answer; only the TV's HTTP server (Kotlin) is left out. The TV is driven by keys at 1920×1080, the phone by taps at
// 390×844 in its own browser context, whose requests to the TV's address go to the stand-in.
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { aMovieName, focusedTestId, mock, openApp, openSection, press, PASS, shot, USER } from './helpers';

type Phone = { url: string; page: string; answer(body: string): boolean };

/** A phone on the TV's network: GET serves the TV's page, POST is the TV's answer (404 once the code is closed). */
async function phone(browser: Browser, tv: Page): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const { url } = await tv.evaluate(() => (window as unknown as { __monktvPhone: Phone }).__monktvPhone);
  await ctx.route(`${new URL(url).origin}/**`, async (route) => {
    const r = route.request();
    if (r.method() === 'GET') {
      const html = await tv.evaluate(() => (window as unknown as { __monktvPhone: Phone }).__monktvPhone.page);
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
    }
    const ok = await tv.evaluate(
      (b) => (window as unknown as { __monktvPhone: Phone }).__monktvPhone.answer(b),
      r.postData() ?? '',
    );
    return route.fulfill({ status: ok ? 200 : 404, body: '' });
  });
  const page = await ctx.newPage();
  await page.goto(url);
  return { ctx, page };
}

/** Moves the focus with `key` until `id` has it. */
async function focusTo(page: Page, key: string, id: string, max = 8): Promise<void> {
  for (let i = 0; i < max && (await focusedTestId(page)) !== id; i++) await press(page, key, 1, 250);
  expect(await focusedTestId(page)).toBe(id);
}

test('P1. TV keys: Xtream typed on the phone fills the form, Add adds it; the code takes one answer', async ({
  page,
  browser,
}) => {
  await openApp(page, '/?phone=1');
  await openSection(page, 'settings');
  await expect.poll(() => focusedTestId(page)).toBe('settings-tab-sources');
  await press(page, 'ArrowRight', 1, 300);
  await press(page, 'Enter', 1, 600);
  await expect.poll(() => focusedTestId(page)).toBe('add-kind-link');
  await press(page, 'ArrowDown', 1, 300);
  await expect.poll(() => focusedTestId(page)).toBe('add-kind-xtream');
  await press(page, 'Enter', 1, 600);
  await expect(page.getByTestId('settings-form')).toContainText('Server address');
  // The browser is no TV: the link field opens with its keyboard, which Back closes first.
  await expect(page.getByTestId('add-url')).toBeFocused();
  await press(page, 'Escape', 1, 300);
  await focusTo(page, 'ArrowDown', 'add-go');
  await focusTo(page, 'ArrowRight', 'phone-input');
  await shot(page, 'P1-tv-form-phone-button');
  await press(page, 'Enter', 1, 600);
  await expect(page.getByTestId('phone-qr')).toBeVisible();
  await expect(page.getByTestId('phone-url')).toHaveText('192.168.1.20:41234');
  await expect.poll(() => focusedTestId(page)).toBe('phone-close');
  await shot(page, 'P1-tv-qr');

  const p = await phone(browser, page);
  await expect(p.page.getByRole('heading')).toHaveText('Xtream panel');
  // Empty fields: no link or sign-in of the TV's goes to the phone.
  for (const l of ['Server address', 'Username', 'Password']) await expect(p.page.getByLabel(l)).toHaveValue('');
  await expect(p.page.getByLabel('Password')).toHaveAttribute('type', 'password');
  // Nothing to send until a field is filled.
  await expect(p.page.getByRole('button', { name: 'Send to the TV' })).toBeDisabled();
  await shot(p.page, 'P1-phone-page');
  await p.page.getByLabel('Server address').tap();
  await p.page.getByLabel('Server address').fill(mock());
  await p.page.getByLabel('Username').fill(USER);
  await p.page.getByLabel('Password').fill(PASS);
  await p.page.getByRole('button', { name: 'Send to the TV' }).tap();
  await expect(p.page.getByRole('status')).toHaveText('Sent. Check the TV.');
  await shot(p.page, 'P1-phone-sent');

  // The TV: the dialog has gone, the fields are filled, Add has the focus; nothing was added yet.
  await expect(page.getByTestId('phone-dialog')).toHaveCount(0);
  await expect(page.getByText('Filled in from your phone')).toBeVisible();
  await expect(page.getByTestId('add-url')).toHaveValue(mock());
  await expect(page.getByTestId('add-user')).toHaveValue(USER);
  await expect(page.getByTestId('add-pass')).toHaveValue(PASS);
  await expect.poll(() => focusedTestId(page)).toBe('add-go');
  await shot(page, 'P1-tv-filled');

  // One answer per code: the page sends no second one, and the TV would take none (P2).
  await expect(p.page.getByRole('button', { name: 'Send to the TV' })).toBeDisabled();
  expect(await page.evaluate(() => (window as unknown as { __monktvPhone: Phone }).__monktvPhone.answer('{}'))).toBe(
    false,
  );
  await p.ctx.close();

  await press(page, 'Enter', 1, 600);
  await expect(page.getByTestId('src-0-status')).toContainText('Xtream', { timeout: 30_000 });
});

test('P2. TV keys: Back closes the code, and the phone is then told so', async ({ page, browser }) => {
  await openApp(page, '/?phone=1');
  await openSection(page, 'search');
  await expect(page.getByTestId('screen-search')).toBeVisible();
  await focusTo(page, 'ArrowDown', 'phone-input');
  await press(page, 'Enter', 1, 600);
  await expect(page.getByTestId('phone-qr')).toBeVisible();
  const p = await phone(browser, page);
  await press(page, 'Escape', 1, 400);
  await expect(page.getByTestId('phone-dialog')).toHaveCount(0);
  await expect.poll(() => focusedTestId(page)).toBe('phone-input');
  await p.page.getByLabel('Movies, series, channels, programmes').fill('anything');
  await p.page.getByRole('button', { name: 'Send to the TV' }).tap();
  await expect(p.page.getByRole('status')).toHaveText('Not sent: the code on the TV is closed. Open it again.');
  await expect(page.getByTestId('search-input')).toHaveValue('');
  await p.ctx.close();
});

test('P2b. TV keys: an answer that fills nothing closes the code and changes nothing', async ({ page }) => {
  await openApp(page, '/?phone=1');
  await openSection(page, 'search');
  await focusTo(page, 'ArrowDown', 'phone-input');
  await press(page, 'Enter', 1, 600);
  await expect(page.getByTestId('phone-qr')).toBeVisible();
  const empty = JSON.stringify({ values: { q: '' } });
  expect(
    await page.evaluate((b) => (window as unknown as { __monktvPhone: Phone }).__monktvPhone.answer(b), empty),
  ).toBe(true);
  await expect(page.getByTestId('phone-dialog')).toHaveCount(0);
  await expect(page.getByText('Nothing was typed on the phone')).toBeVisible();
  await expect(page.getByTestId('search-input')).toHaveValue('');
});

test('P3. TV keys: a search typed on the phone is searched on the TV', async ({ page, browser }) => {
  const name = await aMovieName();
  await openApp(page, '/?phone=1');
  await openSection(page, 'search');
  await focusTo(page, 'ArrowDown', 'phone-input');
  await press(page, 'Enter', 1, 600);
  const p = await phone(browser, page);
  await expect(p.page.getByRole('heading')).toHaveText('Search everything');
  await p.page.getByLabel('Movies, series, channels, programmes').fill(name);
  await p.page.getByRole('button', { name: 'Send to the TV' }).tap();
  await expect(p.page.getByRole('status')).toHaveText('Sent. Check the TV.');
  await p.ctx.close();
  await expect(page.getByTestId('phone-dialog')).toHaveCount(0);
  await expect(page.getByTestId('search-input')).toHaveValue(name);
  await expect(page.getByTestId('screen-search')).toContainText(name);
  await shot(page, 'P3-tv-search-from-phone');
});

test('P4. Without a phone input (every build but Android TV) there is no button', async ({ page }) => {
  await openApp(page);
  await openSection(page, 'search');
  await expect(page.getByTestId('screen-search')).toBeVisible();
  await expect(page.getByTestId('phone-input')).toHaveCount(0);
});
