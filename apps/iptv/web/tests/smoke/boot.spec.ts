// Boot smoke of dist/tizen from file:// (DESIGN §2.7 check #1 of the device gate, rehearsed on desktop Chromium):
// worker ping (or the in-thread fallback without file access), the EPG addon loaded, onboarding → add the mock get.php
// → Live renders → one channel plays (load called, no resolver error, the HUD draws over the video) → Back shows Live
// again with the layer hidden → the section menu opens Movies and Settings. Onboarding is driven through its real UI
// (language, paste-a-link, §3 result, metadata step); the `__tuo` debug handle is only read for worker, sync, playback
// and EPG-addon state. Muted: --mute-audio and ?muted=1.
import { expect, test } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

interface Tuo {
  data: {
    thread(): 'worker' | 'ui' | undefined; ready: Promise<unknown>; sources(): unknown[]; activeSource(): string | undefined;
    addSource(i: { text: string }): Promise<{ status: string }>; section(s: string, k: string): { count: number } | undefined;
    epgAddonLoaded(): boolean; sync: { status(): { phase: string; error?: { code: string } } };
  };
  playback: { state(): { status: string; layout: string; error: { code: string } | null } };
}
declare global { interface Window { __tuo?: Tuo } }

test('tizen dist from file://: worker or fallback, onboarding → get.php → Live, EPG addon', async ({ page }, info) => {
  const mock = process.env.TUO_SMOKE_MOCK!;
  const dist = process.env.TUO_SMOKE_DIST!;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const url = `${pathToFileURL(resolve(dist, 'tizen', 'index.html')).href}?muted=1`;
  await page.goto(url);
  await page.waitForFunction(() => !!window.__tuo);
  await page.evaluate(() => window.__tuo!.data.ready);
  const thread = await page.evaluate(() => window.__tuo!.data.thread());
  // With file access the classic worker answers ping; plain file:// blocks Worker → the in-thread fallback.
  expect(thread).toBe(info.project.name === 'tizen-file-access' ? 'worker' : 'ui');

  // Cold start: onboarding first (language → add source → result → metadata → Live).
  await expect(page.getByTestId('screen-onboarding')).toBeVisible();
  await page.getByTestId('onboarding-lang-en').click();
  await page.getByTestId('onboarding-continue').click();
  const getPhp = `${mock}/get.php?username=u1&password=${encodeURIComponent('p@ss/1')}&type=m3u_plus&output=ts`;
  await page.getByTestId('field-paste').fill(getPhp);
  await expect(page.getByTestId('detect-preview')).toContainText('Xtream');
  await page.getByTestId('action-submit').click();
  await expect(page.getByTestId('add-source-result')).toBeVisible({ timeout: 30_000 });
  expect(await page.evaluate(() => window.__tuo!.data.sources().length)).toBe(1);
  await page.getByTestId('action-done').click();
  await expect(page.getByTestId('onboarding-meta')).toBeVisible();
  await page.getByTestId('onboarding-finish').click();
  await expect(page.getByTestId('screen-live')).toBeVisible({ timeout: 30_000 });
  await page.waitForFunction(() => {
    const d = window.__tuo!.data; const s = d.activeSource();
    return !!s && (d.section(s, 'live')?.count ?? 0) > 0;
  }, undefined, { timeout: 30_000 });
  // The EPG addon is loaded with importScripts (worker) or a classic script (fallback) on the first EPG ingest.
  await page.waitForFunction(() => window.__tuo!.data.epgAddonLoaded(), undefined, { timeout: 45_000 });
  await page.waitForFunction(() => window.__tuo!.data.sync.status().phase === 'idle', undefined, { timeout: 45_000 });
  expect(await page.getByTestId('source-pill').isVisible()).toBe(true);

  // Play one channel from the list: the resolver gets the source cfg (a cfg mix-up ends in UNKNOWN), load is called,
  // and the Player HUD is the top element over the full-screen video.
  await page.locator('[data-testid^="live-row-"]').first().click();
  await expect(page.getByTestId('screen-player')).toBeVisible({ timeout: 15_000 });
  await page.waitForFunction(() => performance.getEntriesByName('zap:load-called').length > 0, undefined, { timeout: 15_000 });
  const played = await page.evaluate(() => window.__tuo!.playback.state());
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
  // Back (the Tizen remote's Back, key 'XF86Back' / 10009): Live is visible again and no full-screen video layer stays over it.
  await page.evaluate(() => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'XF86Back', bubbles: true, cancelable: true })); });
  await expect(page.getByTestId('screen-live')).toBeVisible();
  expect(await page.evaluate(() => window.__tuo!.playback.state().layout)).toBe('hidden');
  expect(await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.tagName)).not.toBe('VIDEO');
  // The section menu reaches the Movies grid and Settings (sources list), and back to Live.
  await page.getByTestId('nav-movies').click();
  await expect(page.getByTestId('screen-movies')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('nav-settings').click();
  await expect(page.getByTestId('screen-settings')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('nav-live').click();
  await expect(page.getByTestId('screen-live')).toBeVisible();
  // Warm start: the eager Live screen mounts with the shell, so focus init must precede its first effects.
  await page.reload();
  await expect(page.getByTestId('screen-live')).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => window.__tuo!.data.ready);
  expect(errors).toEqual([]);
});
