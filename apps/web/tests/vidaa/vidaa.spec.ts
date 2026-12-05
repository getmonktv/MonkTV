// A Hisense VIDAA TV's remote on the VIDAA build: Back is Backspace (8), CH± are 427/428, the app leaves through the
// TV's Hisense_Exit (a stand-in here). A source added and a channel played and zapped by keys, one stream at a time.
import { expect, test, type Page } from '@playwright/test';
import {
  addPanel,
  addSource,
  expectVideoPlays,
  focusedTestId,
  openApp,
  openSection,
  press,
  resetStats,
  shot,
  stats,
} from '../e2e/helpers';

/** A remote key by its code, as the TV sends it (Playwright's names have no 427/428). */
async function remote(page: Page, code: number, times = 1, gap = 300): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  for (let i = 0; i < times; i++) {
    for (const type of ['rawKeyDown', 'keyUp'] as const)
      await cdp.send('Input.dispatchKeyEvent', { type, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
    await page.waitForTimeout(gap);
  }
  await cdp.detach();
}
const BACK = 8,
  CH_UP = 427,
  CH_DOWN = 428;

test('V1. a VIDAA remote: a source added, a channel played and zapped, Back, and the exit through Hisense_Exit', async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as unknown as { Hisense_Exit(): void }).Hisense_Exit = () => {
      (window as unknown as { __exited: number }).__exited = 1;
    };
  });
  await openApp(page, '/');
  await resetStats();
  await shot(page, 'V1-home');
  await addPanel(page);
  await openSection(page, 'tv');
  await expect(page.getByTestId('tv-row-0')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(600);
  await press(page, 'ArrowRight', 1, 400);
  expect(await focusedTestId(page)).toMatch(/^tv-ch-/);
  await press(page, 'Enter', 1, 300);
  await expectVideoPlays(page);
  await shot(page, 'V1-live-playing');
  // Four fast CH+ and one CH−: one open after the keys rest.
  const opens = (await stats()).streamOpens;
  await remote(page, CH_UP, 4, 60);
  await remote(page, CH_DOWN, 1, 0);
  await page.waitForTimeout(2500);
  await expectVideoPlays(page, 1);
  const s = await stats();
  expect(s.maxStreams).toBe(1);
  expect(s.streamOpens - opens).toBe(1);
  await shot(page, 'V1-live-zapped');
  // Back to the menu, the exit dialog (Back stays, Exit leaves), then out through the TV.
  for (let i = 0; i < 6 && !/^menu-/.test((await focusedTestId(page)) ?? ''); i++) await remote(page, BACK);
  expect(await focusedTestId(page)).toMatch(/^menu-/);
  await remote(page, BACK);
  await expect(page.getByTestId('exit-dialog')).toBeVisible();
  await shot(page, 'V1-exit-dialog');
  await remote(page, BACK);
  await expect(page.getByTestId('exit-dialog')).toHaveCount(0);
  await remote(page, BACK);
  await expect(page.getByTestId('exit-dialog')).toBeVisible();
  await page.getByTestId('exit-leave').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __exited?: number }).__exited)).toBe(1);
  expect((await stats()).maxStreams).toBe(1);
});

test('V2. a VIDAA remote: an add-on to set up shows its page as a QR code, and takes the new link', async ({
  page,
}) => {
  const stremio = process.env.MONKTV_E2E_STREMIO!;
  await openApp(page, '/');
  await addSource(page, `${stremio}/config/manifest.json`);
  await expect(page.getByTestId('src-0-on')).toContainText('Set up', { timeout: 30_000 });
  await page.getByTestId('src-0-on').click();
  await expect(page.getByTestId('setup-qr')).toBeVisible();
  await expect(page.getByTestId('setup-open')).toHaveCount(0);
  await shot(page, 'V2-setup-qr');
  await page.getByTestId('setup-link').fill(`${stremio}/config/c0nf/manifest.json`);
  await page.getByTestId('setup-save').click();
  await expect(page.getByTestId('src-0-on')).toHaveAttribute('aria-checked', 'true');
});
