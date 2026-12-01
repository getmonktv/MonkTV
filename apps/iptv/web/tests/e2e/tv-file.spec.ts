// TV builds from file:// (DESIGN §2.7, §7.3, device-gate check #1 rehearsed on desktop Chromium): dist/tizen and dist/webos
// with --allow-file-access-from-files (packaged-origin proxy: the classic worker answers ping) and without (plain file://
// blocks Worker: the in-thread fallback). Both load the EPG addon (importScripts in the worker, a classic script in the
// fallback), play one channel (no resolver error, the HUD draws over the video), go Back to Live with the layer hidden,
// open Movies and Settings from the section menu, and warm-start. Muted: --mute-audio and ?muted=1.
import { expect, test } from '@playwright/test';
import { addViaOnboarding, env, fileUrl, finishOnboarding, getPhp, openApp, waitIdle, waitLiveRows } from './helpers';

/** `key` of each remote's Back; dispatched without a keyCode, so the app maps it by key name. */
const BACK_KEY = { tizen: 'XF86Back', webos: 'GoBack' } as const;

for (const target of ['tizen', 'webos'] as const) {
  test(`${target} from file://: worker ping or fallback, get.php → Live, EPG addon, play, Back, section menu, warm start`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await openApp(page, fileUrl(target));
    const thread = await page.evaluate(() => window.__monktv!.data.thread());
    expect(thread).toBe(info.project.name === 'tv-file-access' ? 'worker' : 'ui');
    expect(await addViaOnboarding(page, getPhp(env.mock()), 'Xtream')).toBe('outcome-upgraded');
    expect(await page.evaluate(() => window.__monktv!.data.sources().length)).toBe(1);
    await finishOnboarding(page);
    await waitLiveRows(page);
    await page.waitForFunction(() => window.__monktv!.data.epgAddonLoaded(), undefined, { timeout: 60_000 });
    await waitIdle(page);
    await expect(page.getByTestId('source-pill')).toBeVisible();

    // Play one channel from the list: the resolver gets the source cfg (a cfg mix-up ends in UNKNOWN), load is called,
    // and the Player HUD is the top element over the full-screen video. No wait before the HUD check: the HUD hides after 5 s.
    await page.locator('[data-testid^="live-row-"]').first().click();
    await expect(page.getByTestId('screen-player')).toBeVisible({ timeout: 15_000 });
    await page.waitForFunction(() => performance.getEntriesByName('zap:load-called').length > 0, undefined, { timeout: 15_000 });
    const played = await page.evaluate(() => window.__monktv!.playback.state());
    expect(played.error?.code ?? null).not.toBe('UNKNOWN');
    expect(played.layout).toBe('full');
    const hudOnTop = await page.evaluate(() => {
      const hud = document.querySelector('[data-testid="player-hud"]');
      if (!hud) return false;
      const r = hud.getBoundingClientRect();
      const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!el && hud.contains(el);
    });
    expect(hudOnTop).toBe(true);
    // Back: Live is visible again and no full-screen video layer stays over it.
    await page.evaluate((key) => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); }, BACK_KEY[target]);
    await expect(page.getByTestId('screen-live')).toBeVisible();
    expect(await page.evaluate(() => window.__monktv!.playback.state().layout)).toBe('hidden');
    expect(await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.tagName)).not.toBe('VIDEO');
    // The section menu reaches the Movies grid and Settings (sources list), and back to Live.
    await page.getByTestId('nav-movies').click();
    await expect(page.getByTestId('screen-movies')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('nav-settings').click();
    await expect(page.getByTestId('screen-settings')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('nav-live').click();
    await expect(page.getByTestId('screen-live')).toBeVisible();

    // Warm start from the snapshot in IDB.
    await page.reload();
    await page.waitForFunction(() => !!window.__monktv);
    await expect(page.getByTestId('screen-live')).toBeVisible({ timeout: 30_000 });
    await page.evaluate(() => window.__monktv!.data.ready);
    await page.waitForFunction(() => performance.getEntriesByName('app:first-focus').length > 0, undefined, { timeout: 30_000 });
    expect(errors).toEqual([]);
  });
}
