// Loading as a user meets it, with the browser's HTTP cache on (no Playwright routes: they bypass it). A local HTTPS
// front stands in for TMDB's API (proxied to the mock, +150 ms) and its image CDN (SVG art of ~20 KB, cached for a
// year like the real CDN, +100 ms; logos 404); every other host fails to resolve, so nothing leaves this machine.
// - phone (web build, 390×844, touch): cold start, warm start (hard: no list request before the first card), a fling
//   (hard: images requested while it moves), a sideways swipe, a tap on a card (title name, backdrop request), and a
//   logo that 404s (hard: asked once);
// - TV (webOS build, 1920×1080, CPU 6×): the next rows' posters are requested before the key that shows them (hard),
//   and a held key requests no image, prefetch included (hard).
// Soft budgets as in the loading spec §9.3. Results: test-results/perf/loading.json, a table on stdout, screenshots
// test-results/perf/loading-*.png (look at them: a number does not prove that posters show).
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createSecureServer, type Http2SecureServer } from 'node:http2';
import { join } from 'node:path';
import { putKv } from '../e2e/helpers';

const OUT = join(process.cwd(), 'test-results', 'perf');
const FRONT_PORT = Number(process.env.MONKTV_PERF_FRONT_PORT || 5392);
const WEB = `http://localhost:${process.env.MONKTV_PERF_WEB_PORT || 5393}/`;
const API_MS = 150;
const IMG_MS = 100;
const UA68 =
  'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/68.0.3440.106 Safari/537.36 WebAppManager';
// The certificate playwright.config.ts made for the front; it also points the catalog's hosts here.
const tls = {
  key: readFileSync(join(OUT, 'front', 'key.pem')),
  cert: readFileSync(join(OUT, 'front', 'cert.pem')),
};

interface Hit {
  host: string;
  path: string;
  at: number;
}
const hits: Hit[] = [];
const hue = (s: string): number => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % 360;
};
/** Flat art per URL, padded to about the size of a real poster. */
const art = (url: string): string => {
  const h = hue(url);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900" viewBox="0 0 600 900"><rect width="600" height="900" fill="hsl(${h},30%,30%)"/>` +
    `<circle cx="300" cy="380" r="150" fill="hsl(${(h + 60) % 360},35%,42%)"/><!--${'x'.repeat(20_000)}--></svg>`
  );
};
let server: Http2SecureServer;
test.beforeAll(async () => {
  server = createSecureServer({ key: tls.key, cert: tls.cert, allowHTTP1: true }, (req, res) => {
    const host = String(req.headers[':authority'] ?? req.headers.host ?? '').split(':')[0]!;
    const path = req.url || '/';
    hits.push({ host, path, at: Date.now() });
    if (host === 'api.themoviedb.org') {
      setTimeout(() => {
        fetch(`${process.env.MONKTV_E2E_MOCK}/tmdb${path}`).then(
          async (r) => {
            res.writeHead(r.status, {
              'content-type': r.headers.get('content-type') || 'application/json',
              'access-control-allow-origin': '*',
            });
            res.end(Buffer.from(await r.arrayBuffer()));
          },
          () => {
            res.writeHead(502);
            res.end();
          },
        );
      }, API_MS);
      return;
    }
    setTimeout(() => {
      if (/\.png($|\?)/.test(path) || /\/logo\//.test(path)) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=31919000' });
      res.end(art(host + path));
    }, IMG_MS);
  });
  await new Promise<void>((go) => server.listen(FRONT_PORT, '127.0.0.1', go));
});
test.afterAll(async () => {
  await new Promise((go) => server.close(go));
  writeFileSync(join(OUT, 'loading.json'), JSON.stringify(results, null, 1));
  console.log(
    `\n${Object.entries(results)
      .map(([k, v]) => `${k.padEnd(34)} ${JSON.stringify(v)}`)
      .join('\n')}\n`,
  );
});

const results: Record<string, unknown> = {};

declare global {
  interface Window {
    __load: {
      firstOk: number;
      okSince: number;
      lastScroll: number;
      lists: number[];
      cardAt: number;
      tapAt: number;
      titleAt: number;
      keys: number[];
    };
  }
}

/** In the page before the app: when the posters in view are all painted, scrolls, list requests, taps, keys. */
function probe(): void {
  const P = (window.__load = {
    firstOk: -1,
    okSince: -1,
    lastScroll: -1,
    lists: [] as number[],
    cardAt: -1,
    tapAt: -1,
    titleAt: -1,
    keys: [] as number[],
  });
  performance.setResourceTimingBufferSize(20_000);
  const realFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (/^https:\/\/api\.themoviedb\.org\/3\/(trending|movie\/[a-z_]+|tv\/[a-z_]+)\?/.test(url))
      P.lists.push(performance.now());
    return realFetch(input, init);
  };
  document.addEventListener('scroll', () => (P.lastScroll = performance.now()), true);
  document.addEventListener('touchstart', () => (P.tapAt = performance.now()), true);
  window.addEventListener('keydown', () => P.keys.push(performance.now()), true);
  /** Every Home card in view shows its art: loaded, decoded and fully opaque. */
  const painted = (): boolean => {
    let n = 0;
    const cards = document.querySelectorAll('[data-testid^="card-home-"]');
    for (let i = 0; i < cards.length; i++) {
      const r = cards[i]!.getBoundingClientRect();
      if (!r.width || r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) continue;
      n++;
      const img = cards[i]!.querySelector('img');
      if (!img || !img.complete || !img.naturalWidth || getComputedStyle(img).opacity !== '1') return false;
    }
    return n > 0;
  };
  const tick = (): void => {
    const now = performance.now();
    if (P.cardAt < 0 && document.querySelector('[data-testid^="card-home-"]')) P.cardAt = now;
    if (painted()) {
      if (P.okSince < 0) P.okSince = now;
      if (P.firstOk < 0) P.firstOk = now;
    } else P.okSince = -1;
    if (P.titleAt < 0 && P.tapAt >= 0 && document.querySelector('[data-testid="title-name"]')) P.titleAt = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

const load = (page: Page) => page.evaluate(() => window.__load);
const shot = (page: Page, name: string) => page.screenshot({ path: join(OUT, `loading-${name}.png`) });
/** Image requests the page made (resource timing, cache hits included) that started in [from, to]. */
const imagesIn = (page: Page, from: number, to: number) =>
  page.evaluate(
    ([a, b]) =>
      performance
        .getEntriesByType('resource')
        .filter((e) => /^https:\/\/(image\.tmdb\.org|images\.metahub\.space)\//.test(e.name))
        .filter((e) => e.startTime >= a! && e.startTime <= b!).length,
    [from, to],
  );
/** Waits until nothing scrolled for 400 ms and the posters in view are painted; returns ms from the last scroll. */
async function settledPaint(page: Page): Promise<number> {
  await page.waitForFunction(
    () => {
      const P = window.__load;
      return performance.now() - P.lastScroll > 400 && P.okSince >= 0;
    },
    undefined,
    { timeout: 30_000, polling: 50 },
  );
  const P = await load(page);
  return Math.round(Math.max(0, P.okSince - P.lastScroll));
}
/** The guided setup done, before the app's first start: the budgets measure Home's rows as a returning user sees them.
 *  `origin`: a page of the app's origin that is not the app. */
const skipGetStarted = async (page: Page, origin: string): Promise<void> => {
  await page.goto(`${origin}icon.png`);
  await putKv(page, 'app:profiles', { list: [{ id: 'main', name: '', color: 0 }], current: 'main' });
  await putKv(page, 'app:settings', { hints: ['home-hold', 'tv-hold', 'player-gestures', 'live-keys'] });
};
const soft = (value: number, budget: number, what: string): void => {
  expect.soft(value, `${what}: ${value} ms (budget ${budget} ms)`).toBeLessThanOrEqual(budget);
};

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('loading on a phone', async ({ page }) => {
    mkdirSync(OUT, { recursive: true });
    await skipGetStarted(page, WEB);
    await page.addInitScript(probe);
    const cdp: CDPSession = await page.context().newCDPSession(page);
    // The memory of failed images lives as long as the page: counted from the last load.
    let loadedAt = 0;

    await test.step('cold start', async () => {
      await page.goto(WEB);
      await page.waitForFunction(() => window.__load.firstOk >= 0, undefined, { timeout: 60_000, polling: 50 });
      const P = await load(page);
      results.phoneColdPaintedMs = Math.round(P.firstOk);
      results.phoneColdCardMs = Math.round(P.cardAt);
      soft(results.phoneColdPaintedMs as number, 900, 'phone cold start → posters painted');
      await shot(page, 'phone-cold');
    });

    await test.step('warm start', async () => {
      // The catalog writes its first pages 1 s after they arrive.
      await page.waitForTimeout(1500);
      loadedAt = Date.now();
      await page.reload();
      await page.waitForFunction(() => window.__load.firstOk >= 0, undefined, { timeout: 60_000, polling: 50 });
      const P = await load(page);
      results.phoneWarmListsBeforeCard = P.lists.filter((t) => t <= P.cardAt).length;
      results.phoneWarmPaintedMs = Math.round(P.firstOk);
      expect(results.phoneWarmListsBeforeCard, 'warm start: list requests before the first card').toBe(0);
      soft(results.phoneWarmPaintedMs as number, 450, 'phone warm start → posters painted');
      await shot(page, 'phone-warm');
    });

    await test.step('sideways swipe on the first row', async () => {
      await page.waitForTimeout(1000);
      const box = (await page.getByTestId('row-trending').boundingBox())!;
      await cdp.send('Input.synthesizeScrollGesture', {
        x: 300,
        y: Math.round(box.y + box.height * 0.6),
        xDistance: -900,
        speed: 3000,
        gestureSourceType: 'touch',
        preventFling: false,
      });
      results.phoneSwipePaintMs = await settledPaint(page);
      soft(results.phoneSwipePaintMs as number, 250, 'phone swipe: last scroll → posters painted');
      await shot(page, 'phone-swipe');
    });

    await test.step('tap a card: the title page', async () => {
      const cards = page.locator('[data-testid^="card-home-trending-"]');
      let card = cards.first();
      for (let i = 0; i < (await cards.count()); i++) {
        const b = await cards.nth(i).boundingBox();
        if (b && b.x >= 0 && b.x + b.width <= 390) {
          card = cards.nth(i);
          break;
        }
      }
      const name = await card.getAttribute('aria-label');
      await card.tap();
      await page.waitForFunction(() => window.__load.titleAt >= 0, undefined, { timeout: 30_000, polling: 20 });
      // The page names it from the detail, in the app's language: the mock's English translation is "English <name>".
      await expect(page.getByTestId('title-name')).toContainText(name ?? '');
      const P = await load(page);
      // A resource entry shows once its load ends.
      const backdrop = await page
        .waitForFunction(
          (from) =>
            performance
              .getEntriesByType('resource')
              .filter((e) => e.name.indexOf('https://image.tmdb.org/t/p/w1280/') === 0 && e.startTime >= from)
              .map((e) => e.startTime)[0],
          P.tapAt,
          { timeout: 5000, polling: 50 },
        )
        .then(
          (h) => h.jsonValue() as Promise<number>,
          () => -1,
        );
      results.phoneTapTitleMs = Math.round(P.titleAt - P.tapAt);
      results.phoneTapBackdropMs = backdrop >= 0 ? Math.round(backdrop - P.tapAt) : -1;
      soft(results.phoneTapTitleMs as number, 150, 'tap → title name');
      expect(backdrop, 'the backdrop is asked for at the tap').toBeGreaterThanOrEqual(0);
      soft(results.phoneTapBackdropMs as number, 30, 'tap → backdrop request');
      await page.waitForTimeout(800);
      await shot(page, 'phone-title');
      await page.getByTestId('header-back').tap();
      await expect(page.getByTestId('screen-home')).toBeVisible();
    });

    await test.step('a logo that 404s is asked once', async () => {
      // By night (the system's, which the app follows): by day a title shows its name, never its logo (ui/Logo.tsx).
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.getByTestId('home-info').tap();
      await expect(page.getByTestId('title-name')).toBeVisible();
      await page.waitForTimeout(800);
      await page.getByTestId('header-back').tap();
      await page.getByTestId('home-info').tap();
      await expect(page.getByTestId('title-name')).toBeVisible();
      await page.waitForTimeout(800);
      const logos = hits
        .filter((h) => h.at >= loadedAt && h.host === 'image.tmdb.org' && /\.png$/.test(h.path))
        .map((h) => h.path);
      const most = Math.max(0, ...logos.map((l) => logos.filter((x) => x === l).length));
      results.phoneLogoRequests = { urls: new Set(logos).size, mostPerUrl: most };
      expect(logos.length, 'the hero has a logo').toBeGreaterThan(0);
      expect(most, 'no logo URL is asked twice').toBe(1);
      await page.getByTestId('header-back').tap();
      await expect(page.getByTestId('screen-home')).toBeVisible();
    });

    await test.step('fling', async () => {
      await page.waitForTimeout(1000);
      const from = await page.evaluate(() => performance.now());
      await cdp.send('Input.synthesizeScrollGesture', {
        x: 195,
        y: 650,
        yDistance: -1600,
        speed: 3000,
        gestureSourceType: 'touch',
        preventFling: false,
      });
      results.phoneFlingPaintMs = await settledPaint(page);
      const P = await load(page);
      results.phoneFlingImagesDuring = await imagesIn(page, from, P.lastScroll);
      expect(results.phoneFlingImagesDuring, 'images asked while the list moves').toBeGreaterThanOrEqual(1);
      soft(results.phoneFlingPaintMs as number, 250, 'phone fling: last scroll → posters painted');
      await shot(page, 'phone-fling');
    });
  });
});

test.describe('TV', () => {
  test.use({ viewport: { width: 1920, height: 1080 }, userAgent: UA68 });

  test('loading on a slow TV', async ({ page }) => {
    mkdirSync(OUT, { recursive: true });
    await skipGetStarted(page, '/');
    await page.addInitScript(probe);
    await page.goto('/');
    await expect(page.getByTestId('card-home-trending-0')).toBeVisible({ timeout: 60_000 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    await page.waitForTimeout(1500);
    // Into the rows.
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(1500);

    await test.step('one Down after a rest: the row it brings into view was prefetched', async () => {
      const rows = page.locator('[data-testid="screen-home"] [data-testid^="row-"]');
      const withArt = await rows.evaluateAll((els) => els.map((e) => !!e.querySelector('img')));
      const next = withArt.lastIndexOf(true) + 1;
      expect(next, 'a row below the images').toBeLessThan(withArt.length);
      const keyAt = Date.now();
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(1500);
      const srcs = await rows
        .nth(next)
        .locator('img')
        .evaluateAll((els) => els.slice(0, 4).map((e) => new URL((e as HTMLImageElement).src).pathname));
      const before = srcs.filter((p) => hits.some((h) => h.path === p && h.at < keyAt)).length;
      results.tvNextRowPostersBeforeKey = `${before} of ${srcs.length}`;
      expect(srcs.length, 'the row shows posters').toBeGreaterThan(0);
      expect(before, 'posters asked before the key').toBeGreaterThanOrEqual(1);
      await shot(page, 'tv-down');
    });

    await test.step('a held Down asks for no image until the keys rest', async () => {
      await page.waitForTimeout(1500);
      await page.evaluate(() => {
        window.__load.keys = [];
      });
      const sent: Promise<void>[] = [];
      for (let i = 0; i < 12; i++) {
        sent.push(page.keyboard.down('ArrowDown'));
        await page.waitForTimeout(50);
      }
      await Promise.all(sent);
      await page.keyboard.up('ArrowDown');
      await page.waitForTimeout(1500);
      const keys = (await load(page)).keys;
      const early = await imagesIn(page, keys[0]!, keys[keys.length - 1]! + 120);
      results.tvHeldImagesBeforeRest = early;
      // Which, and how long after the key before each (a cause to look for when there are some).
      results.tvHeldEarly = await page.evaluate(
        ([a, b, ks]) =>
          performance
            .getEntriesByType('resource')
            .filter((e) => /^https:\/\/(image\.tmdb\.org|images\.metahub\.space)\//.test(e.name))
            .filter((e) => e.startTime >= a! && e.startTime <= b!)
            .map(
              (e) =>
                `${Math.round(e.startTime - Math.max(...ks.filter((k) => k <= e.startTime)))} ms ${e.name.slice(-30)}`,
            ),
        [keys[0]!, keys[keys.length - 1]! + 120, keys] as const,
      );
      expect(early, 'image requests while the key is held').toBe(0);
      await shot(page, 'tv-held');
    });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  });
});
