// Own edge corpus (rewritten from the R-libs (a) case list; synthetic hosts only): expected rows per file.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Ext, RowFlag } from '@monktv/source-core';
import { m3uSource } from '../src/index';
import { chunkFetch, ctxFor, enc, runSync } from './helpers';

const DIR = resolve(dirname(fileURLToPath(import.meta.url)), 'corpus');
const BASE = 'http://cdn.example.test/lists/dir/list.m3u';
const H = 'http://cdn.example.test';
const read = (f: string): string => readFileSync(resolve(DIR, f), 'utf8');
const run = (f: string, o: Parameters<typeof runSync>[2] = {}) => runSync({ text: read(f), url: BASE }, chunkFetch(() => []), { episodes: true, ...o });
const names = (rows: { name: string }[]) => rows.map((r) => r.name);
const L = RowFlag.hasLocator;

describe('edge corpus', () => {
  it('has at least 16 own files', () => {
    expect(readdirSync(DIR).filter((f) => f.endsWith('.m3u')).length).toBeGreaterThanOrEqual(16);
  });

  it('01 double quotes: attributes, logo, epg id, m3u8 ext, duration 0', async () => {
    const r = await run('01-double-quotes.m3u');
    expect(r.rows.live).toEqual([
      { rid: 'dq.one', name: 'Double One', cats: [0], ext: Ext.m3u8, loc: { k: 'url', url: `${H}/live/dq1.m3u8` }, logo: 'http://img.example.test/dq1.png', epgId: 'dq.one', flags: L },
      { rid: 'dq.two', name: 'Double Two', cats: [0], ext: Ext.m3u8, loc: { k: 'url', url: `${H}/hls/dq2/index.m3u8` }, epgId: 'dq.two', flags: L },
    ]);
    expect(r.cats.live).toEqual([{ rid: 'Quoted', name: 'Quoted', order: 0 }]);
    expect(r.rows.movie).toEqual([]);
  });

  it('02 single quotes, raw quotes inside a value, apostrophes', async () => {
    const r = await run('02-single-and-raw-quotes.m3u');
    expect(names(r.rows.live)).toEqual(['Single One', 'The "Raw" Channel', "L'Ora d'Aria"]);
    expect(r.rows.live.map((x) => x.rid)).toEqual(['sq.one', 'rq.one', 'ap.one']);
    expect(r.cats.live!.map((c) => c.name)).toEqual(['Apostrophes', 'Raw']);
    expect(r.rows.live.map((x) => x.cats[0])).toEqual([0, 1, 0]);
  });

  it('03 commas inside an attribute and inside the name; (Year) title → movie', async () => {
    const r = await run('03-commas.m3u');
    expect(r.rows.live[0]).toMatchObject({ rid: 'c.one', name: 'News, Weather, Sport' });
    expect(r.cats.live!.map((c) => c.name)).toEqual(['UK | News, Sport']);
    expect(r.rows.movie).toHaveLength(1);
    expect(r.rows.movie[0]).toMatchObject({ name: 'The Good, the Bad (1966)', year: 1966, ext: Ext.mp4 });
    expect(typeof r.rows.movie[0].rid).toBe('number');
  });

  it('04 missing #EXTM3U and unquoted attributes (values with spaces)', async () => {
    const r = await run('04-no-header-unquoted.m3u');
    expect(r.rows.live.map((x) => [x.rid, x.name, x.num])).toEqual([['uq.one', 'Unquoted One', 7], ['uq.two', 'Unquoted Two', undefined]]);
    expect(r.cats.live!.map((c) => c.name)).toEqual(['Plain Group', 'Plain']);
  });

  it('05 blank lines, comments, unknown directives, padded URL lines', async () => {
    const r = await run('05-blank-lines-comments.m3u');
    expect(r.rows.live.map((x) => [x.name, x.loc.url])).toEqual([['Blank One', `${H}/a/bl1.ts`], ['Blank Two', `${H}/a/bl2.ts`]]);
  });

  it('06 CRLF line ends', async () => {
    const r = await run('06-crlf.m3u');
    expect(r.rows.live.map((x) => [x.name, x.loc.url])).toEqual([['CRLF One', `${H}/a/cr1.ts`], ['CRLF Two', `${H}/a/cr2.ts`]]);
  });

  it('07 BOM + CRLF, header url-tvg / x-tvg-url → epg.xmltvUrls()', async () => {
    const text = read('07-bom-crlf-header.m3u');
    expect(text.charCodeAt(0)).toBe(0xfeff);
    const ctx = ctxFor(chunkFetch(() => []));
    const s = m3uSource.open({ text }, ctx);
    const got: any[] = [];
    await s.sync(['live'], { live: { categories() {}, rows(b) { got.push(...b); }, checkpoint: () => Promise.resolve() } },
      { signal: ctx.signal, paused: () => false, limits: (await import('@monktv/source-core')).INGEST_LIMITS.desktop });
    expect(got.map((x) => x.name)).toEqual(['BOM One']);
    expect(s.epg!.xmltvUrls()).toEqual([`${H}/epg/a.xml.gz`, `${H}/epg/b.xml`]);
    // An explicit epgUrl wins over the header.
    const s2 = m3uSource.open({ text, epgUrl: 'http://epg.example.test/x.xml' }, ctx);
    expect(s2.epg!.xmltvUrls()).toEqual(['http://epg.example.test/x.xml']);
    // Same bytes over the wire (BOM stripped by the decoder).
    const r = await runSync({ url: BASE }, chunkFetch(() => [enc(text)]), { kinds: ['live'] });
    expect(names(r.rows.live)).toEqual(['BOM One']);
  });

  it('08 url|Header=v → extras (User-Agent → userAgent, others → headers); trailing | is dropped', async () => {
    const r = await run('08-pipe-headers.m3u');
    expect(r.rows.live.map((x) => x.loc.url)).toEqual([`${H}/a/pi1.m3u8`, `${H}/a/pi2.ts`]);
    expect(r.rows.live[0].flags).toBe(L | RowFlag.hasExtras);
    expect(r.extras.get('live:pi.one')).toEqual({ userAgent: 'Agent/1.0', headers: { Referer: 'http://ref.example.test/' } });
    expect(r.extras.has('live:pi.two')).toBe(false);
  });

  it('09 #EXTVLCOPT before and after #EXTINF attach to the entry up to its URL', async () => {
    const r = await run('09-extvlcopt-before-after.m3u');
    expect(r.extras.get('live:vo.before')).toEqual({ userAgent: 'Before/1.0' });
    expect(r.extras.get('live:vo.after')).toEqual({ headers: { Referer: 'http://ref.example.test/after' }, userAgent: 'After/2.0' });
    expect(r.extras.has('live:vo.none')).toBe(false);
  });

  it('10 duplicate entries stay distinct with #n tie-breaks, categories in first-seen order', async () => {
    const r = await run('10-duplicates.m3u');
    expect(r.rows.live.map((x) => [x.rid, x.cats[0]])).toEqual([['du.one', 0], ['du.one#2', 1], ['du.one#3', 0]]);
    expect(r.cats.live!.map((c) => [c.name, c.order])).toEqual([['Dup A', 0], ['Dup B', 1]]);
  });

  it('11 #EXTINF without URL is dropped (mid-file and at EOF)', async () => {
    const ctx = ctxFor(chunkFetch(() => []));
    const r = await run('11-missing-url.m3u', { ctx });
    expect(names(r.rows.live)).toEqual(['Kept Entry']);
    expect(JSON.stringify(ctx.logged)).toContain('"missingUrl":2');
  });

  it('12 Unicode names and groups; a 6 kB line is kept; a > 64 KiB line is skipped and counted', async () => {
    const r = await run('12-long-line-unicode.m3u');
    expect(names(r.rows.live)).toEqual(['Κανάλι Ένα 🎬', '日本語チャンネル', 'Long Logo']);
    expect(r.cats.live!.map((c) => c.name)).toEqual(['Ελληνικά', '日本', 'Long']);
    expect(r.rows.live[2].logo.length).toBeGreaterThan(6000);
    const huge = `#EXTM3U\n#EXTINF:-1 tvg-logo="${'y'.repeat(70_000)}",Too Long\n${H}/a/t.ts\n#EXTINF:-1,After Long\n${H}/a/after.ts\n`;
    const ctx = ctxFor(chunkFetch(() => []));
    const r2 = await runSync({ text: huge }, chunkFetch(() => []), { ctx });
    expect(names(r2.rows.live)).toEqual(['After Long']);
    expect(JSON.stringify(ctx.logged)).toContain('"longLines":1');
  });

  it('13 relative URLs resolve against the playlist URL', async () => {
    const r = await run('13-relative-urls.m3u');
    expect(r.rows.live.map((x) => x.loc.url)).toEqual([`${H}/lists/dir/streams/rel1.ts`, `${H}/root/rel2.ts`, `${H}/lists/up/rel3.ts`]);
  });

  it('14 catchup, catchup-days, catchup-source, tvg-rec, timeshift; Xtream pair scrubbed from the source', async () => {
    const r = await run('14-catchup.m3u');
    expect(r.rows.live.map((x) => [x.rid, x.archiveDays, (x.flags & RowFlag.archive) !== 0])).toEqual([
      ['cu.def', 5, true], ['cu.app', 2, true], ['cu.rec', 3, true], ['cu.ts', 4, true], [501, 7, true],
    ]);
    expect(r.extras.get('live:cu.def')).toEqual({ catchup: { type: 'default', days: 5, source: `${H}/arch/cua.ts?utc={utc}&lutc={lutc}` } });
    expect(r.extras.get('live:cu.app')).toEqual({ catchup: { type: 'append', days: 2, source: '?start=${start}&end=${end}' } });
    expect(r.extras.get('live:cu.ts')).toEqual({ catchup: { type: 'shift', days: 4 } });
    expect(r.extras.has('live:cu.rec')).toBe(false);
    expect(r.extras.get('live:501')).toEqual({ catchup: { type: 'xtream', days: 7,
      source: 'http://panel.example.test:8080/timeshift/{u}/{p}/{duration}/{Y}-{m}-{d}:{H}-{M}/501.ts' } });
    expect(JSON.stringify(Array.from(r.extras.values()))).not.toContain('u1');
  });

  it('15 #KODIPROP (stream headers → headers, the rest raw), #EXTGRP, #EXTHTTP', async () => {
    const r = await run('15-kodiprop-extgrp-exthttp.m3u');
    expect(r.cats.live!.map((c) => c.name)).toEqual(['From EXTGRP', 'Attr Wins']);
    expect(r.rows.live[0]).toMatchObject({ rid: 'ko.one', ext: Ext.other, cats: [0] });
    expect(r.extras.get('live:ko.one')).toEqual({ headers: { 'X-Token': 'abc', Origin: 'http://origin.example.test' },
      drm: { kodiprop: { 'inputstream.adaptive.manifest_type': 'mpd', 'inputstream.adaptive.license_type': 'clearkey' } } });
    expect(r.extras.get('live:ht.one')).toEqual({ userAgent: 'Http/3.0', headers: { Cookie: 'a=b' } });
  });

  it('16 tvg-shift 0 and fractional, tvg-chno, glued attributes, udp/rtmp, radio, separator rows', async () => {
    const r = await run('16-shift-chno-nospace-schemes.m3u');
    const [z, g, u, rt, sep] = r.rows.live;
    expect(z).toMatchObject({ rid: 'sh.zero', num: 101 });
    expect(z.epgShiftMin).toBeUndefined();
    expect(g).toMatchObject({ rid: 'sh.neg', num: 102, epgShiftMin: -90, cats: [0] });
    expect(u).toMatchObject({ rid: 'udp.one', ext: Ext.none, loc: { k: 'url', url: 'udp://@239.0.0.1:1234' }, flags: L | RowFlag.radio });
    expect(rt).toMatchObject({ rid: 'rtmp.one', loc: { k: 'url', url: 'rtmp://media.example.test/app/stream' } });
    expect(sep.flags & RowFlag.separator).toBe(RowFlag.separator);
    expect(typeof sep.rid).toBe('number');
  });

  it('17 Xtream shapes: numeric rids, tpl locators, templates with the pair only in the report, derived series + episodes', async () => {
    const r = await run('17-xtream-shapes.m3u');
    expect(r.rows.live.map((x) => [x.rid, x.loc])).toEqual([
      [1001, { k: 'tpl', tpl: 1, id: 1001, ext: Ext.none }], [1002, { k: 'tpl', tpl: 2, id: 1002, ext: Ext.m3u8 }],
      ['1001#2', { k: 'tpl', tpl: 1, id: 1001, ext: Ext.none }],
    ]);
    expect(r.rows.movie).toEqual([{ rid: 2001, name: 'Movie Form (2021) FHD', cats: [0], ext: Ext.mkv, loc: { k: 'tpl', tpl: 3, id: 2001, ext: Ext.mkv },
      poster: 'http://img.example.test/m.jpg', year: 2021, flags: L }]);
    expect(r.rows.series.map((x) => [x.name, x.year, x.cover, x.cats])).toEqual([
      ['My Show (2019)', 2019, 'http://img.example.test/s.jpg', [0]], ['Other Show', undefined, undefined, [1]],
    ]);
    const [show, other] = r.rows.series;
    expect(r.episodes).toEqual([
      { series: show.rid, rid: 3001, season: 2, ep: 3, ext: Ext.mp4, loc: { k: 'tpl', tpl: 4, id: 3001, ext: Ext.mp4 }, title: 'The Title' },
      { series: show.rid, rid: 3002, season: 2, ep: 4, ext: Ext.mp4, loc: { k: 'tpl', tpl: 4, id: 3002, ext: Ext.mp4 } },
      { series: other.rid, rid: 3101, season: 1, ep: 1, ext: Ext.mkv, loc: { k: 'tpl', tpl: 4, id: 3101, ext: Ext.mkv } },
    ]);
    const tpls = r.reports[0]!.templates!;
    expect(tpls.map((t) => [t.id, t.pattern, t.base])).toEqual([
      [1, '{base}/{u}/{p}/{id}', 'http://panel.example.test:8080'], [2, '{base}/live/{u}/{p}/{id}.{ext}', 'http://panel.example.test:8080'],
      [3, '{base}/movie/{u}/{p}/{id}.{ext}', 'http://panel.example.test:8080'], [4, '{base}/series/{u}/{p}/{id}.{ext}', 'http://panel.example.test:8080'],
    ]);
    expect(tpls.every((t) => t.secret === 'xtream-pair' && t.pair!.u === 'u1' && t.pair!.p === 'p@ss/1')).toBe(true);
    expect(r.reports.slice(1).every((x) => x.templates === undefined)).toBe(true);
    const leaked = JSON.stringify([r.rows, r.episodes, Array.from(r.extras.values()), r.cats]);
    expect(leaked).not.toContain('u1');
    expect(leaked).not.toContain('p%40ss');
  });

  it('18 plain URLs are classified by title: SxxEyy → series, (Year) → movie, else live', async () => {
    const r = await run('18-title-classification.m3u');
    expect(names(r.rows.live)).toEqual(['Plain Channel HD']);
    expect(names(r.rows.movie)).toEqual(['Plain Movie (1999)']);
    expect(names(r.rows.series)).toEqual(['Plain Show']);
    expect(r.episodes.map((e) => [e.season, e.ep, e.loc])).toEqual([[1, 2, { k: 'url', url: `${H}/files/plain-show-s01e02.mp4` }]]);
  });

  it('kinds absent from the file leave their sink untouched', async () => {
    const r = await run('06-crlf.m3u');
    expect(r.catCalls.movie).toBe(0);
    expect(r.batches.movie).toEqual([]);
    expect(r.batches.series).toEqual([]);
    expect(r.reports.map((x) => [x.kind, x.rows])).toEqual([['live', 2], ['movie', 0], ['series', 0]]);
  });

  it('episodes are skipped without the episode sink (Xtream mode); series rows are still derived', async () => {
    const r = await run('17-xtream-shapes.m3u', { episodes: false });
    expect(r.episodes).toEqual([]);
    expect(r.rows.series).toHaveLength(2);
    const r2 = await run('17-xtream-shapes.m3u', { episodes: false, kinds: ['live', 'movie'] });
    expect(r2.rows.series).toEqual([]);
    expect(r2.rows.live).toHaveLength(3);
  });

  it('the fixture corpus (w1-fixtures-mock) parses without errors', async () => {
    const dir = resolve(DIR, '../../../../fixtures/iptv/corpus/m3u');
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.m3u'))) {
      const r = await runSync({ text: readFileSync(resolve(dir, f), 'utf8'), url: 'http://localhost:4100/lists/x.m3u' }, chunkFetch(() => []), { episodes: true });
      expect(r.rows.live.length + r.rows.movie.length + r.episodes.length, f).toBeGreaterThan(0);
    }
  });
});
