// Boot smoke of dist/tizen from file:// (DESIGN §2.7 check #1 of the device gate, rehearsed on desktop Chromium):
// worker ping (or the in-thread fallback without file access), the EPG addon loaded, onboarding → add the mock get.php
// → Live renders. The screens are placeholders in this unit, so onboarding is driven through the `__tuo` debug handle.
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

  // Cold start: onboarding first.
  await expect(page.getByTestId('screen-onboarding')).toBeVisible();
  const getPhp = `${mock}/get.php?username=u1&password=${encodeURIComponent('p@ss/1')}&type=m3u_plus&output=ts`;
  const res = await page.evaluate((text) => window.__tuo!.data.addSource({ text }).then((r) => r.status), getPhp);
  expect(res).toBe('added');
  await expect(page.getByTestId('screen-live')).toBeVisible({ timeout: 30_000 });
  await page.waitForFunction(() => {
    const d = window.__tuo!.data; const s = d.activeSource();
    return !!s && (d.section(s, 'live')?.count ?? 0) > 0;
  }, undefined, { timeout: 30_000 });
  // The EPG addon is loaded with importScripts (worker) or a classic script (fallback) on the first EPG ingest.
  await page.waitForFunction(() => window.__tuo!.data.epgAddonLoaded(), undefined, { timeout: 45_000 });
  await page.waitForFunction(() => window.__tuo!.data.sync.status().phase === 'idle', undefined, { timeout: 45_000 });
  expect(await page.getByTestId('source-pill').isVisible()).toBe(true);
  expect(errors).toEqual([]);
});
