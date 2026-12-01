// rid rule table (§2.1), descriptor detect table (§2.3), scanner details and the resolver.
import { describe, expect, it } from 'vitest';
import { Ext, INGEST_LIMITS, createLessonStore, createMemoryKv, fnv1a32, ridFromSeriesName, stripCredentials } from '@monktv/source-core';
import type { RowView } from '@monktv/source-core';
import { m3uDescriptor } from '../src/descriptor';
import { resolveUrl } from '../src/ingest';
import { m3uResolver, expandCatchup } from '../src/resolver';
import { scanLine, splitPipe } from '../src/scan';
import { chunkFetch, never, runSync, WEB } from './helpers';

const X = 'http://panel.example.test:8080';
const P = 'p%40ss%2F1';
const one = async (lines: string[]) => runSync({ text: `#EXTM3U\n${lines.join('\n')}\n` }, chunkFetch(() => []), { episodes: true });

describe('rid rule (§2.1)', () => {
  const table: [string, string, string, unknown][] = [
    ['Xtream live form → numeric id', `#EXTINF:-1 tvg-id="ch.a",A`, `${X}/live/u1/${P}/1201.ts`, 1201],
    ['Xtream live form, m3u8', `#EXTINF:-1,A`, `${X}/live/u1/${P}/1202.m3u8`, 1202],
    ['short /U/P/ID form → numeric id (tvg-id ignored)', `#EXTINF:-1 tvg-id="ch.b",B`, `${X}/u1/${P}/1203`, 1203],
    ['short form with extension', `#EXTINF:-1,B`, `${X}/u1/${P}/1204.ts`, 1204],
    ['sub-path panel', `#EXTINF:-1,C`, `${X}/panel/live/u1/${P}/1205.ts`, 1205],
    ['plain URL with tvg-id → tvg-id', `#EXTINF:-1 tvg-id=" ch.c ",C`, 'http://cdn.example.test/hls/c/index.m3u8', 'ch.c'],
    ['plain URL without tvg-id → FNV-1a of the URL', `#EXTINF:-1,D`, 'http://cdn.example.test/hls/d/index.m3u8',
      fnv1a32('http://cdn.example.test/hls/d/index.m3u8')],
    ['credential query stripped before hashing', `#EXTINF:-1,E`, 'http://cdn.example.test/e.ts?token=abc&q=1',
      fnv1a32(stripCredentials('http://cdn.example.test/e.ts?token=abc&q=1'))],
  ];
  for (const [what, inf, url, rid] of table) {
    it(what, async () => {
      const r = await one([inf, url]);
      expect(r.rows.live[0]?.rid).toEqual(rid);
    });
  }

  it('the credential-stripped hash is the same for two accounts (no credential in the key)', async () => {
    const a = await one(['#EXTINF:-1,E', 'http://cdn.example.test/e.ts?token=aaa']);
    const b = await one(['#EXTINF:-1,E', 'http://cdn.example.test/e.ts?token=bbb']);
    expect(a.rows.live[0].rid).toBe(b.rows.live[0].rid);
  });

  it('#n only on ties, per kind, in file order', async () => {
    const r = await one([
      '#EXTINF:-1,A', `${X}/u1/${P}/7`, '#EXTINF:-1,A2', `${X}/live/u1/${P}/7.ts`, '#EXTINF:-1,A3', `${X}/u1/${P}/7`,
      '#EXTINF:-1 tvg-id="t",T', 'http://cdn.example.test/t1.ts', '#EXTINF:-1 tvg-id="t",T', 'http://cdn.example.test/t2.ts',
      '#EXTINF:-1,M (2001)', `${X}/movie/u1/${P}/7.mp4`,
    ]);
    expect(r.rows.live.map((x) => x.rid)).toEqual([7, '7#2', '7#3', 't', 't#2']);
    expect(r.rows.movie.map((x) => x.rid)).toEqual([7]);
  });

  it('episode ids are numeric from /series/ URLs; series rid = FNV-1a of the cleaned (lowercased, collapsed) name', async () => {
    const r = await one(['#EXTINF:-1,The  Show S01 E01', `${X}/series/u1/${P}/9001.mkv`, '#EXTINF:-1,the show S01E02', `${X}/series/u1/${P}/9002.mkv`]);
    expect(r.rows.series).toHaveLength(1);
    expect(r.rows.series[0].rid).toBe(ridFromSeriesName('the show'));
    expect(r.episodes.map((e) => [e.rid, e.series])).toEqual([[9001, ridFromSeriesName('the show')], [9002, ridFromSeriesName('the show')]]);
  });
});

describe('descriptor', () => {
  it('fields and capabilities', () => {
    expect(m3uDescriptor).toMatchObject({ id: 'm3u', label: 'M3U playlist', priority: 10, secrets: ['url', 'text'] });
    expect(m3uDescriptor.capabilities).toEqual({ kinds: ['live', 'movie', 'series'], detail: [], epg: ['xmltv-url'], catchup: true, account: false, ids: 'derived', needs: {} });
    expect(m3uDescriptor.form.map((f) => f.kind)).toEqual(['url', 'file']);
  });
  it('detect score table', () => {
    const d = (i: Parameters<typeof m3uDescriptor.detect>[0]) => m3uDescriptor.detect(i);
    expect(d({ text: '#EXTM3U\n#EXTINF:-1,A\nhttp://a.example.test/1.ts' })).toMatchObject({ plugin: 'm3u', score: 60 });
    expect(d({ text: '﻿#EXTM3U url-tvg="x"\r\n', fileName: 'a.m3u' })).toMatchObject({ score: 60, cfg: { fileName: 'a.m3u' } });
    expect(d({ text: 'http://lists.example.test/my.m3u' })).toEqual({ plugin: 'm3u', cfg: { url: 'http://lists.example.test/my.m3u' }, score: 50 });
    expect(d({ text: 'https://lists.example.test/a/b.M3U8?x=1' })).toMatchObject({ score: 50 });
    expect(d({ text: '  http://lists.example.test/get.php?username=a&amp;password=b&type=m3u_plus ' }))
      .toEqual({ plugin: 'm3u', cfg: { url: 'http://lists.example.test/get.php?username=a&password=b&type=m3u_plus' }, score: 10 });
    expect(d({ fields: { url: 'http://lists.example.test/x.m3u' } })).toMatchObject({ score: 50 });
    expect(d({ text: 'rtmp://lists.example.test/x.m3u' })).toBeNull();
    expect(d({ text: 'xtream://host.example.test' })).toBeNull();
    expect(d({ text: 'host.example.test user pass' })).toBeNull();
    expect(d({ text: '' })).toBeNull();
  });
});

describe('scanner', () => {
  it('finds attributes and the name in one pass', () => {
    const s = scanLine('#EXTINF:-1 tvg-id="a" group-title="B, C" tvg-logo=\'d.png\' catchup=default,Name, Two', 8, true, true);
    expect(s).toEqual({ name: 'Name, Two', attrs: { 'tvg-id': 'a', 'group-title': 'B, C', 'tvg-logo': 'd.png', catchup: 'default' } });
    expect(scanLine('#EXTINF:-1,Only Name', 8, true, false)).toEqual({ name: 'Only Name', attrs: undefined });
    expect(scanLine('#EXTINF:-1 tvg-id="x"', 8, true, true)).toEqual({ name: '', attrs: { 'tvg-id': 'x' } });
    expect(scanLine('#EXTINF:-1 tvg-id="unterminated,Name', 8, true, true).attrs).toEqual({ 'tvg-id': 'unterminated,Name' });
  });
  it('resolves relative URLs', () => {
    expect(resolveUrl('a.ts', 'http://h.example.test/x/y/list.m3u')).toBe('http://h.example.test/x/y/a.ts');
    expect(resolveUrl('./a/../b.ts', 'http://h.example.test/x/list.m3u')).toBe('http://h.example.test/x/b.ts');
    expect(resolveUrl('//o.example.test/c.ts', 'https://h.example.test/l.m3u')).toBe('https://o.example.test/c.ts');
    expect(resolveUrl('/r.ts', 'http://h.example.test:81/x/l.m3u?q=1')).toBe('http://h.example.test:81/r.ts');
    expect(resolveUrl('udp://@1.2.3.4:5', 'http://h.example.test/')).toBe('udp://@1.2.3.4:5');
    expect(resolveUrl('a.ts', undefined)).toBe('a.ts');
  });
});

describe('directives', () => {
  const DIRECTIVES = ['#EXTGRP:Stale', '#EXTVLCOPT:http-user-agent=Stale/1', '#KODIPROP:inputstream.adaptive.license_type=stale', '#EXTHTTP:{"Referer":"http://stale.example.test/"}'];
  const LIVE = ['#EXTINF:-1,Next', 'http://cdn.example.test/next.ts'];
  const MOVIE = ['#EXTINF:-1,Film (2001)', `${X}/movie/u1/${P}/7.mp4`], EPISODE = ['#EXTINF:-1,Show S01E02', `${X}/series/u1/${P}/8.mkv`];
  const all = INGEST_LIMITS.desktop;
  const cases: [string, string[], Parameters<typeof runSync>[2]][] = [
    ['no #EXTINF', ['http://cdn.example.test/skipped.ts'], {}],
    ['no sink for its kind', MOVIE, { kinds: ['live'] }],
    ['beyond its cap', MOVIE, { limits: { ...all, maxRows: { ...all.maxRows, movie: 0 } } }],
    ['an episode without sinks', EPISODE, { kinds: ['live'] }],
    ['an episode without an episode sink', EPISODE, {}],
    ['an episode of a series beyond the cap', EPISODE, { episodes: true, limits: { ...all, maxRows: { ...all.maxRows, series: 0 } } }],
    ['a kept episode', EPISODE, { episodes: true }],
    ['a kept movie', MOVIE, {}],
  ];
  for (const [what, skipped, o] of cases) {
    it(`directives before an entry do not reach the next one: ${what}`, async () => {
      const r = await runSync({ text: ['#EXTM3U', ...DIRECTIVES, ...skipped, ...LIVE].join('\n') }, chunkFetch(() => []), o);
      expect(r.rows.live).toHaveLength(1);
      expect(r.rows.live[0]).toMatchObject({ name: 'Next', cats: [] });
      expect(Array.from(r.extras.keys()).filter((k) => String(k).startsWith('live:'))).toEqual([]);
    });
  }

  it('directives before any comment, blank line or #EXTINF still belong to the next URL', async () => {
    const r = await one([...DIRECTIVES, '', '# comment', ...LIVE]);
    expect(r.cats.live!.map((c) => c.name)).toEqual(['Stale']);
    expect(Array.from(r.extras.values())).toEqual([{ userAgent: 'Stale/1', headers: { Referer: 'http://stale.example.test/' },
      drm: { kodiprop: { 'inputstream.adaptive.license_type': 'stale' } } }]);
  });

  const HEADERS = 'X-Mixed= a%20b &user-AGENT=UA%2F1&Bad=100%&X-Empty=&novalue&=noname&Dup=1&Dup=2&Last=kept&Last=';
  it('headers: name case, decoding (raw when it fails), duplicates and empty values', async () => {
    const pipe = await one(['#EXTINF:-1,A', `http://cdn.example.test/a.ts|${HEADERS}`]);
    const kodi = await one([`#KODIPROP:inputstream.adaptive.stream_headers=${HEADERS}`, '#KODIPROP:Inputstream.Adaptive.Common_Headers=More=x=y', '#EXTINF:-1,A', 'http://cdn.example.test/a.ts']);
    const [p] = Array.from(pipe.extras.values()), [k] = Array.from(kodi.extras.values());
    // Pipe headers are one record (an empty last duplicate removes the header); KODIPROP pairs apply one by one.
    expect(JSON.stringify(p)).toBe('{"headers":{"X-Mixed":"a b","Bad":"100%","Dup":"2"},"userAgent":"UA/1"}');
    expect(JSON.stringify(k)).toBe('{"headers":{"X-Mixed":"a b","Bad":"100%","Dup":"2","Last":"kept","More":"x=y"},"userAgent":"UA/1"}');
    expect(pipe.rows.live[0].loc).toEqual(kodi.rows.live[0].loc);
    expect(splitPipe(`u|${HEADERS}`)).toEqual(['u', { 'X-Mixed': 'a b', 'user-AGENT': 'UA/1', Bad: '100%', 'X-Empty': '', Dup: '2', Last: '' }]);
    expect([splitPipe('u'), splitPipe('u|'), splitPipe('u|x&=y')]).toEqual([['u', undefined], ['u', undefined], ['u', undefined]]);
  });
});

describe('admission caps', () => {
  it('maxTotalRows before the cap of a kind: each kind reports the rows it kept and the entries it saw', async () => {
    const live = (n: number) => [`#EXTINF:-1,L${n}`, `http://cdn.example.test/${n}.ts`], movie = (n: number) => [`#EXTINF:-1,M${n} (2001)`, `http://cdn.example.test/${n}.mp4`];
    const text = [...live(1), ...live(2), ...movie(3), ...live(4), ...movie(5), ...movie(6), ...live(7), '#EXTINF:-1,S S01E01', `${X}/series/u1/${P}/8.mkv`].join('\n');
    const run = async (maxTotalRows: number, live_: number) => {
      const limits = { ...INGEST_LIMITS.desktop, maxTotalRows, maxRows: { live: live_, movie: 100, series: 100 } };
      const r = await runSync({ text: `#EXTM3U\n${text}` }, chunkFetch(() => []), { limits });
      return r.reports.map((x) => [x.kind, x.rows, x.partial, x.capped]);
    };
    expect(await run(3, 100)).toEqual([['live', 2, true, { cap: 2, seen: 4 }], ['movie', 1, true, { cap: 1, seen: 3 }], ['series', 0, true, { cap: 0, seen: 1 }]]);
    expect(await run(5, 2)).toEqual([['live', 2, true, { cap: 2, seen: 4 }], ['movie', 3, false, undefined], ['series', 0, true, { cap: 0, seen: 1 }]]);
    expect(await run(8, 4)).toEqual([['live', 4, false, undefined], ['movie', 3, false, undefined], ['series', 1, false, undefined]]);
  });
});

describe('extension of a plain URL', () => {
  const table: [string, number][] = [
    ['http://h.example.test/a.ts', Ext.ts], ['http://h.example.test/a.M3U8?x=1.mp4', Ext.m3u8], ['http://h.example.test/a.mp4#b?c.ts', Ext.mp4],
    ['http://h.example.test/a.b.mkv', Ext.mkv], ['http://h.example.test', Ext.other], ['http://h.example.test/a.ts/', Ext.none],
    ['http://h.example.test/a', Ext.none], ['http://h.example.test/a.', Ext.none], ['http://h.example.test/a.toolong', Ext.none], ['http://h.example.test/.ts', Ext.ts],
  ];
  it.each(table)('%s', async (url, ext) => {
    expect((await one(['#EXTINF:-1,A', url])).rows.live[0].ext).toBe(ext);
  });
});

describe('resolver', () => {
  const ctx = (templates?: any, target = WEB) => ({ cfg: { templates }, target, lessons: createLessonStore(createMemoryKv()), signal: never });
  const ref = { source: 'src_aaaaaaaaaaaa', kind: 'live' as const, rid: 1201 };
  it('builds tpl locators from cfg.templates (pair from the credential record), no network', async () => {
    const row: RowView = { ref, name: 'A', ext: Ext.ts, loc: { k: 'tpl', tpl: 2, id: 1201, ext: Ext.ts }, logo: 'http://img.example.test/a.png' };
    const tpl = [{ id: 2, pattern: '{base}/live/{u}/{p}/{id}.{ext}', base: X, secret: 'xtream-pair', pair: { u: 'u1', p: 'p@ss/1' } }];
    const s = await m3uResolver.resolve({ ref, row }, ctx(tpl) as any);
    expect(s).toMatchObject({ id: 'src_aaaaaaaaaaaa|live|1201', url: `${X}/live/u1/${P}/1201.ts`, live: true, hints: { filename: '1201.ts' },
      metadata: { title: 'A', artworkUrl: 'http://img.example.test/a.png' }, meta: { monktv: ref } });
    await expect(m3uResolver.resolve({ ref, row }, ctx(undefined) as any)).rejects.toThrow(/locator/);
  });
  it('an extension-less Xtream short URL in a live row gets a ts hint (MPEG-TS engine, not <video> + Range), no request', async () => {
    const tpl = [{ id: 3, pattern: '{base}/{u}/{p}/{id}', base: X, secret: 'xtream-pair', pair: { u: 'u1', p: 'p@ss/1' } }];
    const row: RowView = { ref, name: 'S', ext: Ext.none, loc: { k: 'tpl', tpl: 3, id: 1201, ext: Ext.none } };
    const s = await m3uResolver.resolve({ ref, row }, ctx(tpl) as any);
    expect(s).toMatchObject({ url: `${X}/u1/${P}/1201`, live: true, hints: { filename: '1201.ts' } });
    // VOD rows and url locators keep their own (absent) extension.
    const vref = { ...ref, kind: 'movie' as const };
    const v = await m3uResolver.resolve({ ref: vref, row: { ...row, ref: vref } }, ctx(tpl) as any);
    expect(v.hints).toBeUndefined();
    const u = await m3uResolver.resolve({ ref, row: { ref, name: 'U', ext: Ext.none, loc: { k: 'url', url: 'http://cdn.example.test/x' } } }, ctx() as any);
    expect(u.hints).toBeUndefined();
  });
  it('connection limit 1: an Xtream template HLS entry plays as ts; url locators, catch-up and limit 2 keep their format', async () => {
    const tpl = [{ id: 2, pattern: '{base}/live/{u}/{p}/{id}.{ext}', base: X, secret: 'xtream-pair', pair: { u: 'u1', p: 'p@ss/1' } }];
    const row: RowView = { ref, name: 'H', ext: Ext.m3u8, loc: { k: 'tpl', tpl: 2, id: 1201, ext: Ext.m3u8 } };
    const one = await m3uResolver.resolve({ ref, row }, { ...ctx(tpl), connectionLimit: 1 } as any);
    expect(one).toMatchObject({ url: `${X}/live/u1/${P}/1201.ts`, hints: { filename: '1201.ts' } });
    const two = await m3uResolver.resolve({ ref, row }, { ...ctx(tpl), connectionLimit: 2 } as any);
    expect(two.url).toBe(`${X}/live/u1/${P}/1201.m3u8`);
    const urlRow: RowView = { ref, name: 'U', ext: Ext.m3u8, loc: { k: 'url', url: 'http://cdn.example.test/u.m3u8' } };
    expect((await m3uResolver.resolve({ ref, row: urlRow }, { ...ctx(), connectionLimit: 1 } as any)).url).toBe('http://cdn.example.test/u.m3u8');
  });
  it('url locators, headers only where the transport may set them', async () => {
    const row: RowView = { ref, name: 'B', ext: Ext.m3u8, loc: { k: 'url', url: 'http://cdn.example.test/b.m3u8' },
      extras: { userAgent: 'UA/1', headers: { Referer: 'http://r.example.test/' } } };
    const web = await m3uResolver.resolve({ ref, row }, ctx() as any);
    expect(web.headers).toBeUndefined();
    expect(web.userAgent).toBeUndefined();
    const native = await m3uResolver.resolve({ ref, row }, ctx(undefined, { ...WEB, id: 'android', canSetForbiddenHeaders: true }) as any);
    expect(native).toMatchObject({ url: 'http://cdn.example.test/b.m3u8', headers: { Referer: 'http://r.example.test/' }, userAgent: 'UA/1' });
  });
  it('catch-up: default/append/shift sources', async () => {
    const base = { ref, name: 'C', ext: Ext.ts, loc: { k: 'url' as const, url: 'http://cdn.example.test/c.ts' } };
    const start = 1_800_000_000;
    const def = await m3uResolver.resolve({ ref, row: { ...base, extras: { catchup: { type: 'default', days: 3, source: 'http://cdn.example.test/arch.ts?s={utc}&e={utcend}&d={Y}{m}{d}' } } }, catchup: { start, durationSec: 600 } }, ctx() as any);
    expect(def.url).toBe(`http://cdn.example.test/arch.ts?s=${start}&e=${start + 600}&d=20270115`);
    expect(def.live).toBe(false);
    const app = await m3uResolver.resolve({ ref, row: { ...base, extras: { catchup: { type: 'append', days: 1, source: '?start=${start}&dur={duration}' } } }, catchup: { start, durationSec: 60 } }, ctx() as any);
    expect(app.url).toBe(`http://cdn.example.test/c.ts?start=${start}&dur=60`);
    const sh = await m3uResolver.resolve({ ref, row: { ...base, extras: { catchup: { type: 'shift', days: 1 } } }, catchup: { start, durationSec: 60 } }, ctx() as any);
    expect(sh.url).toMatch(new RegExp(`^http://cdn\\.example\\.test/c\\.ts\\?utc=${start}&lutc=\\d+$`));
    await expect(m3uResolver.resolve({ ref, row: base, catchup: { start, durationSec: 60 } }, ctx() as any)).rejects.toThrow(/catch-up/);
    expect(expandCatchup('{H}:{M}:{S} {offset}', 3600 + 120 + 5, 0, 3600 + 120 + 65)).toBe('01:02:05 60');
  });
});

describe('probe: HLS stream playlists are not channel lists', () => {
  it('a media or master HLS playlist → not-this-protocol (no source that re-fetches a stream every sync); a list → ok', async () => {
    const { m3uSource } = await import('../src/index');
    const { enc: e, ctxFor: cf, chunkFetch: cfh } = await import('./helpers');
    const media = '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:6\n#EXTINF:6.0,\nseg1.ts\n';
    const master = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000\nlow.m3u8\n';
    const list = '#EXTM3U url-tvg="x"\n#EXTINF:-1 tvg-id="a",A\nhttp://h.example.test/a.ts\n';
    const url = 'http://h.example.test/u/p/1.m3u8';
    expect(await m3uSource.probe({ url }, cf(cfh(() => [e(media)])))).toEqual({ ok: false, reason: 'not-this-protocol' });
    expect(await m3uSource.probe({ url }, cf(cfh(() => [e('#EXTM3U\n'), e(master)])))).toEqual({ ok: false, reason: 'not-this-protocol' });
    expect(await m3uSource.probe({ url }, cf(cfh(() => [e(list)])))).toEqual({ ok: true, cfg: { url } });
  });
});
