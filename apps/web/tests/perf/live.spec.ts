// TV and Search on a slow TV (the webOS build, scale 'user': about 9k channels and their guide), at each CPU throttle
// rate:
// - liveRefresh: TV opens right after a start, so its guide arrives while its rows are mounted; no frame may show a
//   mounted row with an empty programme area (a loading bar until the programmes replace it);
// - guide: TV's channel column over All channels with a channel playing in the band's preview, key → second frame p90
//   over 60 Down/Up presses (budgets 50 ms at 1×, 100 ms at 6×);
// - search: "tg", then "quiz", typed one key at a time through the remote's IME path: the longest task (≤ 100 ms at 6×)
//   and how long after the last key the programmes are painted (≤ 2 s at 6×; reported at 20×). The first query builds
//   the guide's title index (bench.mjs on a desktop: 27 ms to build, 2.5 ms a query);
// - liveSearch: the same two words in Search opened from TV (the rail's Search: scoped to Channels, the category open
//   first; every channel and the guide), with the same budgets;
// - overlay: full screen on the band's channel, Back hides the HUD, Left opens the channel list over the picture (9k
//   channels in All channels): how long until its focus shows, then key → second frame over 60 Down/Up presses (the
//   guide column follows at rest) with the key budget, the longest task, and no stream opened by browsing.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { addPanel, offline, putKv, stats } from '../e2e/helpers';

const RATES = (process.env.MONKTV_PERF_RATES || '1,6,20').split(',').map(Number);
/** open: the channel list over the picture, key → its focus shown. */
const BUDGET: Record<number, { key: number; task: number; paint: number; open: number }> = {
  1: { key: 50, task: 100, paint: 2000, open: 250 },
  6: { key: 100, task: 100, paint: 2000, open: 1000 },
};
const OUT = join(process.cwd(), 'test-results', 'perf');
/** An LG webOS 5 TV: the build counts it as slow (lowEnd) and as a TV. */
const UA68 =
  'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/68.0.3440.106 Safari/537.36 WebAppManager';

test.use({ viewport: { width: 1920, height: 1080 }, userAgent: UA68 });

interface Probe {
  owner: string | null;
  /** When the owner last changed. */
  ownerAt: number;
  presses: Array<{ t0: number; from: string | null; moved: boolean; ms: number }>;
  keys: number[];
  tasks: Array<[number, number]>;
  epg: { frames: number; empty: number; bars: number; rows: number; on: boolean };
}
declare global {
  interface Window {
    __live: Probe;
  }
}

/** In the page before the app: who draws the ring, each key's timing, long tasks, and the programme rows of TV. */
function probe(): void {
  const P: Probe = {
    owner: null,
    ownerAt: 0,
    presses: [],
    keys: [],
    tasks: [],
    epg: { frames: 0, empty: 0, bars: 0, rows: 0, on: false },
  };
  window.__live = P;
  const RING = 'div[data-testid="ring"]';
  const ownerNow = (): string | null => {
    const all = document.querySelectorAll(RING);
    for (let i = 0; i < all.length; i++) {
      // Only a ring that is drawn: a page kept in the stack but hidden keeps its last one.
      if (!all[i]!.getClientRects().length) continue;
      let e = all[i]!.parentElement;
      while (e && !e.getAttribute('data-testid')) e = e.parentElement;
      return e ? e.getAttribute('data-testid') : '?';
    }
    return null;
  };
  new MutationObserver(() => {
    const o = ownerNow();
    if (o !== P.owner) P.ownerAt = performance.now();
    P.owner = o;
  }).observe(document, { childList: true, subtree: true });
  window.addEventListener(
    'keydown',
    (e) => {
      const rec = { t0: e.timeStamp, from: P.owner, moved: false, ms: -1 };
      P.presses.push(rec);
      P.keys.push(performance.now());
      let frame = 0,
        seen = -1;
      const step = (): void => {
        frame++;
        if (P.presses[P.presses.length - 1] !== rec) return;
        if (seen < 0 && P.owner !== rec.from) {
          seen = frame;
          rec.moved = true;
        } else if (seen > 0) {
          rec.ms = performance.now() - rec.t0;
          return;
        }
        if (frame < 600) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    },
    true,
  );
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) P.tasks.push([e.startTime, e.duration]);
    }).observe({ entryTypes: ['longtask'] });
  } catch (_e) {
    /* no long task timing */
  }
  // Every frame while on: each mounted row's programme area has a bar or text, never nothing.
  const frame = (): void => {
    if (P.epg.on) {
      const lines = document.querySelectorAll('[data-testid^="tv-epg-"]');
      P.epg.frames++;
      P.epg.rows = Math.max(P.epg.rows, lines.length);
      for (let i = 0; i < lines.length; i++) {
        const el = lines[i] as HTMLElement;
        if (!el.firstElementChild) P.epg.empty++;
        else if (!el.textContent) P.epg.bars++;
      }
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

const owner = (page: Page): Promise<string | null> => page.evaluate(() => window.__live.owner);
const settle = (page: Page, ms: number): Promise<void> => page.waitForTimeout(ms);
const q = (a: number[], f: number): number => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? +s[Math.min(s.length - 1, Math.ceil(f * s.length) - 1)]!.toFixed(1) : NaN;
};
async function waitOwner(page: Page, re: RegExp, timeout = 120_000): Promise<void> {
  await page.waitForFunction((src) => new RegExp(src).test(window.__live.owner || ''), re.source, {
    timeout,
    polling: 50,
  });
}
/** The webOS remote's Back (key code 461). */
const back = (page: Page): Promise<void> =>
  page.evaluate(() => {
    for (const type of ['keydown', 'keyup']) {
      const e = new KeyboardEvent(type, { key: 'GoBack', bubbles: true, cancelable: true });
      Object.defineProperty(e, 'keyCode', { get: () => 461 });
      document.body.dispatchEvent(e);
    }
  });
/** The rail, top to bottom. */
const SECTIONS = ['search', 'home', 'movies', 'series', 'tv', 'library', 'settings'];
async function openSection(page: Page, id: string): Promise<void> {
  for (let i = 0; i < 6 && !/^menu-/.test((await owner(page)) || ''); i++) {
    await back(page);
    await settle(page, 700);
  }
  const from = SECTIONS.indexOf(((await owner(page)) || 'menu-home').slice(5));
  const to = SECTIONS.indexOf(id);
  for (let i = 0; i < Math.abs(to - from); i++) {
    const before = await owner(page);
    await page.keyboard.press(to > from ? 'ArrowDown' : 'ArrowUp');
    await page.waitForFunction((b) => window.__live.owner !== b, before, { timeout: 10_000, polling: 30 });
    await settle(page, 200);
  }
  expect(await owner(page)).toBe(`menu-${id}`);
  await page.keyboard.press('Enter');
}

interface Result {
  liveRefresh: { frames: number; empty: number; barFrames: number; rows: number };
  guide: { presses: number; p50: number; p90: number; max: number };
  search: Record<string, { paintMs: number; longestTask: number }>;
  liveSearch: Record<string, { paintMs: number; longestTask: number }>;
  overlay: {
    openMs: number;
    presses: number;
    p50: number;
    p90: number;
    max: number;
    longestTask: number;
    opens: number;
    /** Still open after the presses (a stream that fails closes it). */
    shown: boolean;
  };
}

/** 60 Down/Up presses, each waited for: key → second frame. `inside`: stops once nothing matches it. */
async function guideRun(page: Page, inside?: string): Promise<Result['guide']> {
  await page.evaluate(() => {
    window.__live.presses = [];
  });
  let key = 'ArrowDown';
  for (let i = 0; i < 60; i++) {
    if (inside && !(await page.$(inside))) break;
    await page.keyboard.press(key);
    await page.waitForFunction(
      (k) => {
        const r = window.__live.presses[k];
        return !!r && (r.ms >= 0 || performance.now() - r.t0 > 4000);
      },
      i,
      { timeout: 30_000, polling: 20 },
    );
    if (!(await page.evaluate((k) => window.__live.presses[k]!.moved, i)))
      key = key === 'ArrowDown' ? 'ArrowUp' : 'ArrowDown';
    await settle(page, 250);
  }
  const ms = (await page.evaluate(() => window.__live.presses)).filter((r) => r.moved && r.ms >= 0).map((r) => r.ms);
  return { presses: ms.length, p50: q(ms, 0.5), p90: q(ms, 0.9), max: q(ms, 1) };
}

/** Types `text` in Search's open IME one key at a time (after clearing what is there); how long the programmes take
 *  after the last key. */
async function typeSearch(page: Page, text: string): Promise<{ paintMs: number; longestTask: number }> {
  for (let n = await page.getByTestId('search-input').inputValue(); n.length; n = n.slice(1)) {
    await page.keyboard.press('Backspace');
    await settle(page, 150);
  }
  await settle(page, 1000);
  const t0 = await page.evaluate(() => {
    window.__live.tasks = [];
    return performance.now();
  });
  for (const c of text) {
    await page.keyboard.type(c);
    await settle(page, 150);
  }
  const last = await page.evaluate(() => window.__live.keys[window.__live.keys.length - 1]!);
  // Painted: the guide answered (cards, or its row left out), not its loading row, after the debounce.
  const painted = await page.waitForFunction(
    (since) =>
      performance.now() - since > 350 &&
      !document.querySelector('[data-testid="skeleton-row-search-now"]') &&
      !!document.querySelector(
        '[data-testid="card-search-row-now-0"], [data-testid="card-search-row-later-0"], [data-testid="card-search-row-ch-0"], [data-testid="search-note"]',
      )
        ? performance.now()
        : 0,
    last,
    { timeout: 60_000, polling: 'raf' },
  );
  const at = (await painted.jsonValue()) as number;
  const tasks = await page.evaluate(() => window.__live.tasks);
  const during = tasks.filter(([s]) => s >= t0 && s <= at).map(([, d]) => d);
  return { paintMs: Math.round(at - last), longestTask: Math.round(Math.max(0, ...during)) };
}

async function measure(page: Page, rate: number): Promise<Result> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  const r: Result = {
    liveRefresh: { frames: 0, empty: 0, barFrames: 0, rows: 0 },
    guide: { presses: 0, p50: NaN, p90: NaN, max: NaN },
    search: {},
    liveSearch: {},
    overlay: { openMs: NaN, presses: 0, p50: NaN, p90: NaN, max: NaN, longestTask: NaN, opens: NaN, shown: false },
  };
  // ── TV right after a start: its guide arrives while the rows are mounted ──
  await page.reload();
  await waitOwner(page, /^home-play$/, 180_000);
  await page.evaluate(() => {
    window.__live.epg = { frames: 0, empty: 0, bars: 0, rows: 0, on: true };
  });
  await openSection(page, 'tv');
  await waitOwner(page, /^live-rail-/);
  // Until every mounted row shows its programmes or "No guide".
  await page.waitForFunction(
    () => {
      const lines = document.querySelectorAll('[data-testid^="tv-epg-"]');
      return lines.length >= 8 && Array.prototype.every.call(lines, (el: Element) => !!el.textContent);
    },
    undefined,
    { timeout: 120_000, polling: 100 },
  );
  await settle(page, 500);
  const epg = await page.evaluate(() => {
    window.__live.epg.on = false;
    return window.__live.epg;
  });
  r.liveRefresh = { frames: epg.frames, empty: epg.empty, barFrames: epg.bars, rows: epg.rows };
  await page.screenshot({ path: join(OUT, `live-refresh-${rate}x.png`) });

  // ── Search from TV: the rail's Search (scoped to Channels), OK opens the IME on its field ──
  await openSection(page, 'search');
  await waitOwner(page, /^screen-search$/);
  await settle(page, 800);
  await page.keyboard.press('Enter');
  await settle(page, 300);
  for (const text of ['tg', 'quiz']) {
    r.liveSearch[text] = await typeSearch(page, text);
    await page.screenshot({ path: join(OUT, `live-search-${text}-${rate}x.png`) });
  }
  // Back: the IME; TV again, on All channels, not Recent (there from the second rate on): the guide must be measured
  // over every channel.
  await back(page);
  await settle(page, 300);
  await openSection(page, 'tv');
  await waitOwner(page, /^live-rail-/);
  await settle(page, 600);
  for (let i = 0; i < 5 && !/^live-rail-all:/.test((await owner(page)) ?? ''); i++) {
    await page.keyboard.press('ArrowDown');
    await settle(page, 300);
  }
  expect(await owner(page)).toMatch(/^live-rail-all:/);

  // ── The guide with a channel in the band's preview: OK on All channels goes to its channels ──
  await page.keyboard.press('Enter');
  await waitOwner(page, /^tv-ch-/);
  await settle(page, 1500);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 0.5, undefined, {
    timeout: 60_000,
    polling: 200,
  });
  await settle(page, 1000);
  r.guide = await guideRun(page);
  await page.screenshot({ path: join(OUT, `guide-band-${rate}x.png`) });

  // ── Full screen, then the channel list over the picture ──
  for (let i = 0; i < 3 && !(await page.$('[data-testid="screen-player"]')); i++) {
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-testid="screen-player"]', { timeout: 3000 }).catch(() => undefined);
  }
  await page.waitForSelector('[data-testid="screen-player"]', { timeout: 30_000 });
  await page.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 0.5, undefined, {
    timeout: 60_000,
    polling: 200,
  });
  await settle(page, 1000);
  // The HUD shows on entering, its play/pause focused, where Left moves to −10 s (ARVIO's full-screen HUD): Back hides
  // it first, as a user does, and Left from the bare picture opens the list.
  if (await page.$('[data-testid="player-hud"]')) {
    await back(page);
    await page.waitForFunction(
      () => {
        const h = document.querySelector('[data-testid="player-hud"]');
        return !h || getComputedStyle(h).opacity === '0';
      },
      undefined,
      { timeout: 10_000, polling: 50 },
    );
    await settle(page, 300);
  }
  const opens = (await stats()).streamOpens;
  await page.keyboard.press('ArrowLeft');
  await waitOwner(page, /^live-row-/);
  const openMs = await page.evaluate(() => window.__live.ownerAt - window.__live.keys[window.__live.keys.length - 1]!);
  await settle(page, 1500);
  await page.evaluate(() => {
    window.__live.tasks = [];
  });
  const run = await guideRun(page, '[data-testid="channels"]');
  const tasks = await page.evaluate(() => window.__live.tasks.map(([, d]) => d));
  r.overlay = {
    openMs: Math.round(openMs),
    ...run,
    longestTask: Math.round(Math.max(0, ...tasks)),
    opens: (await stats()).streamOpens - opens,
    shown: !!(await page.$('[data-testid="channels"]')),
  };
  await page.screenshot({ path: join(OUT, `overlay-${rate}x.png`) });

  // ── Search: two words a remote user types, OK on the field opens the IME ──
  await openSection(page, 'search');
  await waitOwner(page, /^screen-search$/);
  await settle(page, 800);
  await page.keyboard.press('Enter');
  await settle(page, 300);
  for (const text of ['tg', 'quiz']) {
    r.search[text] = await typeSearch(page, text);
    await page.screenshot({ path: join(OUT, `search-${text}-${rate}x.png`) });
  }
  await page.keyboard.press('Escape');
  await settle(page, 300);
  await openSection(page, 'home');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  return r;
}

test('slow-TV TV and Search', async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  await page.addInitScript(probe);
  await offline(page);
  // A first run with the guided setup done: the source is added from Settings.
  await page.goto('/icon.png');
  await putKv(page, 'app:profiles', { list: [{ id: 'main', name: '', color: 0 }], current: 'main' });
  await putKv(page, 'app:settings', { hints: ['home-hold', 'tv-hold', 'player-gestures', 'live-keys'] });
  await page.goto('/');
  await waitOwner(page, /^home-play$/);
  await addPanel(page);
  const all: Record<number, Result> = {};
  for (const rate of RATES) {
    all[rate] = await measure(page, rate);
    writeFileSync(join(OUT, 'live-results.json'), JSON.stringify(all, null, 1));
  }
  const lines = [
    'rate  guide p50/p90/max      | search tg: paint task | quiz: paint task | live tg | live quiz | liveRefresh empty/barFrames/rows | overlay open, p50/p90/max, task, opens',
  ];
  for (const [rate, r] of Object.entries(all))
    lines.push(
      `${rate.padStart(3)}x  ${r.guide.p50}/${r.guide.p90}/${r.guide.max} ms (${r.guide.presses}) | ` +
        `${r.search.tg!.paintMs} ms ${r.search.tg!.longestTask} ms | ${r.search.quiz!.paintMs} ms ${r.search.quiz!.longestTask} ms | ` +
        `${r.liveSearch.tg!.paintMs} ms ${r.liveSearch.tg!.longestTask} ms | ${r.liveSearch.quiz!.paintMs} ms ${r.liveSearch.quiz!.longestTask} ms | ` +
        `${r.liveRefresh.empty}/${r.liveRefresh.barFrames}/${r.liveRefresh.rows} | ` +
        `${r.overlay.openMs} ms, ${r.overlay.p50}/${r.overlay.p90}/${r.overlay.max} ms (${r.overlay.presses}), ` +
        `${r.overlay.longestTask} ms, ${r.overlay.opens}${r.overlay.shown ? '' : ' (closed: the stream failed)'}`,
    );
  console.log(`\n${lines.join('\n')}\n`);
  // One channel played in the band at each rate, never two at once.
  expect((await stats()).maxStreams).toBeLessThanOrEqual(1);
  for (const rate of RATES) {
    const r = all[rate]!;
    expect.soft(r.liveRefresh.empty, `${rate}x: frames with an empty programme line`).toBe(0);
    // A run whose stream failed (its end closes the list) is reported, not counted: the player's own recovery opens.
    if (r.overlay.shown) expect.soft(r.overlay.opens, `${rate}x overlay: streams opened while browsing`).toBe(0);
    const b = BUDGET[rate];
    if (!b) continue;
    expect.soft(r.guide.p90, `${rate}x guide: p90 key → second frame`).toBeLessThanOrEqual(b.key);
    expect.soft(r.overlay.shown, `${rate}x overlay: still open after the presses`).toBe(true);
    expect.soft(r.overlay.openMs, `${rate}x overlay: Left → the list's focus`).toBeLessThanOrEqual(b.open);
    expect.soft(r.overlay.p90, `${rate}x overlay: p90 key → second frame`).toBeLessThanOrEqual(b.key);
    for (const [where, runs] of [
      ['search', r.search],
      ['live search', r.liveSearch],
    ] as const) {
      for (const [text, s] of Object.entries(runs)) {
        expect.soft(s.longestTask, `${rate}x ${where} "${text}": longest task`).toBeLessThanOrEqual(b.task);
        expect.soft(s.paintMs, `${rate}x ${where} "${text}": programmes painted`).toBeLessThanOrEqual(b.paint);
      }
    }
  }
});
