// TV builds from file:// (DESIGN §2.7, §7.3, device-gate check #1 rehearsed on desktop Chromium): dist/tizen and dist/webos
// with --allow-file-access-from-files (packaged-origin proxy: the classic worker answers ping) and without (plain file://
// blocks Worker: the in-thread fallback). Both load the EPG addon (importScripts in the worker, a classic script in the
// fallback). Muted: --mute-audio and ?muted=1.
import { expect, test } from '@playwright/test';
import { addViaOnboarding, env, fileUrl, finishOnboarding, getPhp, openApp, waitIdle, waitLiveRows } from './helpers';

for (const target of ['tizen', 'webos'] as const) {
  test(`${target} from file://: worker ping or fallback, get.php → Live, EPG addon, warm start`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await openApp(page, fileUrl(target));
    const thread = await page.evaluate(() => window.__tuo!.data.thread());
    expect(thread).toBe(info.project.name === 'tv-file-access' ? 'worker' : 'ui');
    expect(await addViaOnboarding(page, getPhp(env.mock()))).toBe('outcome-upgraded');
    await finishOnboarding(page);
    await waitLiveRows(page);
    await page.waitForFunction(() => window.__tuo!.data.epgAddonLoaded(), undefined, { timeout: 60_000 });
    await waitIdle(page);
    // Warm start from the snapshot in IDB.
    await page.reload();
    await page.waitForFunction(() => !!window.__tuo);
    await expect(page.getByTestId('screen-live')).toBeVisible({ timeout: 30_000 });
    await page.waitForFunction(() => performance.getEntriesByName('app:first-focus').length > 0, undefined, { timeout: 30_000 });
    expect(errors).toEqual([]);
  });
}
