// Nothing loads in pieces: Home's rows come from the device on a warm start and offline, the title page draws its
// header from the pressed card, a failed logo is asked once, and a first visit never shows a blank screen. Playwright
// routes bypass the HTTP cache, so these check the app's own logic.
import { expect, test, type Page, type Request, type Route } from '@playwright/test';
import { mock, openApp, settle, shot, THEME } from './helpers';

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

/** The title page opened from a card while its detail (1 s), the IMDb score (1.5 s) and the logo come late: as ARVIO,
 *  the name's slot stays empty until the logo is known, then the logo fades in (the name is never shown and replaced);
 *  the facts line keeps its place, with the IMDb badge's place kept, and only the badge (never a TMDB star) shows. */
async function titleLoads(page: Page, w: number): Promise<void> {
  test.skip(THEME === 'light', 'Light draws no title logos: the name shows at once');
  await page.addInitScript(() => {
    const seen: Record<string, boolean> = {};
    (window as unknown as { __seen: Record<string, boolean> }).__seen = seen;
    const tick = (): void => {
      for (const id of ['title-name', 'title-logo', 'facts-imdb'])
        if (document.querySelector(`[data-testid="${id}"]`)) seen[id] = true;
      if (/★/.test(document.querySelector('[data-testid="title-facts"]')?.textContent ?? '')) seen.star = true;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await openApp(page);
  const list = (await (
    await fetch(`${mock()}/tmdb/3/trending/all/day?api_key=tmdb-test-key&language=en-US&page=1`)
  ).json()) as { results: { media_type?: string; adult?: boolean; backdrop_path?: string }[] };
  const card = list.results.filter((x) => (x.media_type === 'movie' || x.media_type === 'tv') && !x.adult)[1]!;
  const backdrop = `https://image.tmdb.org/t/p/w1280${card.backdrop_path}`;
  const late = (ms: number) => async (r: Route) => {
    await new Promise((go) => setTimeout(go, ms));
    await r.fallback();
  };
  await page.context().route(/^https:\/\/api\.themoviedb\.org\/3\/(movie|tv)\/\d+\?/, late(1000));
  await page.context().route(/^https:\/\/v3-cinemeta\.strem\.io\//, late(1500));
  // Logos load here (the mock's 404 elsewhere): a wide white word.
  await page.context().route(/^https:\/\/image\.tmdb\.org\/t\/p\/\w+\/.*\.png$/, async (r) => {
    await new Promise((go) => setTimeout(go, 200));
    await r.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      body:
        '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="200"><text x="0" y="170" font-size="180" ' +
        'font-family="serif" font-weight="bold" fill="#fff">LOGO</text></svg>',
    });
  });
  const images: string[] = [];
  page.on('request', (r) => {
    if (r.url().indexOf('https://image.tmdb.org/') === 0) images.push(r.url());
  });
  await page.waitForTimeout(500);
  await page.getByTestId('card-home-trending-1').click();
  await expect(page.getByTestId('screen-title')).toBeVisible();
  expect(images).toContain(backdrop);
  await page.waitForTimeout(300);
  await shot(page, `loading-title-first-${w}`, false);
  const boxOf = async (id: string) => page.getByTestId(id).boundingBox();
  const first = {
    facts: await boxOf('title-facts'),
    play: await boxOf('title-play'),
    overview: await boxOf('title-overview'),
    badge: await boxOf('facts-imdb-wait'),
  };
  // Nothing in the name's slot yet, no rating: the place is kept.
  await expect(page.getByTestId('title-name')).toHaveCount(0);
  await expect(page.getByTestId('title-logo')).toHaveCount(0);
  await expect(page.getByTestId('facts-imdb')).toHaveCount(0);
  expect(first.badge).not.toBeNull();
  // The detail, the logo and the score arrive.
  await expect(page.getByTestId('title-logo')).toBeVisible({ timeout: 4000 });
  await expect(page.getByTestId('facts-imdb')).toContainText(/IMDb\s*\d/, { timeout: 4000 });
  await settle(page);
  await shot(page, `loading-title-loaded-${w}`);
  expect(await boxOf('title-facts')).toEqual(first.facts);
  expect(await boxOf('title-play')).toEqual(first.play);
  // Its 4 lines' place is kept (the mock's card and detail texts differ).
  const overview = (await boxOf('title-overview'))!;
  expect([overview.x, overview.y]).toEqual([first.overview!.x, first.overview!.y]);
  const badge = (await boxOf('facts-imdb'))!;
  expect([badge.x, badge.y, badge.height]).toEqual([first.badge!.x, first.badge!.y, first.badge!.height]);
  expect(Math.abs(badge.width - first.badge!.width)).toBeLessThan(1);
  // Never a name replaced by the logo, never a star replaced by the badge.
  const seen = await page.evaluate(() => (window as unknown as { __seen: Record<string, boolean> }).__seen);
  expect(seen).toEqual({ 'title-logo': true, 'facts-imdb': true });
}

test.describe('TV size', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('L-1/2 warm start and offline at 1920', async ({ page }) => {
    await warmStart(page, 1920);
  });

  test('L-3 the title page while its detail loads: nothing swaps, nothing moves', async ({ page }) => {
    await titleLoads(page, 1920);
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

  test('L-3 the title page while its detail loads: nothing swaps, nothing moves @phone', async ({ page }) => {
    await titleLoads(page, 390);
  });
});
