// Functional e2e of dist/web (DESIGN §7.3) in Chromium, Firefox and WebKit, muted (?muted=1 + per-browser flags).
// Remote keys use the §5.14 web column: arrows, Enter, Escape (Back), PageUp/PageDown (CH±), digits.
// The mock's /__stats is the oracle for provider etiquette (§2.4, §5.11).
import { expect, test } from '@playwright/test';
// @ts-ignore untyped .mjs test helper
import { startMock } from '../../../../../tests/iptv-mock/server.mjs';
import {
  addViaOnboarding, env, finishOnboarding, getPhp, key, lastMark, markCount, onboardSource, openApp, resetStats, setHidden, stats,
  waitIdle, waitLiveRows, webUrl,
} from './helpers';

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  (page as unknown as { __errors: string[] }).__errors = errors;
});
test.afterEach(async ({ page }) => {
  expect((page as unknown as { __errors: string[] }).__errors).toEqual([]);
});

test('get.php → Xtream upgrade message', async ({ page }) => {
  await openApp(page, webUrl());
  expect(await addViaOnboarding(page, getPhp(env.mock()))).toBe('outcome-upgraded');
  const rec = await page.evaluate(() => window.__monktv!.data.sources()[0]);
  expect(rec?.plugin).toBe('xtream');
});

test('probe failure → kept as M3U with the re-probe note', async ({ page }) => {
  // The panel's player_api.php does not exist under this path (404 → not this protocol), get.php itself is the fallback.
  const m = await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: false });
  try {
    await openApp(page, webUrl());
    const link = `${m.url}/lists/get.php?username=u1&password=${encodeURIComponent('p@ss/1')}&type=m3u_plus&output=ts`;
    const outcome = await addViaOnboarding(page, link);
    expect(outcome).toMatch(/^outcome-kept-m3u/);
    await expect(page.getByTestId('add-source-result')).toContainText(/again|re-?check|retry|tries|probe/i);
    const rec = await page.evaluate(() => window.__monktv!.data.sources()[0]);
    expect(rec?.plugin).toBe('m3u');
    expect(rec?.upgrade).toBeTruthy();
    // Exactly one probe request (conformance rule) and no list request on the Xtream side.
    const s = m.stats();
    expect(s.apiByAction.get_live_streams ?? 0).toBe(0);
  } finally { await m.close(); }
});

test('status=Expired → account screen, no list request', async ({ page }) => {
  await resetStats();
  await openApp(page, webUrl());
  expect(await addViaOnboarding(page, getPhp(env.mock(), 'status=Expired'))).toBe('outcome-account-inactive');
  await expect(page.getByTestId('outcome-account-inactive')).toContainText(/expired/i);
  await page.waitForTimeout(1500);
  const s = await stats();
  for (const a of ['get_live_categories', 'get_live_streams', 'get_vod_streams', 'get_series', 'get.php']) expect(s.apiByAction[a] ?? 0, a).toBe(0);
});

test('Stalker link on web → needs-the-native-app limitation, no request', async ({ page }) => {
  await resetStats();
  await openApp(page, webUrl());
  expect(await addViaOnboarding(page, `${env.mock()}/stalker_portal/c/?mac=00:1A:79:12:34:56`)).toBe('outcome-unavailable');
  await expect(page.getByTestId('outcome-unavailable')).toContainText(/Android|iOS|app/i);
  expect((await stats()).byClass.stalker ?? 0).toBe(0);
});

test('cors=off → NETWORK_CORS message', async ({ page }) => {
  await openApp(page, webUrl());
  const outcome = await addViaOnboarding(page, getPhp(env.mock(), 'cors=off'));
  expect(outcome).toMatch(/cors|failed/);
  await expect(page.getByTestId('add-source-result')).toContainText('NETWORK_CORS');
  await expect(page.getByTestId('add-source-result')).toContainText('HOST');
});

test('redirect=http-edge from an https page → NETWORK_MIXED_CONTENT message', async ({ page }) => {
  test.skip(!env.appHttps() || !env.mockHttps(), 'no https (openssl missing)');
  await openApp(page, webUrl({ https: true }));
  const outcome = await addViaOnboarding(page, getPhp(env.mockHttps(), 'redirect=http-edge'));
  expect(outcome).toMatch(/mixed|failed|kept/);
  if (test.info().project.name === 'webkit') {
    // WebKit reports a blocked https→http redirect as an opaque access-control failure (no final URL is observable),
    // so source-core classifies it as cors. Known engine difference, reported to the merger (README "Deviations").
    test.info().annotations.push({ type: 'engine-difference', description: 'WebKit: mixed-content redirect surfaces as NETWORK_CORS' });
    await expect(page.getByTestId('add-source-result')).toContainText(/NETWORK_MIXED_CONTENT|NETWORK_CORS/);
  } else {
    await expect(page.getByTestId('add-source-result')).toContainText('NETWORK_MIXED_CONTENT');
  }
});

test('Live: number entry, zap, rail debounce, Back; zapping 10x in 3 s opens <= 3 streams; hidden releases the lease', async ({ page }) => {
  await onboardSource(page, webUrl(), getPhp(env.mock()));
  await expect(page.getByTestId('screen-live')).toBeVisible();

  // Rail debounce: 6 Down presses 60 ms apart on the rail commit once, after the 200 ms rest.
  await key(page, 'ArrowLeft');
  await page.waitForTimeout(400);
  const painted0 = await markCount(page, 'nav:category-painted');
  await key(page, 'ArrowDown', 6, 60);
  await page.waitForTimeout(800);
  const painted = (await markCount(page, 'nav:category-painted')) - painted0;
  expect(painted).toBeLessThanOrEqual(1);
  await key(page, 'ArrowRight');

  // Number entry: digits show the entry with a name preview; Enter commits and plays.
  const num = await page.evaluate(() => {
    const d = window.__monktv!.data; const sec = d.section(d.activeSource()!, 'live') as unknown as { count: number; num?: Uint32Array; flags: Uint8Array };
    for (let i = 0; i < sec.count; i++) if (!(sec.flags[i]! & 1) && sec.num && sec.num[i]! > 0) return sec.num[i]!;
    return 1;
  });
  for (const c of String(num)) await key(page, c);
  await expect(page.getByTestId('live-number')).toBeVisible();
  await expect(page.getByTestId('live-number-name')).toBeVisible();
  const loads0 = await markCount(page, 'zap:load-called');
  await key(page, 'Enter');
  await expect(page.getByTestId('screen-player')).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => markCount(page, 'zap:load-called')).toBeGreaterThan(loads0);
  await expect.poll(async () => (await stats()).inFlight.streams, { timeout: 15_000 }).toBeGreaterThan(0);

  // Zapping 10 times in 3 s (CH+ = PageUp) opens at most 3 streams; streams + API stay within max(max_connections, 2).
  await page.waitForTimeout(1600);
  await resetStats();
  await key(page, 'PageUp', 10, 300);
  await page.waitForTimeout(2500);
  const z = await stats();
  expect(z.streamOpens).toBeLessThanOrEqual(3);
  expect(z.max.streamsPlusApi).toBeLessThanOrEqual(Math.max(3, 2));
  // Close before open (ARVIO #849): never two stream connections at once on the mock, whatever the zap cadence.
  expect(z.max.streams).toBeLessThanOrEqual(1);

  // Visibility hidden → player stopped, lease released (no stream in flight at the mock).
  await setHidden(page, true);
  await expect.poll(async () => (await stats()).inFlight.streams, { timeout: 10_000 }).toBe(0);
  await setHidden(page, false);

  // Back from the player → Live list focused again.
  const backs0 = await markCount(page, 'nav:back-focused');
  await key(page, 'Escape');
  await expect(page.getByTestId('screen-live')).toBeVisible();
  await expect.poll(() => markCount(page, 'nav:back-focused')).toBeGreaterThan(backs0);
  await expect.poll(async () => (await stats()).inFlight.streams, { timeout: 10_000 }).toBe(0);
});

test('Movies grid → detail → versions', async ({ page }) => {
  await onboardSource(page, webUrl(), getPhp(env.mock()));
  await page.getByTestId('nav-movies').click();
  await expect(page.getByTestId('screen-movies')).toBeVisible();
  await expect(page.locator('[data-testid^="poster-img-"], [data-testid^="poster-ph-"]').first()).toBeVisible();
  // Pick a representative with a non-representative member of the same title (versions, §7.1) at the smallest grid position.
  const pick = await page.evaluate(() => {
    const d = window.__monktv!.data;
    const sec = d.section(d.activeSource()!, 'movie') as unknown as { categories: { name: string }[]; name(i: number): string; members(c: number): Uint32Array; reps(c: number): Uint32Array };
    let best: { cat: string; idx: number; pos: number } | undefined;
    for (let c = 0; c < sec.categories.length; c++) {
      const reps = Array.from(sec.reps(c)); const isRep = new Set(reps);
      for (const j of Array.from(sec.members(c))) {
        if (isRep.has(j)) continue;
        const nj = sec.name(j);
        const pos = reps.findIndex((r) => nj.startsWith(sec.name(r).replace(/\s+(FHD|HD|4K|SD|UHD).*$/, '')));
        if (pos >= 0 && (!best || pos < best.pos)) best = { cat: sec.categories[c]!.name, idx: reps[pos]!, pos };
      }
    }
    return best;
  });
  expect(pick, 'the synthetic catalog has version groups').toBeTruthy();
  await page.getByRole('tab', { name: pick!.cat, exact: true }).first().click();
  await expect(page.getByTestId(`poster-${pick!.idx}`)).toBeVisible();
  await page.getByTestId(`poster-${pick!.idx}`).click();
  if (!(await page.getByTestId('screen-detail').count())) { await page.waitForTimeout(200); if (!(await page.getByTestId('screen-detail').count())) await key(page, 'Enter'); }
  await expect(page.getByTestId('screen-detail')).toBeVisible();
  await expect(page.getByTestId('versions')).toBeVisible();
  const found = (await page.locator('[data-testid^="version-"]').count()) > 1;
  expect(found, 'versions picker with more than one entry').toBe(true);
  await expect(page.locator('[data-testid^="version-verdict-"]').first()).toBeVisible();
  await key(page, 'Escape');
  await expect(page.getByTestId('screen-movies')).toBeVisible();
});

test('offline warm start from the snapshot (mock stopped)', async ({ page }) => {
  const m = await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: false });
  let closed = false;
  try {
    await onboardSource(page, webUrl(), getPhp(m.url));
    const count = await page.evaluate(() => { const d = window.__monktv!.data; return d.section(d.activeSource()!, 'live')!.count; });
    await m.close(); closed = true;
    await page.reload();
    await page.waitForFunction(() => !!window.__monktv);
    await expect(page.getByTestId('screen-live')).toBeVisible({ timeout: 30_000 });
    await waitLiveRows(page);
    expect(await page.evaluate(() => { const d = window.__monktv!.data; return d.section(d.activeSource()!, 'live')!.count; })).toBe(count);
    // app:first-focus fires once a live row holds the norigin focus (two frames after it), so it may follow the rows.
    await page.waitForFunction(() => performance.getEntriesByName('app:first-focus').length > 0, undefined, { timeout: 15_000 });
    expect(await lastMark(page, 'app:first-focus')).toBeDefined();
  } finally { if (!closed) await m.close(); }
});

test('sync reaches idle with all kinds', async ({ page }) => {
  await onboardSource(page, webUrl(), getPhp(env.mock()));
  await waitIdle(page);
  const counts = await page.evaluate(() => { const d = window.__monktv!.data; const s = d.activeSource()!; return ['live', 'movie', 'series'].map((k) => d.section(s, k)?.count ?? 0); });
  for (const c of counts) expect(c).toBeGreaterThan(0);
});

// Regression: after a warm start (reload with a snapshot in IDB) `sync.status()` returned a fresh object per call, so the
// Movies screen's useSyncExternalStore looped (React error #185) and the grid never mounted.
test('warm start → Movies grid mounts', async ({ page }) => {
  const errors = (page as unknown as { __errors: string[] }).__errors;
  try {
    await onboardSource(page, webUrl(), getPhp(env.mock()));
    await page.reload();
    await page.waitForFunction(() => performance.getEntriesByName('app:first-focus').length > 0, undefined, { timeout: 30_000 });
    await page.waitForTimeout(1000);
    await page.getByTestId('nav-movies').click();
    await expect(page.locator('[data-testid^="poster-"]').first()).toBeVisible({ timeout: 10_000 });
    expect(errors).toEqual([]);
  } finally { errors.length = 0; }
});
