import { describe, expect, it } from 'vitest';
import { caps as web } from '../src/caps/web';
import { caps as tizen } from '../src/caps/tizen';
import { caps as webos } from '../src/caps/webos';
import { caps as android } from '../src/caps/android';
import { caps as ios } from '../src/caps/ios';
import { capabilitiesFromTable, mixedContentReport, nativeHlsFirst, selectEngine } from '../src/index';
import type { CapsTable, RuntimeProbe } from '../src/types';
import { ALL, caps } from './helpers';

const runtime = (web: Partial<RuntimeProbe['web']> = {}): RuntimeProbe => ({
  platform: 'web-chromium',
  web: { mse: true, managedMediaSource: false, eme: true, nativeHls: '', secureContext: true, pageOrigin: 'file://', pageProtocol: 'file:', ...web },
  answers: {}, drm: {}, probedAt: 0,
});
const hls = { url: 'https://cdn.example/master.m3u8' };

function cells(t: CapsTable): Array<{ confidence?: string; source?: string }> {
  const out: Array<{ confidence?: string; source?: string }> = [];
  const walk = (v: unknown) => {
    if (v && typeof v === 'object') {
      if ('level' in (v as object)) out.push(v as { confidence?: string });
      else for (const x of Object.values(v as object)) walk(x);
    }
  };
  walk(t.table);
  return out;
}

describe('generated caps tables (P3)', () => {
  it.each([web, tizen, webos, android, ios])('%s: every cell has a confidence and a source', (t) => {
    const all = cells(t as CapsTable);
    expect(all.length).toBeGreaterThan(20);
    for (const c of all) {
      expect(['spec', 'probed', 'device-verified']).toContain(c.confidence);
      expect(c.source).toBeTruthy();
    }
  });
  it('tizen and webos default engineOrder puts native HLS first (Q8)', () => {
    expect(tizen.engineOrder.hls).toEqual(['html-video', 'hlsjs']);
    expect(webos.engineOrder.hls).toEqual(['html-video', 'hlsjs']);
  });
  it('tizen/webos tables only describe their own platform; web has no TV entries', () => {
    expect(Object.keys(tizen.table)).toEqual(['tizen']);
    expect(Object.keys(webos.table)).toEqual(['webos']);
    expect(Object.keys(web.table)).not.toContain('tizen');
  });
  it('a TV table pins the platform and selects native first even without ManagedMediaSource', () => {
    const c = capabilitiesFromTable(tizen as CapsTable, runtime({ nativeHls: 'maybe' }));
    expect(c.platform).toBe('tizen');
    expect(selectEngine('hls', undefined, ALL, c, hls).map((r) => r.engine)).toEqual(['html-video', 'hlsjs']);
  });
  it('a TV table yields hls.js when the app needs headers (native <video> cannot send them)', () => {
    const c = capabilitiesFromTable(webos as CapsTable, runtime({ nativeHls: 'maybe' }));
    expect(selectEngine('hls', undefined, ALL, c, { ...hls, headers: { Authorization: 'x' } }).map((r) => r.engine)).toEqual(['hlsjs']);
  });
  it('a TV table puts hls.js first when audio switching is required and audioTracks is missing', () => {
    const c = capabilitiesFromTable(tizen as CapsTable, runtime({ nativeHls: 'maybe', audioTracks: false }));
    expect(selectEngine('hls', undefined, ALL, c, { ...hls, needsAudioTracks: true }).map((r) => r.engine)).toEqual(['hlsjs', 'html-video']);
  });
});

describe('android table (react-native-video, no FFmpeg extension)', () => {
  const media3 = android.table.android.media3;
  it('only describes media3 on android, and every kind goes to it', () => {
    expect(Object.keys(android.table)).toEqual(['android']);
    expect(Object.keys(android.table.android)).toEqual(['media3']);
    expect(new Set(Object.values(android.engineOrder).flat())).toEqual(new Set(['media3']));
  });
  it('a codec that needs a device decoder or passthrough is never a yes', () => {
    const { video, audio } = media3.codecs;
    for (const c of [audio.ac3, audio.eac3, audio.dts, audio.truehd, audio.mp2, video.hevc, video['hevc-main10'], video['h264-hi10p'], video.av1, video.mpeg2, video.vc1]) expect(c.level).toBe('device');
  });
});

describe('Q8 web native-first rule', () => {
  it('Safari 17.1+ (native HLS + ManagedMediaSource): native first', () => {
    expect(nativeHlsFirst(caps('web-safari', { nativeHls: 'maybe', managedMediaSource: true }))).toBe(true);
  });
  it('iOS 15-17.0 (native HLS, no MSE, no MMS): native first, best effort', () => {
    expect(nativeHlsFirst(caps('web-safari', { nativeHls: 'maybe', mse: false, managedMediaSource: false }))).toBe(true);
  });
  it('native HLS with MSE but no MMS (e.g. older Safari, Chromium with native HLS): hls.js first', () => {
    expect(nativeHlsFirst(caps('web-safari', { nativeHls: 'probably', managedMediaSource: false }))).toBe(false);
    expect(nativeHlsFirst(caps('web-chromium', { nativeHls: 'maybe' }))).toBe(false);
  });
  it('no native HLS: never native first', () => {
    expect(nativeHlsFirst(caps('web-firefox', { managedMediaSource: true }))).toBe(false);
  });
});

describe('Q7 mixed-content report', () => {
  const page = (proto: string, secure: boolean, chromium?: number) =>
    capabilitiesFromTable(web as CapsTable, runtime({ pageProtocol: proto, secureContext: secure, ...(chromium ? { chromium } : {}) }));
  it('https page + http media through <video>: auto-upgraded per policy, with id and confidence', () => {
    const r = mixedContentReport(page('https:', true, 120), 'http://x/a.mp4', 'html-video');
    expect(r).toMatchObject({ isMixedContent: true, outcome: 'auto-upgraded', policyId: 'web-element-autoupgrade', confidence: 'spec' });
  });
  it('Chromium < 80 treats media as optionally-blockable: allowed', () => {
    expect(mixedContentReport(page('https:', true, 68), 'http://x/a.mp4', 'html-video').outcome).toBe('allowed');
  });
  it('https page + http media through an MSE engine (fetch/XHR): blocked', () => {
    expect(mixedContentReport(page('https:', true), 'http://x/a.m3u8', 'hlsjs')).toMatchObject({ isMixedContent: true, outcome: 'blocked', policyId: 'web-fetch-blocked' });
  });
  it('packaged TV app (file: origin) is never mixed content', () => {
    const c = capabilitiesFromTable(tizen as CapsTable, runtime({ pageProtocol: 'file:', secureContext: false }));
    expect(mixedContentReport(c, 'http://x/a.m3u8', 'hlsjs')).toMatchObject({ isMixedContent: false, outcome: 'not-applicable' });
  });
  it('without a caps table the outcome is unknown, never guessed', () => {
    const c = capabilitiesFromTable(undefined, runtime({ pageProtocol: 'https:' }));
    expect(mixedContentReport(c, 'http://x/a.mp4', 'html-video').outcome).toBe('unknown');
  });
});
