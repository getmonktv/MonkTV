// Home as a user meets it: rows in the user's order (moved, reset), rows of their own (TMDB filters, pasted TMDB links:
// a list, a person, a collection, a studio; an MDBList link refused on the web), the hero picked per visit (a phone
// swipes through the visit's heroes; a restart picks another), the TV heading of the focused row, Continue watching with
// the title logo and the minutes left, a title taken off Continue watching (a held finger, a held OK), its More info
// (the title page, a series' on the episode's season; a held finger, the Menu key), the billboard's
// skeleton, the launch screen, and a first run's Get started card (taps and keys). Offline against the mocks.
import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import {
  addPanel,
  aSeriesWithSeason2,
  expectVideoPlays,
  resetStats,
  saveSettings,
  stats,
  focusedTestId,
  getKv,
  holdOk,
  holdTouch,
  mock,
  openApp,
  openSettings,
  press,
  putKv,
  restartWith,
  shot,
  touchDrag,
} from './helpers';

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;

/** The ids of Home's rows, top to bottom. */
const homeRows = (page: Page): Promise<string[]> =>
  page
    .locator('[data-testid="screen-home"] [data-testid^="row-"]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!.slice(4)));

/** A series of the mock catalog, half watched at S2 E5 (23 min left), with a title logo. */
async function seedContinue(page: Page): Promise<string> {
  const s = await aSeriesWithSeason2();
  const id = `tmdb:tv:${s.id}`;
  await putKv(page, 'app:user', [
    {
      key: `${id}:2:5`,
      at: Date.now(),
      title: {
        id,
        type: 'series',
        tmdb: s.id,
        name: s.name,
        backdrop: `https://image.tmdb.org/t/p/w780${s.backdrop_path}`,
        logo: 'https://image.tmdb.org/t/p/w500/seeded-logo.png',
      },
      season: 2,
      episode: 5,
      position: 600,
      duration: 2000,
    },
  ]);
  return s.name;
}
/** Continue watching with two titles: the series of seedContinue (newest, first) and a film after it. */
async function seedTwo(page: Page): Promise<{ series: string; film: string }> {
  const r = (await (
    await fetch(`${mock()}/tmdb/3/movie/popular?api_key=tmdb-test-key&language=en-US&page=1`)
  ).json()) as {
    results: { id: number; title: string; backdrop_path?: string }[];
  };
  const m = r.results.find((x) => x.backdrop_path)!;
  const series = await seedContinue(page);
  const [episode] = (await getKv<object[]>(page, 'app:user'))!;
  await putKv(page, 'app:user', [
    episode,
    {
      key: `tmdb:movie:${m.id}`,
      at: Date.now() - 60_000,
      title: {
        id: `tmdb:movie:${m.id}`,
        type: 'movie',
        tmdb: m.id,
        name: m.title,
        backdrop: `https://image.tmdb.org/t/p/w780${m.backdrop_path}`,
      },
      position: 1200,
      duration: 6000,
    },
  ]);
  return { series, film: m.title };
}

/** Settings › Home (a phone: its page; a TV: the pane). */
async function openHomeRows(page: Page): Promise<void> {
  await openSettings(page);
  const go = page.getByTestId('settings-go-home');
  if (await go.count()) await go.click();
  else await page.getByTestId('settings-tab-home').click();
  await expect(page.getByTestId('settings-home')).toBeVisible();
}
/** The list with the item at `from` put at `to`. */
const carried = <T>(xs: readonly T[], from: number, to: number): T[] => {
  const out = xs.slice();
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
};
const rowLine = (page: Page, name: string | RegExp) =>
  page.locator('[data-testid^="home-row-"][role="button"]').filter({ hasText: name });

test.describe('phone', () => {
  test.use(PHONE);

  test('H10. @phone a held Continue watching card: More info, second, opens the series on its season', async ({
    page,
  }) => {
    await openApp(page);
    // The season's last episode is still to air.
    const nextYear = new Date().getUTCFullYear() + 1;
    await page.context().route(/api\.themoviedb\.org\/3\/tv\/\d+\/season\/2/, async (r) => {
      const res = await fetch(r.request().url().replace('https://api.themoviedb.org/3/', `${mock()}/tmdb/3/`));
      const season = (await res.json()) as { episodes: { air_date?: string }[] };
      season.episodes[season.episodes.length - 1]!.air_date = `${nextYear}-01-10`;
      await r.fulfill({ json: season, headers: { 'Access-Control-Allow-Origin': '*' } });
    });
    let name = '';
    await restartWith(page, async () => (name = await seedContinue(page)));
    await holdTouch(page, 'card-home-continue-0');
    const sheet = page.getByTestId('home-card-actions');
    await expect(sheet).toContainText(name);
    const lines = await sheet
      .locator('[data-testid^="home-"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    expect(lines.filter((x) => x !== 'home-card-actions' && x !== 'home-card-actions-panel').slice(0, 2)).toEqual([
      'home-card-restart',
      'home-card-details',
    ]);
    await expect(page.getByTestId('home-card-details')).toContainText('More info');
    await shot(page, 'H10-phone-actions');
    await page.getByTestId('home-card-details').click();
    await expect(page.getByTestId('title-name')).toContainText(name);
    await expect(page.getByTestId('title-season-2')).toHaveAttribute('aria-selected', 'true');
    await shot(page, 'H10-phone-info');
    // The episode Play resumes (S2 E5) has its number sealed on its still; the others a plain square.
    const resumed = page.getByTestId('title-ep-4-n');
    await resumed.scrollIntoViewIfNeeded();
    await expect(page.getByTestId('title-ep-4-n-seal')).toBeVisible();
    await expect(page.getByTestId('title-ep-3-n')).toHaveText('4');
    await expect(page.locator('[data-testid^="title-ep-"][data-testid$="-n-seal"]')).toHaveCount(1);
    await shot(page, 'H10-phone-episodes');
    // An episode held: its sources and Watched, which the row has no room for.
    await holdTouch(page, 'title-ep-3');
    await expect(page.getByTestId('title-ep-menu')).toContainText('S2 E4 · ');
    await shot(page, 'H10-phone-episode-menu');
    await expect(page.getByTestId('title-ep-3-done')).toHaveCount(0);
    await page.getByTestId('title-ep-menu-watched').click();
    await expect(page.getByTestId('title-ep-3-done')).toBeVisible();
    await expect(page.getByTestId('title-ep-menu')).toHaveCount(0);
    await shot(page, 'H10-phone-episode-watched');
    // Still to air: a calendar and the day, in place of its length.
    const airs = page.locator('[data-testid^="title-ep-"][data-testid$="-airs"]');
    await expect(airs).toHaveText([`10 Jan ${nextYear}`]);
    await airs.scrollIntoViewIfNeeded();
    await shot(page, 'H10-phone-episode-airs');
    await page.goBack();
    await expect(page.getByTestId('card-home-continue-0')).toBeVisible();
  });

  test('H2. @phone a row of filters: preview, add after Continue watching, edit, remove', async ({ page }) => {
    await openApp(page);
    await restartWith(page, () => seedContinue(page));
    await expect(page.getByTestId('card-home-continue-0')).toBeVisible();
    const asked: string[] = [];
    page.on('request', (r) => {
      if (/api\.themoviedb\.org\/3\/discover\/tv\?/.test(r.url())) asked.push(r.url());
    });
    await openHomeRows(page);
    await page.getByTestId('settings-home-add').click();
    await expect(page.getByTestId('settings-row-form')).toBeVisible();
    await expect(page.getByTestId('menu-home')).toHaveCount(0);
    // A preview of popular movies first; nothing can be added before a preview shows titles.
    await expect(page.getByTestId('row-preview')).toBeVisible();
    await page.getByTestId('row-type-series').click();
    await page.getByTestId('row-genre').click();
    await page.getByTestId('choice-35').click();
    await page.getByTestId('row-order').click();
    await page.getByTestId('choice-rated').click();
    await expect(page.getByTestId('row-genre')).toContainText('Commedia');
    await expect(page.getByTestId('row-order')).toContainText('Top rated');
    await expect(page.getByTestId('row-name')).toHaveValue('Series · Commedia');
    await expect
      .poll(() => asked.some((u) => /with_genres=35/.test(u) && /sort_by=vote_average\.desc/.test(u)))
      .toBe(true);
    await expect(page.getByTestId('row-preview')).toBeVisible();
    await expect(page.getByTestId('row-go')).toBeEnabled();
    await shot(page, 'H2-row-form');
    await page.getByTestId('row-go').click();
    await expect(page.getByTestId('settings-home')).toBeVisible();
    // After the own rows: Continue watching, Watchlist, Favourite channels, Sport.
    await expect(page.getByTestId('home-row-4')).toContainText('Commedia');
    await expect(page.getByTestId('home-row-4')).toContainText('Yours');
    await page.getByTestId('menu-home').click();
    const rows = await homeRows(page);
    expect(rows[0]).toBe('continue');
    expect(rows[1]).toMatch(/^c-/);
    const own = page.getByTestId(`row-${rows[1]}`);
    await expect(own).toContainText('Commedia');
    await own.scrollIntoViewIfNeeded();
    await expect(page.getByTestId(`card-home-${rows[1]}-0`)).toBeVisible();
    await shot(page, 'H2-home-custom');
    // Its switch takes it off Home, and back.
    await openHomeRows(page);
    await page.getByTestId('home-row-4-on').click();
    await expect(page.getByTestId('home-row-4-on')).toHaveAttribute('aria-checked', 'false');
    await shot(page, 'H2-row-off');
    await page.getByTestId('menu-home').click();
    await expect(page.getByTestId('card-home-trending-0')).toBeVisible();
    expect(await homeRows(page)).not.toContain(rows[1]);
    await openHomeRows(page);
    await page.getByTestId('home-row-4-on').click();
    // Edit: the form comes back with its choices; a new name.
    await openHomeRows(page);
    await page.getByTestId('home-row-4').click();
    await page.getByTestId('home-edit').click();
    await expect(page.getByTestId('row-genre')).toContainText('Commedia');
    await expect(page.getByTestId('row-preview')).toBeVisible();
    await page.getByTestId('row-name').fill('Comedies I like');
    await page.getByTestId('row-go').click();
    await expect(page.getByTestId('home-row-4')).toContainText('Comedies I like');
    // Remove asks first.
    await page.getByTestId('home-row-4').click();
    await page.getByTestId('home-remove').click();
    await expect(page.getByTestId('home-remove-dialog')).toContainText('Remove Comedies I like?');
    await page.getByTestId('home-remove-confirm').click();
    await expect(page.getByTestId('home-remove-dialog')).toHaveCount(0);
    await expect(rowLine(page, 'Comedies I like')).toHaveCount(0);
    await page.getByTestId('menu-home').click();
    await expect(page.getByTestId('card-home-trending-0')).toBeVisible();
    expect((await homeRows(page)).filter((r) => r.indexOf('c-') === 0)).toEqual([]);
  });
  test("H12. @phone a carried row moves alone: the page stays still under the finger (a held row, the number), scrolls at the window's edge, and scrolls again after the drop", async ({
    page,
  }) => {
    // A shorter phone: the rows (one block, no gaps) run well past its bottom, so no swipe below reaches the page's end.
    await page.setViewportSize({ width: 390, height: 700 });
    await openApp(page);
    await openHomeRows(page);
    const names = (): Promise<string[]> =>
      page
        .locator('[data-testid^="home-row-"][role="button"]')
        .evaluateAll((els) =>
          els
            .filter((e) => /^home-row-\d+$/.test(e.getAttribute('data-testid')!))
            .map((e) => e.getAttribute('aria-label')!.replace(/^\d+\. /, '')),
        );
    // The page's scroll view (13 rows: longer than the screen), set midway; every touchmove noted, cancelled or not.
    const top = (): Promise<number> =>
      page.evaluate(() => (window as unknown as { scroller: HTMLElement }).scroller.scrollTop);
    await page.evaluate(() => {
      let e = document.querySelector('[data-testid="home-rows"]') as HTMLElement | null;
      while (e && !(e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)))
        e = e.parentElement;
      const w = window as unknown as { scroller: HTMLElement; moves: boolean[] };
      w.scroller = e!;
      w.moves = [];
      window.addEventListener('touchmove', (m) => w.moves.push(m.defaultPrevented));
      e!.scrollTop = 150;
    });
    const moves = async (): Promise<boolean[]> =>
      page.evaluate(() => (window as unknown as { moves: boolean[] }).moves.splice(0));
    const chromium = page.context().browser()?.browserType().name() === 'chromium';
    /** A finger swiped up the rows' middle (a row's body) scrolls the page; nothing cancels its moves (WebKit's
     *  dispatched touches scroll nothing), and the page goes back to 150. */
    const swipeScrolls = async (): Promise<void> => {
      // The finger rests before it lifts: no fling goes on scrolling under the next touch.
      await touchDrag(page, 200, 560, 400, { held: () => page.waitForTimeout(300) });
      if (chromium) expect(await top()).not.toBe(150);
      expect((await moves()).some(Boolean)).toBe(false);
      await page.evaluate(() => ((window as unknown as { scroller: HTMLElement }).scroller.scrollTop = 150));
      await expect.poll(top).toBe(150);
      // Its scroll event has passed before the next touch (a page scrolling under a held finger ends the hold).
      await page.waitForTimeout(300);
    };
    await expect.poll(top).toBe(150);
    await swipeScrolls();
    const before = await names();
    const box = async (pos: number) => (await page.getByTestId(`home-row-row-${pos}`).boundingBox())!;
    const mid = async (pos: number) => {
      const b = await box(pos);
      return b.y + b.height / 2;
    };
    const step = (await mid(5)) - (await mid(4));

    // A row held lifts; the finger carries it two places down. The page does not move with it.
    const from = await mid(4);
    await touchDrag(page, 200, from, from + 2 * step, {
      hold: 800,
      held: async () => {
        await expect.poll(async () => (await names())[6]).toBe(before[4]);
        await shot(page, 'H12-phone-carried');
      },
    });
    expect(await top()).toBe(150);
    expect((await moves()).every(Boolean)).toBe(true);
    expect(await names()).toEqual(carried(before, 4, 6));

    // The number drags at once: back up two places, the page still.
    const grip = (await box(6)).x + 16;
    await touchDrag(page, grip, await mid(6), (await mid(6)) - 2 * step);
    expect(await top()).toBe(150);
    expect((await moves()).every(Boolean)).toBe(true);
    expect(await names()).toEqual(before);

    // Near the window's bottom edge the page scrolls by itself while the finger rests there.
    const h = page.viewportSize()!.height;
    await touchDrag(page, grip, await mid(8), h - 20, {
      held: async () => {
        await expect.poll(top).toBeGreaterThan(250);
      },
    });
    expect((await names())[8]).not.toBe(before[8]);
    await moves();

    // After the drop a finger scrolls the page again.
    await page.evaluate(() => ((window as unknown as { scroller: HTMLElement }).scroller.scrollTop = 150));
    await moves();
    await swipeScrolls();
  });

  test('H13. @phone a Top 10 card held: its numeral is sealed while the finger is down, plain again once it lifts; nothing moves', async ({
    page,
  }) => {
    await openApp(page);
    const card = page.getByTestId('card-home-top10-movie-0');
    await expect(card).toBeVisible();
    await card.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    const seal = page.getByTestId('home-top10-movie-0-rank-seal');
    await expect(seal).toHaveCount(0);
    await shot(page, 'H13-phone-top10-rest');
    const next = page.getByTestId('card-home-top10-movie-1');
    const before = await next.boundingBox();
    const box = (await card.boundingBox())!;
    const t = { identifier: 1, clientX: box.x + box.width * 0.7, clientY: box.y + box.height / 2 };
    await card.dispatchEvent('touchstart', { touches: [t], targetTouches: [t], changedTouches: [t] });
    // Pressed (80 ms on): the Seal box, the numeral gone; taken before the long press (500 ms) opens the menu.
    await expect.poll(() => seal.evaluate((e) => getComputedStyle(e).opacity)).toBe('1');
    await shot(page, 'H13-phone-top10-pressed', false);
    expect(await next.boundingBox()).toEqual(before);
    // The finger leaves without a tap: plain again, nothing opened.
    await card.dispatchEvent('touchcancel', { touches: [], targetTouches: [], changedTouches: [t] });
    await expect(seal).toHaveCount(0);
    await expect(page.getByTestId('screen-home')).toBeVisible();
    await expect(page.getByTestId('home-card-actions')).toHaveCount(0);
  });
});

test.describe('TV size', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('H9. TV keys: OK held on a Continue watching card removes the title; the focus goes to its neighbour', async ({
    page,
  }) => {
    await openApp(page);
    let names = { series: '', film: '' };
    await restartWith(page, async () => (names = await seedTwo(page)));
    const row = page.getByTestId('row-continue');
    await expect(row).toContainText(names.series);
    await expect(row).toContainText(names.film);
    await press(page, 'ArrowDown', 1, 400);
    expect(await focusedTestId(page)).toBe('card-home-continue-0');
    // A short OK still plays (here: no source yet).
    await press(page, 'Enter');
    await expect(page.getByText('Add a source first')).toBeVisible();
    await expect(page.getByTestId('home-card-actions')).toHaveCount(0);
    // Held: the actions, with the focus on Remove. Back closes them and keeps the title.
    await holdOk(page);
    const sheet = page.getByTestId('home-card-actions');
    await expect(sheet).toContainText(names.series);
    expect(await focusedTestId(page)).toBe('home-card-dismiss');
    await shot(page, 'H9-tv-actions');
    await press(page, 'Escape');
    await expect(sheet).toHaveCount(0);
    expect(await focusedTestId(page)).toBe('card-home-continue-0');
    await expect(row).toContainText(names.series);
    // Removed: the film takes its place and the focus.
    await holdOk(page);
    await expect(page.getByTestId('home-card-dismiss')).toBeVisible();
    await press(page, 'Enter');
    await expect(sheet).toHaveCount(0);
    await expect(row).not.toContainText(names.series);
    await expect(row).toContainText(names.film);
    expect(await focusedTestId(page)).toBe('card-home-continue-0');
    await shot(page, 'H9-tv-removed');
    // The last one, a film half watched: Start over is offered too. The row goes, the focus moves to the row below.
    await holdOk(page);
    await expect(page.getByTestId('home-card-restart')).toBeVisible();
    await press(page, 'Enter');
    await expect(row).toHaveCount(0);
    await expect.poll(() => focusedTestId(page)).toMatch(/^card-home-(?!continue)[\w-]+-0$/);
    // User data is written 1.5 s after a change.
    await page.waitForTimeout(2000);
    await restartWith(page, async () => undefined);
    await expect(page.getByTestId('card-home-trending-0')).toBeVisible();
    await expect(page.getByTestId('row-continue')).toHaveCount(0);
  });

  test('H11. TV keys: the Menu key on a Continue watching card, More info: the title page, Back to the card', async ({
    page,
  }) => {
    await openApp(page);
    let names = { series: '', film: '' };
    await restartWith(page, async () => (names = await seedTwo(page)));
    await press(page, 'ArrowDown', 1, 400);
    await press(page, 'ArrowRight', 1, 300);
    expect(await focusedTestId(page)).toBe('card-home-continue-1');
    await press(page, 'm', 1, 400);
    await expect(page.getByTestId('home-card-actions')).toContainText(names.film);
    await expect(page.getByTestId('home-card-details')).toBeVisible();
    for (let i = 0; i < 6 && (await focusedTestId(page)) !== 'home-card-details'; i++)
      await press(page, 'ArrowUp', 1, 200);
    expect(await focusedTestId(page)).toBe('home-card-details');
    await shot(page, 'H11-tv-info-focused');
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('title-name')).toContainText(names.film);
    await shot(page, 'H11-tv-title');
    await press(page, 'Escape', 1, 600);
    await expect.poll(() => focusedTestId(page)).toBe('card-home-continue-1');
  });

  test("H15. Sport's row, off until Settings turns it on: the games on now and to come, the one the user's guide airs first with its channel; OK plays it, a game no guide names opens its page", async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await openHomeRows(page);
    const line = rowLine(page, /Sport$/);
    await expect(line).toHaveCount(1);
    const on = page.getByTestId(`${await line.getAttribute('data-testid')}-on`);
    await expect(on).toHaveAttribute('aria-checked', 'false');
    await on.click();
    await expect(on).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('menu-home').click();
    const row = page.getByTestId('row-sports');
    await expect(row).toBeVisible({ timeout: 30_000 });
    // The mock guide airs the Serie A game: once its channel is found it comes first, its channel named.
    await expect(page.getByTestId('card-home-sports-0')).toContainText('Granito – Ebano', { timeout: 30_000 });
    await expect(page.getByTestId('card-home-sports-0')).toContainText(/Urano Uno/i);
    await expect(page.getByTestId('card-home-sports-0')).toContainText('1–0');
    await expect(page.getByTestId('card-home-sports-1')).toContainText('Owls – Foxes');
    await expect(page.getByTestId('card-home-sports-1')).toContainText('104–98');
    await row.scrollIntoViewIfNeeded();
    await shot(page, 'H15-home-sports');
    // In the Cards layout the score and the crests keep a wide card.
    await saveSettings(page, { layout: 'cards' });
    const card = page.getByTestId('card-home-sports-0');
    await expect(card).toContainText('Granito – Ebano', { timeout: 30_000 });
    const box = (await card.boundingBox())!;
    expect(box.width).toBeGreaterThan(box.height);
    await shot(page, 'H15-home-sports-cards');
    await saveSettings(page, { layout: 'monktv' });
    await expect(card).toContainText('Granito – Ebano', { timeout: 30_000 });
    // No guide names the NBA game: its page opens.
    await page.getByTestId('card-home-sports-1').click();
    await expect(page.getByTestId('screen-match')).toBeVisible();
    await expect(page.getByTestId('match-home')).toHaveText('Owls');
    await press(page, 'Escape', 1, 400);
    await expect(page.getByTestId('screen-home')).toBeVisible();
    await resetStats();
    await page.getByTestId('card-home-sports-0').click();
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await expectVideoPlays(page, 1);
    expect((await stats()).streamOpens).toBe(1);
  });

  test('H14. TV keys: OK held on a Top 10 card seals its numeral until it is released; nothing moves', async ({
    page,
  }) => {
    await openApp(page);
    for (let i = 0; i < 12 && !/^card-home-top10-/.test((await focusedTestId(page)) ?? ''); i++)
      await press(page, 'ArrowDown', 1, 400);
    expect(await focusedTestId(page)).toBe('card-home-top10-movie-0');
    const seal = page.getByTestId('home-top10-movie-0-rank-seal');
    await expect(seal).toHaveCount(0);
    await shot(page, 'H14-tv-top10-focused');
    const next = page.getByTestId('card-home-top10-movie-1');
    const before = await next.boundingBox();
    // OK down: pressed at once, sealed while it is held; the long press opens the card's menu, which takes the focus
    // and ends the press: plain again.
    await page.keyboard.down('Enter');
    await expect.poll(() => seal.evaluate((e) => getComputedStyle(e).opacity)).toBe('1');
    await shot(page, 'H14-tv-top10-pressed', false);
    expect(await next.boundingBox()).toEqual(before);
    await expect(page.getByTestId('home-card-actions')).toBeVisible();
    await expect(seal).toHaveCount(0);
    await page.keyboard.up('Enter');
    await press(page, 'Escape', 1, 400);
    await expect(page.getByTestId('home-card-actions')).toHaveCount(0);
    expect(await focusedTestId(page)).toBe('card-home-top10-movie-0');
    // A short OK: sealed while down, plain from its release, which opens the title.
    await page.keyboard.down('Enter');
    await expect(seal).toHaveCount(1);
    await page.keyboard.up('Enter');
    await expect(seal).toHaveCount(0);
    await expect(page.getByTestId('screen-title')).toBeVisible();
  });
});
