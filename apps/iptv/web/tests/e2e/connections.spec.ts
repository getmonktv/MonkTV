// Provider connection audit (DESIGN §2.4, §5.11, §5.12; ARVIO #849 / #866 / #867 review points). Muted Chromium against
// the synthetic mock; the mock's stream timeline (/__stats `streams`: open/close per stream, HLS sessions with their last
// request) is the oracle. Each account runs the same scenarios; every scenario records the provider requests, the
// maximum number of concurrent stream connections and every overlap (a stream opened while another one was still open).
// Results: test-results/connections.json (outside Playwright's outputDir, which is wiped per run) (+ a table on stdout). The audit never fails on a measurement, it records it;
// `CONN_STRICT=1` turns the invariants (max ≤ allowance, no overlap, no stream while browsing) into assertions.
//   pnpm exec playwright test -c apps/iptv/web/tests/e2e/playwright.config.ts --project=connections
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-ignore untyped .mjs test helper
import { startMock } from '../../../../../tests/iptv-mock/server.mjs';
import { addViaOnboarding, finishOnboarding, getPhp, key, openApp, waitIdle, waitLiveRows, webUrl, PASS, USER } from './helpers';

const STRICT = process.env.CONN_STRICT === '1';
const OUT = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../../../test-results/connections.json');
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** Stream timeline entry; `closed`: the client closed it while the panel still counts it (tslag), `last` = that close. */
interface Tl { id: number; kind: string; port: number; method?: string; range?: string | null; hls?: boolean; closed?: boolean; t0: number; t1: number | null; last: number; reqs: number }
interface Req { t: number; cls: string; action?: string; status?: number }
interface Mock { url: string; url2: string; ports: { http: number; http2: number }; stats(): { streams: Tl[]; requests: Req[] }; reset(): void; close(): Promise<void> }
interface BrowserReq { t: number; method: string; cls: string; range: boolean }
interface Row {
  account: string; scenario: string; ms: number; apiReq: number; apiByAction: Record<string, number>; streamOpens: number; streamDenied: number;
  hlsPlaylists: number; hlsSegments: number; vodRequests: number; logos: number; headProbes: number; providerReq: number;
  streams: string[]; maxConcServer: number; maxConcClient: number; overlaps: { newId: number; oldId: number; ms: number; clientMs: number }[]; openAtEnd: number;
  playback: string[]; notes: string[];
}

/** `lag`: the mock's panel release lag for TS/progressive streams (tslag, ms), as measured on the real panel. */
interface Account { id: string; kind: 'xtream' | 'm3u'; maxcons: number; output: 'ts' | 'm3u8'; enforce?: boolean; lag?: number }
const ACCOUNTS: Account[] = [
  { id: 'xtream-max1-ts', kind: 'xtream', maxcons: 1, output: 'ts' },
  { id: 'xtream-max3-hls', kind: 'xtream', maxcons: 3, output: 'm3u8' },
  { id: 'm3u-ts', kind: 'm3u', maxcons: 1, output: 'ts' },
  { id: 'm3u-hls', kind: 'm3u', maxcons: 1, output: 'm3u8' },
  { id: 'xtream-max1-hls', kind: 'xtream', maxcons: 1, output: 'm3u8' },
  { id: 'xtream-max3-ts', kind: 'xtream', maxcons: 3, output: 'ts' },
];
const ONLY = process.env.CONN_ACCOUNTS ? process.env.CONN_ACCOUNTS.split(',') : undefined;

function link(m: Mock, a: Account, base = m.url, extraToggles = ''): string {
  const tg = [`maxcons=${a.maxcons}`, a.enforce ? `maxconn=${a.maxcons}` : '', a.lag ? `tslag=${a.lag}` : '', extraToggles].filter(Boolean).join(';');
  if (a.kind === 'xtream') return getPhp(base, tg, a.output);
  return `${base}/x/${tg}/lists/catalog.m3u?output=${a.output}`;
}

// ---------- measurement ----------
class Recorder {
  t0 = 0;
  browser: BrowserReq[] = [];
  playback: { t: number; s: string }[] = [];
  rows: Row[] = [];
  constructor(public m: Mock, public account: Account) {}
  now(): number { return Date.now() - this.t0; }
  reset(): void { this.m.reset(); this.t0 = Date.now(); this.browser = []; this.playback = []; }
  attach(ctx: BrowserContext): void {
    const ports = new Set([String(this.m.ports.http), String(this.m.ports.http2)]);
    ctx.on('request', (r) => {
      let u: URL; try { u = new URL(r.url()); } catch { return; }
      if (!ports.has(u.port) || u.pathname.startsWith('/__')) return;
      const p = u.pathname.replace(/^\/x\/[^/]+/, '');
      const cls = /^\/(tmdb|cinemeta|subs)\//.test(p) ? 'meta' : p.startsWith('/logos/') ? 'logo' : p.endsWith('/player_api.php') ? `api:${u.searchParams.get('action') || 'auth'}`
        : p.endsWith('/get.php') ? 'api:get.php' : p.endsWith('/xmltv.php') ? 'api:xmltv' : p.startsWith('/lists/') ? 'list' : p.startsWith('/hlsr/') ? 'segment'
          : p.endsWith('.m3u8') ? 'playlist' : /^\/(movie|series)\//.test(p) ? 'vod' : /^\/live\//.test(p) ? 'live' : 'other';
      this.browser.push({ t: this.now(), method: r.method(), cls, range: !!r.headers()['range'] });
    });
  }
  async watchPlayback(page: Page): Promise<void> {
    await page.exposeFunction('__connPb', (s: string) => { const l = this.playback[this.playback.length - 1]; if (!l || l.s !== s) this.playback.push({ t: this.now(), s }); }).catch(() => undefined);
    await page.evaluate(() => {
      const w = window as unknown as { __connPbOn?: boolean; __connPb(s: string): void };
      if (w.__connPbOn) return; w.__connPbOn = true;
      const pb = window.__monktv!.playback as unknown as { on(cb: (s: { status: string; layout: string; error: { code: string } | null }) => void): void };
      pb.on((s) => w.__connPb(`${s.status}/${s.layout}${s.error ? `/${s.error.code}` : ''}`));
    });
  }
  /** Measures [a, now] (stream connections touching the window, requests issued in it). */
  record(scenario: string, a: number, notes: string[] = []): Row {
    const b = this.now();
    const st = this.m.stats();
    const inWin = (t: number) => t >= a && t <= b;
    const serverEnd = (s: Tl) => s.t1 ?? Infinity;
    const clientEnd = (s: Tl) => (s.hls || s.closed ? Math.min(s.last, serverEnd(s)) : serverEnd(s));
    const touching = st.streams.filter((s) => s.t0 <= b && serverEnd(s) >= a);
    const opened = st.streams.filter((s) => inWin(s.t0));
    const maxConc = (end: (s: Tl) => number) => {
      const ev: [number, number][] = [];
      for (const s of touching) { ev.push([Math.max(s.t0, a), 1]); ev.push([Math.min(end(s) === s.t0 ? s.t0 + 1 : end(s), b + 1), -1]); }
      ev.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
      let c = 0, mx = 0; for (const [, d] of ev) { c += d; mx = Math.max(mx, c); } return mx;
    };
    const overlaps: Row['overlaps'] = [];
    for (const s of opened) for (const o of touching) {
      if (o === s || o.t0 > s.t0 || (o.t0 === s.t0 && o.id > s.id)) continue;
      const se = Math.min(serverEnd(o), b), ce = Math.min(clientEnd(o), b);
      if (se > s.t0) overlaps.push({ newId: s.id, oldId: o.id, ms: se - s.t0, clientMs: Math.max(0, ce - s.t0) });
    }
    const reqs = st.requests.filter((r) => inWin(r.t));
    const apiReqs = reqs.filter((r) => ['player_api', 'get.php', 'xmltv.php', 'stalker', 'list'].includes(r.cls));
    const apiByAction: Record<string, number> = {};
    for (const r of apiReqs) apiByAction[r.action ?? r.cls] = (apiByAction[r.action ?? r.cls] ?? 0) + 1;
    const br = this.browser.filter((r) => inWin(r.t));
    const n = (c: string) => br.filter((r) => r.cls === c).length;
    const row: Row = {
      account: this.account.id, scenario, ms: b - a, apiReq: apiReqs.length, apiByAction,
      streamOpens: opened.length, streamDenied: reqs.filter((r) => r.cls === 'stream' && r.status !== undefined).length,
      hlsPlaylists: n('playlist'), hlsSegments: n('segment'), vodRequests: n('vod'), logos: n('logo'), headProbes: br.filter((r) => r.method === 'HEAD').length,
      providerReq: br.filter((r) => r.cls !== 'meta').length,
      streams: touching.map((s) => `#${s.id} ${s.kind}${s.method && s.method !== 'GET' ? ` ${s.method}` : ''}${s.range ? ` ${s.range}` : ''} ${s.t0 - a}→${s.t1 === null ? 'open' : s.t1 - a}${s.hls ? ` last ${s.last - a} reqs ${s.reqs}` : ''}`),
      maxConcServer: maxConc(serverEnd), maxConcClient: maxConc(clientEnd), overlaps,
      openAtEnd: st.streams.filter((s) => s.t1 === null).length,
      playback: this.playback.filter((p) => inWin(p.t)).map((p) => `${p.t - a}:${p.s}`).slice(0, 40), notes,
    };
    this.rows.push(row);
    if (row.streams.length) console.log(`[conn]   streams: ${row.streams.join(' ; ')}`);
    console.log(`[conn] ${row.account} | ${scenario} | req ${row.providerReq} (api ${row.apiReq}) | opens ${row.streamOpens} | max ${row.maxConcServer}/${row.maxConcClient} | overlaps ${overlaps.map((o) => `#${o.oldId}→#${o.newId} ${o.ms}ms(client ${o.clientMs})`).join(',') || '-'} | open@end ${row.openAtEnd} ${notes.join('; ')}`);
    return row;
  }
}

// ---------- UI drivers ----------
const pbState = (page: Page) => page.evaluate(() => window.__monktv!.playback.state() as unknown as { status: string; layout: string; error: { code: string } | null; ref?: { kind: string } });
async function waitPlaying(page: Page, timeout = 20_000): Promise<string> {
  const end = Date.now() + timeout;
  let s = await pbState(page);
  while (Date.now() < end) { s = await pbState(page); if (s.status === 'playing' || s.status === 'error') break; await page.waitForTimeout(200); }
  return `${s.status}${s.error ? `/${s.error.code}` : ''}`;
}
async function waitStreamsClosed(r: Recorder, timeout: number): Promise<number> {
  const a = Date.now();
  while (Date.now() - a < timeout) {
    const open = r.m.stats().streams.filter((s) => s.t1 === null && !s.closed && (!s.hls || r.now() - s.last < 2500));
    if (!open.length) return Date.now() - a;
    await new Promise((ok) => setTimeout(ok, 100));
  }
  return -1;
}
async function gotoSection(page: Page, id: string): Promise<void> {
  await page.getByTestId(`nav-${id}`).click();
  await expect(page.getByTestId(`screen-${id}`)).toBeVisible({ timeout: 15_000 });
}
async function playLiveRow(page: Page, pos: number): Promise<string> {
  // Rows are virtualised (LegendList) and the screen restores its last position: take the pos-th rendered row.
  const id = (await page.locator('[data-testid^="live-row-"]').nth(pos).getAttribute('data-testid'))!;
  await clickRow(page, id);
  return id;
}
async function clickRow(page: Page, id: string): Promise<void> {
  const row = page.getByTestId(id);
  await row.scrollIntoViewIfNeeded().catch(() => undefined);
  await row.click();
}
/** A movie representative with other versions of the same title (as functional.spec.ts). */
async function pickVersioned(page: Page): Promise<{ cat: string; idx: number } | undefined> {
  return page.evaluate(() => {
    const d = window.__monktv!.data;
    const sec = d.section(d.activeSource()!, 'movie') as unknown as { categories: { name: string }[]; name(i: number): string; members(c: number): Uint32Array; reps(c: number): Uint32Array } | undefined;
    if (!sec) return undefined;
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
}
async function openMovieDetail(page: Page, pick: { cat: string; idx: number }): Promise<void> {
  await gotoSection(page, 'movies');
  await page.getByRole('tab', { name: pick.cat, exact: true }).first().click();
  await expect(page.getByTestId(`poster-${pick.idx}`)).toBeVisible();
  await page.getByTestId(`poster-${pick.idx}`).click();
  if (!(await page.getByTestId('screen-detail').count())) { await page.waitForTimeout(300); if (!(await page.getByTestId('screen-detail').count())) await key(page, 'Enter'); }
  await expect(page.getByTestId('screen-detail')).toBeVisible();
}
async function addSourceInSettings(page: Page, l: string): Promise<string> {
  await gotoSection(page, 'settings');
  await page.getByTestId('settings-tab-sources').click();
  await page.getByTestId('sources-add').click();
  await page.getByTestId('field-paste').fill(l);
  await page.getByTestId('action-submit').click();
  await expect(page.getByTestId('add-source-result')).toBeVisible({ timeout: 60_000 });
  const outcome = (await page.locator('[data-testid^="outcome-"]').first().getAttribute('data-testid')) ?? '';
  if (await page.getByTestId('action-done').count()) await page.getByTestId('action-done').click();
  return outcome;
}

// ---------- scenarios ----------
async function runAccount(page: Page, ctx: BrowserContext, a: Account): Promise<Row[]> {
  const m = (await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: false })) as Mock;
  const r = new Recorder(m, a);
  r.attach(ctx);
  await ctx.route('https://image.tmdb.org/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 }));
  const step = async (name: string, fn: (notes: string[]) => Promise<void>) => {
    const notes: string[] = [];
    const t = r.now();
    try { await fn(notes); } catch (e) { notes.push(`ERROR ${String((e as Error).message ?? e).split('\n').filter((l) => /\S/.test(l)).slice(0, 6).join(' | ').slice(0, 600)}`); }
    const row = r.record(name, t, notes);
    if (STRICT) {
      expect.soft(row.maxConcServer, `${a.id} ${name}: concurrent streams`).toBeLessThanOrEqual(Math.max(1, a.kind === 'xtream' ? a.maxcons : 1));
      expect.soft(row.overlaps.filter((o) => o.clientMs > 0), `${a.id} ${name}: overlaps`).toEqual([]);
    }
    return row;
  };
  try {
    // 1. Cold onboarding + full browse of all sections, no play.
    r.reset();
    await openApp(page, webUrl());
    await r.watchPlayback(page);
    const cold = await step('cold onboarding + sync', async (notes) => {
      const outcome = await addViaOnboarding(page, link(m, a));
      notes.push(outcome);
      await finishOnboarding(page);
      await waitLiveRows(page);
      await waitIdle(page);
    });
    if (STRICT && a.kind === 'xtream') {
      // R6: one user_info (the first sync reuses the probe's answer) and one XMLTV download per source.
      expect.soft(cold.apiByAction['auth'] ?? 0, `${a.id}: onboarding user_info requests`).toBeLessThanOrEqual(1);
      expect.soft(cold.apiByAction['xmltv.php'] ?? 0, `${a.id}: onboarding XMLTV downloads`).toBeLessThanOrEqual(1);
    }
    const browse = await step('browse all sections (no play)', async (notes) => {
      await key(page, 'ArrowLeft'); await key(page, 'ArrowDown', 6, 120); await key(page, 'ArrowRight'); // rail moves
      await key(page, 'ArrowDown', 15, 80); // channel list focus moves
      await page.waitForTimeout(800);
      for (const id of ['home', 'guide', 'movies', 'series', 'search', 'live']) {
        if (!(await page.getByTestId(`nav-${id}`).count())) { notes.push(`no nav-${id}`); continue; }
        await gotoSection(page, id).catch((e) => notes.push(`${id}: ${String(e).slice(0, 60)}`));
        await page.waitForTimeout(600);
        if (id === 'movies' || id === 'series') {
          const tabs = page.getByTestId(`screen-${id}`).getByRole('tab');
          const n = Math.min(await tabs.count(), 4);
          for (let k = 0; k < n; k++) { await tabs.nth(k).click().catch(() => undefined); await page.waitForTimeout(250); }
          await key(page, 'ArrowDown', 6, 80); await key(page, 'ArrowRight', 4, 80);
        }
        if (id === 'guide') { await key(page, 'ArrowDown', 6, 80); await key(page, 'ArrowRight', 4, 80); }
      }
      await page.waitForTimeout(1500);
    });
    if (STRICT) expect.soft(browse.streamOpens, `${a.id}: browsing opens no stream`).toBe(0);

    // 2. Movie detail with several versions; focus moves over the versions.
    const pick = await pickVersioned(page);
    await step('movie detail: focus over versions', async (notes) => {
      if (!pick) { notes.push('no versioned movie in this catalog'); return; }
      await openMovieDetail(page, pick);
      const vs = page.locator('[data-testid^="version-"]:not([data-testid^="version-verdict-"])');
      const n = await vs.count();
      notes.push(`${n} versions`);
      for (let k = 0; k < n; k++) { await vs.nth(k).focus().catch(() => undefined); await page.waitForTimeout(150); }
      await key(page, 'ArrowRight', 4, 150); await key(page, 'ArrowLeft', 4, 150);
      for (let k = 0; k < n; k++) { await vs.nth(k).click().catch(() => undefined); await page.waitForTimeout(150); } // select each (no play)
      await page.waitForTimeout(1500);
    });

    // 3. Switch versions during playback: play version 0, back, select version 1, play; then version 2 straight away.
    await step('movie: play v1 → back → play v2 → back → play v3 fast', async (notes) => {
      if (!pick) { notes.push('no versioned movie'); return; }
      const vs = page.locator('[data-testid^="version-"]:not([data-testid^="version-verdict-"])');
      const n = await vs.count();
      for (let k = 0; k < Math.min(n, 3); k++) {
        await vs.nth(k).click();
        await page.getByTestId('movie-play').or(page.getByTestId('movie-resume')).first().click();
        await expect(page.getByTestId('screen-player')).toBeVisible();
        notes.push(`v${k + 1}:${await waitPlaying(page, 12_000)}`);
        await page.waitForTimeout(k < 2 ? 2500 : 300);
        await key(page, 'Escape');
        await expect(page.getByTestId('screen-detail')).toBeVisible();
      }
      const c = await waitStreamsClosed(r, 8000);
      notes.push(c >= 0 ? `closed ${c}ms after back` : 'stream still open 8 s after back');
    });

    // 4. Resume a movie (stored position > 60 s: the fixture is 20 s, so this also covers a position past the end).
    await step('movie: resume prompt → resume', async (notes) => {
      if (!pick) { notes.push('no versioned movie'); return; }
      await page.evaluate(async (idx) => {
        const d = window.__monktv!.data as unknown as { activeSource(): string; row(s: string, k: string, i: number): Promise<{ ref: { source: string; rid: unknown } }>; user: { setProgress(k: string, p: object): Promise<void> } };
        const row = await d.row(d.activeSource(), 'movie', idx);
        await d.user.setProgress(`${row.ref.source}|movie|${String(row.ref.rid)}`, { pos: 12, dur: 20, at: Date.now() });
      }, pick.idx);
      const vs = page.locator('[data-testid^="version-"]:not([data-testid^="version-verdict-"])');
      if (await vs.count()) await vs.first().click();
      await key(page, 'Escape'); await openMovieDetail(page, pick);
      const prompt = await page.getByTestId('movie-resume').count();
      notes.push(prompt ? 'resume prompt shown' : 'no resume prompt (pos 12 < 60 s threshold)');
      await page.getByTestId('movie-resume').or(page.getByTestId('movie-play')).first().click();
      await expect(page.getByTestId('screen-player')).toBeVisible();
      notes.push(await waitPlaying(page, 12_000));
      await page.waitForTimeout(3000);
      await key(page, 'ArrowRight', 3, 300); // seeks
      await page.waitForTimeout(2000);
      await key(page, 'Escape');
      const c = await waitStreamsClosed(r, 8000);
      notes.push(c >= 0 ? `closed ${c}ms after back` : 'stream still open 8 s after back');
    });

    // 5. Play a live channel.
    await gotoSection(page, 'live');
    await waitLiveRows(page);
    await step('play live channel', async (notes) => {
      await playLiveRow(page, 2);
      await expect(page.getByTestId('screen-player')).toBeVisible({ timeout: 15_000 });
      notes.push(await waitPlaying(page));
      await page.waitForTimeout(5000);
    });

    // 6. Rapid zaps ×6 with Up/Down at three cadences.
    for (const [gap, label] of [[100, 'faster than debounce'], [700, 'inside the burst window'], [2000, 'isolated']] as const) {
      await step(`zap ×6 Up/Down @${gap}ms (${label})`, async (notes) => {
        const seq = ['ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowUp', 'ArrowUp'];
        for (const k of seq) { await page.keyboard.press(k); await page.waitForTimeout(gap); }
        notes.push(await waitPlaying(page));
        await page.waitForTimeout(3000);
      });
    }

    // 7. Track / channel / guide menus during playback.
    await step('menus during playback (audio, subs, channels, recent, guide)', async (notes) => {
      // Each menu opens, then Back closes it (Back inside an overlay only closes the overlay).
      for (const k of ['F3', 'F4', 'ArrowLeft', 'ArrowRight', 'g']) { await page.keyboard.press(k); await page.waitForTimeout(700); await key(page, 'Escape'); await page.waitForTimeout(300); }
      await expect(page.getByTestId('screen-player')).toBeVisible();
      notes.push(`after menus: ${await waitPlaying(page, 2000)}`);
      await page.waitForTimeout(1500);
    });
    await step('pick another channel from the channels overlay', async (notes) => {
      await page.keyboard.press('ArrowLeft');
      const opt = page.locator('[data-testid^="player-opt-"]');
      await expect(opt.first()).toBeVisible({ timeout: 5000 });
      await opt.nth(Math.min(3, (await opt.count()) - 1)).click();
      notes.push(await waitPlaying(page));
      await page.waitForTimeout(3000);
    });

    // 8. Background sync + EPG during playback.
    await step('sync refresh + guide during playback', async (notes) => {
      const p = page.evaluate(() => { const d = window.__monktv!.data as unknown as { activeSource(): string; sync: { refresh(s: string): Promise<void> } }; return d.sync.refresh(d.activeSource()); });
      await page.keyboard.press('g');
      await Promise.race([p, page.waitForTimeout(25_000)]);
      await key(page, 'Escape'); // close the guide overlay
      notes.push(`after refresh: ${await waitPlaying(page, 2000)}`);
      await page.waitForTimeout(2000);
    });

    // 9. Dropped connection: all streams dropped once; then a 4 s outage.
    await step('drop stream (single drop)', async (notes) => {
      await fetch(`${m.url}/__drop`);
      await page.waitForTimeout(12_000);
      notes.push(`after drop: ${await waitPlaying(page, 2000)}`);
    });
    await step('drop + 4 s outage', async (notes) => {
      await fetch(`${m.url}/__drop?down=4000`);
      await page.waitForTimeout(15_000);
      notes.push(`after outage: ${await waitPlaying(page, 2000)}`);
    });

    await step('drop again (later incident in the same session)', async (notes) => {
      await page.waitForTimeout(3000);
      await fetch(`${m.url}/__drop`);
      await page.waitForTimeout(12_000);
      notes.push(`after drop: ${await waitPlaying(page, 2000)}`);
    });

    // 10. Leave the player: the stream must close.
    await step('leave player (Back)', async (notes) => {
      if ((await pbState(page)).status !== 'playing') { await key(page, 'Escape'); await waitLiveRows(page); await playLiveRow(page, 2); await expect(page.getByTestId('screen-player')).toBeVisible(); await waitPlaying(page); await page.waitForTimeout(2000); notes.push('restarted first'); }
      const t = Date.now();
      await key(page, 'Escape');
      if (await page.getByTestId('screen-player').count()) { notes.push('first Back closed an overlay'); await key(page, 'Escape'); }
      await expect(page.getByTestId('screen-live')).toBeVisible();
      const c = await waitStreamsClosed(r, 10_000);
      notes.push(c >= 0 ? `closed ≤${c}ms after Back (poll 100 ms; Back at +${t - t}ms)` : 'still open 10 s after Back');
      await page.waitForTimeout(1000);
    });

    let previewsOn = false;
    // 11. Preview pane → fullscreen → back to preview → leave Live.
    await step('preview → fullscreen → preview → leave Live', async (notes) => {
      await gotoSection(page, 'settings');
      await page.getByTestId('settings-tab-player').click();
      notes.push(`toggle before: ${(await page.getByTestId('player-previews').textContent())?.trim()}`);
      await page.getByTestId('player-previews').click();
      previewsOn = true;
      await gotoSection(page, 'live');
      await waitLiveRows(page);
      const id = await playLiveRow(page, 4); // first OK: preview
      notes.push(`preview: ${await waitPlaying(page)}`);
      await page.waitForTimeout(2500);
      await clickRow(page, id); // second OK on the same row: fullscreen
      await expect(page.getByTestId('screen-player')).toBeVisible({ timeout: 10_000 });
      notes.push(`full: ${await waitPlaying(page)}`);
      await page.waitForTimeout(2500);
      await key(page, 'Escape'); // back to preview
      await expect(page.getByTestId('screen-live')).toBeVisible();
      await page.waitForTimeout(2500);
      notes.push(`back: ${(await pbState(page)).status}/${(await pbState(page)).layout}`);
      // Feed switch in preview (variant groups): F2 on rows until a feed picker opens, then pick the 2nd feed.
      let fed = false;
      for (let k = 0; k < 25 && !fed; k++) {
        await page.keyboard.press('F2');
        await page.waitForTimeout(120);
        if (await page.getByTestId('live-feeds').count()) {
          const f = page.locator('[data-testid^="live-feed-"]');
          if ((await f.count()) > 1) { await f.nth(1).click(); fed = true; notes.push(`feed switch: ${await waitPlaying(page)}`); await page.waitForTimeout(2500); } else await key(page, 'Escape');
        } else await page.keyboard.press('ArrowDown');
      }
      if (!fed) notes.push('no feed picker found in the first 25 rows');
      await gotoSection(page, 'movies');
      const c = await waitStreamsClosed(r, 10_000);
      notes.push(c >= 0 ? `closed ${c}ms after leaving Live` : 'still open 10 s after leaving Live');
    });
    if (previewsOn) {
      if (await page.getByTestId('screen-player').count()) await key(page, 'Escape');
      await gotoSection(page, 'settings');
      await page.getByTestId('settings-tab-player').click();
      await page.getByTestId('player-previews').click();
      previewsOn = false;
    }

    // 12. Duplicate playlists of the same account: the same link again, and the same account behind a cross-host redirect.
    await step('duplicate playlist + redirect: add, browse, play A then B', async (notes) => {
      notes.push(`same link: ${await addSourceInSettings(page, link(m, a))}`);
      notes.push(`redirect: ${await addSourceInSettings(page, link(m, a, m.url, 'redirect=cross-host'))}`);
      const ids = await page.evaluate(() => window.__monktv!.data.sources().map((s) => s.id));
      notes.push(`${ids.length} sources`);
      await waitIdle(page).catch(() => notes.push('sync not idle'));
      const before = r.m.stats().streams.length;
      // browse each source without playing
      for (const id of ids) { await page.evaluate((x) => (window.__monktv!.data as unknown as { setActiveSource(s: string): void }).setActiveSource(x), id); await gotoSection(page, 'live'); await waitLiveRows(page).catch(() => undefined); await page.waitForTimeout(800); }
      notes.push(`browse opened ${r.m.stats().streams.length - before}`);
      // play from the first source, then switch to the last one and play there right away
      for (const id of [ids[0]!, ids[ids.length - 1]!]) {
        await page.evaluate((x) => (window.__monktv!.data as unknown as { setActiveSource(s: string): void }).setActiveSource(x), id);
        await gotoSection(page, 'live'); await waitLiveRows(page);
        await playLiveRow(page, 1);
        await expect(page.getByTestId('screen-player')).toBeVisible({ timeout: 15_000 });
        notes.push(`${id.slice(0, 6)}: ${await waitPlaying(page)}`);
        await page.waitForTimeout(2500);
        // Leave via the section menu instead of Back on the first source, so the switch happens with the old stream still up.
        if (id === ids[0]) { await key(page, 'Escape'); }
      }
      await key(page, 'Escape');
      const c = await waitStreamsClosed(r, 10_000);
      notes.push(c >= 0 ? `closed ${c}ms after Back` : 'still open 10 s after Back');
    });

    // 13. Hidden page (lifecycle) while playing, then shown.
    await step('hide while playing → show', async (notes) => {
      await playLiveRow(page, 3);
      await expect(page.getByTestId('screen-player')).toBeVisible({ timeout: 15_000 });
      notes.push(await waitPlaying(page));
      await page.waitForTimeout(2000);
      await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
      const c = await waitStreamsClosed(r, 10_000);
      notes.push(c >= 0 ? `closed ${c}ms after hidden` : 'still open 10 s after hidden');
      await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
      notes.push(`shown: ${await waitPlaying(page)}`);
      await page.waitForTimeout(2000);
      await key(page, 'Escape');
      await waitStreamsClosed(r, 10_000);
    });
  } finally {
    await m.close();
  }
  return r.rows;
}

test.describe.configure({ mode: 'serial' });
const all: Row[] = [];
for (const a of ACCOUNTS) {
  if (ONLY && !ONLY.includes(a.id)) continue;
  test(`connections: ${a.id}`, async ({ page, context }) => {
    test.setTimeout(600_000);
    page.on('pageerror', (e) => console.log(`[conn] pageerror ${String(e).slice(0, 200)}`));
    const rows = await runAccount(page, context, a);
    all.push(...rows);
    mkdirSync(resolve(OUT, '..'), { recursive: true });
    const prev = existsSync(OUT) ? (JSON.parse(readFileSync(OUT, 'utf8')) as Row[]).filter((x) => x.account !== a.id) : [];
    writeFileSync(OUT, JSON.stringify([...prev, ...rows], null, 1));
  });
}

// Strict panel: the mock refuses a stream (HTTP 458) while max_connections streams are open, so every overlap becomes a
// user-visible failure. Also: the account already full (another device holds the only connection) and the reconnect
// budget across several drops of one long session.
async function runEnforced(page: Page, ctx: BrowserContext, a: Account): Promise<Row[]> {
  const m = (await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: false })) as Mock;
  const r = new Recorder(m, a);
  r.attach(ctx);
  await ctx.route('https://image.tmdb.org/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 }));
  const step = async (name: string, fn: (notes: string[]) => Promise<void>, o: { other?: number } = {}) => {
    const notes: string[] = []; const t = r.now();
    try { await fn(notes); } catch (e) { notes.push(`ERROR ${String((e as Error).message ?? e).split('\n').filter((l) => /\S/.test(l)).slice(0, 4).join(' | ').slice(0, 400)}`); }
    const row = r.record(name, t, notes);
    if (STRICT) {
      // Never two streams of this device on the line (the strict panel refuses the second one with 458), no overlap.
      expect.soft(row.maxConcServer, `${a.id} ${name}: concurrent streams`).toBeLessThanOrEqual(1 + (o.other ?? 0));
      expect.soft(row.overlaps.filter((x) => x.clientMs > 0), `${a.id} ${name}: overlaps`).toEqual([]);
      expect.soft(notes.filter((n) => n.startsWith('ERROR')), `${a.id} ${name}: step errors`).toEqual([]);
    }
    return row;
  };
  const strictNote = (row: Row, re: RegExp, what: string) => { if (STRICT) expect.soft(row.notes.join(' ; '), `${a.id} ${row.scenario}: ${what}`).toMatch(re); };
  try {
    r.reset();
    await openApp(page, webUrl());
    await r.watchPlayback(page);
    await step('cold onboarding + sync', async (notes) => {
      notes.push(await addViaOnboarding(page, link(m, a)));
      await finishOnboarding(page); await waitLiveRows(page); await waitIdle(page);
    });
    await step('play live channel', async (notes) => {
      await playLiveRow(page, 2);
      await expect(page.getByTestId('screen-player')).toBeVisible({ timeout: 15_000 });
      notes.push(await waitPlaying(page)); await page.waitForTimeout(3000);
    });
    for (const gap of [2000, 700]) {
      const z = await step(`zap ×6 @${gap}ms`, async (notes) => {
        for (const k of ['ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowUp', 'ArrowUp']) { await page.keyboard.press(k); await page.waitForTimeout(gap); }
        await page.waitForTimeout(8000);
        notes.push(`after 8 s: ${await waitPlaying(page, 1000)}`);
      });
      // The stream opens at once, so a panel that still counts the closed one (tslag) may refuse it: one retry, 4 s later.
      strictNote(z, /after 8 s: playing$/, 'the last zap plays on a strict max-1 panel, at the latest with its one retry');
    }
    // Recovery budget: 3 automatic reconnects per channel in 5 minutes; the 4th drop ends with the error screen (Retry).
    for (let k = 1; k <= 4; k++) {
      const d = await step(`drop #${k} in the same session`, async (notes) => {
        if ((await pbState(page)).status !== 'playing') {
          if (!(await page.getByTestId('screen-player').count())) { await waitLiveRows(page); await playLiveRow(page, 2); }
          notes.push(`restart: ${await waitPlaying(page)}`); await page.waitForTimeout(2000);
        }
        await fetch(`${m.url}/__drop`);
        await page.waitForTimeout(14_000);
        notes.push(`after drop: ${await waitPlaying(page, 1000)}`);
      });
      strictNote(d, k <= 3 ? /after drop: playing$/ : /after drop: error\/NETWORK_/, k <= 3 ? 'bounded recovery reconnects' : 'budget spent: error screen');
    }
    await key(page, 'Escape');
    if (await page.getByTestId('screen-player').count()) await key(page, 'Escape');
    await waitStreamsClosed(r, 8000);
    // A cold tune: this device closed its last stream over 30 s ago (COLD_START_MS: no check inside that window).
    await page.waitForTimeout(31_000);
    // Another device holds the only connection (a raw client streaming the same account), then this device plays.
    const full = await step('account full (other device streaming) → play', async (notes) => {
      const ids = await (await fetch(`${m.url}/player_api.php?username=${USER}&password=${encodeURIComponent(PASS)}&action=get_live_streams`)).json() as { stream_id: number }[];
      const ac = new AbortController();
      const other = await fetch(`${m.url}/x/maxconn=${a.maxcons}/live/${encodeURIComponent(USER)}/${encodeURIComponent(PASS)}/${ids[ids.length - 1]!.stream_id}.ts`, { signal: ac.signal });
      const rd = other.body!.getReader(); void (async () => { try { for (;;) { const x = await rd.read(); if (x.done) break; } } catch { /* aborted */ } })();
      await page.waitForTimeout(500);
      await waitLiveRows(page);
      await playLiveRow(page, 5);
      await page.waitForTimeout(12_000);
      const s = await pbState(page);
      notes.push(`state ${s.status}${s.error ? `/${s.error.code}` : ''} ${JSON.stringify((s.error as unknown as { params?: unknown } | null)?.params ?? null)}`);
      notes.push(`other device still connected: ${m.stats().streams.filter((x) => x.t1 === null).length >= 1}`);
      notes.push(`retry button: ${await page.getByTestId('player-retry').count()}, play anyway: ${await page.getByTestId('player-play-anyway').count()}`);
      ac.abort();
      await page.waitForTimeout(500);
      if (await page.getByTestId('screen-player').count()) await key(page, 'Escape');
    }, { other: 1 });
    strictNote(full, /state error\/NETWORK_RATE_LIMITED \{"reason":"account-full"/, 'account full shown, no stream opened');
    strictNote(full, /other device still connected: true/, 'the other viewer is never evicted');
    strictNote(full, /retry button: 1, play anyway: 1/, 'Retry and Play anyway offered');
    if (STRICT) expect.soft(full.streamOpens, `${a.id}: this device opened no stream on the full account`).toBe(1);
  } finally { await m.close(); }
  return r.rows;
}
// The strict panels also model the release lag (tslag 1500 ms): a zap opens at once, whatever the panel still counts.
const ENFORCED: Account[] = [
  { id: 'xtream-max1-ts-strict', kind: 'xtream', maxcons: 1, output: 'ts', enforce: true, lag: 1500 },
  { id: 'xtream-max1-hls-strict', kind: 'xtream', maxcons: 1, output: 'm3u8', enforce: true, lag: 1500 },
];
for (const a of ENFORCED) {
  if (ONLY && !ONLY.includes(a.id)) continue;
  test(`connections (strict panel): ${a.id}`, async ({ page, context }) => {
    test.setTimeout(600_000);
    const rows = await runEnforced(page, context, a);
    mkdirSync(resolve(OUT, '..'), { recursive: true });
    const prev = existsSync(OUT) ? (JSON.parse(readFileSync(OUT, 'utf8')) as Row[]).filter((x) => x.account !== a.id) : [];
    writeFileSync(OUT, JSON.stringify([...prev, ...rows], null, 1));
  });
}

// Shared accounts (A-mock-after X-A / X-B / X-C, R1-R5): another device streams on the same account while this one zaps,
// is offered Play anyway, or plays again after Back. Strict panels with the release lag; `streamDenied == 0` is strict.
/** Another device on the account: a raw client streaming one TS channel until stop(); `open()`: still connected. */
async function otherDevice(m: Mock, a: Account): Promise<{ id: number; stop(): void; open(): boolean }> {
  const ids = await (await fetch(`${m.url}/player_api.php?username=${USER}&password=${encodeURIComponent(PASS)}&action=get_live_streams`)).json() as { stream_id: number }[];
  const ac = new AbortController();
  const tg = [`maxconn=${a.maxcons}`, a.lag ? `tslag=${a.lag}` : ''].filter(Boolean).join(';');
  const res = await fetch(`${m.url}/x/${tg}/live/${encodeURIComponent(USER)}/${encodeURIComponent(PASS)}/${ids[ids.length - 1]!.stream_id}.ts`, { signal: ac.signal });
  const rd = res.body!.getReader();
  void (async () => { try { for (;;) { const x = await rd.read(); if (x.done) break; } } catch { /* stopped */ } })();
  await new Promise((ok) => setTimeout(ok, 300));
  const tl = m.stats().streams;
  const id = tl[tl.length - 1]!.id;
  return { id, stop: () => ac.abort(), open: () => { const e = m.stats().streams.find((x) => x.id === id); return !!e && e.t1 === null && !e.closed; } };
}
async function runShared(page: Page, ctx: BrowserContext, a: Account, which: 'X-A' | 'X-BC'): Promise<Row[]> {
  const m = (await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: false })) as Mock;
  const r = new Recorder(m, a);
  r.attach(ctx);
  await ctx.route('https://image.tmdb.org/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 }));
  /** `denied`: refused stream requests the step expects (only the confirmed Play anyway into a full account). */
  const step = async (name: string, fn: (notes: string[]) => Promise<void>, o: { denied?: number; requests?: number } = {}) => {
    const notes: string[] = []; const t = r.now();
    try { await fn(notes); } catch (e) { notes.push(`ERROR ${String((e as Error).message ?? e).split('\n').filter((l) => /\S/.test(l)).slice(0, 12).join(' | ').slice(0, 1500)}`); }
    const row = r.record(name, t, notes);
    if (STRICT) {
      expect.soft(row.maxConcServer, `${a.id} ${name}: concurrent streams on the panel`).toBeLessThanOrEqual(a.maxcons);
      if (o.requests === undefined) expect.soft(row.streamDenied, `${a.id} ${name}: refused stream requests`).toBe(o.denied ?? 0);
      else expect.soft(row.streamOpens + row.streamDenied, `${a.id} ${name}: stream requests, refused ones included`).toBeLessThanOrEqual(o.requests);
      // This device's own streams never overlap (the other device's stream overlaps everything by design).
      const mine = (id: number) => !other || id !== other.id;
      expect.soft(row.overlaps.filter((x) => x.clientMs > 0 && mine(x.oldId) && mine(x.newId)), `${a.id} ${name}: overlaps`).toEqual([]);
      expect.soft(notes.filter((n) => n.startsWith('ERROR')), `${a.id} ${name}: step errors`).toEqual([]);
    }
    return row;
  };
  const strictNote = (row: Row, re: RegExp, what: string) => { if (STRICT) expect.soft(row.notes.join(' ; '), `${a.id} ${row.scenario}: ${what}`).toMatch(re); };
  let other: Awaited<ReturnType<typeof otherDevice>> | undefined;
  try {
    r.reset();
    await openApp(page, webUrl());
    await r.watchPlayback(page);
    await step('cold onboarding + sync', async (notes) => {
      notes.push(await addViaOnboarding(page, link(m, a)));
      await finishOnboarding(page); await waitLiveRows(page); await waitIdle(page);
    });
    if (which === 'X-A') {
      // X-A: max 3 HLS, another device streams 1 TS; this device plays, then zaps ×6 at 2 s and at 700 ms.
      other = await otherDevice(m, a);
      await page.waitForTimeout(500);
      await step('X-A: play with another viewer on the account', async (notes) => {
        await playLiveRow(page, 2);
        await expect(page.getByTestId('screen-player')).toBeVisible({ timeout: 15_000 });
        notes.push(await waitPlaying(page)); await page.waitForTimeout(3000);
      });
      for (const gap of [2000, 700]) {
        const z = await step(`X-A: zap ×6 @${gap}ms with another viewer`, async (notes) => {
          for (const k of ['ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowUp', 'ArrowUp']) { await page.keyboard.press(k); await page.waitForTimeout(gap); }
          notes.push(`end: ${await waitPlaying(page, 15_000)}`);
          await page.waitForTimeout(5000);
          notes.push(`after 5 s: ${await waitPlaying(page, 1000)}`);
          notes.push(`other device still connected: ${other!.open()}`);
        }, gap < 1500 ? { requests: 7 } : {});
        // 700 ms apart the panel (1.5 s lag) still counts two closed streams of ours, so with the other viewer it can refuse
        // an open: a zap never waits for its counter. One request per press, one retry after 4 s, and the last zap plays.
        strictNote(z, gap < 1500 ? /after 5 s: playing ; other device still connected: true/ : /end: playing ; after 5 s: playing ; other device still connected: true/,
          'the last zap plays next to the other viewer');
      }
    } else {
      // X-C: play, Back, 31 s in the list (a cold start), another device takes the only slot, then play another channel.
      await step('X-C: play → Back → 31 s in the list', async (notes) => {
        await playLiveRow(page, 2);
        await expect(page.getByTestId('screen-player')).toBeVisible({ timeout: 15_000 });
        notes.push(await waitPlaying(page)); await page.waitForTimeout(3000);
        await key(page, 'Escape');
        await expect(page.getByTestId('screen-live')).toBeVisible();
        await page.waitForTimeout(31_000);
      });
      other = await otherDevice(m, a);
      await page.waitForTimeout(500);
      const xc = await step('X-C: another device took the slot → play another channel', async (notes) => {
        await waitLiveRows(page);
        await playLiveRow(page, 5);
        await page.waitForTimeout(8000);
        const st = await pbState(page);
        notes.push(`state ${st.status}${st.error ? `/${st.error.code}` : ''} ${JSON.stringify((st.error as unknown as { params?: unknown } | null)?.params ?? null)}`);
        notes.push(`other device still connected: ${other!.open()}`);
      });
      strictNote(xc, /state error\/NETWORK_RATE_LIMITED \{"reason":"account-full"/, 'account full, no stream request');
      strictNote(xc, /other device still connected: true/, 'the other viewer is never evicted');
      if (STRICT) expect.soft(xc.streamOpens, `${a.id}: X-C opened no stream`).toBe(0);
      // X-B: on that error screen, Play anyway → the warning; Cancel sends nothing; confirm sends exactly one request
      // (refused by the strict panel) and no automatic retry follows.
      const xb = await step('X-B: Play anyway → warning → Cancel', async (notes) => {
        await page.getByTestId('player-play-anyway').click();
        await expect(page.getByTestId('player-play-anyway-warning')).toBeVisible();
        notes.push(`warning: ${(await page.getByTestId('player-play-anyway-warning').textContent())?.includes('may disconnect another viewer on this account')}`);
        await page.waitForTimeout(3000);
        await page.getByTestId('player-play-anyway-cancel').click();
        await page.waitForTimeout(3000);
        notes.push(`after cancel: ${(await pbState(page)).status}`);
      });
      strictNote(xb, /warning: true ; after cancel: error/, 'the warning comes first, Cancel plays nothing');
      if (STRICT) expect.soft(xb.streamOpens, `${a.id}: X-B warning opened no stream`).toBe(0);
      const xb2 = await step('X-B: confirm Play anyway → one request, no automatic retry', async (notes) => {
        await page.getByTestId('player-play-anyway').click();
        await page.getByTestId('player-play-anyway-confirm').click();
        await page.waitForTimeout(10_000);
        const st = await pbState(page);
        notes.push(`state ${st.status}${st.error ? `/${st.error.code}` : ''} ${JSON.stringify((st.error as unknown as { params?: unknown } | null)?.params ?? null)}`);
      }, { denied: 1 });
      strictNote(xb2, /"reason":"stream-limit"/, 'the refused forced play ends at once');
      if (STRICT) expect.soft(xb2.streamDenied + xb2.streamOpens, `${a.id}: X-B confirm sends exactly one stream request`).toBe(1);
    }
  } finally { other?.stop(); await m.close(); }
  return r.rows;
}
for (const [a, which] of [
  [{ id: 'xtream-max3-hls-shared', kind: 'xtream', maxcons: 3, output: 'm3u8', enforce: true, lag: 1500 }, 'X-A'],
  [{ id: 'xtream-max1-ts-shared', kind: 'xtream', maxcons: 1, output: 'ts', enforce: true, lag: 1500 }, 'X-BC'],
] as [Account, 'X-A' | 'X-BC'][]) {
  if (ONLY && !ONLY.includes(a.id)) continue;
  test(`connections (shared account ${which}): ${a.id}`, async ({ page, context }) => {
    test.setTimeout(300_000);
    const rows = await runShared(page, context, a, which);
    mkdirSync(resolve(OUT, '..'), { recursive: true });
    const prev = existsSync(OUT) ? (JSON.parse(readFileSync(OUT, 'utf8')) as Row[]).filter((x) => x.account !== a.id) : [];
    writeFileSync(OUT, JSON.stringify([...prev, ...rows], null, 1));
  });
}

// Round 3 (A-mock-round2 N1/N2): an M3U of Xtream entries on a strict max-1 panel (X-D), and a panel that keeps a released
// stream counted for 12 s (X-I: max 1, nobody else; X-J: max 3 with another viewer). A zap never waits for the panel, so
// a strict one may refuse it: one retry after 4 s, then the stream-limit error (X-I, X-J). This device never has two
// streams open, the other viewer is never evicted, and there is no false "account full".
async function runRound3(page: Page, ctx: BrowserContext, a: Account, which: 'X-D' | 'X-I' | 'X-J'): Promise<Row[]> {
  const m = (await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: false })) as Mock;
  const r = new Recorder(m, a);
  r.attach(ctx);
  await ctx.route('https://image.tmdb.org/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 }));
  let other: Awaited<ReturnType<typeof otherDevice>> | undefined;
  const step = async (name: string, fn: (notes: string[]) => Promise<void>) => {
    const notes: string[] = []; const t = r.now();
    try { await fn(notes); } catch (e) { notes.push(`ERROR ${String((e as Error).message ?? e).split('\n').filter((l) => /\S/.test(l)).slice(0, 8).join(' | ').slice(0, 900)}`); }
    const row = r.record(name, t, notes);
    if (STRICT) {
      expect.soft(row.maxConcServer, `${a.id} ${name}: concurrent streams on the panel`).toBeLessThanOrEqual(a.maxcons);
      expect.soft(row.maxConcClient, `${a.id} ${name}: open streams`).toBeLessThanOrEqual(other ? 2 : 1);
      const mine = (id: number) => !other || id !== other.id;
      expect.soft(row.overlaps.filter((x) => x.clientMs > 0 && mine(x.oldId) && mine(x.newId)), `${a.id} ${name}: overlaps`).toEqual([]);
      expect.soft(notes.filter((n) => n.startsWith('ERROR')), `${a.id} ${name}: step errors`).toEqual([]);
      expect.soft(row.playback.filter((x) => /account|RATE_LIMITED/.test(x)), `${a.id} ${name}: no account-full while the account has room`).toEqual([]);
    }
    return row;
  };
  const strictNote = (row: Row, re: RegExp, what: string) => { if (STRICT) expect.soft(row.notes.join(' ; '), `${a.id} ${row.scenario}: ${what}`).toMatch(re); };
  try {
    r.reset();
    await openApp(page, webUrl());
    await r.watchPlayback(page);
    await step('cold onboarding + sync', async (notes) => {
      notes.push(await addViaOnboarding(page, link(m, a)));
      await finishOnboarding(page); await waitLiveRows(page); await waitIdle(page);
    });
    if (which === 'X-J') { other = await otherDevice(m, a); await page.waitForTimeout(500); }
    await step(`${which}: play live`, async (notes) => {
      await playLiveRow(page, 2);
      await expect(page.getByTestId('screen-player')).toBeVisible({ timeout: 15_000 });
      notes.push(await waitPlaying(page)); await page.waitForTimeout(3000);
    });
    if (which === 'X-I') {
      const z = await step('X-I: one CH+, the panel keeps the released stream 12 s', async (notes) => {
        await page.keyboard.press('ArrowUp');
        await page.waitForTimeout(8000);                  // opened at once and refused, and so is its retry after 4 s
        const st = await pbState(page);
        notes.push(`end: ${st.status} ${JSON.stringify((st.error as unknown as { params?: unknown } | null)?.params ?? null)}`);
        await page.waitForTimeout(6000);
        await page.getByTestId('player-retry').click();   // the panel dropped the old stream
        notes.push(`Retry: ${await waitPlaying(page)}`);
      });
      strictNote(z, /end: error .*"reason":"stream-limit".* ; Retry: playing$/, 'refused twice, never account full; Retry plays once the panel dropped the stream');
      if (STRICT) expect.soft(z.streamDenied, `${a.id}: one open and one retry`).toBe(2);
    } else {
      for (const gap of [2000, 700]) {
        const z = await step(`${which}: zap ×6 @${gap}ms`, async (notes) => {
          for (const k of ['ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowUp', 'ArrowUp']) { await page.keyboard.press(k); await page.waitForTimeout(gap); }
          await page.waitForTimeout(8000);
          notes.push(`after 8 s: ${await waitPlaying(page, 1000)}`);
          if (other) notes.push(`other device still connected: ${other.open()}`);
        });
        // X-J: a 12 s lag outlasts the one retry, so the run may end with the stream-limit error.
        strictNote(z, other ? /other device still connected: true$/ : /after 8 s: playing$/, other ? 'the other viewer is never evicted' : 'the last zap plays, at the latest with its one retry');
      }
      if (which === 'X-D') {
        const b = await step('X-D: Back → play another channel at once', async (notes) => {
          await key(page, 'Escape');
          await expect(page.getByTestId('screen-live')).toBeVisible();
          await playLiveRow(page, 5);
          await page.waitForTimeout(8000);
          notes.push(`after 8 s: ${await waitPlaying(page, 1000)}`);
        });
        strictNote(b, /after 8 s: playing$/, 'Back → play opens at once, and plays at the latest with its one retry');
      }
    }
  } finally { other?.stop(); await m.close(); }
  return r.rows;
}
for (const [a, which] of [
  [{ id: 'm3u-ts-strict', kind: 'm3u', maxcons: 1, output: 'ts', enforce: true, lag: 1500 }, 'X-D'],
  [{ id: 'm3u-hls-strict', kind: 'm3u', maxcons: 1, output: 'm3u8', enforce: true, lag: 1500 }, 'X-D'],
  [{ id: 'xtream-max1-ts-lag12', kind: 'xtream', maxcons: 1, output: 'ts', enforce: true, lag: 12_000 }, 'X-I'],
  [{ id: 'xtream-max3-ts-shared-lag12', kind: 'xtream', maxcons: 3, output: 'ts', enforce: true, lag: 12_000 }, 'X-J'],
] as [Account, 'X-D' | 'X-I' | 'X-J'][]) {
  if (ONLY && !ONLY.includes(a.id)) continue;
  test(`connections (round 3 ${which}): ${a.id}`, async ({ page, context }) => {
    test.setTimeout(300_000);
    const rows = await runRound3(page, context, a, which);
    mkdirSync(resolve(OUT, '..'), { recursive: true });
    const prev = existsSync(OUT) ? (JSON.parse(readFileSync(OUT, 'utf8')) as Row[]).filter((x) => x.account !== a.id) : [];
    writeFileSync(OUT, JSON.stringify([...prev, ...rows], null, 1));
  });
}

// VOD with a throttled body (drip): on localhost the 2 MB fixture otherwise finishes in ~10 ms and closes by itself, so
// version switches, seeks and Back are measured while the progressive connection is still downloading.
async function runVodDrip(page: Page, ctx: BrowserContext, a: Account): Promise<Row[]> {
  const m = (await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: false })) as Mock;
  const r = new Recorder(m, a);
  r.attach(ctx);
  await ctx.route('https://image.tmdb.org/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 }));
  const step = async (name: string, fn: (notes: string[]) => Promise<void>) => {
    const notes: string[] = []; const t = r.now();
    try { await fn(notes); } catch (e) { notes.push(`ERROR ${String((e as Error).message ?? e).split('\n').filter((l) => /\S/.test(l)).slice(0, 4).join(' | ').slice(0, 400)}`); }
    const row = r.record(name, t, notes);
    if (STRICT) {
      expect.soft(row.maxConcServer, `${a.id} ${name}: concurrent streams`).toBeLessThanOrEqual(1);
      expect.soft(row.overlaps.filter((x) => x.clientMs > 0), `${a.id} ${name}: overlaps`).toEqual([]);
    }
    return row;
  };
  try {
    r.reset();
    await openApp(page, webUrl());
    await r.watchPlayback(page);
    await step('cold onboarding + sync', async (notes) => {
      notes.push(await addViaOnboarding(page, link(m, a, m.url, 'drip=1500')));
      await finishOnboarding(page); await waitLiveRows(page); await waitIdle(page);
    });
    const pick = await pickVersioned(page);
    if (!pick) throw new Error('no versioned movie');
    await openMovieDetail(page, pick);
    const vs = page.locator('[data-testid^="version-"]:not([data-testid^="version-verdict-"])');
    await step('VOD (drip 1.5 Mbps): play v1 → seek ×3 → Back → play v2 → Back', async (notes) => {
      for (let k = 0; k < 2; k++) {
        await vs.nth(k).click();
        await page.getByTestId('movie-play').or(page.getByTestId('movie-resume')).first().click();
        await expect(page.getByTestId('screen-player')).toBeVisible();
        notes.push(`v${k + 1}: ${await waitPlaying(page, 15_000)}`);
        await page.waitForTimeout(2000);
        if (k === 0) { for (let j = 0; j < 3; j++) { await key(page, 'ArrowRight'); await page.waitForTimeout(800); } notes.push(`after seeks: ${(await pbState(page)).status}`); }
        await key(page, 'Escape');
        await expect(page.getByTestId('screen-detail')).toBeVisible();
        const c = await waitStreamsClosed(r, 6000);
        notes.push(c >= 0 ? `closed ≤${c}ms after Back` : 'still open 6 s after Back');
      }
    });
    await step('VOD (drip): play v1 then v2 with no wait (Back + Play within 300 ms)', async (notes) => {
      await vs.nth(0).click();
      await page.getByTestId('movie-play').or(page.getByTestId('movie-resume')).first().click();
      await expect(page.getByTestId('screen-player')).toBeVisible();
      await page.waitForTimeout(300);
      await key(page, 'Escape');
      await vs.nth(1).click();
      await page.getByTestId('movie-play').or(page.getByTestId('movie-resume')).first().click();
      notes.push(`v2: ${await waitPlaying(page, 15_000)}`);
      await page.waitForTimeout(2000);
      await key(page, 'Escape');
      await waitStreamsClosed(r, 6000);
    });
  } finally { await m.close(); }
  return r.rows;
}
{
  const a: Account = { id: 'xtream-max1-vod-drip', kind: 'xtream', maxcons: 1, output: 'ts' };
  if (!ONLY || ONLY.includes(a.id)) test(`connections (VOD drip): ${a.id}`, async ({ page, context }) => {
    test.setTimeout(300_000);
    const rows = await runVodDrip(page, context, a);
    mkdirSync(resolve(OUT, '..'), { recursive: true });
    const prev = existsSync(OUT) ? (JSON.parse(readFileSync(OUT, 'utf8')) as Row[]).filter((x) => x.account !== a.id) : [];
    writeFileSync(OUT, JSON.stringify([...prev, ...rows], null, 1));
  });
}

// A fresh live session hit by a 3 s outage: the first reconnect (after 1 s) meets a reset socket.
async function runOutage(page: Page, ctx: BrowserContext, a: Account): Promise<Row[]> {
  const m = (await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: false })) as Mock;
  const r = new Recorder(m, a);
  r.attach(ctx);
  await ctx.route('https://image.tmdb.org/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 }));
  try {
    r.reset();
    await openApp(page, webUrl());
    await r.watchPlayback(page);
    await addViaOnboarding(page, link(m, a)); await finishOnboarding(page); await waitLiveRows(page); await waitIdle(page);
    await playLiveRow(page, 2);
    await expect(page.getByTestId('screen-player')).toBeVisible({ timeout: 15_000 });
    await waitPlaying(page); await page.waitForTimeout(3000);
    const t = r.now(); const notes: string[] = [];
    await fetch(`${m.url}/__drop?down=3000`);
    await page.waitForTimeout(14_000);
    const s = await pbState(page);
    notes.push(`after 3 s outage: ${s.status}${s.error ? `/${s.error.code}` : ''}`);
    const row = r.record('fresh session: drop + 3 s outage', t, notes);
    if (STRICT) {
      expect.soft(s.status, `${a.id}: a brief outage is recovered automatically`).toBe('playing');
      expect.soft(row.overlaps.filter((x) => x.clientMs > 0), `${a.id}: overlaps`).toEqual([]);
      expect.soft(row.maxConcServer, `${a.id}: concurrent streams`).toBeLessThanOrEqual(1);
    }
  } finally { await m.close(); }
  return r.rows;
}
for (const a of [{ id: 'xtream-max1-ts-outage', kind: 'xtream', maxcons: 1, output: 'ts' }, { id: 'xtream-max1-hls-outage', kind: 'xtream', maxcons: 1, output: 'm3u8' }] as Account[]) {
  if (!ONLY || ONLY.includes(a.id)) test(`connections (outage): ${a.id}`, async ({ page, context }) => {
    test.setTimeout(300_000);
    const rows = await runOutage(page, context, a);
    mkdirSync(resolve(OUT, '..'), { recursive: true });
    const prev = existsSync(OUT) ? (JSON.parse(readFileSync(OUT, 'utf8')) as Row[]).filter((x) => x.account !== a.id) : [];
    writeFileSync(OUT, JSON.stringify([...prev, ...rows], null, 1));
  });
}

// Credentials are synthetic (mock defaults) and never printed: links are not logged.
void USER; void PASS;
