// Pure parts: URL credentials, ids, title matching, M3U and XMLTV parsing, the stored guide.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { platform } from '@monktv/platform';
import { gzipSync } from 'fflate';
// @ts-ignore -- Node module; this package has no Node types
import { readFileSync, readdirSync } from 'node:fs';
import { guideStatus, rowByKey, titleFields } from '../src/core/library';
import type { GuideChannels, ListKind, LiveRow, MovieRow, SeriesRow } from '../src/core/library';
import { cleanTitle, matchRule, wanted } from '../src/core/match';
import {
  brand,
  normalizeInputUrl,
  parseXtreamPath,
  ridOf,
  seal,
  SealTable,
  stripCredentials,
  unseal,
} from '../src/core/url';
import { serverClock, timeshiftStart } from '../src/core/util';
import { createParser, scanLine } from '../src/m3u/parse';
import { detectJellyfin } from '../src/jellyfin/detect';
import { detectM3u } from '../src/m3u/detect';
import { detectStremio } from '../src/stremio/detect';
import { detectXtream } from '../src/xtream/detect';
import { PagedGuide, TextPages } from '../src/xmltv/guide';
import type { GuideData, TextPage } from '../src/xmltv/guide';
import { listSource } from '../src/core/library';
import { allChannels, kvGetRows } from './helpers';
import { forget, kvSet, kvSetRows, memoRecent, state } from '../src/core/store';
import { addSource, removeSource } from '../src/index';
import { dedupe, ingestGuide, parseXmltv, parseXmltvTime, Progs } from '../src/xmltv/index';
import { bounded, get, getJsonItems, jsonItems, spacing } from '../src/core/http';
import type { Body } from '../src/core/http';
import { PE, U, P, kvWrites, startIptvMock, type Mock } from './helpers';

const signal = (): AbortSignal => new AbortController().signal;
interface Lists {
  live: LiveRow[];
  movies: MovieRow[];
  series: SeriesRow[];
  epg: string[];
}
/** A kind's lists() that hands over copies of these lists (save empties what it gets). */
const handing =
  (get: () => Lists): ListKind['lists'] =>
  async (_s, _p, save) => {
    const l = get();
    await save('live', l.live.slice());
    await save('movies', l.movies.slice());
    await save('series', l.series.slice());
    return { urls: l.epg, from: 'playlist', own: l.epg.length > 0 };
  };
const CORPUS = new URL('../../../fixtures/iptv/corpus/', import.meta.url).pathname;
const read = (p: string): Uint8Array => new Uint8Array(readFileSync(CORPUS + p));
const bodyOf = (bytes: Uint8Array, size = 7): Body => {
  let off = 0;
  return {
    read: async () => (off < bytes.length ? bytes.subarray(off, (off += size)) : undefined),
    cancel: () => undefined,
  };
};
const never = new AbortController().signal;

describe('url', () => {
  it('normalizes what users paste and keeps scheme and port', () => {
    expect(normalizeInputUrl(' xtream://host.example:8080/ ')).toBe('http://host.example:8080/');
    expect(normalizeInputUrl('https:/host.example/get.php?username=a&amp;password=b')).toBe(
      'https://host.example/get.php?username=a&password=b',
    );
    expect(normalizeInputUrl('aHR0cDovL2hvc3QuZXhhbXBsZTo4MC9saXN0Lm0zdQ==')).toBe('http://host.example:80/list.m3u');
    expect(normalizeInputUrl('host.example:25461')).toBe('http://host.example:25461');
  });

  it('parses Xtream stream paths, short form included', () => {
    expect(parseXtreamPath('http://h:8080/sub/live/u%40x/p%2F1/123.ts')).toMatchObject({
      kind: 'live',
      base: 'http://h:8080/sub',
      user: 'u@x',
      pass: 'p/1',
      id: 123,
      ext: 'ts',
    });
    expect(parseXtreamPath('http://h/u1/p1/10003')).toMatchObject({
      base: 'http://h',
      user: 'u1',
      pass: 'p1',
      id: 10003,
    });
    expect(parseXtreamPath('http://h/timeshift/u/p/10/123.ts')).toBeNull();
  });

  it('strips and seals credentials', () => {
    expect(stripCredentials('http://h/live/u1/p1/5.ts?token=abc&x=1')).toBe('http://h/live/{u}/{p}/5.ts?x=1');
    const table = new SealTable();
    const urls = ['http://a:b@h/live/u1/s3cret/5.ts', 'http://h/x.m3u8?token=t0k3n&q=1#f', 'http://h/plain.ts?'];
    const sealed = urls.map((u) => seal(u, table));
    for (const s of sealed) expect(s).not.toMatch(/s3cret|t0k3n|a:b/);
    expect(sealed.map((s) => unseal(s, table.values))).toEqual(urls);
  });

  it('frees the credentials only the old lists used, and never moves the others', () => {
    const link = (token: string) => `http://h/x.ts?token=${token}`;
    const table = new SealTable();
    table.begin();
    const [, b] = ['a1', 'b1', 'c1'].map((t) => seal(link(t), table));
    expect(table.prune()).toBe(false);
    table.begin();
    seal(link('b1'), table);
    seal(link('d1'), table);
    expect(table.prune()).toBe(true);
    const stored = new SealTable(JSON.parse(JSON.stringify(table.values)) as string[]);
    expect(unseal(b!, stored.values)).toBe(link('b1'));
    stored.begin();
    const more = ['e1', 'f1'].map((t) => seal(link(t), stored));
    expect(more.map((s) => unseal(s, stored.values))).toEqual(['e1', 'f1'].map(link));
    expect(stored.values.slice().sort()).toEqual(['b1', 'd1', 'e1', 'f1']);
  });

  it("names a host by its owner's registered name, never by the host itself", () => {
    const table: Array<[string, string | undefined]> = [
      ['http://res.example.co.uk', 'Example'],
      ['http://res.example.co.ro', 'Example'],
      ['http://tv.provider.com.br', 'Provider'],
      ['http://line.my-tv.com', 'My tv'],
      ['http://my_tv.net:8080', 'My tv'],
      ['http://Panel.Example.IT', 'Example'],
      ['http://192.168.1.20', undefined],
      ['http://[2001:db8::1]:80', undefined],
      ['http://2001:db8::1/', undefined],
      ['http://localhost', undefined],
      ['http://localhost:4100', undefined],
      ['http://123.tv', undefined],
      ['http://x.com', undefined],
      ['http://nas', undefined],
      ['not a link', undefined],
    ];
    for (const [url, name] of table) expect(brand(url), url).toBe(name);
  });

  it('gives ids that survive the Xtream → M3U fallback', () => {
    expect(ridOf('http://h/u/p/10003', 'x.it')).toEqual({ rid: '10003', tvg: false });
    expect(ridOf('http://h/a.m3u8', 'x.it')).toEqual({ rid: 'x.it', tvg: true });
    expect(ridOf('http://h/a.m3u8?token=1', undefined)).toEqual(ridOf('http://h/a.m3u8?token=2', undefined));
  });
});

describe('adding', () => {
  it('text that is no link is refused before any request; a bare server name with a port is tried', async () => {
    const fetch0 = platform.fetch;
    let fetches = 0;
    (platform as { fetch: typeof fetch }).fetch = (...a: Parameters<typeof fetch>) => {
      fetches++;
      return fetch0(...a);
    };
    try {
      for (const url of ['not a link', 'hello', 'http://bad_host/x.m3u', 'http://exa mple.com/get.php'])
        await expect(addSource({ url }, signal()), url).rejects.toMatchObject({ reason: 'not-a-source' });
      expect(fetches).toBe(0);
      // A panel or a server on the home network: asked for its login, not refused.
      expect(await addSource({ url: 'nas:8096' }, signal())).toMatchObject({ needs: expect.arrayContaining(['user']) });
      expect(await addSource({ url: 'http://localhost' }, signal())).toMatchObject({ needs: expect.any(Array) });
      expect(await addSource({ url: 'http://[::1]:8080' }, signal())).toMatchObject({ needs: expect.any(Array) });
      expect(fetches).toBe(0);
    } finally {
      (platform as { fetch: typeof fetch }).fetch = fetch0;
    }
  });
});

describe('a chosen kind', () => {
  let m: Mock;
  beforeAll(async () => {
    m = await startIptvMock();
  });
  afterAll(() => m.close());
  /** The URLs asked while `run` runs. */
  const asked = async (run: () => Promise<unknown>): Promise<string[]> => {
    const fetch0 = platform.fetch;
    const urls: string[] = [];
    (platform as { fetch: typeof fetch }).fetch = (...a: Parameters<typeof fetch>) => {
      urls.push(String(a[0]));
      return fetch0(...a);
    };
    try {
      await run().catch(() => undefined);
    } finally {
      (platform as { fetch: typeof fetch }).fetch = fetch0;
    }
    return urls;
  };
  const jellyfin = (urls: string[]): string[] => urls.filter((u) => /\/System\/Info/.test(u));

  it('Xtream with a server and a login tries only Xtream (a guess would ask Jellyfin first)', async () => {
    const input = { url: m.url, user: U, pass: P };
    expect(jellyfin(await asked(() => addSource(input, signal())))).not.toEqual([]);
    let kind = '';
    const urls = await asked(async () => {
      const r = await addSource({ ...input, kind: 'xtream' }, signal());
      kind = 'entry' in r ? r.entry.kind : '';
    });
    expect(kind).toBe('xtream');
    expect(jellyfin(urls)).toEqual([]);
  });

  it("a playlist that is a panel's own link becomes that panel; a stream link is refused before any request", async () => {
    const link = `${m.url}/get.php?username=${U}&password=${PE}&type=m3u_plus`;
    expect(await addSource({ url: link, kind: 'm3u', playlist: true }, signal())).toMatchObject({
      entry: { kind: 'xtream' },
    });
    const stream = `${m.url}/live/${U}/${PE}/10001.ts`;
    let reason = '';
    const urls = await asked(() =>
      addSource({ url: stream, kind: 'm3u', playlist: true }, signal()).catch((e: { reason: string }) => {
        reason = e.reason;
      }),
    );
    expect(reason).toBe('not-a-source');
    expect(urls).toEqual([]);
  });

  it("a Stremio add-on's base link asks for its manifest; a manifest is no Jellyfin server", async () => {
    expect(detectStremio({ url: '', kind: 'stremio' }, 'stremio://addon.example/c0nf/?x=1#f')).toEqual([
      { kind: 'stremio', score: 100, data: { url: 'https://addon.example/c0nf/manifest.json?x=1' } },
    ]);
    expect(detectStremio({ url: '' }, 'https://addon.example/c0nf/')).toEqual([]);
    const urls = await asked(() => addSource({ url: `${m.url}/addon/`, kind: 'stremio' }, signal()));
    expect(urls).toEqual([`${m.url}/addon/manifest.json`]);
    let reason = '';
    const none = await asked(() =>
      addSource({ url: `${m.url}/addon/manifest.json`, user: 'u', kind: 'jellyfin' }, signal()).catch(
        (e: { reason: string }) => {
          reason = e.reason;
        },
      ),
    );
    expect(reason).toBe('not-a-source');
    expect(none).toEqual([]);
  });
});

describe('detect', () => {
  const both = (url: string, extra = {}) => {
    const input = { url, ...extra };
    const n = normalizeInputUrl(url);
    return detectXtream(input, n)
      .concat(detectM3u(input, n))
      .sort((a, b) => b.score - a.score);
  };

  it('a get.php link is Xtream with the playlist as fallback, then M3U', () => {
    const c = both('http://h:8080/get.php?username=u&password=p&type=m3u_plus');
    expect(c.map((x) => x.kind)).toEqual(['xtream', 'm3u']);
    expect(c[0]!.data).toMatchObject({
      base: 'http://h:8080',
      user: 'u',
      pass: 'p',
      m3u: 'http://h:8080/get.php?username=u&password=p&type=m3u_plus',
    });
  });

  it('a pasted stream link is Xtream only (never fetched as a playlist)', () => {
    expect(both('http://h/live/u/p/1.ts').map((x) => x.kind)).toEqual(['xtream']);
    expect(both('http://h/u/p/1').map((x) => x.kind)).toEqual(['xtream']);
    expect(both('http://h/video/film.mp4')).toEqual([]);
    const ts = both(
      'http://h:8080/streaming/timeshift.php?username=u&password=p&stream=1&start=2026-01-01:10-00&duration=30',
    );
    expect(ts.map((x) => [x.kind, x.data.base])).toEqual([['xtream', 'http://h:8080']]);
    for (const u of [
      'http://h/media/hls/index.m3u8',
      'http://h/a/master.m3u8',
      'http://h/live/news/playlist.m3u8',
      'http://h/hlsr/x',
      'http://h/ch/123.m3u8',
    ]) {
      expect(
        both(u).filter((x) => x.kind === 'm3u'),
        u,
      ).toEqual([]);
      expect(detectJellyfin({ url: u, user: 'u' }, u), u).toEqual([]);
    }
  });

  it('a bare panel address asks for the login; with it, it is Xtream', () => {
    expect(both('http://h:8080')[0]!.needs).toEqual(['user', 'pass']);
    expect(both('http://h:8080', { user: 'u', pass: 'p' })[0]).toMatchObject({
      kind: 'xtream',
      data: { base: 'http://h:8080' },
    });
    expect(both('http://h/list.m3u8')[0]!.kind).toBe('m3u');
  });
});

describe('match', () => {
  it('cleans provider names', () => {
    expect(cleanTitle('|IT| The Matrix (1999) [4K] HEVC')).toMatchObject({
      title: 'the matrix',
      year: 1999,
      lang: 'IT',
    });
    expect(cleanTitle('DE: Amélie FHD').title).toBe('amelie');
  });

  it('is sure only with an id, or an exact title and year', () => {
    const w = wanted({ type: 'movie', tmdb: 603, titles: ['The Matrix', 'Matrix'], year: 1999 });
    expect(matchRule(w, { tmdb: 603, title: 'the matrix', year: 1999 })).toBe('sure');
    expect(matchRule(w, { tmdb: 0, title: 'matrix', year: 1999 })).toBe('sure');
    expect(matchRule(w, { tmdb: 0, title: 'matrix', year: 2000 })).toBe('possible');
    expect(matchRule(w, { tmdb: 0, title: 'matrix', year: 2003 })).toBeUndefined();
    expect(matchRule(w, { tmdb: 604, title: 'the matrix', year: 1999 })).toBe('possible');
    expect(
      matchRule(wanted({ type: 'movie', titles: ['Rocky 2'] }), { tmdb: 0, title: 'rocky 3', year: 0 }),
    ).toBeUndefined();
    expect(wanted({ type: 'movie', titles: ['Рокки 2'] }).titles.size).toBe(0);
  });

  // Rows shaped like a real Italian panel's get_vod_streams (no `year` key; the year only in the name; tmdb a string,
  // '' or an int), against the queries the title page builds with TMDB it-IT or Cinemeta (English titles only).
  describe('an Italian panel', () => {
    const rule = (q: Parameters<typeof wanted>[0], name: string, tmdb?: string | number) => {
      const f = titleFields(name, undefined, Number(tmdb) || undefined);
      return matchRule(wanted(q), { tmdb: f.tmdb || 0, title: f.title, year: f.year || 0 });
    };
    const f4 = { type: 'movie' as const, tmdb: 617126, year: 2025 };

    it('the same id and the same year are sure, whatever the title', () => {
      const it = { ...f4, titles: ['I Fantastici 4 - Gli inizi', 'The Fantastic 4: First Steps'] };
      expect(rule(it, 'I Fantastici Quattro - Gli inizi (2025) FHD', '617126')).toBe('sure');
      expect(rule(it, 'I Fantastici Quattro - Gli inizi (2026) FHD', '617126')).toBe('possible');
      expect(rule(it, 'I Fantastici Quattro - Gli inizi', '617126')).toBe('possible');
      expect(rule(it, 'I Fantastici Quattro - Gli inizi (2025) FHD', '999')).toBeUndefined();
      // Cinemeta: English titles only, the id from moviedb_id.
      const cm = { ...f4, titles: ['The Fantastic 4: First Steps'] };
      expect(rule(cm, 'I Fantastici Quattro - Gli inizi (2025) FHD', 617126)).toBe('sure');
      expect(
        rule(
          { type: 'movie', tmdb: 128, titles: ['Princess Mononoke'], year: 1997 },
          'Principessa Mononoke (1997)',
          '128',
        ),
      ).toBe('sure');
      expect(
        rule(
          { type: 'movie', tmdb: 597, titles: ['Titanic'], year: 1997 },
          'Titanic - Extended Edition (1997) FHD',
          597,
        ),
      ).toBe('sure');
    });

    it('stays possible without the year, and without any id', () => {
      expect(rule({ type: 'movie', tmdb: 8587, titles: ['The Lion King'], year: 1994 }, 'Il Re Leone - ', '8587')).toBe(
        'possible',
      );
      expect(rule({ type: 'movie', tmdb: 807, titles: ['Seven', 'Se7en'], year: 1995 }, 'Seven', '')).toBe('possible');
      // A duplicate TMDB id a year off: an accepted miss.
      expect(
        rule({ type: 'series', tmdb: 2490, titles: ['The IT Crowd'], year: 2006 }, 'The IT Crowd (2007)', '43207'),
      ).toBeUndefined();
    });

    it('reads a year after a final dash', () => {
      expect(cleanTitle('Verity - 2026')).toMatchObject({ title: 'verity', year: 2026 });
      expect(cleanTitle('Verity - 2026 FHD')).toMatchObject({ title: 'verity', year: 2026 });
      expect(cleanTitle('Hunger Games - ')).toMatchObject({ title: 'hunger games' });
      expect(cleanTitle('Hunger Games - ').year).toBeUndefined();
      expect(cleanTitle('Blade Runner 2049 (2017)')).toMatchObject({ title: 'blade runner 2049', year: 2017 });
      expect(cleanTitle('Space Odyssey - 2999').year).toBeUndefined();
      expect(rule({ type: 'movie', tmdb: 1, titles: ['Verity'], year: 2026 }, 'Verity - 2026', '')).toBe('sure');
    });
  });
});

describe('server clock', () => {
  it('renders catch-up starts in the server zone, else its fixed offset', () => {
    const t = Date.UTC(2026, 10, 28, 12, 30) / 1000;
    expect(timeshiftStart(t, { tz: 'Europe/Rome', offsetMin: 0, skewMs: 0 })).toBe('2026-11-28:13-30');
    expect(timeshiftStart(t, { tz: 'Not/AZone', offsetMin: 120, skewMs: 0 })).toBe('2026-11-28:14-30');
    expect(serverClock('2026-11-28 13:30:05', t + 5, 'Europe/Rome', t * 1000)).toEqual({
      tz: 'Europe/Rome',
      offsetMin: 60,
      skewMs: 5000,
    });
  });
});

describe('m3u parser', () => {
  const parse = (text: string, base = 'http://localhost:4100/lists/x.m3u') => {
    const table = new SealTable();
    const p = createParser(base, table);
    // Uneven pieces: lines split across chunks.
    for (let i = 0; i < text.length; i += 13) p.text(text.slice(i, i + 13));
    return { ...p.end(), vals: table.values };
  };
  const file = (n: string) => new TextDecoder().decode(read(`m3u/${n}`));

  it('scans attributes the way providers write them', () => {
    expect(scanLine('#EXTINF:-1 tvg-id="a"tvg-name="B, c" group-title=\'G\',Name, with comma', 8, true)).toEqual({
      name: 'Name, with comma',
      attrs: { 'tvg-id': 'a', 'tvg-name': 'B, c', 'group-title': 'G' },
    });
    expect(scanLine('#EXTINF:-1 tvg-name="Canale "Quote" Uno" group-title="Q",X', 8, true).attrs['tvg-name']).toBe(
      'Canale "Quote" Uno',
    );
  });

  it('parses every corpus file without losing entries', () => {
    for (const n of readdirSync(`${CORPUS}m3u`) as string[]) {
      const p = parse(file(n));
      expect(p.live.length + p.movies.length + p.series.length, n).toBeGreaterThan(0);
    }
  });

  it('classifies Xtream shapes, keeps ids and seals the login', () => {
    const p = parse(file('18-xtream-shapes.m3u'));
    expect(p.live.map((r) => r.id)).toEqual([
      '10003',
      '10003#2',
      '10003#3',
      expect.stringMatching(/^h/),
      expect.stringMatching(/^h/),
    ]);
    expect(p.live[0]).toMatchObject({ epg: 'auroraUno.it'.toLowerCase(), format: 'ts' });
    expect(p.movies[0]).toMatchObject({ key: 'm:1000001.mp4', format: 'mp4', title: 'movie form', year: 2020 });
    expect(p.series[0]).toMatchObject({
      name: 'Una Serie',
      episodes: [{ key: 'e:5000001.mkv', season: 1, episode: 1, format: 'mkv' }],
    });
    expect(JSON.stringify(p.live.concat(p.movies as never))).not.toMatch(/p%40ss|p@ss/);
    expect(unseal(p.live[0]!.url!, p.vals)).toBe('http://localhost:4100/u1/p%40ss%2F1/10003');
    expect(p.live.find((r) => r.name === 'Relative URL')!.url).toBe('http://localhost:4100/lists/media/live.ts');
  });

  it('tells repeated tvg-ids apart by URL, whatever their order', () => {
    const entries = [
      '#EXTINF:-1 tvg-id="aurora1.it",Aurora Uno SD\nhttp://h/sd.ts?token=a',
      '#EXTINF:-1 tvg-id="aurora1.it",Aurora Uno HD\nhttp://h/hd.ts?token=b',
      '#EXTINF:-1 tvg-id="orsa2.it",Orsa Due\nhttp://h/o2.ts',
      '#EXTINF:-1 tvg-id="orsa2.it",Orsa Due\nhttp://h/o2.ts',
    ];
    const ids = (list: string[]) => {
      const out: Record<string, string> = {};
      for (const r of parse(`#EXTM3U\n${list.join('\n')}\n`).live) out[r.id] = r.name;
      return out;
    };
    const a = ids(entries),
      b = ids([entries[1]!, entries[0]!, entries[2]!, entries[3]!]);
    expect(a).toEqual(b);
    expect(Object.keys(a).filter((k) => /^aurora1\.it#h/.test(k)).length).toBe(2);
    expect(Object.keys(a).filter((k) => /^orsa2\.it#h\w+(#2)?$/.test(k)).length).toBe(2);
  });

  it('marks adult groups and channels by name only', () => {
    const p = parse(
      [
        '#EXTM3U',
        '#EXTINF:-1 group-title="XXX | Adults",A\nhttp://h/1.ts',
        '#EXTINF:-1 group-title="IT| ADULTI",B\nhttp://h/2.ts',
        '#EXTINF:-1 group-title="Kids",Adult Swim\nhttp://h/3.ts',
        '#EXTINF:-1 group-title="Cartoons",Adultswim\nhttp://h/4.ts',
        '#EXTINF:-1 group-title="News",Aurora Uno\nhttp://h/5.ts',
        '',
      ].join('\n'),
    );
    expect(p.live.map((r) => [r.name, !!r.adult])).toEqual([
      ['A', true],
      ['B', true],
      ['Adult Swim', false],
      ['Adultswim', false],
      ['Aurora Uno', false],
    ]);
  });

  it('keeps headers, catch-up and the header guide URL', () => {
    const pipe = parse(file('08-pipe-headers.m3u'));
    expect(pipe.live[0]!.headers).toEqual({
      'User-Agent': 'TuoFixture/1.0',
      Referer: 'http://referrer.example.invalid/',
    });
    const cu = parse(file('09-catchup.m3u'));
    expect(cu.live.map((r) => r.catchup && r.catchup.type)).toEqual([undefined, 'default', 'append', 'shift']);
    expect(cu.live[1]!.catchupDays).toBe(5);
    expect(parse(file('10-header-url-tvg.m3u')).epg.length).toBeGreaterThan(0);
  });
});

/** A guide ingestGuide built (the test fails when it built none). */
async function built(urls: string[], live: GuideChannels, now: number) {
  const got = await ingestGuide(urls, live, { signal: never, now });
  if ('error' in got) throw new Error(`no guide: ${got.error}`);
  return got;
}

describe('xmltv', () => {
  const run = async (name: string, owned: string[], gz = false) => {
    const into = new Map<string, Progs>();
    const bytes = read(`xmltv/${name}`);
    await parseXmltv(
      bodyOf(gz ? gzipSync(bytes) : bytes, 64),
      new Map(owned.map((o): [string, number] => [o, 0])),
      0,
      2e9,
      into,
      never,
    );
    return into;
  };

  it('parses times with and without offsets', () => {
    expect(parseXmltvTime('20261128120000 +0100')).toBe(Date.UTC(2026, 10, 28, 11) / 1000);
    expect(parseXmltvTime('202611281400 -05:00')).toBe(Date.UTC(2026, 10, 28, 19) / 1000);
    expect(parseXmltvTime('20261128130000')).toBe(Date.UTC(2026, 10, 28, 13) / 1000);
    expect(parseXmltvTime('junk')).toBeNaN();
  });

  it('dedupes duplicates, same-title overlaps and fillers', async () => {
    const list = (await run('duplicates-overlaps.xml', ['dup.it'])).get('dup.it')!;
    expect(dedupe(list, 0).title).toEqual(['Notiziario', 'Quiz della Sera']);
  });

  it('keeps a programme that starts just before the last one ends, which then ends there', () => {
    const at = (h: number, m: number): number => (h * 60 + m) * 60;
    const list = new Progs();
    list.push(at(20, 0), at(21, 1), 'News', '');
    list.push(at(20, 58), at(21, 1), 'Weather', '');
    list.push(at(21, 0), at(23, 0), 'The film', '');
    list.push(at(22, 0), at(23, 30), 'Another guide', '');
    list.push(at(23, 0), at(24, 0), 'Late', '');
    const kept = dedupe(list, 0);
    expect(kept.title.map((t, i) => [t, kept.start[i], kept.stop[i]])).toEqual([
      ['News', at(20, 0), at(21, 0)],
      ['The film', at(21, 0), at(23, 0)],
      ['Late', at(23, 0), at(24, 0)],
    ]);
  });

  it('decodes entities and CDATA, matches ids loosely, keeps a truncated file', async () => {
    expect((await run('entities-cdata.xml', ['ent.it'])).get('ent.it')!.title).toEqual([
      'Gatti & Topi <Speciale> "Live" \'s',
      'Caffè Insieme',
    ]);
    const ml = (await run('multilang-doctype-bom.xml', ['ml.it'])).get('ml.it')!;
    expect(ml.title).toEqual(['Titolo', 'Id con spazio e maiuscole']);
    expect((await run('truncated.xml', ['tr.it'])).get('tr.it')!.title).toContain('Completo');
    expect((await run('empty.xml', ['x'])).size).toBe(0);
  });

  it('gunzips with DecompressionStream, and with fflate where it is missing', async () => {
    expect((await run('offsets-mixed.xml', ['off.it'], true)).get('off.it')!.length).toBe(5);
    const g = globalThis as { DecompressionStream?: unknown };
    const saved = g.DecompressionStream;
    g.DecompressionStream = undefined;
    try {
      expect((await run('offsets-mixed.xml', ['off.it'], true)).get('off.it')!.length).toBe(5);
    } finally {
      g.DecompressionStream = saved;
    }
  });

  it('keeps now and next on a catch-up channel with short programmes', async () => {
    const now = Math.floor(Date.now() / 1000);
    const fmt = (t: number) => `${new Date(t * 1000).toISOString().replace(/[-:T]/g, '').slice(0, 14)} +0000`;
    let x = '<tv>';
    for (let t = now - 7 * 86400; t < now + 86400; t += 900)
      x += `<programme channel="n.it" start="${fmt(t)}" stop="${fmt(t + 900)}"><title>N${t}</title></programme>`;
    for (let t = now - 7 * 86400; t < now + 86400; t += 60)
      x += `<programme channel="m.it" start="${fmt(t)}" stop="${fmt(t + 60)}"><title>M${t}</title></programme>`;
    const orig = platform.fetch;
    (platform as { fetch: typeof fetch }).fetch = async () => new Response(`${x}</tv>`);
    try {
      const live = { ids: ['1', '2'], epg: ['n.it', 'm.it'], shift: [0, 0], days: [7, 0] };
      const g = PagedGuide.of((await built(['http://g.test/x.xml'], live, now)).guide);
      expect(g.nowNext('1', now)![0]).toBeDefined();
      expect(g.window('1', now - 7 * 86400, now)!.length).toBeGreaterThan(600);
      expect(g.nowNext('2', now)).toEqual([
        expect.objectContaining({ title: expect.any(String) }),
        expect.objectContaining({ title: expect.any(String) }),
      ]);
      // No catch-up: nothing older than 6 hours.
      expect(g.window('2', 0, now - 6 * 3600 - 60)).toEqual([]);
    } finally {
      (platform as { fetch: typeof fetch }).fetch = orig;
    }
  });

  it('builds one block per guide channel, shared by the channels that name it, its texts once per page', async () => {
    const now = Math.floor(Date.now() / 1000);
    const fmt = (t: number) => `${new Date(t * 1000).toISOString().replace(/[-:T]/g, '').slice(0, 14)} +0000`;
    let x = '<tv>';
    for (let k = 0; k < 4; k++)
      for (const ch of ['a.it', 'b.it'])
        x += `<programme channel="${ch}" start="${fmt(now + k * 3600)}" stop="${fmt(now + (k + 1) * 3600)}"><title>T${k}</title><desc>Same text</desc></programme>`;
    const orig = platform.fetch;
    (platform as { fetch: typeof fetch }).fetch = async () => new Response(`${x}</tv>`);
    try {
      const live = { ids: ['1', '2', '3'], epg: ['a.it', 'b.it', 'a.it'], shift: [0, 0, 60], days: [0, 0, 0] };
      const got = await built(['http://g.test/x.xml'], live, now);
      expect(got.guide.blocks).toEqual([0, 1, 0]);
      expect(got.guide.shifts).toEqual([0, 0, 3600]);
      expect(got.guide.b.map((b) => b[2])).toEqual([
        ['T0', 'T1', 'T2', 'T3'],
        ['T0', 'T1', 'T2', 'T3'],
      ]);
      expect(got.texts).toEqual([[got.guide.s, ['Same text'], [1, 1, 1, 1, 1, 1, 1, 1]]]);
    } finally {
      (platform as { fetch: typeof fetch }).fetch = orig;
    }
  });

  it('says why a guide link gave nothing, and how much a guide covers', async () => {
    const now = Math.floor(Date.now() / 1000);
    const fmt = (t: number) => `${new Date(t * 1000).toISOString().replace(/[-:T]/g, '').slice(0, 14)} +0000`;
    const prog = (ch: string, at: number, h = 1) =>
      `<programme channel="${ch}" start="${fmt(at)}" stop="${fmt(at + h * 3600)}"><title>T</title></programme>`;
    const bodies: Record<string, () => Response | Promise<Response>> = {
      missing: () => new Response('no', { status: 404 }),
      refused: () => new Response('no', { status: 403 }),
      down: () => Promise.reject(new TypeError('fetch failed')),
      html: () => new Response('<html><body>Login</body></html>'),
      blank: () => new Response(''),
      none: () => new Response('<tv></tv>'),
      other: () => new Response(`<tv>${prog('other.it', now)}</tv>`),
      old: () => new Response(`<tv>${prog('a.it', now - 3 * 86400)}</tv>`),
      good: () => new Response(`<tv>${prog('a.it', now)}${prog('a.it', now + 3600, 47)}${prog('b.it', now, 23)}</tv>`),
    };
    const orig = platform.fetch;
    (platform as { fetch: typeof fetch }).fetch = async (u) => bodies[new URL(String(u)).hostname.split('.')[0]!]!();
    try {
      const live = { ids: ['1', '2', '3'], epg: ['a.it', 'b.it', 'c.it'], shift: [0, 0, 0], days: [0, 0, 0] };
      const why = async (...hosts: string[]) => {
        const got = await ingestGuide(
          hosts.map((h) => `http://${h}.test/x.xml`),
          live,
          { signal: never, now },
        );
        return 'error' in got ? got.error : { matched: got.matched, until: got.until };
      };
      expect(await why('missing')).toBe('not-found');
      expect(await why('refused')).toBe('refused');
      expect(await why('down')).toBe('unreachable');
      expect(await why('html')).toBe('format');
      expect(await why('blank')).toBe('empty');
      expect(await why('none')).toBe('empty');
      expect(await why('other')).toBe('unmatched');
      expect(await why('old')).toBe('old');
      // The first link's reason; any link that gives programmes makes a guide. 2 of 3 channels have one; the day most
      // guide channels reach (a.it to now + 2 days, b.it to now + 1 day: the later of two is the median).
      expect(await why('missing', 'other')).toBe('not-found');
      expect(await why('missing', 'good')).toEqual({ matched: 2, until: now + 2 * 86400 });
    } finally {
      (platform as { fetch: typeof fetch }).fetch = orig;
    }
  });

  it('records where the guide came from, and keeps the guide in use when a sync gets none', () => {
    const ok = guideStatus({ urls: ['u'], from: 'panel', own: true }, { matched: 9, until: 5 }, 10, undefined, 1);
    expect(ok).toEqual({ from: 'panel', own: true, guide: { matched: 9, channels: 10, until: 5, at: 1 } });
    const user = { urls: ['mine'], from: 'user' as const, own: true };
    expect(guideStatus(user, { error: 'timeout' }, 12, ok, 2)).toEqual({
      from: 'user',
      own: true,
      error: 'timeout',
      guide: ok.guide,
    });
    expect(guideStatus({ urls: [], from: 'playlist', own: false }, undefined, 3, undefined, 2)).toEqual({
      from: 'none',
      own: false,
    });
  });

  it('answers now/next and windows from the compact guide, with the channel shift', async () => {
    const data: GuideData = {
      v: 1,
      ids: ['a', 'b'],
      blocks: [0, 0],
      shifts: [0, 3600],
      b: [
        [
          [100, 200, 400],
          [200, 300, 500],
          ['A', 'B', 'C'],
          ['', 'd', ''],
        ],
      ],
    };
    const g = PagedGuide.of(data);
    expect(g.nowNext('a', 150)).toEqual([
      { start: 100, end: 200, title: 'A' },
      { start: 200, end: 300, title: 'B' },
    ]);
    // A v1 guide (stored before text pages) keeps its descriptions inline.
    expect(await g.description('a', 200)).toBe('d');
    expect(await g.description('b', 3800)).toBe('d');
    expect(await g.description('a', 100)).toBeUndefined();
    expect(await g.description('a', 150)).toBeUndefined();
    expect(g.nowNext('a', 350)).toEqual([undefined, { start: 400, end: 500, title: 'C' }]);
    expect(g.nowNext('b', 3750)![0]).toMatchObject({ start: 3700, title: 'A' });
    expect(g.window('a', 150, 401)!.map((p) => p.title)).toEqual(['A', 'B', 'C']);
    expect(g.nowNext('zz', 1)).toEqual([undefined, undefined]);
    // The user's shift adds to the channel's.
    const x = PagedGuide.of(data, 3600);
    expect(x.nowNext('a', 3750)![0]).toMatchObject({ start: 3700, end: 3800, title: 'A' });
    expect(x.nowNext('b', 7350)![0]).toMatchObject({ start: 7300, title: 'A' });
    expect(x.window('a', 3750, 4001)!.map((p) => p.start)).toEqual([3700, 3800, 4000]);
  });

  it('keeps descriptions in text pages, deduped, and reads one page at a time with a small cache', async () => {
    // Two blocks of 3000 and 1500 programmes, each with one of 300 texts (none every 10th).
    const texts = new TextPages(7);
    const desc = (k: number): string => (k % 10 ? `Text ${k % 300} `.repeat(5) : '');
    const b: GuideData['b'] = [];
    let k = 0;
    for (const n of [3000, 1500]) {
      const st = Array.from({ length: n }, (_x, i) => i * 60);
      b.push([st, st.map((t) => t + 60), st.map((_t, i) => `P${i}`)]);
      for (let i = 0; i < n; i++) texts.add(desc(k++));
    }
    const pages = texts.done();
    expect(texts.starts).toEqual([0, 2000, 4000]);
    expect(pages[0]![1].length).toBeLessThan(300);
    // The texts are kept once per page: a page of the same 300 texts holds them once.
    expect(pages[0]![2]).toHaveLength(2000);
    const reads: number[] = [];
    const g = PagedGuide.of(
      { v: 2, ids: ['a', 'b'], blocks: [0, 1], shifts: [0, 3600], s: 7, tp: texts.starts, b },
      0,
      async (i) => {
        reads.push(i);
        return pages[i];
      },
    );
    expect(g.nowNext('a', 30)![0]).toEqual({ start: 0, end: 60, title: 'P0' });
    expect(await g.description('a', 60)).toBe(desc(1));
    expect(await g.description('a', 0)).toBeUndefined();
    expect(await g.description('a', 2999 * 60)).toBe(desc(2999));
    // Block 1 starts at programme 3000; its channel reads it an hour late.
    expect(await g.description('b', 3600 + 1001 * 60)).toBe(desc(4001));
    expect(await g.description('b', 3600 + 999 * 60)).toBe(desc(3999));
    expect(reads).toEqual([0, 1, 2]);
    await g.description('a', 120);
    expect(reads).toEqual([0, 1, 2]);
    // Not a programme's start, or no such channel: nothing read.
    expect(await g.description('a', 61)).toBeUndefined();
    expect(await g.description('zz', 60)).toBeUndefined();
    expect(reads).toEqual([0, 1, 2]);
    // Pages of another sync (another stamp) give no text rather than a wrong one.
    const stale = PagedGuide.of(
      { v: 2, ids: ['a'], blocks: [0], shifts: [0], s: 8, tp: [0], b },
      0,
      async () => pages[0],
    );
    expect(await stale.description('a', 60)).toBeUndefined();
  });

  it('keeps at most 4 text pages', async () => {
    const texts = new TextPages(1);
    for (let i = 0; i < 6 * 2000; i++) texts.add(`T${i}`);
    const pages = texts.done();
    const st = Array.from({ length: 12_000 }, (_x, i) => i * 60);
    const reads: number[] = [];
    const g = PagedGuide.of(
      {
        v: 2,
        ids: ['a'],
        blocks: [0],
        shifts: [0],
        s: 1,
        tp: texts.starts,
        b: [[st, st.map((t) => t + 60), st.map(String)]],
      },
      0,
      async (i): Promise<TextPage | undefined> => {
        reads.push(i);
        return pages[i];
      },
    );
    for (const p of [0, 1, 2, 3, 4, 0]) expect(await g.description('a', p * 2000 * 60)).toBe(`T${p * 2000}`);
    // Page 0 was the oldest when page 4 came: read again.
    expect(reads).toEqual([0, 1, 2, 3, 4, 0]);
    await g.description('a', 4 * 2000 * 60 + 60);
    expect(reads).toHaveLength(6);
  });

  it("a source's guide shift: rounded and bounded, applied to the next guide, wiped with the source", async () => {
    const id = 'src_shift_test';
    const src = listSource(
      { id, kind: 'm3u', name: 'x', enabled: true },
      {
        lists: () => Promise.reject(new Error('no sync here')),
        stream: () => Promise.reject(new Error('no stream here')),
      },
    );
    const data: GuideData = { v: 1, ids: ['a'], blocks: [0], shifts: [0], b: [[[1000], [2000], ['A'], ['']]] };
    await kvSet(id, 'guide', data);
    expect(await src.guideShift!()).toBe(0);
    const before = (await src.guide!(signal()))!;
    expect(before.nowNext('a', 1500)![0]?.start).toBe(1000);
    await src.setGuideShift!(50);
    expect(await src.guideShift!()).toBe(60);
    const after = (await src.guide!(signal()))!;
    expect(after).not.toBe(before);
    expect(after.nowNext('a', 4700)![0]).toMatchObject({ start: 4600, end: 5600 });
    await src.setGuideShift!(-5000);
    expect(await src.guideShift!()).toBe(-720);
    await src.setGuideShift!(15);
    expect(await src.guideShift!()).toBe(30);
    await removeSource(id);
    expect(await platform.kv.get(`src:${id}:guideShift`)).toBeUndefined();
  });
});

describe('stored lists', () => {
  const rows = (n: number, tag = 'a'): Array<{ k: string }> =>
    Array.from({ length: n }, (_, i) => ({ k: `${tag}${i}` }));
  const page = (id: string, slot: number, i: number): Promise<unknown> => platform.kv.get(`src:${id}:l#${slot}.${i}`);

  it('round trip, page by page; nothing stored reads as undefined, an empty list as empty', async () => {
    const id = 'src_rows_trip';
    expect(await kvGetRows(id, 'l')).toBeUndefined();
    await kvSetRows(id, 'l', rows(2500), signal());
    expect(await kvGetRows(id, 'l')).toEqual(rows(2500));
    expect(((await page(id, 1, 2)) as unknown[]).length).toBe(500);
    await kvSetRows(id, 'l', [], signal());
    expect(await kvGetRows(id, 'l')).toEqual([]);
    // A heavy row ends its page: pages of 1, 1, 500 rows.
    await kvSetRows(id, 'l', rows(502), signal(), (r) => (r.k === 'a0' || r.k === 'a1' ? 1500 : 1));
    expect(await kvGetRows(id, 'l')).toEqual(rows(502));
    expect(await Promise.all([0, 1, 2].map(async (i) => ((await page(id, 1, i)) as unknown[]).length))).toEqual([
      1, 1, 500,
    ]);
    await removeSource(id);
  });

  it('a list stored whole before lists were paged is read until the next write pages it', async () => {
    const id = 'src_rows_legacy';
    await platform.kv.set(`src:${id}:l`, rows(1200));
    expect(await kvGetRows(id, 'l')).toEqual(rows(1200));
    await kvSetRows(id, 'l', rows(10, 'b'), signal());
    expect(await kvGetRows(id, 'l')).toEqual(rows(10, 'b'));
    expect(await platform.kv.get(`src:${id}:l`)).toBeUndefined();
    await removeSource(id);
  });

  it('where storage holds one copy of a list but not two, a new list replaces the old one instead of failing', async () => {
    const id = 'src_rows_full';
    await kvSetRows(id, 'l', rows(2500), signal());
    // Storage as on a VIDAA U6: what is stored now and a little more fits, the next list beside it does not.
    const sizes = new Map<string, number>();
    for (let i = 0; i < 3; i++) sizes.set(`src:${id}:l#1.${i}`, JSON.stringify(await page(id, 1, i)).length);
    const budget = [...sizes.values()].reduce((a, b) => a + b, 0) + 2000;
    const set = platform.kv.set,
      del = platform.kv.del;
    const used = () => [...sizes.values()].reduce((a, b) => a + b, 0);
    platform.kv.set = async (k, v) => {
      const size = JSON.stringify(v).length;
      if (used() - (sizes.get(k) ?? 0) + size > budget) throw new DOMException('full', 'QuotaExceededError');
      sizes.set(k, size);
      return set(k, v);
    };
    platform.kv.del = async (k) => {
      sizes.delete(k);
      return del(k);
    };
    try {
      await kvSetRows(id, 'l', rows(2500, 'b'), signal());
      expect(await kvGetRows(id, 'l')).toEqual(rows(2500, 'b'));
      for (let i = 0; i < 3; i++) expect(await page(id, 1, i)).toBeUndefined();
      // Any other refusal still ends the write and keeps the stored list whole.
      platform.kv.set = async () => {
        throw new DOMException('broken', 'UnknownError');
      };
      await expect(kvSetRows(id, 'l', rows(10, 'c'), signal())).rejects.toThrow('broken');
      platform.kv.set = set;
      expect(await kvGetRows(id, 'l')).toEqual(rows(2500, 'b'));
    } finally {
      platform.kv.set = set;
      platform.kv.del = del;
    }
    await removeSource(id);
  });

  it('a shorter list leaves no page of the longer one', async () => {
    const id = 'src_rows_shorter';
    await kvSetRows(id, 'l', rows(2500), signal());
    await kvSetRows(id, 'l', rows(500, 'b'), signal());
    expect(await kvGetRows(id, 'l')).toEqual(rows(500, 'b'));
    for (const slot of [0, 1])
      for (let i = 0; i < 3; i++) if (slot || i) expect(await page(id, slot, i)).toBeUndefined();
    await removeSource(id);
  });

  it('a sync aborted while it writes keeps the previous lists whole; its pages go with the next write', async () => {
    const id = 'src_rows_abort';
    const movies = (n: number, tag: string): MovieRow[] =>
      Array.from({ length: n }, (_, i) => ({
        key: `${tag}${i}`,
        name: `${tag}${i}`,
        title: `${tag}${i}`,
        format: 'mp4',
      }));
    let next: Lists = { live: [], movies: movies(1500, 'old'), series: [], epg: [] };
    const src = listSource(
      { id, kind: 'm3u', name: 'x', enabled: true },
      { lists: handing(() => next), stream: () => Promise.reject(new Error('no stream here')) },
    );
    await src.sync!(signal());
    expect(await kvGetRows(id, 'movies')).toEqual(next.movies);

    next = { live: [], movies: movies(3500, 'new'), series: [], epg: [] };
    const ctl = new AbortController();
    const set = platform.kv.set;
    platform.kv.set = (k: string, v: unknown) => {
      if (k === `src:${id}:movies#0.1`) ctl.abort();
      return set(k, v);
    };
    try {
      await expect(src.sync!(ctl.signal)).rejects.toMatchObject({ name: 'AbortError' });
    } finally {
      platform.kv.set = set;
    }
    expect(await platform.kv.get(`src:${id}:movies#0.1`)).toBeDefined();
    expect(await kvGetRows(id, 'movies')).toEqual(movies(1500, 'old'));

    next = { live: [], movies: movies(10, 'last'), series: [], epg: [] };
    await src.sync!(signal());
    expect(await kvGetRows(id, 'movies')).toEqual(next.movies);
    for (const k of [`src:${id}:movies#0.1`, `src:${id}:movies#1.0`, `src:${id}:movies#1.1`])
      expect(await platform.kv.get(k)).toBeUndefined();
    await removeSource(id);
  });

  it('a sync stores each list as it arrives and empties it, the old ones dropped from memory first', async () => {
    const id = 'src_sync_each';
    const live: LiveRow[] = [{ id: 'c1', name: 'One', epg: 'one.it' }];
    const src = listSource(
      { id, kind: 'm3u', name: 'x', enabled: true },
      {
        lists: async (_s, _p, save) => {
          expect(state(id).cache.has('live')).toBe(false);
          const rows = live.slice();
          await save('live', rows);
          expect(rows).toEqual([]);
          expect(await kvGetRows(id, 'live')).toEqual(live);
          await save('movies', []);
          await save('series', []);
          return { urls: [], from: 'playlist', own: false };
        },
        stream: () => Promise.reject(new Error('no stream here')),
      },
    );
    await kvSetRows(id, 'live', [{ id: 'old', name: 'Old' }], signal());
    await src.channels!(signal());
    expect(state(id).cache.has('live')).toBe(true);
    await src.sync!(signal());
    expect(await allChannels(src)).toEqual([{ id: 'c1', name: 'One', pos: 0 }]);
    await removeSource(id);
  });

  it("a title's answer (a series' episodes) is kept for the last 10 titles of a source", async () => {
    const id = 'src_memo_recent';
    for (let i = 0; i < 11; i++) await memoRecent(id, `si:${i}`, undefined, async () => [i]);
    await memoRecent(id, 'si:1', undefined, async () => [-1]);
    await memoRecent(id, 'si:11', undefined, async () => [11]);
    const keys = Array.from(state(id).cache.keys()).sort();
    expect(keys).toHaveLength(10);
    expect(keys).not.toContain('si:0');
    expect(keys).not.toContain('si:2');
    expect(await memoRecent(id, 'si:1', undefined, async () => [-1])).toEqual([1]);
    await removeSource(id);
  });

  it('Play keeps only an index of films and series, reads their rows from storage', async () => {
    const id = 'src_vod_index';
    try {
      const film = (i: number, name: string, tmdb?: number): MovieRow => ({
        key: `m${i}`,
        name,
        format: 'mp4',
        ...titleFields(name, undefined, tmdb),
      });
      // 2500 films over three pages; the one looked for is on the third.
      const movies = Array.from({ length: 2500 }, (_, i) => film(i, `Film ${i} (2001)`));
      movies[2100] = film(2100, 'Heat (1995)', 949);
      const series: SeriesRow[] = [
        {
          key: 's1',
          name: 'Dark',
          ...titleFields('Dark (2017)'),
          episodes: [{ key: 'e1', name: 'Dark S01E02', format: 'mp4', season: 1, episode: 2 }],
        },
      ];
      const lists: Lists = { live: [{ id: 'c1', name: 'One', url: 'u' }], movies, series, epg: [] };
      const src = listSource(
        { id, kind: 'm3u', name: 'x', enabled: true },
        { lists: handing(() => lists), stream: () => Promise.reject(new Error('no stream here')) },
      );
      const heat = { type: 'movie' as const, tmdb: 949, titles: ['Heat'], year: 1995 };
      await expect(src.find(heat, signal())).rejects.toMatchObject({ reason: 'not-ready' });
      await src.sync!(signal());
      // The sync stored the indexes: Play reads the films' index and the one page holding the film, no other page.
      const read: string[] = [];
      const get = platform.kv.get;
      platform.kv.get = ((k: string) => (read.push(k), get(k))) as typeof get;
      try {
        expect((await src.find(heat, signal())).map((c) => c.key)).toEqual(['m2100']);
      } finally {
        platform.kv.get = get;
      }
      expect(read.filter((k) => /movies#\d\.\d+$/.test(k))).toHaveLength(1);
      expect(read.some((k) => k.endsWith('moviesIndex'))).toBe(true);
      const dark = { type: 'series' as const, titles: ['Dark'], year: 2017, season: 1, episode: 2 };
      expect((await src.find(dark, signal())).map((c) => c.key)).toEqual(['e1']);
      expect((await rowByKey(id, 'm2100'))?.name).toBe('Heat (1995)');
      expect((await rowByKey(id, 'e1'))?.name).toBe('Dark S01E02');
      expect(await rowByKey(id, 'nothing')).toBeUndefined();
      // Only the indexes are kept, never the rows: the channels' header (its ids index lives in it), and Play's.
      const cache = state(id).cache;
      expect(Array.from(cache.keys()).sort()).toEqual(['live', 'moviesIndex', 'seriesIndex']);

      // A list replaced without its index (another generation): the find builds one from the new pages.
      movies[2100] = film(2100, 'Old film (1960)');
      movies[7] = film(7, 'Heat (1995)', 949);
      await kvSetRows(id, 'movies', movies, signal());
      expect((await src.find(heat, signal())).map((c) => c.key)).toEqual(['m7']);

      // Zapping asks for channels only: it builds no index.
      forget(id);
      expect((await rowByKey(id, 'c1'))?.name).toBe('One');
      expect(Array.from(cache.keys())).toEqual(['live']);
      expect(await src.channels!(signal())).toBe(await src.channels!(signal()));
    } finally {
      await removeSource(id);
    }
  });

  it('removing a source wipes every page, those of an unfinished write included', async () => {
    const id = 'src_rows_wipe';
    const from = kvWrites.length;
    await kvSetRows(id, 'l', rows(3000), signal());
    const ctl = new AbortController();
    const set = platform.kv.set;
    platform.kv.set = (k: string, v: unknown) => {
      if (k === `src:${id}:l#0.2`) ctl.abort();
      return set(k, v);
    };
    try {
      await expect(kvSetRows(id, 'l', rows(4000), ctl.signal)).rejects.toMatchObject({ name: 'AbortError' });
    } finally {
      platform.kv.set = set;
    }
    const keys = new Set(
      kvWrites
        .slice(from)
        .map((w) => w.slice(0, w.indexOf('=')))
        .filter((k) => k.indexOf(`src:${id}:`) === 0),
    );
    expect(keys.size).toBeGreaterThan(6);
    await removeSource(id);
    for (const k of Array.from(keys)) expect(await platform.kv.get(k)).toBeUndefined();
  });
});

describe('http', () => {
  it('bounded: a slow reader gets chunks of at most 16 KB, in order, the same bytes; cancel reaches the body', async () => {
    const big = new Uint8Array(40 * 1024).map((_v, i) => i % 251);
    const parts = [big, new Uint8Array([1, 2, 3])];
    let cancelled = false;
    const src: Body = { read: async () => parts.shift(), cancel: () => void (cancelled = true) };
    const b = bounded(src);
    const sizes: number[] = [];
    const out: number[] = [];
    for (let c = await b.read(); c; c = await b.read()) {
      sizes.push(c.length);
      out.push(...c);
    }
    expect(sizes).toEqual([16384, 16384, 8192, 3]);
    expect(out).toEqual([...big, 1, 2, 3]);
    b.cancel();
    expect(cancelled).toBe(true);
  });
  it('spaces the starts on one host, except a request the user waits for', async () => {
    const orig = platform.fetch;
    const at: number[] = [];
    (platform as { fetch: typeof fetch }).fetch = async () => (at.push(Date.now()), new Response('ok'));
    const was = spacing.ms;
    spacing.ms = 80;
    try {
      for (const force of [false, false, true])
        (await get('http://spaced.test/', { signal: never, force })).body.cancel();
      expect(at[1]! - at[0]!).toBeGreaterThanOrEqual(75);
      expect(at[2]! - at[1]!).toBeLessThan(75);
    } finally {
      spacing.ms = was;
      (platform as { fetch: typeof fetch }).fetch = orig;
    }
  });
  it('keeps no request in the HTTP cache and sends no Referer: every URL may carry a login', async () => {
    const orig = platform.fetch;
    const inits: Array<RequestInit | undefined> = [];
    (platform as { fetch: typeof fetch }).fetch = async (_u, init) => (inits.push(init), new Response('ok'));
    try {
      (await get('http://nocache.test/player_api.php?username=u&password=p', { signal: never })).body.cancel();
      expect(inits[0]).toMatchObject({ cache: 'no-store', referrerPolicy: 'no-referrer', credentials: 'omit' });
    } finally {
      (platform as { fetch: typeof fetch }).fetch = orig;
    }
  });
  it('an abort after the head frees the host for the next request, even when nobody reads the body', async () => {
    const orig = platform.fetch;
    (platform as { fetch: typeof fetch }).fetch = async (u) =>
      new Response(/other/.test(String(u)) ? 'ok' : new ReadableStream({ pull: () => new Promise(() => undefined) }));
    try {
      const ac = new AbortController();
      await get('http://lane.test/big', { signal: ac.signal });
      ac.abort();
      const res = await get('http://lane.test/other', { signal: never });
      expect(res.status).toBe(200);
      res.body.cancel();
    } finally {
      (platform as { fetch: typeof fetch }).fetch = orig;
    }
  });

  describe('getJsonItems', () => {
    const enc = new TextEncoder();
    /** The items a body sent in these pieces gives, and whether it was whole and valid. */
    const items = async (pieces: (string | Uint8Array)[]): Promise<{ ok: boolean; got: unknown[] }> => {
      const orig = platform.fetch;
      const queue = pieces.map((p) => (typeof p === 'string' ? enc.encode(p) : p));
      (platform as { fetch: typeof fetch }).fetch = async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            pull: (c) => {
              const p = queue.shift();
              if (p) c.enqueue(p);
              else c.close();
            },
          }),
        );
      try {
        const got: unknown[] = [];
        const ok = await getJsonItems('http://json.test/list', { signal: never, force: true }, (v) => got.push(v));
        return { ok, got };
      } finally {
        (platform as { fetch: typeof fetch }).fetch = orig;
      }
    };
    /** The body split in two at every byte. */
    const everySplit = async (text: string): Promise<{ ok: boolean; got: unknown[] }[]> => {
      const b = enc.encode(text);
      const out = [];
      for (let i = 0; i <= b.length; i++) out.push(await items([b.subarray(0, i), b.subarray(i)]));
      return out;
    };
    const tricky =
      ' [ {"a":"x]}\\"{[","b":[1,{"c":"\\\\"}],"d":{}} ,\n"\\\\\\"","é😀漢","\\u00e9\\/",-1.5e3,0,true,false,null,[],' +
      '[[["]"]]],{"k\\"}":"v"}\t]\r\n';

    it('gives each item of a top-level array, wherever the chunks break (multi-byte characters too)', async () => {
      const want = JSON.parse(tricky) as unknown[];
      for (const r of await everySplit(tricky)) expect(r).toEqual({ ok: true, got: want });
      expect(await items(Array.from(enc.encode(tricky), (x) => new Uint8Array([x])))).toEqual({ ok: true, got: want });
    });

    it('gives each value of a top-level object, keys skipped', async () => {
      const text = '{"a":1, "b\\"}" : {"x":[1,{"y":"}"}]},"c\\\\":"z","d":[] , "e":"\\\\\\""}';
      const want = Object.values(JSON.parse(text) as object);
      for (const r of await everySplit(text)) expect(r).toEqual({ ok: true, got: want });
    });

    it('an empty list is whole; a body that is not a list gives no items', async () => {
      expect(await items(['[]'])).toEqual({ ok: true, got: [] });
      expect(await items([' {', ' } '])).toEqual({ ok: true, got: [] });
      expect(await items(['null'])).toEqual({ ok: true, got: [] });
      expect(await items(['"x', '"\n'])).toEqual({ ok: true, got: [] });
      expect(await items([])).toEqual({ ok: false, got: [] });
      expect(await items(['  '])).toEqual({ ok: false, got: [] });
      expect(await items(['nul'])).toEqual({ ok: false, got: [] });
    });

    it("splits the containers `open` names too, wherever the pieces break, with each item's key and depth", () => {
      const text = '{"js":{"total_items":2,"data":[{"id":"1","n":"a]}"},{"id":"2"}],"x":[3]},"js2":[4],"text":"t"}';
      const want = [
        [2, 'total_items', 2],
        [{ id: '1', n: 'a]}' }, '', 3],
        [{ id: '2' }, '', 3],
        [[3], 'x', 2],
        [[4], 'js2', 1],
        ['t', 'text', 1],
      ];
      for (let i = 0; i <= text.length; i++) {
        const got: unknown[] = [];
        const p = jsonItems(
          (v, k, d) => got.push([v, k, d]),
          (k, d) => (d === 1 && k === 'js') || (d === 2 && k === 'data'),
        );
        p.write(text.slice(0, i));
        p.write(text.slice(i));
        expect(p.end()).toBe(true);
        expect(got).toEqual(want);
      }
      expect(() =>
        jsonItems(
          () => undefined,
          () => true,
        ).write('{"a":[1}'),
      ).toThrow();
    });

    it('a body that breaks off keeps the items before the break', async () => {
      expect(await items(['[{"a":1},{"b":'])).toEqual({ ok: false, got: [{ a: 1 }] });
      expect(await items(['[1,2'])).toEqual({ ok: false, got: [1] });
      expect(await items(['[1,"a\\'])).toEqual({ ok: false, got: [1] });
      expect(await items(['{"a":1,"b"'])).toEqual({ ok: false, got: [1] });
      expect(await items(['[1,2]'])).toEqual({ ok: true, got: [1, 2] });
    });

    it('invalid JSON stops at the first bad item, keeping the ones before', async () => {
      const bad: [string, unknown[]][] = [
        ['[{"a":1},{"b":tru},{"c":3}]', [{ a: 1 }]],
        ['[1,2,]', [1, 2]],
        ['[,1]', []],
        ['[1 2]', [1]],
        ['[01]', []],
        ['[NaN]', []],
        ['["a\tb"]', []],
        ['["\\x"]', []],
        ['[1}', [1]],
        ['{"a":1,}', [1]],
        ['{"a" 1}', []],
        ['{1:2}', []],
        ['{"\\x":1}', []],
        ['{"a":1 "b":2}', [1]],
        ['[1,2] x', [1, 2]],
        ['[1][2]', [1]],
      ];
      for (const [text, got] of bad) expect([text, await items([text])]).toEqual([text, { ok: false, got }]);
    });

    it('an item longer than many chunks is read once, in order', async () => {
      const long = 'a\\"'.repeat(30_000);
      const text = `[1,{"s":"${long}","t":[${'[1],'.repeat(5000)}2]},3]`;
      const b = enc.encode(text);
      const pieces: Uint8Array[] = [];
      for (let i = 0; i < b.length; i += 1000) pieces.push(b.subarray(i, i + 1000));
      expect(await items(pieces)).toEqual({ ok: true, got: JSON.parse(text) as unknown[] });
    });
  });
});
