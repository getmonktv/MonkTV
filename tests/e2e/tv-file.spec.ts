import { chromium, expect, test } from '@playwright/test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Packaged TV apps (.wgt/.ipk) open index.html from file:. Desktop Chromium is a proxy only: what real
// Tizen/webOS webviews do is the spec-17 device gate. Both launch modes are recorded:
// - default: file: pages have origin "null" (the strict case this build must survive),
// - --allow-file-access-from-files: closer to how some packaged webviews treat local files.
// Needs `pnpm fixtures:build` (the TV dist) and the test server (an HLS URL to make the preset pick hls.js).
const A = 'http://localhost:4000';
const SRC = `${A}/x/-/hls_ts/master.m3u8`;
const chromiumArgs = ['--autoplay-policy=no-user-gesture-required', '--mute-audio'];

for (const app of ['tizen', 'webos']) {
  for (const fileAccess of [false, true]) {
    test(`${app} dist boots from file:// (${fileAccess ? 'with' : 'without'} --allow-file-access-from-files) and loads the hls-legacy chunk`, async ({ browserName }) => {
      test.skip(browserName !== 'chromium', 'TV webviews are Chromium-based; one run per mode is enough');
      const index = resolve(fileURLToPath(new URL('../../fixtures/apps', import.meta.url)), app, 'dist/index.html');
      expect(existsSync(index), `${index} missing: run pnpm fixtures:build`).toBe(true);
      const browser = await chromium.launch({ args: fileAccess ? [...chromiumArgs, '--allow-file-access-from-files'] : chromiumArgs });
      try {
        const page = await browser.newPage();
        // Desktop Chromium now plays HLS in <video>; Chromium 68 (Tizen 2020 / webOS 5) does not. Hide native HLS so
        // the TV preset (native first) falls through to hls.js and SystemJS must fetch the lazy hls-legacy chunk.
        await page.addInitScript(() => {
          const orig = HTMLMediaElement.prototype.canPlayType;
          HTMLMediaElement.prototype.canPlayType = function (t: string) { return /mpegurl/i.test(t) ? '' : orig.call(this, t); };
        });
        const errors: string[] = [];
        page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
        page.on('pageerror', (e) => errors.push(String(e)));
        const scripts: string[] = [];
        page.on('requestfinished', (r) => { if (r.resourceType() === 'script') scripts.push(r.url()); });
        await page.goto(`${pathToFileURL(index).href}?src=${encodeURIComponent(SRC)}`);
        await page.waitForFunction(() => !!(window as unknown as { player?: unknown }).player, null, { timeout: 15_000 });
        await expect.poll(() => scripts.some((u) => /\/assets\/hls-legacy-[^/]+\.js$/.test(u)), { timeout: 15_000 }).toBe(true);
        const cors = errors.filter((e) => /CORS|origin 'null'|System is not defined/i.test(e));
        expect(cors, cors.join('\n')).toEqual([]);
      } finally {
        await browser.close();
      }
    });
  }
}
