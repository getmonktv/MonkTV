// A Hisense VIDAA TV's remote on the VIDAA build: Back is Backspace (8), CH± are 427/428, the app leaves through the
// TV's Hisense_Exit (a stand-in here). A source added and a channel played and zapped by keys, one stream at a time.
import { expect, test, type Page } from '@playwright/test';
import { start as startPlex } from '../../../../tests/plex-mock/server.ts';
import {
  addPanel,
  addSource,
  expectVideoPlays,
  focusedTestId,
  getKv,
  mock,
  openApp,
  openSection,
  openSourcePage,
  PASS,
  plexTv,
  press,
  resetStats,
  restartWith,
  saveSettings,
  shot,
  stats,
  USER,
  waitSynced,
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

test('V3. a VIDAA remote: Xtream typed on a phone through the computer serving the app fills the form; one answer', async ({
  page,
  browser,
}) => {
  await openApp(page, '/');
  await openSection(page, 'settings');
  await expect.poll(() => focusedTestId(page)).toBe('settings-tab-sources');
  await press(page, 'ArrowRight', 1, 300);
  await press(page, 'Enter', 1, 600);
  await expect.poll(() => focusedTestId(page)).toBe('add-kind-link');
  await press(page, 'ArrowDown', 1, 300);
  await press(page, 'Enter', 1, 600);
  await expect(page.getByTestId('settings-form')).toContainText('Server address');
  for (let i = 0; i < 8 && (await focusedTestId(page)) !== 'add-go'; i++) await press(page, 'ArrowDown', 1, 250);
  for (let i = 0; i < 4 && (await focusedTestId(page)) !== 'phone-input'; i++) await press(page, 'ArrowRight', 1, 250);
  expect(await focusedTestId(page)).toBe('phone-input');
  const opened = page.waitForResponse((r) => new URL(r.url()).pathname === '/phone' && r.request().method() === 'POST');
  await press(page, 'Enter', 1, 600);
  const { path } = (await (await opened).json()) as { path: string };
  await expect(page.getByTestId('phone-qr')).toBeVisible();
  const url = new URL(page.url());
  await expect(page.getByTestId('phone-url')).toHaveText(url.host);
  await shot(page, 'V3-tv-qr');

  // The phone opens the code's address: the TV's page, served by the computer, with empty fields.
  const code = `${url.origin}${path}`;
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  await p.goto(code);
  await expect(p.getByRole('heading')).toHaveText('Xtream panel');
  for (const l of ['Server address', 'Username', 'Password']) await expect(p.getByLabel(l)).toHaveValue('');
  await p.getByLabel('Server address').fill(mock());
  await p.getByLabel('Username').fill(USER);
  await p.getByLabel('Password').fill(PASS);
  await p.getByRole('button', { name: 'Send to the TV' }).tap();
  await expect(p.getByRole('status')).toHaveText('✓ Sent');
  await shot(p, 'V3-phone-sent');

  await expect(page.getByTestId('phone-dialog')).toHaveCount(0);
  await expect(page.getByTestId('add-url')).toHaveValue(mock());
  await expect(page.getByTestId('add-user')).toHaveValue(USER);
  await expect(page.getByTestId('add-pass')).toHaveValue(PASS);
  await expect.poll(() => focusedTestId(page)).toBe('add-go');
  await shot(page, 'V3-tv-filled');

  // The code is gone from the computer: neither the page nor a second answer.
  expect((await p.request.get(code)).status()).toBe(404);
  expect((await p.request.post(code, { data: '{"values":{}}' })).status()).toBe(404);
  await ctx.close();

  await press(page, 'Enter', 1, 600);
  await expect(page.getByTestId('src-0')).toContainText('Xtream', { timeout: 30_000 });
});

test('V4. closing the phone dialog closes the code on the computer', async ({ page }) => {
  await openApp(page, '/');
  const r = await page.evaluate(async () => {
    const open = await fetch('/phone', { method: 'POST', body: '<p>form</p>' });
    const { path } = (await open.json()) as { path: string };
    const page = await (await fetch(path)).text();
    await fetch(path, { method: 'DELETE' });
    return { page, after: (await fetch(path)).status, answer: (await fetch(`${path}/answer`)).status };
  });
  expect(r).toEqual({ page: '<p>form</p>', after: 404, answer: 404 });
});

/** VIDAA's keyboard, as a U06.12 TV does it: a window over the app that takes the page's focus while it is open and
 *  sends no keys, then gives the focus back to the field with the whole text (`text`; none when cancelled). */
/** The control with the focus ring: a text field's input or textarea (inside the ring's parent), else focusedTestId. */
async function ringOn(page: Page): Promise<string | null> {
  const field = await page.evaluate(
    () =>
      document
        .querySelector('[data-testid="ring"]')
        ?.parentElement?.querySelector('input, textarea')
        ?.getAttribute('data-testid') ?? null,
  );
  return field ?? focusedTestId(page);
}

async function systemKeyboard(page: Page, text?: string): Promise<void> {
  await page.evaluate((t) => {
    const el = document.activeElement as HTMLInputElement;
    el.blur();
    el.focus();
    if (t) document.execCommand('insertText', false, t);
  }, text);
  await page.waitForTimeout(300);
}

test("V5. VIDAA's keyboard window: its text fills the field, then the remote has it again; Back never deletes", async ({
  page,
}) => {
  await openApp(page, '/');
  await openSection(page, 'settings');
  await expect.poll(() => focusedTestId(page)).toBe('settings-tab-sources');
  await press(page, 'ArrowRight', 1, 300);
  await press(page, 'Enter', 1, 600);
  await press(page, 'ArrowDown', 1, 300);
  await press(page, 'Enter', 1, 600);
  await expect(page.getByTestId('settings-form')).toContainText('Server address');
  expect(await ringOn(page)).toBe('add-url');
  // OK opens the keyboard (the field takes the page's focus); its text comes back and the field lets go.
  await press(page, 'Enter', 1, 300);
  await expect(page.getByTestId('add-url')).toBeFocused();
  await systemKeyboard(page, 'http://example.com');
  await expect(page.getByTestId('add-url')).toHaveValue('http://example.com');
  await expect(page.getByTestId('add-url')).not.toBeFocused();
  // Down moves to the next field, Back (Backspace, 8) never deletes a character.
  await press(page, 'ArrowDown', 1, 300);
  expect(await ringOn(page)).toBe('add-user');
  await press(page, 'Enter', 1, 300);
  await systemKeyboard(page);
  // A cancelled keyboard leaves the field focused: Back lets go of it and stays on the form.
  await expect(page.getByTestId('add-user')).toBeFocused();
  await remote(page, BACK);
  await expect(page.getByTestId('add-user')).not.toBeFocused();
  await expect(page.getByTestId('settings-form')).toBeVisible();
  expect(await ringOn(page)).toBe('add-user');
  // A cancelled keyboard, then Up: the remote moves on.
  await press(page, 'Enter', 1, 300);
  await systemKeyboard(page);
  await press(page, 'ArrowUp', 1, 300);
  expect(await ringOn(page)).toBe('add-url');
  await expect(page.getByTestId('add-url')).toHaveValue('http://example.com');
  // A cancelled keyboard, then OK: the keyboard opens again (the field takes the page's focus once more).
  await press(page, 'Enter', 1, 300);
  await systemKeyboard(page);
  await page.evaluate(() => {
    const w = window as unknown as { __blurs: number };
    w.__blurs = 0;
    document.querySelector('[data-testid="add-url"]')!.addEventListener('blur', () => w.__blurs++);
  });
  await press(page, 'Enter', 1, 300);
  await expect(page.getByTestId('add-url')).toBeFocused();
  expect(await page.evaluate(() => (window as unknown as { __blurs: number }).__blurs)).toBe(1);
  await remote(page, BACK);
  await shot(page, 'V5-form');
  // Back with no field typing leaves the form.
  await remote(page, BACK);
  await expect(page.getByTestId('settings-form')).toHaveCount(0);
});

test('V7. the live keys’ tip comes once a channel plays full screen and stays through a stall and a pause', async ({
  page,
}) => {
  await openApp(page, '/');
  await addPanel(page);
  await saveSettings(page, { hints: ['home-hold', 'tv-hold', 'player-gestures', 'order-hold', 'pull-search'] });
  await resetStats();
  await openSection(page, 'tv');
  await expect(page.getByTestId('tv-row-0')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(600);
  await press(page, 'ArrowRight', 1, 400);
  await press(page, 'Enter', 1, 300);
  await expectVideoPlays(page, 1);
  await press(page, 'Enter', 1, 300);
  await expect(page.getByTestId('screen-player')).toBeVisible();
  const tip = page.getByTestId('toast-tip');
  await expect(tip).toContainText('Left: channels');
  // The same card all along: marked, it is never taken away and brought in again.
  await tip.evaluate((el) => el.setAttribute('data-e2e', 'first'));
  const video = (what: 'waiting' | 'playing' | 'pause' | 'play') =>
    page.evaluate((w) => {
      const v = document.querySelector('video')!;
      if (w === 'pause') v.pause();
      else if (w === 'play') void v.play();
      else v.dispatchEvent(new Event(w));
    }, what);
  for (const [from, to] of [
    ['waiting', 'playing'],
    ['pause', 'play'],
  ] as const) {
    await video(from);
    await page.waitForTimeout(500);
    await expect(tip).toHaveAttribute('data-e2e', 'first');
    await video(to);
    await page.waitForTimeout(500);
    await expect(tip).toHaveAttribute('data-e2e', 'first');
  }
  await shot(page, 'V7-live-keys-tip');
  expect(((await getKv<{ hints: string[] }>(page, 'app:settings'))?.hints ?? []).includes('live-keys')).toBe(false);
  expect((await stats()).maxStreams).toBe(1);
});

test("V8. Settings by a TV's remote: a section's rows are one block, a focused row filled to the block's corners", async ({
  page,
}) => {
  await openApp(page, '/');
  await openSection(page, 'settings');
  await expect.poll(() => focusedTestId(page)).toBe('settings-tab-sources');
  await press(page, 'ArrowDown', 1, 500);
  await press(page, 'Enter', 1, 500);
  expect(await focusedTestId(page)).toBe('settings-autoplay');
  await shot(page, 'V8-settings-block-first');
  await press(page, 'ArrowDown', 1, 300);
  expect(await focusedTestId(page)).toBe('settings-auto-skip');
  // Filled by the remote's focus: its own hairline goes, and it lies over the row under it, covering that one's.
  await expect(page.getByTestId('settings-auto-skip').getByTestId('rule')).toHaveCSS(
    'background-color',
    'rgba(0, 0, 0, 0)',
  );
  expect(await page.getByTestId('settings-auto-skip').evaluate((e) => getComputedStyle(e).zIndex)).toBe('1');
  await shot(page, 'V8-settings-block-middle');
  await press(page, 'ArrowDown', 1, 300);
  expect(await focusedTestId(page)).toBe('settings-check-in-use');
  await shot(page, 'V8-settings-block-last');
});

test('V9. About by a remote: Privacy policy, Community and the authors show their pages as a QR code; Back closes it', async ({
  page,
}) => {
  await openApp(page, '/');
  await openSection(page, 'settings');
  await expect.poll(() => focusedTestId(page)).toBe('settings-tab-sources');
  await press(page, 'ArrowDown', 7, 300);
  expect(await focusedTestId(page)).toBe('settings-tab-about');
  await press(page, 'Enter', 1, 500);
  expect(await focusedTestId(page)).toBe('settings-privacy');
  await press(page, 'Enter', 1, 500);
  await expect(page.getByTestId('privacy-qr')).toBeVisible();
  await expect(page.getByTestId('privacy-dialog')).toContainText('getmonktv.github.io/website/privacy/');
  await shot(page, 'V9-privacy-qr');
  await remote(page, BACK, 1, 500);
  await expect(page.getByTestId('privacy-dialog')).toHaveCount(0);
  expect(await focusedTestId(page)).toBe('settings-privacy');
  await press(page, 'ArrowDown', 1, 300);
  expect(await focusedTestId(page)).toBe('settings-community');
  await press(page, 'Enter', 1, 500);
  await expect(page.getByTestId('community-dialog')).toContainText('reddit.com/r/MonkTV');
  await shot(page, 'V9-community-qr');
  await remote(page, BACK, 1, 500);
  expect(await focusedTestId(page)).toBe('settings-community');
  await press(page, 'ArrowDown', 1, 300);
  expect(await focusedTestId(page)).toBe('settings-author-orls0xF');
  await press(page, 'Enter', 1, 500);
  await expect(page.getByTestId('author-orls0xF-dialog')).toContainText('github.com/orls0xF');
  await shot(page, 'V9-author-qr');
  await remote(page, BACK, 1, 500);
  expect(await focusedTestId(page)).toBe('settings-author-orls0xF');
});

test('V10. a TV pointer: hover takes the focus and shows it, rows stay put and turn by their arrows, OK and its click press once, a key hides the pointer and a move brings it back', async ({
  page,
}) => {
  await openApp(page, '/');
  const center = async (id: string): Promise<{ x: number; y: number }> => {
    const b = (await page.getByTestId(id).first().boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const hover = async (id: string): Promise<void> => {
    const c = await center(id);
    await page.mouse.move(c.x - 5, c.y - 5);
    await page.mouse.move(c.x, c.y, { steps: 3 });
    await page.waitForTimeout(250);
  };
  // The menu: the item under the pointer has the focus, its ring shown.
  await hover('menu-movies');
  expect(await focusedTestId(page)).toBe('menu-movies');
  // A Home row: the card under the pointer has the focus, and the row does not move under it.
  const row = page.locator('[data-testid="screen-home"] [data-testid^="row-"]').first();
  const rowId = await row.getAttribute('data-testid');
  const cards = row.locator('[data-testid^="card-"]');
  const third = (await cards.nth(2).getAttribute('data-testid'))!;
  const before = (await cards.nth(2).boundingBox())!;
  await hover(third);
  expect(await focusedTestId(page)).toBe(third);
  const after = (await cards.nth(2).boundingBox())!;
  expect(Math.abs(after.x - before.x)).toBeLessThan(2);
  await shot(page, 'V10-pointer-card');
  // Its arrows: the start one dimmed, the end one turns the row by a screenful.
  const arrows = page.getByTestId(rowId!).locator('[data-testid^="row-arrow-"]');
  await expect(arrows).toHaveCount(2);
  await expect(page.getByTestId(rowId!).getByTestId('row-arrow-left')).toHaveAttribute('aria-disabled', 'true');
  await page.getByTestId(rowId!).getByTestId('row-arrow-right').click();
  await expect.poll(async () => (await cards.nth(2).boundingBox())!.x).toBeLessThan(before.x - 200);
  await expect(page.getByTestId(rowId!).getByTestId('row-arrow-left')).not.toHaveAttribute('aria-disabled', 'true');
  await shot(page, 'V10-pointer-arrow');
  // OK over an arrow presses nothing focused.
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  await expect(page.getByTestId('screen-home')).toBeVisible();
  // OK over a card sends the key and its click: the title opens once, so one Back is Home again.
  // A card in view now that the row turned.
  const boxes = await cards.evaluateAll((els) =>
    els.map((e) => ({ id: e.getAttribute('data-testid')!, x: e.getBoundingClientRect().left })),
  );
  const card = boxes.find((b) => b.x > 400 && b.x < 1400)!.id;
  await hover(card);
  expect(await focusedTestId(page)).toBe(card);
  await page.keyboard.down('Enter');
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.up('Enter');
  await expect(page.getByTestId('screen-title')).toBeVisible();
  await remote(page, BACK, 1, 600);
  await expect(page.getByTestId('screen-home')).toBeVisible();
  await expect(page.getByTestId('screen-title')).toHaveCount(0);
  // An arrow key hides the pointer: the arrows go, the keys move the focus again.
  await press(page, 'ArrowRight', 1, 300);
  await expect(page.getByTestId(rowId!).locator('[data-testid^="row-arrow-"]')).toHaveCount(0);
  // A move brings the pointer back (a VIDAA or Samsung mouse sends nothing else).
  await hover('menu-tv');
  expect(await focusedTestId(page)).toBe('menu-tv');
  await expect(page.getByTestId(rowId!).locator('[data-testid^="row-arrow-"]')).toHaveCount(2);
  // The exit dialog: the button under the pointer is the focused one.
  for (let i = 0; i < 4 && !(await page.getByTestId('exit-dialog').count()); i++) await remote(page, BACK, 1, 500);
  await expect(page.getByTestId('exit-dialog')).toBeVisible();
  await hover('exit-leave');
  expect(await focusedTestId(page)).toBe('exit-leave');
  await shot(page, 'V10-pointer-exit');
  await hover('exit-cancel');
  await page.mouse.click((await center('exit-cancel')).x, (await center('exit-cancel')).y);
  await expect(page.getByTestId('exit-dialog')).toHaveCount(0);
});

test.describe('a U06.12 TV', () => {
  // Its engine's numbers (logged on the TV): a 1280×720 page, device pixel ratio 1.5, and that ratio reported again as
  // the visual viewport's pinch-zoom scale.
  test.use({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 });

  test('V6. the layout fits the 1280×720 page, as at a scale of 1', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(VisualViewport.prototype, 'scale', { get: () => 1.5 });
    });
    await openApp(page, '/');
    const menu = await page.getByTestId('menu').boundingBox();
    // The rail is 112 of 1920 design px: 75 at 1280 (112 at the 1920 the engine's scale would give).
    expect(Math.round(menu!.width)).toBeLessThan(100);
    expect(await page.evaluate(() => window.visualViewport!.scale)).toBe(1);
    await shot(page, 'V6-home-1280');
  });
});

test('V11. a source’s categories by a remote: OK opens the category’s sheet, Hide first; the row then says Hidden', async ({
  page,
}) => {
  await openApp(page, '/');
  await addPanel(page);
  await waitSynced(page);
  await openSourcePage(page);
  await page.getByTestId('src-groups').click();
  await expect(page.getByTestId('grp-0')).toBeVisible();
  await expect.poll(() => focusedTestId(page)).toBe('grp-0');
  // An arrow first: while the pointer that clicked shows, OK is the pointer's.
  await press(page, 'ArrowDown', 1, 400);
  await press(page, 'Enter', 1, 500);
  await expect.poll(() => focusedTestId(page)).toBe('grp-hide');
  await press(page, 'Enter', 1, 500);
  await expect(page.getByTestId('grp-1')).toContainText('Hidden');
  await expect.poll(() => focusedTestId(page)).toBe('grp-1');
  await shot(page, 'V11-categories');
  await openSection(page, 'settings');
  await page.getByTestId('settings-tab-about').click();
  await page.getByTestId('settings-tmdb').click();
  await expect(page.getByTestId('tmdb-dialog').getByTestId('phone-input')).toBeVisible();
  await shot(page, 'V11-tmdb');
});

test('V12. Plex by a remote: a QR code opens its sign-in with the code in; signed in, the server is added', async ({
  page,
}) => {
  const plex = await startPlex();
  await openApp(page, '/');
  await plexTv(page, plex);
  await openSection(page, 'settings');
  await expect.poll(() => focusedTestId(page)).toBe('settings-tab-sources');
  await press(page, 'ArrowRight', 1, 300);
  await press(page, 'Enter', 1, 600);
  await expect.poll(() => focusedTestId(page)).toBe('add-kind-link');
  await shot(page, 'V12-kinds');
  for (let i = 0; i < 8 && (await focusedTestId(page)) !== 'add-kind-plex'; i++) await press(page, 'ArrowDown', 1, 250);
  await press(page, 'Enter', 1, 600);
  await expect(page.getByTestId('code-qr')).toBeVisible();
  await expect(page.getByTestId('code-code')).toHaveText('M0CK');
  await expect(page.getByTestId('code-open')).toHaveCount(0);
  await expect.poll(() => focusedTestId(page)).toBe('code-again');
  await shot(page, 'V12-plex-code');
  // A new code takes the old one's place.
  await press(page, 'Enter', 1, 600);
  await expect(page.getByTestId('code-qr')).toBeVisible();
  expect(plex.stats.pins).toBe(2);
  plex.signIn();
  await expect(page.getByTestId('src-0-status')).toContainText('Plex', { timeout: 30_000 });
  await shot(page, 'V12-plex-added');
  await plex.close();
});

test('V13. a new version: Home tells it once, asked once a day; About keeps it, with its page as a QR code', async ({
  page,
}) => {
  await openApp(page, '/');
  let asked = 0;
  await page.context().route(/^https:\/\/api\.github\.com\//, (r) => {
    asked++;
    return r.fulfill({ json: { tag_name: 'v99.1.0-alpha' }, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await restartWith(page, async () => undefined);
  await expect(page.getByText('MonkTV 99.1.0 is out')).toBeVisible();
  await shot(page, 'V13-home');
  await page.waitForTimeout(1100);
  await press(page, 'ArrowRight', 1, 400);
  await expect(page.getByText('MonkTV 99.1.0 is out')).toHaveCount(0);
  await restartWith(page, async () => undefined);
  await openSection(page, 'settings');
  await expect.poll(() => focusedTestId(page)).toBe('settings-tab-sources');
  await press(page, 'ArrowDown', 7, 300);
  await press(page, 'Enter', 1, 500);
  await expect.poll(() => focusedTestId(page)).toBe('settings-update');
  await expect(page.getByTestId('settings-update')).toContainText('99.1.0');
  await shot(page, 'V13-about');
  await press(page, 'Enter', 1, 500);
  await expect(page.getByTestId('update-qr')).toBeVisible();
  await expect(page.getByTestId('update-dialog')).toContainText('github.com/getmonktv/MonkTV/releases/latest');
  expect(asked).toBe(1);
});
