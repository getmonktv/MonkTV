// Perf harness (DESIGN §6): Chromium only (CDP), muted, user-scale synthetic catalog (9,086 / 30,809 / 7,463) served by
// the mock with brotli. Every §6 row at CPU throttling 1x and 6x, plus 15x and 20x reports. 1x budgets fail the run (a
// row that could not be measured is null and fails too); 6x/15x/20x are reported and compared (±20 %) with the previous
// test-results/perf.json. Writes test-results/perf.json.
//   rate      : Emulation.setCPUThrottlingRate on the page target (the data worker is not throttled by CDP: worker-side
//               numbers at 6x+ are therefore optimistic, noted in the report)
//   marks     : performance.mark names from AppServices.marks (§5.18)
//   key→2×rAF : keydown (capture) → second requestAnimationFrame, 60 presses, p90. Every press must move the focused cell
//               (`data-focus="1"`, rendered with the cell's focus style); the value is the time to the frame after the one
//               that first shows the move, which equals 2×rAF when the move renders in the first frame
//   focus     : screens are entered with the D-pad from the section menu, like a remote; focus is read from norigin
//               (`__monktv.focus.current()`) and from the cells' `data-focus`, never from document.activeElement (norigin
//               does not move DOM focus) nor from norigin's own `data-focused`, which is set before React renders
//   images    : provider art in the synthetic catalog points at image.tmdb.org; every perf page routes that host to a
//               1×1 PNG, so no external request leaves the machine
import { chromium, expect, test, type BrowserContext, type CDPSession, type Page } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addViaOnboarding, env, fileUrl, finishOnboarding, getPhp, markCount, openApp, waitIdle, waitLiveRows, webUrl } from './helpers';

const WS = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const OUT = resolve(WS, 'test-results/perf.json');
const RATES = (process.env.MONKTV_PERF_RATES ?? '1,6,15,20').split(',').map(Number);
/** Focus rest before a rail entry applies (features/catalog/catalog.tsx and screens/live/store.ts RAIL_REST_MS). */
const RAIL_REST_MS = 200;
/** Non-TV search debounce (screens/search/model.ts DEBOUNCE_MS); the §6 search row excludes it. */
const SEARCH_DEBOUNCE_WEB_MS = 60;
/** Pause between D-pad presses while navigating (not measured). */
const STEP_MS = 250;
/** An isolated zap: CH± more than 4.5 s after the last open, past the controller's 4 s burst window (§5.11), so it tunes
 *  at once. A surf zap comes inside that window and more than 1.5 s after the last press: it waits 500 ms by design. */
const ZAP_ISOLATED_MS = 4600, ZAP_SURF_MS = 2000, ZAP_BURST_WINDOW_MS = 4000;
/** Presses of Left before the Guide must have moved its window (it can open on the programme on air). */
const GUIDE_LEFT_MAX = 12;
const SECTIONS = ['home', 'live', 'guide', 'movies', 'series', 'search', 'settings'];
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** Budgets per §6: [1x, 6x]; undefined = report only. Every key with a 1x budget must be a number at 1x. */
const BUDGET: Record<string, [number | undefined, number | undefined]> = {
  warmStartFirstFocusMs: [800, 2000],
  probedToLiveReadyMs: [1500, 4000],
  liveReadyToAllReadyMs: [1500, 8000],
  ingestLongTasksOver50: [0, undefined],
  epgIngestMs: [500, 3000],
  keyTo2rafP90List9kMs: [50, 100],
  keyTo2rafP90Grid31kMs: [50, 100],
  categoryPaintedLiveMs: [100, 250],
  categoryPaintedVodMs: [100, 250],
  zapToLoadMs: [50, 150],
  zapToFirstFrameMs: [1500, undefined],
  backToFocusedMs: [150, 400],
  epgWindowShiftMs: [60, 150],
  searchResultsMs: [30, 100],
  uiHeapMB: [40, undefined],
  workerHeapPeakMB: [64, undefined],
  workerHeapMB: [24, undefined],
  mountedCellsLive: [80, 80],
  mountedCellsGrid: [80, 80],
  mountedPosters: [60, 60],
};

type Row = Record<string, number | null | string | boolean | Record<string, unknown> | unknown[]>;
type Results = {
  generatedAt: string; rates: Record<string, Row>; heldKey4x?: Row; huge?: Row; bigJson?: Row; listProbe?: Row; tvLowImages?: Row;
  alerts: string[]; failures: string[];
};
// Playwright restarts the worker after a failed test, so results of this run are kept in a partial file keyed by the run id
// (set once in global-setup) and merged; `previous` is the perf.json found when the run started.
const PARTIAL = resolve(WS, 'test-results/perf.partial.json');
const RUN = process.env.MONKTV_E2E_RUN ?? 'local';
const readJson = <T,>(f: string): T | undefined => { try { return JSON.parse(readFileSync(f, 'utf8')) as T; } catch { return undefined; } };
const partial = readJson<{ run: string; results: Results; previous?: Results }>(PARTIAL);
const sameRun = partial?.run === RUN;
const results: Results = sameRun ? partial!.results : { generatedAt: new Date().toISOString(), rates: {}, alerts: [], failures: [] };
const previous: Results | undefined = sameRun ? partial!.previous : readJson<Results>(OUT);
function savePartial(): void {
  if (!existsSync(dirname(PARTIAL))) mkdirSync(dirname(PARTIAL), { recursive: true });
  writeFileSync(PARTIAL, JSON.stringify({ run: RUN, results, previous }));
}
test.afterEach(() => savePartial());

const p90 = (a: number[]): number => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.ceil(0.9 * s.length) - 1)]! : NaN; };
const median = (a: number[]): number => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)]! : NaN; };
const r1 = (n: number | null | undefined): number | null => (n === null || n === undefined || Number.isNaN(n) ? null : Math.round(n * 10) / 10);
const maxOrNull = (a: number[]): number | null => (a.length ? Math.max(...a) : null);

/**
 * In-page probes, installed before any app script: long tasks; per key press the 2×rAF time (`__kp`) and the time to the
 * frame after the first one that shows a different `[data-focus="1"]` cell (`__kf`, -1 when focus did not move within
 * 240 frames); the warm-start "first focused live row painted" time (`__wf`); video loadstart → first frame (`__vf`) and
 * `playing` times (`__vp`) of every <video>.
 */
async function instrument(page: Page): Promise<void> {
  await page.route(/^https:\/\/image\.tmdb\.org\//, (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 }));
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    const lt: { start: number; dur: number }[] = []; w.__lt = lt;
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) lt.push({ start: e.startTime, dur: e.duration }); }).observe({ type: 'longtask', buffered: true }); } catch { /* no longtask */ }
    const kp: number[] = [], kf: number[] = [], kd: number[] = [];
    w.__kp = kp; w.__kf = kf; w.__kd = kd; w.__kfOn = true;
    const focused = (): string | null => { const e = document.querySelector('[data-focus="1"]'); return e ? e.getAttribute('data-testid') : null; };
    document.addEventListener('keydown', () => {
      const t0 = performance.now(); kd.push(t0);
      const track = w.__kfOn === true;
      const before = track ? focused() : null;
      let frame = 0, seenAt = 0, done = !track;
      const step = (): void => {
        frame++;
        const now = performance.now();
        if (frame === 2) kp.push(now - t0);
        if (!done) {
          if (!seenAt) { const a = focused(); if (a !== null && a !== before) seenAt = frame; }
          if (seenAt && frame === seenAt + 1) { kf.push(now - t0); done = true; } else if (!seenAt && frame >= 240) { kf.push(-1); done = true; }
        }
        if (frame < 2 || !done) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }, true);
    // Warm start: first painted frame with a focused live row (the frame after the one where it first exists).
    let wfSeen = false;
    const wf = (): void => {
      if (wfSeen) { w.__wf = performance.now(); return; }
      if (document.querySelector('[data-testid^="live-row-"][data-focus="1"]')) wfSeen = true;
      if (performance.now() < 60_000) requestAnimationFrame(wf);
    };
    requestAnimationFrame(wf);
    // Video: loadstart → first frame (requestVideoFrameCallback), and every `playing` (capture: media events do not bubble).
    const vf: { t: number; at: number }[] = [], vp: number[] = [];
    w.__vf = vf; w.__vp = vp;
    document.addEventListener('loadstart', (e) => {
      const v = e.target as HTMLVideoElement & { requestVideoFrameCallback?(cb: (now: number) => void): number };
      if (!(v instanceof HTMLVideoElement)) return;
      const t = performance.now();
      if (typeof v.requestVideoFrameCallback === 'function') v.requestVideoFrameCallback((now) => vf.push({ t, at: now }));
    }, true);
    document.addEventListener('playing', () => vp.push(performance.now()), true);
  });
}

async function cdpRate(page: Page, rate: number): Promise<CDPSession> {
  const s = await page.context().newCDPSession(page);
  await s.send('Emulation.setCPUThrottlingRate', { rate });
  return s;
}

async function uiHeapMB(s: CDPSession): Promise<number> {
  await s.send('HeapProfiler.enable');
  await s.send('HeapProfiler.collectGarbage');
  const h = await s.send('Runtime.getHeapUsage') as { usedSize: number };
  return h.usedSize / 1048576;
}

/** A CDP session on the data worker's own target (Target.attachToTarget, non-flat session + sendMessageToTarget). */
interface WorkerCdp { heapMB(gc: boolean): Promise<number>; detach(): Promise<void> }
async function attachWorker(s: CDPSession, timeoutMs = 30_000): Promise<WorkerCdp | null> {
  const until = Date.now() + timeoutMs;
  let w: { targetId: string } | undefined;
  while (!w && Date.now() < until) {
    const { targetInfos } = await s.send('Target.getTargets') as { targetInfos: { targetId: string; type: string; url: string }[] };
    w = targetInfos.find((t) => t.type === 'worker' && /data-worker\.js/.test(t.url));
    if (!w) await new Promise((r) => setTimeout(r, 100));
  }
  if (!w) return null;
  const { sessionId } = await s.send('Target.attachToTarget', { targetId: w.targetId, flatten: false }) as { sessionId: string };
  let id = 0;
  const call = (method: string, params: object = {}): Promise<Record<string, unknown>> => new Promise((ok, ko) => {
    const my = ++id;
    const timer = setTimeout(() => { s.off('Target.receivedMessageFromTarget', on); ko(new Error(`worker CDP ${method}: timeout`)); }, 10_000);
    const on = (ev: { sessionId: string; message: string }): void => {
      if (ev.sessionId !== sessionId) return;
      const m = JSON.parse(ev.message) as { id?: number; result?: Record<string, unknown>; error?: unknown };
      if (m.id !== my) return;
      clearTimeout(timer);
      s.off('Target.receivedMessageFromTarget', on);
      if (m.error) ko(new Error(JSON.stringify(m.error))); else ok(m.result ?? {});
    };
    s.on('Target.receivedMessageFromTarget', on);
    void s.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id: my, method, params }) }).catch(ko);
  });
  await call('HeapProfiler.enable').catch(() => ({}));
  return {
    async heapMB(gc) {
      if (gc) await call('HeapProfiler.collectGarbage').catch(() => ({}));
      const h = await call('Runtime.getHeapUsage') as { usedSize: number };
      return h.usedSize / 1048576;
    },
    detach: () => s.send('Target.detachFromTarget', { sessionId }).then(() => undefined, () => undefined),
  };
}

/** Samples the worker heap (no forced GC) every `everyMs` until stopped; returns the peak. */
function sampleWorkerHeap(wk: WorkerCdp | null, everyMs = 100): { stop(): Promise<number | null> } {
  let peak: number | null = null, on = true;
  const loop = (async () => {
    while (on && wk) {
      try { const v = await wk.heapMB(false); peak = peak === null ? v : Math.max(peak, v); } catch { /* target busy or gone */ }
      await new Promise((r) => setTimeout(r, everyMs));
    }
  })();
  return { async stop() { on = false; await loop; return peak; } };
}

const markTime = (page: Page, n: string, which: 'first' | 'last' = 'last'): Promise<number | null> =>
  page.evaluate(([name, w]) => { const e = performance.getEntriesByName(name!); if (!e.length) return null; return (w === 'first' ? e[0]! : e[e.length - 1]!).startTime; }, [n, which] as const);
const kdLast = (page: Page): Promise<number> => page.evaluate(() => { const a = (window as unknown as { __kd: number[] }).__kd; return a[a.length - 1] ?? NaN; });
const focusKey = (page: Page): Promise<string> => page.evaluate(() => window.__monktv!.focus.current() ?? '');
const focusedCell = (page: Page, prefix: string): Promise<string | null> =>
  page.evaluate((p) => document.querySelector(`[data-testid^="${p}"][data-focus="1"]`)?.getAttribute('data-testid') ?? null, prefix);
const countSel = (page: Page, sel: string): Promise<number> => page.locator(sel).count();

/**
 * Presses `k` until norigin's focus key matches `re` (checked before every press, at most `max` presses). After a press it
 * waits for the focus key to change (up to 3 s) and then `settleMs`, so a slow, throttled page is never overshot.
 */
async function pressUntil(page: Page, k: string, re: RegExp, max: number, settleMs = STEP_MS): Promise<boolean> {
  for (let i = 0; i <= max; i++) {
    const cur = await focusKey(page);
    if (re.test(cur)) return true;
    if (i === max) break;
    await page.keyboard.press(k);
    await page.waitForFunction((c) => window.__monktv!.focus.current() !== c, cur, { timeout: 3000 }).catch(() => undefined);
    await page.waitForTimeout(settleMs);
  }
  return false;
}

/** D-pad: Back up to the section menu, Left/Right to `nav-<id>`, OK; the screen must show. */
async function openSectionByDpad(page: Page, id: string): Promise<boolean> {
  if (!(await pressUntil(page, 'Escape', /^nav-/, 4))) return false;
  const cur = (await focusKey(page)).slice(4);
  const d = SECTIONS.indexOf(id) - SECTIONS.indexOf(cur);
  if (d !== 0 && !(await pressUntil(page, d > 0 ? 'ArrowRight' : 'ArrowLeft', new RegExp(`^nav-${id}$`), Math.abs(d) + 1))) return false;
  await page.keyboard.press('Enter');
  return page.getByTestId(`screen-${id}`).waitFor({ timeout: 60_000 }).then(() => true, () => false);
}

/** Movies: from the section menu down into the grid (norigin key `movie-<pos>` and a `data-focus` poster). */
async function enterGrid(page: Page): Promise<boolean> {
  await expect(page.locator('[data-testid^="poster-"]').first()).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(500);
  if (!(await pressUntil(page, 'ArrowDown', /^movie-\d+$/, 4))) return false;
  return page.waitForFunction(() => !!document.querySelector('[data-testid^="poster-"][data-focus="1"]'), undefined, { timeout: 10_000 }).then(() => true, () => false);
}

interface KeyRun { p90: number | null; raw2rafP90: number | null; moved: number; presses: number }
/**
 * Presses `keys` in turn (`n` presses) and returns the key→paint p90 of those presses; null unless every press moved the
 * focused cell (`[data-focus="1"]`).
 */
async function keyRun(page: Page, keys: string[], n = 60): Promise<KeyRun> {
  await page.evaluate(() => { const w = window as unknown as { __kp: number[]; __kf: number[] }; w.__kp.length = 0; w.__kf.length = 0; });
  for (let i = 0; i < n; i++) {
    await page.keyboard.press(keys[i % keys.length]!);
    await page.waitForFunction((c) => (window as unknown as { __kf: number[] }).__kf.length >= c, i + 1, { timeout: 30_000 });
  }
  const { kp, kf } = await page.evaluate(() => { const w = window as unknown as { __kp: number[]; __kf: number[] }; return { kp: w.__kp.slice(), kf: w.__kf.slice() }; });
  const moved = kf.filter((x) => x >= 0).length;
  return { p90: moved === n ? r1(p90(kf)) : null, raw2rafP90: r1(p90(kp)), moved, presses: n };
}

/** Rail focus rest → `nav:category-painted`, minus the 200 ms rest, once per key in `keys`. */
async function railSwaps(page: Page, keys: string[], after?: () => Promise<string>): Promise<{ ms: number; to: string }[]> {
  const out: { ms: number; to: string }[] = [];
  for (const k of keys) {
    const c0 = await markCount(page, 'nav:category-painted');
    await page.keyboard.press(k);
    const t0 = await kdLast(page);
    const ok = await page.waitForFunction((c) => performance.getEntriesByName('nav:category-painted').length > c, c0, { timeout: 20_000 }).then(() => true, () => false);
    if (ok) out.push({ ms: ((await markTime(page, 'nav:category-painted')) ?? NaN) - t0 - RAIL_REST_MS, to: after ? await after() : '' });
    await page.waitForTimeout(500);
  }
  return out;
}

async function newPerfContext(browser: import('@playwright/test').Browser): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  await instrument(page);
  return { ctx, page };
}

/** Cold start at user scale through the real onboarding, then sync idle. */
async function coldStart(page: Page, url = webUrl()): Promise<void> {
  await openApp(page, url);
  const outcome = await addViaOnboarding(page, getPhp(env.mock(), 'scale=user'));
  expect(outcome).toBe('outcome-upgraded');
  await finishOnboarding(page);
  await waitLiveRows(page, 300_000);
  await page.waitForFunction(() => performance.getEntriesByName('catalog:all-ready').length > 0, undefined, { timeout: 600_000 });
  await waitIdle(page, 600_000);
}

/** Reload (snapshot in IDB) → first focused live row painted; returns [DOM-measured ms, app mark ms, rows at the mark]. */
async function warmStart(page: Page, url?: string): Promise<{ dom: number | null; mark: number | null }> {
  if (url) await page.goto(url); else await page.reload();
  await page.waitForFunction(() => typeof (window as unknown as { __wf?: number }).__wf === 'number', undefined, { timeout: 120_000 });
  await page.waitForFunction(() => performance.getEntriesByName('app:first-focus').length > 0, undefined, { timeout: 120_000 }).catch(() => undefined);
  const dom = await page.evaluate(() => (window as unknown as { __wf: number }).__wf);
  const mark = await markTime(page, 'app:first-focus', 'first');
  await waitLiveRows(page, 120_000);
  return { dom: r1(dom), mark: r1(mark) };
}

/** The Live list after a warm start: key p90 over 60 presses with the focus check. */
async function measureLiveList(page: Page, row: Row, prefix = ''): Promise<void> {
  await page.waitForTimeout(800);
  const inList = await pressUntil(page, 'ArrowRight', /^live-ch-\d+$/, 2);
  row[`${prefix}listFocused`] = inList && !!(await focusedCell(page, 'live-row-'));
  const k = await keyRun(page, ['ArrowDown'], 60);
  row[`${prefix}keyTo2rafP90List9kMs`] = row[`${prefix}listFocused`] ? k.p90 : null;
  row[`${prefix}list9kKeys`] = { moved: k.moved, presses: k.presses, raw2rafP90Ms: k.raw2rafP90 };
  row[`${prefix}mountedCellsLive`] = await countSel(page, '[data-testid^="live-row-"]');
}

/** Live rail: Back to the rail, Down/Up (focus rest → repaint), OK on the starting entry, back into the list. */
async function measureLiveRail(page: Page, row: Row, prefix = ''): Promise<void> {
  const onRail = await pressUntil(page, 'Escape', /^live-rail-\d+$/, 1);
  await page.waitForTimeout(600);
  const swaps = onRail ? await railSwaps(page, ['ArrowDown', 'ArrowUp']) : [];
  row[`${prefix}categoryPaintedLiveMs`] = r1(swaps.length === 2 ? maxOrNull(swaps.map((s) => s.ms)) : null);
  if (onRail) { await page.keyboard.press('Enter'); await page.waitForTimeout(600); }
  await expect(page.locator('[data-testid^="live-row-"]').first()).toBeVisible({ timeout: 30_000 });
}

/** Movies via the D-pad: grid key p90 with the focus check, mounted cells/posters, rail swap into the largest category and back to All. */
async function measureGrid(page: Page, row: Row, prefix = ''): Promise<void> {
  const open = await openSectionByDpad(page, 'movies');
  const inGrid = open && await enterGrid(page);
  row[`${prefix}gridFocused`] = inGrid;
  // Down, Right, Down, Left keeps the focus in columns 0-1 while it walks 30 rows down.
  const k = inGrid ? await keyRun(page, ['ArrowDown', 'ArrowRight', 'ArrowDown', 'ArrowLeft'], 60) : { p90: null, raw2rafP90: null, moved: 0, presses: 0 };
  row[`${prefix}keyTo2rafP90Grid31kMs`] = inGrid ? k.p90 : null;
  row[`${prefix}grid31kKeys`] = { moved: k.moved, presses: k.presses, raw2rafP90Ms: k.raw2rafP90 };
  // Counted after a rest: during the key run the held-key rule shows placeholders (§4.5).
  await page.waitForTimeout(600);
  row[`${prefix}mountedCellsGrid`] = await countSel(page, '[data-testid^="poster-"][data-pos]');
  row[`${prefix}mountedPosters`] = await countSel(page, '[data-testid^="poster-img-"]');
  // Rail: Left from column 0 reaches the category rail (the entry beside the focused row), Up (fast, so the 200 ms rest
  // never applies on the way) to All; then Down = the first and largest provider category (prim ~ f^1.8 in the fixture
  // generator), Up = All again.
  const onRail = inGrid && await pressUntil(page, 'ArrowLeft', /^movie-rail-/, 4) && await pressUntil(page, 'ArrowUp', /^movie-rail--1$/, 20, 40);
  row[`${prefix}vodRailFocused`] = onRail;
  await page.waitForTimeout(1200);
  const count = async (): Promise<string> => (await page.getByTestId('movie-count').textContent()) ?? '';
  const swaps = onRail ? await railSwaps(page, ['ArrowDown', 'ArrowUp'], count) : [];
  row[`${prefix}categoryPaintedVodMs`] = r1(swaps.length === 2 ? maxOrNull(swaps.map((s) => s.ms)) : null);
  row[`${prefix}vodSwaps`] = swaps.map((s) => ({ ms: r1(s.ms), to: s.to }));
}

async function measureRate(page: Page, rate: number, row: Row): Promise<void> {
  const cdp = await cdpRate(page, rate);
  await openApp(page, webUrl());
  const wk = await attachWorker(cdp);
  const sampler = sampleWorkerHeap(wk);
  await page.evaluate(() => {
    const w = window as unknown as { __ph: { phase: string; t: number }[] }; w.__ph = [];
    window.__monktv!.data.sync.on((s) => { const l = w.__ph[w.__ph.length - 1]; if (!l || l.phase !== s.phase) w.__ph.push({ phase: s.phase, t: performance.now() }); });
  });
  const outcome = await addViaOnboarding(page, getPhp(env.mock(), 'scale=user'));
  expect(outcome).toBe('outcome-upgraded');
  await finishOnboarding(page);
  await waitLiveRows(page, 300_000);
  await page.waitForFunction(() => performance.getEntriesByName('catalog:all-ready').length > 0, undefined, { timeout: 600_000 });
  await waitIdle(page, 600_000);
  row.workerHeapPeakMB = r1(await sampler.stop());
  const probed = await markTime(page, 'source:probed', 'first');
  const live = await markTime(page, 'catalog:live-ready', 'first');
  const all = await markTime(page, 'catalog:all-ready', 'first');
  row.probedToLiveReadyMs = r1(probed !== null && live !== null ? live - probed : null);
  row.liveReadyToAllReadyMs = r1(live !== null && all !== null ? all - live : null);
  row.ingestLongTasksOver50 = await page.evaluate(([a, b]) => (window as unknown as { __lt: { start: number; dur: number }[] }).__lt
    .filter((e) => e.start >= (a ?? 0) && e.start <= (b ?? Infinity) && e.dur > 50).length, [probed, all] as const);
  row.ingestLongestTaskMs = r1(await page.evaluate(([a, b]) => Math.max(0, ...(window as unknown as { __lt: { start: number; dur: number }[] }).__lt
    .filter((e) => e.start >= (a ?? 0) && e.start <= (b ?? Infinity)).map((e) => e.dur)), [probed, all] as const));
  const ph = await page.evaluate(() => (window as unknown as { __ph: { phase: string; t: number }[] }).__ph);
  const epgStart = ph.find((p) => p.phase === 'epg');
  const epgEnd = epgStart ? ph.find((p) => p.t > epgStart.t && p.phase !== 'epg') : undefined;
  row.epgIngestMs = r1(epgStart && epgEnd ? epgEnd.t - epgStart.t : null);
  row.syncPhases = ph.map((p) => p.phase).join('>');
  row.counts = await page.evaluate(() => { const d = window.__monktv!.data; const s = d.activeSource()!; return { live: d.section(s, 'live')?.count ?? 0, movie: d.section(s, 'movie')?.count ?? 0, series: d.section(s, 'series')?.count ?? 0 }; });
  row.thread = await page.evaluate(() => window.__monktv!.data.thread() ?? null);
  await wk?.detach();

  // Warm start: snapshot in IDB, reload → first focused live row painted (DOM probe); the app mark is recorded beside it.
  const ws = await warmStart(page);
  row.warmStartFirstFocusMs = ws.dom;
  row.appFirstFocusMarkMs = ws.mark;
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });

  // 9k list (rail "All") and the Live rail swap.
  await measureLiveList(page, row);
  await measureLiveRail(page, row);

  // Zap: OK on the focused row opens the player; isolated CH+ presses (no wait by design) → player.load and the first
  // video frame of the new channel (mock TS fixtures, muted). Then closer presses, whose load includes the 500 ms wait
  // (report only, zapToLoad has the budget); Back → list focused.
  await pressUntil(page, 'ArrowRight', /^live-ch-\d+$/, 2);
  await page.waitForFunction(() => !!document.querySelector('[data-testid^="live-row-"][data-focus="1"]'), undefined, { timeout: 10_000 });
  const opens = await markCount(page, 'zap:load-called');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('screen-player')).toBeVisible({ timeout: 60_000 });
  await page.waitForFunction((c) => performance.getEntriesByName('zap:load-called').length > c, opens, { timeout: 60_000 });
  const zaps: number[] = [], surfZaps: number[] = [], frames: number[] = [];
  const zapEvents: Row[] = [];
  let frameHow = 'rvfc';
  /** CH+ `restMs` after the last open (later when the page is slow): key time, ms from that open to the key, ms from the key to the load. */
  const zapAfter = async (restMs: number): Promise<{ t0: number; gap: number; load: number }> => {
    const lastOpen = (await markTime(page, 'zap:load-called')) ?? 0;
    await page.waitForFunction((t) => performance.now() >= t, lastOpen + restMs, { timeout: 30_000 });
    const c0 = await markCount(page, 'zap:load-called');
    await page.keyboard.press('PageUp');
    const t0 = await kdLast(page);
    await page.waitForFunction((c) => performance.getEntriesByName('zap:load-called').length > c, c0, { timeout: 30_000 });
    return { t0, gap: t0 - lastOpen, load: ((await markTime(page, 'zap:load-called')) ?? NaN) - t0 };
  };
  for (let i = 0; i < 3; i++) {
    const { t0, load } = await zapAfter(ZAP_ISOLATED_MS);
    zaps.push(load);
    const ff = await page.waitForFunction((t) => {
      const w = window as unknown as { __vf: { t: number; at: number }[]; __vp: number[] };
      const f = w.__vf.find((e) => e.t >= t);
      if (f) return { at: f.at, how: 'rvfc' };
      return null;
    }, t0, { timeout: 15_000 }).then((h) => h.jsonValue(), () => null);
    await page.waitForTimeout(1800);
    const ev = await page.evaluate((t) => {
      const w = window as unknown as { __vf: { t: number; at: number }[]; __vp: number[] };
      return { loadstart: w.__vf.find((e) => e.t >= t)?.t ?? null, playing: w.__vp.find((x) => x >= t) ?? null, src: document.querySelector('video')?.currentSrc.slice(0, 5) ?? '' };
    }, t0);
    if (ff) frames.push(ff.at - t0);
    else if (ev.playing !== null) { frames.push(ev.playing - t0); frameHow = 'playing'; }
    zapEvents.push({ loadstartMs: r1(ev.loadstart !== null ? ev.loadstart - t0 : null), firstFrameMs: r1(ff ? ff.at - t0 : null), playingMs: r1(ev.playing !== null ? ev.playing - t0 : null), src: ev.src });
  }
  await zapAfter(ZAP_ISOLATED_MS); // not measured: the surf zaps start from a known open
  for (let i = 0; i < 3; i++) {
    const { gap, load } = await zapAfter(ZAP_SURF_MS);
    if (gap < ZAP_BURST_WINDOW_MS) surfZaps.push(load); // a slow page can press too late: that zap is isolated
  }
  row.zapToLoadMs = r1(median(zaps));
  row.zapToLoadMaxMs = r1(Math.max(...zaps));
  row.zapSurfToLoadMs = r1(median(surfZaps));
  row.zapToFirstFrameMs = r1(frames.length === 3 ? Math.max(...frames) : null);
  row.zapFirstFrames = { ms: frames.map(r1), via: frameHow, events: zapEvents, playback: await page.evaluate(() => window.__monktv!.playback.state().status) };
  {
    const c0 = await markCount(page, 'nav:back-focused');
    await page.keyboard.press('Escape');
    const t0 = await kdLast(page);
    await page.waitForFunction((c) => performance.getEntriesByName('nav:back-focused').length > c, c0, { timeout: 30_000 });
    row.backToFocusedMs = r1(((await markTime(page, 'nav:back-focused')) ?? NaN) - t0);
  }
  await page.waitForTimeout(500);

  // Heap: UI thread and worker steady state (forced GC), full catalog + EPG loaded.
  const within = <T,>(p: Promise<T>, ms: number): Promise<T | null> => Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
  row.uiHeapMB = r1(await within(uiHeapMB(cdp), 20_000).catch(() => null));
  const wk2 = await attachWorker(cdp, 5000);
  row.workerHeapMB = r1(wk2 ? await within(wk2.heapMB(true), 20_000).catch(() => null) : null);
  await wk2?.detach();

  // 31k grid (Movies "All", reps) and the VOD rail swap.
  await measureGrid(page, row);

  // Guide: Left on the first programme of a row shifts the window by 30 min (§5.5) → epg:window-shifted. It can open on
  // the programme on air: Left goes back to the first programme and the first shift is not measured.
  const guide = await openSectionByDpad(page, 'guide');
  const shifts: number[] = [];
  const inGuide = guide && await page.waitForFunction(() => /^guide-\d+-\d+$/.test(window.__monktv!.focus.current()), undefined, { timeout: 15_000 }).then(() => true, () => false);
  row.guideFocused = inGuide;
  let shifted = false;
  if (inGuide) {
    await page.waitForTimeout(800);
    for (let i = 0; i < GUIDE_LEFT_MAX && !shifted; i++) {
      const c0 = await markCount(page, 'epg:window-shifted');
      await page.keyboard.press('ArrowLeft');
      shifted = await page.waitForFunction((c) => performance.getEntriesByName('epg:window-shifted').length > c, c0, { timeout: 3000 }).then(() => true, () => false);
    }
    await page.waitForTimeout(400);
  }
  row.guideShifted = shifted;
  if (shifted) {
    for (let i = 0; i < 4; i++) {
      const c0 = await markCount(page, 'epg:window-shifted');
      await page.keyboard.press('ArrowLeft');
      const t0 = await kdLast(page);
      const ok = await page.waitForFunction((c) => performance.getEntriesByName('epg:window-shifted').length > c, c0, { timeout: 10_000 }).then(() => true, () => false);
      if (ok) shifts.push(((await markTime(page, 'epg:window-shifted')) ?? NaN) - t0);
      await page.waitForTimeout(400);
    }
  }
  row.epgWindowShiftMs = r1(shifts.length === 4 ? p90(shifts) : null);
  row.epgWindowShifts = shifts.map(r1);

  // Search keystroke → results, excluding the debounce: the second keystroke's keydown → search:results − debounce.
  const search = await openSectionByDpad(page, 'search');
  row.searchResultsMs = null;
  if (search) {
    const input = page.getByTestId('search-input');
    await input.waitFor({ timeout: 30_000 });
    const c0 = await markCount(page, 'search:results');
    await input.fill('a');
    await page.waitForFunction((c) => performance.getEntriesByName('search:results').length > c, c0, { timeout: 30_000 }).catch(() => undefined);
    await page.waitForTimeout(500);
    const c1 = await markCount(page, 'search:results');
    await input.press('m');
    const t0 = await kdLast(page);
    const ok = await page.waitForFunction((c) => performance.getEntriesByName('search:results').length > c, c1, { timeout: 30_000 }).then(() => true, () => false);
    if (ok) {
      const incl = ((await markTime(page, 'search:results')) ?? NaN) - t0;
      row.searchResultsInclDebounceMs = r1(incl);
      row.searchResultsMs = r1(incl - SEARCH_DEBOUNCE_WEB_MS);
    }
  }
  await cdp.detach().catch(() => undefined);
}

for (const rate of RATES) {
  test(`perf at ${rate}x`, async ({ browser }) => {
    const { ctx, page } = await newPerfContext(browser);
    try {
      const row: Row = { rate };
      results.rates[`${rate}x`] = row;
      await measureRate(page, rate, row);
      console.log(`[perf ${rate}x] ${JSON.stringify(row)}`);
    } finally { await ctx.close(); }
  });
}

test('held key 20 Hz for 10 s at 4x on the grid: frames, long tasks, image requests', async ({ browser }) => {
  const { ctx, page } = await newPerfContext(browser);
  try {
    await coldStart(page);
    await warmStart(page);
    expect(await openSectionByDpad(page, 'movies'), 'Movies opened with the D-pad').toBe(true);
    expect(await enterGrid(page), 'focus entered the grid').toBe(true);
    const startCell = await focusedCell(page, 'poster-');
    const startPos = Number(await page.locator(`[data-testid="${startCell}"]`).getAttribute('data-pos'));
    // The key→paint tracker polls the DOM per frame; it is off while the key is held so it does not load the frames measured.
    await page.evaluate(() => { (window as unknown as { __kfOn: boolean }).__kfOn = false; });
    const cdp = await cdpRate(page, 4);
    const imgs: number[] = [];
    const t00 = Date.now();
    page.on('request', (r) => { if (r.resourceType() === 'image') imgs.push(Date.now() - t00); });
    await page.evaluate(() => {
      const w = window as unknown as { __fr: number[]; __frOn: boolean };
      w.__fr = []; w.__frOn = true; let last = performance.now();
      const tick = (): void => { const n = performance.now(); w.__fr.push(n - last); last = n; if (w.__frOn) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    const lt0 = await page.evaluate(() => (window as unknown as { __lt: unknown[] }).__lt.length);
    const start = Date.now();
    let n = 0;
    while (Date.now() - start < 10_000) {
      await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, autoRepeat: n > 0 });
      n++;
      const wait = start + n * 50 - Date.now();
      if (wait > 0) await page.waitForTimeout(wait);
    }
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
    const held = Date.now() - t00;
    await page.waitForTimeout(1200);
    const fr = await page.evaluate(() => { const w = window as unknown as { __fr: number[]; __frOn: boolean }; w.__frOn = false; return w.__fr.slice(1); });
    const lt = await page.evaluate((k) => (window as unknown as { __lt: { dur: number }[] }).__lt.slice(k).map((e) => e.dur), lt0);
    const endCell = await focusedCell(page, 'poster-');
    const endPos = endCell ? Number(await page.locator(`[data-testid="${endCell}"]`).getAttribute('data-pos')) : NaN;
    const cols = await page.evaluate(() => { const a = [...document.querySelectorAll('[data-testid^="poster-"][data-pos]')].map((e) => e.getBoundingClientRect().top); return a.filter((t) => t === a[0]).length; });
    const hist: Record<string, number> = { '<=16': 0, '<=33': 0, '<=50': 0, '<=100': 0, '>100': 0 };
    for (const d of fr) hist[d <= 16.7 ? '<=16' : d <= 33.4 ? '<=33' : d <= 50 ? '<=50' : d <= 100 ? '<=100' : '>100']!++;
    const during = imgs.filter((t) => t <= held).length;
    const after = imgs.filter((t) => t > held && t <= held + 120).length;
    const rowsMoved = Number.isFinite(endPos) && cols > 0 ? Math.round((endPos - startPos) / cols) : null;
    results.heldKey4x = {
      presses: n, rowsMoved, startPos, endPos: Number.isFinite(endPos) ? endPos : null,
      frames: fr.length, framesOver50Pct: r1((100 * fr.filter((d) => d > 50).length) / Math.max(1, fr.length)), histogram: hist,
      longTasks: lt.length, longestTaskMs: r1(Math.max(0, ...lt)), imageRequestsWhileHeld: during, imageRequestsFirst120msRest: after,
      budget: '≤ 5 % frames > 50 ms at 4x; ≤ 1 image request per 120 ms rest (report)',
    };
    await cdp.detach().catch(() => undefined);
    // The held key must have walked the grid, or the frames above measured an idle screen.
    expect(rowsMoved ?? 0, 'rows the held key moved the focus').toBeGreaterThan(10);
  } finally { await ctx.close(); }
});

test('list probe (§5.5): Uint32Array vs Array data, recycleItems on/off, category swap as data change vs keyed remount', async ({ browser }) => {
  const { ctx, page } = await newPerfContext(browser);
  type Variant = { id: string; spec: string; knob: string };
  const variants: Variant[] = [
    { id: 'default', spec: '', knob: '' },
    { id: 'liveData:array', spec: 'liveData:array', knob: 'liveData' },
    { id: 'gridData:array', spec: 'gridData:array', knob: 'gridData' },
    { id: 'recycle:1', spec: 'recycle:1', knob: 'recycle' },
    { id: 'swap:data', spec: 'swap:data', knob: 'swap' },
  ];
  const out: Record<string, Row> = {};
  try {
    await coldStart(page);
    for (const v of variants) {
      const row: Row = {};
      out[v.id] = row;
      const url = v.spec ? `${webUrl()}&listprobe=${encodeURIComponent(v.spec)}` : webUrl();
      const ws = await warmStart(page, url).catch(() => ({ dom: null, mark: null }));
      row.warmStartFirstFocusMs = ws.dom;
      row.liveRows = await countSel(page, '[data-testid^="live-row-"]');
      if (ws.dom !== null && (row.liveRows as number) > 0) {
        await measureLiveList(page, row);
        await measureLiveRail(page, row);
      } else row.broken = 'no live rows rendered';
      await measureGrid(page, row);
      console.log(`[list probe ${v.id}] ${JSON.stringify(row)}`);
    }
  } finally { await ctx.close(); }
  // Winner per knob (§5.5), on the summed rows the knob touches (key p90 and category swap), resolution one 60 Hz frame:
  //   data (Uint32Array vs Array): "keeps the typed array only if it works and is not slower" → typed unless it is broken
  //   or slower than the Array copy by more than one frame;
  //   recycleItems, swap: "the faster one wins" → the alternative only when it works and is faster by more than one frame
  //   (closer than that is within the measurement's resolution and the shipped default stays).
  const FRAME = 16.7;
  const d = out.default!;
  const score = (r: Row, keys: string[]): number | null => {
    const a = keys.map((k) => r[k]);
    return a.every((x) => typeof x === 'number') ? (a as number[]).reduce((s, x) => s + x, 0) : null;
  };
  const decideData = (knob: string, id: string, keys: string[]): Row => {
    const typed = score(d, keys), array = score(out[id]!, keys);
    const winner = typed !== null && (array === null || typed <= array + FRAME) ? 'typed' : 'array';
    return { knob, rule: 'typed if it works and is not slower than array by more than one frame', rows: keys, typedScoreMs: r1(typed), arrayScoreMs: r1(array), shipped: 'typed', winner };
  };
  const decideFaster = (knob: string, id: string, keys: string[], defLabel: string, altLabel: string): Row => {
    const sd = score(d, keys), sa = score(out[id]!, keys);
    const winner = sa === null ? defLabel : sd === null ? altLabel : sa < sd - FRAME ? altLabel : defLabel;
    return { knob, rule: 'the faster one wins; within one frame the shipped default stays', rows: keys, [`${defLabel}ScoreMs`]: r1(sd), [`${altLabel}ScoreMs`]: r1(sa), shipped: defLabel, winner };
  };
  const decisions = [
    decideData('liveData', 'liveData:array', ['keyTo2rafP90List9kMs', 'categoryPaintedLiveMs']),
    decideData('gridData', 'gridData:array', ['keyTo2rafP90Grid31kMs', 'categoryPaintedVodMs']),
    decideFaster('recycleItems', 'recycle:1', ['keyTo2rafP90List9kMs', 'keyTo2rafP90Grid31kMs', 'categoryPaintedLiveMs', 'categoryPaintedVodMs'], 'off', 'on'),
    decideFaster('categorySwap', 'swap:data', ['categoryPaintedLiveMs', 'categoryPaintedVodMs'], 'remount', 'data'),
  ];
  results.listProbe = {
    measured: true, rate: 1, variants: out, decisions,
    shippedMatchesWinners: decisions.every((x) => x.winner === x.shipped),
  };
  // The default build itself must be fully measurable. A winner that differs from what ships is reported (annotation and
  // perf.json), not failed: one run is a single sample, so a flip is a prompt to re-measure before changing the default.
  for (const k of ['keyTo2rafP90List9kMs', 'categoryPaintedLiveMs', 'keyTo2rafP90Grid31kMs', 'categoryPaintedVodMs']) expect(typeof d[k], `default ${k}`).toBe('number');
  for (const x of decisions) if (x.winner !== x.shipped) test.info().annotations.push({ type: 'list-probe', description: `${x.knob}: shipped ${x.shipped}, measured winner ${x.winner}` });
});

test('tv-low posters: tizen build from file:// requests w185 art, ≤ 60 mounted posters', async () => {
  const b = await chromium.launch({ args: ['--mute-audio', '--allow-file-access-from-files'] });
  try {
    const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
    await instrument(page);
    await openApp(page, fileUrl('tizen'));
    const outcome = await addViaOnboarding(page, getPhp(env.mock()));
    expect(outcome).toMatch(/^outcome-(added|upgraded)$/);
    await finishOnboarding(page);
    await waitLiveRows(page);
    await waitIdle(page);
    const deviceClass = await page.evaluate(() => window.__monktv!.target.deviceClass);
    await page.getByTestId('nav-movies').click();
    await expect(page.getByTestId('screen-movies')).toBeVisible();
    await expect(page.locator('[data-testid^="poster-img-"]').first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(500);
    const imgs = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="poster-img-"]')].map((e) => {
      const img = e.querySelector('img');
      return { uri: e.getAttribute('data-uri') ?? img?.getAttribute('src') ?? '', width: img?.naturalWidth ?? 0, box: Math.round(e.getBoundingClientRect().width) };
    }));
    const tmdb = imgs.filter((i) => /image\.tmdb\.org\/t\/p\//.test(i.uri));
    const sizes = [...new Set(tmdb.map((i) => /\/t\/p\/([^/]+)\//.exec(i.uri)?.[1] ?? '?'))];
    results.tvLowImages = { deviceClass, mountedPosters: imgs.length, tmdbPosters: tmdb.length, sizes, maxBoxWidth: Math.max(0, ...imgs.map((i) => i.box)) };
    expect(deviceClass).toBe('tv-low');
    expect(tmdb.length).toBeGreaterThan(0);
    expect(sizes).toEqual(['w185']);
    expect(imgs.length).toBeLessThanOrEqual(60);
  } finally { await b.close(); }
});

test('big JSON: streaming parse of the user-scale VOD list vs JSON.parse (Node proxy)', async () => {
  // @ts-ignore built dist of a workspace package (pnpm build)
  const { createJsonItemStream } = await import('../../../../../packages/source-core/dist/json-stream.js');
  const res = await fetch(`${env.mock()}/x/scale=user/player_api.php?username=u1&password=${encodeURIComponent('p@ss/1')}&action=get_vod_streams`);
  const buf = new Uint8Array(await res.arrayBuffer());
  const times = (f: () => void): number => { const a: number[] = []; for (let i = 0; i < 3; i++) { const t = performance.now(); f(); a.push(performance.now() - t); } return median(a); };
  let items = 0;
  const parseMs = times(() => { items = (JSON.parse(new TextDecoder().decode(buf)) as unknown[]).length; });
  let streamed = 0;
  const streamMs = times(() => {
    streamed = 0;
    const s = createJsonItemStream(() => { streamed++; });
    for (let o = 0; o < buf.length; o += 65536) s.write(buf.subarray(o, o + 65536));
    s.end();
  });
  expect(streamed).toBe(items);
  results.bigJson = { bytes: buf.length, items, jsonParseMs: r1(parseMs), streamingMs: r1(streamMs), ratio: r1(streamMs / parseMs), budget: '≤ 8x JSON.parse (report)' };
});

test('huge fixture on the TV build (--max-old-space-size=256): no OOM through the whole ingest, caps message shown', async () => {
  test.skip(process.env.MONKTV_PERF_HUGE === '0', 'MONKTV_PERF_HUGE=0');
  test.setTimeout(1_800_000);
  const b = await chromium.launch({ args: ['--mute-audio', '--allow-file-access-from-files', '--js-flags=--max-old-space-size=256'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
  await page.route(/^https:\/\/image\.tmdb\.org\//, (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 }));
  let crashed = false;
  page.on('crash', () => { crashed = true; });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const t0 = Date.now();
  try {
    await openApp(page, fileUrl('tizen'));
    const outcome = await addViaOnboarding(page, getPhp(env.mock(), 'scale=huge'));
    expect(outcome).toBe('outcome-upgraded');
    await finishOnboarding(page);
    await waitLiveRows(page, 600_000);
    // Caps (§2.8): the "catalog too large for this device" banner once an admission cap is hit.
    const capped = await page.waitForFunction(() => { const p = window.__monktv!.data.sync.status().partial; return !!p && Object.keys(p).length > 0; }, undefined, { timeout: 300_000 }).then(() => true, () => false);
    const banner = capped && await page.locator('[data-testid^="banner-partial-"]').first().waitFor({ timeout: 30_000 }).then(() => true, () => false);
    const bannerSeconds = r1((Date.now() - t0) / 1000);
    // The heaviest part (VOD + series) comes after the live cap: wait for the whole sync to finish (idle, or a typed error).
    const finished = await page.waitForFunction(() => {
      const d = window.__monktv!.data; const s = d.activeSource(); const st = d.sync.status();
      return st.phase === 'error' || (st.phase === 'idle' && !!s && !!d.section(s, 'movie') && !!d.section(s, 'series'));
    }, undefined, { timeout: 1_500_000, polling: 1000 }).then(() => true, () => false);
    const st = await page.evaluate(() => window.__monktv!.data.sync.status()).catch(() => null);
    const counts = await page.evaluate(() => { const d = window.__monktv!.data; const s = d.activeSource()!; return { live: d.section(s, 'live')?.count ?? 0, movie: d.section(s, 'movie')?.count ?? 0, series: d.section(s, 'series')?.count ?? 0 }; }).catch(() => null);
    const banners = await page.locator('[data-testid^="banner-partial-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid'))).catch(() => []);
    results.huge = {
      oom: crashed, capsHit: capped, capsMessageShown: banner, bannerSeconds, finished, syncStatus: st as unknown as Record<string, unknown>,
      caps: (st?.partial ?? {}) as Record<string, unknown>, counts: counts as unknown as Record<string, unknown>, banners,
      thread: await page.evaluate(() => window.__monktv!.data.thread() ?? null).catch(() => null), seconds: r1((Date.now() - t0) / 1000), pageErrors: errors.length,
    };
    expect(crashed, 'renderer crashed (OOM)').toBe(false);
    expect(finished, 'sync finished (idle with movie + series sections)').toBe(true);
    expect(st?.phase).toBe('idle');
    expect(banner).toBe(true);
    expect((counts as { movie: number } | null)?.movie ?? 0).toBeGreaterThan(0);
    expect((counts as { series: number } | null)?.series ?? 0).toBeGreaterThan(0);
  } finally { await b.close(); }
});

test.afterAll(() => {
  // Gates: 1x budgets fail (unmeasured = failure); 6x and up are compared with the previous run (±20 %).
  results.failures = []; results.alerts = [];
  for (const [rk, row] of Object.entries(results.rates)) {
    const rate = Number(rk.replace('x', ''));
    for (const [k, [b1, b6]] of Object.entries(BUDGET)) {
      const v = row[k];
      if (rate === 1 && b1 !== undefined && typeof v !== 'number') { results.failures.push(`${k} at 1x: not measured`); continue; }
      if (typeof v !== 'number') { if (rate === 6) results.alerts.push(`${k} at 6x: not measured`); continue; }
      if (rate === 1 && b1 !== undefined && v > b1) results.failures.push(`${k} at 1x: ${v} > ${b1}`);
      if (rate === 6 && b6 !== undefined && v > b6) results.alerts.push(`${k} at 6x: ${v} > budget ${b6} (report)`);
      const prev = previous?.rates?.[rk]?.[k];
      if (rate > 1 && typeof prev === 'number' && prev > 0 && Math.abs(v - prev) / prev > 0.2) results.alerts.push(`${k} at ${rk}: ${prev} → ${v} (${v > prev ? '+' : ''}${Math.round((100 * (v - prev)) / prev)} %)`);
    }
  }
  if (!existsSync(dirname(OUT))) mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(results, null, 2));
  savePartial();
  console.log(JSON.stringify(results, null, 2));
});

test('1x budgets (DESIGN §6) pass', async () => {
  test.skip(!results.rates['1x'], 'no 1x run');
  const row = results.rates['1x']!;
  const fails: string[] = [];
  for (const [k, [b1]] of Object.entries(BUDGET)) {
    if (b1 === undefined) continue;
    const v = row[k];
    if (typeof v !== 'number') fails.push(`${k}: not measured`);
    else if (v > b1) fails.push(`${k}: ${v} > ${b1}`);
  }
  expect(fails, fails.join('; ')).toEqual([]);
});
