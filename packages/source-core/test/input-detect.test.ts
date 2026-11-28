import { describe, expect, it } from 'vitest';
import {
  decodeLegacyBase64Url, detectInput, normalizeHost, parseQuery, parseUrl, parseXtreamStreamPath, prepareInput, queryValue, splitTriplet,
} from '../src/index';
import type { BuildTarget, Detection, SourceDescriptor, SourceInput } from '../src/index';

// Synthetic hosts and credentials only.
const H = 'panel.example.test';
const b64 = (s: string): string => Buffer.from(s, 'utf8').toString('base64');

describe('parseUrl / parseQuery', () => {
  it('keeps scheme, port and sub-path as typed', () => {
    const u = parseUrl(`https://${H}:443/sub/get.php?username=u1&password=p%40ss%2F1#x`);
    expect(u).toMatchObject({ scheme: 'https', host: H, port: '443', path: '/sub/get.php', query: 'username=u1&password=p%40ss%2F1', hash: 'x', origin: `https://${H}:443` });
    expect(parseUrl('http://user:pw@h.test/a')).toMatchObject({ userinfo: 'user:pw', host: 'h.test', origin: 'http://h.test' });
    expect(parseUrl('not a url')).toBeNull();
  });
  it('form-urlencoded semantics, first value wins', () => {
    expect(parseQuery('?a=1&a=2&b=x+y&c=%2B&d')).toEqual({ a: '1', b: 'x y', c: '+', d: '' });
    expect(queryValue({ USER: 'u', password: ' ' }, ['username', 'user'])).toBe('u');
    expect(queryValue({ password: ' ' }, ['password', 'pass'])).toBeUndefined();
  });
});

describe('prepareInput (§3 steps 1-2)', () => {
  const cases: [string, SourceInput, Partial<ReturnType<typeof prepareInput>> & { origin?: string; query?: string }][] = [
    ['trim + &amp;', { text: `  http://${H}/get.php?username=u1&amp;password=p1&amp;type=m3u_plus  ` }, { text: `http://${H}/get.php?username=u1&password=p1&type=m3u_plus`, query: 'username=u1&password=p1&type=m3u_plus' }],
    ['legacy base64', { text: b64(`http://${H}/get.php?username=u1&password=p1`) }, { base64: true, origin: `http://${H}` }],
    ['triplet on spaces', { text: `${H}:8080 u1 p1` }, { triplet: { host: `${H}:8080`, user: 'u1', pass: 'p1' }, tripletBase: `http://${H}:8080` }],
    ['triplet on newlines', { text: `https://${H}\nu1\np1\n` }, { triplet: { host: `https://${H}`, user: 'u1', pass: 'p1' }, tripletBase: `https://${H}` }],
    ['xtream:// triplet', { text: `xtream://${H} u1 p1` }, { triplet: { host: `xtream://${H}`, user: 'u1', pass: 'p1' }, tripletBase: `http://${H}` }],
    ['xstream:// URL', { text: `xstream://${H}:25461` }, { xtreamPrefix: true, origin: `http://${H}:25461` }],
    ['xtreamcodes:// URL', { text: `xtreamcodes://${H}` }, { xtreamPrefix: true, origin: `http://${H}` }],
    ['xc:// URL', { text: `xc://${H}/` }, { xtreamPrefix: true, origin: `http://${H}` }],
    ['fields', { fields: { url: `${H}`, username: 'u1', password: 'p1' } }, { triplet: { host: H, user: 'u1', pass: 'p1' }, tripletBase: `http://${H}` }],
    ['#EXTM3U text is not a triplet', { text: '#EXTM3U\n#EXTINF:-1,A\nhttp://x.test/1' }, {}],
  ];
  it.each(cases)('%s', (_n, input, want) => {
    const p = prepareInput(input);
    const { origin, query, ...rest } = want;
    expect(p).toMatchObject(rest);
    if (origin) expect(p.url?.origin).toBe(origin);
    if (query) expect(p.url?.query).toBe(query);
    if (input.text?.startsWith('#')) expect(p.triplet).toBeUndefined();
  });
  it('base64 only without :// and when it decodes to http(s)', () => {
    expect(decodeLegacyBase64Url(b64('ftp://x.test/aaaaaaaaaa'))).toBeNull();
    expect(decodeLegacyBase64Url(`http://${H}/x`)).toBeNull();
    expect(decodeLegacyBase64Url(b64(`https://${H}/p?a=1`))).toBe(`https://${H}/p?a=1`);
    expect(decodeLegacyBase64Url(Buffer.from(`https://${H}/??>`).toString('base64url'))).toBe(`https://${H}/??>`);
  });
  it('normalizeHost defaults to http:// and repairs http:/host', () => {
    expect(normalizeHost('h.test:80/')).toBe('http://h.test:80');
    expect(normalizeHost('https:/h.test')).toBe('https://h.test');
    expect(normalizeHost('  ')).toBeNull();
    expect(splitTriplet('one two')).toBeNull();
    expect(splitTriplet('a b c d')).toBeNull();
  });
});

describe('parseXtreamStreamPath', () => {
  it.each([
    [`http://${H}:8080/live/u1/p1/123.ts`, { kind: 'live', base: `http://${H}:8080`, u: 'u1', p: 'p1', id: 123, ext: 'ts', short: false }],
    [`https://${H}/sub/movie/u1/p%40ss%2F1/456.mkv`, { kind: 'movie', base: `https://${H}/sub`, u: 'u1', p: 'p@ss/1', id: 456, ext: 'mkv' }],
    [`https://${H}:443/series/u1/p1/789.mp4`, { kind: 'series', id: 789, ext: 'mp4' }],
    [`https://${H}:443/u1/p1/1001`, { base: `https://${H}:443`, u: 'u1', p: 'p1', id: 1001, short: true }],
    [`https://${H}/u1/p1/1001.m3u8`, { short: true, ext: 'm3u8' }],
    [`https://${H}/series/u1/p1/77.null]`, { kind: 'series', id: 77, ext: 'null]' }],
  ])('%s', (url, want) => {
    const x = parseXtreamStreamPath(url);
    expect(x).toMatchObject(want);
    if ((want as { short?: boolean }).short) expect(x?.kind).toBeUndefined();
  });
  it.each([`https://${H}/live/u1/123.ts`, `https://${H}/a/b/c.ts`, `https://${H}/live/x/y/123.ts?x`.replace('123', 'abc'), `https://${H}/timeshift/u/p/1`])('rejects %s', (url) => {
    expect(parseXtreamStreamPath(url)).toBeNull();
  });
});

// Minimal synthetic descriptors with the §2.3 score table.
interface Cfg { base?: string; user?: string; pass?: string; url?: string; mac?: string }
const descriptor = (id: string, priority: number, detect: (i: SourceInput) => Detection<Cfg> | null, forbidden = false): SourceDescriptor =>
  ({ id, apiVersion: 1, label: id, priority, form: [], secrets: [],
     capabilities: { kinds: ['live'], detail: [], epg: [], catchup: false, account: false, ids: 'numeric', needs: { forbiddenHeaders: forbidden } },
     detect: detect as SourceDescriptor['detect'] });

const xtream = descriptor('xtream', 30, (i) => {
  const p = prepareInput(i);
  if (p.triplet && p.tripletBase) return { plugin: 'xtream', cfg: { base: p.tripletBase }, score: 85 };
  if (p.url && /\/(get|player_api|xmltv)\.php$/i.test(p.url.path)) {
    const q = parseQuery(p.url.query);
    if (queryValue(q, ['username', 'user', 'uname']) && queryValue(q, ['password', 'pass', 'pwd'])) return { plugin: 'xtream', cfg: { base: p.url.origin }, score: 90, fallback: { text: p.text } };
  }
  return null;
});
const stalker = descriptor('stalker', 40, (i) => {
  const p = prepareInput(i);
  if (!p.url || !/\/get\.php$/i.test(p.url.path)) return null;
  const q = parseQuery(p.url.query);
  return (q.password ?? '').startsWith('live.php?') ? { plugin: 'stalker', cfg: {}, score: 95 } : null;
}, true);
const m3u = descriptor('m3u', 10, (i) => {
  const p = prepareInput(i);
  if (p.text.startsWith('#EXTM3U')) return { plugin: 'm3u', cfg: {}, score: 60 };
  if (p.url && /^https?$/.test(p.url.scheme)) return { plugin: 'm3u', cfg: { url: p.text }, score: /\.m3u8?$/i.test(p.url.path) ? 50 : 10 };
  return null;
});
const thrower = descriptor('broken', 99, () => { throw new Error('bad descriptor'); });
const ALL = [m3u, xtream, stalker, thrower];
const web: BuildTarget = { id: 'web', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'desktop' };
const android: BuildTarget = { id: 'android', liveFormats: ['ts', 'm3u8'], canSetForbiddenHeaders: true, corsApplies: false, deviceClass: 'phone' };

describe('detectInput', () => {
  it('get.php: xtream 90 beats m3u 10 and carries the fallback', () => {
    const r = detectInput({ text: `http://${H}/get.php?username=u1&password=p1&type=m3u_plus` }, ALL, web);
    expect(r.map((x) => [x.descriptor.id, x.detection.score, x.available])).toEqual([['xtream', 90, true], ['m3u', 10, true]]);
    expect(r[0]?.detection.fallback?.text).toContain('get.php');
  });
  it('stalker conjunction wins, but web cannot run it', () => {
    const r = detectInput({ text: `http://${H}/get.php?username=u1&password=live.php?mac=00:1A:79:00:00:01&type=m3u` }, ALL, web);
    expect(r[0]).toMatchObject({ descriptor: { id: 'stalker' }, available: false, reason: 'transport-unsupported' });
    expect(detectInput({ text: `http://${H}/get.php?username=u1&password=live.php?x` }, ALL, android)[0]?.available).toBe(true);
  });
  it('plugin-not-in-build', () => {
    const r = detectInput({ text: `${H} u1 p1` }, ALL, web, { inBuild: new Set(['m3u']) });
    expect(r[0]).toMatchObject({ descriptor: { id: 'xtream' }, available: false, reason: 'plugin-not-in-build' });
  });
  it('ties sort by priority, then input order', () => {
    const a = descriptor('a', 5, () => ({ plugin: 'a', cfg: {}, score: 50 }));
    const b = descriptor('b', 7, () => ({ plugin: 'b', cfg: {}, score: 50 }));
    const c = descriptor('c', 7, () => ({ plugin: 'c', cfg: {}, score: 50 }));
    expect(detectInput({ text: 'x' }, [a, b, c], web).map((x) => x.descriptor.id)).toEqual(['b', 'c', 'a']);
  });
  it('m3u text and URL scores; nothing matches → []', () => {
    expect(detectInput({ text: '#EXTM3U\n' }, ALL, web)[0]?.detection.score).toBe(60);
    expect(detectInput({ text: `https://${H}/list.m3u8` }, ALL, web)[0]?.detection.score).toBe(50);
    expect(detectInput({ text: 'hello' }, ALL, web)).toEqual([]);
  });
});
