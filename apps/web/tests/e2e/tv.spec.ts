// TV (live channels and their guide on one screen, as ARVIO's TV screen), Search and the live player as a user meets
// them: by taps on a phone (390×844, @phone: also WebKit as an iPhone) and by remote keys at 1920×1080. Every test that
// plays ends with at most one stream at the mock.
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import {
  PASS,
  USER,
  aMovieName,
  addPanel,
  expectVideoPlays,
  focusedTestId,
  mock,
  openApp,
  openSection,
  press,
  resetStats,
  shot,
  stats,
} from './helpers';

const nowSec = (): number => Math.floor(Date.now() / 1000);
const oneStream = async (): Promise<void> => expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
/** Catch-up streams the mock opened. */
const timeshifts = async (): Promise<number> =>
  (
    (await (await fetch(`${mock()}/__stats`)).json()) as { requests: Array<{ cls: string; action: string }> }
  ).requests.filter((r) => r.cls === 'stream' && r.action === 'timeshift').length;

/** A finger dragged from a to b in `steps` moves `ms` apart, resting `rest` ms before it lifts: real touch input
 *  through Chromium's DevTools protocol (the page scrolls as it would). WebKit has no touch input to drive. */
async function touchDrag(
  page: Page,
  a: [number, number],
  b: [number, number],
  { steps = 10, ms = 30, rest = 0 }: { steps?: number; ms?: number; rest?: number } = {},
): Promise<void> {
  const pts = Array.from({ length: steps + 1 }, (_, i) => ({
    x: a[0] + ((b[0] - a[0]) * i) / steps,
    y: a[1] + ((b[1] - a[1]) * i) / steps,
  }));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pts[0]!] });
  for (const p of pts.slice(1)) {
    await page.waitForTimeout(ms);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] });
  }
  if (rest) await page.waitForTimeout(rest);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/** A finger held on `id` for 700 ms (a long press). */
async function hold(page: Page, id: string): Promise<void> {
  const b = (await page.getByTestId(id).boundingBox())!;
  const pt = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] });
  await page.waitForTimeout(700);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/** Programme titles of the mock's guide on a channel of the list (from its XMLTV): the one on air now, and one that
 *  starts later today or tomorrow and is not on air anywhere now. */
async function epgTitles(): Promise<{ onAir: string; later: string }> {
  const xml = await (await fetch(`${mock()}/xmltv.php?username=${USER}&password=${encodeURIComponent(PASS)}`)).text();
  const at = (s: string): number =>
    Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12), +s.slice(12, 14)) /
      1000 -
    (s[15] === '-' ? -1 : 1) * (+s.slice(16, 18) * 3600 + +s.slice(18, 20) * 60);
  const now = nowSec();
  const all = Array.from(
    xml.matchAll(
      /<programme start="([^"]+)" stop="([^"]+)" channel="([^"]+)"[^>]*>\s*<title[^>]*>([^<&]{6,})<\/title>/g,
    ),
  ).map((m) => ({ start: at(m[1]!), end: at(m[2]!), channel: m[3]!, title: m[4]!.trim() }));
  const airing = new Set(all.filter((p) => p.start <= now && p.end > now).map((p) => p.title));
  // Aurora Uno: listed with its guide.
  const aurora = all.filter((p) => p.channel === 'AuroraUno.it');
  const onAir = aurora.find((p) => p.start <= now && p.end > now)?.title;
  const later = aurora.find((p) => p.start > now + 600 && p.start < now + 20 * 3600 && !airing.has(p.title))?.title;
  if (!onAir || !later) throw new Error('no programme on air, or none later, in the mock guide');
  return { onAir, later };
}
const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The search's list item whose text matches `has` (and not `not`), scrolled into the list's view. */
async function searchHit(page: Page, has: RegExp, not?: RegExp) {
  // The guide's answer joins the channels after the rest.
  await expect(page.locator('[data-testid^="live-hit-"]').first()).toBeVisible({ timeout: 20_000 });
  for (let i = 0; i < 30; i++) {
    let hit = page.locator('[data-testid^="live-hit-"]', { hasText: has });
    if (not) hit = hit.filter({ hasNotText: not });
    if (await hit.count()) return hit.first();
    // Further down the list (a swipe; the list mounts only what is near the view).
    await page.getByTestId('tv-hits').evaluate((el) => {
      const all = [el, ...Array.from(el.querySelectorAll<HTMLElement>('*'))];
      const sc = all.find((x) => x.scrollHeight > x.clientHeight + 1 && getComputedStyle(x).overflowY !== 'visible');
      if (sc) sc.scrollTop += 300;
    });
    await page.waitForTimeout(150);
  }
  throw new Error(`no search item with ${has}`);
}

/** The video's box on the page. */
const videoBox = (page: Page) =>
  page.evaluate(() => {
    const r = document.querySelector('video')!.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  });

/** The player's controls, shown. */
async function showHud(page: Page): Promise<void> {
  if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity !== '1'))
    await page.getByTestId('player-tap').click();
  await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '1');
}

// ── Phones ──

/** A phone's TV: the categories page, then All channels (its channel list under the preview). */
async function openAll(page: Page): Promise<void> {
  await page.getByTestId('menu-tv').click();
  await expect(page.getByTestId('screen-tv')).toBeVisible();
  await page.getByTestId('tv-tile-all').click();
  await expect(page.getByTestId('live-row-0')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(400);
}

/** The position of the first row of the phone's list whose text has `name`. */
async function rowWith(page: Page, name: RegExp): Promise<number> {
  const texts = await page.locator('[data-testid^="live-row-"]').allInnerTexts();
  const i = texts.findIndex((t) => name.test(t));
  expect(i, `a row with ${name}`).toBeGreaterThanOrEqual(0);
  return i;
}

/** Full screen from the phone's preview: a tap on the video (the first tap shows its controls when they had faded). */
async function tapPreview(page: Page): Promise<void> {
  await page.getByTestId('tv-mini-video').click();
  const opened = await expect(page.getByTestId('screen-player'))
    .toBeVisible({ timeout: 1500 })
    .then(
      () => true,
      () => false,
    );
  if (!opened) await page.getByTestId('tv-mini-video').click();
  await expect(page.getByTestId('screen-player')).toBeVisible();
}

/** The phone preview's controls, shown: they fade 4 s after the stream plays, and a tap on the video brings them back. */
async function showPreviewControls(page: Page): Promise<void> {
  if (!(await page.getByTestId('tv-mini-stop').isVisible())) await page.getByTestId('tv-mini-video').click();
  await expect(page.getByTestId('tv-mini-stop')).toBeVisible();
}

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('T1. @phone the categories page, a category under the preview: a tap plays; a burst ends on the last; full screen and back keep it @smoke', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await page.getByTestId('menu-tv').click();
    await expect(page.getByTestId('screen-tv')).toBeVisible();
    // ARVIO's touch home: the title and 🔍, the All channels tile, then every category.
    await expect(page.getByTestId('tv-tile-all')).toBeVisible();
    await expect(page.locator('[data-testid^="tv-cat-g:"]').first()).toBeVisible();
    await shot(page, 'T1-categories');
    await page.locator('[data-testid^="tv-cat-g:"]', { hasText: 'Calcio Arena' }).click();
    await expect(page.getByTestId('live-row-0')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('screen-tv')).toContainText('Calcio Arena');
    // Back: the categories again; nothing opened.
    await page.getByTestId('tv-back').click();
    await expect(page.getByTestId('tv-tile-all')).toBeVisible();
    expect((await stats()).streamOpens).toBe(0);
    await page.getByTestId('tv-tile-all').click();
    await expect(page.getByTestId('live-row-0')).toBeVisible();

    await test.step('a tap plays in the preview above the list', async () => {
      await page.getByTestId('tv-list-0').click();
      await expect(page.getByTestId('tv-mini')).toBeVisible();
      await expectVideoPlays(page);
      const pv = (await page.getByTestId('tv-mini').boundingBox())!;
      const list = (await page.getByTestId('tv-list').boundingBox())!;
      expect(pv.y + pv.height).toBeLessThanOrEqual(list.y);
      const v = await videoBox(page);
      expect(Math.abs(v.y - pv.y)).toBeLessThan(3);
      expect((await stats()).streamOpens).toBe(1);
      await shot(page, 'T1-preview');
    });

    await test.step('four taps 20 ms apart: the last one plays, never two streams', async () => {
      for (const i of [1, 2, 3, 2]) {
        await page.getByTestId(`tv-list-${i}`).click({ delay: 0 });
        await page.waitForTimeout(20);
      }
      await expect(page.getByTestId('live-row-2')).toContainText('Live', { timeout: 15_000 });
      await expectVideoPlays(page, 1);
      await oneStream();
    });

    await test.step('the preview goes full screen and Back comes back to it, with the same stream', async () => {
      const opens = (await stats()).streamOpens;
      await tapPreview(page);
      await expectVideoPlays(page, 1);
      await showHud(page);
      await page.getByTestId('player-back').click();
      await expect(page.getByTestId('screen-tv')).toBeVisible();
      await expect(page.getByTestId('tv-mini')).toBeVisible();
      await expect(page.getByTestId('live-row-2')).toContainText('Live');
      await expectVideoPlays(page, 1);
      expect((await stats()).streamOpens).toBe(opens);
      await shot(page, 'T1-back');
    });

    await test.step('✕ stops the stream', async () => {
      await showPreviewControls(page);
      await page.getByTestId('tv-mini-stop').click();
      await expect(page.getByTestId('tv-mini')).toHaveCount(0);
      await expect.poll(async () => (await stats()).inFlight.streams).toBe(0);
    });
    await oneStream();
  });

  test("T2. @phone 🔍 finds channels of every category and the guide's programmes; a pick plays in the preview", async ({
    page,
  }) => {
    const { onAir, later } = await epgTitles();
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await page.getByTestId('menu-tv').click();
    await page.getByTestId('tv-search').click();
    const field = page.getByTestId('tv-q');
    await expect(field).toBeVisible();
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute('placeholder', 'Channels and programmes');
    await field.fill('aurora');
    await expect(page.getByTestId('live-row-0')).toContainText('Aurora Uno');
    await field.fill('3');
    await expect(page.getByTestId('live-row-0')).toContainText(/^3/);

    await test.step('a programme later: its schedule at it, nothing opens', async () => {
      await field.fill(later);
      const hit = await searchHit(page, new RegExp(esc(later)), /On now/);
      await hit.click();
      await expect(page.getByTestId('schedule')).toBeVisible();
      await expect(page.getByTestId('schedule-panel')).toContainText(later);
      await page.getByTestId('sheet-close').click();
      expect((await stats()).streamOpens).toBe(0);
    });

    await test.step('a programme on now: its channel opens on its category page and plays in the preview', async () => {
      await page.getByTestId('tv-search').click();
      await page.getByTestId('tv-q').fill(onAir);
      const hit = await searchHit(page, new RegExp(esc(onAir)));
      await expect(hit).toContainText('On now');
      await shot(page, 'T2-search');
      await hit.click();
      await expect(page.getByTestId('tv-search-panel')).toHaveCount(0);
      await expect(page.getByTestId('tv-mini')).toBeVisible();
      await expectVideoPlays(page, 1);
      await expect(page.getByTestId('tv-back')).toBeVisible();
      expect((await stats()).streamOpens).toBe(1);
      await shot(page, 'T2-plays');
    });

    await test.step('nothing: said; "Search everywhere" opens Search with the text', async () => {
      await page.getByTestId('tv-search').click();
      await page.getByTestId('tv-q').fill('zzzq');
      await expect(page.getByTestId('live-no-match')).toHaveText('No channel or programme matches “zzzq”.');
      await page.getByTestId('live-search-everywhere').click();
      await expect(page.getByTestId('screen-search')).toBeVisible();
      await expect(page.getByTestId('search-input')).toHaveValue('zzzq');
    });
    await oneStream();
  });

  test('T3. @phone the last channel is one tap away after a restart, and nothing opens before the tap', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await openAll(page);
    await page.getByTestId('tv-list-1').click();
    await expectVideoPlays(page, 1);
    // Watched for a moment: the last channel is saved (it is written 1.5 s after a change, or when the app hides).
    await page.waitForTimeout(2000);
    await page.reload();
    await resetStats();
    await page.getByTestId('menu-tv').click();
    await expect(page.getByTestId('live-resume')).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(1500);
    expect((await stats()).streamOpens).toBe(0);
    await page.getByTestId('live-resume').click();
    await expect(page.getByTestId('tv-mini')).toBeVisible();
    await expectVideoPlays(page, 1);
    expect((await stats()).streamOpens).toBe(1);
    await expect(page.getByTestId('live-resume')).toHaveCount(0);
    await oneStream();
  });

  test('T4. @phone a long press opens the channel menu: favourite, then the Favourites tile; its next show; nothing opens', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'touch input through the DevTools protocol');
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await openAll(page);
    const i = await rowWith(page, /^\d+\s*Aurora Uno\b/);
    await hold(page, `tv-list-${i}`);
    await expect(page.getByTestId('tv-menu')).toBeVisible();
    await expect(page.getByTestId('tv-menu')).toContainText('Aurora Uno');
    await expect(page.getByTestId('tv-menu-hide')).toBeVisible();
    await shot(page, 'T4-menu');
    await page.getByTestId('tv-menu-fav').click();
    await expect(page.getByTestId('tv-menu')).toHaveCount(0);
    await expect(page.getByTestId(`tv-fav-${i}`)).toHaveAttribute('aria-pressed', 'true');
    // Its next show: the schedule at it.
    await hold(page, `tv-list-${i}`);
    await page.getByTestId('tv-menu-next').click();
    await expect(page.getByTestId('schedule')).toBeVisible();
    await expect(page.getByTestId('schedule-panel')).toContainText('Starts at');
    await page.getByTestId('sheet-close').click();
    await page.getByTestId('tv-back').click();
    await expect(page.getByTestId('tv-tile-fav')).toContainText('1');
    await page.getByTestId('tv-tile-fav').click();
    await expect(page.getByTestId('live-row-0')).toContainText('Aurora Uno');
    expect((await stats()).streamOpens).toBe(0);
  });

  test('T5. @phone the channel guide under the same preview: no reopen, the now line, the day opens Go to…, a tap picks a programme', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await openAll(page);
    await page.getByTestId('tv-list-1').click();
    await expectVideoPlays(page, 1);
    const opens = (await stats()).streamOpens;
    const before = await videoBox(page);
    await page.getByTestId('tv-view').click();
    await expect(page.getByTestId('tv-ruler')).toBeVisible();
    await expect(page.getByTestId('tv-row-0')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('tv-now-line')).toBeVisible();
    await expect(page.getByTestId('menu-tv')).toHaveAttribute('aria-selected', 'true');
    expect(await videoBox(page)).toEqual(before);
    await expectVideoPlays(page, 1);
    expect((await stats()).streamOpens).toBe(opens);
    await shot(page, 'T5-guide');
    await page.getByTestId('tv-day').click();
    await page.getByTestId('time-1-21').click();
    await expect(page.getByTestId('tv-day')).toContainText('Tomorrow');
    await page.getByTestId('tv-to-now').click();
    await expect(page.getByTestId('tv-now-line')).toBeVisible();

    await test.step('a future programme shows the schedule; one on air of another channel plays here', async () => {
      const now = nowSec();
      const cells = page.locator('[data-testid^="tv-cell-"]');
      await expect(cells.first()).toBeVisible();
      // tv-cell-<row>-<start>.
      const ids = (): Promise<string[]> => cells.evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!));
      const starts = (id: string): number => Number(id.split('-')[3]);
      let future: string | undefined;
      const row = (await page.getByTestId('tv-row-0').boundingBox())!;
      for (let i = 0; !(future = (await ids()).find((id) => starts(id) > now)) && i < 6; i++)
        await touchDrag(page, [row.x + 300, row.y + row.height / 2], [row.x + 230, row.y + row.height / 2]);
      expect(future).toBeTruthy();
      await page.getByTestId(future!).click();
      await expect(page.getByTestId('schedule')).toBeVisible();
      await expect(page.getByTestId('schedule-panel')).toContainText('Starts at');
      await shot(page, 'T5-future');
      await page.getByTestId('sheet-close').click();
      if (await page.getByTestId('tv-to-now').isVisible()) await page.getByTestId('tv-to-now').click();
      expect((await stats()).streamOpens).toBe(opens);
      const onAir = (await ids()).filter((id) => id.split('-')[2] === '0' && starts(id) <= nowSec()).pop()!;
      await page.getByTestId(onAir).click();
      await expect.poll(async () => (await stats()).streamOpens).toBe(opens + 1);
      await expectVideoPlays(page, 1);
      await shot(page, 'T5-plays');
    });
    await oneStream();
  });

  test('T6. @phone the guide: a finger drags the time and flings it; up and down still scroll the rows; nothing opens', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'touch input through the DevTools protocol');
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await openAll(page);
    await page.getByTestId('tv-view').click();
    await expect(page.getByTestId('tv-row-0')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('tv-now-line')).toBeVisible();
    const lineX = async (): Promise<number> => (await page.getByTestId('tv-now-line').boundingBox())!.x;
    const row = (await page.getByTestId('tv-row-2').boundingBox())!;
    const y = row.y + row.height / 2;

    await test.step('a slow drag to the right shows earlier programmes, under the finger', async () => {
      const x0 = await lineX();
      await touchDrag(page, [row.x + 220, y], [row.x + 300, y], { rest: 200 });
      await page.waitForTimeout(300);
      expect(Math.abs((await lineX()) - x0 - (80 - 10))).toBeLessThan(14);
    });

    await test.step('a fling to the left glides on after the finger lifts; the pill at the edge goes back to now', async () => {
      await touchDrag(page, [row.x + 360, y], [row.x + 260, y], { steps: 5, ms: 16 });
      await expect(page.getByTestId('tv-now-line')).toHaveCount(0);
      await expect(page.getByTestId('tv-to-now')).toBeVisible();
      await page.waitForTimeout(1500);
      await shot(page, 'T6-flung');
      await page.getByTestId('tv-to-now').click();
      await expect(page.getByTestId('tv-now-line')).toBeVisible();
    });

    await test.step('up and down scroll the rows and leave the time; a drag opens nothing', async () => {
      const x0 = await lineX();
      const top0 = (await page.getByTestId('tv-row-0').boundingBox())!.y;
      await touchDrag(page, [row.x + 250, y + 200], [row.x + 265, y - 100], { rest: 100 });
      await page.waitForTimeout(600);
      const first = (await page.getByTestId('tv-row-0').count())
        ? await page.getByTestId('tv-row-0').boundingBox()
        : null;
      expect(first === null || first.y < top0 - 100).toBe(true);
      expect(Math.abs((await lineX()) - x0)).toBeLessThan(1);
      await expect(page.getByTestId('schedule')).toHaveCount(0);
      expect((await stats()).streamOpens).toBe(0);
    });
  });

  test('T7. @phone catch-up: a past programme the channel keeps plays full screen, once', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'touch input through the DevTools protocol');
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await page.getByTestId('menu-tv').click();
    await page.getByTestId('tv-search').click();
    await page.getByTestId('tv-q').fill('granito uno hd');
    await expect(page.getByTestId('live-row-0')).toContainText('GRANITO UNO HD');
    await page.getByTestId('tv-hit-0').click();
    await expectVideoPlays(page, 1);
    await page.getByTestId('tv-view').click();
    const at = await page
      .locator('[data-testid^="tv-ch-"]', { hasText: 'GRANITO UNO HD' })
      .first()
      .evaluate((e) => Number(e.getAttribute('data-testid')!.slice(6)));
    // An hour back, then a programme that ended: ↺ marks what the channel keeps.
    const r = (await page.getByTestId(`tv-row-${at}`).boundingBox())!;
    await touchDrag(page, [r.x + 200, r.y + r.height / 2], [r.x + 380, r.y + r.height / 2], { rest: 200 });
    const now = nowSec();
    const past = await page
      .locator(`[data-testid^="tv-cell-${at}-"]`)
      .evaluateAll(
        (els, n) => els.map((e) => e.getAttribute('data-testid')!).filter((id) => +id.split('-')[3]! < n - 3600),
        now,
      );
    expect(past.length).toBeGreaterThan(0);
    const before = await timeshifts();
    const opens = (await stats()).streamOpens;
    await page.getByTestId(past[past.length - 1]!).click();
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await expectVideoPlays(page, 1);
    expect(await timeshifts()).toBe(before + 1);
    expect((await stats()).streamOpens).toBe(opens + 1);
    await shot(page, 'T7-catchup');
    await oneStream();
  });

  test('L12. @phone Search: programmes on now and later, channels with what is on, categories, nothing', async ({
    page,
  }) => {
    const title = (await epgTitles()).onAir;
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await page.getByTestId('menu-search').click();
    const field = page.getByTestId('search-input');
    await field.fill(title);
    await expect(page.getByTestId('search-onnow')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('search-now-0')).toContainText(title);
    await expect(page.getByTestId('search-now-0')).toContainText('until');
    await field.fill(title.slice(0, 2));
    await expect(page.getByTestId('search-now-0')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('search-later-0')).toContainText(/^(Today|Tomorrow) (\d\d:\d\d|\d\d?:\d\d [AP]M) · /);
    await field.fill('Aurora');
    await expect(page.getByTestId('search-ch-0')).toContainText('Now:', { timeout: 20_000 });
    const tagged = page.locator('[data-testid^="search-ch-"]', { hasText: /AURORA UNO/ }).first();
    await expect(tagged).toContainText('IT');
    await expect(tagged).not.toContainText('IT|');
    await field.fill('Sport');
    await expect(page.getByTestId('search-g-0')).toBeVisible({ timeout: 20_000 });
    await shot(page, 'L12-categories');
    // A category: TV on its channels.
    await page.getByTestId('search-g-0').click();
    await expect(page.getByTestId('screen-tv')).toBeVisible();
    await expect(page.getByTestId('screen-tv')).toContainText('Sport');
    await expect(page.getByTestId('live-row-0')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('menu-search').click();
    await page.getByTestId('search-input').fill('xyzq');
    await expect(page.getByTestId('search-note')).toHaveText('No results for “xyzq”.', { timeout: 20_000 });
    expect((await stats()).streamOpens).toBe(0);
  });

  test('L13. @phone full screen: three swipes are one open; ↺ goes back to the previous channel', async ({ page }) => {
    test.skip(test.info().project.name === 'webkit-iphone', 'touches go through CDP (Chromium)');
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    /** A finger across the picture, right to left: the next channel. */
    const swipe = async (): Promise<void> => {
      await touch('touchStart', 300, 300);
      for (let i = 1; i <= 4; i++) await touch('touchMove', 300 - 50 * i, 300);
      await touch('touchEnd');
    };
    await openApp(page);
    await addPanel(page);
    await openAll(page);
    await page.getByTestId('tv-list-1').click();
    await expectVideoPlays(page, 1);
    await tapPreview(page);
    const first = (await page.getByTestId('player-name').innerText()).trim();
    await resetStats();
    for (let i = 0; i < 3; i++) await swipe();
    await expect.poll(async () => (await stats()).streamOpens).toBe(1);
    await expectVideoPlays(page, 1);
    await page.waitForTimeout(800);
    expect((await stats()).streamOpens).toBe(1);
    expect((await page.getByTestId('player-name').innerText()).trim()).not.toBe(first);
    await showHud(page);
    await page.getByTestId('player-previous').click();
    await expect.poll(async () => (await stats()).streamOpens).toBe(2);
    await expect.poll(async () => (await page.getByTestId('player-name').innerText()).trim()).toBe(first);
    await expectVideoPlays(page, 1);
    await oneStream();
  });

  test('L20. @phone full screen: Channels lists them over the picture; ⓘ and categories open nothing; a tap switches', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await openAll(page);
    await page.getByTestId('tv-list-1').click();
    await expectVideoPlays(page, 1);
    await tapPreview(page);
    const first = (await page.getByTestId('player-name').innerText()).trim();
    await resetStats();
    await showHud(page);
    await page.getByTestId('player-channels').click();
    await expect(page.getByTestId('channels')).toBeVisible();
    await expect(page.getByTestId('ov-list')).toBeVisible();
    await page.getByTestId('ov-info-0').click();
    await expect(page.getByTestId('schedule')).toBeVisible();
    await page.getByTestId('sheet-close').click();
    await expect(page.getByTestId('schedule')).toHaveCount(0);
    await page.getByTestId('channels-groups').click();
    await expect(page.getByTestId('group-sheet')).toBeVisible();
    await page.getByTestId('sheet-close').click();
    await expect(page.getByTestId('group-sheet')).toHaveCount(0);
    expect((await stats()).streamOpens).toBe(0);
    const num = (await page.getByTestId('live-row-6').innerText()).split('\n')[0]!.trim();
    await page.getByTestId('ov-ch-6').click();
    await expect(page.getByTestId('channels')).toHaveCount(0);
    await expect.poll(async () => (await stats()).streamOpens).toBe(1);
    await expect(page.getByTestId('player-name')).toHaveText(new RegExp(`^${num}(?!\\d)`));
    expect((await page.getByTestId('player-name').innerText()).trim()).not.toBe(first);
    await expectVideoPlays(page, 1);
    await oneStream();
  });
});

// ── TV ──

/** TV by the remote: the section opens on its drawer, the category chosen focused. */
async function openTv(page: Page): Promise<void> {
  await openSection(page, 'tv');
  await expect(page.getByTestId('screen-tv')).toBeVisible();
  await expect(page.getByTestId('tv-row-0')).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => focusedTestId(page)).toMatch(/^live-rail-/);
}
/** From the drawer to the channel column. */
async function toRows(page: Page): Promise<void> {
  await press(page, 'ArrowRight', 1, 400);
  await expect.poll(() => focusedTestId(page)).toMatch(/^tv-ch-\d+$/);
}
const focusedRow = async (page: Page): Promise<number> =>
  Number(/^tv-(?:ch|cell|epg)-(\d+)/.exec((await focusedTestId(page)) ?? '')![1]);
/** The remote's fast-forward key (no keyboard key has it). */
const fastForward = (page: Page): Promise<void> =>
  page.evaluate(() => {
    for (const type of ['keydown', 'keyup'])
      document.body.dispatchEvent(
        new KeyboardEvent(type, { key: 'MediaFastForward', bubbles: true, cancelable: true }),
      );
  });

test.describe('TV', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('T10. the drawer, the band and the guide in ARVIO’s places; focus alone opens nothing @smoke', async ({ page }) => {
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await openTv(page);
    const drawer = (await page.getByTestId('tv-drawer').boundingBox())!;
    const preview = (await page.getByTestId('tv-preview').boundingBox())!;
    const ruler = (await page.getByTestId('tv-ruler').boundingBox())!;
    const ch = (await page.getByTestId('tv-ch-0').boundingBox())!;
    // The drawer on the left (232 dp), the preview on the top right (304 × 147 dp), the guide under them.
    expect(drawer.width).toBeGreaterThan(440);
    expect(drawer.width).toBeLessThan(480);
    expect(preview.x + preview.width).toBeGreaterThan(1860);
    expect(Math.round(preview.width)).toBe(608);
    expect(Math.round(preview.height)).toBe(294);
    expect(ruler.y).toBeGreaterThan(preview.y + preview.height);
    expect(ch.x).toBeGreaterThan(drawer.x + drawer.width);
    await expect(page.getByTestId('live-rail-search')).toHaveText('Search');
    await shot(page, 'T10-drawer');
    // Down walks the categories: nothing changes until OK.
    const title = await page.getByTestId('tv-ch-0').innerText();
    await press(page, 'ArrowDown', 2, 250);
    await page.waitForTimeout(600);
    expect(await page.getByTestId('tv-ch-0').innerText()).toBe(title);
    await press(page, 'ArrowUp', 2, 250);
    // Right: the channel column; the drawer closes and the guide takes its room.
    await toRows(page);
    await expect(page.getByTestId('tv-drawer')).toHaveCount(0);
    expect((await page.getByTestId('tv-ch-0').boundingBox())!.x).toBeLessThan(drawer.x + 200);
    // As ARVIO's guide: rows in view never move the list; the focused channel is the inverted card (bone, ink text).
    const scrolled = () =>
      page.getByTestId('tv-rows').evaluate((r) => {
        const all = [r, ...Array.from(r.querySelectorAll('*'))] as HTMLElement[];
        return all.find(
          (e) => e.scrollHeight > e.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(e).overflowY),
        )!.scrollTop;
      });
    const top = await scrolled();
    await press(page, 'ArrowDown', 3, 200);
    await page.waitForTimeout(800);
    expect(await scrolled()).toBe(top);
    const card = await page
      .getByTestId(`tv-ch-${await focusedRow(page)}`)
      .evaluate((e) => getComputedStyle(e.firstElementChild as HTMLElement).backgroundColor);
    expect(card).toMatch(/rgb\((2[3-5]\d), (2[3-5]\d), (2[3-5]\d)\)/);
    // The band tells the focused channel's programme.
    const name = (await page.getByTestId(`tv-ch-${await focusedRow(page)}`).innerText()).trim();
    await expect(page.getByTestId('tv-summary')).toContainText(name.split('\n').pop()!.trim());
    await shot(page, 'T10-rows');
    expect((await stats()).streamOpens).toBe(0);
  });

  test('T11. OK plays in the preview, again full screen; Back comes back to the row; CH+ once; eight fast CH+ one open @smoke', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await openTv(page);
    await toRows(page);
    await press(page, 'ArrowDown', 1, 250);
    await press(page, 'Enter', 1, 300);
    await expectVideoPlays(page, 1);
    const box = (await page.getByTestId('tv-preview').boundingBox())!;
    const v = await videoBox(page);
    // The picture fits inside the preview's box.
    expect(v.x).toBeGreaterThanOrEqual(box.x - 2);
    expect(v.x + v.w).toBeLessThanOrEqual(box.x + box.width + 2);
    expect(Math.abs(v.y - box.y)).toBeLessThan(3);
    expect((await stats()).streamOpens).toBe(1);
    await expect(page.getByTestId('tv-ch-1').getByTestId('tv-playing')).toHaveCount(0); // the ring hides the bar
    await shot(page, 'T11-band');
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await press(page, 'Escape', 1, 300);
    await press(page, 'Escape', 1, 300);
    await expect(page.getByTestId('screen-tv')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toBe('tv-ch-1');
    await expectVideoPlays(page, 1);
    expect((await stats()).streamOpens).toBe(1);
    await press(page, 'PageUp', 1, 100);
    await expect.poll(async () => (await stats()).streamOpens).toBe(2);
    await expectVideoPlays(page, 1);
    // The focus follows the channel CH± opened.
    await expect.poll(() => focusedTestId(page)).not.toBe('tv-ch-1');
    const opens = (await stats()).streamOpens;
    await press(page, 'PageUp', 8, 60);
    await page.waitForTimeout(2500);
    await expectVideoPlays(page, 1);
    const s = await stats();
    expect(s.maxStreams).toBe(1);
    expect(s.streamOpens - opens).toBe(1);
    await oneStream();
  });

  test('T12. Right goes to the programme on now; Left and Right walk programmes, into tomorrow; Left past a lost one and Back go to the channel, then the drawer', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await openTv(page);
    await toRows(page);
    // Aurora Uno (row 0) has a guide.
    await press(page, 'ArrowRight', 1, 400);
    const now = nowSec();
    const start = async (): Promise<number> => {
      const id = (await focusedTestId(page)) ?? '';
      expect(id).toMatch(/^tv-cell-0-\d+$/);
      return Number(id.split('-')[3]);
    };
    const first = await start();
    expect(first).toBeLessThanOrEqual(now);
    // The now line near the left edge (ARVIO: 30 dp in).
    const line = (await page.getByTestId('tv-now-line').boundingBox())!;
    const ruler = (await page.getByTestId('tv-ruler').boundingBox())!;
    const col = (await page.getByTestId('tv-ch-0').boundingBox())!;
    expect(line.x - (col.x + col.width)).toBeLessThan(200);
    expect(ruler.width).toBeGreaterThan(1500);
    await shot(page, 'T12-now');
    const d = new Date();
    const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() / 1000;
    // Right walks the programmes to the guide's last one, where it stays (ARVIO); the window and the day follow.
    let last = first;
    for (let i = 0; i < 80; i++) {
      await press(page, 'ArrowRight', 1, 120);
      const s = await start();
      if (s === last) break;
      expect(s).toBeGreaterThan(last);
      last = s;
    }
    expect(last).toBeGreaterThan(now + 4 * 3600);
    if (last >= midnight) await expect(page.getByTestId('tv-day')).toContainText('Tomorrow');
    await shot(page, 'T12-last');
    // Back: the channel; the band's programme follows the time no more.
    await press(page, 'Escape', 1, 300);
    expect(await focusedTestId(page)).toBe('tv-ch-0');
    // Right again: back to now.
    await press(page, 'ArrowRight', 1, 400);
    expect(await start()).toBe(first);
    // Left from the programme on now: a past one Aurora Uno does not keep is not a stop: the channel.
    await press(page, 'ArrowLeft', 1, 300);
    expect(await focusedTestId(page)).toBe('tv-ch-0');
    // Left (or Back) on the channel: the drawer, on the category shown.
    await press(page, 'ArrowLeft', 1, 400);
    await expect(page.getByTestId('tv-drawer')).toBeVisible();
    await expect.poll(() => focusedTestId(page)).toMatch(/^live-rail-all:/);
    await toRows(page);
    await press(page, 'Escape', 1, 400);
    await expect(page.getByTestId('tv-drawer')).toBeVisible();
    // FF moves the time on to the next half hour.
    await toRows(page);
    await expect(page.getByTestId('tv-now-line')).toBeVisible();
    await fastForward(page);
    await fastForward(page);
    await expect(page.getByTestId('tv-now-line')).toHaveCount(0);
    await expect(page.getByTestId('tv-to-now')).toBeVisible();
    expect((await stats()).streamOpens).toBe(0);
  });

  test('T13. OK on a category shows it and goes to its first channel; another category keeps the row each was left on', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await openTv(page);
    await toRows(page);
    await press(page, 'ArrowDown', 5, 150);
    await page.waitForTimeout(400);
    await press(page, 'ArrowLeft', 1, 400);
    for (
      let i = 0;
      i < 20 && !/Calcio Arena/.test((await page.getByTestId((await focusedTestId(page))!).innerText()) ?? '');
      i++
    )
      await press(page, 'ArrowDown', 1, 150);
    await press(page, 'Enter', 1, 600);
    await expect(page.getByTestId('tv-drawer')).toHaveCount(0);
    await expect.poll(() => focusedTestId(page)).toBe('tv-ch-0');
    await expect(page.getByTestId('screen-tv')).toContainText('Calcio Arena');
    await shot(page, 'T13-category');
    // Back to All channels: its row 5 again.
    await press(page, 'ArrowLeft', 1, 400);
    for (let i = 0; i < 20 && !/^live-rail-all:/.test((await focusedTestId(page)) ?? ''); i++)
      await press(page, 'ArrowUp', 1, 150);
    await press(page, 'Enter', 1, 600);
    await expect.poll(() => focusedTestId(page)).toBe('tv-ch-5');
  });

  test('T14. a held OK or Menu opens the channel menu; favourite fills Favourites; a category’s menu hides it; Info the schedule', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await openTv(page);
    await toRows(page);
    // A held OK: the menu, and its release presses nothing.
    await page.keyboard.down('Enter');
    await page.waitForTimeout(800);
    await page.keyboard.up('Enter');
    await expect(page.getByTestId('tv-menu')).toBeVisible();
    await expect(page.getByTestId('tv-menu')).toContainText('Aurora Uno');
    await shot(page, 'T14-menu');
    expect((await stats()).streamOpens).toBe(0);
    await expect.poll(() => focusedTestId(page)).toMatch(/^tv-menu-/);
    for (let i = 0; i < 5 && (await focusedTestId(page)) !== 'tv-menu-fav'; i++) await press(page, 'ArrowDown', 1, 150);
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('tv-menu')).toHaveCount(0);
    expect(await focusedTestId(page)).toBe('tv-ch-0');
    // Info: the channel's schedule; Back returns the focus.
    await press(page, 'i', 1, 400);
    await expect(page.getByTestId('schedule')).toBeVisible();
    await press(page, 'Escape', 1, 400);
    await expect(page.getByTestId('schedule')).toHaveCount(0);
    expect(await focusedTestId(page)).toBe('tv-ch-0');
    // The drawer lists Favourites now.
    await press(page, 'ArrowLeft', 1, 400);
    await expect(page.getByTestId('live-rail-fav')).toBeVisible();
    // Menu on a group: hide it; it leaves the drawer.
    for (let i = 0; i < 20 && !/^live-rail-g:/.test((await focusedTestId(page)) ?? ''); i++)
      await press(page, 'ArrowDown', 1, 150);
    const group = (await focusedTestId(page))!;
    await press(page, 'm', 1, 400);
    await expect(page.getByTestId('tv-cat-menu')).toBeVisible();
    await shot(page, 'T14-category-menu');
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId(group)).toHaveCount(0);
    expect((await stats()).streamOpens).toBe(0);
  });

  test('T15. the drawer’s Search: a programme on now plays in the preview, its channel focused', async ({ page }) => {
    const { onAir } = await epgTitles();
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await openTv(page);
    for (let i = 0; i < 20 && (await focusedTestId(page)) !== 'live-rail-search'; i++) await press(page, 'ArrowUp');
    await press(page, 'Enter', 1, 500);
    await expect(page.getByTestId('tv-search-panel')).toBeVisible();
    await expect(page.getByTestId('tv-q')).toHaveAttribute('placeholder', 'Channels and programmes');
    await press(page, 'Enter', 1, 200);
    await expect(page.getByTestId('tv-q')).toBeFocused();
    await page.keyboard.type(onAir, { delay: 30 });
    await press(page, 'Escape', 1, 300);
    await expect(page.locator('[data-testid^="live-hit-"]').first()).toBeVisible({ timeout: 20_000 });
    expect((await stats()).streamOpens).toBe(0);
    for (let i = 0; i < 40 && !/^live-hit-/.test((await focusedTestId(page)) ?? ''); i++)
      await press(page, 'ArrowDown');
    const hit = (await focusedTestId(page))!;
    await expect(page.getByTestId(hit)).toContainText('On now');
    await shot(page, 'T15-search');
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('tv-search-panel')).toHaveCount(0);
    await expectVideoPlays(page, 1);
    await expect.poll(() => focusedTestId(page)).toMatch(/^tv-ch-/);
    const s = await stats();
    expect(s.streamOpens).toBe(1);
    expect(s.maxStreams).toBe(1);
    await shot(page, 'T15-plays');
    await oneStream();
  });

  test('7. Search finds a title and a channel @smoke', async ({ page }) => {
    const name = await aMovieName();
    await openApp(page);
    await addPanel(page);
    await openSection(page, 'search');
    await expect(page.getByTestId('screen-search')).toBeVisible();
    await page.getByTestId('search-input').fill(name);
    await expect(page.getByTestId('search-t-0')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('search-grid')).toContainText(name);
    await page.getByTestId('search-input').fill('Aurora');
    await expect(page.getByTestId('search-ch-0')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('search-ch-0')).toContainText('Aurora');
    await page.getByTestId('search-ch-0').click();
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await expectVideoPlays(page, 1);
    await oneStream();
  });

  test('L16. player: digits open a channel by number at rest; "0" goes back to the previous one', async ({ page }) => {
    await openApp(page);
    await addPanel(page);
    await openTv(page);
    await toRows(page);
    await press(page, 'Enter', 1, 400);
    await expectVideoPlays(page, 1);
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('screen-player')).toBeVisible();
    const first = (await page.getByTestId('player-name').innerText()).trim();
    await resetStats();
    await press(page, '1', 1, 100);
    await press(page, '2', 1, 100);
    await expect(page.getByTestId('live-number')).toContainText('12');
    await expect.poll(async () => (await stats()).streamOpens, { timeout: 10_000 }).toBe(1);
    await expect(page.getByTestId('player-name')).toContainText('12');
    await expectVideoPlays(page, 1);
    await press(page, '0', 1, 100);
    await expect.poll(async () => (await stats()).streamOpens, { timeout: 10_000 }).toBe(2);
    await expect.poll(async () => (await page.getByTestId('player-name').innerText()).trim()).toBe(first);
    await expectVideoPlays(page, 1);
    await oneStream();
  });

  test('L19. full screen: the channel list and the guide; browsing opens nothing; OK switches through one open', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await openTv(page);
    await toRows(page);
    // Aurora Uno (row 0) has a guide: played in the preview, then full screen.
    await press(page, 'Enter', 1, 400);
    await expectVideoPlays(page, 1);
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('screen-player')).toBeVisible();
    const first = (await page.getByTestId('player-name').innerText()).trim();
    await resetStats();
    await press(page, 'g', 1, 600);
    await expect(page.getByTestId('channels')).toBeVisible();
    await expect(page.getByTestId('ov-guide-name')).toContainText('Aurora');
    await expect.poll(() => focusedTestId(page)).toMatch(/^ov-prog-/);
    await press(page, 'ArrowLeft', 1, 300);
    expect(await focusedTestId(page)).toMatch(/^ov-day-/);
    await press(page, 'ArrowLeft', 1, 300);
    const playingRow = (await focusedTestId(page))!;
    expect(playingRow).toMatch(/^live-row-/);
    await press(page, 'ArrowDown', 2, 200);
    await page.waitForTimeout(600);
    expect((await stats()).streamOpens).toBe(0);
    const guideName = (await page.getByTestId('ov-guide-name').innerText()).trim();
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('channels')).toHaveCount(0);
    await expect.poll(async () => (await stats()).streamOpens).toBe(1);
    await expect(page.getByTestId('player-name')).toContainText(guideName.replace(/^\S+\s+/, ''));
    expect((await page.getByTestId('player-name').innerText()).trim()).not.toBe(first);
    await expectVideoPlays(page, 1);
    await oneStream();
  });

  test('L21. full screen guide: OK on a programme that ended plays its catch-up, once', async ({ page }) => {
    await openApp(page);
    await addPanel(page);
    await openTv(page);
    // GRANITO UNO HD keeps its programmes (catch-up): found with the drawer's Search, played in the preview.
    for (let i = 0; i < 20 && (await focusedTestId(page)) !== 'live-rail-search'; i++) await press(page, 'ArrowUp');
    await press(page, 'Enter', 1, 400);
    await press(page, 'Enter', 1, 200);
    await page.keyboard.type('granito uno hd', { delay: 30 });
    await press(page, 'Escape', 1, 300);
    await expect(page.getByTestId('live-row-0')).toContainText('GRANITO UNO HD', { timeout: 20_000 });
    for (let i = 0; i < 5 && (await focusedTestId(page)) !== 'live-row-0'; i++) await press(page, 'ArrowDown');
    await press(page, 'Enter', 1, 400);
    await expectVideoPlays(page, 1);
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await resetStats();
    const before = await timeshifts();
    await press(page, 'g', 1, 600);
    await expect.poll(() => focusedTestId(page)).toMatch(/^ov-prog-/);
    await press(page, 'ArrowLeft', 1, 300);
    await press(page, 'ArrowUp', 1, 300);
    await press(page, 'Enter', 1, 600);
    await expect(page.locator('[data-testid^="ov-day-"][aria-selected="true"]')).toHaveText('Yesterday');
    await expect.poll(() => focusedTestId(page)).toBe('ov-prog-0');
    expect((await stats()).streamOpens).toBe(0);
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('channels')).toHaveCount(0);
    await expect.poll(async () => (await stats()).streamOpens).toBe(1);
    await expectVideoPlays(page, 1);
    expect(await timeshifts()).toBe(before + 1);
    await oneStream();
  });
});

test.describe('tablet', () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });

  test('T20. @phone tablet: the category title opens and closes the drawer; a tap on a channel plays it, again full screen', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await page.getByTestId('menu-tv').click();
    await expect(page.getByTestId('tv-row-0')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('tv-drawer')).toBeVisible();
    await page.locator('[data-testid^="live-rail-g:"]', { hasText: 'Calcio Arena' }).click();
    await expect(page.getByTestId('tv-drawer')).toHaveCount(0);
    await expect(page.getByTestId('tv-categories')).toContainText('Calcio Arena');
    await page.getByTestId('tv-ch-1').click();
    await expectVideoPlays(page, 1);
    await shot(page, 'T20-tablet');
    await page.getByTestId('tv-ch-1').click();
    await expect(page.getByTestId('screen-player')).toBeVisible();
    expect((await stats()).streamOpens).toBe(1);
    await oneStream();
  });
});

test.describe('loading', () => {
  /** Slows the page's CPU (Chromium), so the first read of the channels shows its skeleton long enough to see. */
  const sessions = new WeakMap<Page, Promise<CDPSession>>();
  async function slow(page: Page, rate: number): Promise<void> {
    if (!sessions.has(page)) sessions.set(page, page.context().newCDPSession(page));
    await (await sessions.get(page)!).send('Emulation.setCPUThrottlingRate', { rate });
  }
  /** Opens TV by a tap on the menu after a fresh start, slowed, until its skeleton shows (the first read of the channels
   *  may beat the first frame: then once more), and takes the shot while it pulses. */
  async function skeletonShot(page: Page, loading: string, name: string): Promise<void> {
    for (let i = 0; i < 4; i++) {
      await page.reload();
      await expect(page.getByTestId('home-play')).toBeVisible();
      await slow(page, 60);
      await page.getByTestId('menu-tv').click({ noWaitAfter: true });
      const seen = await expect(page.getByTestId(loading))
        .toBeVisible({ timeout: 4000 })
        .then(
          () => true,
          () => false,
        );
      if (seen) {
        await shot(page, name, false);
        await slow(page, 1);
        await expect(page.getByTestId('screen-tv')).toContainText(/\w/, { timeout: 30_000 });
        return;
      }
      await slow(page, 1);
    }
    throw new Error(`${loading}: the skeleton never showed`);
  }

  test('L18. skeletons while the channels load: TV (drawer, band and guide) and the phone’s categories in their final places', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'CPU throttling is a Chromium feature');
    await page.setViewportSize({ width: 1920, height: 1080 });
    await openApp(page);
    await addPanel(page);
    await skeletonShot(page, 'tv-loading', 'L18-tv-skeleton');
    await page.setViewportSize({ width: 390, height: 844 });
    await skeletonShot(page, 'tv-loading', 'L18-phone-skeleton');
    expect((await stats()).inFlight.streams).toBe(0);
  });
});
