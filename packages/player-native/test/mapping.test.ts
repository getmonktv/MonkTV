import { describe, expect, it } from 'vitest';
import type { PlayerSource } from '@monktv/player-core';
import { caps } from '@monktv/player-core/caps/android';
import { caps as iosCaps } from '@monktv/player-core/caps/ios';
import { MPV } from '../src/runtime';
import { evaluateNative } from '../src/can-play';
import { mapMedia3Error } from '../src/map-media3';
import { classifyNative, nativeHeaders, toNativeSource } from '../src/source';
import { seconds } from '../src/time';
import { mapTracks } from '../src/tracks';

const err = (code: number | string, causes: string[] = [], name = 'ERROR_CODE_X') => mapMedia3Error({
  errorString: `ExoPlaybackException: ${name}`, errorCode: typeof code === 'number' ? `2${code}` : code,
  errorStackTrace: ['androidx.media3.exoplayer.ExoPlaybackException: Source error', '\tat javax.net.ssl.SSLSocket.frame(Unknown Source:1)', ...causes.map((c) => `Caused by: ${c}`), '\t... 5 more'].join('\n'),
});

describe('mapMedia3Error', () => {
  it.each([
    [401, 'NETWORK_UNAUTHORIZED'], [403, 'NETWORK_FORBIDDEN'], [404, 'NETWORK_GONE'], [410, 'NETWORK_GONE'], [429, 'NETWORK_RATE_LIMITED'],
    [458, 'NETWORK_HTTP_STATUS'], [500, 'NETWORK_HTTP_STATUS'], [503, 'NETWORK_HTTP_STATUS'],
  ])('HTTP %i is %s with its status', (status, code) => {
    expect(err(2004, [`androidx.media3.datasource.HttpDataSource$InvalidResponseCodeException: Response code: ${status}`])).toMatchObject({ code, params: { httpStatus: status }, confidence: 'certain' });
  });
  it('keeps the status when the class names are obfuscated; without one it has none', () => {
    expect(err(2004, ['a.b.c: Response code: 403']).code).toBe('NETWORK_FORBIDDEN');
    expect(err(2004)).toMatchObject({ code: 'NETWORK_HTTP_STATUS', confidence: 'likely' });
    expect(err(2004).params).toBeUndefined();
    expect(err(4001, ['x.y: Response code: 403']).code).toBe('DECODER_INIT_FAILED');
  });
  it.each<[number, string, string[]]>([
    [1002, 'LIVE_BEHIND_WINDOW', []],
    [2001, 'NETWORK_UNREACHABLE', ['java.net.ConnectException: Failed to connect']],
    [2001, 'NETWORK_UNREACHABLE', ['java.net.UnknownHostException: Unable to resolve host']],
    [2001, 'NETWORK_OFFLINE', ['java.net.ConnectException: failed', 'android.system.ErrnoException: connect failed: ENETUNREACH (Network is unreachable)']],
    [2001, 'NETWORK_TLS', ['javax.net.ssl.SSLHandshakeException: Chain validation failed']],
    [2000, 'NETWORK_TIMEOUT', ['java.net.SocketTimeoutException: timeout']],
    [2002, 'NETWORK_TIMEOUT', []], [2003, 'SOURCE_NOT_MEDIA', []], [2005, 'NETWORK_GONE', []], [2007, 'NETWORK_TLS', []], [2008, 'NETWORK_NO_RANGE', []],
    [2099, 'NETWORK_UNREACHABLE', []],
    [3001, 'MEDIA_CORRUPT', []], [3002, 'MANIFEST_PARSE', []], [3003, 'UNSUPPORTED_CONTAINER', []], [3004, 'UNSUPPORTED_STREAMING_PROTOCOL', []],
    [4001, 'DECODER_INIT_FAILED', []], [4003, 'MEDIA_CORRUPT', []], [4004, 'UNSUPPORTED_CODEC_PROFILE', []], [4005, 'UNSUPPORTED_CODEC', []], [4006, 'RESOURCE_CONSTRAINED', []],
    [5001, 'DECODER_INIT_FAILED', []], [6001, 'DRM_UNSUPPORTED_KEY_SYSTEM', []], [6004, 'DRM_LICENSE_REQUEST_FAILED', []], [6008, 'DRM_KEY_EXPIRED', []],
    [2000, 'RESOURCE_CONSTRAINED', ['java.lang.OutOfMemoryError: Failed to allocate']],
    [1003, 'STALL_TIMEOUT', ['androidx.media3.common.util.StuckPlayerException: stuck']],
    [9999, 'UNKNOWN', []],
  ])('Media3 %i is %s', (code, want, causes) => { expect(err(code, causes).code).toBe(want); });
  it('a permission error is not a refusal of the provider', () => { expect(err(2006).code).toBe('UNKNOWN'); });
  it("the wrapper's own codes, and what is missing from the build", () => {
    expect(mapMedia3Error({ errorString: 'java.lang.IllegalStateException: DASH is not enabled!', errorCode: '1001' })).toMatchObject({ code: 'UNSUPPORTED_STREAMING_PROTOCOL', native: { domain: 'react-native-video', code: 1001 } });
    expect(mapMedia3Error({ errorCode: '3003' }).code).toBe('DRM_UNSUPPORTED_KEY_SYSTEM');
    expect(mapMedia3Error(undefined).code).toBe('UNKNOWN');
  });
  it('copies no text of the library: an Xtream URL has the password in its path', () => {
    const m = err(3003, ['androidx.media3.exoplayer.source.UnrecognizedInputFormatException: None of the extractors could read http://panel.example/live/user/secret/1.ts',
      'java.net.UnknownHostException: Unable to resolve host "panel.example"'], 'ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED');
    expect(JSON.stringify(m)).not.toMatch(/secret|panel\.example/);
    expect(m.detail).toEqual({ causes: ['androidx.media3.exoplayer.ExoPlaybackException', 'androidx.media3.exoplayer.source.UnrecognizedInputFormatException', 'java.net.UnknownHostException'] });
    expect(m.native).toEqual({ domain: 'media3', code: 3003, message: 'ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED' });
  });
});

describe('native source', () => {
  it('always has a header: without one the library sends those of the previous source', () => {
    expect(nativeHeaders({ url: 'x' })).toEqual({ Accept: '*/*' });
    expect(nativeHeaders({ url: 'x', headers: { accept: 'video/*' } })).toEqual({ accept: 'video/*' });
  });
  it('one User-Agent, spelled as the library looks it up; userAgent wins', () => {
    expect(nativeHeaders({ url: 'x', headers: { 'user-agent': 'A', Referer: 'r' } })).toEqual({ 'User-Agent': 'A', Referer: 'r', Accept: '*/*' });
    expect(nativeHeaders({ url: 'x', headers: { 'USER-AGENT': 'A' }, userAgent: 'B' })).toEqual({ 'User-Agent': 'B', Accept: '*/*' });
  });
  it.each<[PlayerSource, string, string]>([
    [{ url: 'http://h/x.m3u8' }, 'hls', 'm3u8'], [{ url: 'http://h/play', mimeType: 'application/x-mpegURL' }, 'hls', 'm3u8'],
    [{ url: 'http://h/x.mpd?t=1' }, 'dash', 'mpd'], [{ url: 'http://h/x.ism/Manifest?t=1' }, 'smooth', 'ism'], [{ url: 'http://h/x', mimeType: 'application/vnd.ms-sstr+xml' }, 'smooth', 'ism'],
    [{ url: 'http://h/live/u/p/1.ts', live: true }, 'mpegts-live', 'ts'], [{ url: 'http://h/u/p/1', live: true }, 'progressive', 'mp4'],
    [{ url: 'http://h/x.m3u8', kind: 'progressive' }, 'progressive', 'mp4'], [{ url: 'http://h/x.mkv' }, 'progressive', 'mp4'], [{ url: 'http://h/x.flv', live: true }, 'flv-live', 'flv'],
  ])('%o is %s, type %s', (source, kind, type) => {
    expect(classifyNative(source).kind).toBe(kind);
    expect(toNativeSource(source, classifyNative(source).kind).type).toBe(type);
  });
  it('passes the metadata', () => {
    expect(toNativeSource({ url: 'x', metadata: { title: 'T', artworkUrl: 'http://h/a.png' } }, 'hls').metadata).toEqual({ title: 'T', imageUri: 'http://h/a.png' });
  });
});

describe('times and tracks', () => {
  it.each([-9223372036854776, -1, NaN, Infinity, 9223372036854776, undefined, null, '5'])('%s is not a time', (v) => { expect(seconds(v)).toBeUndefined(); });
  it('real times pass', () => { expect([seconds(0), seconds(12.5)]).toEqual([0, 12.5]); });
  it('ids follow the track, not its position; identical tracks stay apart', () => {
    const a = { index: 0, language: 'it', title: 'A' }, b = { index: 1, language: 'und', title: 'B' };
    const ids = (audio: object[]) => mapTracks({ audio: audio as never, text: [], video: [] }, []).tracks.audio;
    const [x, y] = ids([a, b]), [y2, x2] = ids([{ ...b, index: 0 }, { ...a, index: 1 }]);
    expect([x2!.id, y2!.id]).toEqual([x!.id, y!.id]);
    expect(y!.language).toBeUndefined();
    expect(new Set(ids([a, { ...a, index: 1 }]).map((t) => t.id)).size).toBe(2);
  });
  it('text formats and captions', () => {
    const m = mapTracks({ audio: [], video: [], text: [{ index: 0, title: 'CC', type: 'application/cea-608' }, { index: 1, title: 'x', type: 'application/x-media3-cues' }] }, []);
    expect(m.tracks.text.map((t) => [t.origin, t.format])).toEqual([['closed-caption', 'cea608'], ['embedded', undefined]]);
  });
  it('the first text track without a name is selected by index 0', () => {
    const m = mapTracks({ audio: [], video: [], text: [{ index: 0, title: 'Track 1' }, { index: 1, title: 'Track 2' }] }, []);
    expect(m.tracks.text.map((t) => m.choice.get(t.id))).toEqual([{ type: 'index', value: 0 }, undefined]);
  });
});

describe('canPlay', () => {
  const verdict = (s: PlayerSource) => evaluateNative(s, caps);
  it('a device decides: never a yes, even when every cell is', () => {
    expect(verdict({ url: 'https://h/x.mp4', codecs: 'avc1.42E01E,mp4a.40.2' })).toMatchObject({ verdict: 'maybe', engine: 'media3', reasons: [], unknowns: ['device-cell'] });
    for (const codecs of ['hvc1.2.4.L153', 'ac-3', 'ec-3', 'dtsc', 'av01.0.05M.08']) {
      const r = verdict({ url: 'https://h/x.mkv', codecs });
      expect([r.verdict, r.reasons.map((x) => [x.code, x.confidence])]).toEqual(['maybe', [['UNSUPPORTED_CODEC', 'likely']]]);
    }
  });
  it.each(['x.ts', 'x.m3u8', 'x.mp4', 'x.mkv', 'x.avi'])('what the app asks for %s is a maybe, live or not', (file) => {
    for (const live of [true, false]) expect(verdict({ url: `https://invalid.example/${file}`, live, hints: { filename: file } }).verdict).toBe('maybe');
  });
  it('says what it does not know', () => {
    expect(verdict({ url: 'http://h/play' })).toMatchObject({ verdict: 'maybe', unknowns: ['device-cell', 'container', 'codecs'] });
    expect(evaluateNative({ url: 'http://h/x.mp4' }, undefined).reasons[0]!.message).toContain('No capability table for Media3 on Android');
  });
  it('headers and a User-Agent are fine here; RTSP, DRM and another engine are not', () => {
    expect(verdict({ url: 'http://h/x.ts', live: true, userAgent: 'VLC', headers: { Referer: 'r' } }).verdict).toBe('maybe');
    expect(verdict({ url: 'rtsp://h/x' })).toMatchObject({ verdict: 'no', engine: null });
    expect(verdict({ url: 'http://h/x.mpd', drm: { systems: { widevine: {} } } }).reasons[0]!.code).toBe('DRM_UNSUPPORTED_KEY_SYSTEM');
    expect(evaluateNative({ url: 'http://h/x.mp4' }, caps, { engines: ['hlsjs'] }).reasons[0]!.code).toBe('ENGINE_NOT_INSTALLED');
  });
  it('a sidecar is degraded, not blocking', () => {
    const r = verdict({ url: 'http://h/x.mp4', subtitles: [{ url: 'http://h/a.ass', format: 'ass' }, { url: 'http://h/a.srt', format: 'srt' }] });
    expect([r.verdict, r.degraded.map((d) => [d.code, d.confidence])]).toEqual(['maybe', [['UNSUPPORTED_SUBTITLE_FORMAT', 'certain'], ['UNSUPPORTED_SUBTITLE_FORMAT', 'likely']]]);
  });
});

describe('the iPhone runtime (mpv)', () => {
  it('maps what the module reports, with the HTTP status the app decides on', () => {
    const of = (e: object) => { const r = MPV.mapError(e); return [r.code, r.params?.httpStatus]; };
    expect(of({ kind: 'http', status: 458, code: -13 })[1]).toBe(458);
    expect(of({ kind: 'http', status: 403 })).toEqual(['NETWORK_FORBIDDEN', 403]);
    expect([{ kind: 'tls', code: -13 }, { kind: 'stillOpen' }, { kind: 'source' }, { kind: 'player' }].map((e) => of(e)[0]))
      .toEqual(['NETWORK_TLS', 'RESOURCE_CONSTRAINED', 'UNSUPPORTED_STREAMING_PROTOCOL', 'DECODER_INIT_FAILED']);
    expect([-13, -16, -17, -18, undefined].map((code) => of({ kind: 'media', code })[0]))
      .toEqual(['NETWORK_UNREACHABLE', 'SOURCE_NOT_MEDIA', 'UNSUPPORTED_CONTAINER', 'UNSUPPORTED_CODEC', 'NETWORK_UNREACHABLE']);
    expect(of(undefined as never)[0]).toBe('NETWORK_UNREACHABLE');
  });
  it('answers from its own table: nothing that the module does not pass on', () => {
    const ask = (url: string, o: object = {}) => evaluateNative({ url, ...o }, iosCaps, {}, MPV);
    expect([ask('http://h/a.mkv').verdict, ask('http://h/a.mkv').engine]).toEqual(['maybe', 'mpv']);
    expect(ask('http://h/a.mpd').verdict).toBe('no');
    expect(ask('http://h/a.ism/manifest').verdict).toBe('no');
    expect(ask('rtsp://h/a').verdict).toBe('no');
    expect(ask('http://h/a.mkv', { subtitles: [{ url: 'http://h/s.srt', format: 'srt' }] }).degraded.map((r) => r.code)).toEqual(['UNSUPPORTED_SUBTITLE_FORMAT']);
    expect(ask('http://h/a.ts', { live: true, codecs: 'avc1.64001f,mp4a.40.2' }).verdict).toBe('maybe');
  });
});
