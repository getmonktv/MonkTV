// Lists, details and the short EPG against the local mock (synthetic data), and in-memory portals for single answers.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAccountMeter, createHttpRouter, RowFlag } from '@monktv/source-core';
import type { MediaKind, SeriesDetail } from '@monktv/source-core';
// @ts-ignore -- plain ESM module without types
import { startMock } from '../../../tests/iptv-mock/server.mjs';
import type { StalkerCfg } from '../src/descriptor';
import { stalkerSource } from '../src/index';
import { art, expiryOf, liveRow, movieRow, pageOf, ridOf } from '../src/normalize';
import { PAGE_CAPS } from '../src/sync';
import { failure, limits, MAC, makeCtx, NEVER, sync, view } from './helpers';

let m: any;
let n = 0;
const cfgFor = (toggles = '', more: Partial<StalkerCfg> = {}): StalkerCfg =>
  ({ portal: `${m.url}${toggles ? `/x/${toggles}` : ''}/stalker_portal/c`, mac: MAC, xUserAgent: `sync test ${++n}`, ...more });
const count = (ctx: ReturnType<typeof makeCtx>, a: string): number => ctx.actions().filter((x) => x === a).length;
const ALL: MediaKind[] = ['live', 'movie', 'series'];

beforeAll(async () => { m = await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: false }); });
afterAll(async () => { await m?.close(); });
beforeEach(() => m.reset());

describe('sync', () => {
  it('every kind: categories, rows, batches; one request at a time; no create_link and no secret in a row', async () => {
    const ctx = makeCtx();
    const { reports, rec } = await sync(cfgFor(), ctx, { limits: limits({ batchRows: 7 }) });
    expect(reports.map((r) => [r.kind, r.partial, !!r.capped])).toEqual([['live', false, false], ['movie', false, false], ['series', false, false]]);
    for (const k of ALL) { expect(rec[k].length).toBeGreaterThan(0); expect(rec.cats[k]!.length).toBeGreaterThan(0); }
    expect(Math.max(...rec.batches)).toBe(7);
    expect(rec.cats.live!.some((c) => c.rid === '*')).toBe(false);
    expect(ctx.inFlight.max).toBe(1);
    expect(m.stats().maxApiConcurrent).toBe(1);
    expect(count(ctx, 'itv.get_all_channels')).toBe(1);
    expect(count(ctx, 'itv.get_ordered_list')).toBe(0);
    expect(m.stats().requests.some((x: any) => x.cls === 'create_link' || x.cls === 'stream')).toBe(false);
    expect(ctx.actions().some((a) => a.includes('create_link'))).toBe(false);
    const said = JSON.stringify([rec, reports, ctx.logged]);
    for (const v of [MAC, encodeURIComponent(MAC), 'play_token']) expect(said).not.toContain(v);
    expect(rec.live.some((r) => r.loc?.k === 'url' && r.loc.url.includes('mac={mac}') && r.loc.url.endsWith('#tuo:ffmpeg:1'))).toBe(true);
    expect(rec.live.some((r) => r.loc?.k === 'url' && /^http:\/\/localhost\/ch\/\d+_#tuo:ffmpeg:0$/.test(r.loc.url))).toBe(true);
  });

  it('a show of the film catalogue is a series with its own category, not a film', async () => {
    const { rec } = await sync(cfgFor(), makeCtx());
    const shows = rec.series.filter((r) => String(r.rid).startsWith('v:'));
    expect(shows.length).toBeGreaterThan(0);
    expect(rec.cats.series![shows[0]!.cats[0]!]).toMatchObject({ rid: 'v:series', name: 'Serie' });
    expect(rec.cats.series!.every((c, i) => c.order === i)).toBe(true);
    expect(rec.movie.some((r) => String(r.rid).startsWith('s'))).toBe(false);
  });

  it.each([['noall=1'], ['body=bad;on=itv.get_all_channels'], ['body=html;on=itv.get_all_channels'], ['body=empty;on=itv.get_all_channels'], ['code=500;on=itv.get_all_channels']])(
    'without a usable full channel list (%s), pages give the same rows, and nothing of the broken answer', async (t) => {
      const whole = (await sync(cfgFor(), makeCtx(), { kinds: ['live'] })).rec.live;
      const ctx = makeCtx();
      const { reports, rec } = await sync(cfgFor(t), ctx, { kinds: ['live'] });
      expect(rec.live.map((r) => r.rid)).toEqual(whole.map((r) => r.rid));
      expect(reports[0]).toMatchObject({ partial: false });
      expect(ctx.calls.filter((c) => c.action === 'itv.get_ordered_list').map((c) => Number(c.q.get('p')))).toEqual(
        Array.from({ length: Math.ceil(whole.length / 14) }, (_, i) => i + 1));
      expect(ctx.inFlight.max).toBe(1);
    });

  it('the full list is read by the streaming parser when the host allows no JSON.parse (native)', async () => {
    const ctx = makeCtx();
    const { rec } = await sync(cfgFor(), ctx, { kinds: ['live'], limits: limits({ jsonParseMaxBytes: 0 }) });
    expect(rec.live.length).toBeGreaterThan(14);
    expect(count(ctx, 'itv.get_ordered_list')).toBe(0);
  });

  it('a token that dies while paging is renewed once, and no page is lost', async () => {
    const whole = (await sync(cfgFor(), makeCtx(), { kinds: ['live'] })).rec.live;
    const ctx = makeCtx();
    const { rec, reports } = await sync(cfgFor('noall=1;expire=4'), ctx, { kinds: ['live'] });
    expect(rec.live.map((r) => r.rid)).toEqual(whole.map((r) => r.rid));
    expect(reports[0]!.partial).toBe(false);
    expect(count(ctx, 'stb.handshake')).toBe(2);
  });

  it('a token that keeps dying ends the sync with a typed error, not with holes or a loop', async () => {
    const ctx = makeCtx();
    const r = await failure(sync(cfgFor('noall=1;expire=1'), ctx, { kinds: ['live'] }));
    expect(r.code).toBe('STALKER_SESSION_REFUSED');
    expect(count(ctx, 'stb.handshake')).toBeLessThanOrEqual(3);
  });

  it.each([['live', 'noall=1;total=100000', PAGE_CAPS.live], ['movie', 'total=100000', PAGE_CAPS.movie]] as const)(
    'the hard page cap (%s): no more requests, partial, and capped with what is missing', async (kind, t, cap) => {
      const ctx = makeCtx();
      const { reports, rec } = await sync(cfgFor(t), ctx, { kinds: [kind] });
      expect(ctx.actions().filter((a) => a.endsWith('.get_ordered_list'))).toHaveLength(cap);
      expect(reports[0]!.partial).toBe(true);
      expect(reports[0]!.capped!.seen).toBeGreaterThan(reports[0]!.capped!.cap);
      expect(rec[kind].length).toBe(reports[0]!.rows);
      expect(ctx.inFlight.max).toBe(1);
    }, 30_000);

  it('films: page 1 of every category before any page 2, the one on screen first', async () => {
    const ctx = makeCtx();
    await sync(cfgFor('total=100000'), ctx, { kinds: ['movie'], firstCategory: '3' });
    const asked = ctx.calls.filter((c) => c.action === 'vod.get_ordered_list').map((c) => [c.q.get('category'), c.q.get('p')]);
    const firstTwo = asked.findIndex((x) => x[1] === '2');
    expect(asked[0]).toEqual(['3', '1']);
    expect(new Set(asked.slice(0, firstTwo).map((x) => x[0])).size).toBe(firstTwo);
    expect(asked.slice(firstTwo, 2 * firstTwo).every((x) => x[1] === '2')).toBe(true);
  }, 30_000);

  it('a portal that repeats its pages is asked twice per list and reported as partial', async () => {
    const ctx = makeCtx();
    const { reports, rec } = await sync(cfgFor('noall=1;repeat=1'), ctx, { kinds: ['live'] });
    expect(count(ctx, 'itv.get_ordered_list')).toBe(2);
    expect(rec.live).toHaveLength(14);
    expect(reports[0]).toMatchObject({ rows: 14, partial: true });
  });

  it('bare arrays without totals: until an empty page', async () => {
    const whole = (await sync(cfgFor(), makeCtx(), { kinds: ['live'] })).rec.live;
    const { rec, reports } = await sync(cfgFor('noall=1;total=none'), makeCtx(), { kinds: ['live'] });
    expect(rec.live).toHaveLength(whole.length);
    expect(reports[0]!.partial).toBe(false);
  });

  it('the row cap stops the requests', async () => {
    const ctx = makeCtx();
    const { reports, rec } = await sync(cfgFor('noall=1'), ctx, { kinds: ['live'], limits: limits({ maxRows: { live: 20, movie: 1, series: 1 } }) });
    expect(rec.live).toHaveLength(20);
    expect(reports[0]).toMatchObject({ rows: 20, partial: true, capped: { cap: 20 } });
    expect(count(ctx, 'itv.get_ordered_list')).toBe(2);
  });

  it('no series section is not an error', async () => {
    const { reports, rec } = await sync(cfgFor('nosec=1'), makeCtx());
    expect(reports.map((r) => r.kind)).toEqual(ALL);
    expect(rec.series.every((r) => String(r.rid).startsWith('v:'))).toBe(true);
  });

  it.each([['html', 'STALKER_MALFORMED'], ['bad', 'STALKER_MALFORMED'], ['nojs', 'STALKER_MALFORMED'], ['empty', 'STALKER_EMPTY']])(
    'a page with a %s body rejects the sync before any row is handed over', async (body, code) => {
      const ctx = makeCtx();
      const got: unknown[] = [];
      const sink = { categories: () => undefined, rows: (b: readonly unknown[]) => { got.push(...b); }, checkpoint: () => Promise.resolve() };
      const r = await failure(sync(cfgFor(`noall=1;body=${body};on=itv.get_ordered_list`), ctx, { kinds: ['live'], sinks: { live: sink } }));
      expect(r.code).toBe(code);
      expect(got).toEqual([]);
      expect(count(ctx, 'itv.get_ordered_list')).toBe(1);
      expect(r.message).not.toMatch(/http|portal data.*</);
    });

  it('a 429 in the middle stops at once, with the time to wait', async () => {
    const ctx = makeCtx();
    const r = await failure(sync(cfgFor('code=429;on=vod.get_ordered_list'), ctx, { kinds: ['movie', 'series'] }));
    expect(r.code).toBe('cooldown');
    expect(ctx.actions().slice(-1)).toEqual(['vod.get_ordered_list']);
    expect(count(ctx, 'vod.get_ordered_list')).toBe(1);
  });

  it('nothing is asked while paused, and an abort ends the wait', async () => {
    const ctx = makeCtx(), ac = new AbortController();
    const p = failure(sync(cfgFor(), ctx, { paused: () => true, signal: ac.signal }));
    await new Promise((r) => setTimeout(r, 120));
    expect(ctx.calls).toHaveLength(0);
    ac.abort();
    expect((await p).code).toBe('aborted');
  });

  it('one connection: a detail during a sync waits for its turn (the router meter of the account)', async () => {
    const meter = createAccountMeter(1);
    let now = 0, max = 0;
    const ctx = makeCtx();
    const http = createHttpRouter({
      fetch: async (url, init) => { max = Math.max(max, ++now); try { const r = await fetch(url, init as RequestInit); const b = await r.arrayBuffer(); return Object.defineProperty(new Response(b, r), 'url', { value: r.url }) as never; } finally { now--; } },
      canSetForbiddenHeaders: true, corsApplies: false,
    }, { policy: { minSpacingMs: 0 }, meterFor: () => meter });
    const cfg = cfgFor('noall=1;ttfb=5');
    const s = stalkerSource.open(cfg, { ...ctx, http });
    const { sinks } = (await import('./helpers')).recordingSinks();
    const run = s.sync(['live'], sinks, { signal: NEVER, paused: () => false, limits: limits() });
    const ref = { source: 'src_x', kind: 'live' as const, rid: 1 };
    await Promise.all([run, ...[1, 2, 3].map(() => s.epg!.shortEpg!(ref, view('live', { rid: 1, name: 'x' }), NEVER))]);
    s.dispose();
    expect(max).toBe(1);
  });
});

describe('details and EPG', () => {
  const detail = async (rid: string | number, ctx = makeCtx(), toggles = ''): Promise<SeriesDetail> => {
    const s = stalkerSource.open(cfgFor(toggles), ctx);
    try { return await s.detail!({ source: 'src_x', kind: 'series', rid }, view('series', { rid, name: 'x' }), NEVER) as SeriesDetail; } finally { s.dispose(); }
  };

  it('seasons → episodes of the series section', async () => {
    const { rec } = await sync(cfgFor(), makeCtx(), { kinds: ['series'] });
    const ctx = makeCtx();
    const d = await detail(rec.series[0]!.rid, ctx);
    expect(d.seasons.length).toBeGreaterThan(0);
    expect(d.episodes.length).toBe(d.seasons.reduce((a, x) => a + x.count, 0));
    expect(d.episodes[0]).toMatchObject({ season: 1, ep: 1, rid: expect.stringMatching(/^e\/[^/]+\/[^/]+$/) });
    expect(ctx.actions().some((a) => a.includes('create_link'))).toBe(false);
    expect(ctx.inFlight.max).toBe(1);
  });

  it('the three-level tree of a show among the films, specials and a second page included', async () => {
    const d = await detail('v:s77');
    expect(d.seasons).toMatchObject([{ n: 0, name: 'Specials', count: 16 }, { n: 1, count: 16 }]);
    expect(d.plot).toBe('A synthetic show.');
    expect(d.episodes[31]).toMatchObject({ season: 1, ep: 16, title: 'Part 16', rid: 'e/s77-s1/s77-s1-e16' });
  });

  it('season rows that carry their episode numbers: one request, ids with any characters', async () => {
    const ctx = makeCtx({ fetch: async (url) => {
      const a = new URL(url).searchParams.get('action');
      const js = a === 'handshake' ? { token: 't' } : a === 'get_profile' ? { id: 1, status: 0 }
        : { total_items: 2, max_page_items: 14, data: [{ id: '280:2', name: 'x', cmd: 'c2', series: ['2', 1, '1', 'x'] }, { id: 'a/b', name: 'Season 5', cmd: 'c5', series: [7] }] };
      return Object.defineProperty(new Response(JSON.stringify({ js })), 'url', { value: url }) as never;
    } });
    const d = await detail(280, ctx);
    expect(d.episodes).toEqual([{ rid: 's/280%3A2/1', season: 2, ep: 1 }, { rid: 's/280%3A2/2', season: 2, ep: 2 }, { rid: 's/a%2Fb/7', season: 5, ep: 7 }]);
    expect(ctx.actions()).toEqual(['stb.handshake', 'stb.get_profile', 'series.get_ordered_list']);
  });

  it('a show with endless seasons stops at 40 requests', async () => {
    const ctx = makeCtx({ fetch: async (url) => {
      const q = new URL(url).searchParams, a = q.get('action'), base = Number(q.get('p')) * 1000;
      const js = a === 'handshake' ? { token: 't' } : a === 'get_profile' ? { id: 1, status: 0 }
        : { total_items: 99999, max_page_items: 14, data: Array.from({ length: 14 }, (_, i) => ({ id: base + i, name: 'x' })) };
      return Object.defineProperty(new Response(JSON.stringify({ js })), 'url', { value: url }) as never;
    } });
    await detail(1, ctx);
    expect(count(ctx, 'series.get_ordered_list')).toBe(40);
  });

  it('a film: no documented call, so no request', async () => {
    const ctx = makeCtx(), s = stalkerSource.open(cfgFor(), ctx), ref = { source: 'src_x', kind: 'movie' as const, rid: 5 };
    expect(await s.detail!(ref, view('movie', { rid: 5, name: 'x' }), NEVER)).toEqual({ ref });
    s.dispose();
    expect(ctx.calls).toEqual([]);
  });

  it('short EPG: rows with epoch times only, under the guide id of the row', async () => {
    const ctx = makeCtx(), s = stalkerSource.open(cfgFor(), ctx);
    const p = await s.epg!.shortEpg!({ source: 'src_x', kind: 'live', rid: 7 }, { ...view('live', { rid: 7, name: 'x' }), epgId: ' Guide.ID ' }, NEVER);
    s.dispose();
    expect(p.map((x) => [x.ch, x.title, x.stop - x.start])).toEqual([['guide.id', 'Now', 3600], ['guide.id', 'Next', 3600]]);
    expect(p[0]!.desc).toBe('On air');
    expect(ctx.calls.slice(-1)[0]!.q.get('ch_id')).toBe('7');
    expect(s.epg!.xmltvUrls()).toEqual([]);
  });
});

describe('rows', () => {
  const c = { cfg: { portal: 'http://h/c', mac: MAC, login: 'synthetic-login' }, endpoint: 'http://h:8080/a/server/load.php' };
  it('ids, archive days, flags, guide id and art', () => {
    expect([ridOf('12'), ridOf(12), ridOf('007'), ridOf('a1'), ridOf('')]).toEqual([12, 12, '007', 'a1', undefined]);
    const days = (v: unknown) => liveRow({ id: 1, name: 'x', tv_archive: '1', tv_archive_duration: v }, [], c)!.archiveDays;
    expect([168, '24', 7, 0, undefined].map(days)).toEqual([7, 1, 7, undefined, undefined]);
    expect(liveRow({ id: 1, name: 'x', censored: '1', enable_tv_archive: 1 }, [2], c)).toEqual({ rid: 1, name: 'x', cats: [2], epgId: 'stalker-1', flags: RowFlag.adult | RowFlag.archive });
    expect(art('/logo/1.png', c)).toBe('http://h:8080/logo/1.png');
    for (const bad of ['0', '', '//x/y', 'javascript:1', 'data:x', `http://h/l.png?m=${encodeURIComponent(MAC).toLowerCase()}`, 'http://h/synthetic-login/l.png']) expect(art(bad, c), bad).toBeUndefined();
    expect(movieRow({ id: 2, name: 'F', year: '2016-01-01', rating_imdb: '7.4', tmdb_id: '55', cmd: '' }, [], c)).toEqual({ rid: 2, name: 'F', cats: [], year: 2016, rating10: 74, tmdb: 55 });
    expect(liveRow({ name: 'no id' }, [], c)).toBeUndefined();
  });
  it('pages and expiry dates: only unambiguous ones', () => {
    expect(pageOf({ data: [{ id: 1 }, null, 2], total_items: '3' })).toEqual({ items: [{ id: 1 }], total: 3, size: undefined });
    expect(pageOf(false)).toEqual({ items: [], total: undefined, size: undefined });
    const day = Date.UTC(2027, 2, 1) / 1000;
    expect([{ end_date: '2027-03-01' }, { exp_date: String(day) }, { phone: '2027-03-01' }].map((x) => expiryOf(x))).toEqual([day, day, day]);
    expect([{ end_date: '01.03.2027' }, { end_date: '0000-00-00 00:00:00' }, { phone: String(day) }, { phone: 'March 1' }, false].map((x) => expiryOf(x))).toEqual(Array(5).fill(undefined));
    expect(expiryOf({ end_date: 'null' }, { tariff_expired_date: '2027-03-01 00:00:00' })).toBe(day);
  });
});
