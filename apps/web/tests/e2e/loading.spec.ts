// Nothing loads in pieces: Home's rows come from the device on a warm start and offline, the title page draws its
// header from the pressed card, a failed logo is asked once, and a first visit never shows a blank screen. Playwright
// routes bypass the HTTP cache, so these check the app's own logic.
import { expect, test, type Page, type Request } from '@playwright/test';
import { mock, openApp, shot, THEME } from './helpers';

const CARD = 'card-home-trending-0';

declare global {
  interface Window {
    __lists: number[];
    __cardAt: number;
    __frames: string[];
    __clickAt: number;
    __titleAt: number;
  }
}

/** In the page before the app: when each TMDB list request starts, and when the first trending card shows. */
function watch(): void {
  window.__lists = [];
  window.__cardAt = 0;
  const real = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (/^https:\/\/api\.themoviedb\.org\/3\/(trending|movie\/[a-z_]+|tv\/[a-z_]+)\?/.test(url))
      window.__lists.push(Date.now());
    return real(input, init);
  };
  const tick = (): void => {
    const el = document.querySelector('[data-testid="card-home-trending-0"]');
    if (el && el.getBoundingClientRect().width > 0) window.__cardAt = Date.now();
    else requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** The catalog writes its first pages 1 s after they arrive. */
const saved = (page: Page): Promise<void> => page.waitForTimeout(1500);

/** Every kept page `days` older, in the app's IndexedDB (kv store, JSON text). */
function age(page: Page, days: number): Promise<void> {
  return page.evaluate(
    (ms) =>
      new Promise<void>((done, fail) => {
        const open = indexedDB.open('monktv');
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('kv', 'readwrite');
          const kv = tx.objectStore('kv');
          const get = kv.get('catalog');
          get.onsuccess = () => {
            const v = JSON.parse(get.result as string) as { rows: Record<string, { at: number }> };
            for (const k of Object.keys(v.rows)) v.rows[k]!.at -= ms;
            kv.put(JSON.stringify(v), 'catalog');
          };
          tx.oncomplete = () => {
            db.close();
            done();
          };
          tx.onerror = () => fail(tx.error);
        };
      }),
    days * 86400_000,
  );
}

async function warmStart(page: Page, w: number): Promise<void> {
  await page.addInitScript(watch);
  await openApp(page);
  await expect(page.getByTestId(CARD)).toBeVisible();
  await saved(page);
  await test.step('warm start: the rows show before any list request', async () => {
    await page.reload();
    await expect(page.getByTestId(CARD)).toBeVisible();
    const r = await page.evaluate(() => ({ lists: window.__lists, cardAt: window.__cardAt }));
    expect(r.cardAt).toBeGreaterThan(0);
    expect(r.lists.filter((t) => t <= r.cardAt)).toEqual([]);
    await page.waitForTimeout(800);
    await shot(page, `loading-warm-${w}`);
  });
  await test.step('offline, pages 4 days old: still shown', async () => {
    await saved(page);
    await age(page, 4);
    await page.context().route(/^https:\/\/api\.themoviedb\.org\//, (r) => r.abort('internetdisconnected'));
    await page.reload();
    await expect(page.getByTestId(CARD)).toBeVisible();
    await expect(page.getByTestId('row-top10-movie')).toBeVisible();
    await page.waitForTimeout(800);
    await shot(page, `loading-offline-rows-${w}`);
  });
}

test.describe('TV size', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('L-1/2 warm start and offline at 1920', async ({ page }) => {
    await warmStart(page, 1920);
  });

  test('L-4 a logo that failed is asked once', async ({ page }) => {
    test.skip(THEME === 'light', 'Light draws no title logos (most are white)');
    // Per page load: openApp reloads once to set MONKTV_E2E_THEME.
    let load = 0;
    page.on('domcontentloaded', () => load++);
    const asked: Array<{ url: string; load: number }> = [];
    page.on('request', (r) => {
      if (/^https:\/\/image\.tmdb\.org\/t\/p\/\w+\/.*\.png$/.test(r.url())) asked.push({ url: r.url(), load });
    });
    const logos = (): string[] => asked.filter((a) => a.load === load).map((a) => a.url);
    await openApp(page);
    // The billboard asks for the hero's logo once its detail is there.
    await expect.poll(() => logos().length).toBe(1);
    const logo = logos()[0];
    await page.getByTestId('home-info').click();
    await expect(page.getByTestId('title-name')).toBeVisible();
    await page.waitForTimeout(600);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('home-billboard')).toBeVisible();
    await page.waitForTimeout(600);
    await page.getByTestId('home-info').click();
    await expect(page.getByTestId('title-name')).toBeVisible();
    await page.waitForTimeout(600);
    // The name stays in the logo's place.
    await expect(page.getByTestId('title-name')).toBeVisible();
    expect(logos().filter((u) => u === logo)).toHaveLength(1);
  });

  test('L-5 a first visit draws the screen at once after the press: no wait, no blank frame', async ({ page }) => {
    await page.addInitScript(() => {
      window.__frames = [];
      window.__clickAt = -1;
      window.__titleAt = -1;
      window.addEventListener('click', () => (window.__clickAt = performance.now()), true);
      const tick = (): void => {
        const has = (id: string): boolean => !!document.querySelector(`[data-testid="screen-${id}"]`);
        const now = has('title') ? 'title' : has('home') ? 'home' : 'none';
        if (now === 'title' && window.__titleAt < 0) window.__titleAt = performance.now();
        if (window.__frames[window.__frames.length - 1] !== now) window.__frames.push(now);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    // The title page's code arrives 300 ms after it is asked for, like a chunk on a slow TV.
    await page.route(/\/src\/screens\/title\//, async (r) => {
      await new Promise((go) => setTimeout(go, 300));
      await r.continue();
    });
    // Catalog requests in flight: a request the app cancels (leaving Home, closing the page) would end in a route
    // (helpers.offline) that can no longer answer it.
    const open = new Set<Request>();
    page.on('request', (q) => {
      if (q.url().indexOf('https://api.themoviedb.org/') === 0) open.add(q);
    });
    page.on('requestfinished', (q) => open.delete(q));
    page.on('requestfailed', (q) => open.delete(q));
    const quiet = () => expect.poll(() => open.size).toBe(0);
    await openApp(page);
    // Home idles: the other screens load meanwhile.
    await page.waitForTimeout(1500);
    await quiet();
    await page.getByTestId('card-home-trending-1').click();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    const r = await page.evaluate(() => ({ frames: window.__frames, ms: window.__titleAt - window.__clickAt }));
    expect(r.frames.slice(r.frames.indexOf('home'))).toEqual(['home', 'title']);
    // A few frames at most: the code was there before the press.
    expect(r.ms).toBeLessThan(100);
    // The detail is still on its way.
    await quiet();
  });
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('L-1/2 warm start and offline at 390 @phone', async ({ page }) => {
    await warmStart(page, 390);
  });

  test('L-3 the title page draws its header from the pressed card at once @phone', async ({ page }) => {
    await openApp(page);
    // The card's title as the mock catalog lists it (the second one: the first is the billboard's).
    const list = (await (
      await fetch(`${mock()}/tmdb/3/trending/all/day?api_key=tmdb-test-key&language=en-US&page=1`)
    ).json()) as {
      results: { media_type?: string; adult?: boolean; title?: string; name?: string; backdrop_path?: string }[];
    };
    const shown = list.results.filter((x) => (x.media_type === 'movie' || x.media_type === 'tv') && !x.adult);
    const card = shown[1]!;
    const backdrop = `https://image.tmdb.org/t/p/w1280${card.backdrop_path}`;
    // The detail answers 3 s late.
    await page.context().route(/^https:\/\/api\.themoviedb\.org\/3\/(movie|tv)\/\d+\?/, async (r) => {
      await new Promise((go) => setTimeout(go, 3000));
      await r.fulfill({
        response: await r.fetch({
          url: r.request().url().replace('https://api.themoviedb.org/3/', `${mock()}/tmdb/3/`),
        }),
      });
    });
    const images: string[] = [];
    page.on('request', (r) => {
      if (r.url().indexOf('https://image.tmdb.org/') === 0) images.push(r.url());
    });
    await page.waitForTimeout(500);
    expect(images).not.toContain(backdrop);
    await page.getByTestId('card-home-trending-1').tap();
    await expect(page.getByTestId('title-name')).toHaveText(card.title ?? card.name ?? '', { timeout: 500 });
    expect(images).toContain(backdrop);
    // Once the page has slid in (≤ 220 ms).
    await shot(page, 'loading-title-first-frame');
    const before = await page.getByTestId('title-facts').boundingBox();
    // The detail arrives: the name keeps its slot, nothing below it moves.
    await page.waitForTimeout(3500);
    expect(await page.getByTestId('title-facts').boundingBox()).toEqual(before);
    await expect(page.getByTestId('header-back')).toBeVisible();
    await shot(page, 'loading-title-detail');
    await page.getByTestId('header-back').tap();
    await expect(page.getByTestId('screen-home')).toBeVisible();
  });
});
