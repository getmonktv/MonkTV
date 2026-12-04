// Live, the Guide, Search and the live player as a user meets them: by taps on a phone (390×844, @phone: also WebKit as
// an iPhone) and by remote keys at 1920×1080. Every test that plays ends with at most one stream at the mock.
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
const anEpgTitle = async (): Promise<string> => (await epgTitles()).onAir;

/** The search's list item whose text matches `has` (and not `not`), scrolled into the list's view. */
async function liveHit(page: Page, has: RegExp, not?: RegExp) {
  // The guide's answer joins the channels after the rest.
  await expect(page.locator('[data-testid^="live-hit-"]').first()).toBeVisible({ timeout: 20_000 });
  for (let i = 0; i < 30; i++) {
    let hit = page.locator('[data-testid^="live-hit-"]', { hasText: has });
    if (not) hit = hit.filter({ hasNotText: not });
    if (await hit.count()) return hit.first();
    // Further down the list (a swipe; the list mounts only what is near the view).
    await page.getByTestId('live-list').evaluate((el) => {
      const all = [el, ...Array.from(el.querySelectorAll<HTMLElement>('*'))];
      const sc = all.find((x) => x.scrollHeight > x.clientHeight + 1 && getComputedStyle(x).overflowY !== 'visible');
      if (sc) sc.scrollTop += 300;
    });
    await page.waitForTimeout(150);
  }
  throw new Error(`no search item with ${has}`);
}

/** The Live screen with the mock panel's channels. */
async function openLive(page: Page): Promise<void> {
  await page.getByTestId('menu-live').click();
  await expect(page.getByTestId('screen-live')).toBeVisible();
  await expect(page.getByTestId('live-row-0')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(500);
}

/** The video's box on the page. */
const videoBox = (page: Page) =>
  page.evaluate(() => {
    const r = document.querySelector('video')!.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  });

/** The position of the first row whose text has `name`. */
async function rowWith(page: Page, name: RegExp): Promise<number> {
  const texts = await page.locator('[data-testid^="live-row-"]').allInnerTexts();
  const i = texts.findIndex((t) => name.test(t));
  expect(i, `a row with ${name}`).toBeGreaterThanOrEqual(0);
  return i;
}

/** Full screen from the preview: a tap on the video (the first tap shows its controls when they had faded). */
async function tapPreview(page: Page, id = 'live-preview'): Promise<void> {
  await page.getByTestId(`${id}-video`).click();
  const opened = await expect(page.getByTestId('screen-player'))
    .toBeVisible({ timeout: 1500 })
    .then(
      () => true,
      () => false,
    );
  if (!opened) await page.getByTestId(`${id}-video`).click();
  await expect(page.getByTestId('screen-player')).toBeVisible();
}

/** The player's controls, shown. */
async function showHud(page: Page): Promise<void> {
  if (await page.getByTestId('player-hud').evaluate((e) => getComputedStyle(e).opacity !== '1'))
    await page.getByTestId('player-tap').click();
  await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '1');
}

/** The phone preview's controls, shown: they fade 4 s after the stream plays, and a tap on the video brings them back. */
async function showPreviewControls(page: Page): Promise<void> {
  if (!(await page.getByTestId('live-preview-stop').isVisible())) await page.getByTestId('live-preview-video').click();
  await expect(page.getByTestId('live-preview-stop')).toBeVisible();
}

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('L1-L3. @phone a tap plays in the preview; taps in a burst end on the last; full screen and back keep it', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await openLive(page);
    await shot(page, 'L0-live');
    expect((await stats()).streamOpens).toBe(0);

    await test.step('L1: a tap plays in the preview above the list', async () => {
      await page.getByTestId('live-row-0').click();
      await expect(page.getByTestId('live-preview')).toBeVisible();
      await expectVideoPlays(page);
      const pv = (await page.getByTestId('live-preview').boundingBox())!;
      const list = (await page.getByTestId('live-list').boundingBox())!;
      expect(pv.y + pv.height).toBeLessThanOrEqual(list.y);
      expect((await stats()).streamOpens).toBe(1);
      await shot(page, 'L1-preview');
    });

    await test.step('L2: four taps 20 ms apart: the last one plays, never two streams', async () => {
      for (const i of [1, 2, 3, 2]) {
        await page.getByTestId(`live-row-${i}`).click({ delay: 0 });
        await page.waitForTimeout(20);
      }
      await expect(page.getByTestId('live-row-2')).toContainText('Live', { timeout: 15_000 });
      await expectVideoPlays(page, 1);
      await oneStream();
      await shot(page, 'L2-burst');
    });

    await test.step('L3: the preview goes full screen and Back comes back to it, with the same stream', async () => {
      const opens = (await stats()).streamOpens;
      await tapPreview(page);
      await expectVideoPlays(page, 1);
      await shot(page, 'L3-full');
      await showHud(page);
      // A channel's Playback sheet: the picture can change, the speed of a live stream cannot.
      await page.getByTestId('player-playback').click();
      await expect(page.getByTestId('player-fit')).toBeVisible();
      await expect(page.getByTestId('player-speed')).toHaveCount(0);
      await page.getByTestId('player-fit-cover').click();
      const fit = () => page.evaluate(() => getComputedStyle(document.querySelector('video')!).objectFit);
      await expect.poll(fit).toBe('cover');
      await page.keyboard.press('Escape');
      await showHud(page);
      await page.getByTestId('player-back').click();
      await expect(page.getByTestId('screen-live')).toBeVisible();
      await expect(page.getByTestId('live-preview')).toBeVisible();
      expect(await fit()).toBe('contain'); // the preview always shows the whole picture
      await expectVideoPlays(page, 1);
      expect((await stats()).streamOpens).toBe(opens);
      await shot(page, 'L3-back');
    });
    await oneStream();
  });

  test('L4. @phone the category picker over the preview does not move it; ✕ stops the stream', async ({ page }) => {
    await openApp(page);
    await addPanel(page);
    await openLive(page);
    await page.getByTestId('live-row-1').click();
    await expectVideoPlays(page, 1);
    const before = await videoBox(page);
    await page.getByTestId('live-groups').click();
    await expect(page.getByTestId('group-sheet')).toBeVisible();
    expect(await videoBox(page)).toEqual(before);
    await page.getByTestId('sheet-close').click();
    await expect(page.getByTestId('group-sheet')).toHaveCount(0);
    expect(await videoBox(page)).toEqual(before);
    await showPreviewControls(page);
    await page.getByTestId('live-preview-stop').click();
    await expect(page.getByTestId('live-preview')).toHaveCount(0);
    await expect.poll(async () => (await stats()).inFlight.streams).toBe(0);
    await oneStream();
  });

  test("L5′. @phone one header line with the icon switch; 🔍 finds channels and the guide's programmes everywhere", async ({
    page,
  }) => {
    const { onAir, later } = await epgTitles();
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await openLive(page);

    await test.step('the header: Channels | Guide as icons, the category pill, 🔍, on one line', async () => {
      const view = page.getByTestId('live-view-guide');
      await expect(view).toHaveAttribute('aria-label', 'Guide');
      expect((await view.innerText()).trim()).toBe('');
      await expect(page.getByTestId('live-view-live')).toHaveAttribute('aria-label', 'Channels');
      const pill = page.getByTestId('live-groups');
      await expect(pill).toHaveAttribute('aria-label', /^.+, \d+ channels$/);
      expect(await pill.innerText()).not.toMatch(/\d+$/);
      const mid = async (id: string): Promise<number> => {
        const r = (await page.getByTestId(id).boundingBox())!;
        return r.y + r.height / 2;
      };
      const y = await mid('live-view-live');
      for (const id of ['live-view-guide', 'live-groups', 'live-search'])
        expect(Math.abs((await mid(id)) - y)).toBeLessThan(2);
      const list = (await page.getByTestId('live-list').boundingBox())!;
      expect(list.y - (await page.getByTestId('live-view-live').boundingBox())!.y).toBeLessThan(80);
      await shot(page, 'L5-live-header');
    });

    await test.step('channels of every category, by name and by number', async () => {
      await page.getByTestId('live-search').click();
      const field = page.getByTestId('live-filter');
      await expect(field).toBeVisible();
      await expect(field).toBeFocused();
      await expect(field).toHaveAttribute('placeholder', 'Channels and programmes');
      const box = (await field.boundingBox())!;
      expect(box.y).toBeLessThan(120);
      await field.fill('aurora');
      await expect(page.getByTestId('live-row-0')).toContainText('Aurora Uno');
      await field.fill('3');
      await expect(page.getByTestId('live-row-0')).toContainText(/^3/);
    });

    await test.step('a programme on now: its channel and "On now"; a tap plays it in the preview', async () => {
      const field = page.getByTestId('live-filter');
      await field.fill(onAir);
      const hit = await liveHit(page, new RegExp(onAir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      await expect(hit).toContainText('On now');
      await expect(hit).toContainText(/Aurora Uno/i);
      await shot(page, 'L5-live-search');
      expect((await stats()).streamOpens).toBe(0);
      await hit.click();
      await expect(page.getByTestId('live-preview')).toBeVisible();
      await expectVideoPlays(page, 1);
      const s = await stats();
      expect(s.streamOpens).toBe(1);
      expect(s.maxStreams).toBe(1);
      // The search stays open under the preview.
      await expect(page.getByTestId('live-filter')).toHaveValue(onAir);
      await shot(page, 'L5-live-search-plays');
    });

    await test.step("a programme later: its channel's schedule at it, nothing opens", async () => {
      await page.getByTestId('live-filter').fill(later);
      const hit = await liveHit(page, new RegExp(later.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), /On now/);
      await expect(hit).toContainText(/ · (Tomorrow )?(\d\d:\d\d|\d\d?:\d\d [AP]M)/);
      await hit.click();
      await expect(page.getByTestId('schedule')).toBeVisible();
      await expect(page.getByTestId('schedule-panel')).toContainText(later);
      await shot(page, 'L5-live-search-later');
      await page.getByTestId('sheet-close').click();
      expect((await stats()).streamOpens).toBe(1);
    });

    await test.step('nothing: said; "Search everywhere" opens Search with the text', async () => {
      await page.getByTestId('live-filter').fill('zzzq');
      await expect(page.getByTestId('live-no-match')).toHaveText('No channel or programme matches “zzzq”.');
      await page.getByTestId('live-search-everywhere').click();
      await expect(page.getByTestId('screen-search')).toBeVisible();
      await expect(page.getByTestId('search-input')).toHaveValue('zzzq');
    });

    await test.step("the Guide's 🔍 opens Live's search; the preview keeps playing", async () => {
      await page.getByTestId('menu-live').click();
      await expect(page.getByTestId('screen-live')).toBeVisible();
      await page.getByTestId('live-row-0').click();
      await expectVideoPlays(page, 1);
      const opens = (await stats()).streamOpens;
      await page.getByTestId('live-view-guide').click();
      await expect(page.getByTestId('guide-row-0')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('guide-groups')).toBeVisible();
      await page.getByTestId('guide-search').click();
      await expect(page.getByTestId('screen-live')).toBeVisible();
      await expect(page.getByTestId('live-filter')).toBeVisible();
      await expect(page.getByTestId('live-preview')).toBeVisible();
      await expectVideoPlays(page, 1);
      expect((await stats()).streamOpens).toBe(opens);
      // Back closes the search; the list shows the category again.
      await page.getByTestId('live-search').click();
      await expect(page.getByTestId('live-filter')).toHaveCount(0);
      await expect(page.getByTestId('live-groups')).toBeVisible();
    });
    await oneStream();
  });

  test.describe('with the keyboard up', () => {
    test.use({ viewport: { width: 390, height: 544 } });

    test('L5b. @phone the search field stays at the top over the keyboard', async ({ page }) => {
      await openApp(page);
      await addPanel(page);
      await openLive(page);
      await page.getByTestId('live-search').click();
      const field = page.getByTestId('live-filter');
      await field.fill('aurora');
      const box = (await field.boundingBox())!;
      expect(box.y).toBeLessThan(200);
      expect(box.y + box.height).toBeLessThan(544 - 10);
      await expect(page.getByTestId('live-row-0')).toContainText('Aurora Uno');
      await shot(page, 'L5-filter');
    });

    test('L6. @phone the category picker covers the tabs and filters its list', async ({ page }) => {
      await openApp(page);
      await addPanel(page);
      await openLive(page);
      await page.getByTestId('live-groups').click();
      await expect(page.getByTestId('group-sheet')).toBeVisible();
      const tab = (await page.getByTestId('menu-home').boundingBox())!;
      const covered = await page.evaluate(
        ([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('[data-testid="group-sheet"]'),
        [tab.x + tab.width / 2, tab.y + tab.height / 2],
      );
      expect(covered).toBe(true);
      await page.getByTestId('group-filter').fill('spo');
      await expect(page.getByTestId('group-list')).toContainText('Sport');
      await expect(page.getByTestId('group-list')).not.toContainText('Intrattenimento');
      await shot(page, 'L6-categories');
      await page.getByTestId('group-list').getByText('Sport').first().click();
      await expect(page.getByTestId('group-sheet')).toHaveCount(0);
      await expect(page.getByTestId('live-groups')).toHaveText(/^\S* ?Sport$/);
      await expect(page.getByTestId('live-groups')).toHaveAttribute('aria-label', /Sport, \d+ channels$/);
      await page.getByTestId('live-groups').click();
      await page.getByTestId('group-filter').fill('zzz');
      await expect(page.getByTestId('group-none')).toContainText('No category matches');
      await expect(page.getByTestId('group-everywhere')).toBeVisible();
    });
  });

  test('L7. @phone the last channel is one tap away after a restart, and nothing opens before the tap', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await openLive(page);
    await page.getByTestId('live-row-1').click();
    await expectVideoPlays(page, 1);
    // Watched for a moment: the last channel is saved (it is written 1.5 s after a change, or when the app hides).
    await page.waitForTimeout(2000);
    await page.reload();
    await resetStats();
    await openLive(page);
    await expect(page.getByTestId('live-resume')).toBeVisible();
    await page.waitForTimeout(1500);
    expect((await stats()).streamOpens).toBe(0);
    await page.getByTestId('live-resume').click();
    await expect(page.getByTestId('live-preview')).toBeVisible();
    await expectVideoPlays(page, 1);
    expect((await stats()).streamOpens).toBe(1);
    await expect(page.getByTestId('live-resume')).toHaveCount(0);
    await oneStream();
  });

  test('L8. @phone ⓘ shows the schedule: the programme on air, a favourite, and Watch plays in the preview', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await openLive(page);
    const i = await rowWith(page, /^\d+\s*Aurora Uno\b/);
    await page.getByTestId(`live-info-${i}`).click();
    const sheet = page.getByTestId('schedule');
    await expect(sheet).toBeVisible();
    await expect(page.getByTestId('schedule-panel')).toContainText('On now');
    await expect(page.getByTestId('schedule-list').getByText('On now').first()).toBeInViewport();
    const fav = page.getByTestId('schedule-fav');
    await expect(fav).toHaveAttribute('aria-pressed', 'false');
    await fav.click();
    await expect(fav).toHaveAttribute('aria-pressed', 'true');
    await shot(page, 'L8-schedule');
    expect((await stats()).streamOpens).toBe(0);
    await expect(page.getByTestId('schedule-action')).toContainText('Watch');
    await page.getByTestId('schedule-action').click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByTestId('live-preview')).toBeVisible();
    await expectVideoPlays(page, 1);
    expect((await stats()).streamOpens).toBe(1);
    await oneStream();
  });

  test('L9-L10. @phone the Guide under the same preview: no reopen, the now line, the day opens Go to…, a tap picks a programme', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await openLive(page);
    const first = (await page.getByTestId('live-row-0').innerText()).split('\n')[0]!.trim();
    await page.getByTestId('live-row-1').click();
    await expectVideoPlays(page, 1);
    const opens = (await stats()).streamOpens;

    await test.step('L9: Channels → Guide keeps the stream, and the video never fills the screen', async () => {
      await page.evaluate(() => {
        const w = window as unknown as { __boxes: number[][] };
        w.__boxes = [];
        const tick = (): void => {
          const v = document.querySelector('video');
          if (v) {
            const r = v.getBoundingClientRect();
            const o = getComputedStyle(v.parentElement ?? v).opacity;
            w.__boxes.push([r.width, r.height, Number(o)]);
          }
          if (w.__boxes.length < 120) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      await page.getByTestId('live-view-guide').click();
      await expect(page.getByTestId('screen-guide')).toBeVisible();
      await expect(page.getByTestId('guide-ruler')).toBeVisible();
      await expect(page.getByTestId('guide-row-0')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('guide-now-line')).toBeVisible();
      await expect(page.getByTestId('menu-live')).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByTestId('guide-row-0')).toContainText(first);
      await page.waitForTimeout(1200);
      const boxes = await page.evaluate(() => (window as unknown as { __boxes: number[][] }).__boxes);
      expect(boxes.length).toBeGreaterThan(10);
      for (const [w, h, o] of boxes) expect(w! >= 390 && h! >= 700 && o! > 0).toBe(false);
      await expectVideoPlays(page, 1);
      expect((await stats()).streamOpens).toBe(opens);
      await shot(page, 'L9-guide');
      await page.getByTestId('guide-day').click();
      await page.getByTestId('time-1-21').click();
      await expect(page.getByTestId('guide-day')).toContainText('Tomorrow');
      // 21:00 sits under now's pill at the left edge: the next half hour shows.
      await expect(page.getByTestId('guide-ruler')).toContainText(/21:30|9:30 PM/);
      await shot(page, 'L9-guide-tomorrow');
      // Now is off to the left: its pill waits at the edge, and a tap goes back.
      await page.getByTestId('guide-to-now').click();
      await expect(page.getByTestId('guide-now-line')).toBeVisible();
      // And back to the channels: the same stream in the same box.
      await page.getByTestId('live-view-live').click();
      await expect(page.getByTestId('screen-live')).toBeVisible();
      await expect(page.getByTestId('live-preview')).toBeVisible();
      await expectVideoPlays(page, 1);
      await page.getByTestId('live-view-guide').click();
      await expect(page.getByTestId('guide-row-0')).toBeVisible();
      expect((await stats()).streamOpens).toBe(opens);
    });

    await test.step('L10: a future programme and the channel column show the schedule; one on air plays here', async () => {
      const now = nowSec();
      const cells = page.locator('[data-testid^="guide-cell-"]');
      await expect(cells.first()).toBeVisible();
      // guide-cell-<row>-<start>.
      const ids = (): Promise<string[]> => cells.evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!));
      const starts = (id: string): number => Number(id.split('-')[3]);
      const onAir = (await ids()).filter((id) => id.split('-')[2] === '0' && starts(id) <= now).pop()!;
      // Long programmes can fill the whole window: a finger drags it later until a programme starts in it.
      let future: string | undefined;
      const row = (await page.getByTestId('guide-row-0').boundingBox())!;
      for (let i = 0; !(future = (await ids()).find((id) => starts(id) > now)) && i < 6; i++)
        await touchDrag(page, [row.x + 300, row.y + row.height / 2], [row.x + 200, row.y + row.height / 2]);
      expect(future).toBeTruthy();
      await page.getByTestId(future!).click();
      await expect(page.getByTestId('schedule')).toBeVisible();
      await expect(page.getByTestId('schedule-action')).toContainText('Watch live');
      await expect(page.getByTestId('schedule-panel')).toContainText('Starts at');
      await shot(page, 'L10-future');
      await page.getByTestId('sheet-close').click();
      if (await page.getByTestId('guide-to-now').isVisible()) await page.getByTestId('guide-to-now').click();
      await page.getByTestId('guide-channel-0').click();
      await expect(page.getByTestId('schedule-panel')).toContainText('On now');
      await page.getByTestId('sheet-close').click();
      expect((await stats()).streamOpens).toBe(opens);
      await page.getByTestId(onAir).click();
      await expect(page.getByTestId('guide-preview')).toBeVisible();
      await expect.poll(async () => (await stats()).streamOpens).toBe(opens + 1);
      await expectVideoPlays(page, 1);
      await shot(page, 'L10-guide-plays');
    });
    await oneStream();
  });

  test('L23. @phone the Guide: a finger drags the time and flings it; up and down still scroll the rows; nothing opens', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'touch input through the DevTools protocol');
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await openLive(page);
    await page.getByTestId('live-view-guide').click();
    await expect(page.getByTestId('guide-row-0')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('guide-now-line')).toBeVisible();
    // No buttons move the time: the finger does.
    for (const id of ['guide-earlier', 'guide-later', 'guide-now', 'guide-time'])
      await expect(page.getByTestId(id)).toHaveCount(0);
    await shot(page, 'L23-guide');
    const lineX = async (): Promise<number> => (await page.getByTestId('guide-now-line').boundingBox())!.x;
    const row = (await page.getByTestId('guide-row-2').boundingBox())!;
    const y = row.y + row.height / 2;

    await test.step('a slow drag to the right shows earlier programmes, under the finger', async () => {
      const x0 = await lineX();
      await touchDrag(page, [row.x + 150, y], [row.x + 230, y], { rest: 200 });
      await page.waitForTimeout(300);
      expect(Math.abs((await lineX()) - x0 - (80 - 10))).toBeLessThan(14);
      await shot(page, 'L23-dragged');
    });

    await test.step('a fling to the left glides on after the finger lifts; the pill at the edge goes back to now', async () => {
      const x0 = await lineX();
      expect(x0).toBeGreaterThan(row.x + 76 + 120);
      await touchDrag(page, [row.x + 330, y], [row.x + 230, y], { steps: 5, ms: 16 });
      // Without the glide the line would still show 90 px left of where it was.
      await expect(page.getByTestId('guide-now-line')).toHaveCount(0);
      await expect(page.getByTestId('guide-to-now')).toBeVisible();
      await page.waitForTimeout(1500);
      await shot(page, 'L23-flung');
      await page.getByTestId('guide-to-now').click();
      await expect(page.getByTestId('guide-now-line')).toBeVisible();
    });

    await test.step('up and down scroll the rows and leave the time; a drag opens nothing', async () => {
      const x0 = await lineX();
      const top0 = (await page.getByTestId('guide-row-0').boundingBox())!.y;
      await touchDrag(page, [row.x + 200, y + 200], [row.x + 215, y - 100], { rest: 100 });
      await page.waitForTimeout(600);
      // Scrolled away (and unmounted), or well up.
      const first = (await page.getByTestId('guide-row-0').count())
        ? await page.getByTestId('guide-row-0').boundingBox()
        : null;
      expect(first === null || first.y < top0 - 100).toBe(true);
      expect(Math.abs((await lineX()) - x0)).toBeLessThan(1);
      await shot(page, 'L23-scrolled');
      await expect(page.getByTestId('schedule')).toHaveCount(0);
      expect((await stats()).streamOpens).toBe(0);
    });
  });

  test('L11. @phone catch-up from the schedule: yesterday, a past programme, Watch again', async ({ page }) => {
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await openLive(page);
    await page.getByTestId('live-search').click();
    await page.getByTestId('live-filter').fill('granito uno hd');
    await expect(page.getByTestId('live-row-0')).toContainText('GRANITO UNO HD');
    await page.getByTestId('live-info-0').click();
    await expect(page.getByTestId('schedule')).toBeVisible();
    await page.getByRole('tab', { name: 'Yesterday' }).click();
    // Yesterday opens at its last programme: just after midnight that one is still on air (Watch); late in the evening
    // it is the only one (the mock's guide reaches 24 h back) and has ended. So an earlier one, which has ended, is
    // picked whenever there is one (a tap on the chosen one would play it).
    const programmes = page.locator('[data-testid^="schedule-p-"]');
    await expect(programmes.first()).toBeVisible();
    if ((await programmes.count()) > 1) await programmes.first().click();
    await expect(page.getByTestId('schedule-action')).toContainText('Watch again');
    await shot(page, 'L11-catchup');
    const before = await timeshifts();
    await page.getByTestId('schedule-action').click();
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await expectVideoPlays(page, 1);
    expect(await timeshifts()).toBe(before + 1);
    await shot(page, 'L11-player');
    await oneStream();
  });

  test('L12. @phone Search: programmes on now and later, channels with what is on, categories, nothing', async ({
    page,
  }) => {
    const title = await anEpgTitle();
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await page.getByTestId('menu-search').click();
    const field = page.getByTestId('search-input');
    await field.fill(title);
    await expect(page.getByTestId('search-onnow')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('search-now-0')).toContainText(title);
    await expect(page.getByTestId('search-now-0')).toContainText('until');
    await shot(page, 'L12-programme');
    await field.fill(title.slice(0, 2));
    await expect(page.getByTestId('search-now-0')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('search-later-0')).toContainText(/^(Today|Tomorrow) (\d\d:\d\d|\d\d?:\d\d [AP]M) · /);
    await shot(page, 'L12-two-letters');
    await field.fill('Aurora');
    await expect(page.getByTestId('search-ch-0')).toContainText('Now:', { timeout: 20_000 });
    const tagged = page.locator('[data-testid^="search-ch-"]', { hasText: /AURORA UNO/ }).first();
    await expect(tagged).toContainText('IT');
    await expect(tagged).not.toContainText('IT|');
    await shot(page, 'L12-channels');
    await field.fill('Sport');
    await expect(page.getByTestId('search-g-0')).toBeVisible({ timeout: 20_000 });
    await shot(page, 'L12-categories');
    await page.getByTestId('search-g-0').click();
    await expect(page.getByTestId('screen-live')).toBeVisible();
    await expect(page.getByTestId('live-groups')).toContainText('Sport');
    await page.getByTestId('menu-search').click();
    await page.getByTestId('search-input').fill('xyzq');
    await expect(page.getByTestId('search-note')).toHaveText('No results for “xyzq”.', { timeout: 20_000 });
    await expect(page.getByText('Movies and series')).toHaveCount(0);
    await expect(page.locator('[data-testid="search-channels"], [data-testid="search-onnow"]')).toHaveCount(0);
    await shot(page, 'L12-nothing');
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
    await openLive(page);
    await page.getByTestId('live-row-1').click();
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
    await shot(page, 'L13-previous');
    await oneStream();
  });

  test('L20. @phone full screen: Channels lists them over the picture; ⓘ and categories open nothing; a tap switches', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await openLive(page);
    await page.getByTestId('live-row-1').click();
    await expectVideoPlays(page, 1);
    await tapPreview(page);
    const first = (await page.getByTestId('player-name').innerText()).trim();
    await resetStats();
    await showHud(page);
    await page.getByTestId('player-channels').click();
    await expect(page.getByTestId('channels')).toBeVisible();
    await expect(page.getByTestId('ov-list')).toBeVisible();
    await shot(page, 'L20-list');
    // ⓘ: the channel's schedule (its days and programmes), nothing opens.
    await page.getByTestId('ov-info-0').click();
    await expect(page.getByTestId('schedule')).toBeVisible();
    await shot(page, 'L20-schedule');
    await page.getByTestId('sheet-close').click();
    await expect(page.getByTestId('schedule')).toHaveCount(0);
    // The category pill: the categories sheet.
    await page.getByTestId('channels-groups').click();
    await expect(page.getByTestId('group-sheet')).toBeVisible();
    await page.getByTestId('sheet-close').click();
    await expect(page.getByTestId('group-sheet')).toHaveCount(0);
    await page.getByTestId('ov-list').evaluate((el) => {
      const all = [el, ...Array.from(el.querySelectorAll<HTMLElement>('*'))];
      const sc = all.find((x) => x.scrollHeight > x.clientHeight + 1 && getComputedStyle(x).overflowY !== 'visible');
      if (sc) sc.scrollTop += 400;
    });
    await page.waitForTimeout(300);
    expect((await stats()).streamOpens).toBe(0);
    // A tap on a channel: the list closes and that channel opens, once.
    const num = (await page.getByTestId('live-row-6').innerText()).split('\n')[0]!.trim();
    await page.getByTestId('ov-ch-6').click();
    await expect(page.getByTestId('channels')).toHaveCount(0);
    await expect.poll(async () => (await stats()).streamOpens).toBe(1);
    await expect(page.getByTestId('player-name')).toHaveText(new RegExp(`^${num}(?!\\d)`));
    expect((await page.getByTestId('player-name').innerText()).trim()).not.toBe(first);
    await expectVideoPlays(page, 1);
    await shot(page, 'L20-switched');
    await oneStream();
  });
});

test.describe('TV', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('5. Live: OK plays a channel; eight fast CH+ open one stream at a time', async ({ page }) => {
    await openApp(page);
    await resetStats();
    await addPanel(page);
    await openSection(page, 'live');
    await expect(page.getByTestId('screen-live')).toBeVisible();
    await expect(page.locator('[data-testid^="live-row-"]').first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(600);
    const focused = await focusedTestId(page);
    expect(focused).toMatch(/^live-row-/);
    await press(page, 'Enter', 1, 300);
    await expectVideoPlays(page);
    await expect(page.locator(`[data-testid="${focused}"]`)).toContainText('Live');
    await shot(page, '05-live-playing');
    // Zapping: eight presses 60 ms apart become one open after the keys rest.
    const opens = (await stats()).streamOpens;
    await press(page, 'PageUp', 8, 60);
    await page.waitForTimeout(2500);
    await expectVideoPlays(page, 1);
    const s = await stats();
    expect(s.maxStreams).toBe(1);
    expect(s.streamOpens - opens).toBe(1);
    await shot(page, '05-live-zapped');
  });

  test('7. Search finds a title and a channel', async ({ page }) => {
    const name = await aMovieName();
    await openApp(page);
    await addPanel(page);
    await openSection(page, 'search');
    await expect(page.getByTestId('screen-search')).toBeVisible();
    await page.getByTestId('search-input').fill(name);
    await expect(page.getByTestId('search-t-0')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('search-grid')).toContainText(name);
    await shot(page, '07-search-title');
    await page.getByTestId('search-input').fill('Aurora');
    await expect(page.getByTestId('search-ch-0')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('search-ch-0')).toContainText('Aurora');
    await shot(page, '07-search-channel');
    // OK on the channel plays it.
    await page.getByTestId('search-ch-0').click();
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await expectVideoPlays(page, 1);
    await oneStream();
  });

  test('L14. Guide: OK plays in the band, again full screen; Back keeps it; CH+ once; the caption; the schedule', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await openSection(page, 'guide');
    await expect(page.getByTestId('guide-row-0')).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(800);
    expect(await focusedTestId(page)).toMatch(/^guide-(row|cell)-0\b/);
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('guide-preview')).toBeVisible();
    await expectVideoPlays(page, 1);
    const box = (await page.getByTestId('guide-preview').boundingBox())!;
    const v = await videoBox(page);
    expect(Math.abs(v.x - box.x) + Math.abs(v.y - box.y) + Math.abs(v.w - box.width)).toBeLessThan(4);
    expect((await stats()).streamOpens).toBe(1);
    await shot(page, 'L14-band');
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await press(page, 'Escape', 1, 300);
    await press(page, 'Escape', 1, 300);
    await expect(page.getByTestId('screen-guide')).toBeVisible();
    await expectVideoPlays(page, 1);
    expect((await stats()).streamOpens).toBe(1);
    await press(page, 'PageUp', 1, 100);
    await expect.poll(async () => (await stats()).streamOpens).toBe(2);
    await expectVideoPlays(page, 1);
    await press(page, 'ArrowDown', 3, 250);
    await expect(page.getByTestId('guide-preview-caption')).toContainText('Playing:');
    await shot(page, 'L14-caption');
    await page.getByTestId('guide-schedule').click();
    await expect(page.getByTestId('schedule')).toBeVisible();
    await shot(page, 'L14-schedule');
    await press(page, 'Escape', 1, 300);
    await expect(page.getByTestId('schedule')).toHaveCount(0);
    await oneStream();
  });

  test('L15. Live: the pane buttons fit; Info shows the schedule and Back returns the focus', async ({ page }) => {
    await openApp(page);
    await addPanel(page);
    await openSection(page, 'live');
    await expect(page.getByTestId('live-row-0')).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(600);
    await press(page, 'ArrowDown', 2, 250);
    await press(page, 'Enter', 1, 300);
    await expectVideoPlays(page, 1);
    for (const id of ['live-watch', 'live-fav', 'live-programmes']) {
      const b = (await page.getByTestId(id).boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(1920);
    }
    await shot(page, 'L15-pane');
    const focus = await focusedTestId(page);
    await press(page, 'i', 1, 400);
    await expect(page.getByTestId('schedule')).toBeVisible();
    await shot(page, 'L15-schedule');
    await press(page, 'Escape', 1, 400);
    await expect(page.getByTestId('schedule')).toHaveCount(0);
    expect(await focusedTestId(page)).toBe(focus);
    await oneStream();
  });

  test('L16. player: digits open a channel by number at rest; "0" goes back to the previous one', async ({ page }) => {
    await openApp(page);
    await addPanel(page);
    await openSection(page, 'live');
    await expect(page.getByTestId('live-row-0')).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(600);
    await press(page, 'Enter', 1, 400);
    await expectVideoPlays(page, 1);
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('screen-player')).toBeVisible();
    const first = (await page.getByTestId('player-name').innerText()).trim();
    await resetStats();
    await press(page, '1', 1, 100);
    await press(page, '2', 1, 100);
    await expect(page.getByTestId('live-number')).toContainText('12');
    await shot(page, 'L16-number');
    await expect.poll(async () => (await stats()).streamOpens, { timeout: 10_000 }).toBe(1);
    await expect(page.getByTestId('player-name')).toContainText('12');
    await expectVideoPlays(page, 1);
    await press(page, '0', 1, 100);
    await expect.poll(async () => (await stats()).streamOpens, { timeout: 10_000 }).toBe(2);
    await expect.poll(async () => (await page.getByTestId('player-name').innerText()).trim()).toBe(first);
    await expectVideoPlays(page, 1);
    await oneStream();
  });

  test('L17. Guide: now is 10 to 40 min into a 2 h window; FF moves 30 min; the time opens Go to…', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await openSection(page, 'guide');
    await expect(page.getByTestId('guide-row-0')).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(800);
    const ruler = (await page.getByTestId('guide-ruler').boundingBox())!;
    const row = (await page.getByTestId('guide-row-0').boundingBox())!;
    const line = (await page.getByTestId('guide-now-line').boundingBox())!;
    const cell0 = (await page.locator('[data-testid^="guide-cell-0-"]').first().boundingBox())!;
    const left = cell0.x;
    const width = row.x + row.width - left - 64;
    const f = (line.x - left) / width;
    expect(f).toBeGreaterThan(0.08);
    expect(f).toBeLessThan(0.4);
    expect(ruler.width).toBeGreaterThan(1000);
    const label = await page.getByTestId('guide-time').innerText();
    // A remote's fast-forward key (no keyboard key has it).
    await page.evaluate(() => {
      for (const type of ['keydown', 'keyup'])
        document.body.dispatchEvent(
          new KeyboardEvent(type, { key: 'MediaFastForward', bubbles: true, cancelable: true }),
        );
    });
    await page.waitForTimeout(400);
    const after = await page.getByTestId('guide-time').innerText();
    expect(after).not.toBe(label);
    /** The window's start in minutes of the day, from "13:30–15:30" or "1:30 PM–3:30 PM". */
    const mins = (s: string): number => {
      const m = /(\d{1,2}):(\d\d)(?:\s*([AP]M))?/.exec(s)!;
      const h = (+m[1]! % (m[3] ? 12 : 24)) + (m[3] === 'PM' ? 12 : 0);
      return h * 60 + +m[2]!;
    };
    expect((mins(after) - mins(label) + 1440) % 1440).toBe(30);
    await shot(page, 'L17-guide');
    await page.getByTestId('guide-time').click();
    await expect(page.getByTestId('time-sheet')).toBeVisible();
    await shot(page, 'L17-goto');
    expect((await stats()).inFlight.streams).toBe(0);
  });

  test('L24. Guide: Right and Left go programme by programme, the window follows into tomorrow; no time buttons', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await openSection(page, 'guide');
    await expect(page.getByTestId('guide-row-0')).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(800);
    for (const id of ['guide-earlier', 'guide-later']) await expect(page.getByTestId(id)).toHaveCount(0);
    /** The focused programme's start (guide-cell-<row>-<start>). */
    const focusedStart = async (): Promise<number> => {
      const id = (await focusedTestId(page)) ?? '';
      expect(id).toMatch(/^guide-cell-0-\d+$/);
      return Number(id.split('-')[3]);
    };
    const label0 = await page.getByTestId('guide-time').innerText();
    const d = new Date();
    const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() / 1000;
    let last = await focusedStart();
    for (let i = 0; i < 80 && last < midnight + 7200; i++) {
      await press(page, 'ArrowRight', 1, 120);
      const s = await focusedStart();
      expect(s).toBeGreaterThan(last);
      last = s;
    }
    expect(last).toBeGreaterThanOrEqual(midnight + 7200);
    await expect(page.getByTestId('guide-time')).toContainText('Tomorrow');
    expect(await page.getByTestId('guide-time').innerText()).not.toBe(label0);
    await shot(page, 'L24-tomorrow');
    await press(page, 'ArrowLeft', 3, 120);
    expect(await focusedStart()).toBeLessThan(last);
    await shot(page, 'L24-back');
    expect((await stats()).streamOpens).toBe(0);
  });

  test('L14b. Live rail › Search › a programme on now › OK plays it in the pane; the Guide has no Search', async ({
    page,
  }) => {
    const { onAir } = await epgTitles();
    await openApp(page);
    await addPanel(page);
    await resetStats();
    await openSection(page, 'live');
    await expect(page.getByTestId('live-row-0')).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(600);
    // The rail's first entry: Search, with no count.
    await press(page, 'ArrowLeft', 1, 300);
    expect(await focusedTestId(page)).toMatch(/^live-rail-/);
    for (let i = 0; i < 20 && (await focusedTestId(page)) !== 'live-rail-search'; i++) await press(page, 'ArrowUp');
    expect(await focusedTestId(page)).toBe('live-rail-search');
    await expect(page.getByTestId('live-rail-search')).toHaveText('Search');
    // OK: the field, in the list column; OK again opens the IME.
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('live-q')).toHaveAttribute('placeholder', 'Channels and programmes');
    await press(page, 'Enter', 1, 200);
    await expect(page.getByTestId('live-q')).toBeFocused();
    await page.keyboard.type(onAir, { delay: 30 });
    await press(page, 'Escape', 1, 300);
    await expect(page.locator('[data-testid^="live-hit-"]').first()).toBeVisible({ timeout: 20_000 });
    expect((await stats()).streamOpens).toBe(0);
    // Down to the first programme on now.
    for (let i = 0; i < 40 && !/^live-hit-/.test((await focusedTestId(page)) ?? ''); i++)
      await press(page, 'ArrowDown');
    const hit = (await focusedTestId(page))!;
    expect(hit).toMatch(/^live-hit-/);
    await expect(page.getByTestId(hit)).toContainText('On now');
    // The pane describes the programme's channel.
    await expect(page.getByTestId('live-pane')).toContainText(onAir);
    await press(page, 'Enter', 1, 300);
    await expectVideoPlays(page, 1);
    const s = await stats();
    expect(s.streamOpens).toBe(1);
    expect(s.maxStreams).toBe(1);
    await shot(page, 'L14-tv-live-search');
    // Back: the list, then the rail; the search keeps its text while it is chosen.
    await press(page, 'Escape', 1, 300);
    expect(await focusedTestId(page)).toBe('live-rail-search');
    await expect(page.getByTestId('live-q')).toHaveValue(onAir);
    // The Guide's categories never list Search.
    await openSection(page, 'guide');
    await expect(page.getByTestId('guide-row-0')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('guide-groups').click();
    await expect(page.getByTestId('group-sheet')).toBeVisible();
    await expect(page.getByTestId('live-rail-search')).toHaveCount(0);
    await press(page, 'Escape', 1, 300);
    await oneStream();
  });

  test('L19. full screen: the channel list and the guide; browsing opens nothing; OK switches through one open', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await openSection(page, 'live');
    await expect(page.getByTestId('live-row-0')).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(600);
    // Aurora Uno has a guide: played in the pane, then full screen.
    const at = await rowWith(page, /Aurora Uno/i);
    await press(page, 'ArrowDown', at, 250);
    await press(page, 'Enter', 1, 400);
    await expectVideoPlays(page, 1);
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('screen-player')).toBeVisible();
    const first = (await page.getByTestId('player-name').innerText()).trim();
    await resetStats();
    // Guide: the playing channel's guide, the focus on the programme on air.
    await press(page, 'g', 1, 600);
    await expect(page.getByTestId('channels')).toBeVisible();
    await expect(page.getByTestId('ov-guide-name')).toContainText('Aurora');
    await expect.poll(() => focusedTestId(page)).toMatch(/^ov-prog-/);
    await expect(page.getByTestId(`ov-prog-${/\d+$/.exec((await focusedTestId(page))!)![0]}`)).toContainText('On now');
    await shot(page, 'L19-guide');
    // Left: the days (today chosen); Down shows the next day once the keys rest.
    await press(page, 'ArrowLeft', 1, 300);
    expect(await focusedTestId(page)).toMatch(/^ov-day-/);
    await expect(page.locator('[data-testid^="ov-day-"][aria-selected="true"]')).toHaveText('Today');
    await press(page, 'ArrowDown', 1, 600);
    await expect(page.locator('[data-testid^="ov-day-"][aria-selected="true"]')).toHaveText('Tomorrow');
    await shot(page, 'L19-tomorrow');
    // Left: the channels, on the one that plays; Down walks them and the guide follows at rest.
    await press(page, 'ArrowLeft', 1, 300);
    const playingRow = (await focusedTestId(page))!;
    expect(playingRow).toMatch(/^live-row-/);
    await press(page, 'ArrowDown', 4, 120);
    await page.waitForTimeout(600);
    const row = (await focusedTestId(page))!;
    expect(+row.slice(9)).toBe(+playingRow.slice(9) + 4);
    const num = (await page.getByTestId(row).innerText()).split('\n')[0]!.trim();
    await expect(page.getByTestId('ov-guide-name')).toContainText(new RegExp(`^${num}\\b`));
    // Left: the categories; another one shows its channels at rest; Right goes to its first channel.
    await press(page, 'ArrowLeft', 1, 300);
    expect(await focusedTestId(page)).toMatch(/^live-rail-/);
    const heading = await page.getByTestId('channels').getByRole('heading').innerText();
    await press(page, 'ArrowDown', 1, 600);
    await expect(page.getByTestId('channels').getByRole('heading')).not.toHaveText(heading);
    await press(page, 'ArrowRight', 1, 400);
    expect(await focusedTestId(page)).toBe('live-row-0');
    await shot(page, 'L19-list');
    // Nothing opened while browsing.
    expect((await stats()).streamOpens).toBe(0);
    // OK on another channel: the list closes and that channel opens, once.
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
    await shot(page, 'L19-switched');
    // Left opens the list again; Back closes it and the channel plays on.
    await press(page, 'ArrowLeft', 1, 400);
    await expect(page.getByTestId('channels')).toBeVisible();
    await press(page, 'Escape', 1, 400);
    await expect(page.getByTestId('channels')).toHaveCount(0);
    await expect(page.getByTestId('screen-player')).toBeVisible();
    // Guide opens in the guide column; Back from there closes it too, nothing opens.
    await press(page, 'g', 1, 600);
    await expect.poll(() => focusedTestId(page)).toMatch(/^ov-(prog|day)-/);
    await press(page, 'Escape', 1, 400);
    await expect(page.getByTestId('channels')).toHaveCount(0);
    expect((await stats()).streamOpens).toBe(1);
    await oneStream();
  });

  test('L21. full screen guide: OK on a programme that ended plays its catch-up, once', async ({ page }) => {
    await openApp(page);
    await addPanel(page);
    await openSection(page, 'live');
    await expect(page.getByTestId('live-row-0')).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(600);
    // GRANITO UNO HD keeps its programmes (catch-up): found with the rail's Search, played in the pane.
    await press(page, 'ArrowLeft', 1, 300);
    for (let i = 0; i < 20 && (await focusedTestId(page)) !== 'live-rail-search'; i++) await press(page, 'ArrowUp');
    await press(page, 'Enter', 1, 400);
    await press(page, 'Enter', 1, 200);
    await page.keyboard.type('granito uno hd', { delay: 30 });
    await press(page, 'Escape', 1, 300);
    await expect(page.getByTestId('live-row-0')).toContainText('GRANITO UNO HD', { timeout: 20_000 });
    for (let i = 0; i < 5 && (await focusedTestId(page)) !== 'live-row-0'; i++) await press(page, 'ArrowDown');
    expect(await focusedTestId(page)).toBe('live-row-0');
    await press(page, 'Enter', 1, 400);
    await expectVideoPlays(page, 1);
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await resetStats();
    const before = await timeshifts();
    await press(page, 'g', 1, 600);
    await expect.poll(() => focusedTestId(page)).toMatch(/^ov-prog-/);
    // Yesterday: its first programme has ended.
    await press(page, 'ArrowLeft', 1, 300);
    await press(page, 'ArrowUp', 1, 300);
    await press(page, 'Enter', 1, 600);
    await expect(page.locator('[data-testid^="ov-day-"][aria-selected="true"]')).toHaveText('Yesterday');
    await expect.poll(() => focusedTestId(page)).toBe('ov-prog-0');
    await shot(page, 'L21-yesterday');
    expect((await stats()).streamOpens).toBe(0);
    await press(page, 'Enter', 1, 300);
    await expect(page.getByTestId('channels')).toHaveCount(0);
    await expect.poll(async () => (await stats()).streamOpens).toBe(1);
    await expectVideoPlays(page, 1);
    expect(await timeshifts()).toBe(before + 1);
    await shot(page, 'L21-catchup');
    await oneStream();
  });
});

test.describe('tablet', () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });

  test('L22. @phone tablet in portrait: the channel list fits, ⓘ for the guide, ✕ closes; a category opens at its top', async ({
    page,
  }) => {
    await openApp(page);
    await addPanel(page);
    await openSection(page, 'live');
    await expect(page.getByTestId('live-row-0')).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(600);
    // A channel deep in the list (a later category must still open at its top).
    await page.getByTestId('live-list').evaluate((el) => {
      const all = [el, ...Array.from(el.querySelectorAll<HTMLElement>('*'))];
      const sc = all.find((x) => x.scrollHeight > x.clientHeight + 1 && getComputedStyle(x).overflowY !== 'visible');
      if (sc) sc.scrollTop += 2500;
    });
    await page.waitForTimeout(500);
    const ids = await page
      .locator('[data-testid^="live-row-"]')
      .evaluateAll((els) =>
        els.filter((e) => e.getBoundingClientRect().top > 300).map((e) => +e.dataset.testid!.slice(9)),
      );
    const deep = Math.max(...ids.filter((i) => i <= 60));
    expect(deep).toBeGreaterThan(20);
    await page.getByTestId(`live-row-${deep}`).click();
    // Plays in the pane; Full screen.
    await expect(page.getByTestId('live-watch')).toHaveText(/Full screen/i, { timeout: 30_000 });
    await page.getByTestId('live-watch').click();
    await expect(page.getByTestId('screen-player')).toBeVisible();
    await expectVideoPlays(page, 1);
    await resetStats();
    await showHud(page);
    await page.getByTestId('player-channels').click();
    await expect(page.getByTestId('channels')).toBeVisible();
    // Everything inside the screen; no guide column, ⓘ on the rows instead.
    const ov = (await page.getByTestId('channels').boundingBox())!;
    const rail = (await page.getByTestId('ov-rail').boundingBox())!;
    const list = (await page.getByTestId('ov-list').boundingBox())!;
    expect(rail.x).toBeGreaterThanOrEqual(0);
    expect(list.x + list.width).toBeLessThanOrEqual(ov.width);
    await expect(page.getByTestId('ov-guide')).toHaveCount(0);
    await expect(page.locator('[data-testid^="ov-info-"]').first()).toBeVisible();
    await shot(page, 'L22-tablet');
    await page.locator('[data-testid^="ov-info-"]').first().click();
    await expect(page.getByTestId('schedule')).toBeVisible();
    await page.getByTestId('sheet-close').click();
    await expect(page.getByTestId('schedule')).toHaveCount(0);
    await expect(page.getByTestId(`live-row-${deep}`)).toBeVisible();
    // Another category, longer than that position: its list opens at its first channel.
    await page.locator('[data-testid^="live-rail-"]', { hasText: 'Calcio Arena' }).click();
    await expect(page.getByTestId('channels').getByRole('heading')).toContainText('Calcio Arena');
    await expect(page.getByTestId('live-row-0')).toBeInViewport();
    await shot(page, 'L22-category');
    // ✕ closes; nothing opened.
    await page.getByTestId('channels-close').click();
    await expect(page.getByTestId('channels')).toHaveCount(0);
    await expect(page.getByTestId('screen-player')).toBeVisible();
    expect((await stats()).streamOpens).toBe(0);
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
  /** Opens `section` by a tap on the menu after a fresh start, slowed, until its skeleton shows (the first read of the
   *  channels may beat the first frame: then once more), and takes the shot while it pulses. */
  async function skeletonShot(page: Page, section: 'live' | 'guide', name: string): Promise<void> {
    for (let i = 0; i < 4; i++) {
      await page.reload();
      await expect(page.getByTestId('home-play')).toBeVisible();
      await slow(page, 60);
      await page.getByTestId(`menu-${section}`).click({ noWaitAfter: true });
      const seen = await expect(page.getByTestId(`${section}-loading`))
        .toBeVisible({ timeout: 4000 })
        .then(
          () => true,
          () => false,
        );
      if (seen) {
        // The shot as it is: settling would wait for the slowed page.
        await shot(page, name, false);
        await slow(page, 1);
        await expect(page.getByTestId(section === 'live' ? 'live-row-0' : 'guide-row-0')).toBeVisible({
          timeout: 30_000,
        });
        return;
      }
      await slow(page, 1);
    }
    throw new Error(`${section}: the skeleton never showed`);
  }

  test('L18. skeletons while the channels load: Live (phone and TV) and the Guide (TV) in their final places', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'CPU throttling is a Chromium feature');
    await page.setViewportSize({ width: 1920, height: 1080 });
    await openApp(page);
    await addPanel(page);
    await skeletonShot(page, 'live', 'L18-live-skeleton-tv');
    await skeletonShot(page, 'guide', 'L18-guide-skeleton-tv');
    await page.setViewportSize({ width: 390, height: 844 });
    await skeletonShot(page, 'live', 'L18-live-skeleton-phone');
    expect((await stats()).inFlight.streams).toBe(0);
  });
});
