// Loading as a user meets it, with the browser's HTTP cache on (no Playwright routes: they bypass it). A local HTTPS
// front stands in for TMDB's API (proxied to the mock, +150 ms) and its image CDN (SVG art of ~20 KB, cached for a
// year like the real CDN, +100 ms; logos 404); every other host fails to resolve, so nothing leaves this machine.
// - phone (web build, 390×844, touch): cold start, warm start (hard: no list request before the first card), a fling
//   (hard: images requested while it moves, no logo asked until it rests), a sideways swipe, a tap on a card (title
//   name, backdrop request), and a logo that 404s (hard: asked once); the title page's opening (CPU 4×, logos served, a
//   finger held 100 ms on a card in view at rest): ms to its first frame and to the last change in view, what moved,
//   came late or was swapped (reported, no budget);
// - TV (webOS build, 1920×1080, CPU 6×): the next rows' posters are requested before the key that shows them (hard),
//   and a held key requests no image, prefetch included (hard); the title page's opening after OK on a card focused at
//   rest, as on the phone.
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
/** Logos 404 unless a step serves them (the title page's opening, with its logo). */
let logosOk = false;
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
      if (!logosOk && (/\.png($|\?)/.test(path) || /\/logo\//.test(path))) {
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
    /** The title page's opening after the last tap or OK (`titleOpening`). */
    __title: TitleRun | null;
  }
}

interface TitleRun {
  at: number;
  /** First frame with the header. */
  header: number;
  /** Last frame where something in the header's view changed: a place, an image becoming shown, a text. */
  last: number;
  /** Elements that moved or changed size once shown ("title-play 412"). */
  shifts: string[];
  /** What arrived after the first frame ("title-logo 380"). */
  late: string[];
  /** A name replaced by a logo, or a backdrop by another, once shown. */
  swaps: string[];
  prev: Record<string, string> | null;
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
  window.__title = null;
  const arm = (): void => {
    window.__title = { at: performance.now(), header: -1, last: -1, shifts: [], late: [], swaps: [], prev: null };
  };
  document.addEventListener(
    'touchstart',
    () => {
      P.tapAt = performance.now();
      arm();
    },
    true,
  );
  window.addEventListener(
    'keydown',
    (e) => {
      P.keys.push(performance.now());
      if (e.key === 'Enter') arm();
    },
    true,
  );
  /** Shown: loaded, decoded, and opaque up to the page (its own push fade is not the image's). */
  const shownImg = (img: HTMLImageElement | null, root: Element): boolean => {
    if (!img || !img.complete || !img.naturalWidth) return false;
    let o = 1;
    for (let e: Element | null = img; e && e !== root; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
    return o > 0.99;
  };
  /** What the title page's first screen shows, places relative to the page (its push moves the page, not them). */
  const titleNow = (): Record<string, string> | null => {
    const root = document.querySelector('[data-testid="screen-title"]');
    const header = root && root.querySelector('[data-testid="title-header"]');
    if (!root || !header) return null;
    const r0 = root.getBoundingClientRect();
    const out: Record<string, string> = {};
    for (const id of ['title-header', 'title-name', 'title-logo', 'title-facts', 'title-play', 'title-overview']) {
      const el = root.querySelector(`[data-testid="${id}"]`);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || r.top - r0.top >= innerHeight) continue;
      out[id] =
        `${Math.round(r.left - r0.left)},${Math.round(r.top - r0.top)},${Math.round(r.width)},${Math.round(r.height)}`;
    }
    // The sections under the header: where each starts, while in view.
    for (const sec of ['episodes', 'cast', 'collection', 'similar']) {
      const el = root.querySelector(`#title-sec-${sec}`);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.top - r0.top < innerHeight) out[`sec-${sec}`] = String(Math.round(r.top - r0.top));
    }
    const box = root.querySelector('[data-testid="title-box"]');
    const imgs = box ? Array.from(box.querySelectorAll('img')).filter((i) => shownImg(i, root)) : [];
    if (imgs.length) out.backdrop = '=' + imgs[imgs.length - 1]!.src;
    const logo = root.querySelector('[data-testid="title-logo"] img') as HTMLImageElement | null;
    if (shownImg(logo, root)) out.logoShown = '=1';
    const name = root.querySelector('[data-testid="title-name"]');
    if (name && Number(getComputedStyle(name).opacity) > 0.99) out.nameShown = '=1';
    const facts = root.querySelector('[data-testid="title-facts"]');
    if (facts) out.factsText = '=' + facts.textContent;
    return out;
  };
  const titleTick = (now: number): void => {
    const T = window.__title;
    if (!T || now - T.at > 6000) return;
    const cur = titleNow();
    if (!cur) return;
    const ms = Math.round(now - T.at);
    if (!T.prev) {
      T.header = now;
      T.last = now;
      T.prev = cur;
      return;
    }
    const prev = T.prev;
    let changed = false;
    for (const k of Object.keys(cur)) {
      if (prev[k] === cur[k]) continue;
      changed = true;
      if (prev[k] === undefined) T.late.push(`${k} ${ms}`);
      else if (cur[k]![0] !== '=') T.shifts.push(`${k} ${ms}`);
      else if (k === 'backdrop') T.swaps.push(`backdrop ${ms}`);
    }
    for (const k of Object.keys(prev)) if (cur[k] === undefined) changed = true;
    if (cur.logoShown && prev.nameShown && !cur.nameShown) T.swaps.push(`name→logo ${ms}`);
    if (changed) T.last = now;
    T.prev = cur;
  };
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
    titleTick(now);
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

/** The title page's opening since the last tap or OK, once it has rested 3.5 s: ms to the first frame with the header,
 *  ms to the last change in it (everything in its final place and shown), and what moved, came late or was swapped. */
async function titleOpening(
  page: Page,
): Promise<{ header: number; complete: number; shifts: string[]; late: string[]; swaps: string[] }> {
  await page.waitForFunction(() => (window.__title?.header ?? -1) >= 0, undefined, { timeout: 30_000, polling: 50 });
  await page.waitForTimeout(3500);
  const T = (await page.evaluate(() => window.__title))!;
  return {
    header: Math.round(T.header - T.at),
    complete: Math.round(T.last - T.at),
    shifts: T.shifts,
    late: T.late,
    swaps: T.swaps,
  };
}
const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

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
      // The page's backdrop: asked at the tap, or before it (the card was in view at rest: warmed, a negative ms). A
      // resource entry shows once its load ends.
      const backdrop = await page
        .waitForFunction(
          () => {
            const imgs = document.querySelectorAll('[data-testid="title-box"] img');
            const img = imgs[imgs.length - 1] as HTMLImageElement | undefined;
            return img && performance.getEntriesByName(img.src)[0]?.startTime;
          },
          undefined,
          { timeout: 5000, polling: 50 },
        )
        .then(
          (h) => h.jsonValue() as Promise<number>,
          () => undefined,
        );
      results.phoneTapTitleMs = Math.round(P.titleAt - P.tapAt);
      results.phoneTapBackdropMs = backdrop === undefined ? null : Math.round(backdrop - P.tapAt);
      soft(results.phoneTapTitleMs as number, 150, 'tap → title name');
      expect(backdrop, 'the backdrop is asked for').toBeDefined();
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
      const fromAt = Date.now();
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
      // The cards in view warm their title page (logos: TMDB's images answer) only once the list rests.
      const restAt = Date.now() - (await page.evaluate(() => performance.now() - window.__load.lastScroll));
      await page.waitForTimeout(1500);
      const logos = hits.filter((h) => h.host === 'api.themoviedb.org' && /\/images\?/.test(h.path));
      results.phoneFlingLogoAsksDuring = logos.filter((h) => h.at >= fromAt && h.at <= restAt).length;
      results.phoneFlingLogoAsksAtRest = logos.filter((h) => h.at > restAt).length;
      expect(results.phoneFlingLogoAsksDuring, 'logos asked while the list moves').toBe(0);
      soft(results.phoneFlingPaintMs as number, 250, 'phone fling: last scroll → posters painted');
      await shot(page, 'phone-fling');
    });
  });
  test('the title page opens complete on a phone', async ({ page }) => {
    mkdirSync(OUT, { recursive: true });
    logosOk = true;
    await skipGetStarted(page, WEB);
    // By night: a title shows its logo (by day its name, ui/Logo.tsx).
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.addInitScript(probe);
    await page.goto(WEB);
    await page.waitForFunction(() => window.__load.firstOk >= 0, undefined, { timeout: 60_000, polling: 50 });
    await page.waitForTimeout(1500);
    const cdp: CDPSession = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const runs: Awaited<ReturnType<typeof titleOpening>>[] = [];
    for (let i = 0; i < 3; i++) {
      const cards = page.locator('[data-testid^="card-home-trending-"]');
      let n = 0;
      let at: { x: number; y: number } | undefined;
      for (let k = 0; k < (await cards.count()); k++) {
        const b = await cards.nth(k).boundingBox();
        if (b && b.x >= 0 && b.x + b.width <= 390 && n++ === i) {
          at = { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) };
          break;
        }
      }
      expect(at, 'a card in view').toBeTruthy();
      // A finger's tap: down, 100 ms, up.
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at!] });
      await page.waitForTimeout(100);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      runs.push(await titleOpening(page));
      await shot(page, `phone-title-open-${i}`);
      await page.getByTestId('header-back').tap();
      await expect(page.getByTestId('screen-home')).toBeVisible();
      await page.waitForTimeout(1200);
    }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    logosOk = false;
    results.phoneTitleOpen = runs;
    results.phoneTitleHeaderMs = median(runs.map((r) => r.header));
    results.phoneTitleCompleteMs = median(runs.map((r) => r.complete));
    results.phoneTitleShifts = runs.reduce((n, r) => n + r.shifts.length, 0);
    // A card in view at rest: its logo and backdrop are in the page's first frame (the cards in view were warmed).
    results.phoneTitleArtLate = runs.flatMap((r) => r.late.filter((l) => /^(backdrop|logoShown|title-logo) /.test(l)));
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

  test('the title page opens complete on a slow TV', async ({ page }) => {
    mkdirSync(OUT, { recursive: true });
    logosOk = true;
    await skipGetStarted(page, '/');
    await page.addInitScript(probe);
    await page.goto('/');
    await expect(page.getByTestId('card-home-trending-0')).toBeVisible({ timeout: 60_000 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    await page.waitForTimeout(1500);
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(1500);
    const runs: Awaited<ReturnType<typeof titleOpening>>[] = [];
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('ArrowRight');
      // The focus rests on the card, then OK.
      await page.waitForTimeout(1500);
      await page.keyboard.press('Enter');
      runs.push(await titleOpening(page));
      await shot(page, `tv-title-open-${i}`);
      // The remote's Back (webOS: GoBack, key code 461).
      await page.evaluate(() => {
        for (const type of ['keydown', 'keyup']) {
          const e = new KeyboardEvent(type, { key: 'GoBack', bubbles: true, cancelable: true });
          Object.defineProperty(e, 'keyCode', { get: () => 461 });
          document.body.dispatchEvent(e);
        }
      });
      await expect(page.getByTestId('screen-home')).toBeVisible();
      await page.waitForTimeout(1500);
    }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    logosOk = false;
    results.tvTitleOpen = runs;
    results.tvTitleHeaderMs = median(runs.map((r) => r.header));
    results.tvTitleCompleteMs = median(runs.map((r) => r.complete));
    results.tvTitleShifts = runs.reduce((n, r) => n + r.shifts.length, 0);
  });
});
