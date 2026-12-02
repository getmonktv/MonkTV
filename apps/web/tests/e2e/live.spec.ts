// Live, the Guide, Search and the live player as a user meets them: by taps on a phone (390×844, @phone: also WebKit as
// an iPhone) and by remote keys at 1920×1080. Every test that plays ends with at most one stream at the mock.
import { expect, test, type Page } from '@playwright/test';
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

/** A programme title of the mock's guide that is on air now on a channel of the list (from its XMLTV). */
async function anEpgTitle(): Promise<string> {
  const xml = await (await fetch(`${mock()}/xmltv.php?username=${USER}&password=${encodeURIComponent(PASS)}`)).text();
  const at = (s: string): number =>
    Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12), +s.slice(12, 14)) /
      1000 -
    (s[15] === '-' ? -1 : 1) * (+s.slice(16, 18) * 3600 + +s.slice(18, 20) * 60);
  const now = nowSec();
  // Aurora Uno: listed with its guide.
  for (const m of xml.matchAll(
    /<programme start="([^"]+)" stop="([^"]+)" channel="AuroraUno\.it"[^>]*>\s*<title[^>]*>([^<&]{6,})<\/title>/g,
  )) {
    if (at(m[1]!) <= now && at(m[2]!) > now) return m[3]!.trim();
  }
  throw new Error('no programme on air in the mock guide');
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
      await page.getByTestId('player-back').click();
      await expect(page.getByTestId('screen-live')).toBeVisible();
      await expect(page.getByTestId('live-preview')).toBeVisible();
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

  test.describe('with the keyboard up', () => {
    test.use({ viewport: { width: 390, height: 544 } });

    test('L5. @phone the filter stays at the top; it ranks, finds numbers, and searches everywhere', async ({
      page,
    }) => {
      await openApp(page);
      await addPanel(page);
      await resetStats();
      await openLive(page);
      await page.getByTestId('live-search').click();
      const field = page.getByTestId('live-filter');
      await expect(field).toBeVisible();
      await field.fill('aurora');
      const box = (await field.boundingBox())!;
      expect(box.y).toBeLessThan(200);
      expect(box.y + box.height).toBeLessThan(544 - 10);
      await expect(page.getByTestId('live-row-0')).toContainText(/aurora/i);
      await expect(page.getByTestId('live-row-0')).toContainText('Aurora Uno');
      await shot(page, 'L5-filter');
      await field.fill('3');
      await expect(page.getByTestId('live-row-0')).toContainText(/^3/);
      await field.fill('zzzq');
      await expect(page.getByTestId('live-no-match')).toContainText('zzzq');
      expect((await stats()).streamOpens).toBe(0);
      await page.getByTestId('live-search-everywhere').click();
      await expect(page.getByTestId('screen-search')).toBeVisible();
      await expect(page.getByTestId('search-input')).toHaveValue('zzzq');
      expect((await stats()).streamOpens).toBe(0);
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
      await expect(page.getByTestId('live-groups')).toContainText(/Sport · \d+/);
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

  test('L9-L10. @phone the Guide under the same preview: no reopen, the now line, Go to…, a tap picks a programme', async ({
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
      await page.getByTestId('guide-time').click();
      await page.getByTestId('time-1-21').click();
      await expect(page.getByTestId('guide-time')).toContainText(/Tomorrow · (21:00–22:30|9:00 PM–10:30 PM)/);
      await shot(page, 'L9-guide-tomorrow');
      await page.getByTestId('guide-now').click();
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
      // Long programmes can fill the whole window: › moves it 30 min later until a programme starts in it.
      let future: string | undefined;
      for (let i = 0; !(future = (await ids()).find((id) => starts(id) > now)) && i < 6; i++)
        await page.getByTestId('guide-later').click();
      expect(future).toBeTruthy();
      await page.getByTestId(future!).click();
      await expect(page.getByTestId('schedule')).toBeVisible();
      await expect(page.getByTestId('schedule-action')).toContainText('Watch live');
      await expect(page.getByTestId('schedule-panel')).toContainText('Starts at');
      await shot(page, 'L10-future');
      await page.getByTestId('sheet-close').click();
      await page.getByTestId('guide-now').click();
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
    // Yesterday opens at its last programme; a tap picks another one.
    await expect(page.getByTestId('schedule-action')).toContainText('Watch again');
    await page.locator('[data-testid^="schedule-p-"]').first().click();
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

  test('L13. @phone full screen: ⌃ three times is one open; ↺ goes back to the previous channel', async ({ page }) => {
    await openApp(page);
    await addPanel(page);
    await openLive(page);
    await page.getByTestId('live-row-1').click();
    await expectVideoPlays(page, 1);
    await tapPreview(page);
    const first = (await page.getByTestId('player-name').innerText()).trim();
    await resetStats();
    await showHud(page);
    for (let i = 0; i < 3; i++) await page.getByTestId('player-ch-up').click();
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
});
