import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
// @ts-ignore -- plain ESM module without types
import { generate } from '../gen.mjs';
// @ts-ignore -- plain ESM module without types
import { seriesInfo, vodInfo } from '../lib/xtream.mjs';

const golden = JSON.parse(readFileSync(new URL('./golden.json', import.meta.url), 'utf8'));
const text = (fx: any, path: string) => [...fx.files.find((f: any) => f.path === path).chunks()].join('');
const json = (fx: any, path: string) => JSON.parse(text(fx, path));

describe('determinism', () => {
  it('small seed 1 matches the committed sha256 golden and is stable across runs', () => {
    const a = generate({ seed: 1, scale: 'small' }).digest();
    const b = generate({ seed: 1, scale: 'small' }).digest();
    expect(a).toBe(b);
    expect(a).toBe(golden['small-seed-1']);
  });
  it('a different seed gives a different catalog', () => {
    expect(generate({ seed: 2, scale: 'small' }).digest()).not.toBe(golden['small-seed-1']);
  });
});

describe('user scale', () => {
  const fx = generate({ seed: 1, scale: 'user' });
  const live = json(fx, 'player_api/get_live_streams.json');
  const vod = json(fx, 'player_api/get_vod_streams.json');
  const series = json(fx, 'player_api/get_series.json');

  it('counts match the unit spec', () => {
    expect(live.length).toBe(9086);
    expect(json(fx, 'player_api/get_live_categories.json').length).toBe(90);
    expect(live.filter((r: any) => /^(-{3}|⭐|#{5}|={6})/.test(r.name)).length).toBe(161);
    expect(live.filter((r: any) => r.category_id === null).length).toBe(24);
    expect(vod.length).toBe(30809);
    expect(new Set(vod.map((r: any) => r.stream_id)).size).toBe(24985);
    expect(series.length).toBe(7463);
    const x = fx.counts().xmltv;
    expect(x.channels).toBe(4448);
    expect(x.withProg).toBe(435);
    expect(Math.abs(x.programmes - 35700) / 35700).toBeLessThan(0.05);
    const epg = new Set(live.filter((r: any) => r.epg_channel_id).map((r: any) => r.epg_channel_id));
    expect(live.filter((r: any) => r.epg_channel_id).length).toBe(2019);
    expect(epg.size).toBe(992);
  });

  it('generation of the whole user scale to disk stays under 10 s', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'iptv-user-'));
    try {
      const t0 = performance.now();
      const r = await fx.write(dir);
      const ms = performance.now() - t0;
      console.log(
        `[report] user scale: ${r.files} files, ${(r.bytes / 1048576).toFixed(1)} MB in ${Math.round(ms)} ms`,
      );
      expect(ms).toBeLessThan(10_000);
      const xml = gunzipSync(readFileSync(join(dir, 'xmltv/xmltv.xml.gz'))).toString('utf8');
      expect(xml).toBe(text(fx, 'xmltv/xmltv.xml'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

  it('live patterns: prefixes, feeds, quality, +1, flags, mixes', () => {
    const names = live.map((r: any) => r.name);
    const share = (re: RegExp) => names.filter((n: string) => re.test(n)).length / names.length;
    expect(share(/^(US|USA|CA|IT|SWISS|AL|EX YU): /i)).toBeGreaterThan(0.18);
    expect(share(/^\[(DVS|STEL|KALI|NOVA|DAB)\] /i)).toBeGreaterThan(0.03);
    expect(share(/ (HD|FHD)( |$)/i)).toBeGreaterThan(0.2);
    expect(share(/ \+[123]( |$)/)).toBeGreaterThan(0.01);
    expect(names.some((n: string) => / HEVC| 4K| RAW/i.test(n))).toBe(true);
    expect(
      json(fx, 'player_api/get_live_categories.json').every((c: any) =>
        /^\p{Extended_Pictographic}|^[\u{1F1E6}-\u{1F1FF}]/u.test(c.category_name),
      ),
    ).toBe(true);
    expect(new Set(live.map((r: any) => typeof r.tv_archive_duration))).toEqual(new Set(['number', 'string']));
    expect(new Set(live.map((r: any) => typeof r.is_adult))).toEqual(new Set(['number', 'string']));
    expect(live.filter((r: any) => r.tv_archive === 1).length).toBe(76);
    expect(live.some((r: any) => r.stream_type === 'radio_streams')).toBe(true);
  });

  it('vod patterns: years, version tags, tmdb fill, duplicates, mis-tags, junk ext', () => {
    const uniq = new Map<number, any>();
    for (const r of vod) uniq.set(r.stream_id, r);
    const rows = [...uniq.values()];
    expect(rows.filter((r) => /\(\d{4}\)/.test(r.name)).length / rows.length).toBeGreaterThan(0.55);
    expect(rows.some((r) => / FHD$/.test(r.name.trim()))).toBe(true);
    expect(rows.some((r) => / 4K$/.test(r.name.trim()))).toBe(true);
    expect(rows.some((r) => / SUB ITA$/.test(r.name.trim()))).toBe(true);
    const tagged = rows.filter((r) => r.tmdb !== '' && r.tmdb !== '0');
    expect(tagged.length / rows.length).toBeGreaterThan(0.8);
    expect(tagged.length / rows.length).toBeLessThan(0.9);
    expect(new Set(tagged.map((r) => String(r.tmdb))).size).toBeLessThan(tagged.length); // version duplicates
    expect(new Set(vod.map((r: any) => typeof r.tmdb))).toEqual(new Set(['string', 'number']));
    expect(rows.some((r) => r.container_extension === 'jpg')).toBe(true);
    expect(rows.filter((r) => r.container_extension === 'mkv').length / rows.length).toBeGreaterThan(0.25);
    // copies of one stream differ only in num/category_id
    const byId = new Map<number, any[]>();
    for (const r of vod) byId.set(r.stream_id, [...(byId.get(r.stream_id) ?? []), r]);
    const dup = [...byId.values()].find((g) => g.length > 1)!;
    expect(dup[0].category_id).not.toBe(dup[1].category_id);
    expect({ ...dup[0], num: 0, category_id: 0 }).toEqual({ ...dup[1], num: 0, category_id: 0 });
    // mis-tagged: a tmdb id shared by streams whose base titles differ
    const cat = fx.catalog;
    expect(Array.from(cat.vod.tm as Uint8Array).filter((t) => t === 2).length).toBeGreaterThan(100);
  });

  it('detail endpoints: empty seasons[], attached-pic, 2 and 1,700 episodes, junk episode ext, no-tmdb event', () => {
    const s2 = json(fx, 'player_api/get_series_info/1.json');
    const s1700 = json(fx, 'player_api/get_series_info/2.json');
    expect(Object.values(s2.episodes).flat().length).toBe(2);
    expect(Object.values(s1700.episodes).flat().length).toBe(1700);
    expect(s1700.seasons).toEqual([]);
    expect(json(fx, 'player_api/get_series_info/4.json').seasons.length).toBeGreaterThan(0);
    const pic = json(fx, 'player_api/get_series_info/6.json');
    expect((Object.values(pic.episodes)[0] as any[])[0].info.video).toMatchObject({
      codec_name: 'png',
      disposition: { attached_pic: 1 },
    });
    const junk = Object.values(json(fx, 'player_api/get_series_info/3.json').episodes)
      .flat()
      .map((e: any) => e.container_extension);
    expect(junk).toContain('null]');
    expect(junk).toContain('p44');
    const infos = fx.samples.vod.map((id: number) => json(fx, `player_api/get_vod_info/${id}.json`));
    expect(infos.some((i: any) => i.info.name === '' && i.info.duration_secs > 0)).toBe(true);
    expect(infos.every((i: any) => typeof i.movie_data.category_id === 'string')).toBe(true);
  });

  it('EPG endpoints: base64 short EPG with local strings + epochs, fillers, 7-day data table', () => {
    const [withProg, noEpg, arch] = fx.samples.epg;
    const a = json(fx, `player_api/get_short_epg/${withProg}.json`).epg_listings;
    expect(a.length).toBe(4);
    expect(Buffer.from(a[0].title, 'base64').toString('utf8').length).toBeGreaterThan(0);
    expect(a[0].start).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    // local string = Europe/Rome (+1 h in November), epoch = UTC
    const utc = new Date(Number(a[0].start_timestamp) * 1000 + 3600_000).toISOString().replace('T', ' ').slice(0, 19);
    expect(a[0].start).toBe(utc);
    const f = json(fx, `player_api/get_short_epg/${noEpg}.json`).epg_listings;
    expect(Buffer.from(f[0].title, 'base64').toString()).toBe('EPG non disponibile');
    const t = json(fx, `player_api/get_simple_data_table/${arch}.json`).epg_listings;
    const span = (Number(t[t.length - 1].stop_timestamp) - Number(t[0].start_timestamp)) / 86400;
    expect(span).toBeGreaterThan(7.5);
    expect(t.some((p: any) => p.has_archive === 1)).toBe(true);
    expect(t.filter((p: any) => p.now_playing === 1).length).toBe(1);
  });

  it('bare player_api: statuses, outputs normal/empty/lying, timezone, server time pair', () => {
    const a = json(fx, 'player_api/auth.json');
    expect(a.user_info).toMatchObject({
      auth: 1,
      status: 'Active',
      max_connections: '3',
      allowed_output_formats: ['m3u8', 'ts'],
    });
    expect(a.server_info).toMatchObject({ timezone: 'Europe/Rome' });
    expect(typeof a.server_info.timestamp_now).toBe('number');
    expect(a.server_info.time_now).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(json(fx, 'player_api/auth-expired.json').user_info.status).toBe('Expired');
    expect(json(fx, 'player_api/auth-banned.json').user_info.status).toBe('Banned');
    expect(json(fx, 'player_api/auth-0.json')).toEqual({ user_info: { auth: 0 } });
    expect(json(fx, 'player_api/auth-outputs-empty.json').user_info.allowed_output_formats).toEqual([]);
    expect(json(fx, 'player_api/auth-outputs-lying.json').user_info.allowed_output_formats).toEqual(['m3u8']);
  });

  it('m3u_plus: same catalog, Xtream shapes, short form, attribute zoo, BOM+CRLF', () => {
    const m = text(fx, 'get.php/m3u_plus.m3u');
    expect(m.startsWith('#EXTM3U\n')).toBe(true);
    expect(m).toMatch(/\nhttp:\/\/localhost:4100\/u1\/p%40ss%2F1\/\d+\n/);
    expect(m).toMatch(/\/live\/u1\/p%40ss%2F1\/\d+\.ts\n/);
    expect(m).toMatch(/\/movie\/u1\/p%40ss%2F1\/\d+\.(mp4|mkv)\n/);
    expect(m).toMatch(/,.+ S\d\d E\d\d\n.*\/series\/u1\/p%40ss%2F1\/\d+\./);
    for (const tok of [
      'tvg-shift=',
      'tvg-rec=',
      'timeshift=',
      'tvg-chno=',
      'catchup="xc"',
      'catchup-days=',
      'catchup-source=',
      '#EXTVLCOPT:',
      '#KODIPROP:',
      '|User-Agent=',
      'udp://',
      'rtmp://',
    ])
      expect(m).toContain(tok);
    expect((m.match(/#EXTINF/g) ?? []).length).toBe(fx.counts().m3u.entries);
    const ids = new Set(live.map((r: any) => String(r.stream_id)));
    const shortIds = [...m.matchAll(/\/u1\/p%40ss%2F1\/(\d+)\n/g)].map((x) => x[1]);
    expect(shortIds.every((id) => ids.has(id))).toBe(true);
    const b = text(fx, 'get.php/m3u_plus-bom-crlf.m3u');
    expect(b.charCodeAt(0)).toBe(0xfeff);
    expect(b).toContain('\r\n');
    expect(b.split('\r\n')[0]).toContain('url-tvg=');
  });

  it('xmltv: +0100 offsets, duplicates, overlaps, fillers, entities, CDATA, DST week', () => {
    const x = text(fx, 'xmltv/xmltv.xml');
    expect(x).toMatch(/start="\d{14} \+0100"/);
    expect(x).not.toMatch(/\+0200/);
    expect(x).toContain('EPG non disponibile');
    expect(x).toContain('&amp;');
    expect(x).toContain('&#232;');
    expect(x).toContain('<![CDATA[');
    expect(fx.counts().xmltv.exactDuplicates).toBeGreaterThan(1000);
    const blocks = x
      .split('<programme ')
      .slice(1)
      .map((p) => p.slice(0, p.indexOf('</programme>')));
    expect(blocks.length - new Set(blocks).size).toBeGreaterThan(1000);
    const dst = text(fx, 'xmltv/xmltv-dst-oct.xml');
    expect(dst).toContain('+0200');
    expect(dst).toContain('+0100');
    expect(text(fx, 'xmltv/xmltv-dst-mar.xml')).toMatch(/20270328\d{6} \+0200/);
  });

  it('stalker: handshake, profile 0/1/2, 14-item pages, ffmpeg prefix, play_token, both series shapes, auth failed', () => {
    expect(json(fx, 'stalker/handshake.json').js.token).toMatch(/^[A-Z0-9]{32}$/);
    expect([0, 1, 2].map((s) => json(fx, `stalker/get_profile-${s}.json`).js.status)).toEqual([0, 1, 2]);
    const p1 = json(fx, 'stalker/itv-get_ordered_list-p1.json').js;
    expect(p1.max_page_items).toBe(14);
    expect(p1.data.length).toBe(14);
    expect(p1.data.every((c: any) => c.cmd.startsWith('ffmpeg '))).toBe(true);
    expect(p1.data.some((c: any) => /play\/live\.php\?mac=.*play_token=/.test(c.cmd))).toBe(true);
    expect(json(fx, 'stalker/itv-create_link-ch.json').js.cmd).toMatch(
      /^ffmpeg http:\/\/.+\/live\/stbuser\/stbpass\/\d+\.ts\?play_token=/,
    );
    expect(
      json(fx, 'stalker/vod-series-shape-a.json').js.data.every(
        (m: any) => m.is_series === 1 && Array.isArray(m.series),
      ),
    ).toBe(true);
    expect(json(fx, 'stalker/series-shape-b-seasons.json').js.data[0]).toMatchObject({ is_season: 1 });
    expect(json(fx, 'stalker/series-shape-b-episodes.json').js.data[0]).toMatchObject({ is_episode: 1 });
    expect(text(fx, 'stalker/auth-failed.txt')).toBe('Authorization failed.');
  });

  it('inputs: stalker get.php conjunction and a normal get.php with a stray mac=', () => {
    const inputs = json(fx, 'inputs.json');
    const st = new URL(inputs.find((i: any) => i.kind === 'stalker-get-export').url);
    expect(st.pathname).toBe('/get.php');
    expect(st.searchParams.get('password')!.startsWith('live.php?')).toBe(true);
    expect(st.searchParams.get('stream')).toBeTruthy();
    expect(st.searchParams.get('extension')).toBe('ts');
    expect(st.searchParams.get('type')).toBe('m3u_plus');
    const stray = new URL(inputs.find((i: any) => i.kind === 'xtream-get-stray-mac').url);
    expect(stray.searchParams.get('mac')).toBeTruthy();
    expect(stray.searchParams.get('password')).toBe('p@ss/1');
  });

  it('adult source: is_adult=1 rows and keyword categories', () => {
    const cats = json(fx, 'player_api/adult/get_live_categories.json');
    expect(cats.some((c: any) => /XXX|Adult|18\+/.test(c.category_name))).toBe(true);
    const rows = json(fx, 'player_api/adult/get_live_streams.json');
    expect(rows.some((r: any) => r.is_adult === 1)).toBe(true);
    expect(json(fx, 'player_api/adult/get_vod_streams.json').some((r: any) => r.is_adult === 1)).toBe(true);
    expect(live.every((r: any) => Number(r.is_adult) === 0)).toBe(true);
  });

  it('TMDB and Cinemeta JSON for a subset of ids', () => {
    const w = fx.samples.works[0];
    const m = json(fx, `meta/tmdb/movie/${fx.catalog.tmdbOfWork(w)}.json`);
    expect(m).toMatchObject({
      id: fx.catalog.tmdbOfWork(w),
      credits: { cast: expect.any(Array) },
      external_ids: { imdb_id: expect.stringMatching(/^tt\d{7}$/) },
    });
    expect(json(fx, 'meta/tmdb/search-movie.json').results.length).toBeGreaterThan(0);
    expect(
      fx.tmdb('movie/' + fx.catalog.tmdbOfWork(9), { get: (k: string) => (k === 'api_key' ? 'tmdb-test-key' : null) })
        .status,
    ).toBe(404);
    const c = json(fx, 'meta/cinemeta/movie/tt1000000.json').meta;
    expect(c).toMatchObject({ imdb_id: 'tt1000000', moviedb_id: fx.catalog.tmdbOfWork(0) });
  });
});

describe('details', () => {
  it('every word of a title, genre or episode exists (no "undefined")', () => {
    const fx = generate({ seed: 1, scale: 'small' });
    const bad: string[] = [];
    const check = (what: string, info: unknown): void => {
      if (/undefined/.test(JSON.stringify(info))) bad.push(what);
    };
    for (const v of json(fx, 'player_api/get_vod_streams.json'))
      check(`vod ${v.stream_id}`, vodInfo(fx.catalog, v.stream_id));
    for (const s of json(fx, 'player_api/get_series.json'))
      check(`series ${s.series_id}`, seriesInfo(fx.catalog, s.series_id));
    expect(bad).toEqual([]);
  });
});

describe('huge scale', () => {
  it('ids ≥ 2^31 and > 65k epg ids', () => {
    const fx = generate({ seed: 1, scale: 'huge' });
    const c = fx.counts();
    expect(c.live.epgIds).toBeGreaterThan(65534);
    expect(fx.catalog.ids.liveId(fx.catalog.S.live - 1)).toBeGreaterThanOrEqual(2 ** 31);
    expect(fx.catalog.ids.liveIndex(fx.catalog.ids.liveId(fx.catalog.S.live - 1))).toBe(fx.catalog.S.live - 1);
    expect(c.m3u.episodeShare).toBeGreaterThan(0.8);
    expect(Math.abs(c.m3u.entries - 273_000) / 273_000).toBeLessThan(0.1);
  });

  it('streams 10 MB of every huge list without retaining memory (RSS report)', () => {
    const fx = generate({ seed: 1, scale: 'huge' });
    (globalThis as any).gc?.();
    const rss0 = process.memoryUsage().rss,
      heap0 = process.memoryUsage().heapUsed;
    const report: string[] = [];
    for (const path of [
      'get.php/m3u_plus.m3u',
      'xmltv/xmltv.xml',
      'player_api/get_live_streams.json',
      'player_api/get_vod_streams.json',
    ]) {
      let n = 0;
      const t0 = performance.now();
      for (const c of fx.files.find((f: any) => f.path === path).chunks()) {
        n += c.length;
        if (n >= 10 * 1048576) break;
      }
      expect(n).toBeGreaterThanOrEqual(10 * 1048576);
      report.push(`${path} 10 MB in ${Math.round(performance.now() - t0)} ms`);
    }
    const rss = (process.memoryUsage().rss - rss0) / 1048576,
      heap = (process.memoryUsage().heapUsed - heap0) / 1048576;
    console.log(
      `[report] huge streaming: ${report.join('; ')}; RSS delta ${rss.toFixed(1)} MB, heap delta ${heap.toFixed(1)} MB`,
    );
    expect(heap).toBeLessThan(64);
  }, 60_000);
});
