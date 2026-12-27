// Stalker portals against the IPTV mock: the typed identity only, sign-in, lists, create_link only in stream().
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { platform } from '@monktv/platform';
import { StreamError } from '@monktv/player/types';
import { addSource, kindAvailable, openSource, sourceInput, SourceError } from '../src/index';
import type { Source } from '../src/index';
import { add, allChannels, kvWrites, signal, startIptvMock } from './helpers';
import type { Mock } from './helpers';

/** The IPTV mock's MAC (fixtures/iptv/lib/stalker.ts): the generator is Node code, outside this package's tsconfig. */
const STALKER_MAC = '00:1A:79:12:34:56';

let m: Mock;
beforeAll(async () => {
  m = await startIptvMock();
});
afterAll(async () => {
  expect(
    kvWrites.filter(
      (w) => w.toUpperCase().indexOf(STALKER_MAC) >= 0 || w.toUpperCase().indexOf(encodeURIComponent(STALKER_MAC)) >= 0,
    ),
  ).toEqual([]);
  await m.close();
});
beforeEach(() => m.reset());

const reason = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'ok',
    (e: SourceError | StreamError) => e.reason,
  );
const calls = (action: string): number => m.stats().apiByAction[`stalker:${action}`] ?? 0;
/** Channels whose command is already the stream (every third row of the fixture, no temporary-link flag). */
const direct = (): Set<string> => {
  const out = new Set<string>();
  for (let i = 0; i < 60; i += 3) out.add(String(m.fixture().catalog.liveRow!(i).stream_id));
  return out;
};
const web = (on: boolean): void => {
  (platform as { webSecurity: boolean }).webSecurity = on;
};

describe('adding', () => {
  it('a portal address asks for the MAC without any request', async () => {
    expect(await addSource({ url: `${m.url}/stalker_portal/c/` }, signal())).toEqual({ needs: ['mac'] });
    expect(m.stats().requests).toEqual([]);
  });

  it('web builds refuse portals before any request', async () => {
    expect(kindAvailable('stalker')).toBe(true);
    web(true);
    try {
      expect(kindAvailable('stalker')).toBe(false);
      expect(kindAvailable('xtream')).toBe(true);
      expect(await reason(addSource({ url: `${m.url}/stalker_portal/c/`, mac: STALKER_MAC }, signal()))).toBe(
        'app-only',
      );
      // Without a MAC too: refused, not asked for one.
      expect(await reason(addSource({ url: `${m.url}/stalker_portal/c/` }, signal()))).toBe('app-only');
    } finally {
      web(false);
    }
    expect(m.stats().requests).toEqual([]);
  });

  it('signs in with the typed MAC (also a bare address), and never asks for a link', async () => {
    expect(
      await add({ url: `${m.url}/stalker_portal/c/`, mac: STALKER_MAC.replace(/:/g, '').toLowerCase() }),
    ).toMatchObject({ kind: 'stalker', name: 'Portal' }); // localhost has no brand; never the host and port
    expect(m.stats().apiByAction).toEqual({ 'stalker:stb.handshake': 1, 'stalker:stb.get_profile': 1 });
    expect((await add({ url: m.url, mac: STALKER_MAC })).kind).toBe('stalker');
  });

  it('its form gets back the address with its device ids, and the MAC', async () => {
    const url = `${m.url}/stalker_portal/c?sn=AB%2F1&device_id=D1`;
    expect(await sourceInput(await add({ url, mac: STALKER_MAC }))).toEqual({ url, mac: STALKER_MAC });
  });

  it('a pasted portal stream link becomes the portal, without opening the stream', async () => {
    expect((await add({ url: `${m.url}/play/live.php?mac=${STALKER_MAC}&stream=10001&extension=ts` })).kind).toBe(
      'stalker',
    );
    expect(m.stats().streamOpens).toBe(0);
    expect(m.stats().requests.every((r) => r.cls === 'stalker')).toBe(true);
  });

  it('a wrong MAC, a blocked account and a required login are refused', async () => {
    expect(await reason(addSource({ url: `${m.url}/c/`, mac: '00:1A:79:00:00:01' }, signal()))).toBe('auth');
    expect(await reason(addSource({ url: `${m.url}/x/profile=1/c/`, mac: STALKER_MAC }, signal()))).toBe('expired');
    expect(await reason(addSource({ url: `${m.url}/x/login=1/c/`, mac: STALKER_MAC }, signal()))).toBe('auth');
    expect((await add({ url: `${m.url}/x/login=1/c/`, mac: STALKER_MAC, user: 'stbuser', pass: 'stbpass' })).kind).toBe(
      'stalker',
    );
  });
});

describe('a synced portal', { timeout: 30_000 }, () => {
  let src: Source;
  let episode = '';
  beforeAll(async () => {
    src = await openSource(await add({ url: `${m.url}/stalker_portal/c/`, mac: STALKER_MAC }));
    await src.sync!(signal());
    expect(calls('itv.create_link') + calls('vod.create_link')).toBe(0);
    expect(m.stats().streamOpens).toBe(0);
  }, 30_000);

  it('lists channels with their genres', async () => {
    const ch = await allChannels(src);
    expect(ch.length).toBeGreaterThan(30);
    expect(ch[0]).toMatchObject({
      id: expect.stringMatching(/^\d+$/),
      name: expect.any(String),
      number: expect.any(Number),
    });
  });

  it('finds a film by tmdb id and a show by title', async () => {
    const cat = m.fixture().catalog;
    let j = 0;
    while (!(Number(cat.vodRow!(j, 0).tmdb) > 0)) j++;
    const r = cat.vodRow!(j, 0);
    const c = await src.find(
      { type: 'movie', tmdb: Number(r.tmdb), titles: [String(r.title)], year: Number(r.year) },
      signal(),
    );
    expect(c[0]).toMatchObject({ key: `m:${r.stream_id}`, sure: true });
    const show = cat.seriesName!(0) as unknown as { title: string };
    const e = await src.find({ type: 'series', titles: [show.title], season: 1, episode: 1 }, signal());
    // The same show as a series and among the films (is_series), each with its own seasons.
    expect(e.map((c) => c.group)).toEqual([`v:s${cat.seriesRow!(0).series_id}`, `s:${cat.seriesRow!(0).series_id}`]);
    episode = e[1]!.key;
  });

  it('stream() asks for a new link every time and sends only the User-Agent', async () => {
    const temp = (await allChannels(src)).filter((c) => !direct().has(c.id))[0]!;
    const a = await src.stream(temp.id, signal());
    expect(a).toEqual({
      url: expect.stringMatching(new RegExp(`^${m.url}/live/stbuser/stbpass/${temp.id}\\.ts\\?play_token=`)),
      format: 'ts',
      live: true,
      headers: { 'User-Agent': expect.stringMatching(/MAG200/) },
    });
    await src.stream(temp.id, signal());
    expect(calls('itv.create_link')).toBe(2);
    const film = await src.stream(`m:${m.fixture().catalog.vodRow!(0, 0).stream_id}`, signal());
    expect(film).toMatchObject({ format: expect.stringMatching(/^(mp4|mkv|other)$/), live: false });
    const ep = await src.stream(episode, signal());
    expect(ep.url).toMatch(/\/movie\/stbuser\/stbpass\/\d+-0\.\w+\?play_token=/);
    expect(calls('vod.create_link')).toBe(2);
    expect(m.stats().streamOpens).toBe(0);
  });

  it('names episodes after their show, even when one was played before any search', async () => {
    const other = await openSource(await add({ url: `${m.url}/stalker_portal/c/`, mac: STALKER_MAC }));
    await other.sync!(signal());
    await other.stream(episode, signal());
    const show = m.fixture().catalog.seriesName!(0) as unknown as { title: string };
    const e = await other.find({ type: 'series', titles: [show.title], season: 1, episode: 1 }, signal());
    expect(e.length).toBe(2);
    for (const c of e) expect(c.label.indexOf(show.title)).toBe(0);
  });

  it('plays a direct link as it is, without create_link', async () => {
    const xui = (await allChannels(src)).filter((c) => direct().has(c.id))[0]!;
    const s = await src.stream(xui.id, signal());
    expect(s.url).toBe(`${m.url}/play/live.php?mac=${encodeURIComponent(STALKER_MAC)}&stream=${xui.id}&extension=ts`);
    expect(s.format).toBe('ts');
    expect(calls('itv.create_link')).toBe(0);
  });
});

describe('commands with a login in them', { timeout: 30_000 }, () => {
  it('are stored sealed and played as given', async () => {
    const link = 'http://cdn.example.test/live/xuser/xpass/77.ts?token=tok123';
    const orig = platform.fetch;
    (platform as { fetch: typeof fetch }).fetch = async (u, i) => {
      const res = await orig(u, i);
      if (!/action=get_all_channels/.test(String(u))) return res;
      const j = (await res.json()) as { js: { data: Array<Record<string, unknown>> } };
      Object.assign(j.js.data[0]!, {
        cmd: `ffmpeg ${link}`,
        use_http_tmp_link: 0,
        wowza_tmp_link: 0,
        flussonic_tmp_link: 0,
        nginx_secure_link: 0,
      });
      return new Response(JSON.stringify(j), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    let src: Source;
    try {
      src = await openSource(await add({ url: `${m.url}/stalker_portal/c/`, mac: STALKER_MAC }));
      await src.sync!(signal());
    } finally {
      (platform as { fetch: typeof fetch }).fetch = orig;
    }
    expect(kvWrites.filter((w) => /xpass|tok123/.test(w))).toEqual([]);
    const ch = (await allChannels(src))[0]!;
    expect((await src.stream(ch.id, signal())).url).toBe(link);
  });
});

describe('a list above 32 MB', { timeout: 60_000 }, () => {
  it('get_all_channels is read as it arrives, row by row', async () => {
    const n = 120_000,
      pad = 'x'.repeat(200);
    const enc = new TextEncoder();
    const orig = platform.fetch;
    let sent = 0;
    (platform as { fetch: typeof fetch }).fetch = async (u, i) => {
      const res = await orig(u, i);
      if (!/action=get_all_channels/.test(String(u))) return res;
      await res.body?.cancel();
      let k = 0;
      const body = new ReadableStream<Uint8Array>({
        pull(c) {
          if (k > n) return c.close();
          let t = k ? '' : '{"js":{"total_items":' + n + ',"max_page_items":' + n + ',"data":[';
          for (const end = Math.min(n, k + 1000); k < end; k++)
            t += `${k ? ',' : ''}{"id":"${k + 1}","name":"Channel ${k + 1}","number":"${k + 1}","cmd":"ffrt http://localhost/ch/${k + 1}","descr":"${pad}"}`;
          if (k === n) {
            t += ']}}';
            k++;
          }
          const b = enc.encode(t);
          sent += b.length;
          c.enqueue(b);
        },
      });
      return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    let src: Source;
    try {
      src = await openSource(await add({ url: `${m.url}/stalker_portal/c/`, mac: STALKER_MAC }));
      await src.sync!(signal());
    } finally {
      (platform as { fetch: typeof fetch }).fetch = orig;
    }
    expect(sent).toBeGreaterThan(32 * 1024 * 1024);
    const ch = await allChannels(src);
    expect(ch).toHaveLength(n);
    expect(ch[n - 1]).toMatchObject({ id: String(n), name: `Channel ${n}`, number: n });
    expect(calls('itv.get_ordered_list')).toBe(0);
  });
});

describe('link refusals', { timeout: 30_000 }, () => {
  it('a refused link is "refused" and is not asked again', async () => {
    const src = await openSource(await add({ url: `${m.url}/x/link=nothing_to_play/c/`, mac: STALKER_MAC }));
    await src.sync!(signal());
    const ch = (await allChannels(src)).filter((c) => !direct().has(c.id))[0]!;
    m.reset();
    expect(await reason(src.stream(ch.id, signal()))).toBe('refused');
    expect(calls('itv.create_link')).toBe(1);
  });

  it('a link that would take the MAC to another server is refused without naming that server', async () => {
    const src = await openSource(await add({ url: `${m.url}/x/link=away/c/`, mac: STALKER_MAC }));
    await src.sync!(signal());
    const ch = (await allChannels(src)).filter((c) => !direct().has(c.id))[0]!;
    const e = (await src.stream(ch.id, signal()).catch((x: unknown) => x)) as StreamError;
    expect(e).toMatchObject({ reason: 'refused' });
    expect(e.detail).toMatch(/another server/);
    expect(e.detail).not.toMatch(/example|http|:\/\/|\d+\.\d+/);
  });
});
