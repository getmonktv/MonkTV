// One stream at a time in a real browser, measured twice: on the IPTV mock's side (it refuses, 458, any stream beyond
// `maxconn`) and request by request as the browser reports them (an HLS session is one stream; anything else is one
// stream per request, refused ones included). The second sees HLS overlaps the mock forgets with hlsidle=1. WebKit
// reports its <video> requests out of order (measured): there only the mock's count catches an overlap.
import { expect, type Page, type Request, type Route, test } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
// @ts-expect-error plain JS mock without types
import { startMock } from '../../../../tests/iptv-mock/server.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '../../../../test-results/player-browser');
const MEDIA = join(HERE, '../../../../test-streams');
const PASS = encodeURIComponent('p@ss/1');
interface Stats {
  maxStreams: number;
  stream458: number;
  streamOpens: number;
}
interface Mock {
  url: string;
  stats(): Stats;
  reset(): void;
  close(): Promise<void>;
}
type Result = { ok: true } | { ok: false; superseded?: true; failure?: { reason: string; status?: number } } | null;

let mock: Mock;
let bundle = '';
let live: number[] = [];
let vod = 0;
const webkit = () => test.info().project.name === 'webkit';

test.beforeAll(async () => {
  mock = (await startMock({ port: 0, port2: 0, httpsPort: false })) as Mock;
  const api = (a: string) =>
    fetch(`${mock.url}/player_api.php?username=u1&password=${PASS}&action=${a}`).then((r) => r.json()) as Promise<
      Array<{ stream_id: number }>
    >;
  live = (await api('get_live_streams')).slice(0, 4).map((s) => s.stream_id);
  vod = (await api('get_vod_streams'))[0]!.stream_id;
  const out = await build({
    configFile: false,
    logLevel: 'silent',
    root: HERE,
    define: { 'process.env.NODE_ENV': '"production"' },
    build: {
      write: false,
      minify: false,
      lib: { entry: join(HERE, 'harness.ts'), formats: ['iife'], name: 'harness' },
    },
  });
  bundle = ((Array.isArray(out) ? out[0] : out) as { output: Array<{ code?: string }> }).output[0]!.code!;
});
test.afterAll(async () => {
  await mock?.close();
});

async function harness(page: Page) {
  // Served on the mock's own origin: a public page may not reach localhost (Private Network Access).
  await page.route(`${mock.url}/__harness/**`, (route) =>
    route.fulfill(
      route.request().url().endsWith('.js')
        ? { contentType: 'text/javascript', body: bundle }
        : {
            contentType: 'text/html',
            body: '<!doctype html><body style="margin:0;background:#000"><video style="width:640px;height:360px"></video><script src="/__harness/h.js"></script>',
          },
    ),
  );
  await page.goto(`${mock.url}/__harness/`);
  await page.waitForFunction(() => 'H' in window);
}

const open = (page: Page, url: string, format: string, isLive: boolean) =>
  page.evaluate(
    ([u, f, l]) => {
      void (window as any).H.open(u, f, l);
      return (window as any).H.results.length - 1;
    },
    [url, format, isLive] as const,
  );
const result = (page: Page, i: number) =>
  page.waitForFunction((k) => (window as any).H.results[k], i).then((h) => h.jsonValue() as Promise<Result>);
const pause = (page: Page, ms: number) => page.waitForTimeout(ms);
const short = (r: Result) =>
  !r
    ? 'pending'
    : r.ok
      ? 'ok'
      : r.superseded
        ? 'superseded'
        : `${r.failure!.reason}${r.failure!.status ? ` ${r.failure!.status}` : ''}`;

/** Every stream request the pages send, in the order the browser reported them. */
function watch(...pages: Page[]) {
  let seq = 0;
  const all: Array<{ req: Request; key: string; t0: number; t1: number; status?: number }> = [];
  const sids = new Map<Request, Promise<string | undefined>>();
  const stream = (u: string) => /\/(live|movie|series|hlsr|media)\/|\/__fake\//.test(new URL(u).pathname);
  for (const page of pages) {
    page.on('request', (req) => {
      if (!stream(req.url())) return;
      const sid = /\/hlsr\/(s[0-9a-z]+)\//.exec(req.url())?.[1];
      all.push({ req, key: sid ?? `#${all.length}`, t0: ++seq, t1: Infinity });
    });
    const end = (req: Request) => {
      const r = all.find((x) => x.req === req);
      if (r && r.t1 === Infinity) r.t1 = ++seq;
    };
    page.on('requestfinished', end);
    page.on('requestfailed', end);
    page.on('response', (res) => {
      const r = all.find((x) => x.req === res.request());
      if (r) r.status = res.status();
      if (/\.m3u8$/.test(new URL(res.url()).pathname) && res.ok())
        sids.set(
          res.request(),
          res.text().then(
            (t) => /\/hlsr\/(s[0-9a-z]+)\//.exec(t)?.[1],
            () => undefined,
          ),
        );
    });
  }
  return {
    all,
    /** Pairs of requests of different streams that were open at once. */
    async overlaps() {
      for (const r of all) {
        const sid = await sids.get(r.req);
        if (sid) r.key = sid;
      } // a playlist joins its session
      const out: string[] = [];
      for (let i = 0; i < all.length; i++)
        for (let j = 0; j < i; j++) {
          const a = all[j]!,
            b = all[i]!;
          if (a.key !== b.key && b.t0 < a.t1 && a.t0 < b.t1)
            out.push(`${new URL(a.req.url()).pathname.slice(-24)} / ${new URL(b.req.url()).pathname.slice(-24)}`);
        }
      return out;
    },
  };
}

async function scenario(page: Page, toggles: string, name: string) {
  const base = `${mock.url}/x/${encodeURIComponent(toggles)}`;
  const channel = (k: number, hls: boolean) =>
    `${base}/live/u1/${PASS}/${live[k % live.length]}.${hls ? 'm3u8' : 'ts'}`;
  await harness(page);
  mock.reset();
  const seen = watch(page);

  // Zap ×15, TS and HLS mixed, some faster than an open, some after it played.
  const gaps = [60, 400, 40, 900, 120, 1500, 30, 250, 2500, 90, 600, 50, 1200, 150];
  const hlsAt = [1, 4, 5, 8, 11, 12];
  let last = 0;
  for (let k = 0; k < 15; k++) {
    last = await open(page, channel(k, hlsAt.indexOf(k) >= 0), hlsAt.indexOf(k) >= 0 ? 'hls' : 'ts', true);
    if (k < 14) await pause(page, gaps[k]!);
  }
  const zapLast = await result(page, last);
  await pause(page, 2500);
  const zapPlayback = await page.evaluate(() => {
    const v = document.querySelector('video')!;
    return { t: v.currentTime, ready: v.readyState };
  });
  await page.screenshot({ path: join(OUT, `${name}-${test.info().project.name}-zap.png`) });
  const zap458 = mock.stats().stream458;

  // An MP4 read slowly (drip), seeked far and often: every seek outside the buffer is a new range request.
  const mp4Before = seen.all.length;
  const mp4 = await open(page, `${base}%3Bdrip%3D300/movie/u1/${PASS}/${vod}.mp4`, 'mp4', false);
  const mp4Result = await result(page, mp4);
  const seeks: number[] = [];
  if (mp4Result?.ok) {
    for (const t of [15, 3, 18, 8, 12, 1, 17, 5, 10]) {
      await page.evaluate((s) => (window as any).H.playback.seek(s), t);
      await pause(page, 350);
    }
    await pause(page, 2000);
    seeks.push(await page.evaluate(() => document.querySelector('video')!.currentTime));
    await page.screenshot({ path: join(OUT, `${name}-${test.info().project.name}-mp4.png`) });
  }
  const finalState = await page.evaluate(() => (window as any).H.playback.state());
  await page.evaluate(() => (window as any).H.playback.close());
  await pause(page, 300);
  const results = (await page.evaluate(() => (window as any).H.results)) as Result[];
  const stats = mock.stats();
  const report = {
    toggles,
    maxStreams: stats.maxStreams,
    stream458: stats.stream458,
    zap458,
    mp4458: stats.stream458 - zap458,
    streamOpens: stats.streamOpens,
    mp4Requests: seen.all.length - mp4Before,
    overlaps: await seen.overlaps(),
    zapLast,
    zapPlayback,
    mp4Result,
    positionAfterSeeks: seeks[0],
    finalState: { status: finalState.status, failure: finalState.failure },
    results: results.map(short),
  };
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, `${name}-${test.info().project.name}.json`), JSON.stringify(report, null, 1));
  return report;
}

test('one stream at a time: zaps and seeks on a max-1 panel', async ({ page }) => {
  // No release lag on the panel: any refusal means this client overlapped two streams. hlsidle=1: the mock forgets an
  // HLS session at once, so the per-request check is the one that sees HLS overlaps.
  const r = await scenario(page, 'maxconn=1;hlsidle=1', 'strict');
  expect(r.zapLast).toEqual({ ok: true });
  expect(r.zapPlayback.t).toBeGreaterThan(1);
  expect(r.maxStreams).toBe(1);
  expect(r.stream458).toBe(0);
  expect(r.overlaps).toEqual([]);
  if (webkit()) {
    // WebKit's <video> overlaps range requests on a file: it is reported as unsupported before anything is requested.
    expect(r.mp4Result).toMatchObject({ ok: false, failure: { reason: 'unsupported' } });
    expect(r.mp4Requests).toBe(0);
  } else {
    // Measured: Chromium closes a range request before it sends the next one, so seeks use <video>'s own seek.
    expect(r.mp4Result).toEqual({ ok: true });
    expect(r.positionAfterSeeks).toBeGreaterThanOrEqual(9.9); // the last seek (10 s) landed
  }
});

test('with a panel release lag (tslag): refusals are reported, never retried, never overlapped', async ({ page }) => {
  const r = await scenario(page, 'maxconn=1;tslag=1500;hlsidle=1', 'tslag');
  expect(r.maxStreams).toBe(1);
  expect(r.overlaps).toEqual([]);
  // A zap opens at once after the close, so a panel that still counts the closed stream refuses it (458). Each refusal
  // reached the caller once: nothing was retried behind its back.
  const refusedOpens = r.results.slice(0, 15).filter((x) => x === 'refused 458').length;
  expect(refusedOpens).toBeGreaterThan(0);
  expect(r.zap458).toBe(refusedOpens);
  // A seek outside the buffer is refused the same way and ends the MP4 (no retry): at most one more 458.
  expect(r.mp4458).toBeLessThanOrEqual(webkit() ? 0 : 1);
});

test('<video> asks again for a file after a drop, by itself: one request at a time, and a refusal ends as network', async ({
  page,
}) => {
  test.skip(webkit(), 'WebKit plays no progressive file: its <video> overlaps range requests');
  await harness(page);
  mock.reset();
  const seen = watch(page);
  // Read slowly, so the file is still loading when the panel drops it; the panel counts a closed stream for 1.5 s.
  const toggles = encodeURIComponent('maxconn=1;tslag=1500;drip=300');
  const r = await result(page, await open(page, `${mock.url}/x/${toggles}/movie/u1/${PASS}/${vod}.mp4`, 'mp4', false));
  expect(r).toEqual({ ok: true });
  await page.waitForFunction(() => document.querySelector('video')!.currentTime > 0.5);
  const before = seen.all.length;
  await fetch(`${mock.url}/__drop`);
  await page.waitForFunction(() => (window as any).H.playback.state().status === 'failed', undefined, {
    timeout: 15_000,
  });
  const state = await page.evaluate(() => (window as any).H.playback.state());
  await pause(page, 3000); // anything the browser would still send
  const after = seen.all.slice(before).map((x) => x.status);
  await page.evaluate(() => (window as any).H.playback.close());
  // The browser asked again once (not something the app can stop), after the old request ended; the panel still
  // counted the dropped stream and refused it; the player ended there and asked nothing more.
  expect(after).toEqual([458]);
  expect(mock.stats().stream458).toBe(1);
  expect(state.failure).toMatchObject({ reason: 'network' });
  expect(await seen.overlaps()).toEqual([]);
  expect(mock.stats().maxStreams).toBe(1);
});

/** A panel served by the page itself: a master with 3 variants of the same segments; `refuse` answers 458. */
async function fakePanel(page: Page, refuse: (path: string) => boolean) {
  const log: Array<{ path: string; status: number }> = [];
  const variant = readFileSync(join(MEDIA, 'hls_live_src/index.m3u8'), 'utf8');
  await page.route(`${mock.url}/__fake/**`, (route: Route) => {
    const path = new URL(route.request().url()).pathname.replace('/__fake/', '');
    const reply = (status: number, contentType: string, body: string | Buffer) => {
      log.push({ path, status });
      return route.fulfill({ status, contentType, body, headers: { 'Access-Control-Allow-Origin': '*' } });
    };
    if (refuse(path)) return reply(458, 'text/plain', 'Max connections reached');
    if (path === 'master.m3u8')
      return reply(
        200,
        'application/vnd.apple.mpegurl',
        [
          '#EXTM3U',
          ...[0, 1, 2].map(
            (v) => `#EXT-X-STREAM-INF:BANDWIDTH=${(v + 1) * 800000},RESOLUTION=640x360\nv${v}/index.m3u8`,
          ),
          '',
        ].join('\n'),
      );
    if (/^v\d\/index\.m3u8$/.test(path)) return reply(200, 'application/vnd.apple.mpegurl', variant);
    const seg = /^v\d\/(s_\d{3}\.ts)$/.exec(path)?.[1];
    if (seg) return reply(200, 'video/mp2t', readFileSync(join(MEDIA, 'hls_live_src', seg)));
    // A VOD master with alternate audio renditions (EXT-X-MEDIA), as the repo's test stream has it.
    const alt = /^alt\/([\w.]+)$/.exec(path)?.[1];
    if (alt)
      return reply(
        200,
        alt.endsWith('.ts') ? 'video/mp2t' : 'application/vnd.apple.mpegurl',
        readFileSync(join(MEDIA, 'hls_ts', alt)),
      );
    if (path === 'placeholder.ts') return reply(200, 'video/mp4', readFileSync(join(MEDIA, 'mp4_h264_aac.mp4')));
    if (path === 'page.ts') return reply(200, 'text/html', '<html><body>Max connections</body></html>');
    return reply(404, 'text/plain', 'not found');
  });
  return log;
}

for (const [name, refuse] of [
  ['a refused segment', (p: string) => /^v\d\/s_003\.ts$/.test(p)],
  ['a refused variant playlist', (p: string) => /^v\d\/index\.m3u8$/.test(p)],
] as const) {
  test(`HLS: after ${name} nothing more is requested, no other variant either`, async ({ page }) => {
    await harness(page);
    const log = await fakePanel(page, refuse);
    const i = await open(page, `${mock.url}/__fake/master.m3u8`, 'hls', false);
    const first = await result(page, i);
    await page.waitForFunction(() => (window as any).H.playback.state().status === 'failed');
    await pause(page, 1500); // anything hls.js would still send
    const state = await page.evaluate(() => (window as any).H.playback.state());
    const refused = log.findIndex((x) => x.status === 458);
    expect(refused).toBeGreaterThanOrEqual(0);
    expect(log.slice(refused + 1)).toEqual([]);
    expect(state.failure).toMatchObject({ reason: 'refused', status: 458 });
    if (!first?.ok) expect(first).toMatchObject({ ok: false, failure: { reason: 'refused', status: 458 } });
  });
}

test('HLS with alternate audio renditions plays (an append without buffer growth is not fatal)', async ({ page }) => {
  await harness(page);
  await fakePanel(page, () => false);
  const r = await result(page, await open(page, `${mock.url}/__fake/alt/master.m3u8`, 'hls', false));
  expect(r).toEqual({ ok: true });
  // Headless WebKit buffers this stream but its clock stays at 0.18 s, the single variant alone too (measured).
  if (webkit())
    await page.waitForFunction(() => document.querySelector('video')!.readyState >= 3, undefined, { timeout: 15_000 });
  else
    await page.waitForFunction(() => document.querySelector('video')!.currentTime > 3, undefined, { timeout: 15_000 });
  const state = await page.evaluate(() => (window as any).H.playback.state());
  expect(state.status).not.toBe('failed');
  expect(state.audio.length).toBe(2);
  await page.screenshot({ path: join(OUT, `hls-alt-audio-${test.info().project.name}.png`) });
  await page.evaluate(() => (window as any).H.playback.close());
});

test('TS: an "already connected" placeholder video or a page is a refusal, not a hang', async ({ page }) => {
  await harness(page);
  await fakePanel(page, () => false);
  for (const path of ['placeholder.ts', 'page.ts']) {
    const r = await result(page, await open(page, `${mock.url}/__fake/${path}`, 'ts', true));
    expect(r).toMatchObject({ ok: false, failure: { reason: 'refused' } });
  }
});

test('two tabs that open at the same moment never stream at once', async ({ browser }) => {
  const context = await browser.newContext();
  const [a, b] = [await context.newPage(), await context.newPage()];
  await harness(a);
  await harness(b);
  mock.reset();
  const seen = watch(a, b);
  const url = `${mock.url}/x/${encodeURIComponent('maxconn=1')}/live/u1/${PASS}/${live[0]}.ts`;
  const [ia, ib] = await Promise.all([open(a, url, 'ts', true), open(b, url, 'ts', true)]);
  await Promise.all([result(a, ia), result(b, ib)]);
  await pause(a, 1500);
  const states = await Promise.all(
    [a, b].map((p) => p.evaluate(() => (window as any).H.playback.state().status as string)),
  );
  await Promise.all([a, b].map((p) => p.evaluate(() => (window as any).H.playback.close())));
  await pause(a, 300);
  expect(mock.stats().stream458).toBe(0);
  expect(mock.stats().maxStreams).toBe(1);
  expect(await seen.overlaps()).toEqual([]);
  expect(states.sort()).toEqual(['failed', 'playing']);
  await context.close();
});
