// The phone chrome of each idiom, drawn by the dev server's `?look=` (the web build itself is always plain): the back
// button, the switch, sheets (with a grabber that closes them where the system has its own sheets) and dialogs. Real
// glass, the ripple and the drag itself only show on devices; here the shapes and sizes are checked and looked at.
import { expect, test, type Page } from '@playwright/test';
import { openApp, openSettings, settle, shot } from './helpers';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

type Box = { x: number; y: number; width: number; height: number };
/** In whole px (WebKit reports a sub-pixel more at 3×). */
const box = async (page: Page, sel: string): Promise<Box> => {
  const b = (await page.locator(sel).first().boundingBox())!;
  return { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) };
};

/** Settings › Playback, a pushed page with a header and switches. */
async function playback(page: Page): Promise<void> {
  await openSettings(page);
  await page.getByTestId('settings-go-playback').click();
  await expect(page.getByTestId('settings-playback')).toBeVisible();
}

/** Settings › Languages › Audio: a sheet. */
async function sheet(page: Page): Promise<void> {
  await openSettings(page);
  await page.getByTestId('settings-go-languages').click();
  await page.getByTestId('settings-audio').click();
  await expect(page.getByTestId('settings-choice')).toBeVisible();
  await settle(page);
}

/** Settings › Adult content › Set a PIN: a dialog. */
async function dialog(page: Page): Promise<void> {
  await openSettings(page);
  await page.getByTestId('settings-go-adult').click();
  await page.getByTestId('settings-pin').click();
  await expect(page.getByTestId('settings-pin-dialog')).toBeVisible();
  await settle(page);
}

const SWITCH = '[data-testid="settings-autoplay"] [data-testid="switch"]';

test('NL1. @phone Material: the arrow back, the M3 switch, a sheet with a handle that closes it, a dialog', async ({
  page,
}) => {
  await openApp(page, '/?look=material');
  await playback(page);
  await expect(page.locator('[data-testid="header-back"] [data-icon="arrow-back"]')).toHaveCount(1);
  const back = await box(page, '[data-testid="header-back"]');
  expect([back.width, back.height]).toEqual([48, 48]);
  const sw = await box(page, SWITCH);
  expect([sw.width, sw.height]).toEqual([52, 32]);
  await shot(page, 'NL1-material-playback');
  // The switch is a picture: the line is the control.
  await page.getByTestId('settings-autoplay').click();
  await expect(page.getByTestId('settings-autoplay')).toHaveAttribute('aria-checked', 'false');
  await shot(page, 'NL1-material-switch-off');
  await page.getByTestId('header-back').click();
  await sheet(page);
  const handle = await box(page, '[data-testid="sheet-grabber"] > div');
  expect([handle.width, handle.height]).toEqual([32, 4]);
  await shot(page, 'NL1-material-sheet');
  // A tap on the handle closes it, as a swipe down does.
  await page.getByTestId('sheet-grabber').click();
  await expect(page.getByTestId('settings-choice')).toHaveCount(0);
  await expect(page.getByTestId('settings-languages')).toBeVisible();
  await page.getByTestId('header-back').click();
  await dialog(page);
  await shot(page, 'NL1-material-dialog');
});

test('NL2. @phone iOS 26: the chevron in a 44 pt circle, the system switch, a floating sheet with a grabber', async ({
  page,
}) => {
  await openApp(page, '/?look=apple-glass');
  await playback(page);
  // Settings is a page of Home here (the gear), kept below with its own Back: this page's is the one on top.
  const BACK = '[data-testid="settings-playback-page"] [data-testid="header-back"]';
  await expect(page.locator(`${BACK} [data-icon="back"]`)).toHaveCount(1);
  const back = await box(page, BACK);
  expect([back.width, back.height]).toEqual([44, 44]);
  // The system's own switch (react-native-web's here), hidden from assistive technology: the line says it all.
  await expect(page.locator(SWITCH)).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator(`${SWITCH} input[type="checkbox"]`)).toHaveCount(1);
  await shot(page, 'NL2-apple-playback');
  await page.locator(BACK).click();
  await sheet(page);
  // It floats 8 pt inside the screen, all corners round.
  const panel = await box(page, '[data-testid="settings-choice"] [data-testid="sheet-grabber"]');
  expect(panel.x).toBeGreaterThanOrEqual(8);
  const handle = await box(page, '[data-testid="sheet-grabber"] > div');
  expect([handle.width, handle.height]).toEqual([36, 5]);
  await shot(page, 'NL2-apple-sheet');
  await page.getByTestId('sheet-grabber').click();
  await expect(page.getByTestId('settings-choice')).toHaveCount(0);
  await page.locator('[data-testid="settings-languages-page"] [data-testid="header-back"]').click();
  await dialog(page);
  await shot(page, 'NL2-apple-dialog');
});

test('NL3. @phone the web: its own round back button and track, a sheet without a grabber', async ({ page }) => {
  await openApp(page);
  await playback(page);
  await expect(page.locator('[data-testid="header-back"] [data-icon="back"]')).toHaveCount(1);
  const sw = await box(page, SWITCH);
  expect([sw.width, sw.height]).toEqual([44, 26]);
  await page.getByTestId('header-back').click();
  await sheet(page);
  await expect(page.getByTestId('sheet-grabber')).toHaveCount(0);
  await expect(page.getByTestId('sheet-close')).toBeVisible();
});
