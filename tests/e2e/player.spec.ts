import { expect, test, type Page } from '@playwright/test';

// SILENCE: chromium runs with --mute-audio, firefox with media.volume_scale=0, every load is muted.
const A = 'http://localhost:4000';
const B = 'http://127.0.0.1:4001';
const x = (o: string, t: string, f: string) => `${o}/x/${encodeURIComponent(t)}/${f}`;

async function open(page: Page, origin = A) {
  await page.goto(`${origin}/`);
  await page.waitForFunction(() => !!(window as any).__lab);
}

async function build(page: Page, opts: Record<string, unknown> = {}) {
  await page.evaluate((o) => { (window as any).__lab.build({ muted: true, ...o }); }, opts);
}

async function load(page: Page, source: Record<string, unknown>, opts: Record<string, unknown> = {}) {
  return page.evaluate(async ([s, o]) => {
    try { await (window as any).__lab.player.load(s, o); return { ok: true, engine: (window as any).__lab.player.getState().engine }; }
    catch (e: any) { return { ok: false, err: { code: e.code, category: e.category, recovery: e.recovery, confidence: e.confidence, phase: e.phase, retryAfterMs: e.retryAfterMs } }; }
  }, [source, opts] as const);
}

async function framesAdvance(page: Page, ms = 2500) {
  return page.evaluate(async (wait) => {
    const v = document.querySelector('video')!;
    if (v.paused) await v.play().catch(() => undefined);
    const q0 = v.getVideoPlaybackQuality?.().totalVideoFrames ?? 0;
    const t0 = v.currentTime;
    let rvfc = 0;
    const cb = () => { rvfc++; (v as any).requestVideoFrameCallback?.(cb); };
    (v as any).requestVideoFrameCallback?.(cb);
    await new Promise((r) => setTimeout(r, wait));
    const q1 = v.getVideoPlaybackQuality?.().totalVideoFrames ?? 0;
    return { dt: v.currentTime - t0, frames: Math.max(q1 - q0, rvfc) };
  }, ms);
}

const canPlay = (page: Page, s: Record<string, unknown>, o: Record<string, unknown> = {}) =>
  page.evaluate(([src, opt]) => (window as any).__lab.player.canPlay(src, opt), [s, o] as const);

test.beforeEach(async ({ page }) => { await open(page); await build(page); });

test('MP4: frames advance, html-video, no library chunk loaded', async ({ page }) => {
  const scripts: string[] = [];
  page.on('request', (r) => { if (r.resourceType() === 'script') scripts.push(r.url()); });
  const r = await load(page, { url: x(A, '-', 'mp4_h264_aac.mp4') });
  expect(r).toMatchObject({ ok: true, engine: 'html-video' });
  const f = await framesAdvance(page);
  expect(f.dt).toBeGreaterThan(0.5);
  expect(f.frames).toBeGreaterThan(5);
  expect(scripts.filter((u) => /\/assets\/(hls|shaka|mpegts)/.test(u))).toEqual([]);
});

test('audio samples present (same-origin MP4)', async ({ page, browserName }) => {
  await load(page, { url: x(A, '-', 'mp4_h264_aac.mp4') });
  const rms = await page.evaluate(async (bn) => {
    const v = document.querySelector('video')!;
    await v.play().catch(() => undefined);
    if (bn === 'webkit') {
      // Volume 0 keeps it silent; WebKit may skip audio decode on a muted element.
      v.volume = 0; v.muted = false;
      const a = (v as any).webkitAudioDecodedByteCount ?? 0;
      await new Promise((r) => setTimeout(r, 1500));
      const d = ((v as any).webkitAudioDecodedByteCount ?? 0) - a;
      v.muted = true;
      return d;
    }
    // Tap with WebAudio; the graph is not connected to the destination (no audible output).
    v.muted = false; v.volume = 0;
    const ctx = new AudioContext();
    await ctx.resume();
    const src = ctx.createMediaElementSource(v);
    const an = ctx.createAnalyser();
    src.connect(an);
    v.volume = 1; // element volume feeds the tap; nothing reaches the speakers because the graph has no destination
    const buf = new Float32Array(an.fftSize);
    let max = 0;
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 100));
      an.getFloatTimeDomainData(buf);
      max = Math.max(max, Math.sqrt(buf.reduce((s, x) => s + x * x, 0) / buf.length));
    }
    v.volume = 0; v.muted = true;
    await ctx.close();
    return max;
  }, browserName);
  // Playwright's WebKit build reports webkitAudioDecodedByteCount = 0 even while audio plays (observed 2026-11-27);
  // the audio check is therefore informational there, and real Safari must be checked on device.
  if (browserName === 'webkit') test.info().annotations.push({ type: 'webkit-audio', description: `webkitAudioDecodedByteCount delta=${rms}` });
  else expect(rms).toBeGreaterThan(0.01);
});

test('seek lands within 0.5 s', async ({ page }) => {
  await load(page, { url: x(A, '-', 'mp4_h264_aac.mp4') });
  const t = await page.evaluate(async () => {
    const p = (window as any).__lab.player;
    const v = document.querySelector('video')!;
    await p.seek(12);
    await new Promise<void>((r) => v.addEventListener('seeked', () => r(), { once: true }));
    return v.currentTime;
  });
  expect(Math.abs(t - 12)).toBeLessThan(0.5);
});

test('HLS: expected engine, two audio renditions, switch', async ({ page, browserName }) => {
  const r = await load(page, { url: x(A, '-', 'hls_ts/master.m3u8') });
  expect(r.ok).toBe(true);
  const expected = browserName === 'webkit' ? ['html-video', 'hlsjs'] : ['hlsjs'];
  expect(expected).toContain(r.engine);
  expect((await framesAdvance(page)).dt).toBeGreaterThan(0.5);
  await page.waitForFunction(() => (window as any).__lab.player.getState().tracks.audio.length >= 2, null, { timeout: 10000 }).catch(() => undefined);
  const audio = await page.evaluate(() => (window as any).__lab.player.getState().tracks.audio);
  if (r.engine === 'hlsjs') {
    expect(audio.length).toBe(2);
    // state.selection is written only from engine events (hls.js AUDIO_TRACK_SWITCHED), never by selectAudioTrack itself.
    const sync = await page.evaluate((id) => { const p = (window as any).__lab.player; p.selectAudioTrack(id); return p.getState().selection.audio; }, audio[1].id);
    expect(sync).not.toBe('A1');
    await page.waitForFunction(() => (window as any).__lab.log.some((e: any) => e.ev === 'selectionChange' && e.payload.audio === 'A1'), null, { timeout: 10000 });
    expect(await page.evaluate(() => (window as any).__lab.player.getState().tracks.audio.find((a: any) => a.default)?.id)).toBe('A1');
    expect((await framesAdvance(page)).dt).toBeGreaterThan(0.3);
  } else {
    test.info().annotations.push({ type: 'note', description: `native HLS audio tracks: ${audio.length}` });
  }
});

test('lazy loading: HLS loads only the hls.js chunk (non-WebKit)', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit with MMS uses native HLS');
  const scripts: string[] = [];
  page.on('request', (r) => { if (r.resourceType() === 'script') scripts.push(r.url()); });
  await load(page, { url: x(A, '-', 'hls_fmp4/master.m3u8') });
  const libs = scripts.filter((u) => /\/assets\/(hls|shaka|mpegts)/.test(u));
  expect(libs.length).toBe(1);
  expect(libs[0]).toMatch(/\/assets\/hls-/);
});

test('DASH via Shaka: frames advance', async ({ page }) => {
  const r = await load(page, { url: x(A, '-', 'dash_h264/manifest.mpd') });
  expect(r).toMatchObject({ ok: true, engine: 'shaka' });
  expect((await framesAdvance(page)).dt).toBeGreaterThan(0.5);
});

test('WebM VP9/Opus and TS VOD', async ({ page, browserName }) => {
  const w = await load(page, { url: x(A, '-', 'webm_vp9_opus.webm') });
  if (w.ok) expect((await framesAdvance(page)).dt).toBeGreaterThan(0.3);
  else expect(['UNSUPPORTED_CODEC', 'UNSUPPORTED_CONTAINER', 'UNKNOWN']).toContain(w.err.code);
  const t = await load(page, { url: x(A, '-', 'ts_h264_aac.ts') });
  expect(t).toMatchObject({ ok: true, engine: 'mpegts' });
  expect((await framesAdvance(page)).dt).toBeGreaterThan(0.3);
  void browserName;
});

test('subtitles: WebVTT url + content, on/off, offset shifts cues', async ({ page }) => {
  await load(page, { url: x(A, '-', 'mp4_h264_aac.mp4') });
  const res = await page.evaluate(async (vtt) => {
    const p = (window as any).__lab.player;
    const t1 = await p.addSubtitle({ url: vtt, format: 'vtt', language: 'en', label: 'url' });
    const t2 = await p.addSubtitle({ content: 'WEBVTT\n\n00:00:02.000 --> 00:00:03.000\nhello\n', format: 'vtt', language: 'it', label: 'content' });
    p.selectTextTrack(t1.id);
    const v = document.querySelector('video')!;
    const tracks = Array.from(v.textTracks).filter((t) => t.mode === 'showing');
    const before = tracks[0]?.cues?.[0]?.startTime;
    p.setSubtitleOffset(2);
    const after = Array.from(v.textTracks).filter((t) => t.mode === 'showing')[0]?.cues?.[0]?.startTime;
    p.selectTextTrack(null);
    const showingOff = Array.from(v.textTracks).filter((t) => t.mode === 'showing').length;
    let srt = '';
    try { await p.addSubtitle({ url: vtt, format: 'srt' }); } catch (e: any) { srt = e.code; }
    return { ids: [t1.id, t2.id], count: tracks.length, before, after, showingOff, srt };
  }, x(A, '-', 'subs.vtt'));
  expect(res.count).toBe(1);
  expect(res.before).toBe(1);
  expect(res.after).toBe(3);
  expect(res.showingOff).toBe(0);
  expect(res.srt).toBe('UNSUPPORTED_SUBTITLE_FORMAT');
});

test('subtitles: sidecar leaves no ghost track after reload with keepSelection', async ({ page }) => {
  await load(page, { url: x(A, '-', 'mp4_h264_aac.mp4') });
  const before = await page.evaluate(() => document.querySelector('video')!.textTracks.length);
  await page.evaluate(async (vtt) => {
    const p = (window as any).__lab.player;
    const t = await p.addSubtitle({ url: vtt, format: 'vtt', language: 'en', label: 'side' });
    p.selectTextTrack(t.id);
  }, x(A, '-', 'subs.vtt'));
  expect(await page.evaluate(() => document.querySelector('video')!.textTracks.length)).toBe(before + 1);
  const r = await load(page, { url: x(A, '-', 'mp4_h264_aac.mp4'), subtitles: [{ url: x(A, '-', 'subs.vtt'), format: 'vtt', language: 'en', label: 'side' }] }, { keepSelection: true });
  expect(r.ok).toBe(true);
  await page.waitForFunction(() => (window as any).__lab.player.getState().selection.text?.startsWith('sidecar:'), null, { timeout: 10000 });
  const st = await page.evaluate(() => {
    const v = document.querySelector('video')!;
    const p = (window as any).__lab.player.getState();
    const showing = Array.from(v.textTracks).filter((t) => t.mode === 'showing');
    return { n: v.textTracks.length, text: p.tracks.text.map((t: any) => t.origin), showing: showing.length, cues: showing[0]?.cues?.length ?? 0 };
  });
  expect(st.n).toBe(before + 1);
  expect(st.text).toEqual(['sidecar']);
  expect(st.showing).toBe(1);
  expect(st.cues).toBeGreaterThan(0);
});

test('typed error: MP4 with AC-3 (browser oracle)', async ({ page }) => {
  const oracle = await page.evaluate(() => ({
    mse: (window as any).MediaSource?.isTypeSupported('audio/mp4; codecs="ac-3"') ?? false,
    cpt: document.createElement('video').canPlayType('video/mp4; codecs="avc1.4d401e,ac-3"'),
  }));
  const src = { url: x(A, '-', 'mp4_h264_ac3.mp4'), codecs: 'avc1.4d401e,ac-3' };
  const cp = await canPlay(page, src);
  const r = await load(page, src);
  if (!oracle.mse && oracle.cpt === '') {
    expect(['maybe', 'no']).toContain(cp.verdict);
    expect(r.ok).toBe(false);
    expect(['UNSUPPORTED_CODEC', 'UNKNOWN']).toContain(r.err.code);
    if (r.err.code === 'UNKNOWN') expect(r.err.confidence).toBe('likely');
  } else {
    expect(r.ok).toBe(true);
    expect((await framesAdvance(page)).dt).toBeGreaterThan(0.3);
  }
});

test('CORS off on origin B -> NETWORK_CORS likely (MSE engine)', async ({ page }) => {
  const cp = await canPlay(page, { url: x(B, 'cors=off', 'hls_fmp4/master.m3u8') });
  // CORS is an unknown only for MSE engines; WebKit with MMS picks native HLS (<video src>, no-cors).
  if (cp.engine !== 'html-video') expect(cp.unknowns).toContain('cors');
  await build(page, { engineIds: ['hlsjs'] });
  const r = await load(page, { url: x(B, 'cors=off', 'hls_fmp4/master.m3u8') });
  expect(r.err).toMatchObject({ code: 'NETWORK_CORS', confidence: 'likely', category: 'network-blocked' });
});

test('mixed content from https page (Q7): fetch engines blocked in preflight, <video> per caps policy', async ({ page }) => {
  await open(page, 'https://localhost:4443');
  await build(page, { engineIds: ['hlsjs', 'mpegts', 'shaka'] });
  // hls.js fetches over XHR/fetch: blockable mixed content -> typed preflight error, certain, with the policy id.
  const r = await load(page, { url: x(A, '-', 'hls_ts/master.m3u8') });
  expect(r.err).toMatchObject({ code: 'NETWORK_MIXED_CONTENT', phase: 'preflight' });
  const hls = await canPlay(page, { url: x(A, '-', 'hls_ts/master.m3u8') });
  expect(hls.reasons[0]).toMatchObject({ code: 'NETWORK_MIXED_CONTENT', confidence: 'certain', params: { outcome: 'blocked', policyId: 'web-fetch-blocked' } });
  await build(page);
  // <video src>: the table says the browser upgrades to https (Mixed Content Level 2); the report never guesses.
  const mp4 = await canPlay(page, { url: x(A, '-', 'mp4_h264_aac.mp4') });
  expect(mp4.mixedContent).toMatchObject({ isMixedContent: true, outcome: 'auto-upgraded', policyId: 'web-element-autoupgrade', confidence: 'spec', basis: { pageProtocol: 'https:', urlProtocol: 'http:', fetchedBy: 'element' } });
  expect(mp4.degraded[0]).toMatchObject({ code: 'NETWORK_MIXED_CONTENT' });
});

for (const status of [401, 403, 404]) {
  test(`HTTP ${status} after 3 segments -> refresh() once, then typed error`, async ({ page }) => {
    await build(page, { engineIds: ['hlsjs'], engineConfig: { hlsjs: { fragLoadPolicy: { default: { maxTimeToFirstByteMs: 8000, maxLoadTimeMs: 20000, timeoutRetry: null, errorRetry: null } } } } });
    const sid = `s${status}-${Math.random().toString(36).slice(2)}`;
    const res = await page.evaluate(async ([url, url2]) => {
      const p = (window as any).__lab.player;
      let calls = 0;
      const src = { url, id: 'src', refresh: async ({ reason }: any) => { calls++; (window as any).__reason = reason; return { url: url2 }; } };
      const err = await new Promise<any>((resolve) => {
        p.on('error', (e: any) => resolve(e));
        p.load(src).catch(() => undefined);
        setTimeout(() => resolve(null), 30000);
      });
      return { calls, reason: (window as any).__reason, err: err && { code: err.code, category: err.category, recovery: err.recovery } };
    }, [x(A, `status=${status};after=3;sid=${sid}`, 'hls_fmp4/master.m3u8'), x(A, `status=${status};after=0;sid=${sid}b`, 'hls_fmp4/master.m3u8')] as const);
    expect(res.calls).toBe(1);
    expect(res.reason).toBe(status === 404 ? 'gone' : 'auth');
    const code = status === 401 ? 'NETWORK_UNAUTHORIZED' : status === 403 ? 'NETWORK_FORBIDDEN' : 'NETWORK_GONE';
    expect(res.err).toMatchObject({ code, category: status === 404 ? 'source-gone' : 'auth', recovery: 'other-source' });
  });
}

test('429 -> retryAfterMs set (Retry-After exposed via CORS)', async ({ page }) => {
  await build(page, { engineIds: ['hlsjs'], engineConfig: { hlsjs: { fragLoadPolicy: { default: { maxTimeToFirstByteMs: 8000, maxLoadTimeMs: 20000, timeoutRetry: null, errorRetry: null } } } } });
  const err = await page.evaluate((url) => new Promise<any>((resolve) => {
    const p = (window as any).__lab.player;
    p.on('error', (e: any) => resolve(e));
    p.load({ url }).catch((e: any) => resolve(e));
    setTimeout(() => resolve(null), 20000);
  }), x(A, `status=429;after=0;sid=r${Date.now()}`, 'hls_fmp4/master.m3u8'));
  const r = { err };
  expect(r.err).toMatchObject({ code: 'NETWORK_RATE_LIMITED', category: 'rate-limit', recovery: 'retry-same' });
  expect(r.err.retryAfterMs).toBe(3000);
});

test('html200 -> SOURCE_NOT_MEDIA via inspect sniff; extensionless + filename -> engine', async ({ page }) => {
  const cp = await canPlay(page, { url: x(A, '-', 'dl/n5') }, { inspect: 'sniff' });
  expect(cp).toMatchObject({ verdict: 'no', reasons: [{ code: 'SOURCE_NOT_MEDIA' }] });
  const ts = await canPlay(page, { url: x(A, '-', 'dl/c3'), hints: { filename: 'rec.ts' } });
  expect(ts).toMatchObject({ engine: 'mpegts', kindEvidence: 'filename' });
  const sniffed = await canPlay(page, { url: x(A, '-', 'dl/h4') }, { inspect: 'sniff' });
  expect(sniffed).toMatchObject({ kind: 'hls', kindEvidence: 'sniff' });
});

test('live TS: drop -> reconnecting then resume', async ({ page }) => {
  await build(page, { maxReconnects: 3 });
  const r = await load(page, { url: x(A, 'drop-after=4', 'live/ch.ts'), live: true });
  expect(r).toMatchObject({ ok: true, engine: 'mpegts' });
  await page.waitForFunction(() => (window as any).__lab.log.some((e: any) => e.ev === 'reconnecting'), null, { timeout: 25000 });
  // The server drops every connection 4 s after it opens, so measure as soon as playback is back, not across the next drop.
  await page.waitForFunction(() => (window as any).__lab.player.getState().status === 'playing', null, { timeout: 10000 });
  expect((await framesAdvance(page, 1500)).dt).toBeGreaterThan(0.3);
});

test('live TS: stall -> reconnects up to maxReconnects then STALL_TIMEOUT', async ({ page }) => {
  test.setTimeout(120_000);
  await build(page, { maxReconnects: 2, stallTimeoutMs: 3000 });
  await load(page, { url: x(A, 'stall-after=3', 'live/ch.ts'), live: true });
  await page.waitForFunction(() => (window as any).__lab.log.some((e: any) => e.ev === 'error'), null, { timeout: 90000 });
  const log = await page.evaluate(() => (window as any).__lab.log.filter((e: any) => e.ev === 'reconnecting' || e.ev === 'error').map((e: any) => e.ev === 'error' ? { ev: 'error', code: e.payload.code, recovery: e.payload.recovery } : { ev: e.ev, attempt: e.payload.attempt }));
  expect(log.filter((e: any) => e.ev === 'reconnecting').length).toBe(2);
  expect(log.at(-1)).toMatchObject({ ev: 'error', code: 'STALL_TIMEOUT', recovery: 'retry-same' });
});

test('live HLS sliding window plays', async ({ page }) => {
  const r = await load(page, { url: x(A, '-', 'live/hls/index.m3u8'), live: true });
  expect(r.ok).toBe(true);
  expect((await framesAdvance(page, 3000)).dt).toBeGreaterThan(0.5);
});

test('zap: 20 rapid loads on live TS with maxconn=1 -> one connection, no 403', async ({ page, request }) => {
  await request.get(`${A}/__reset`);
  const out = await page.evaluate(async (url) => {
    const p = (window as any).__lab.player;
    const all = [];
    for (let i = 0; i < 20; i++) all.push(p.load({ url, live: true }).then(() => 'ok', (e: any) => e.code));
    const res = await Promise.all(all);
    await new Promise((r) => setTimeout(r, 2500));
    const v = document.querySelector('video')!;
    return { res, src: v.src, errors: (window as any).__lab.log.filter((e: any) => e.ev === 'error').map((e: any) => e.payload.code) };
  }, x(A, 'maxconn=1', 'live/ch.ts'));
  await page.waitForTimeout(1500);
  const stats = await (await request.get(`${A}/__stats`)).json();
  expect(out.res.slice(0, 19).every((c: string) => c === 'ABORTED')).toBe(true);
  expect(out.res[19]).toBe('ok');
  expect(stats.live403).toBe(0);
  expect(stats.liveOpen).toBe(1);
  expect(out.errors).toEqual([]);
  expect(out.src.startsWith('blob:') || out.src === '').toBe(true);
});

test('canPlay/load consistency across fixtures', async ({ page }) => {
  // Real codecs (ffprobe of the fixtures); HLS uses inspect:'manifest' (read by the registered hls.js adapter).
  const fixtures: Array<[string, string | undefined]> = [
    ['mp4_h264_aac.mp4', 'avc1.4d401e,mp4a.40.2'], ['webm_vp9_opus.webm', 'vp09.00.10.08,opus'], ['mp4_h264_ac3.mp4', 'avc1.4d401e,ac-3'],
    ['ts_h264_aac.ts', 'avc1.4d401e,mp4a.40.2'], ['hls_ts/master.m3u8', undefined], ['hls_fmp4/master.m3u8', undefined],
    ['dash_h264/manifest.mpd', undefined], ['../test-media/03_mkv_h264_ac3.mkv', 'avc1.4d401e,ac-3'],
  ];
  const rows = [];
  for (const [f, codecs] of fixtures) {
    const src = { url: x(A, '-', f), ...(codecs ? { codecs } : {}) };
    const cp = await canPlay(page, src, f.endsWith('.m3u8') ? { inspect: 'manifest' } : {});
    const r = await load(page, src);
    const adv = r.ok ? (await framesAdvance(page, 1500)).dt : 0;
    rows.push({ f, verdict: cp.verdict, engine: cp.engine, ok: r.ok, code: r.ok ? null : r.err.code, adv });
    if (cp.verdict === 'no') { expect(r.ok, f).toBe(false); expect(r.err.code, f).toBe(cp.reasons[0].code); }
    if (cp.verdict === 'yes') expect(adv, f).toBeGreaterThan(0.2);
  }
  test.info().annotations.push({ type: 'matrix', description: JSON.stringify(rows) });
  expect(rows.filter((r) => r.verdict === 'yes').length, JSON.stringify(rows)).toBeGreaterThan(0);
});

test('redaction: headers and token params never appear in payloads', async ({ page }) => {
  await build(page, { engineIds: ['hlsjs'] });
  const dump = await page.evaluate(async (url) => {
    const p = (window as any).__lab.player;
    await p.load({ url, headers: { Authorization: 'Bearer SECRET123' } }).catch(() => undefined);
    return JSON.stringify((window as any).__lab.log);
  }, x(A, `status=403;after=0;sid=red${Date.now()}`, 'hls_fmp4/master.m3u8') + '?token=SECRET456');
  expect(dump).not.toContain('SECRET123');
  expect(dump).not.toContain('SECRET456');
});
