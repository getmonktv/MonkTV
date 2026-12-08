// Scrolling on a slow TV, measured like a user with a remote. For each CPU throttle rate:
// - key → second frame: from the keydown to the frame after the first frame that shows the focus ring on its new owner
//   (the ring as drawn, never document.activeElement), p50/p90 over 60 presses on Home (Down, then Right), the Movies
//   grid and the Live list, and the frames' lengths during those presses (p50, p90, longer than 50 ms);
// - mounted cells and the JS heap (after a full GC) after each run;
// - a key held at 20 Hz: no request for art the page never showed may start until 120 ms after the last key;
// - warm start: navigation to the first focus ring and to the first card (no TMDB list request before it: hard), then
//   Down to the first focused card.
// - a mode switch by keys (Warm: Night → Day → Night): from OK to the ring drawn again, and on which line (soft 500 ms at 6×);
// - the slow TV animates nothing: no animation while a key is held on Home;
// - a TV poster opens into its wide card only at rest: none opens within 120 ms of a key, and the focused one is open
//   after the held key's rest.
// Budgets (p90) are soft at 1× (50 ms) and 6× (100 ms); 20× is reported only.
// MONKTV_PERF_UA=modern runs the same suite as a current webOS TV (Chrome/120: not lowEnd, animations on), with the
// same budgets; its results go to results-modern.json. MONKTV_PERF_LAYOUT=cards runs it in the Cards layout (the top
// bar, Home's large posters: the remote starts on the first one); its results go to results-cards.json.
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { join } from 'node:path';
import { addPanel, offline, putKv, resetStats, saveSettings, stats } from '../e2e/helpers';

const RATES = (process.env.MONKTV_PERF_RATES || '1,6,20').split(',').map(Number);
const BUDGET: Record<number, number> = { 1: 50, 6: 100 };
/** Warm start, navigation to the first card (ms), soft. */
const WARM_CARD: Record<number, number> = { 1: 450, 6: 750 };
const OUT = join(process.cwd(), 'test-results', 'perf');
/** An LG webOS 5 TV: the build counts it as slow (lowEnd) and as a TV. */
const UA68 =
  'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/68.0.3440.106 Safari/537.36 WebAppManager';
/** A current webOS TV: not lowEnd, so it animates. */
const UA120 =
  'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.270 Safari/537.36 WebAppManager';
const MODERN = process.env.MONKTV_PERF_UA === 'modern';
const CARDS = process.env.MONKTV_PERF_LAYOUT === 'cards';
/** Home's first focus: Play, or in the Cards layout the first poster. */
const HOME_START = CARDS ? /^card-home-/ : /^home-play$/;
const THEME_SWITCH_MS: Record<number, number> = { 6: 500 };

test.use({ viewport: { width: 1920, height: 1080 }, userAgent: MODERN ? UA120 : UA68 });

declare global {
  interface Window {
    __perf: {
      owner: string | null;
      ringAt: number;
      presses: Press[];
      keys: number[];
      /** Image requests: when, the URL, and whether this page had asked for it before. */
      images: [number, string, boolean][];
      /** When each TMDB list request started (Home, Movies, Series rows). */
      lists: number[];
      /** When the first Home card showed. */
      cardAt: number;
      /** The most animations running at once since `animations` was reset. */
      animations: number;
      /** When a poster opened (Card's opened layer), and which. */
      opens: [number, string][];
      /** Each frame's length (ms) since `frames` was reset. */
      frames: number[];
    };
  }
}
interface Press {
  key: string;
  t0: number;
  from: string | null;
  to: string | null;
  moved: boolean;
  ms: number;
}

/** The focus ring (ui/press.tsx Ring): the view with test id "ring". */
const RING_SELECTOR = 'div[data-testid="ring"]';

/** In the page before the app: who draws the ring, each key's timing, image requests. */
function probe(): void {
  const w = window;
  w.__perf = {
    owner: null,
    ringAt: -1,
    presses: [],
    keys: [],
    images: [],
    lists: [],
    cardAt: -1,
    animations: 0,
    opens: [],
    frames: [],
  };
  let last = 0;
  const watch = (t: number): void => {
    const n = typeof document.getAnimations === 'function' ? document.getAnimations().length : 0;
    if (n > w.__perf.animations) w.__perf.animations = n;
    if (last) w.__perf.frames.push(t - last);
    last = t;
    requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
  const P = w.__perf;
  const realFetch = w.fetch.bind(w);
  w.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (/^https:\/\/api\.themoviedb\.org\/3\/(trending|movie\/[a-z_]+|tv\/[a-z_]+)\?/.test(url))
      P.lists.push(performance.now());
    return realFetch(input, init);
  };
  const card = (): void => {
    if (document.querySelector('[data-testid^="card-home-"]')) P.cardAt = performance.now();
    else requestAnimationFrame(card);
  };
  requestAnimationFrame(card);
  // The ring (ui/press.tsx Ring). Its owner: the nearest test id above it. RING_SELECTOR, written out: this function
  // runs in the page.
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
  const hasRing = (n: Node): boolean =>
    n.nodeType === 1 && ((n as Element).matches(RING) || !!(n as Element).querySelector(RING));
  const opened = (n: Node): void => {
    const id = n.nodeType === 1 ? (n as Element).getAttribute('data-testid') : null;
    if (id && id.indexOf('open-') === 0) P.opens.push([performance.now(), id]);
  };
  // Only a batch that adds or removes a ring can move it: the page is not searched on every mutation.
  new MutationObserver((ms) => {
    for (const m of ms) Array.prototype.forEach.call(m.addedNodes, opened);
    if (
      !ms.some(
        (m) => Array.prototype.some.call(m.addedNodes, hasRing) || Array.prototype.some.call(m.removedNodes, hasRing),
      )
    )
      return;
    const o = ownerNow();
    if (o === P.owner) return;
    P.owner = o;
    if (o && P.ringAt < 0) P.ringAt = performance.now();
  }).observe(document, { childList: true, subtree: true });
  window.addEventListener(
    'keydown',
    (e) => {
      const before = P.owner;
      const rec: Press = { key: e.key, t0: e.timeStamp, from: before, to: null, moved: false, ms: -1 };
      P.presses.push(rec);
      P.keys.push(performance.now());
      let frame = 0,
        seen = -1;
      const step = (): void => {
        frame++;
        if (P.presses[P.presses.length - 1] !== rec) return;
        if (seen < 0 && P.owner !== before) {
          seen = frame;
          rec.moved = true;
          rec.to = P.owner;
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
  const asked: Record<string, true> = {};
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries())
        if (/^https:\/\/(image\.tmdb\.org|images\.metahub\.space)\/|\/logos\//.test(e.name)) {
          P.images.push([e.startTime, e.name, !!asked[e.name]]);
          asked[e.name] = true;
        }
    }).observe({ entryTypes: ['resource'] });
  } catch (_e) {
    /* no resource timing */
  }
}

const q = (a: number[], f: number): number => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? +s[Math.min(s.length - 1, Math.ceil(f * s.length) - 1)]!.toFixed(1) : NaN;
};
const owner = (page: Page): Promise<string | null> => page.evaluate(() => window.__perf.owner);
const settle = (page: Page, ms: number): Promise<void> => page.waitForTimeout(ms);

/** The webOS remote's Back (key code 461). */
const back = (page: Page): Promise<void> =>
  page.evaluate(() => {
    for (const type of ['keydown', 'keyup']) {
      const e = new KeyboardEvent(type, { key: 'GoBack', bubbles: true, cancelable: true });
      Object.defineProperty(e, 'keyCode', { get: () => 461 });
      document.body.dispatchEvent(e);
    }
  });

async function waitOwner(page: Page, re: RegExp, timeout = 60_000): Promise<void> {
  await page.waitForFunction((src) => new RegExp(src).test(window.__perf.owner || ''), re.source, {
    timeout,
    polling: 50,
  });
}

/** One press, then wait until the ring moved (or `ms` passed). Presses are 150 ms apart at least, like a person's: slow
 *  devices drop presses closer than 100 ms (norigin's key throttle). */
async function step(page: Page, key: string, ms = 10_000): Promise<boolean> {
  await settle(page, 150);
  const before = await owner(page);
  await page.keyboard.press(key);
  return page
    .waitForFunction((b) => window.__perf.owner !== b, before, { timeout: ms, polling: 30 })
    .then(
      () => true,
      () => false,
    );
}

/** The rail, top to bottom (the Cards layout's bar, left to right). */
const SECTIONS = ['search', 'home', 'movies', 'series', 'tv', 'library', 'settings'];
async function openSection(page: Page, id: string): Promise<void> {
  for (let i = 0; i < 6 && !/^menu-/.test((await owner(page)) || ''); i++) {
    await back(page);
    await settle(page, 700);
  }
  const from = SECTIONS.indexOf(((await owner(page)) || 'menu-home').slice(5));
  const to = SECTIONS.indexOf(id);
  for (let i = 0; i < Math.abs(to - from); i++) {
    await step(page, to > from ? (CARDS ? 'ArrowRight' : 'ArrowDown') : CARDS ? 'ArrowLeft' : 'ArrowUp');
    await settle(page, 200);
  }
  expect(await owner(page)).toBe(`menu-${id}`);
  await page.keyboard.press('Enter');
}

interface Run {
  presses: number;
  moved: number;
  p50: number;
  p90: number;
  max: number;
  slowest: string[];
  nextKey: string;
  /** Frame lengths during the run (ms): p50, p90, and frames longer than 50 ms. */
  frames: { p50: number; p90: number; long: number };
}
/** 60 presses, each waited for and followed by `gap` ms (a user stepping through). `next` picks the key and bounces
 *  at an edge (a press that did not move). */
async function keyRun(
  page: Page,
  next: (i: number, prev: string | undefined, moved: boolean) => string,
  n = 60,
  gap = 250,
): Promise<Run> {
  await page.evaluate(() => {
    window.__perf.presses = [];
    window.__perf.frames = [];
  });
  let key: string | undefined,
    moved = true;
  for (let i = 0; i < n; i++) {
    key = next(i, key, moved);
    await page.keyboard.press(key);
    await page.waitForFunction(
      (k) => {
        const r = window.__perf.presses[k];
        return !!r && (r.ms >= 0 || performance.now() - r.t0 > 4000);
      },
      i,
      { timeout: 30_000, polling: 20 },
    );
    moved = await page.evaluate((k) => window.__perf.presses[k]!.moved, i);
    await settle(page, gap);
  }
  const all = await page.evaluate(() => window.__perf.presses);
  const frames = await page.evaluate(() => window.__perf.frames);
  const ms = all.filter((r) => r.moved && r.ms >= 0).map((r) => r.ms);
  const slowest = all
    .filter((r) => r.moved && r.ms >= 0)
    .sort((a, b) => b.ms - a.ms)
    .slice(0, 5)
    .map((r) => `${Math.round(r.ms)} ms ${r.key.replace('Arrow', '')} ${r.from} → ${r.to}`);
  return {
    presses: n,
    moved: ms.length,
    p50: q(ms, 0.5),
    p90: q(ms, 0.9),
    max: q(ms, 1),
    slowest,
    nextKey: next(n, key, moved),
    frames: { p50: q(frames, 0.5), p90: q(frames, 0.9), long: frames.filter((f) => f > 50).length },
  };
}
const bounce =
  (a: string, b: string) =>
  (_i: number, prev: string | undefined, moved: boolean): string =>
    !prev ? a : moved ? prev : prev === a ? b : a;

interface Held {
  keys: number;
  maxGapMs: number;
  early: number;
  /** Early requests for art this page had shown before: a cache hit on a device (see `held`). */
  seen: number;
  after: number;
  earlyAt: string[];
  /** Posters that opened within 120 ms of a key. */
  openedEarly: number;
}
/** A key held at 20 Hz like a remote: repeats leave on a 20 Hz clock whatever the page is doing (a busy page finds them
 *  queued), then one keyup and 1.5 s of rest. `early`: image requests that started before 120 ms passed since the last
 *  key the page handled, for art this page had never asked for; `seen`: early ones for art it had shown before, which
 *  the app shows at once on purpose (ui/Image.tsx: art that was seen passes by, as ARVIO's rows). On a device that is
 *  the memory or HTTP cache (TMDB's art is cached for a year), but here Playwright's routes turn the HTTP cache off, so
 *  the browser asks again; `after`: those that started later. `maxGapMs`: the longest wait between two handled keys (on a
 *  busy host the driver's clock can stall: images after such a pause are the app resting, as it should, not early). */
async function held(page: Page, key: string, n = 20): Promise<Held> {
  await settle(page, 1500);
  const from = await owner(page);
  await page.evaluate(() => {
    window.__perf.keys = [];
    window.__perf.images = [];
    window.__perf.opens = [];
  });
  const sent: Promise<void>[] = [];
  for (let i = 0; i < n; i++) {
    sent.push(page.keyboard.down(key));
    await settle(page, 50);
  }
  await Promise.all(sent);
  await page.keyboard.up(key);
  await settle(page, 1500);
  const r = await page.evaluate(() => ({
    keys: window.__perf.keys,
    images: window.__perf.images,
    opens: window.__perf.opens,
  }));
  /** How long after the last key the page handled before `t` (Infinity before the first key). */
  const since = (t: number): number => t - Math.max(...r.keys.filter((k) => k <= t));
  const all = r.images.filter(([t]) => since(t) < 120);
  const early = all.filter(([, , seen]) => !seen);
  // Each early request: how long after the key before it, and what.
  const earlyAt = early.map(([t, url]) => `${Math.round(since(t))} ms ${url.slice(-40)}`);
  const maxGapMs = Math.round(Math.max(0, ...r.keys.slice(1).map((k, i) => k - r.keys[i]!)));
  expect(await owner(page), `${key} held: the ring moved`).not.toBe(from);
  const openedEarly = r.opens.filter(([t]) => since(t) < 120).length;
  return {
    keys: r.keys.length,
    maxGapMs,
    early: early.length,
    seen: all.length - early.length,
    after: r.images.length - all.length,
    earlyAt,
    openedEarly,
  };
}

/** The page's DOM and, after a full garbage collection, its JS heap (MB). */
const counts = async (page: Page) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('HeapProfiler.collectGarbage');
  const { usedSize } = await cdp.send('Runtime.getHeapUsage');
  await cdp.detach();
  return { ...(await dom(page)), heapMb: +(usedSize / 1048576).toFixed(1) };
};
const dom = (page: Page) =>
  page.evaluate(() => ({
    nodes: document.getElementsByTagName('*').length,
    cards: document.querySelectorAll('[data-testid^="card-"]').length,
    gridCells: document.querySelectorAll('[data-testid^="browse-cell-"]').length,
    liveCells: document.querySelectorAll('[data-testid^="live-ch-"]').length,
    imgs: document.querySelectorAll('img').length,
  }));

/** Settings › Appearance › Mode by keys (Light, then Dark): ms from OK until the page is in that mode and the ring is
 *  drawn again on its option (the themed screens remount once), and the line it is on. */
async function themeSwitch(page: Page): Promise<ThemeSwitch[]> {
  await openSection(page, 'settings');
  await waitOwner(page, /^settings-tab-/, 60_000);
  await settle(page, 600);
  // Sources, Home, Playback, Languages, Appearance. A busy host can drop a key (norigin's throttle): pressed until there.
  for (let i = 0; i < 8 && (await owner(page)) !== 'settings-tab-appearance'; i++) await step(page, 'ArrowDown');
  expect(await owner(page)).toBe('settings-tab-appearance');
  // The pane follows the tab after the rail rest (200 ms).
  await settle(page, 600);
  await step(page, 'ArrowRight');
  await waitOwner(page, /^settings-theme-warm$/);
  // Down to the mode (Auto, Day, Night side by side), then to Day. Down lands on the chosen mode, Night from the second
  // rate on: Left from there (Right past the row's end goes up to the grounds).
  await step(page, 'ArrowDown');
  await waitOwner(page, /^settings-mode-/);
  for (let i = 0; i < 6 && (await owner(page)) !== 'settings-mode-light'; i++)
    await step(page, (await owner(page)) === 'settings-mode-dark' ? 'ArrowLeft' : 'ArrowRight');
  const out: ThemeSwitch[] = [];
  for (const [line, bg] of [
    ['settings-mode-light', 'rgb(242, 235, 221)'],
    ['settings-mode-dark', 'rgb(15, 13, 11)'],
  ] as const) {
    if (line === 'settings-mode-dark') while ((await owner(page)) !== line && (await step(page, 'ArrowRight')));
    // A slow TV drops a key within 100 ms of the last one (norigin's throttle): OK comes after a rest.
    await settle(page, 800);
    expect(await owner(page)).toBe(line);
    // Armed before the key: the key's time and the ring as drawn before it. Done once the page is in the theme and a
    // ring is drawn by the remounted screen (a new node).
    await page.evaluate((ring) => {
      const w = window as unknown as { __theme: { t0: number; at: number; old: Element | null } };
      w.__theme = { t0: -1, at: performance.now(), old: document.querySelector(ring) };
      window.addEventListener('keydown', (e) => (w.__theme.t0 = e.timeStamp), { capture: true, once: true });
    }, RING_SELECTOR);
    await page.keyboard.press('Enter');
    const r = await page.evaluate(
      ([color, ring]) =>
        new Promise<{ ms: number; ring: string | null }>((ok, fail) => {
          const th = (window as unknown as { __theme: { t0: number; at: number; old: Element | null } }).__theme;
          const tick = (): void => {
            const bgNow = getComputedStyle(document.documentElement).backgroundColor;
            const node = document.querySelector(ring);
            if (th.t0 >= 0 && bgNow === color && node && node !== th.old)
              ok({ ms: performance.now() - th.t0, ring: window.__perf.owner });
            else if (performance.now() - th.at > 10_000)
              fail(new Error(`theme switch: the page is ${bgNow}, the ring on ${window.__perf.owner}`));
            else requestAnimationFrame(tick);
          };
          tick();
        }),
      [bg, RING_SELECTOR] as const,
    );
    out.push({ ms: Math.round(r.ms), line, ring: r.ring });
  }
  return out;
}
interface ThemeSwitch {
  ms: number;
  /** The line OK was pressed on, and where the ring came back. */
  line: string;
  ring: string | null;
}

interface RateResult {
  /** The host's 1-minute load average when this rate ended, and its cores: timings from a busy host are not the app's. */
  host: { load: number; cores: number };
  warm: { ringMs: number; cardMs: number; downToCardMs: number; apiBeforeCard: number };
  runs: Record<string, Run>;
  held: Record<string, Held>;
  cells: Record<string, Awaited<ReturnType<typeof counts>>>;
  /** Dark → Light, Light → Dark. */
  theme: ThemeSwitch[];
  themeError?: string;
  /** The most animations at once during a held key on Home. */
  animations: number;
}

async function measure(page: Page, cdp: CDPSession, rate: number): Promise<Omit<RateResult, 'host'>> {
  const r: Omit<RateResult, 'host'> = {
    warm: { ringMs: -1, cardMs: -1, downToCardMs: -1, apiBeforeCard: -1 },
    runs: {},
    held: {},
    cells: {},
    theme: [],
    animations: -1,
  };
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  // ── Warm start: the source is synced, the build is cached ──
  await page.reload();
  await waitOwner(page, HOME_START, 180_000);
  await page.waitForFunction(() => !!document.querySelector('[data-testid^="card-home-"]'), undefined, {
    timeout: 180_000,
    polling: 50,
  });
  const warm = await page.evaluate(() => ({
    ring: window.__perf.ringAt,
    card: window.__perf.cardAt,
    lists: window.__perf.lists,
  }));
  r.warm.ringMs = Math.round(warm.ring);
  r.warm.cardMs = Math.round(Math.max(warm.ring, warm.card));
  // The catalog keeps the first pages on the device: no list request before the first card.
  r.warm.apiBeforeCard = warm.lists.filter((t) => t <= warm.card).length;
  await settle(page, 1500);
  await page.evaluate(() => {
    window.__perf.presses = [];
  });
  await page.keyboard.press('ArrowDown');
  await page.waitForFunction(() => (window.__perf.presses[0]?.ms ?? -1) >= 0, undefined, {
    timeout: 30_000,
    polling: 20,
  });
  r.warm.downToCardMs = Math.round(await page.evaluate(() => window.__perf.presses[0]!.ms));
  expect(await owner(page)).toMatch(/^card-home-/);
  // A TV draws the focused row's heading in the text colour and the others in text2 (Warm by night: Paper, Ash).
  const focusedRow = (await owner(page))!.replace(/^card-home-(.+)-\d+$/, 'row-$1');
  const headings = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid^="row-"]'), (row) => [
      row.getAttribute('data-testid')!,
      getComputedStyle(row.querySelector('[role="heading"]')!).color,
    ]),
  );
  expect(headings.length).toBeGreaterThan(1);
  for (const [row, c] of headings)
    expect(c, `${row} heading`).toBe(row === focusedRow ? 'rgb(242, 235, 221)' : 'rgb(163, 154, 142)');

  // ── Home: Down through the rows, then Right along one ──
  await settle(page, 1000);
  r.runs.homeDown = await keyRun(page, bounce('ArrowDown', 'ArrowUp'));
  r.cells.homeDown = await counts(page);
  r.held.homeDown = await held(page, r.runs.homeDown.nextKey, 12);
  await page.screenshot({ path: join(OUT, `home-down-${rate}x.png`) });
  // The trending row: long enough to go Right 60 times.
  // The bounce may end on the billboard's Play, above the rows: Down from there, Up from a row below.
  while (!/^card-home-trending-/.test((await owner(page)) || ''))
    if (!(await step(page, (await owner(page)) === 'home-play' ? 'ArrowDown' : 'ArrowUp'))) break;
  expect(await owner(page)).toMatch(/^card-home-trending-/);
  await settle(page, 800);
  r.runs.homeRight = await keyRun(page, bounce('ArrowRight', 'ArrowLeft'));
  r.cells.homeRight = await counts(page);
  await page.evaluate(() => {
    window.__perf.animations = 0;
  });
  r.held.homeRight = await held(page, r.runs.homeRight.nextKey);
  r.animations = await page.evaluate(() => window.__perf.animations);
  // At rest the focused poster is open: the wide card with its backdrop and synopsis.
  const rested = (await owner(page))!.replace(/^card-/, 'open-');
  await expect(page.getByTestId(rested)).toHaveCount(1);
  await expect(page.locator('[data-testid^="open-"]')).toHaveCount(1);
  await page.screenshot({ path: join(OUT, `home-${rate}x.png`) });

  // ── Movies: its grid (Up to the chips, Left to Genre, Right to Sort, OK, OK on Popular: the page is the grid; the
  //    remote's Back closes the dialog (webOS has no Escape), on Sort; Down) ──
  await openSection(page, 'movies');
  await waitOwner(page, /^browse-play$/, 120_000);
  await step(page, 'ArrowUp');
  while ((await owner(page)) !== 'browse-f-genre') if (!(await step(page, 'ArrowLeft', 2000))) break;
  for (const key of ['ArrowRight', 'Enter']) await step(page, key);
  expect(await owner(page)).toBe('browse-sort-popular');
  await step(page, 'Enter', 2000);
  await back(page);
  await waitOwner(page, /^browse-f-sort$/);
  await step(page, 'ArrowDown');
  await waitOwner(page, /^browse-cell-\d+$/, 120_000);
  await settle(page, 1500);
  let gd = 'ArrowDown';
  r.runs.grid = await keyRun(page, (i, prev, moved) => {
    if (prev === gd && !moved) gd = gd === 'ArrowDown' ? 'ArrowUp' : 'ArrowDown';
    return i % 4 === 1 ? 'ArrowRight' : i % 4 === 3 ? 'ArrowLeft' : gd;
  });
  r.cells.grid = await counts(page);
  r.held.grid = await held(page, gd);
  await page.screenshot({ path: join(OUT, `grid-${rate}x.png`) });

  // ── TV: the channel column ──
  await openSection(page, 'tv');
  // TV opens on the drawer, or on the guide's rows when it has a channel to show; the channel column is right of the
  // drawer and left of the programmes. The rows come once the channels are read.
  await waitOwner(page, /^(live-rail-|tv-ch-|tv-epg-|tv-cell-)/, 120_000);
  await settle(page, 1500);
  for (let i = 0; i < 6 && !/^tv-ch-/.test((await owner(page)) || ''); i++)
    await step(page, /^live-rail-/.test((await owner(page)) || '') ? 'ArrowRight' : 'ArrowLeft');
  await waitOwner(page, /^tv-ch-/, 120_000);
  await settle(page, 1500);
  r.runs.live = await keyRun(page, bounce('ArrowDown', 'ArrowUp'));
  r.cells.live = await counts(page);
  r.held.live = await held(page, r.runs.live.nextKey, 30);
  await page.screenshot({ path: join(OUT, `live-${rate}x.png`) });
  // A switch that fails (a key the throttled page dropped) fails the test but keeps this rate's other results.
  r.theme = await themeSwitch(page).catch((e: Error) => {
    r.themeError = e.message.split('\n')[0];
    return [];
  });
  await openSection(page, 'home');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  return r;
}

function table(all: Record<number, RateResult>): string {
  const lines = [
    'rate  run        p50     p90     max   moved | frames p50 p90 >50ms | held: keys early seen after | cards grid live nodes imgs heap MB',
  ];
  for (const [rate, r] of Object.entries(all)) {
    for (const k of Object.keys(r.runs)) {
      const x = r.runs[k]!,
        h = r.held[k],
        c = r.cells[k]!;
      lines.push(
        `${rate.padStart(3)}x  ${k.padEnd(9)} ${String(x.p50).padStart(6)} ${String(x.p90).padStart(7)} ${String(x.max).padStart(7)} ${String(x.moved).padStart(5)}  | ` +
          `${String(x.frames.p50).padStart(10)} ${String(x.frames.p90).padStart(4)} ${String(x.frames.long).padStart(5)} | ` +
          `${h ? `${String(h.keys).padStart(4)} ${String(h.early).padStart(5)} ${String(h.seen).padStart(4)} ${String(h.after).padStart(5)}` : '                     '} | ` +
          `${String(c.cards).padStart(5)} ${String(c.gridCells).padStart(4)} ${String(c.liveCells).padStart(4)} ${String(c.nodes).padStart(5)} ${String(c.imgs).padStart(4)} ${String(c.heapMb).padStart(7)}`,
      );
    }
    lines.push(
      `${rate.padStart(3)}x  theme: ${r.theme.map((x) => `${x.ms} ms (OK on ${x.line.slice(9)}, ring back on ${(x.ring || '-').slice(9)})`).join(', ')}; animations during a held key ${r.animations}`,
      `${rate.padStart(3)}x  warm: first ring ${r.warm.ringMs} ms, first card ${r.warm.cardMs} ms (${r.warm.apiBeforeCard} list requests before it), Down to a focused card ${r.warm.downToCardMs} ms`,
      `${rate.padStart(3)}x  host load ${r.host.load.toFixed(1)} on ${r.host.cores} cores`,
    );
  }
  return lines.join('\n');
}

test('slow-TV scrolling', async ({ page }) => {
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
  if (CARDS) {
    await saveSettings(page, { layout: 'cards' });
    await page.reload();
    await waitOwner(page, HOME_START, 60_000);
  }
  // The mock is shared with the other perf files (Live plays in its Guide band): count from here.
  await resetStats();
  const cdp = await page.context().newCDPSession(page);
  const all: Record<number, RateResult> = {};
  for (const rate of RATES) {
    all[rate] = { ...(await measure(page, cdp, rate)), host: { load: loadavg()[0]!, cores: cpus().length } };
    writeFileSync(
      join(OUT, `results${MODERN ? '-modern' : ''}${CARDS ? '-cards' : ''}.json`),
      JSON.stringify(all, null, 1),
    );
  }
  console.log(`\n${table(all)}\n`);
  // Scrolling never opens a stream (no preload, no probe).
  expect((await stats()).streamOpens).toBe(0);
  for (const rate of RATES) {
    const r = all[rate]!;
    expect(r.warm.apiBeforeCard, `${rate}x warm start: list requests before the first card`).toBe(0);
    // A slow TV animates nothing (lowEnd): the DOM is today's.
    if (!MODERN) expect(r.animations, `${rate}x: animations on a slow TV`).toBe(0);
    // The ring comes back on the line OK was pressed on (Settings saves it before the theme remounts the screen).
    expect.soft(r.themeError, `${rate}x theme switch`).toBeUndefined();
    for (const t of r.theme) expect.soft(t.ring, `${rate}x theme switch: the ring`).toBe(t.line);
    const themeMs = THEME_SWITCH_MS[rate];
    if (themeMs) for (const t of r.theme) expect.soft(t.ms, `${rate}x theme switch`).toBeLessThanOrEqual(themeMs);
    const card = WARM_CARD[rate];
    if (card) expect.soft(r.warm.cardMs, `${rate}x warm start: first card`).toBeLessThanOrEqual(card);
    for (const [k, h] of Object.entries(r.held)) {
      expect.soft(h.early, `${rate}x ${k}: images while the key is held`).toBe(0);
      expect.soft(h.openedEarly, `${rate}x ${k}: posters opened while the key is held`).toBe(0);
    }
    const budget = BUDGET[rate];
    if (budget)
      for (const [k, x] of Object.entries(r.runs))
        expect.soft(x.p90, `${rate}x ${k}: p90 key → second frame`).toBeLessThanOrEqual(budget);
  }
});
