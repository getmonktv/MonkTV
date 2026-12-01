import { expect, test, type Page } from '@playwright/test';

// SILENCE: chromium --mute-audio, firefox media.volume_scale=0, every player is built muted. System volume is never touched.
const A = 'http://localhost:4000';
const x = (t: string, f: string) => `${A}/x/${encodeURIComponent(t)}/${f}`;

async function ready(page: Page, opts: Record<string, unknown> = {}) {
  await page.goto(`${A}/`);
  await page.waitForFunction(() => !!(window as any).__lab);
  await page.evaluate((o) => { (window as any).__lab.build({ muted: true, ...o }); }, opts);
}

async function addSub(page: Page, sub: Record<string, unknown>) {
  return page.evaluate(async (s) => {
    const lab = (window as any).__lab;
    await lab.player.load({ url: lab.x(lab.A, '-', 'mp4_h264_aac.mp4') });
    try { const t = await lab.player.addSubtitle(s); return { ok: true, track: t }; }
    catch (e: any) { return { ok: false, code: e.code, fatal: e.fatal, format: e.params?.format }; }
  }, sub);
}

const SRT = '1\n00:00:00,500 --> 00:00:03,000\nHello\n';
const ASS = '[Script Info]\nScriptType: v4.00+\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.50,0:00:03.00,Default,,0,0,0,,Hello\n';

test('SRT sidecar: typed non-fatal UNSUPPORTED_SUBTITLE_FORMAT (Q2 gate: media-captions not adopted, WebVTT-only)', async ({ page }) => {
  await ready(page);
  expect(await addSub(page, { content: SRT, format: 'srt', language: 'en' })).toEqual({ ok: false, code: 'UNSUPPORTED_SUBTITLE_FORMAT', fatal: false, format: 'srt' });
});

test('ASS without @monktv/player-subs-ass: typed error, playback continues (no text parser in v1)', async ({ page }) => {
  await ready(page);
  expect(await addSub(page, { content: ASS, format: 'ass', language: 'en' })).toEqual({ ok: false, code: 'UNSUPPORTED_SUBTITLE_FORMAT', fatal: false, format: 'ass' });
  expect(await page.evaluate(() => (window as any).__lab.player.getState().status)).not.toBe('error');
});

test('ASS renderer routing: an unavailable renderer (no OffscreenCanvas/WASM) degrades to the engine path', async ({ page }) => {
  await page.goto(`${A}/`);
  await page.waitForFunction(() => !!(window as any).__lab);
  const r = await page.evaluate(async (ass) => {
    const lab = (window as any).__lab;
    let attached = 0;
    const off = { id: 'off', formats: ['ass'], isAvailable: () => false, attach: async () => { attached++; throw new Error('never'); } };
    lab.build({ muted: true, subtitleRenderers: [off] });
    await lab.player.load({ url: lab.x(lab.A, '-', 'mp4_h264_aac.mp4') });
    const a = await lab.player.addSubtitle({ content: ass, format: 'ass' }).then(() => 'ok', (e: any) => e.code);
    const on = { id: 'on', formats: ['ass'], isAvailable: () => true, attach: async () => ({ track: { id: 'ass:1', origin: 'sidecar', format: 'ass', supported: true }, destroy() {} }) };
    lab.build({ muted: true, subtitleRenderers: [on] });
    await lab.player.load({ url: lab.x(lab.A, '-', 'mp4_h264_aac.mp4') });
    const b = await lab.player.addSubtitle({ content: ass, format: 'ass' });
    return { a, attached, b: b.id, listed: lab.player.getState().tracks.text.some((t: any) => t.id === 'ass:1') };
  }, ASS);
  expect(r).toEqual({ a: 'UNSUPPORTED_SUBTITLE_FORMAT', attached: 0, b: 'ass:1', listed: true });
});

test('features: fullscreen / PiP / Media Session / AirPlay are feature-detected (no UA sniffing)', async ({ page, browserName }) => {
  await ready(page);
  const r = await page.evaluate(() => {
    const lab = (window as any).__lab;
    const v = document.querySelector('video')!;
    const f = lab.features;
    const off = f.bindMediaSession(lab.player, { title: 'Lab' });
    const meta = 'mediaSession' in navigator ? navigator.mediaSession.metadata?.title ?? null : null;
    off();
    return {
      fs: f.fullscreenSupport(v), pip: f.pipSupport(v), ms: f.mediaSessionSupported(), air: f.airplaySupported(), meta,
      // Independent ground truth from the same globals, so the test holds on any engine version.
      truth: {
        fs: typeof v.requestFullscreen === 'function' ? 'element' : typeof (v as any).webkitEnterFullscreen === 'function' ? 'webkit-video' : 'none',
        pipStd: typeof (v as any).requestPictureInPicture === 'function',
        pipWk: typeof (v as any).webkitSetPresentationMode === 'function',
        ms: 'mediaSession' in navigator,
        air: 'WebKitPlaybackTargetAvailabilityEvent' in window,
      },
    };
  });
  expect(r.fs).toBe(r.truth.fs);
  expect(r.pip).toBe(r.truth.pipStd ? 'standard' : r.truth.pipWk ? 'webkit' : 'none');
  expect(r.ms).toBe(r.truth.ms);
  expect(r.air).toBe(r.truth.air);
  if (r.ms) expect(r.meta).toBe('Lab');
  if (browserName === 'chromium') expect({ fs: r.fs, pip: r.pip, ms: r.ms, air: r.air }).toEqual({ fs: 'element', pip: 'standard', ms: true, air: false });
  if (browserName === 'firefox') expect({ fs: r.fs, air: r.air }).toEqual({ fs: 'element', air: false });
});

test('Q8 HLS engine order: native first only with ManagedMediaSource (or without any MSE), else hls.js', async ({ page, browserName }) => {
  await ready(page);
  const r = await page.evaluate(async (url) => {
    const lab = (window as any).__lab;
    const v = document.createElement('video');
    const native = v.canPlayType('application/vnd.apple.mpegurl') !== '';
    const mms = 'ManagedMediaSource' in window;
    const mse = 'MediaSource' in window;
    const res = await lab.player.canPlay({ url });
    return { native, mms, mse, engine: res.engine, order: res.candidates.map((c: any) => c.engine) };
  }, x('-', 'hls_ts/master.m3u8'));
  const nativeFirst = r.native && (r.mms || !r.mse);
  expect(r.order[0]).toBe(nativeFirst ? 'html-video' : 'hlsjs');
  if (browserName === 'chromium' || browserName === 'firefox') expect(r.order[0]).toBe('hlsjs');
  test.info().annotations.push({ type: 'runtime', description: JSON.stringify(r) });
});

test('Q7 mixed-content report on canPlay: deterministic, tied to a policy id', async ({ page }) => {
  await ready(page);
  const r = await page.evaluate(async () => (await (window as any).__lab.player.canPlay({ url: '/x/-/mp4_h264_aac.mp4' })).mixedContent);
  // The lab page is http://localhost: nothing is mixed content, and the report says why.
  expect(r).toMatchObject({ isMixedContent: false, outcome: 'not-applicable', basis: { pageProtocol: 'http:', urlProtocol: 'http:', fetchedBy: 'element' } });
});
