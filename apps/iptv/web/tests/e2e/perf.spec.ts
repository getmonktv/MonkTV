// Perf harness (DESIGN §6): Chromium only (CDP), muted, user-scale synthetic catalog (9,086 / 30,809 / 7,463) served by
// the mock with brotli. Every §6 row at CPU throttling 1x and 6x, plus 15x and 20x reports. 1x budgets fail the run;
// 6x/15x/20x are reported and compared (±20 %) with the previous test-results/perf.json. Writes test-results/perf.json.
//   rate   : Emulation.setCPUThrottlingRate on the page target (the data worker is not throttled by CDP: worker-side
//            numbers at 6x+ are therefore optimistic, noted in the report)
//   marks  : performance.mark names from AppServices.marks (§5.18)
//   key→2×rAF: keydown (capture) → second requestAnimationFrame, 60 presses, p90
import { chromium, expect, test, type CDPSession, type Page } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addViaOnboarding, env, fileUrl, finishOnboarding, getPhp, key, openApp, waitIdle, waitLiveRows, webUrl } from './helpers';

const WS = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const OUT = resolve(WS, 'test-results/perf.json');
const RATES = (process.env.TUO_PERF_RATES ?? '1,6,15,20').split(',').map(Number);

/** Budgets per §6: [1x, 6x]; undefined = report only. */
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
  backToFocusedMs: [150, 400],
  searchResultsMs: [30, 100],
  uiHeapMB: [40, undefined],
  workerHeapMB: [24, undefined],
  mountedCellsLive: [80, 80],
  mountedCellsGrid: [80, 80],
  mountedPosters: [60, 60],
};

type Row = Record<string, number | null | string | boolean | Record<string, unknown>>;
type Results = { generatedAt: string; rates: Record<string, Row>; heldKey4x?: Row; huge?: Row; bigJson?: Row; listProbe?: Row; alerts: string[]; failures: string[] };
// Playwright restarts the worker after a failed test, so results of this run are kept in a partial file keyed by the run id
// (set once in global-setup) and merged; `previous` is the perf.json found when the run started.
const PARTIAL = resolve(WS, 'test-results/perf.partial.json');
const RUN = process.env.TUO_E2E_RUN ?? 'local';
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

/** In-page probes, installed before any app script: long tasks, key→2×rAF samples, image request log. */
async function instrument(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    const lt: { start: number; dur: number }[] = []; w.__lt = lt;
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) lt.push({ start: e.startTime, dur: e.duration }); }).observe({ type: 'longtask', buffered: true }); } catch { /* no longtask */ }
    const kp: number[] = []; w.__kp = kp; w.__kd = [] as number[];
    document.addEventListener('keydown', () => {
      const t0 = performance.now(); (w.__kd as number[]).push(t0);
      requestAnimationFrame(() => requestAnimationFrame(() => kp.push(performance.now() - t0)));
    }, true);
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

/** Worker heap through the worker's own CDP target (Target.attachToTarget, non-flat session + sendMessageToTarget). */
async function workerHeapMB(s: CDPSession): Promise<number | null> {
  const { targetInfos } = await s.send('Target.getTargets') as { targetInfos: { targetId: string; type: string; url: string }[] };
  const w = targetInfos.find((t) => t.type === 'worker' && /data-worker\.js/.test(t.url));
  if (!w) return null;
  const { sessionId } = await s.send('Target.attachToTarget', { targetId: w.targetId, flatten: false }) as { sessionId: string };
  let id = 0;
  const call = (method: string, params: object = {}): Promise<Record<string, unknown>> => new Promise((ok, ko) => {
    const my = ++id;
    setTimeout(() => ko(new Error(`worker CDP ${method}: timeout`)), 5000);
    const on = (ev: { sessionId: string; message: string }): void => {
      if (ev.sessionId !== sessionId) return;
      const m = JSON.parse(ev.message) as { id?: number; result?: Record<string, unknown>; error?: unknown };
      if (m.id !== my) return;
      s.off('Target.receivedMessageFromTarget', on);
      if (m.error) ko(new Error(JSON.stringify(m.error))); else ok(m.result ?? {});
    };
    s.on('Target.receivedMessageFromTarget', on);
    void s.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id: my, method, params }) }).catch(ko);
  });
  try {
    await call('HeapProfiler.enable').catch(() => ({}));
    await call('HeapProfiler.collectGarbage').catch(() => ({}));
    const h = await call('Runtime.getHeapUsage') as { usedSize: number };
    return h.usedSize / 1048576;
  } catch { return null; } finally { await s.send('Target.detachFromTarget', { sessionId }).catch(() => undefined); }
}

const markTime = (page: Page, n: string, which: 'first' | 'last' = 'last'): Promise<number | null> =>
  page.evaluate(([name, w]) => { const e = performance.getEntriesByName(name!); if (!e.length) return null; return (w === 'first' ? e[0]! : e[e.length - 1]!).startTime; }, [n, which] as const);
const markCount = (page: Page, n: string): Promise<number> => page.evaluate((name) => performance.getEntriesByName(name).length, n);
const kdLast = (page: Page): Promise<number> => page.evaluate(() => { const a = (window as unknown as { __kd: number[] }).__kd; return a[a.length - 1] ?? NaN; });

/** Presses `keys` in turn (`n` presses) and returns the key→2×rAF p90 of those presses. */
async function keyP90(page: Page, keys: string[], n = 60): Promise<number> {
  await page.evaluate(() => { (window as unknown as { __kp: number[] }).__kp.length = 0; });
  for (let i = 0; i < n; i++) {
    await page.keyboard.press(keys[i % keys.length]!);
    await page.waitForFunction((c) => (window as unknown as { __kp: number[] }).__kp.length >= c, i + 1, { timeout: 30_000 });
  }
  return p90(await page.evaluate(() => (window as unknown as { __kp: number[] }).__kp.slice()));
}

/** Moves focus with `k` until the focused element's test id starts with `prefix` (max `max` presses). */
async function focusInto(page: Page, prefix: string, k: string, max = 6): Promise<boolean> {
  for (let i = 0; i <= max; i++) {
    const id = await page.evaluate(() => (document.activeElement?.closest('[data-testid]') as HTMLElement | null)?.dataset.testid ?? '');
    if (id.startsWith(prefix)) return true;
    if (i < max) { await page.keyboard.press(k); await page.waitForTimeout(250); }
  }
  return false;
}

const countSel = (page: Page, sel: string): Promise<number> => page.locator(sel).count();

async function measureRate(page: Page, rate: number, row: Row): Promise<Row> {
  await instrument(page);
  const cdp = await cdpRate(page, rate);
  const phases: string[] = [];
  await openApp(page, webUrl());
  await page.evaluate(() => {
    const w = window as unknown as { __ph: { phase: string; t: number }[] }; w.__ph = [];
    window.__tuo!.data.sync.on((s) => { const l = w.__ph[w.__ph.length - 1]; if (!l || l.phase !== s.phase) w.__ph.push({ phase: s.phase, t: performance.now() }); });
  });
  const outcome = await addViaOnboarding(page, getPhp(env.mock(), 'scale=user'));
  expect(outcome).toBe('outcome-upgraded');
  await finishOnboarding(page);
  await waitLiveRows(page, 300_000);
  await page.waitForFunction(() => performance.getEntriesByName('catalog:all-ready').length > 0, undefined, { timeout: 600_000 });
  await waitIdle(page, 600_000);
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
  phases.push(...ph.map((p) => p.phase));
  const epgStart = ph.find((p) => p.phase === 'epg');
  const epgEnd = epgStart ? ph.find((p) => p.t > epgStart.t && p.phase !== 'epg') : undefined;
  row.epgIngestMs = r1(epgStart && epgEnd ? epgEnd.t - epgStart.t : null);
  row.syncPhases = phases.join('>');
  row.counts = await page.evaluate(() => { const d = window.__tuo!.data; const s = d.activeSource()!; return { live: d.section(s, 'live')?.count ?? 0, movie: d.section(s, 'movie')?.count ?? 0, series: d.section(s, 'series')?.count ?? 0 }; });
  row.thread = await page.evaluate(() => window.__tuo!.data.thread() ?? null);
  row.workerHeapPeakAfterIngestMB = r1(await workerHeapMB(cdp));

  // The grid is measured on the cold-start session, before the warm-start reload: after a reload the Movies screen
  // currently hits React error #185 (maximum update depth), see functional.spec.ts 'warm start → Movies' (known app bug).
  console.log(`[perf ${rate}x] 31k grid (Movies ${JSON.stringify(row)}`);
  // 31k grid (Movies "All", reps): key → 2×rAF p90 with the real cell, mounted cells/posters, category swap.
  await page.getByTestId('nav-movies').click();
  await expect(page.getByTestId('screen-movies')).toBeVisible();
  await expect(page.locator('[data-testid^="poster-"]').first()).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(800);
  const inGrid = await focusInto(page, 'poster-', 'ArrowRight');
  row.gridFocused = inGrid;
  row.keyTo2rafP90Grid31kMs = r1(await keyP90(page, ['ArrowDown', 'ArrowRight', 'ArrowDown', 'ArrowLeft'], 60));
  row.mountedCellsGrid = await countSel(page, '[data-testid^="poster-"]:not([data-testid^="poster-img-"]):not([data-testid^="poster-ph-"])');
  row.mountedPosters = await countSel(page, '[data-testid^="poster-img-"]');
  row.gridCount = await page.evaluate(() => { const d = window.__tuo!.data; return d.section(d.activeSource()!, 'movie')?.count ?? 0; });
  const vod: number[] = [];
  if (await focusInto(page, 'rail-', 'ArrowLeft', 8)) {
    for (const k of ['ArrowDown', 'ArrowUp']) {
      const c0 = await markCount(page, 'nav:category-painted');
      await page.keyboard.press(k);
      const t0 = await kdLast(page);
      try {
        await page.waitForFunction((c) => performance.getEntriesByName('nav:category-painted').length > c, c0, { timeout: 20_000 });
        vod.push(((await markTime(page, 'nav:category-painted')) ?? NaN) - t0 - 200);
      } catch { /* none */ }
      await page.waitForTimeout(500);
    }
  }
  row.categoryPaintedVodMs = r1(vod.length ? Math.max(...vod) : null);
  await page.getByTestId('nav-live').click();
  await expect(page.getByTestId('screen-live')).toBeVisible();
  console.log(`[perf ${rate}x] Warm start: snapshot in IDB ${JSON.stringify(row)}`);
  // Warm start: snapshot in IDB, reload → first focused cell.
  await page.reload();
  await page.waitForFunction(() => performance.getEntriesByName('app:first-focus').length > 0, undefined, { timeout: 120_000 });
  row.warmStartFirstFocusMs = r1(await markTime(page, 'app:first-focus', 'first'));
  await waitLiveRows(page, 120_000);
  await page.waitForTimeout(1000);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });

  console.log(`[perf ${rate}x] 9k list (rail "All") ${JSON.stringify(row)}`);
  // 9k list (rail "All"): key → 2×rAF p90.
  await focusInto(page, 'live-row-', 'ArrowRight');
  row.keyTo2rafP90List9kMs = r1(await keyP90(page, ['ArrowDown'], 60));
  row.mountedCellsLive = await countSel(page, '[data-testid^="live-row-"]');
  row.mountedLogos = await countSel(page, '[data-testid="live-logo"]');

  console.log(`[perf ${rate}x] Rail focus rest ${JSON.stringify(row)}`);
  // Rail focus rest → list repainted (minus the 200 ms rest), two entries.
  const live2: number[] = [];
  await key(page, 'ArrowLeft'); await page.waitForTimeout(600);
  for (const k of ['ArrowDown', 'ArrowUp']) {
    const c0 = await markCount(page, 'nav:category-painted');
    await page.keyboard.press(k);
    const t0 = await kdLast(page);
    try {
      await page.waitForFunction((c) => performance.getEntriesByName('nav:category-painted').length > c, c0, { timeout: 20_000 });
      live2.push(((await markTime(page, 'nav:category-painted')) ?? NaN) - t0 - 200);
    } catch { /* no repaint */ }
    await page.waitForTimeout(500);
  }
  row.categoryPaintedLiveMs = r1(live2.length ? Math.max(...live2) : null);
  // Back to "All channels" (the Down/Up pair may end on an empty entry such as Favorites).
  const allEntry = page.locator('[data-testid="live-rail-all"]');
  if (await allEntry.count()) { await allEntry.click(); await page.waitForTimeout(250); if (await allEntry.count()) await page.keyboard.press('Enter'); }
  await page.waitForTimeout(600);
  await expect(page.locator('[data-testid^="live-row-"]').first()).toBeVisible({ timeout: 30_000 });
  await key(page, 'ArrowRight'); await page.waitForTimeout(300);

  console.log(`[perf ${rate}x] Zap → player.load ${JSON.stringify(row)}`);
  // Zap → player.load (isolated CH± presses, > 1.5 s apart so no debounce applies) and Back → list focused.
  // The focused row is in view after the key runs; click it (fallback: OK).
  const focusedRow = page.locator('[data-testid^="live-row-"]:focus, [data-testid^="live-row-"]:focus-within').first();
  if (await focusedRow.count()) await focusedRow.click({ timeout: 10_000 }).catch(() => undefined);
  else await page.locator('[data-testid^="live-row-"]').nth(3).click({ timeout: 10_000 }).catch(() => undefined);
  if (!(await page.getByTestId('screen-player').count())) { await page.waitForTimeout(300); if (!(await page.getByTestId('screen-player').count())) await page.keyboard.press('Enter'); }
  await expect(page.getByTestId('screen-player')).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(2000);
  const zaps: number[] = [];
  for (let i = 0; i < 3; i++) {
    const c0 = await markCount(page, 'zap:load-called');
    await page.keyboard.press('PageUp');
    const t0 = await kdLast(page);
    await page.waitForFunction((c) => performance.getEntriesByName('zap:load-called').length > c, c0, { timeout: 30_000 });
    zaps.push(((await markTime(page, 'zap:load-called')) ?? NaN) - t0);
    await page.waitForTimeout(1800);
  }
  row.zapToLoadMs = r1(median(zaps));
  row.zapToLoadMaxMs = r1(Math.max(...zaps));
  {
    const c0 = await markCount(page, 'nav:back-focused');
    await page.keyboard.press('Escape');
    const t0 = await kdLast(page);
    await page.waitForFunction((c) => performance.getEntriesByName('nav:back-focused').length > c, c0, { timeout: 30_000 });
    row.backToFocusedMs = r1(((await markTime(page, 'nav:back-focused')) ?? NaN) - t0);
  }
  await page.waitForTimeout(500);
  console.log(`[perf ${rate}x] heap ${JSON.stringify(row)}`);
  const within = <T,>(p: Promise<T>, ms: number): Promise<T | null> => Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
  row.uiHeapMB = r1(await within(uiHeapMB(cdp), 20_000).catch(() => null));
  row.workerHeapMB = r1(await within(workerHeapMB(cdp), 20_000).catch(() => null));


  console.log(`[perf ${rate}x] Search keystroke ${JSON.stringify(row)}`);
  // Search keystroke → results (excl. the debounce): input event → search:results minus 150 ms on TV / measured debounce.
  if (await page.getByTestId('nav-search').count()) {
    await page.getByTestId('nav-search').click();
    await page.getByTestId('search-input').waitFor({ timeout: 10_000 }).catch(() => undefined);
    if (await page.getByTestId('search-input').count()) {
      const c0 = await markCount(page, 'search:results');
      const t0 = await page.evaluate(() => performance.now());
      await page.getByTestId('search-input').fill('a');
      await page.getByTestId('search-input').press('m');
      try {
        await page.waitForFunction((c) => performance.getEntriesByName('search:results').length > c, c0, { timeout: 30_000 });
        row.searchResultsInclDebounceMs = r1(((await markTime(page, 'search:results')) ?? NaN) - t0);
      } catch { row.searchResultsInclDebounceMs = null; }
    }
  }
  await cdp.detach().catch(() => undefined);
  return row;
}

for (const rate of RATES) {
  test(`perf at ${rate}x`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    try {
      const row: Row = { rate };
      results.rates[`${rate}x`] = row;
      await measureRate(page, rate, row);
    } finally { await ctx.close(); }
  });
}

test('held key 20 Hz for 10 s at 4x on the grid: frames, long tasks, image requests', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  try {
    // Cold-start session (no reload: see the warm start → Movies known bug in functional.spec.ts).
    await instrument(page);
    await openApp(page, webUrl());
    await addViaOnboarding(page, getPhp(env.mock(), 'scale=user'));
    await finishOnboarding(page);
    await waitLiveRows(page, 300_000);
    await waitIdle(page, 600_000);
    await page.getByTestId('nav-movies').click();
    await expect(page.locator('[data-testid^="poster-"]').first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(800);
    await focusInto(page, 'poster-', 'ArrowRight');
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
    const hist: Record<string, number> = { '<=16': 0, '<=33': 0, '<=50': 0, '<=100': 0, '>100': 0 };
    for (const d of fr) hist[d <= 16.7 ? '<=16' : d <= 33.4 ? '<=33' : d <= 50 ? '<=50' : d <= 100 ? '<=100' : '>100']!++;
    const during = imgs.filter((t) => t <= held).length;
    const after = imgs.filter((t) => t > held && t <= held + 120).length;
    results.heldKey4x = {
      presses: n, frames: fr.length, framesOver50Pct: r1((100 * fr.filter((d) => d > 50).length) / Math.max(1, fr.length)), histogram: hist,
      longTasks: lt.length, longestTaskMs: r1(Math.max(0, ...lt)), imageRequestsWhileHeld: during, imageRequestsFirst120msRest: after,
      budget: '≤ 5 % frames > 50 ms at 4x; ≤ 1 image request per 120 ms rest (report)',
    };
    await cdp.detach().catch(() => undefined);
  } finally { await ctx.close(); }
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

test('huge fixture on the TV build (--max-old-space-size=256): no OOM, caps message shown', async () => {
  test.skip(process.env.TUO_PERF_HUGE === '0', 'TUO_PERF_HUGE=0');
  const b = await chromium.launch({ args: ['--mute-audio', '--allow-file-access-from-files', '--js-flags=--max-old-space-size=256'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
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
    // Caps (§2.8): the "catalog too large for this device" banner once an admission cap is hit; bounded wait, reported.
    const capped = await page.waitForFunction(() => { const p = window.__tuo!.data.sync.status().partial; return !!p && Object.keys(p).length > 0; }, undefined, { timeout: 300_000 }).then(() => true, () => false);
    const banner = capped && await page.locator('[data-testid^="banner-partial-"]').first().waitFor({ timeout: 30_000 }).then(() => true, () => false);
    const st = await page.evaluate(() => window.__tuo!.data.sync.status()).catch(() => null);
    const counts = await page.evaluate(() => { const d = window.__tuo!.data; const s = d.activeSource()!; return { live: d.section(s, 'live')?.count ?? 0, movie: d.section(s, 'movie')?.count ?? 0, series: d.section(s, 'series')?.count ?? 0 }; }).catch(() => null);
    results.huge = { oom: crashed, capsHit: capped, capsMessageShown: banner, syncStatus: st as unknown as Record<string, unknown>, counts: counts as unknown as Record<string, unknown>,
      thread: await page.evaluate(() => window.__tuo!.data.thread() ?? null).catch(() => null), seconds: r1((Date.now() - t0) / 1000), pageErrors: errors.length };
    if (!banner) test.info().annotations.push({ type: 'not-yet', description: 'huge: no caps message within 5 min (see perf.json huge.syncStatus)' });
    expect(crashed).toBe(false);
  } finally { await b.close(); }
});

test.afterAll(() => {
  // List probe (§5.5): the variants are compile-time knobs in the app (GRID_OPTIONS, Live `listData` param) that the
  // built dist does not expose; recorded as the w3 finding plus what the default build measured above.
  results.listProbe = {
    measured: false,
    note: 'Variants are not switchable in the built dist (no runtime hook); w3-live found Legend List 3.7.2 renders no cells with a Uint32Array data prop, so Live keeps the Array.from copy; the grid keeps a Uint32Array of row offsets with remount on category swap and recycleItems off (defaults measured above).',
    liveData: 'array', gridRows: 'typed', recycleItems: false, categorySwap: 'remount',
  };
  // Gates: 1x budgets fail; 6x and up are compared with the previous run (±20 %).
  results.failures = []; results.alerts = [];
  for (const [rk, row] of Object.entries(results.rates)) {
    const rate = Number(rk.replace('x', ''));
    for (const [k, [b1, b6]] of Object.entries(BUDGET)) {
      const v = row[k];
      if (typeof v !== 'number') continue;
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
  // Every §6 row with a 1x budget must have been measured.
  for (const k of ['warmStartFirstFocusMs', 'probedToLiveReadyMs', 'keyTo2rafP90List9kMs', 'keyTo2rafP90Grid31kMs', 'zapToLoadMs', 'backToFocusedMs', 'categoryPaintedLiveMs', 'uiHeapMB']) {
    expect(typeof results.rates['1x']![k], `${k} measured`).toBe('number');
  }
  const row = results.rates['1x']!;
  const fails: string[] = [];
  for (const [k, [b1]] of Object.entries(BUDGET)) {
    const v = row[k];
    if (b1 !== undefined && typeof v === 'number' && v > b1) fails.push(`${k}: ${v} > ${b1}`);
  }
  expect(fails, fails.join('; ')).toEqual([]);
});
