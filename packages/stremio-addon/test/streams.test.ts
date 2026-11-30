// Sources: stremio-addon-sdk docs/api/responses/stream.md and subtitles.md; stremio-core src/types/resource/stream.rs;
// https://fetch.spec.whatwg.org/#forbidden-request-header.
import { describe, expect, it } from 'vitest';
import { isForbiddenHeader, MAX_STREAMS, parseStreams, streamVerdict, toPlayerSource } from '../src/index';
import type { AddonStream, StreamTarget } from '../src/index';

const url = 'https://media.example.org/film.mp4';
const one = (o: object): AddonStream => parseStreams({ streams: [{ url, ...o }] })!.streams[0]!;
const hints = (behaviorHints: object): AddonStream => one({ behaviorHints });
const web: StreamTarget = { canSetForbiddenHeaders: false, pageProtocol: 'https:' };
const native: StreamTarget = { canSetForbiddenHeaders: true };
const codes = (s: AddonStream, t: StreamTarget) => { const v = streamVerdict(s, t); return [v.verdict, ...v.issues.map((i) => i.code)]; };

describe('parseStreams', () => {
  it('keeps only http(s) `url` streams and counts the rest by reason', () => {
    const hash = '0123456789abcdef0123456789abcdef01234567';
    const r = parseStreams({ streams: [
      { url }, { url: 'HTTP://media.example.org/a b.mkv' }, { url, infoHash: hash },
      { infoHash: hash }, { url: 'magnet:?xt=urn:btih:x' }, { ytId: 'x' }, { externalUrl: 'https://example.org' }, { tizenUrl: 'x' }, { playerFrameUrl: 'https://example.org' },
      { nzbUrl: 'https://example.org/a.nzb' }, { rarUrls: [] }, { zipUrls: [] }, { '7zipUrls': [] }, { tgzUrls: [] }, { tarUrls: [] },
      { url: 'ftp://example.org/a' }, { url: 'rtmp://example.org/a' }, { url: 'file:///etc/hosts' }, { url: 'JavaScript:alert(1)' }, { url: 'data:video/mp4,x' },
      {}, null, 'x', [], { url: '' }, { url: '/a.mp4' }, { url: 'https://' }, { url: 'https://a\\@b.example.org/' }, { url: 'https://a.example.org/\n' + 'x' }, { url: `https://example.org/${'x'.repeat(9000)}` },
    ] })!;
    expect(r.streams.map((s) => s.url)).toEqual([url, 'HTTP://media.example.org/a b.mkv', url]);
    expect(r.skipped).toEqual({ torrent: 2, youtube: 1, external: 3, usenet: 1, archive: 5, scheme: 5, malformed: 10 });
  });

  it('keeps the documented fields; description before title', () => {
    expect(one({
      name: 'N', title: 'old', description: 'new\nline', thumbnail: 'x', sources: ['x'],
      behaviorHints: { filename: 'F.mkv', videoSize: 5, videoHash: 'abc', bingeGroup: 'g', notWebReady: true, countryWhitelist: ['ITA', 'x'], proxyHeaders: { request: { A: 'b' } }, more: 1 },
    })).toEqual({
      url, name: 'N', description: 'new\nline', filename: 'F.mkv', videoSize: 5, videoHash: 'abc', bingeGroup: 'g', notWebReady: true, countries: ['ita'], headers: { A: 'b' }, subtitles: [],
    });
    expect(one({ title: 'old', name: 5, behaviorHints: 'x', subtitles: {} })).toEqual({ url, description: 'old', notWebReady: false, subtitles: [] });
    expect(hints({ videoSize: -1, videoHash: {}, proxyHeaders: null, countryWhitelist: [] })).toEqual({ url, notWebReady: false, subtitles: [] });
  });

  it('drops a stream whose headers cannot be sent as they are', () => {
    for (const request of [{ 'A\r\nB': 'x' }, { A: 'x\r\nB: y' }, { A: 5 }, { '': 'x' }, 'x', ['x'], JSON.parse('{"__proto__":"x"}')]) {
      expect(parseStreams({ streams: [{ url, behaviorHints: { proxyHeaders: { request } } }] })).toEqual({ streams: [], skipped: { malformed: 1 } });
    }
    expect(({} as { x?: unknown }).x).toBeUndefined();
    expect(hints({ proxyHeaders: { request: {} } }).headers).toBeUndefined();
  });

  it('reads subtitles with http(s) URLs; the format comes from the path only', () => {
    const s = one({ subtitles: [
      { id: 'a', url: 'https://example.org/a.VTT?x=1', lang: 'eng', label: 'L' }, { url: 'https://example.org/b.srt', lang: 'ita' }, { id: 'c', url: 'https://example.org/c?f=.ass', lang: 'x' },
      { id: 'd', url: 'ftp://example.org/d.srt', lang: 'x' }, { id: 'e', url: 'https://example.org/e.srt' }, null, { id: 'f', url: 'https://example.org/f.ssa', lang: 'fra' },
      { id: 'g', url: 'https://example.com', lang: 'x' },
    ] }).subtitles;
    expect(s.map((x) => [x.id, x.lang, x.format])).toEqual([['a', 'eng', 'vtt'], ['1', 'ita', 'srt'], ['c', 'x', undefined], ['f', 'fra', 'ssa'], ['g', 'x', undefined]]);
  });

  it('is bounded, and refuses what is not a stream list', () => {
    const r = parseStreams({ streams: Array.from({ length: MAX_STREAMS + 5 }, () => ({ url, name: 'n'.repeat(5000) })) })!;
    expect([r.streams.length, r.skipped.limit, r.streams[0]!.name!.length]).toEqual([MAX_STREAMS, 5, 500]);
    for (const x of [null, [], {}, { streams: {} }, 'x', Object.create({ streams: [] })]) expect(parseStreams(x)).toBeUndefined();
  });
});

describe('streamVerdict', () => {
  it("is 'unknown' when nothing speaks against it", () => expect(codes(one({}), web)).toEqual(['unknown']));

  it('http on an https page', () => {
    const s = parseStreams({ streams: [{ url: 'http://media.example.org/a.mp4' }] })!.streams[0]!;
    expect(codes(s, web)).toEqual(['no', 'mixed-content']);
    expect(codes(s, { canSetForbiddenHeaders: false, pageProtocol: 'file:' })).toEqual(['unknown']);
    expect(codes(s, native)).toEqual(['unknown']);
  });

  it('names the headers a browser forbids', () => {
    const s = hints({ notWebReady: true, proxyHeaders: { request: { Referer: 'x', 'user-agent': 'y', Authorization: 'z' } } });
    expect(streamVerdict(s, web)).toEqual({ verdict: 'no', issues: [{ code: 'headers-forbidden', headers: ['Referer', 'user-agent'] }, { code: 'not-web-ready' }] });
    expect(codes(s, native)).toEqual(['maybe', 'not-web-ready']);
    const auth = hints({ proxyHeaders: { request: { Authorization: 'z' } } });
    expect(streamVerdict(auth, web)).toEqual({ verdict: 'maybe', issues: [{ code: 'headers-needed', headers: ['Authorization'] }] });
    expect(codes(auth, native)).toEqual(['unknown']);
  });

  it('isForbiddenHeader follows the Fetch standard, plus User-Agent', () => {
    for (const n of ['Cookie', 'HOST', 'Origin', 'Referer', 'Sec-Fetch-Mode', 'Proxy-Authorization', 'TE', 'User-Agent', 'Accept-Encoding']) expect(isForbiddenHeader(n)).toBe(true);
    for (const n of ['Authorization', 'Accept', 'Range', 'X-Token', 'Content-Type', 'Security']) expect(isForbiddenHeader(n)).toBe(false);
    expect(isForbiddenHeader('X-HTTP-Method-Override', 'GET, trace')).toBe(true);
    expect(isForbiddenHeader('X-HTTP-Method-Override', 'PUT')).toBe(false);
  });

  it('never guesses the country', () => {
    const s = hints({ countryWhitelist: ['ita', 'FRA'] });
    expect(codes(s, web)).toEqual(['maybe', 'country-unknown']);
    expect(codes(s, { ...web, country: 'FRA' })).toEqual(['unknown']);
    expect(codes(s, { ...web, country: 'deu' })).toEqual(['no', 'country-blocked']);
    expect(codes(hints({ countryWhitelist: ['Italy'] }), { ...web, country: 'ita' })).toEqual(['maybe', 'country-unknown']);
  });

  it('notWebReady, credentials in the URL, another scheme', () => {
    expect(codes(hints({ notWebReady: true }), web)).toEqual(['maybe', 'not-web-ready']);
    expect(codes(one({ url: 'https://u:p@media.example.org/a.mp4' }), web)).toEqual(['maybe', 'url-credentials']);
    expect(codes({ url: 'ftp://x/y', notWebReady: false, subtitles: [] }, native)).toEqual(['no', 'unsupported-scheme']);
  });
});

describe('toPlayerSource', () => {
  it('has the hints, the subtitles of known format and the metadata', () => {
    const s = one({
      behaviorHints: { filename: 'F.mkv', videoSize: 5, notWebReady: true },
      subtitles: [{ id: 'a', url: 'https://example.org/a.srt', lang: 'ita', label: 'L' }, { id: 'b', url: 'https://example.org/b', lang: 'eng' }, { id: 'c', url: 'http://example.org/c.vtt', lang: 'eng' }],
    });
    expect(toPlayerSource(s, web, { id: 'x', metadata: { title: 'T' } })).toEqual({
      id: 'x', metadata: { title: 'T' }, url, hints: { filename: 'F.mkv', sizeBytes: 5, notWebReady: true },
      subtitles: [{ url: 'https://example.org/a.srt', format: 'srt', language: 'ita', label: 'L' }],
    });
    expect(toPlayerSource(s, native).subtitles).toHaveLength(2);
    expect(toPlayerSource(one({}), web)).toEqual({ url });
  });

  it('has all the headers or none; User-Agent has its own field', () => {
    const s = hints({ proxyHeaders: { request: { Referer: 'r', Authorization: 'a', 'user-agent': 'u' } } });
    expect(toPlayerSource(s, web)).toEqual({ url });
    expect(toPlayerSource(s, native)).toEqual({ url, userAgent: 'u', headers: { Referer: 'r', Authorization: 'a' } });
    expect(toPlayerSource(hints({ proxyHeaders: { request: { Authorization: 'a' } } }), web)).toEqual({ url, headers: { Authorization: 'a' } });
  });

  it('gives the MIME type only when no name has an extension', () => {
    const response = { 'Content-Type': 'Video/MP4; codecs="x"' };
    expect(toPlayerSource(one({ url: 'https://media.example.org/get', behaviorHints: { proxyHeaders: { response } } }), web).mimeType).toBe('video/mp4');
    expect(toPlayerSource(hints({ proxyHeaders: { response } }), web).mimeType).toBeUndefined();
    expect(toPlayerSource(one({ url: 'https://media.example.org/get', behaviorHints: { filename: 'a.mkv', proxyHeaders: { response } } }), web).mimeType).toBeUndefined();
    expect(toPlayerSource(one({ url: 'https://media.example.org/get', behaviorHints: { proxyHeaders: { response: { 'content-type': 'text/html' } } } }), web).mimeType).toBeUndefined();
  });
});
