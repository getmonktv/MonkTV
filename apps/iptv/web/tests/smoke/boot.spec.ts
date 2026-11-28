// Boot smoke of dist/tizen from file:// (DESIGN §2.7 check #1 of the device gate, rehearsed on desktop Chromium):
// worker ping (or the in-thread fallback without file access), the EPG addon loaded, onboarding → add the mock get.php
// → Live renders. Onboarding is driven through its real UI (language, paste-a-link, §3 result, metadata step); the
// `__tuo` debug handle is only read for worker, sync and EPG-addon state.
import { expect, test } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

interface Tuo {
  data: {
    thread(): 'worker' | 'ui' | undefined; ready: Promise<unknown>; sources(): unknown[]; activeSource(): string | undefined;
    addSource(i: { text: string }): Promise<{ status: string }>; section(s: string, k: string): { count: number } | undefined;
    epgAddonLoaded(): boolean; sync: { status(): { phase: string; error?: { code: string } } };
  };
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
  // Warm start: the eager Live screen mounts with the shell, so focus init must precede its first effects.
  await page.reload();
  await expect(page.getByTestId('screen-live')).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => window.__tuo!.data.ready);
  expect(errors).toEqual([]);
});
