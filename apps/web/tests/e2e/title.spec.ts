// The title page as a user meets it: the text in the app language, cast photos (initials without one), More like this
// and a page that scrolls to the end; the media box with nothing over it (Back sits in a bar above the page on a
// phone); skeletons that stand where the content lands. Silent, against the mock (helpers.ts).
import { expect, test, type Page } from '@playwright/test';
import { focusedTestId, mock, openApp, press, settle, shot } from './helpers';

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;
type Json = Record<string, unknown>;

/** Answers TMDB's movie details from the mock, changed by `change`, once `hold` resolves. Registered after openApp's
 *  routes, so it runs first; a title Home already asked for is in the catalog's cache and does not come here. */
async function movieDetail(page: Page, change: (j: Json) => void, hold?: Promise<void>): Promise<void> {
  await page.context().route(/^https:\/\/api\.themoviedb\.org\/3\/movie\/\d+\?/, async (r) => {
    if (hold) await hold;
    const res = await r.fetch({ url: r.request().url().replace('https://api.themoviedb.org/3/', `${mock()}/tmdb/3/`) });
    const j = (await res.json()) as Json;
    change(j);
    await r.fulfill({ json: j });
  });
}

/** A gate a route waits on. */
function gate(): { hold: Promise<void>; release(): void } {
  let release = (): void => undefined;
  const hold = new Promise<void>((f) => (release = f));
  return { hold, release };
}

type Box = { x: number; y: number; w: number; h: number };
const rect = (page: Page, sel: string): Promise<Box> =>
  page
    .locator(sel)
    .first()
    .evaluate((e) => {
      const r = e.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    });

/** Of 25 points spread over the media box, those where something else is on top. */
const covered = (page: Page): Promise<number> =>
  page.getByTestId('title-box').evaluate((box) => {
    const r = box.getBoundingClientRect();
    let bad = 0;
    for (let i = 0; i < 5; i++)
      for (let j = 0; j < 5; j++) {
        const x = r.left + ((i + 0.5) * r.width) / 5,
          y = r.top + ((j + 0.5) * r.height) / 5;
        if (!document.elementFromPoint(x, y)?.closest('[data-testid="title-box"]')) bad++;
      }
    return bad;
  });

/** The title page's scroll view: its size, and scrolled to `to` when given. */
const scroller = (page: Page, to?: number) =>
  page.getByTestId('screen-title').evaluate((root, y) => {
    const s = Array.from(root.querySelectorAll<HTMLElement>('*')).find((e) =>
      /^(auto|scroll)$/.test(getComputedStyle(e).overflowY),
    )!;
    if (y !== undefined) s.scrollTop = y;
    return { height: s.scrollHeight, view: s.clientHeight, top: s.scrollTop };
  }, to);

test.describe('phone', () => {
  test.use({ ...PHONE, locale: 'it-IT' });

  test("10i. @phone the IMDb score, as ARVIO: its badge in the title page and on Home's billboard", async ({
    page,
  }) => {
    await openApp(page);
    await expect(page.getByTestId('home-facts').getByTestId('facts-imdb')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('home-facts').getByTestId('facts-imdb')).toContainText(/IMDb\s*\d/);
    await page.getByTestId('card-home-trending-1').click();
    await expect(page.getByTestId('title-facts').getByTestId('facts-imdb')).toBeVisible({ timeout: 10_000 });
    await shot(page, '10i-imdb');
  });

  test('10p. @phone Italian text, cast photos and initials, More like this, the page scrolls to the end', async ({
    page,
  }) => {
    await openApp(page);
    // A real-sized answer: a long overview, 20 people (the first without a photo), 20 similar titles.
    await movieDetail(page, (j) => {
      if (j.overview) j.overview = `${j.overview} ${j.overview} ${j.overview}`;
      j.credits = {
        cast: Array.from({ length: 20 }, (_, k) => ({
          name: k ? `Attore Numero${k}` : 'Keanu Reeves',
          character: `Ruolo ${k}`,
          ...(k ? { profile_path: `/p${k}.jpg` } : {}),
        })),
      };
      j.similar = {
        results: Array.from({ length: 20 }, (_, k) => ({
          id: 90000 + k,
          title: `Simile ${k}`,
          poster_path: `/s${k}.jpg`,
          release_date: '2001-01-01',
        })),
      };
    });
    await page.getByTestId('menu-movies').click();
    await page.getByTestId('browse-cell-1').click();
    await expect(page.getByTestId('title-cast')).toBeVisible();
    // Italian (the mock's English answers start with "EN").
    await expect(page.getByTestId('title-overview')).toBeVisible();
    expect(await page.getByTestId('title-overview').textContent()).not.toMatch(/^EN /);
    // Photos load without a scroll; the person without one shows initials.
    await expect.poll(() => page.locator('[data-testid="title-cast"] img').count()).toBeGreaterThan(3);
    await expect(page.getByTestId('title-cast-initials-0')).toHaveText('KR');
    await expect(page.getByTestId('title-cast-initials-0').locator('xpath=..').locator('img')).toHaveCount(0);
    // The web build has the trailer engine, and the mock's titles have trailers.
    await expect(page.getByTestId('title-trailer')).toBeVisible();
    await shot(page, '10p-title-top');

    const before = await scroller(page);
    expect(before.height).toBeGreaterThan(before.view + 300);
    const after = await scroller(page, before.height);
    expect(after.top).toBe(before.height - before.view);
    await expect(page.getByTestId('row-similar')).toBeInViewport();
    await expect.poll(() => page.locator('[data-testid="row-similar"] img').count()).toBeGreaterThan(2);
    // The bar stays above the page: Back is there at the end too, and works.
    await expect(page.getByTestId('header-back')).toBeInViewport();
    await shot(page, '10p-title-end');
    await page.getByTestId('header-back').click();
    await expect(page.getByTestId('screen-browse')).toBeVisible();
  });

  test('10b. @phone Back in a bar above a 16:9 box that nothing covers', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('home-info').click();
    await expect(page.getByTestId('title-box')).toBeVisible();
    await settle(page);
    const bar = await rect(page, '[data-testid="title-bar"]');
    const back = await rect(page, '[data-testid="header-back"]');
    const box = await rect(page, '[data-testid="title-box"]');
    expect(back.y).toBeGreaterThanOrEqual(bar.y);
    expect(back.y + back.h).toBeLessThanOrEqual(bar.y + bar.h);
    expect(box).toEqual({ x: 0, y: bar.y + bar.h, w: 390, h: 219 });
    expect((await rect(page, '[data-testid="title-name"]')).y).toBeGreaterThanOrEqual(box.y + box.h);
    // The backdrop is in the box, and nothing of ours lies over it.
    await expect(page.getByTestId('title-box').locator('img')).toHaveCount(1);
    expect(await covered(page)).toBe(0);
    await shot(page, '10b-title-box');
  });

  test('10s. @phone the cast and episode skeletons stand where the cast and the episodes land', async ({ page }) => {
    await openApp(page);
    const detail = gate();
    await movieDetail(page, () => undefined, detail.hold);
    await page.getByTestId('menu-movies').click();
    await page.getByTestId('browse-cell-3').click();
    await expect(page.getByTestId('title-cast-loading')).toBeVisible();
    // The card's art and overview at once; the name's slot waits for the detail (logo or name, decided once).
    await expect(page.getByTestId('title-overview')).toBeVisible();
    await expect(page.getByTestId('title-name')).toHaveCount(0);
    await settle(page);
    const circle = await rect(page, '[data-testid="title-cast-loading"] > div > div');
    await shot(page, '10s-title-loading');
    detail.release();
    await expect(page.getByTestId('title-cast-circle-0')).toBeVisible();
    await settle(page);
    await expect(page.getByTestId('title-cast-loading')).toHaveCount(0);
    expect(await rect(page, '[data-testid="title-cast-circle-0"]')).toEqual(circle);

    const season = gate();
    await page.context().route(/^https:\/\/api\.themoviedb\.org\/3\/tv\/\d+\/season\/\d+/, async (r) => {
      await season.hold;
      await r.fallback();
    });
    await page.getByTestId('menu-series').click();
    await page.getByTestId('browse-cell-0').click();
    await expect(page.getByTestId('title-ep-loading')).toBeVisible();
    await settle(page);
    const still = await rect(page, '[data-testid="title-ep-loading"] > div > div');
    await shot(page, '10s-title-ep-loading');
    season.release();
    await expect(page.getByTestId('title-ep-0')).toBeVisible();
    await settle(page);
    const row = await rect(page, '[data-testid="title-ep-0"]');
    expect([row.x, row.y]).toEqual([still.x, still.y]);
    // The rows in view get their stills (the page knows where they are from the sections' heights).
    await expect.poll(() => page.locator('[data-testid="title-ep-0"] img').count()).toBe(1);
  });
});

test.describe('TV', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('10t. keys: the box top-right with nothing over it, the text on its left, the actions under it', async ({
    page,
  }) => {
    await openApp(page);
    await press(page, 'ArrowRight');
    await press(page, 'Enter');
    await expect(page.getByTestId('title-box')).toBeVisible();
    await settle(page);
    await expect.poll(() => focusedTestId(page)).toBe('title-play');
    const box = await rect(page, '[data-testid="title-box"]');
    expect(box.y).toBe(0);
    expect(box.x + box.w).toBe(1920);
    expect(box.w).toBeGreaterThan(1000);
    expect(Math.abs(box.w / box.h - 16 / 9)).toBeLessThan(0.01);
    const name = await rect(page, '[data-testid="title-name"]');
    const overview = await rect(page, '[data-testid="title-overview"]');
    expect(Math.max(name.x + name.w, overview.x + overview.w)).toBeLessThanOrEqual(box.x - 48);
    // Not Play: it has the focus, which lifts it.
    expect((await rect(page, '[data-testid="title-sources"]')).y).toBeGreaterThanOrEqual(box.y + box.h + 24);
    expect(await covered(page)).toBe(0);
    await expect(page.getByTestId('title-trailer')).toBeVisible();
    await shot(page, '10t-title-tv');
  });

  test('10u. the TV title page while its detail loads: the card header, the cast skeleton', async ({ page }) => {
    await openApp(page);
    const detail = gate();
    await movieDetail(page, () => undefined, detail.hold);
    await page.getByTestId('menu-movies').click();
    await page.getByTestId('browse-cell-3').click();
    await expect(page.getByTestId('title-cast-loading')).toBeVisible();
    await shot(page, '10u-title-tv-loading');
    detail.release();
    await expect(page.getByTestId('title-cast')).toBeVisible();
    expect(await covered(page)).toBe(0);
  });
});
