// M3U against the IPTV mock: probe limits, sync, ids, find, streams with headers and catch-up.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { platform } from '@monktv/platform';
import { addSource, openSource, removeSource } from '../src/index';
import type { SourceError, Source } from '../src/index';
import { add, allChannels, kvGetRows, leaked, PE, signal, startIptvMock, U } from './helpers';
import { startTsServer } from './ts-server.ts';
import type { Mock } from './helpers';

let m: Mock;
beforeAll(async () => {
  m = await startIptvMock();
});
afterAll(async () => {
  expect(leaked()).toEqual([]);
  await m.close();
});
beforeEach(() => m.reset());

const reason = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'ok',
    (e: SourceError) => e.reason,
  );

describe('addSource', () => {
  it('reads only the head of the playlist', async () => {
    expect((await add({ url: `${m.url}/lists/catalog.m3u` })).kind).toBe('m3u');
    expect(m.stats().requests.map((r) => r.cls)).toEqual(['list']);
  });

  it("is named by the playlist's #PLAYLIST line, else by its host's brand, never by the host", async () => {
    expect((await add({ url: `${m.url}/lists/plain.m3u` })).name).toBe('Mock Plain TV');
    // localhost has no brand.
    expect((await add({ url: `${m.url}/lists/catalog.m3u` })).name).toBe('Playlist');
  });

  it("a new link for a source keeps its id, the user's guide link and their guide shift", async () => {
    const epg = `${m.url}/xmltv.php`;
    const a = await add({ url: `${m.url}/lists/plain.m3u`, epg });
    await (
      await openSource(a)
    ).setGuideShift!(90);
    const r = await addSource({ url: `${m.url}/lists/catalog.m3u` }, signal(), a.id);
    expect('entry' in r && r.entry.id).toBe(a.id);
    expect(await (await openSource(a)).guideShift!()).toBe(90);
    expect(await platform.secrets.get(`source:${a.id}`)).toContain(epg);
    await removeSource(a.id);
    expect(await platform.kv.get(`src:${a.id}:guideShift`)).toBeUndefined();
  });

  it('rejects a missing list, and stream links without any request', async () => {
    expect(await reason(addSource({ url: `${m.url}/lists/missing.m3u` }, signal()))).toBe('not-a-source');
    m.reset();
    for (const path of [
      '/media/hls/index.m3u8',
      '/media/movie.mp4',
      '/hlsr/x',
      `/timeshift/${U}/${PE}/30/2026-12-01:10-00/10001.ts`,
    ]) {
      expect(await reason(addSource({ url: m.url + path }, signal())), path).toBe('not-a-source');
    }
    expect(m.stats().requests).toEqual([]);
    // A panel's catch-up link is the panel itself: only its API is asked.
    expect(
      (
        await add({
          url: `${m.url}/streaming/timeshift.php?username=${U}&password=${PE}&stream=10001&start=2026-12-01:10-00&duration=30`,
        })
      ).kind,
    ).toBe('xtream');
    expect(m.stats().streamOpens).toBe(0);
    expect(m.stats().requests.map((r) => r.cls)).toEqual(['player_api']);
  });

  it('a link that does not look like a list is fetched only after the user says it is a playlist', async () => {
    const srv = await startTsServer();
    const base = srv.url,
      paths = srv.paths;
    try {
      for (const path of ['/channel/1', '/stream?id=42', '/tv/aurora1']) {
        expect(await addSource({ url: base + path }, signal())).toEqual({ needs: ['playlist'] });
        // Not a playlist: another kind may still ask for a sign-in, but nothing is fetched.
        expect(
          await addSource({ url: base + path, playlist: false }, signal()).then(
            (r) => 'entry' in r,
            () => false,
          ),
        ).toBe(false);
      }
      expect(paths).toEqual([]);
      // Said to be a playlist, it is a video after all: closed at its head.
      expect(
        await addSource({ url: `${base}/channel/1`, playlist: true }, signal()).then(
          (r) => 'entry' in r,
          () => false,
        ),
      ).toBe(false);
      expect(paths).toEqual(['/channel/1']);
      await vi.waitFor(() => expect(srv.open()).toBe(0));
    } finally {
      await srv.close();
    }
  });

  it('a get.php link with a wrong login is refused', async () => {
    expect(await reason(addSource({ url: `${m.url}/x/auth=0/get.php?username=${U}&password=${PE}` }, signal()))).toBe(
      'auth',
    );
  });
});

describe('a synced playlist', () => {
  let src: Source;
  beforeAll(async () => {
    src = await openSource(await add({ url: `${m.url}/lists/catalog.m3u` }));
    await src.sync!(signal());
  });

  it('gives panel entries the panel stream ids', async () => {
    const cat = m.fixture().catalog;
    const ch = await allChannels(src);
    expect(ch.length).toBeGreaterThan(250);
    const ids = new Set(ch.map((c) => c.id));
    for (let i = 0; i < 40; i++) {
      const r = cat.liveRow!(i);
      if (!/-{2,}|={2,}|\*{2,}/.test(String(r.name))) expect(ids.has(String(r.stream_id))).toBe(true);
    }
  });

  it('finds movies and episodes by name', async () => {
    const cat = m.fixture().catalog;
    let j = 0;
    while (!/^[A-Za-z ]+$/.test(String(cat.vodRow!(j, 0).title))) j++;
    const r = cat.vodRow!(j, 0);
    const found = await src.find({ type: 'movie', titles: [String(r.title)], year: Number(r.year) }, signal());
    expect(found.map((c) => c.key)).toContain(`m:${r.stream_id}.${r.container_extension}`);
    const s = cat.seriesName!(0);
    const eps = await src.find(
      { type: 'series', titles: [String(s.title)], year: Number(s.year), season: 1, episode: 1 },
      signal(),
    );
    expect(eps[0]).toMatchObject({ key: expect.stringMatching(/^e:\d+\.\w+$/), group: expect.stringMatching(/^s:/) });
  });

  it('builds streams from the stored rows, with no request', async () => {
    const ch = await allChannels(src);
    const panel = ch.find((c) => /^\d+$/.test(c.id))!;
    const zoo = ch.find((c) => c.name === 'Zoo VLC Opts')!;
    m.reset();
    const a = await src.stream(panel.id, signal(), { ts: true });
    expect(a).toMatchObject({ format: 'ts', live: true });
    expect(a.url).toMatch(new RegExp(`/${U}/${PE.replace(/%/g, '%')}/(?:${panel.id}|${panel.id}\\.ts)$`));
    expect((await src.stream(zoo.id, signal())).headers).toEqual({
      'User-Agent': 'TuoFixture/1.0',
      Referer: 'http://referrer.example.invalid/',
    });
    const now = Math.floor(Date.now() / 1000);
    const cu = await src.stream(ch.find((c) => c.name === 'Zoo Catchup')!.id, signal(), {
      catchup: { start: now - 3600, end: now - 1800, title: 'x' },
    });
    expect(cu).toEqual({ url: `${m.url}/media/catchup.ts?utc=${now - 3600}&lutc=${now}`, format: 'ts', live: false });
    expect(m.stats().requests).toEqual([]);
  });
});

describe('a playlist that signs every link anew', () => {
  it('keeps only the tokens of the links stored, and reads thousands at once', async () => {
    const orig = platform.fetch;
    let day = 0;
    const n = 3000;
    (platform as { fetch: typeof fetch }).fetch = async (u, i) => {
      if (!String(u).includes('signed.m3u')) return orig(u, i);
      day++;
      const lines = Array.from({ length: n }, (_, c) => {
        const token = `d${day}c${c}x`;
        return `#EXTINF:-1 catchup="default" catchup-days="2" catchup-source="http://h/${c}/{utc}.ts?st=${token}",Channel ${c}\nhttp://h/${c}.ts?token=${token}`;
      });
      return new Response(`#EXTM3U\n${lines.join('\n')}\n`);
    };
    try {
      const src = await openSource(await add({ url: `${m.url}/lists/signed.m3u` }));
      const vals = async () =>
        (JSON.parse((await platform.secrets.get(`source:${src.entry.id}:vals`))!) as string[]).filter((v) => v);
      for (let i = 0; i < 3; i++) await src.sync!(signal());
      expect((await vals()).sort()).toEqual(Array.from({ length: n }, (_, c) => `d${day}c${c}x`).sort());
      const ch = (await allChannels(src))[7]!;
      expect((await src.stream(ch.id, signal())).url).toBe(`http://h/7.ts?token=d${day}c7x`);
      const start = Math.floor(Date.now() / 1000) - 3600;
      const past = await src.stream(ch.id, signal(), { catchup: { start, end: start + 60, title: 'x' } });
      expect(past.url).toBe(`http://h/7/${start}.ts?st=d${day}c7x`);
      expect(JSON.stringify(await kvGetRows(src.entry.id, 'live'))).not.toContain(`d${day}c`);
    } finally {
      (platform as { fetch: typeof fetch }).fetch = orig;
    }
  });
});

describe('the guide status', () => {
  it("says the playlist's own guide, none, or why the user's link failed", async () => {
    const tvg = await openSource(await add({ url: `${m.url}/lists/bom-crlf.m3u` }));
    await tvg.sync!(signal());
    const got = (await tvg.guideStatus!())!;
    expect(got).toMatchObject({ from: 'playlist', own: true });
    expect(got.guide!.matched).toBeGreaterThan(0);
    const plain = await openSource(await add({ url: `${m.url}/lists/plain.m3u` }));
    await plain.sync!(signal());
    expect(await plain.guideStatus!()).toEqual({ from: 'none', own: false });
    // A broken link of the user's: why, and the playlist's guide stays in use until another works.
    await tvg.setGuide!(`${m.url}/lists/missing.xml`);
    await tvg.sync!(signal());
    expect(await tvg.guideStatus!()).toEqual({ from: 'user', own: true, error: 'not-found', guide: got.guide });
    await tvg.setGuide!('');
    await tvg.sync!(signal());
    expect((await tvg.guideStatus!())!.from).toBe('playlist');
  });
});

describe('a first sync', () => {
  it('find says not-ready at once until the lists are stored, never "nothing found"', async () => {
    const src = await openSource(await add({ url: `${m.url}/lists/18-xtream-shapes.m3u` }));
    const q = { type: 'movie' as const, titles: ['Movie Form'], year: 2020 };
    const ep = { type: 'series' as const, titles: ['Movie Form'], season: 1, episode: 1 };
    const notReady = (p: Promise<unknown>) =>
      p.then(
        () => 'ok',
        (e: SourceError) => e.reason,
      );
    m.reset();
    expect(await notReady(src.find(q, signal()))).toBe('not-ready');
    expect(await notReady(src.find(ep, signal()))).toBe('not-ready');
    // Nothing stored: it cannot say whether it has a title (never "no").
    expect(await src.has!(q)).toBeUndefined();
    expect(m.stats().requests).toEqual([]);
    const sync = src.sync!(signal());
    expect(await notReady(src.find(q, signal()))).toBe('not-ready');
    await sync;
    expect(await src.find(q, signal())).toMatchObject([{ key: 'm:1000001.mp4', sure: true, format: 'mp4' }]);
    expect(await src.has!(q)).toBe(true);
  });
});

describe('removeSource', () => {
  it('stops a running sync and leaves nothing behind', async () => {
    const e = await add({ url: `${m.url}/lists/catalog.m3u` });
    const src = await openSource(e);
    let release!: () => void,
      fetched!: () => void,
      cancelled = false;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const downloading = new Promise<void>((r) => {
      fetched = r;
    });
    const orig = platform.fetch;
    (platform as { fetch: typeof fetch }).fetch = async () => (
      fetched(),
      new Response(
        new ReadableStream({
          async pull(c) {
            await gate;
            c.enqueue(new TextEncoder().encode('#EXTM3U\n#EXTINF:-1,A\nhttp://w.test/a.ts?token=SECRET1\n'));
            c.close();
          },
          cancel() {
            cancelled = true;
          },
        }),
      )
    );
    try {
      const sync = src.sync!(signal()).then(
        () => 'done',
        (x: Error) => x.name,
      );
      await downloading;
      await removeSource(e.id);
      release();
      expect(await sync).toBe('AbortError');
      expect(cancelled).toBe(true);
    } finally {
      (platform as { fetch: typeof fetch }).fetch = orig;
    }
    expect(await platform.secrets.get(`source:${e.id}:vals`)).toBeUndefined();
    expect(await platform.kv.get(`src:${e.id}:keys`)).toBeUndefined();
    expect(await platform.kv.get(`src:${e.id}:live#`)).toBeUndefined();
  });
});

describe('the corpus over HTTP', () => {
  it('syncs every corpus playlist', { timeout: 30_000 }, async () => {
    for (const name of [
      '01-bom-crlf',
      '03-comma-in-name',
      '06-extgrp',
      '09-catchup',
      '14-kodiprop',
      '17-missing-extm3u-unquoted',
      '19-unicode-long',
      '20-cr-only',
    ]) {
      const src = await openSource(await add({ url: `${m.url}/lists/${name}.m3u` }));
      await src.sync!(signal());
      const stored = async (k: string): Promise<number> => ((await kvGetRows(src.entry.id, k)) ?? []).length;
      const n = (await stored('live')) + (await stored('movies')) + (await stored('series'));
      expect(n, name).toBeGreaterThan(0);
    }
  });
});
