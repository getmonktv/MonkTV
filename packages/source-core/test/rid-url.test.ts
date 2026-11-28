import { describe, expect, it } from 'vitest';
import {
  buildFromTemplate, Ext, extFromString, extName, fnv1a32, hasCredentials, isSecretPrefix, locatorUrl, ridFromM3uEntry, stripCredentials,
  templateOf, TEMPLATE_PATTERNS,
} from '../src/index';

const H = 'panel.example.test';

describe('fnv1a32', () => {
  it('matches the reference vectors', () => {
    expect(fnv1a32('')).toBe(0x811c9dc5);
    expect(fnv1a32('a')).toBe(0xe40c292c);
    expect(fnv1a32('foobar')).toBe(0xbf9cf968);
    // UTF-8 bytes, not UTF-16 units: 'é' = C3 A9
    expect(fnv1a32('é')).toBe(fnv1a32('é'));
    expect(fnv1a32('é')).not.toBe(fnv1a32('e'));
  });
});

describe('ridFromM3uEntry (§2.1 order)', () => {
  it('Xtream-shaped id → tvg-id → FNV of the stripped URL', () => {
    expect(ridFromM3uEntry({ url: `https://${H}/live/u1/p1/123.ts`, tvgId: 'Rai1.it' })).toBe(123);
    expect(ridFromM3uEntry({ url: `https://${H}:443/u1/p1/456` })).toBe(456);
    expect(ridFromM3uEntry({ url: `https://${H}/series/u1/p1/789.mkv` })).toBe(789);
    expect(ridFromM3uEntry({ url: `https://cdn.example.test/hls/stream.m3u8`, tvgId: ' Rai1.it ' })).toBe('Rai1.it');
    const a = ridFromM3uEntry({ url: `https://cdn.example.test/hls/stream.m3u8?token=SECRET1` });
    const b = ridFromM3uEntry({ url: `https://cdn.example.test/hls/stream.m3u8?token=SECRET2` });
    expect(typeof a).toBe('number');
    expect(a).toBe(b); // credentials do not change the id
  });
  it('#n only on ties, stable in file order', () => {
    const seen = new Map<string, number>();
    const r = [
      ridFromM3uEntry({ url: `https://${H}/live/u1/p1/5.ts` }, seen),
      ridFromM3uEntry({ url: `https://${H}/live/u1/p1/5.m3u8` }, seen),
      ridFromM3uEntry({ url: 'https://cdn.example.test/a', tvgId: 'x.it' }, seen),
      ridFromM3uEntry({ url: 'https://cdn.example.test/b', tvgId: 'x.it' }, seen),
      ridFromM3uEntry({ url: 'https://cdn.example.test/c', tvgId: 'x.it' }, seen),
      ridFromM3uEntry({ url: 'https://cdn.example.test/d', tvgId: '5' }, seen),
    ];
    expect(r).toEqual([5, '5#2', 'x.it', 'x.it#2', 'x.it#3', '5']);
  });
});

describe('stripCredentials / hasCredentials', () => {
  it.each([
    [`https://${H}:443/live/u1/p%40ss%2F1/123.ts`, `https://${H}:443/live/{u}/{p}/123.ts`],
    [`https://${H}/u1/p1/123`, `https://${H}/{u}/{p}/123`],
    [`http://user:pw@${H}/list.m3u?token=abc&x=1`, `http://${H}/list.m3u?x=1`],
    [`http://${H}/get.php?username=u1&password=p1&type=m3u_plus`, `http://${H}/get.php?type=m3u_plus`],
    [`http://${H}/plain.m3u8`, `http://${H}/plain.m3u8`],
  ])('%s', (url, want) => {
    expect(stripCredentials(url)).toBe(want);
    expect(stripCredentials(url)).not.toContain('p1');
    expect(hasCredentials(url)).toBe(url !== want);
  });
});

describe('templates and locators', () => {
  it('templateOf + buildFromTemplate round-trips with path encoding', () => {
    const url = `https://${H}:443/live/u1/p%40ss%2F1/123.ts`;
    const t = templateOf(url);
    expect(t).toMatchObject({ pattern: TEMPLATE_PATTERNS.live, base: `https://${H}:443`, pair: { u: 'u1', p: 'p@ss/1' }, id: 123, ext: Ext.ts, kind: 'live' });
    expect(buildFromTemplate({ pattern: t!.pattern, base: t!.base }, t!.id, t!.ext, t!.pair)).toBe(url);
    expect(buildFromTemplate({ pattern: TEMPLATE_PATTERNS.short, base: `https://${H}/` }, 9, Ext.none, { u: 'a b', p: 'c' })).toBe(`https://${H}/a%20b/c/9`);
    expect(templateOf(`https://cdn.example.test/x.m3u8`)).toBeNull();
  });
  it.each([
    'ts', 'm3u8', 'mp4', 'mkv', 'avi', 'mov', 'flv', 'wmv', 'm4v', 'mpg', 'webm', '3gp', 'MP4', 'Mkv', '',
  ])('templateOf is lossless for extension %j (live, movie, series, short)', (ext) => {
    const sfx = ext ? `.${ext}` : '';
    for (const path of [`/live/u1/p%40ss%2F1/123${sfx}`, `/movie/u1/p%40ss%2F1/123${sfx}`, `/panel/series/u1/p%40ss%2F1/9${sfx}`, `/u1/p%40ss%2F1/77${sfx}`]) {
      const url = `http://${H}:8080${path}`;
      const t = templateOf(url);
      expect(t, url).not.toBeNull();
      expect(buildFromTemplate({ pattern: t!.pattern, base: t!.base }, t!.id, t!.ext, t!.pair)).toBe(url);
      expect(t!.pattern).not.toContain('p%40ss');
      expect(t!.pattern).not.toContain('u1');
    }
  });
  it('templateOf keeps unknown extensions literally and refuses lossy splits', () => {
    const t = templateOf(`http://${H}:8080/movie/u1/p%40ss/123.mov`);
    expect(t).toMatchObject({ pattern: '{base}/movie/{u}/{p}/{id}.mov', ext: Ext.other });
    expect(templateOf(`http://${H}/movie/u1/p/123.null]`)).toBeNull();
    expect(templateOf(`http://${H}/live/u1/p/123.ts?token=abc`)).toBeNull();
    expect(templateOf(`http://${H}/live/u1/p/123.ts#x`)).toBeNull();
    expect(templateOf(`http://${H}/live/u1/p/123.ts?`)).toBeNull();
    expect(templateOf(`http://${H}/live/u1/p/123.ts/`)).toBeNull();
    expect(templateOf(`http://a:b@${H}/live/u1/p/123.ts`)).toBeNull();
  });
  it('locatorUrl', () => {
    const tpls = new Map([[1, { pattern: TEMPLATE_PATTERNS.movie, base: `http://${H}` }]]);
    expect(locatorUrl({ k: 'tpl', tpl: 1, id: 7, ext: Ext.mkv }, tpls, { u: 'u', p: 'p' })).toBe(`http://${H}/movie/u/p/7.mkv`);
    expect(locatorUrl({ k: 'tpl', tpl: 1, id: 7, ext: Ext.mkv }, tpls)).toBeUndefined();
    expect(locatorUrl({ k: 'url', url: 'http://x.test/a' }, tpls)).toBe('http://x.test/a');
  });
  it('ext mapping', () => {
    expect([extFromString('ts'), extFromString('.M3U8'), extFromString('mkv'), extFromString('null]'), extFromString('jpg'), extFromString('')])
      .toEqual([Ext.ts, Ext.m3u8, Ext.mkv, Ext.other, Ext.other, Ext.none]);
    expect(extName(Ext.mp4)).toBe('mp4');
    expect(extName(Ext.other)).toBe('');
  });
  it('isSecretPrefix', () => {
    expect(isSecretPrefix(`https://${H}/live/u1/p1/`)).toBe(true);
    expect(isSecretPrefix(`https://${H}/u1/p1/`, [{ u: 'u1', p: 'p1' }])).toBe(true);
    expect(isSecretPrefix(`https://${H}/u1/p%40ss%2F1/`, [{ u: 'u1', p: 'p@ss/1' }])).toBe(true);
    expect(isSecretPrefix(`https://${H}/u1/p1/`)).toBe(false);
    expect(isSecretPrefix('https://user:pw@cdn.example.test/a/')).toBe(true);
    expect(isSecretPrefix('https://image.example.test/t/p/w600/')).toBe(false);
  });
});
