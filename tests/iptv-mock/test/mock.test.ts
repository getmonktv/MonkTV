import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { get as httpsGet } from 'node:https';
import { request as httpRequest } from 'node:http';
import type { IncomingHttpHeaders } from 'node:http';
import { startMock, type IptvMock, type MockStats } from '../server.ts';

let m: IptvMock;
const U = 'u1',
  P = 'p@ss/1';
const PE = encodeURIComponent(P);
const api = (q = '', x = '') =>
  `${m.url}${x ? `/x/${x}` : ''}/player_api.php?username=${U}&password=${PE}${q ? `&${q}` : ''}`;
/** A row or an object of a JSON answer: the assertions check its fields. */
type Row = Record<string, unknown>;
/** player_api's bare answer. */
type Auth = { user_info: Row; server_info: Row };
/** TMDB's answer to a list or a search, Cinemeta's to a catalog. */
type Results = { results: Row[] };
type Metas = { metas: Row[] };
/** TMDB's title with appended translations and alternative titles. */
type Full = Row & {
  translations: { translations: { data: Row }[] };
  alternative_titles: { results: Row[]; titles: Row[] };
};
const j = async <T>(u: string): Promise<T> => (await fetch(u)).json() as Promise<T>;
const stats = async (): Promise<MockStats> => (await fetch(`${m.url}/__stats`)).json() as Promise<MockStats>;

/** Raw GET (no auto-decompression, no redirect following). */
function raw(
  url: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; headers: IncomingHttpHeaders; body: Buffer }> {
  return new Promise((ok, ko) => {
    const r = httpRequest(url, { headers }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (c) => parts.push(c));
      res.on('end', () => ok({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(parts) }));
    });
    r.on('error', ko);
    r.end();
  });
}
/** Open a stream, read `bytes`, keep it open until `release()` is called. */
async function openStream(url: string, bytes = 1024) {
  const ac = new AbortController();
  const res = await fetch(url, { signal: ac.signal });
  if (res.status !== 200) {
    ac.abort();
    return { status: res.status, release: () => {} };
  }
  const rd = res.body!.getReader();
  let n = 0;
  while (n < bytes) {
    const { value, done } = await rd.read();
    if (done) break;
    n += value!.length;
  }
  return {
    status: res.status,
    bytes: n,
    release: () => {
      ac.abort();
    },
  };
}
const settle = () => new Promise((r) => setTimeout(r, 60));

beforeAll(async () => {
  m = await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: 0 });
});
afterAll(async () => {
  await m?.close();
});
beforeEach(() => m.reset());

describe('routes', () => {
  it('player_api: bare auth, every action, category filter, wrong credentials', async () => {
    const a = await j<Auth>(api());
    expect(a.user_info).toMatchObject({ auth: 1, status: 'Active', username: U });
    expect(a.server_info.timezone).toBe('Europe/Rome');
    expect(await j<unknown>(`${m.url}/player_api.php?username=${U}&password=wrong`)).toEqual({
      user_info: { auth: 0 },
    });
    expect(await j<unknown>(`${m.url}/player_api.php?username=${U}&password=p@ss`)).toEqual({ user_info: { auth: 0 } });
    expect(await j<unknown>(`${m.url}/player_api.php?username=${U}&password=p@ss/1`)).toMatchObject({
      user_info: { auth: 1 },
    }); // raw '@' and '/' decode exactly
    const cats = await j<Row[]>(api('action=get_live_categories'));
    expect(cats.length).toBe(12);
    expect((await j<unknown[]>(api('action=get_vod_categories'))).length).toBe(20);
    expect((await j<unknown[]>(api('action=get_series_categories'))).length).toBe(8);
    const all = await j<Row[]>(api('action=get_live_streams'));
    expect(all.length).toBe(300);
    const one = await j<Row[]>(api(`action=get_live_streams&category_id=${cats[0]!.category_id}`));
    expect(one.length).toBeGreaterThan(0);
    expect(one.length).toBeLessThan(all.length);
    expect(one.every((r) => r.category_id === cats[0]!.category_id)).toBe(true);
    const vod = await j<Row[]>(api('action=get_vod_streams'));
    expect(vod.length).toBe(1200);
    const vc = await j<Row[]>(api('action=get_vod_streams&category_id=3'));
    expect(vc.every((r) => r.category_id === 3)).toBe(true);
    expect((await j<unknown[]>(api('action=get_series'))).length).toBe(200);
    expect(
      (await j<{ movie_data: Row }>(api(`action=get_vod_info&vod_id=${vod[0]!.stream_id}`))).movie_data.stream_id,
    ).toBe(vod[0]!.stream_id);
    const si = await j<{ episodes: Record<string, Row[]> }>(api('action=get_series_info&series_id=2'));
    expect(Object.values(si.episodes).flat().length).toBe(1700);
    const ch = all.find((r) => r.epg_channel_id);
    expect(
      (await j<{ epg_listings: unknown[] }>(api(`action=get_short_epg&stream_id=${ch!.stream_id}&limit=10`)))
        .epg_listings.length,
    ).toBe(4);
    const arch = all.find((r) => r.tv_archive === 1);
    expect(
      (await j<{ epg_listings: unknown[] }>(api(`action=get_simple_data_table&stream_id=${arch!.stream_id}`)))
        .epg_listings.length,
    ).toBeGreaterThan(100);
    const s = await stats();
    expect(s.apiByAction).toMatchObject({
      auth: 4,
      get_live_categories: 1,
      get_live_streams: 2,
      get_vod_streams: 2,
      get_series_info: 1,
      get_short_epg: 1,
      get_simple_data_table: 1,
    });
  });

  it('get.php m3u_plus, xmltv.php, lists, sub-path panel', async () => {
    const r = await fetch(`${m.url}/get.php?username=${U}&password=${PE}&type=m3u_plus&output=ts`);
    expect(r.status).toBe(200);
    const body = await r.text();
    expect(body.startsWith('#EXTM3U')).toBe(true);
    expect(body).toContain(`${m.url}/${U}/${PE}/`);
    expect((await fetch(`${m.url}/panel/get.php?username=${U}&password=${PE}&type=m3u_plus`)).status).toBe(200);
    expect((await fetch(`${m.url}/get.php?username=${U}&password=bad&type=m3u_plus`)).status).toBe(401);
    expect(
      (await fetch(`${m.url}/get.php?username=${U}&password=${PE}&type=m3u_plus&mac=00:1A:79:AA:BB:CC`)).status,
    ).toBe(200); // stray mac= is a normal get.php
    const x = await (await fetch(`${m.url}/xmltv.php?username=${U}&password=${PE}`)).text();
    expect(x).toContain('<tv ');
    expect(x).toMatch(/ \+0[12]00"/);
    expect(await (await fetch(`${m.url}/lists/plain.m3u`)).text()).toContain('/media/live.ts');
    expect(await (await fetch(`${m.url}/lists/13-single-quotes.m3u`)).text()).toContain("tvg-id='sq.one'");
    expect((await fetch(`${m.url}/lists/../gen.ts`)).status).toBe(404);
    expect((await stats()).apiByAction).toMatchObject({ 'get.php': 4, 'xmltv.php': 1 });
  });

  it('streams: live ts chunked, live m3u8, movie/series Range, timeshift, short form, credential check', async () => {
    const all = await j<Row[]>(api('action=get_live_streams'));
    const id = all[1]!.stream_id;
    const live = await fetch(`${m.url}/live/${U}/${PE}/${id}.ts`);
    expect(live.headers.get('content-type')).toBe('video/mp2t');
    expect(live.headers.get('content-length')).toBeNull();
    const rd = live.body!.getReader();
    const first = (await rd.read()).value!;
    expect(first[0]).toBe(0x47); // MPEG-TS sync byte
    await rd.cancel();
    const short = await openStream(`${m.url}/${U}/${PE}/${id}`, 2048);
    expect(short.status).toBe(200);
    short.release();
    const pl = await (await fetch(`${m.url}/live/${U}/${PE}/${id}.m3u8`)).text();
    expect(pl).toContain('#EXTM3U');
    const seg = pl.split('\n').find((l) => l.endsWith('.ts'))!;
    expect((await fetch(`${m.url}${seg}`)).status).toBe(200);
    const vod = await j<Row[]>(api('action=get_vod_streams'));
    const mp4 = vod.find((r) => r.container_extension === 'mp4');
    const rr = await fetch(`${m.url}/movie/${U}/${PE}/${mp4!.stream_id}.mp4`, { headers: { Range: 'bytes=0-1023' } });
    expect(rr.status).toBe(206);
    expect(rr.headers.get('content-range')).toMatch(/^bytes 0-1023\/\d+$/);
    expect((await rr.arrayBuffer()).byteLength).toBe(1024);
    const si = await j<{ episodes: Record<string, Row[]> }>(api('action=get_series_info&series_id=1'));
    const ep = Object.values(si.episodes)[0]![0]!;
    const er = await fetch(`${m.url}/series/${U}/${PE}/${ep.id}.${ep.container_extension}`, {
      headers: { Range: 'bytes=0-99' },
    });
    expect(er.status).toBe(206);
    await er.arrayBuffer();
    const ts = await fetch(`${m.url}/timeshift/${U}/${PE}/60/2026-11-28:12-00/${id}.ts`, {
      headers: { Range: 'bytes=0-187' },
    });
    expect(ts.status).toBe(206);
    await ts.arrayBuffer();
    expect((await fetch(`${m.url}/live/${U}/p@ss/1/${id}.ts`)).status).toBe(404); // unencoded '/' is a different path
    expect((await fetch(`${m.url}/live/${U}/wrong/${id}.ts`)).status).toBe(401);
    expect((await fetch(`${m.url}/live/${U}/${PE}/99.ts`)).status).toBe(404);
    await settle();
    const s = await stats();
    expect(s.streamOpens).toBeGreaterThanOrEqual(6);
    expect(s.inFlight.streams).toBe(1); // only the HLS session, which outlives its playlist response
    m.reset();
    expect((await stats()).inFlight.streams).toBe(0);
  });

  it('stalker: handshake → profile → lists → create_link; Authorization failed. bodies; portal page', async () => {
    const L = `${m.url}/stalker_portal/server/load.php`;
    const cookie = 'mac=00%3A1A%3A79%3A12%3A34%3A56; stb_lang=en';
    expect(await (await fetch(`${L}?type=stb&action=handshake`)).text()).toBe('Authorization failed.');
    const hs = (await (await fetch(`${L}?type=stb&action=handshake`, { headers: { cookie } })).json()) as { js: Row };
    const h = { cookie, authorization: `Bearer ${hs.js.token}` };
    expect(
      ((await (await fetch(`${L}?type=stb&action=get_profile`, { headers: h })).json()) as { js: Row }).js.status,
    ).toBe(0);
    expect(
      (
        (await (
          await fetch(`${m.url}/x/profile=2${new URL(L).pathname}?type=stb&action=get_profile`, { headers: h })
        ).json()) as { js: Row }
      ).js.status,
    ).toBe(2);
    const p = (
      (await (await fetch(`${L}?type=itv&action=get_ordered_list&genre=*&p=1`, { headers: h })).json()) as {
        js: { data: Row[] };
      }
    ).js;
    expect(p.data.length).toBe(14);
    const link = (
      (await (
        await fetch(`${L}?type=itv&action=create_link&cmd=${encodeURIComponent(String(p.data[1]!.cmd))}`, {
          headers: h,
        })
      ).json()) as { js: { cmd: string } }
    ).js.cmd;
    expect(link.startsWith('ffmpeg ')).toBe(true);
    const s = await openStream(link.slice(7), 512);
    expect(s.status).toBe(200);
    s.release();
    const xui = p.data.find((c) => String(c.cmd).includes('/play/live.php'));
    const s2 = await openStream(String(xui!.cmd).slice(7), 512);
    expect(s2.status).toBe(200);
    s2.release();
    expect(await (await fetch(`${L}?type=itv&action=get_genres`, { headers: { cookie } })).text()).toBe(
      'Authorization failed.',
    );
    expect(await (await fetch(`${m.url}/c/`)).text()).toContain('portal');
    expect((await fetch(`${m.url}/portal.php?type=stb&action=handshake`, { headers: { cookie } })).status).toBe(200);
  });

  it('public lists: library titles, titles the library does not have, and an adult row (TMDB)', async () => {
    const j = async <T>(u: string): Promise<T> => (await fetch(m.url + u)).json() as Promise<T>;
    const firsts = new Set<number>();
    for (const l of ['trending/movie/week', 'movie/now_playing', 'movie/popular', 'movie/top_rated']) {
      const p1 = await j<Results>(`/tmdb/3/${l}?api_key=tmdb-test-key`),
        p2 = await j<Results>(`/tmdb/3/${l}?api_key=tmdb-test-key&page=2`);
      firsts.add(Number(p1.results[0]!.id));
      expect([p1.results.length, p2.results.length]).toEqual([21, 20]);
      expect(p1.results.filter((r) => Number(r.id) > 900000 && !r.adult).length).toBe(5);
      expect(p1.results.filter((r) => r.adult).length).toBe(1);
      expect(p2.results.some((r) => Number(r.id) > 900000)).toBe(false);
    }
    expect(firsts.size).toBe(4);
    expect((await fetch(`${m.url}/tmdb/3/trending/movie/week?api_key=nope`)).status).toBe(401);
    expect((await j<Row>('/tmdb/3/movie/900001?api_key=tmdb-test-key')).title).toBe('Quartz Meridian');
    const top = (await j<Metas>('/cinemeta/catalog/movie/top.json')).metas,
      best = (await j<Metas>('/cinemeta/catalog/movie/imdbRating.json')).metas;
    const more = (await j<Metas>('/cinemeta/catalog/movie/top/skip=50.json')).metas;
    expect([top.length, best.length, more.length, top[0]!.id === best[0]!.id]).toEqual([50, 50, 50, false]);
    expect(top.filter((x) => Number(x.moviedb_id) > 900000).length).toBe(5);
    const seen = new Set(top.map((x) => x.id));
    expect(more.filter((x) => seen.has(x.id)).length).toBe(0);
    expect(
      (await j<Metas>('/cinemeta/catalog/movie/top/search=quartz.json')).metas.map((x) => [x.id, x.moviedb_id]),
    ).toEqual([['tt9000001', undefined]]);
  });

  it('public series lists and partial search: library series, some the library does not have, one adult row', async () => {
    const j = async <T>(u: string): Promise<T> => (await fetch(m.url + u)).json() as Promise<T>;
    const key = 'api_key=tmdb-test-key';
    const firsts = new Set<number>();
    for (const l of ['trending/tv/week', 'tv/on_the_air', 'tv/popular', 'tv/top_rated']) {
      const p1 = await j<Results>(`/tmdb/3/${l}?${key}`),
        p2 = await j<Results>(`/tmdb/3/${l}?${key}&page=2`);
      firsts.add(Number(p1.results[0]!.id));
      expect([p1.results.length, p2.results.length]).toEqual([21, 20]);
      expect(p1.results.filter((r) => Number(r.id) > 910000 && !r.adult).length).toBe(3);
      expect(p1.results.every((r) => typeof r.name === 'string' && !('title' in r))).toBe(true);
    }
    expect(firsts.size).toBe(4);
    expect((await fetch(`${m.url}/tmdb/3/tv/now_playing?${key}`)).status).toBe(404); // no such list for series
    expect((await fetch(`${m.url}/tmdb/3/tv/popular?api_key=nope`)).status).toBe(401);
    const full = await j<Full>(`/tmdb/3/tv/910002?${key}&append_to_response=translations,alternative_titles`);
    expect([
      full.name,
      full.number_of_seasons,
      full.translations.translations[1]!.data.name,
      full.alternative_titles.results[0]!.title,
    ]).toEqual(['Quartz Harbour', 2, 'English Quartz Harbour', 'Otra Quartz Harbour']);
    expect((await j<Results>(`/tmdb/3/search/tv?${key}&query=quartz`)).results.map((r) => r.id)).toEqual([910002]);
    expect((await j<Results>(`/tmdb/3/search/tv?${key}&query=quartz&first_air_date_year=2022`)).results).toEqual([]);
    const top = (await j<Metas>('/cinemeta/catalog/series/top.json')).metas,
      best = (await j<Metas>('/cinemeta/catalog/series/imdbRating.json')).metas;
    expect([top.length, best.length, top[0]!.id === best[0]!.id, top.every((x) => x.type === 'series')]).toEqual([
      50,
      50,
      false,
      true,
    ]);
    expect(
      (await j<Metas>('/cinemeta/catalog/series/top/search=quartz.json')).metas.map((x) => [x.id, x.moviedb_id]),
    ).toEqual([['tt9100002', undefined]]);
  });

  it('tmdb, cinemeta, subs, logos', async () => {
    const cat = m.fixture().catalog;
    const tid = cat.tmdbOfWork(0);
    const t = await fetch(
      `${m.url}/tmdb/3/movie/${tid}?api_key=tmdb-test-key&language=it-IT&append_to_response=credits,images,external_ids,videos`,
    );
    expect(t.status).toBe(200);
    expect(((await t.json()) as { external_ids: Row }).external_ids.imdb_id).toBe('tt1000000');
    expect((await fetch(`${m.url}/tmdb/3/movie/${tid}?api_key=nope`)).status).toBe(401);
    expect((await fetch(`${m.url}/tmdb/3/movie/${cat.tmdbOfWork(9)}?api_key=tmdb-test-key`)).status).toBe(404);
    const t1 = cat.titleOf(1);
    const sr = await j<Results>(
      `${m.url}/tmdb/3/search/movie?api_key=tmdb-test-key&query=${encodeURIComponent(t1.title)}&year=${t1.year}`,
    );
    expect(sr.results.map((r) => r.id)).toContain(cat.tmdbOfWork(1));
    const title = cat.titleOf(0); // work 0 is a "year +1 on TMDB" case
    const miss = await j<Results>(
      `${m.url}/tmdb/3/search/movie?api_key=tmdb-test-key&query=${encodeURIComponent(title.title)}&year=${title.year}`,
    );
    expect(miss.results.map((r) => r.id)).not.toContain(tid);
    const hit = await j<Results>(
      `${m.url}/tmdb/3/search/movie?api_key=tmdb-test-key&query=${encodeURIComponent(title.title)}&year=${title.year + 1}`,
    );
    expect(hit.results.map((r) => r.id)).toContain(tid);
    // A part of a title, only without a year; the appended titles.
    const part = t1.title.split(' ').slice(1).join(' ').toLowerCase();
    expect(
      (
        await j<Results>(`${m.url}/tmdb/3/search/movie?api_key=tmdb-test-key&query=${encodeURIComponent(part)}`)
      ).results.map((r) => String(r.title).toLowerCase().includes(part)),
    ).toContain(true);
    expect(
      (await j<Results>(`${m.url}/tmdb/3/search/movie?api_key=tmdb-test-key&query=quartz`)).results.map((r) => r.id),
    ).toEqual([900001]);
    expect(
      (await j<Results>(`${m.url}/tmdb/3/search/movie?api_key=tmdb-test-key&query=quartz&year=2020`)).results,
    ).toEqual([]);
    const full = await j<Full>(
      `${m.url}/tmdb/3/movie/${tid}?api_key=tmdb-test-key&append_to_response=translations,alternative_titles`,
    );
    expect(full.translations.translations.map((x) => x.data.title)).toEqual([full.title, `English ${full.title}`, '']);
    expect(full.alternative_titles.titles[0]!.title).toBe(`Otra ${full.title}`);
    const c = await fetch(`${m.url}/cinemeta/meta/movie/tt1000000.json`);
    expect(c.headers.get('cache-control')).toBe('max-age=10800');
    expect(((await c.json()) as { meta: Row }).meta.moviedb_id).toBe(tid);
    expect((await j<{ meta: Row }>(`${m.url}/cinemeta/meta/movie/tt1000003.json`)).meta).toEqual({});
    expect(
      (await j<Metas>(`${m.url}/cinemeta/catalog/movie/top/search=${encodeURIComponent(title.title)}.json`)).metas
        .length,
    ).toBeGreaterThan(0);
    expect(await (await fetch(`${m.url}/subs/tt1000000.it.vtt`)).text()).toMatch(/^WEBVTT\n/);
    expect(await (await fetch(`${m.url}/subs/tt1000000.it.srt`)).text()).toMatch(/^1\n00:00:01,000 --> /);
    expect((await fetch(`${m.url}/logos/a/x.png`)).headers.get('content-type')).toBe('image/png');
    const s = await stats();
    expect(s.maxApiConcurrent).toBe(0); // metadata hosts are not account requests
    expect(s.nonSimple).toBe(0);
  });

  it('https port serves the same routes', async () => {
    expect(m.httpsUrl).toMatch(/^https:\/\/localhost:\d+$/);
    const body: string = await new Promise((ok, ko) =>
      httpsGet(`${m.httpsUrl}/player_api.php?username=${U}&password=${PE}`, { rejectUnauthorized: false }, (res) => {
        let s = '';
        res.on('data', (c) => (s += c));
        res.on('end', () => ok(s));
      }).on('error', ko),
    );
    expect((JSON.parse(body) as Auth).server_info.server_protocol).toBe('https');
  });
});

describe('toggles', () => {
  it('ACAO * by default; cors=off removes it; preflights are counted', async () => {
    expect((await fetch(api())).headers.get('access-control-allow-origin')).toBe('*');
    expect((await fetch(api('', 'cors=off'))).headers.get('access-control-allow-origin')).toBeNull();
    await fetch(api(), { method: 'OPTIONS' });
    expect((await stats()).preflights).toBe(1);
  });

  it('auth=0, status=Expired, get884, empty=live', async () => {
    expect(await j<unknown>(api('', 'auth=0'))).toEqual({ user_info: { auth: 0 } });
    const e = await j<Auth>(api('', 'status=Expired'));
    expect(e.user_info.status).toBe('Expired');
    expect(Number(e.user_info.exp_date)).toBeLessThan(Date.now() / 1000);
    expect(await j<unknown>(api('action=get_live_streams', 'status=Expired'))).toEqual([]);
    expect((await fetch(`${m.url}/x/status=Banned/get.php?username=${U}&password=${PE}&type=m3u_plus`)).status).toBe(
      403,
    );
    expect((await fetch(`${m.url}/x/get884/get.php?username=${U}&password=${PE}&type=m3u_plus`)).status).toBe(884);
    expect(await j<unknown>(api('action=get_live_streams', 'empty=live'))).toEqual([]);
    expect((await j<unknown[]>(api('action=get_vod_streams', 'empty=live'))).length).toBe(1200);
    expect((await j<Auth>(api('', 'outputs=empty'))).user_info.allowed_output_formats).toEqual([]);
  });

  it('ttfb=ms delays the first byte', async () => {
    const t0 = performance.now();
    await j<unknown>(api('', 'ttfb=250'));
    expect(performance.now() - t0).toBeGreaterThanOrEqual(240);
  });

  it('enc=gzip|br|none and Accept-Encoding negotiation', async () => {
    const url = (x: string) => api('action=get_live_categories', x).replace(m.url, m.url);
    for (const [x, want] of [
      ['enc=gzip', 'gzip'],
      ['enc=br', 'br'],
      ['enc=none', undefined],
    ] as const) {
      const r = await raw(url(x), { 'accept-encoding': 'gzip, br' });
      expect(r.headers['content-encoding']).toBe(want);
    }
    expect((await raw(url('-'), { 'accept-encoding': 'gzip, deflate, br' })).headers['content-encoding']).toBe('br');
    expect((await raw(url('-'), { 'accept-encoding': 'gzip' })).headers['content-encoding']).toBe('gzip');
    expect((await raw(url('-'))).headers['content-encoding']).toBeUndefined();
    // fetch decodes both transparently
    expect((await j<unknown[]>(api('action=get_live_categories', 'enc=br'))).length).toBe(12);
    expect((await j<unknown[]>(api('action=get_live_categories', 'enc=gzip'))).length).toBe(12);
  });

  it('maxconn=N answers HTTP 458 above N concurrent streams', async () => {
    const all = await j<Row[]>(api('action=get_live_streams'));
    const u = (k: number) => `${m.url}/x/maxconn=2/live/${U}/${PE}/${all[k]!.stream_id}.ts`;
    const a = await openStream(u(1)),
      b = await openStream(u(2));
    const c = await fetch(u(3));
    expect([a.status, b.status, c.status]).toEqual([200, 200, 458]);
    a.release();
    b.release();
    await settle();
    const d = await openStream(u(4));
    expect(d.status).toBe(200);
    d.release();
    await settle();
    const s = await stats();
    expect(s.stream458).toBe(1);
    expect(s.maxStreams).toBe(2);
  });

  it('tslag=ms: a closed TS stream stays counted (active_cons, maxconn) for the release lag, then frees its slot', async () => {
    const all = await j<Row[]>(api('action=get_live_streams'));
    const u = (k: number) => `${m.url}/x/maxconn=1;tslag=400/live/${U}/${PE}/${all[k]!.stream_id}.ts`;
    const a = await openStream(u(1));
    expect(a.status).toBe(200);
    a.release();
    await settle();
    expect((await stats()).inFlight.streams).toBe(1); // the socket closed, the panel still counts it
    expect((await j<Auth>(api())).user_info.active_cons).toBe('1');
    const b = await fetch(u(2));
    expect(b.status).toBe(458); // a zap inside the lag is refused by a strict panel
    await b.text();
    await new Promise((r) => setTimeout(r, 450));
    expect((await stats()).inFlight.streams).toBe(0);
    const c = await openStream(u(3));
    expect(c.status).toBe(200);
    c.release();
    await settle();
    const tl = (await stats()).streams as { closed?: boolean; last: number; t1: number | null }[];
    expect(tl[0]!.closed).toBe(true);
    expect(tl[0]!.t1! - tl[0]!.last).toBeGreaterThanOrEqual(350);
  });

  it('edge=1: a film redirects to a token edge; each redirect counts, edge requests do not; edge401 expires a token', async () => {
    const vod = (await j<Row[]>(api('action=get_vod_streams')))[0]!.stream_id;
    const u = `${m.url}/x/edge=1;tslag=400;edge401=2/movie/${U}/${PE}/${vod}.mp4`;
    const r = await raw(u);
    expect(r.status).toBe(302);
    const edge = r.headers.location as string;
    expect(edge).toMatch(/\/edge\/k\w+\/movie\/\d+\.mp4$/);
    expect(edge.indexOf(`${U}/`)).toBe(-1); // no credentials in the token URL
    expect((await raw(edge, { Range: 'bytes=0-99' })).status).toBe(206);
    expect((await raw(edge, { Range: 'bytes=100-199' })).status).toBe(206);
    expect((await raw(edge, { Range: 'bytes=200-299' })).status).toBe(401); // the token ran out
    const st = await stats();
    expect(st.streams.map((x: { kind: string }) => x.kind)).toEqual(['movie-redirect']);
    expect(st.inFlight.streams).toBe(1); // the redirect stays counted for the lag
    expect(st.byClass.edge).toBe(3);
    const fresh = await raw(u);
    expect(fresh.headers.location).not.toBe(edge); // a fresh redirect, a new token
    expect((await raw(fresh.headers.location!, { Range: 'bytes=0-99' })).status).toBe(206);
  });

  it('tsstall=ms: a live TS stops sending after that long and keeps its socket open', async () => {
    const all = await j<Row[]>(api('action=get_live_streams'));
    const ac = new AbortController();
    const res = await fetch(`${m.url}/x/tsstall=300/live/${U}/${PE}/${all[1]!.stream_id}.ts`, { signal: ac.signal });
    expect(res.status).toBe(200);
    const rd = res.body!.getReader();
    let bytes = 0,
      last = performance.now();
    const read = async (): Promise<void> => {
      for (;;) {
        const { value, done } = await rd.read();
        if (done) return;
        bytes += value!.length;
        last = performance.now();
      }
    };
    void read().catch(() => undefined);
    await new Promise((r) => setTimeout(r, 900));
    const sent = bytes;
    expect(sent).toBeGreaterThan(512 * 1024); // the burst, then 300 ms of pacing
    expect(performance.now() - last).toBeGreaterThan(400); // nothing since the stall
    expect((await stats()).inFlight.streams).toBe(1); // the socket is still open
    await new Promise((r) => setTimeout(r, 300));
    expect(bytes).toBe(sent);
    ac.abort();
    await settle();
    expect((await stats()).inFlight.streams).toBe(0);
  });

  it('live HLS counts one stream per session: playlist reloads and segments keep it open, maxconn applies to new sessions', async () => {
    const all = await j<Row[]>(api('action=get_live_streams'));
    const u = (k: number, x = 'maxconn=1;hlsidle=300') => `${m.url}/x/${x}/live/${U}/${PE}/${all[k]!.stream_id}.m3u8`;
    const a = await fetch(u(1));
    expect(a.status).toBe(200);
    const seg = (await a.text()).split('\n').find((l) => l.endsWith('.ts'))!;
    expect(seg).toMatch(/\/hlsr\/s[0-9a-z]+\/[\w.-]+\.ts$/);
    expect((await stats()).inFlight.streams).toBe(1); // the playlist response ended, the session did not
    // A second session (other channel) while the first is alive → 458; reloading the first is fine.
    const b = await fetch(u(2));
    expect(b.status).toBe(458);
    await b.text();
    const segRes = await fetch(`${m.url}${seg}`);
    expect(segRes.status).toBe(200);
    await segRes.arrayBuffer();
    const again = await fetch(u(1));
    expect(again.status).toBe(200);
    await again.text();
    let s = await stats();
    expect(s.maxStreams).toBe(1);
    expect(s.streamOpens).toBe(1);
    expect(s.stream458).toBe(1);
    // After the idle timeout the session is gone and a new one may open.
    await new Promise((r) => setTimeout(r, 450));
    expect((await stats()).inFlight.streams).toBe(0);
    const c = await fetch(u(2));
    expect(c.status).toBe(200);
    await c.text();
    s = await stats();
    expect(s.streamOpens).toBe(2);
    // Two concurrent sessions without a cap are both counted.
    m.reset();
    const p1 = await fetch(u(3, 'hlsidle=300')),
      p2 = await fetch(u(4, 'hlsidle=300'));
    await p1.text();
    await p2.text();
    s = await stats();
    expect(s.maxStreams).toBe(2);
    expect(s.inFlight.streams).toBe(2);
    m.reset();
    expect((await stats()).inFlight.streams).toBe(0);
  });

  it('rate=429;retry=s (with after=N)', async () => {
    const r = await fetch(api('', 'rate=429;retry=7'));
    expect(r.status).toBe(429);
    expect(r.headers.get('retry-after')).toBe('7');
    m.reset();
    const codes: number[] = [];
    for (let k = 0; k < 3; k++) codes.push((await fetch(api('', 'rate=429;after=2'))).status);
    expect(codes).toEqual([200, 200, 429]);
  });

  it('bulk=512 fails only the bulk list while per-category works; bulk=truncate cuts the JSON', async () => {
    const r = await fetch(api('action=get_vod_streams', 'bulk=512'));
    expect(r.status).toBe(512);
    await r.text();
    const per = await fetch(api('action=get_vod_streams&category_id=1', 'bulk=512'));
    expect(per.status).toBe(200);
    expect(((await per.json()) as unknown[]).length).toBeGreaterThan(0);
    const t = await fetch(api('action=get_live_streams', 'bulk=truncate'));
    expect(t.status).toBe(200);
    const body = await t.text();
    expect(() => JSON.parse(body)).toThrow();
    expect(body.startsWith('[{')).toBe(true);
    expect((await j<unknown[]>(api('action=get_live_streams&category_id=1', 'bulk=truncate'))).length).toBeGreaterThan(
      0,
    );
  });

  it('ignorecat=1 returns the full list for a category request', async () => {
    expect((await j<unknown[]>(api('action=get_live_streams&category_id=1', 'ignorecat=1'))).length).toBe(300);
    expect((await j<unknown[]>(api('action=get_vod_streams&category_id=1', 'ignorecat=1'))).length).toBe(1200);
  });

  it('drip=kbps throttles the body', async () => {
    const t0 = performance.now();
    const body = await (await fetch(api('action=get_live_categories', 'drip=16;enc=none'))).text(); // 2 kB/s
    const ms = performance.now() - t0;
    expect(ms).toBeGreaterThan((body.length / 2000) * 1000 * 0.6);
  });

  it('redirect=cross-host and redirect=http-edge (302 to the http port)', async () => {
    const r = await raw(`${m.url}/x/redirect=cross-host;ttfb=0/live/${U}/${PE}/10003.ts`);
    expect(r.status).toBe(302);
    expect(r.headers.location).toBe(`${m.url2}/x/ttfb%3D0/live/${U}/${PE}/10003.ts`);
    const f = await fetch(api('', 'redirect=cross-host'));
    expect(f.redirected).toBe(true);
    expect(f.url.startsWith(m.url2)).toBe(true);
    expect(((await f.json()) as Auth).user_info.auth).toBe(1);
    const loc: string = await new Promise((ok, ko) =>
      httpsGet(`${m.httpsUrl}/x/redirect=http-edge/live/${U}/${PE}/10003.ts`, { rejectUnauthorized: false }, (res) => {
        res.resume();
        ok(String(res.headers.location));
      }).on('error', ko),
    );
    expect(loc).toBe(`${m.url}/live/${U}/${PE}/10003.ts`);
  });

  it('scale= switches the catalog per request', async () => {
    expect((await j<unknown[]>(api('action=get_live_categories', 'scale=user'))).length).toBe(90);
  });
});

describe('/__stats', () => {
  it('counts API and stream concurrency with parallel fetches', async () => {
    await Promise.all([1, 2, 3, 4].map(() => fetch(api('', 'ttfb=150')).then((r) => r.json())));
    let s = await stats();
    expect(s.maxApiConcurrent).toBe(4);
    m.reset();
    const all = await j<Row[]>(api('action=get_live_streams'));
    const streams = await Promise.all(
      [1, 2, 3].map((k) => openStream(`${m.url}/live/${U}/${PE}/${all[k]!.stream_id}.ts`)),
    );
    await Promise.all([
      fetch(api('', 'ttfb=100')).then((r) => r.json()),
      fetch(api('action=get_live_categories', 'ttfb=100')).then((r) => r.json()),
    ]);
    s = await stats();
    expect(s.maxStreams).toBe(3);
    expect(s.maxStreamsPlusApi).toBe(5);
    expect((await j<Auth>(api())).user_info.active_cons).toBe('3');
    streams.forEach((x) => x.release());
    await settle();
    s = await stats();
    expect(s.inFlight).toEqual({ api: 0, streams: 0 });
    expect(s.requests.every((r) => typeof r.t === 'number' && typeof r.cls === 'string')).toBe(true);
  });

  it('never contains credentials', async () => {
    await fetch(api('action=get_live_streams'));
    await fetch(`${m.url}/get.php?username=${U}&password=${PE}&type=m3u_plus`);
    await fetch(`${m.url}/live/${U}/${PE}/10003.ts`).then((r) => r.body?.cancel());
    await fetch(`${m.url}/live/${U}/wrong-pass/10003.ts`);
    await fetch(`${m.url}/x/redirect=cross-host/xmltv.php?username=${U}&password=${PE}`).then((r) => r.text());
    await settle();
    const s = JSON.stringify(await stats());
    for (const secret of [P, PE, 'p@ss', 'wrong-pass', `"${U}"`, `/${U}/`, 'username', 'password', '00:1A:79'])
      expect(s).not.toContain(secret);
  });
});

describe('user scale', () => {
  it('serves the same ≈12 MB get_vod_streams cold, cached and brotli-encoded', async () => {
    const vod = async (enc: string): Promise<ArrayBuffer> =>
      (await fetch(api('action=get_vod_streams', `scale=user;enc=${enc}`))).arrayBuffer();
    const cold = await vod('none');
    expect(cold.byteLength).toBeGreaterThan(11 * 1048576);
    expect((await vod('none')).byteLength).toBe(cold.byteLength);
    expect((await vod('br')).byteLength).toBe(cold.byteLength);
  }, 30_000);
});

describe('live MPEG-TS clock', () => {
  /** One TS packet starting a video PES with this PTS. */
  const packet = (pts: number): Buffer => {
    const b = Buffer.alloc(188, 0xff);
    b.set([0x47, 0x41, 0x00, 0x10, 0, 0, 1, 0xe0, 0, 0, 0x80, 0x80, 5], 0);
    b[13] = 0x21 | (Math.floor(pts / 2 ** 30) << 1);
    b[14] = (Math.floor(pts / 2 ** 15) & 0x7fff) >> 7;
    b[15] = (((Math.floor(pts / 2 ** 15) & 0x7f) << 1) | 1) & 0xff;
    b[16] = (pts & 0x7fff) >> 7;
    b[17] = (((pts & 0x7f) << 1) | 1) & 0xff;
    return b;
  };
  const ptsOf = (b: Buffer, at = 0): number =>
    ((b[at + 13]! >> 1) & 7) * 2 ** 30 +
    (((b[at + 14]! << 7) | (b[at + 15]! >> 1)) << 15) +
    ((b[at + 16]! << 7) | (b[at + 17]! >> 1));

  it('a looped file runs on: each pass starts where the last one ended', async () => {
    const { shiftTs, tsLength } = await import('../server.ts');
    const file = Buffer.concat([packet(126_000), packet(129_600), packet(133_200)]);
    expect(ptsOf(file, 188)).toBe(129_600);
    const len = tsLength(file);
    expect(len).toBe(10_800);
    const next = shiftTs(file, len);
    expect([0, 188, 376].map((o) => ptsOf(next, o))).toEqual([136_800, 140_400, 144_000]);
    expect(ptsOf(file)).toBe(126_000); // a copy
  });
});
