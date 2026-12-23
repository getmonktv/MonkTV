// Stremio add-ons against the add-on mock: add, find (cached per title), stream (asked again), and what is kept.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { platform } from '@monktv/platform';
import { StreamError } from '@monktv/player/types';
import { addSource, findAll, offersOf, openSource, SourceError } from '../src/index';
import type { FindResult, Source } from '../src/index';
import { detectStremio } from '../src/stremio/detect';
import { setYouTube, subtitlesOf, youtubeIdOf } from '../src/stremio/index';
import { setTorrServer, torrentOf } from '../src/stremio/torrent';
import { animeServers } from '../src/stremio/anime';
import { communityAddons, communityServer } from '../src/stremio/community';
import opensubs from './fixtures/opensubtitles-tt1727587.json';
import { HASH, start, type StremioMock } from '../../../tests/stremio-mock/server.ts';
import { add, kvWrites, signal } from './helpers';

let m: StremioMock;
beforeAll(async () => {
  m = await start();
  animeServers.map = `${m.url}/arm/`;
  animeServers.kitsu = `${m.url}/kitsu/`;
});
afterAll(async () => {
  expect(kvWrites.filter((w) => w.indexOf('s3cr3t-conf') >= 0)).toEqual([]);
  expect(m.stats().media).toBe(0);
  await m.close();
});
beforeEach(() => m.reset());

const reason = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'ok',
    (e: SourceError | StreamError) => e.reason,
  );
const film = { type: 'movie' as const, imdb: 'tt0133093', titles: ['The Matrix'], year: 1999 };

describe('adding', () => {
  it('recognizes manifest URLs and stremio:// links', () => {
    expect(detectStremio({ url: '' }, 'stremio://addon.example/c0nf/manifest.json')).toEqual([
      { kind: 'stremio', score: 100, data: { url: 'https://addon.example/c0nf/manifest.json' } },
    ]);
    expect(detectStremio({ url: '' }, 'http://addon.example/x.json')).toEqual([]);
  });

  it('saves an add-on with streams under its name, the URL only as a secret', async () => {
    const e = await add({ url: m.manifest('simple', 's3cr3t-conf') });
    expect(e).toMatchObject({ kind: 'stremio', name: 'Mock simple' });
    expect(m.count('simple', 'manifest')).toBe(1);
    expect(await platform.secrets.get(`source:${e.id}`)).toContain('s3cr3t-conf');
    // The same add-on with other settings is the entry it repeats, unsaved; another add-on is not.
    const same = await addSource({ url: m.manifest('simple', 'other-conf') }, signal(), undefined, [e]);
    expect(same).toEqual({ twin: e });
    expect(await platform.secrets.get(`source:${e.id}`)).toContain('s3cr3t-conf');
    expect(await addSource({ url: m.manifest('catalog') }, signal(), undefined, [e])).toHaveProperty('entry');
  });

  it('takes any manifest by what it offers (one to configure first switched off), refuses what is not one', async () => {
    // What each gives decides where the app lists it: video (Play order) or only subtitles and rows (Extras).
    const cat = await add({ url: m.manifest('catalog') });
    expect(cat).toMatchObject({ name: 'Mock catalog', enabled: true, offers: { video: false, rows: 1 } });
    expect(await add({ url: m.manifest('opensubs') })).toMatchObject({
      name: 'Mock opensubs',
      enabled: true,
      offers: { video: false, subtitles: true },
    });
    const conf = await add({ url: m.manifest('config') });
    expect(conf).toMatchObject({
      name: 'Mock config',
      enabled: false,
      offers: { video: true, films: true, series: true, setup: true, configurable: true },
    });
    // An entry saved before `offers` learns them from its stored data; the configure page is next to the manifest.
    const { offers: _o, ...old } = conf;
    expect(await offersOf(old)).toEqual(conf.offers);
    expect(await (await openSource(conf)).configure!()).toBe(`${m.url}/config/configure`);
    expect(await (await openSource(cat)).configure!()).toBeUndefined();
    // Update reads the manifest again (one request) and keeps what it gives now.
    const before = m.count('config', 'manifest');
    expect(await (await openSource(conf)).update!(signal())).toEqual(conf.offers);
    expect(m.count('config', 'manifest')).toBe(before + 1);
    expect(await offersOf({ id: 'x', kind: 'xtream', name: 'x', enabled: true })).toMatchObject({
      video: true,
      channels: true,
    });
    expect(await reason(addSource({ url: m.manifest('invalid') }, signal()))).toBe('not-a-source');
    expect(await reason(addSource({ url: `${m.url}/nothing/manifest.json` }, signal()))).toBe('not-a-source');
  });
});

describe('a saved add-on', () => {
  let src: Source;
  beforeAll(async () => {
    src = await openSource(await add({ url: m.manifest('simple', 's3cr3t-conf') }));
  });

  it('asks nothing without an imdb id, or for a type or prefix it does not answer', async () => {
    expect(await src.find({ type: 'movie', tmdb: 603, titles: ['The Matrix'] }, signal())).toEqual([]);
    expect(await src.find({ type: 'series', imdb: 'tt0944947', titles: ['x'] }, signal())).toEqual([]);
    const pre = await openSource(await add({ url: m.manifest('prefixes') }));
    expect(await pre.find(film, signal())).toEqual([]);
    expect(m.count('simple') + m.count('prefixes')).toBe(0);
  });

  it('finds streams once per title, keyed by name and never by URL', async () => {
    const c = await src.find(film, signal());
    expect(c).toEqual([
      {
        key: expect.stringMatching(/^movie\/tt0133093\/\w+$/),
        label: expect.stringMatching(/^Mock answer \d+$/),
        format: 'mp4',
        group: 'simple-360p',
        container: 'MP4',
        sizeBytes: 123456,
        tags: ['MP4', '1 MB'],
        sure: true,
      },
    ]);
    expect(c[0]!.key).not.toMatch(/media|127\.0\.0\.1/);
    expect(await src.find(film, signal())).toEqual(c);
    expect(m.count('simple')).toBe(1);
    const ep = await src.find({ type: 'series', imdb: 'tt0944947', titles: ['x'], season: 1, episode: 2 }, signal());
    expect(ep[0]!.key).toMatch(/^series\/tt0944947:1:2\//);
  });

  it('says whether it has a title by its list of streams (a series by its first episode), never by a stream', async () => {
    expect(await src.lookup!(film, signal())).toBe(true);
    expect(await src.lookup!({ type: 'series', imdb: 'tt0944947', titles: ['x'] }, signal())).toBe(true);
    const empty = await openSource(await add({ url: m.manifest('empty') }));
    expect(await empty.lookup!(film, signal())).toBe(false);
    // No stream for the first episode says nothing of the others.
    expect(await empty.lookup!({ type: 'series', imdb: 'tt0944947', titles: ['x'] }, signal())).toBeUndefined();
    // Asked by IMDb id: without one, nothing is asked and nothing said.
    const asked = m.count('empty');
    expect(await empty.lookup!({ type: 'movie', tmdb: 603, titles: ['The Matrix'] }, signal())).toBeUndefined();
    expect(m.count('empty')).toBe(asked);
    expect(src.has).toBeUndefined();
  });

  it('a card that gives up its lookup leaves whoever waits for the same answer with theirs', async () => {
    const own = await openSource(await add({ url: m.manifest('simple') }));
    const orig = platform.fetch;
    let asked!: () => void;
    const first = new Promise<void>((r) => (asked = r));
    // The first request hangs until it is aborted.
    (platform as { fetch: typeof fetch }).fetch = (_u, i) => {
      (platform as { fetch: typeof fetch }).fetch = orig;
      asked();
      return new Promise((_r, reject) => i!.signal!.addEventListener('abort', () => reject(new Error('aborted'))));
    };
    try {
      const card = new AbortController();
      const lookup = own.lookup!(film, card.signal).catch((e: unknown) => e);
      await first;
      const page = own.lookup!(film, signal());
      const said: FindResult[] = [];
      const play = findAll([own], film, signal(), (_s, r) => said.push(r));
      await new Promise((r) => setTimeout(r, 20));
      card.abort();
      expect(await lookup).toMatchObject({ name: 'AbortError' });
      expect(await page).toBe(true);
      await play;
      expect(said).toEqual([{ candidates: [expect.objectContaining({ sure: true })] }]);
      expect(m.count('simple')).toBe(1);
    } finally {
      (platform as { fetch: typeof fetch }).fetch = orig;
    }
  });

  it('stream() asks the add-on again for a fresh link of the same release', async () => {
    const [c] = await src.find(film, signal());
    expect(m.count('simple')).toBe(0);
    const s = await src.stream(c!.key, signal());
    expect(s).toEqual({ url: `${m.url}/media/mp4_h264_aac.mp4`, format: 'mp4', live: false });
    expect(m.count('simple')).toBe(1);
    expect(await reason(src.stream('movie/tt0133093/nope', signal()))).toBe('not-found');
  });

  it('stream(): an add-on that refuses (401, 403) refuses the stream, as every kind', async () => {
    const denied = await openSource(await add({ url: m.manifest('denied') }));
    const e = await denied.stream('movie/tt0133093/x', signal()).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(StreamError);
    expect(e).toMatchObject({ reason: 'refused' });
  });

  it('keeps the answers of its last 10 titles only', async () => {
    const one = (n: number) => ({ ...film, imdb: `tt${1000000 + n}` });
    for (let n = 0; n < 11; n++) await src.find(one(n), signal());
    expect(m.count('simple')).toBe(11);
    await src.find(one(10), signal());
    expect(m.count('simple')).toBe(11);
    await src.find(one(0), signal());
    expect(m.count('simple')).toBe(12);
  });

  it('keeps only http(s) streams, passes proxy headers, reads the format', async () => {
    const kinds = await openSource(await add({ url: m.manifest('kinds') }));
    const c = await kinds.find(film, signal());
    expect(c.map((x) => [x.label, x.format])).toEqual([
      [expect.stringMatching(/^Mock answer/), 'mp4'],
      ['Old title only', 'mkv'],
      ['Stream', 'mp4'],
      ['Stream', 'hls'],
      ['Stream', 'mp4'],
    ]);
    expect(await (await openSource(await add({ url: m.manifest('p2p') }))).find(film, signal())).toEqual([]);
    const headers = await openSource(await add({ url: m.manifest('headers') }));
    const h = await headers.find(film, signal());
    expect(h.map((x) => x.format)).toEqual(['mp4', 'other', 'mp4']);
    expect((await headers.stream(h[0]!.key, signal())).headers).toEqual({
      Referer: 'https://www.example.org/',
      'X-Mock': '1',
    });
    // Beside the link and in behaviorHints too; proxyHeaders wins, a header that cannot go out is left out alone.
    expect((await headers.stream(h[2]!.key, signal())).headers).toEqual({
      'User-Agent': 'MockAgent/1',
      Referer: 'https://www.example.org/',
      Origin: 'https://www.example.org',
    });
  });

  it('passes the add-on subtitle files (http(s) only) and says when an add-on is for adults', async () => {
    const subs = await openSource(await add({ url: m.manifest('subtitles') }));
    const [c] = await subs.find(film, signal());
    expect((await subs.stream(c!.key, signal())).subtitles).toEqual([
      { url: `${m.url}/media/subs.vtt`, label: 'English [CC]', language: 'eng', format: 'vtt', sdh: true },
      { url: `${m.url}/media/subs.srt?x=.ass`, label: '', language: 'ita', format: 'srt' },
      { url: 'https://example.org/subtitle/3', label: '', language: 'fra', format: 'srt' },
    ]);
    expect(m.stats().media).toBe(0);
    expect(await (await openSource(await add({ url: m.manifest('adult') }))).adult!()).toBe(true);
    expect(await subs.adult!()).toBe(false);
  });
});

describe('other ids', () => {
  const asked = (name: string): string[] =>
    m
      .stats()
      .requests.filter((r) => r.name === name && r.resource === 'stream')
      .map((r) => decodeURIComponent(r.path.split('/stream/')[1]!));

  it('asks an add-on that takes TMDB ids by the TMDB id when it takes no IMDb one', async () => {
    const tmdb = await openSource(await add({ url: m.manifest('tmdb') }));
    await tmdb.find({ type: 'movie', tmdb: 603, imdb: 'tt0133093', titles: ['x'] }, signal());
    await tmdb.find({ type: 'series', tmdb: 1399, titles: ['x'], season: 2, episode: 3 }, signal());
    expect(asked('tmdb')).toEqual(['movie/tmdb:603.json', 'series/tmdb:1399:2:3.json']);
  });

  it('asks an anime add-on by Kitsu id, its parts and numbering read from the anime map and Kitsu', async () => {
    const anime = await openSource(await add({ url: m.manifest('anime') }));
    expect(anime.entry.offers).toMatchObject({ video: true, films: true, series: true });
    const ep = (tmdb: number, season: number, episode: number, absolute?: number) =>
      anime.find({ type: 'series', tmdb, titles: ['x'], season, episode, ...(absolute ? { absolute } : {}) }, signal());
    await ep(1429, 1, 5);
    // The third season aired as two entries: the first has 12 episodes, so the 15th is the second's 3rd.
    await ep(1429, 3, 15);
    // One entry numbered from the first episode: a later season's episode by its number across seasons.
    await ep(37854, 1, 2);
    await ep(37854, 3, 2, 80);
    await ep(37854, 3, 2);
    const film = await anime.find({ type: 'movie', imdb: 'tt0245429', titles: ['x'] }, signal());
    expect(asked('anime')).toEqual([
      'anime/kitsu:7442:5.json',
      'anime/kitsu:41982:3.json',
      'anime/kitsu:12:2.json',
      'anime/kitsu:12:80.json',
      'anime/kitsu:176.json',
    ]);
    // A title the map does not know asks nothing, and says nothing of whether the add-on has it.
    expect(await anime.lookup!({ type: 'series', tmdb: 1399, titles: ['x'] }, signal())).toBeUndefined();
    expect(asked('anime')).toHaveLength(5);
    // Played from its own key, of the anime type.
    await expect(anime.stream(film[0]!.key, signal())).resolves.toMatchObject({ format: 'mp4' });
  });
});

describe("the community's add-ons", () => {
  it('lists those that can be added, each once, adult ones left out, their text only', async () => {
    communityServer.url = `${m.url}/community`;
    const list = await communityAddons(signal());
    expect(list).toEqual([
      { name: 'Mock config', url: `${m.url}/config/manifest.json`, types: [], setup: true },
      {
        name: 'Mock simple',
        url: `${m.url}/simple/manifest.json`,
        types: ['movie', 'series'],
        description: 'Films and series',
      },
    ]);
    // Asked once.
    expect(await communityAddons(signal())).toBe(list);
  });
});

describe('a download service', () => {
  it('says which streams are ready on it and which it must download first (last, never on their own), and seeders', async () => {
    setTorrServer('http://127.0.0.1:8090');
    try {
      const src = await openSource(await add({ url: m.manifest('debrid') }));
      const found = await src.find(film, signal());
      expect(found.map((c) => [c.resolution, c.ready, c.waits, c.seeders])).toEqual([
        [1080, true, undefined, undefined],
        [1080, undefined, undefined, 1234],
        [720, true, undefined, undefined],
        [720, undefined, undefined, 78],
        [2160, undefined, true, undefined],
      ]);
    } finally {
      setTorrServer('');
    }
  });
});

describe('titles of its own', () => {
  const asked = (name: string): string[] =>
    m
      .stats()
      .requests.filter((r) => r.name === name && r.resource === 'stream')
      .map((r) => decodeURIComponent(r.path.split('/stream/')[1]!));

  it('lists its own titles of any type beside the IMDb ones, and gives their pages, numbered', async () => {
    const e = await add({ url: m.manifest('own') });
    // A list that needs a search is no row.
    expect(e.offers).toMatchObject({ video: true, rows: 2 });
    const own = await openSource(e);
    expect(await own.catalogs!()).toEqual([
      { key: 'channel/channels', name: 'Channels', type: 'series' },
      { key: 'tv/live', name: 'Live', type: 'movie' },
    ]);
    const items = await own.catalog!('channel/channels', 0, signal());
    expect(items.map((i) => i.imdb ?? i.own)).toEqual([
      { source: e.id, type: 'channel', id: 'mock:chan' },
      { source: e.id, type: 'channel', id: 'mock:show' },
      'tt0133093',
    ]);
    // Videos without seasons: one season, oldest first; with seasons, in their order.
    const chan = await own.meta!('channel', 'mock:chan', signal());
    expect(chan).toMatchObject({ name: 'Mock Channel', type: 'series', description: 'Videos of a channel.' });
    expect(chan.videos.map((v) => [v.season, v.episode, v.id, v.name])).toEqual([
      [1, 1, 'mock:chan:v1', 'First'],
      [1, 2, 'mock:chan:v2', 'Second'],
      [1, 3, 'mock:chan:v3', 'Third'],
    ]);
    expect(chan.videos[0]).toMatchObject({ still: 'https://example.org/v1.png', released: '2024-01-01' });
    const show = await own.meta!('channel', 'mock:show', signal());
    expect(show).toMatchObject({ year: 2019, runtime: 45, genres: ['Drama'] });
    expect(show.videos.map((v) => [v.season, v.episode])).toEqual([
      [1, 1],
      [1, 2],
      [2, 1],
    ]);
    expect(await own.meta!('tv', 'mock:live', signal())).toMatchObject({ type: 'movie', videos: [] });
    await expect(own.meta!('channel', 'mock:none', signal())).rejects.toMatchObject({ reason: 'not-a-source' });
  });

  it('is played by its own id, an episode by its video id, from add-ons that take it', async () => {
    const e = await add({ url: m.manifest('own') });
    const own = await openSource(e);
    const ref = { source: e.id, type: 'channel', id: 'mock:chan' };
    const ep = { type: 'series' as const, titles: ['Mock Channel'], season: 1, episode: 2, own: ref };
    expect(await own.find(ep, signal())).toHaveLength(1);
    await own.find(
      { type: 'movie', titles: ['Mock Live'], own: { source: e.id, type: 'tv', id: 'mock:live' } },
      signal(),
    );
    expect(asked('own')).toEqual(['channel/mock:chan:v2.json', 'tv/mock:live.json']);
    // One that takes neither the type nor the ids is not asked, and says so to the search of every source.
    const simple = await openSource(await add({ url: m.manifest('simple') }));
    expect(await simple.find(ep, signal())).toEqual([]);
    const said = new Map<Source, FindResult>();
    await findAll([simple, own], ep, signal(), (s, r) => said.set(s, r));
    expect(['unasked' in said.get(simple)!, 'unasked' in said.get(own)!]).toEqual([true, false]);
    expect(m.count('simple')).toBe(0);
  });

  it('gives its live TV lists as channels, which play its first stream, live', async () => {
    const e = await add({ url: m.manifest('own') });
    expect(e.offers).toMatchObject({ channels: true });
    const own = await openSource(e);
    const list = (await own.channels!(signal()))!;
    expect(list.count).toBe(1);
    expect(await list.read(0)).toMatchObject({ id: 'ch:tv/mock:live', name: 'Mock Live', group: 'Live' });
    // Asked once a session.
    expect(await own.channels!(signal())).toBe(list);
    expect(await own.stream('ch:tv/mock:live', signal())).toMatchObject({ format: 'mp4', live: true });
    expect(asked('own')).toEqual(['tv/mock:live.json']);
    // An add-on without live lists has no channels.
    expect(await (await openSource(await add({ url: m.manifest('simple') }))).channels!(signal())).toBeUndefined();
  });

  it('reads a live list sent whole once, whether the add-on ignores the page asked or has none', async () => {
    const metas = Array.from({ length: 150 }, (_, i) => ({ id: `c${i}`, type: 'tv', name: `Channel ${i}` }));
    const orig = platform.fetch;
    for (const second of [
      () => Response.json({ metas }),
      () => new Response('', { status: 404 }),
      () => Response.json({ metas: metas.slice(0, 1) }),
    ]) {
      const own = await openSource(await add({ url: m.manifest('own') }));
      const pages: string[] = [];
      (platform as { fetch: typeof fetch }).fetch = async (u) => {
        pages.push(String(u).split('/catalog/')[1]!);
        if (pages.length > 5) throw new Error('asked without end');
        return pages.length === 1 ? Response.json({ metas }) : second();
      };
      try {
        expect((await own.channels!(signal()))!.count).toBe(150);
      } finally {
        (platform as { fetch: typeof fetch }).fetch = orig;
      }
      expect(pages).toEqual(['tv/live.json', 'tv/live/skip=150.json']);
    }
  });

  it('reads every page of a live list that starts as another does, and keeps no list cut by a failure', async () => {
    const all = Array.from({ length: 250 }, (_, i) => ({ id: `c${i}`, type: 'tv', name: `Channel ${i}` }));
    const orig = platform.fetch;
    let fails = true;
    (platform as { fetch: typeof fetch }).fetch = async (u) => {
      const skip = Number(/skip=(\d+)/.exec(String(u))?.[1] ?? 0);
      if (skip === 200 && fails) return new Response('', { status: 500 });
      if (String(u).endsWith('/manifest.json'))
        return Response.json({
          id: 'two.live',
          name: 'Two lists',
          version: '1.0.0',
          types: ['tv'],
          resources: ['catalog', 'stream'],
          catalogs: ['popular', 'all'].map((id) => ({ type: 'tv', id, name: id })),
        });
      const list = String(u).includes('/popular') ? all.slice(0, 100) : all;
      return Response.json({ metas: list.slice(skip, skip + 100) });
    };
    try {
      const own = await openSource(await add({ url: m.manifest('own') }));
      await expect(own.channels!(signal())).rejects.toBeInstanceOf(SourceError);
      fails = false;
      expect((await own.channels!(signal()))!.count).toBe(250);
    } finally {
      (platform as { fetch: typeof fetch }).fetch = orig;
    }
  });

  it('searches the lists that take a search, each title once', async () => {
    const own = await openSource(await add({ url: m.manifest('own') }));
    const found = await own.search!('mock', signal());
    expect(found.map((i) => i.own?.id)).toEqual(['mock:chan', 'mock:show']);
    expect(m.count('own', 'catalog')).toBe(2);
    expect(await own.search!('  ', signal())).toEqual([]);
  });
});

describe('subtitles and catalogs', () => {
  it('keeps what OpenSubtitles says each file was made for: its release, its frame rate, SDH', () => {
    const all = subtitlesOf(opensubs.subtitles);
    expect(all).toHaveLength(23);
    expect(all.filter((x) => x.language === 'eng')).toEqual([
      expect.objectContaining({
        release: 'Sintel.2010.1080p.MA.WEB-DL.DDP5.1.Atmos.H.264 (SDH)',
        fps: 23.976,
        sdh: true,
      }),
      expect.objectContaining({ release: 'Sintel.2010.720p.BluRay.x264-GROUPB.Sdh', sdh: true }),
      expect.objectContaining({ release: 'Sintel.2010.720p.BluRay.x264-GROUPB', fps: 23.976 }),
      expect.objectContaining({ release: 'Sintel.2010.1080p.MA.WEB-DL.DDP5.1.Atmos.H.264' }),
      expect.objectContaining({ release: 'Sintel.2010.1080p.BluRay.x264-GROUPA-HI', sdh: true }),
      expect.objectContaining({ release: 'Sintel.2010.1080p.BluRay.x264-GROUPA' }),
    ]);
    expect(all.filter((x) => x.language === 'eng').map((x) => !!x.sdh)).toEqual([
      true,
      true,
      false,
      false,
      true,
      false,
    ]);
    // Its file's own name over the release it is filed under; the label stays empty: the app names the language.
    expect(all[2]).toEqual({
      url: 'https://example.org/subtitles/file/100003',
      label: '',
      language: 'eng',
      format: 'srt',
      release: 'Sintel.2010.720p.BluRay.x264-GROUPB',
      fps: 23.976,
    });
    // No file name: the release it is filed under. The format comes from the link, not from the file's name.
    expect(all.find((x) => x.language === 'deu')!.release).toBe(
      'Sintel.2010.1080p.Bluray.REMUX.AVC.DTS-HD.MA.5.1-GROUPE',
    );
    expect(all.find((x) => x.language === 'jpn')).toMatchObject({
      release: 'Sintel.2010.1080p.BluRay.DD5.1.x264-GROUPB.jp',
      format: 'srt',
    });
    // Neither the id nor `m` and `g` (unexplained by the add-on) are kept.
    expect(
      all.every((x) =>
        Object.keys(x).every((k) => ['url', 'label', 'language', 'format', 'release', 'fps', 'sdh'].includes(k)),
      ),
    ).toBe(true);
  });

  it('a subtitles add-on finds no stream and gives the files of a film or an episode, once per title', async () => {
    const subs = await openSource(await add({ url: m.manifest('opensubs') }));
    expect(await subs.find(film, signal())).toEqual([]);
    expect(m.count('opensubs', 'stream')).toBe(0);
    const files = await subs.subtitles!(film, signal());
    expect(files.map((f) => [f.language, f.format])).toEqual([
      ['ita', 'vtt'],
      ['eng', 'srt'],
      ['deu', 'srt'],
      ['pob', 'srt'],
      ...['eng', 'eng', 'eng', 'eng', 'fre', 'spa', 'spa', 'jpn', 'ara', 'sin', 'urd', 'fas', 'spl'].map((l) => [
        l,
        'srt',
      ]),
    ]);
    expect(await subs.subtitles!(film, signal())).toEqual(files);
    expect(m.count('opensubs', 'subtitles')).toBe(1);
    // With the file's hash and size: the files made for it, marked so.
    const exact = await subs.subtitles!({ ...film, video: { hash: '0123456789abcdef', size: 42 } }, signal());
    expect(exact).toEqual([expect.objectContaining({ url: `${m.url}/media/subs.srt?hash`, exact: true })]);
    expect(m.stats().requests.slice(-1)[0]!.path).toContain('/tt0133093/videoHash=0123456789abcdef&videoSize=42.json');
    // A stream's add-on that gives its file's hash.
    const releases = await openSource(await add({ url: m.manifest('releases') }));
    expect((await releases.find(film, signal()))[0]).toMatchObject({ videoHash: 'abcdef0123456789' });
    const ep = await subs.subtitles!(
      { type: 'series', imdb: 'tt0944947', titles: ['x'], season: 1, episode: 2 },
      signal(),
    );
    expect(ep[3]!.url).toContain(encodeURIComponent('tt0944947:1:2'));
    // No IMDb id, or a stream add-on: nothing asked.
    expect(await subs.subtitles!({ type: 'movie', tmdb: 603, titles: ['x'] }, signal())).toEqual([]);
    const simple = await openSource(await add({ url: m.manifest('simple') }));
    expect(await simple.subtitles!(film, signal())).toEqual([]);
    expect(m.count('simple')).toBe(0);
  });

  it('a catalog add-on lists the catalogs a row can show and pages of their IMDb titles', async () => {
    const cat = await openSource(await add({ url: m.manifest('catalog') }));
    const lists = await cat.catalogs!();
    // The genre one needs a genre and the search one a query: left out.
    expect(lists).toEqual([{ key: 'movie/all films/è', name: 'All', type: 'movie' }]);
    const first = await cat.catalog!(lists[0]!.key, 0, signal());
    expect(first).toHaveLength(100);
    expect(first[0]).toEqual({
      imdb: 'tt0000001',
      type: 'movie',
      name: 'Mock Film 1',
      poster: 'https://example.org/poster/1.png',
      year: 2000,
    });
    const next = await cat.catalog!(lists[0]!.key, 100, signal());
    expect(next.map((x) => x.imdb)).toEqual(
      Array.from({ length: 30 }, (_, i) => `tt${String(101 + i).padStart(7, '0')}`),
    );
    expect(await cat.catalog!('movie/nope', 0, signal())).toEqual([]);
  });

  it('the built-in OpenSubtitles v3 opens without a stored link', async () => {
    const { builtinAddons } = await import('../src/index');
    const [os] = builtinAddons();
    expect(os).toEqual({
      id: 'builtin-opensubtitles',
      kind: 'stremio',
      name: 'OpenSubtitles v3',
      enabled: true,
      offers: { video: false, subtitles: true },
    });
    const src = await openSource(os!);
    expect(await src.find(film, signal())).toEqual([]);
    expect(await src.catalogs!()).toEqual([]);
  });
});

describe('torrents through TorrServer', () => {
  const trackers = ['tracker:udp://tracker.example.org:80', 'dht:x'];
  it('turns an infoHash, a magnet and a .torrent link into what TorrServer takes', () => {
    expect(
      torrentOf({ infoHash: HASH, fileIdx: 2, sources: trackers, behaviorHints: { filename: 'A B.mkv' } }),
    ).toEqual({
      link: `magnet:?xt=urn:btih:${HASH}&dn=A%20B.mkv&tr=${encodeURIComponent('udp://tracker.example.org:80')}`,
      file: 2,
    });
    expect(torrentOf({ url: `magnet:?xt=urn:btih:${HASH}` })).toEqual({ link: `magnet:?xt=urn:btih:${HASH}` });
    expect(torrentOf({ url: 'https://example.org/a.torrent' })).toEqual({ link: 'https://example.org/a.torrent' });
    expect(torrentOf({ url: 'https://example.org/a.mp4' })).toBeUndefined();
  });

  // A TorrServer that lists a sample, then the episodes; `peers: false` answers like one that finds nobody.
  let peers = true;
  const files = ['Sample.mkv', 'S01E01.mkv', 'S01E02.mkv', 'S01E03.mkv'];
  const torr = createServer((req, res) => {
    if (req.url === '/echo') return res.end('MatriX.135');
    if (!peers) return res.writeHead(500).end();
    const base = `http://127.0.0.1:${(torr.address() as AddressInfo).port}`;
    res.end(
      [
        '#EXTM3U',
        ...files.flatMap((f, i) => [`#EXTINF:0,${f}`, `${base}/stream/${f}?link=x&index=${i + 1}&play`]),
      ].join('\n'),
    );
  });
  beforeAll(() => new Promise<void>((done) => torr.listen(0, '127.0.0.1', done)));
  afterAll(() => {
    setTorrServer('');
    torr.close();
  });

  it('hides torrent rows until a TorrServer is set, then plays the file the add-on named', async () => {
    setTorrServer('');
    expect(await (await openSource(await add({ url: m.manifest('p2p', 'off') }))).find(film, signal())).toEqual([]);
    setTorrServer(`127.0.0.1:${(torr.address() as AddressInfo).port}/`);
    const src = await openSource(await add({ url: m.manifest('p2p', 'on') }));
    const c = await src.find(film, signal());
    expect(c.map((x) => x.tags)).toEqual([['Torrent'], ['Torrent'], ['Torrent']]);
    const s = await src.stream(c[1]!.key, signal());
    expect([s.url.split('/stream/')[1], s.format]).toEqual(['S01E02.mkv?link=x&index=3&play', 'mkv']);
  });

  it('tells a TorrServer that finds nobody from one that does not answer', async () => {
    const port = (torr.address() as AddressInfo).port;
    setTorrServer(`http://127.0.0.1:${port}`);
    const src = await openSource(await add({ url: m.manifest('p2p', 'peers') }));
    const c = await src.find(film, signal());
    peers = false;
    expect(await reason(src.stream(c[0]!.key, signal()))).toBe('no-peers');
    setTorrServer('http://127.0.0.1:1');
    expect(await reason(src.stream(c[0]!.key, signal()))).toBe('torrserver');
    peers = true;
  });
});

describe('YouTube videos', () => {
  afterAll(() => setYouTube(undefined));

  it('reads a ytId or a YouTube link', () => {
    expect(youtubeIdOf({ ytId: 'mockmockmoc' })).toBe('mockmockmoc');
    expect(youtubeIdOf({ url: 'https://www.youtube.com/watch?feature=x&v=aaaaaaaaaaa' })).toBe('aaaaaaaaaaa');
    expect(youtubeIdOf({ url: 'https://youtu.be/bbbbbbbbbbb?t=3' })).toBe('bbbbbbbbbbb');
    expect(youtubeIdOf({ url: 'https://www.youtube.com/shorts/ccccccccccc' })).toBe('ccccccccccc');
    expect(youtubeIdOf({ url: 'https://media.example.org/film.mp4' })).toBeUndefined();
    expect(youtubeIdOf({ externalUrl: 'https://youtu.be/ddddddddddd' })).toBe('ddddddddddd');
  });

  it('lists them only where the player can ask YouTube, and asks it on play', async () => {
    const asked: string[] = [];
    setYouTube(async (id) => (asked.push(id), { url: `https://video.example.org/${id}.m3u8`, format: 'hls' }));
    const src = await openSource(await add({ url: m.manifest('kinds', 'yt') }));
    const c = await src.find(film, signal());
    const row = c.find((x) => x.tags?.includes('YouTube'))!;
    expect(asked).toEqual([]);
    const s = await src.stream(row.key, signal());
    expect([asked, s.url, s.format, s.unlimited]).toEqual([
      ['mockmockmoc'],
      'https://video.example.org/mockmockmoc.m3u8',
      'hls',
      true,
    ]);
    setYouTube(async () => undefined);
    expect(await reason(src.stream(row.key, signal()))).toBe('not-found');
  });
});
