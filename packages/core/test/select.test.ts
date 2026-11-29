import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/evaluate';
import { nativeHlsFirst, selectEngine } from '../src/select';
import { ALL, caps } from './helpers';
import type { Capabilities, PlayerSource } from '../src/types';

const chromeMaybe = caps('web-chromium', { nativeHls: 'maybe' });
const chromeNone = caps('web-chromium');
const safariMms = caps('web-safari', { nativeHls: 'maybe', managedMediaSource: true, mse: true });
const safariNoMms = caps('web-safari', { nativeHls: 'probably', managedMediaSource: false });
const firefox = caps('web-firefox');

const hls: PlayerSource = { url: 'http://localhost:4000/v/master.m3u8' };
const table: Array<[string, Capabilities, PlayerSource, boolean, string[]]> = [
  ['Chrome with canPlayType HLS maybe => hlsjs first', chromeMaybe, hls, false, ['hlsjs', 'html-video']],
  ['Chrome without native HLS', chromeNone, hls, false, ['hlsjs']],
  ['Safari with MMS => html-video', safariMms, hls, false, ['html-video', 'hlsjs']],
  ['Safari without MMS', safariNoMms, hls, false, ['hlsjs', 'html-video']],
  ['Safari + headers => hlsjs', safariMms, { ...hls, headers: { 'X-A': '1' } }, false, ['hlsjs']],
  ['Safari + requestFilter => hlsjs', safariMms, hls, true, ['hlsjs']],
  ['drm => shaka', chromeNone, { ...hls, drm: { systems: { clearkey: {} } } }, false, ['shaka']],
  ['dash => shaka', firefox, { url: 'http://a/m.mpd' }, false, ['shaka']],
  ['ts live => mpegts', firefox, { url: 'http://a/live.ts', live: true }, false, ['mpegts']],
  ['ts vod => mpegts', firefox, { url: 'http://a/v.ts' }, false, ['mpegts']],
  ['mp4 => html-video', firefox, { url: 'http://a/v.mp4' }, false, ['html-video']],
];

// [managedMediaSource, mse, native first when canPlayType answers for HLS]
it.each([[true, true, true], [true, false, true], [false, true, false], [false, false, true]])(
  'nativeHlsFirst: ManagedMediaSource %s, MSE %s -> %s', (managedMediaSource, mse, first) => {
    for (const nativeHls of ['', 'maybe', 'probably'] as const) {
      expect(nativeHlsFirst(caps('web-safari', { managedMediaSource, mse, nativeHls }))).toBe(nativeHls !== '' && first);
    }
  });

describe('selectEngine', () => {
  it.each(table)('%s', (_n, c, src, rf, expected) => {
    const r = selectEngine(evaluate(src, c, ALL).kind, evaluate(src, c, ALL).container, ALL, c, src, { hasRequestFilter: rf });
    expect(r.map((x) => x.engine)).toEqual(expected);
  });
  it('unregistered engine -> ENGINE_NOT_INSTALLED candidate', () => {
    const only = ALL.filter((e) => e.id === 'html-video');
    const r = evaluate(hls, chromeNone, only);
    expect(r.verdict).toBe('no');
    expect(r.candidates[0]).toMatchObject({ engine: 'hlsjs', verdict: 'no' });
    expect(r.reasons[0]!.code).toBe('ENGINE_NOT_INSTALLED');
  });
  it('engineOrder override', () => {
    const r = selectEngine('hls', undefined, ALL, chromeMaybe, hls, { engineOrder: { hls: ['html-video'] } });
    expect(r.map((x) => x.engine)).toEqual(['html-video']);
  });
});
