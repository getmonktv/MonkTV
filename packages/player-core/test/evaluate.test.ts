import { describe, expect, it } from 'vitest';
import { canPlayStatic, evaluate, evaluateFormat, parseCodec } from '../src/evaluate';
import type { EngineAdapter, PlayerSource } from '../src/types';
import { ALL, caps, fakeEngine, no, yes } from './helpers';
import { caps as WEB } from '../src/caps/web';

const MSE = 'MediaSource.isTypeSupported';

describe('evaluate (strict rules)', () => {
  it('mixed content through an MSE engine (fetch) -> no, certain, with the policy id (Q7)', () => {
    const c = { ...caps('web-chromium', { pageProtocol: 'https:', pageOrigin: 'https://app' }), mixedContent: WEB.origin.mixedContent };
    const r = evaluate({ url: 'http://cdn/x.m3u8' }, c, ALL);
    expect(r.verdict).toBe('no');
    expect(r.reasons[0]).toMatchObject({ code: 'NETWORK_MIXED_CONTENT', confidence: 'certain', params: { outcome: 'blocked', policyId: 'web-fetch-blocked' } });
  });
  it('mixed content through <video> -> degraded (auto-upgraded per policy), report attached (Q7)', () => {
    const c = { ...caps('web-chromium', { pageProtocol: 'https:', pageOrigin: 'https://app', chromium: 120 }), mixedContent: WEB.origin.mixedContent };
    const r = evaluate({ url: 'http://cdn/x.mp4' }, c, ALL);
    expect(r.degraded[0]).toMatchObject({ code: 'NETWORK_MIXED_CONTENT', params: { outcome: 'auto-upgraded' } });
    expect(r.mixedContent).toMatchObject({ isMixedContent: true, outcome: 'auto-upgraded', policyId: 'web-element-autoupgrade', confidence: 'spec' });
  });
  it('userAgent on web -> no for every engine', () => {
    const r = evaluate({ url: 'http://localhost:4000/x.m3u8', userAgent: 'VLC' }, caps('web-chromium'), ALL);
    expect(r.verdict).toBe('no');
    expect(r.candidates.every((c) => c.reasons.some((x) => x.code === 'NETWORK_HEADERS_UNSUPPORTED'))).toBe(true);
  });
  it('headers on html-video -> no NETWORK_HEADERS_UNSUPPORTED', () => {
    const r = evaluate({ url: 'http://localhost:4000/x.mp4', headers: { A: '1' } }, caps('web-chromium'), ALL);
    expect(r.verdict).toBe('no');
    expect(r.reasons[0]!.code).toBe('NETWORK_HEADERS_UNSUPPORTED');
  });
  it('requestFilter on mpegts -> not blocked, degraded (static headers only)', () => {
    const r = evaluate({ url: 'http://localhost:4000/live.ts', live: true, codecs: 'avc1.64001f,mp4a.40.2' }, caps('web-chromium', {}, {
      [`${MSE}|video/mp4; codecs="avc1.64001f"`]: yes(), [`${MSE}|audio/mp4; codecs="mp4a.40.2"`]: yes(),
    }), ALL, { hasRequestFilter: true });
    expect(r.verdict).not.toBe('no');
    expect(r.degraded.some((d) => d.params?.feature === 'requestFilter')).toBe(true);
  });
  it('unknown codecs -> maybe + unknowns codecs', () => {
    const r = evaluate({ url: 'http://localhost:4000/v.mp4' }, caps('web-chromium'), ALL);
    expect(r.verdict).toBe('maybe');
    expect(r.unknowns).toContain('codecs');
    expect(r.kindEvidence).toBe('url-extension');
  });
  it('yes only with known codecs confirmed by probe (MSE)', () => {
    const c = caps('web-chromium', {}, { [`${MSE}|video/mp4; codecs="avc1.64001f"`]: yes(), [`${MSE}|audio/mp4; codecs="mp4a.40.2"`]: yes() });
    const r = evaluate({ url: 'http://localhost:4000/v/master.m3u8', codecs: 'avc1.64001f,mp4a.40.2' }, c, ALL);
    expect(r).toMatchObject({ verdict: 'yes', engine: 'hlsjs' });
  });
  it('known codecs without probe -> maybe (canPlayStatic never says yes)', () => {
    const c = caps('web-chromium', {}, { [`${MSE}|video/mp4; codecs="avc1.64001f"`]: yes(), [`${MSE}|audio/mp4; codecs="mp4a.40.2"`]: yes() });
    const r = canPlayStatic({ url: 'http://localhost:4000/v/master.m3u8', codecs: 'avc1.64001f,mp4a.40.2' }, c, ALL);
    expect(r.verdict).toBe('maybe');
  });
  it('html-video yes needs static yes + canPlayType probably', () => {
    const c = caps('web-chromium', {}, { 'canPlayType|video/mp4; codecs="avc1.64001f"': { supported: true, raw: 'probably', via: 'canPlayType' }, 'canPlayType|video/mp4; codecs="mp4a.40.2"': { supported: true, raw: 'probably', via: 'canPlayType' } });
    expect(evaluate({ url: 'http://localhost:4000/v.mp4', codecs: 'avc1.64001f,mp4a.40.2' }, c, ALL).verdict).toBe('yes');
    const c2 = caps('web-chromium', {}, { 'canPlayType|video/mp4; codecs="avc1.64001f"': { supported: true, raw: 'maybe', via: 'canPlayType' }, 'canPlayType|video/mp4; codecs="mp4a.40.2"': { supported: true, raw: 'probably', via: 'canPlayType' } });
    expect(evaluate({ url: 'http://localhost:4000/v.mp4', codecs: 'avc1.64001f,mp4a.40.2' }, c2, ALL).verdict).toBe('maybe');
  });
  it('only audio track unsupported -> no; one of several -> degraded', () => {
    const base = { [`${MSE}|video/mp4; codecs="avc1.64001f"`]: yes(), [`${MSE}|audio/mp4; codecs="ac-3"`]: no(), [`${MSE}|audio/mp4; codecs="mp4a.40.2"`]: yes() };
    const c = caps('web-chromium', {}, base);
    const one = evaluate({ url: 'http://localhost:4000/a.m3u8', codecs: 'avc1.64001f,ac-3' }, c, ALL);
    expect(one.verdict).toBe('no');
    expect(one.reasons[0]).toMatchObject({ code: 'UNSUPPORTED_CODEC', evidence: 'probe' });
    expect(one.reasons[0]!.message).toMatch(/Chromium.*ac-3/);
    const two = evaluate({ url: 'http://localhost:4000/a.m3u8', codecs: 'avc1.64001f,ac-3,mp4a.40.2' }, c, ALL);
    expect(two.verdict).toBe('yes');
    expect(two.degraded[0]!.code).toBe('UNSUPPORTED_CODEC');
  });
  it('static no on Firefox AC-3 without probe -> no (static evidence)', () => {
    const r = evaluate({ url: 'http://localhost:4000/a.mkv', codecs: 'avc1.64001f,ac-3' }, caps('web-firefox'), ALL);
    expect(r.verdict).toBe('no');
    expect(r.reasons.some((x) => x.code === 'UNSUPPORTED_CODEC' && x.evidence === 'static')).toBe(true);
  });
  it('notWebReady caps at maybe', () => {
    const c = caps('web-chromium', {}, { 'canPlayType|video/mp4; codecs="avc1.64001f"': { supported: true, raw: 'probably', via: 'canPlayType' } });
    const r = evaluate({ url: 'http://localhost:4000/v.mp4', codecs: 'avc1.64001f', hints: { notWebReady: true } }, c, ALL);
    expect(r.verdict).toBe('maybe');
    expect(r.reasons.some((x) => x.code === 'SOURCE_NOT_WEB_READY')).toBe(true);
  });
  it('cross-origin on MSE engine -> unknowns cors, never no', () => {
    const r = evaluate({ url: 'http://other:4001/v.m3u8' }, caps('web-chromium'), ALL);
    expect(r.verdict).toBe('maybe');
    expect(r.unknowns).toContain('cors');
  });
  it('TS VOD via mpegts.js -> maybe + seek degraded', () => {
    const c = caps('web-chromium', {}, { [`${MSE}|video/mp4; codecs="avc1.64001f"`]: yes(), [`${MSE}|audio/mp4; codecs="mp4a.40.2"`]: yes() });
    const r = evaluate({ url: 'http://localhost:4000/v.ts', codecs: 'avc1.64001f,mp4a.40.2' }, c, ALL);
    expect(r).toMatchObject({ verdict: 'maybe', engine: 'mpegts' });
    expect(r.degraded[0]).toMatchObject({ code: 'UNSUPPORTED_FEATURE', params: { feature: 'seek' } });
  });
  it('MKV on Safari -> no UNSUPPORTED_CONTAINER', () => {
    const r = evaluate({ url: 'http://localhost:4000/v.mkv' }, caps('web-safari', { nativeHls: 'probably' }), ALL);
    expect(r.verdict).toBe('no');
    expect(r.reasons[0]!.code).toBe('UNSUPPORTED_CONTAINER');
  });
  it('sniffed html -> SOURCE_NOT_MEDIA', () => {
    const r = evaluate({ url: 'http://localhost:4000/dl/x' }, caps('web-chromium'), ALL, { sniff: { notMedia: true } });
    expect(r).toMatchObject({ verdict: 'no', reasons: [{ code: 'SOURCE_NOT_MEDIA' }] });
  });
  it('html-video HLS in Firefox (no native) is not a candidate', () => {
    const r = evaluate({ url: 'http://localhost:4000/a.m3u8' }, caps('web-firefox'), ALL);
    expect(r.engine).toBe('hlsjs');
  });
  it('an unrecognised codec next to a confirmed one -> maybe, with a reason and unknowns codecs', () => {
    const c = caps('web-chromium', {}, { [`${MSE}|video/mp4; codecs="avc1.64001f"`]: yes() });
    const r = evaluateFormat('hlsjs', { url: 'http://localhost:4000/a.m3u8', codecs: 'avc1.64001f,zzzz' }, 'hls', c);
    expect(r).toMatchObject({ verdict: 'maybe', reasons: [{ code: 'UNKNOWN', params: { codec: 'zzzz' } }], unknowns: ['codecs'] });
    expect(r.reasons).toHaveLength(1);
  });
  it('a check without a reason still lowers the verdict to maybe (codec not probed, TS VOD), and never raises a no', () => {
    expect(evaluateFormat('hlsjs', { url: 'http://localhost:4000/a.m3u8', codecs: 'avc1.64001f' }, 'hls', caps('web-chromium')))
      .toEqual({ verdict: 'maybe', reasons: [], degraded: [], unknowns: ['device-cell'] });
    const ts: PlayerSource = { url: 'http://localhost:4000/v.ts', codecs: 'avc1.64001f' };
    const c = caps('web-chromium', {}, { [`${MSE}|video/mp4; codecs="avc1.64001f"`]: yes() });
    expect(evaluateFormat('mpegts', ts, 'progressive', c, { container: 'mpegts' })).toMatchObject({ verdict: 'maybe', reasons: [], unknowns: [] });
    expect(evaluateFormat('mpegts', ts, 'progressive', { ...c, runtime: { ...c.runtime, web: { ...c.runtime.web, mse: false } } }, { container: 'mpegts' }).verdict).toBe('no');
  });
  it('kindEvidence of an undeclared kind: drm for a DRM source, default otherwise', () => {
    expect(evaluate({ url: 'https://a/v', drm: { systems: { clearkey: {} } } }, caps('web-chromium'), ALL).kindEvidence).toBe('drm');
    expect(evaluate({ url: 'https://a/v' }, caps('web-chromium'), ALL).kindEvidence).toBe('default');
    expect(evaluate({ url: 'https://a/v.mpd', drm: { systems: { clearkey: {} } } }, caps('web-chromium'), ALL).kindEvidence).toBe('url-extension');
  });
  it('inspected codecs: used unless the source declares codecs; the checks of the source itself still apply', () => {
    const hlsjs = fakeEngine('hlsjs');
    const c = caps('web-chromium', {}, { [`${MSE}|video/mp4; codecs="avc1.64001f"`]: yes(), [`${MSE}|audio/mp4; codecs="ac-3"`]: no() });
    const source = { url: 'http://localhost:4000/a.m3u8' };
    expect(evaluate(source, c, [hlsjs], { inspectedCodecs: 'avc1.64001f' })).toMatchObject({ verdict: 'yes', engine: 'hlsjs', reasons: [], unknowns: [] });
    expect(evaluate(source, c, [hlsjs], { inspectedCodecs: 'ac-3' })).toMatchObject({ verdict: 'no', reasons: [{ code: 'UNSUPPORTED_CODEC' }] });
    expect(evaluate({ ...source, codecs: 'avc1.64001f' }, c, [hlsjs], { inspectedCodecs: 'ac-3' }).verdict).toBe('yes');
    expect(evaluate(source, c, [hlsjs], { inspectedCodecs: '' }).verdict).toBe('maybe');
    const pre = evaluate({ ...source, userAgent: 'VLC' }, c, [hlsjs], { inspectedCodecs: 'ac-3' });
    expect(pre.reasons.map((r) => r.code)).toEqual(['NETWORK_HEADERS_UNSUPPORTED', 'UNSUPPORTED_CODEC']);
  });
  it('inspected codecs: each adapter is asked once', () => {
    const asked: PlayerSource[] = [];
    const hlsjs: EngineAdapter = { ...fakeEngine('hlsjs'), evaluate: (s) => { asked.push(s); return { verdict: 'yes', reasons: [], degraded: [] }; } };
    const source = { url: 'http://localhost:4000/a.m3u8' };
    evaluate(source, caps('web-chromium'), [hlsjs], { inspectedCodecs: 'ac-3' });
    evaluate(source, caps('web-chromium'), [hlsjs]);
    expect(asked).toEqual([{ ...source, codecs: 'ac-3' }, source]);
    expect(source).toEqual({ url: 'http://localhost:4000/a.m3u8' });
  });
});

describe('parseCodec', () => {
  const cases: Array<[string, string | undefined]> = [
    ['flac', 'flac'], ['fLaC', 'flac'], ['FLAC', 'flac'],
    ['mp4v.60', 'mpeg2'], ['mp4v.61', 'mpeg2'], ['mp4v.62', 'mpeg2'], ['mp4v.63', 'mpeg2'], ['mp4v.64', 'mpeg2'], ['mp4v.65', 'mpeg2'],
    ['mp4v.61.1', 'mpeg2'], ['MP4V.61', 'mpeg2'], ['mp4v.66', undefined], ['mp4v.6', undefined], ['mp4v.20.9', undefined],
  ];
  it.each(cases)('%s -> %s', (raw, id) => { expect(parseCodec(raw)?.id).toBe(id); });
});
