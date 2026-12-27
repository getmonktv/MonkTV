// Xtream against the IPTV mock: add, sync, find, stream, the account count, fallbacks and refusals.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { platform } from '@monktv/platform';
import { StreamError } from '@monktv/player/types';
import { addSource, openSource, removeSource, sourceInput, SourceError } from '../src/index';
import type { Source, SyncProgress } from '../src/index';
import { add, allChannels, kvWrites, leaked, P, PE, signal, startIptvMock, U } from './helpers';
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
    (e: SourceError | StreamError) => e.reason,
  );
const streamRequests = (): number => m.stats().streamOpens;

describe('addSource', () => {
  it('server and login: one API request, no stream', async () => {
    const e = await add({ url: m.url.replace('http://', ''), user: U, pass: P });
    // Named by the host's brand, and localhost has none: never the host and port, which sit next to the login.
    expect(e).toMatchObject({ kind: 'xtream', name: 'Xtream', enabled: true });
    expect(m.stats().apiByAction).toEqual({ auth: 1 });
    expect(streamRequests()).toBe(0);
  });

  it('a pasted stream link becomes Xtream without opening the stream', async () => {
    expect((await add({ url: `${m.url}/live/${U}/${PE}/10001.ts` })).kind).toBe('xtream');
    expect((await add({ url: `${m.url}/${U}/${PE}/10001` })).kind).toBe('xtream');
    expect(streamRequests()).toBe(0);
    expect(m.stats().requests.every((r) => r.cls === 'player_api')).toBe(true);
  });

  it('its form gets back the server, the sign-in and the one link; saved again, the playlist link stays', async () => {
    const list = `${m.url}/get.php?username=${U}&password=${PE}&type=m3u_plus&output=ts`;
    const typed = await sourceInput(await add({ url: m.url, user: U, pass: P }));
    expect(typed).toEqual({ url: m.url, user: U, pass: P, whole: list });
    const own = `${list}&key=own`;
    const e = await add({ url: own });
    const { url, user, pass, whole } = await sourceInput(e);
    expect({ url, user, pass, whole }).toEqual({ url: m.url, user: U, pass: P, whole: own });
    await addSource({ url, user, pass, kind: 'xtream' }, signal(), e.id);
    expect((await sourceInput(e)).whole).toBe(own);
  });

  it('a bare address asks for the login without any request', async () => {
    expect(await addSource({ url: m.url }, signal())).toEqual({ needs: ['user', 'pass'] });
    expect(m.stats().requests).toEqual([]);
  });

  it('wrong login, expired account, rate limit', async () => {
    expect(await reason(addSource({ url: `${m.url}/x/auth=0`, user: U, pass: P }, signal()))).toBe('auth');
    expect(await reason(addSource({ url: `${m.url}/x/status=Expired`, user: U, pass: P }, signal()))).toBe('expired');
    expect(await reason(addSource({ url: `${m.url}/x/rate=429`, user: U, pass: P }, signal()))).toBe('unreachable');
    expect(await reason(addSource({ url: `${m.url}/lists/nothing`, user: U, pass: P }, signal()))).toBe('not-a-source');
  });

  it('follows a panel that redirects to another host', async () => {
    expect((await add({ url: `${m.url}/x/redirect=cross-host`, user: U, pass: P })).kind).toBe('xtream');
  });
});

describe('a synced panel', () => {
  let src: Source;
  beforeAll(async () => {
    src = await openSource(await add({ url: m.url, user: U, pass: P }));
    const seen: SyncProgress[] = [];
    await src.sync!(signal(), (p) => seen.push(p));
    // How far it is never goes back, and ends at 100 % (core/progress has the rest).
    expect(seen.map((p) => p.ratio)).toEqual(seen.map((p) => p.ratio).sort((a, b) => a - b));
    expect(seen[seen.length - 1]!.ratio).toBe(1);
  });

  it('lists channels with stable numeric ids, without separators', async () => {
    const ch = await allChannels(src);
    const cat = m.fixture().catalog;
    expect(ch.length).toBeGreaterThan(250);
    for (const c of ch.slice(0, 20)) expect(c.id).toBe(String(cat.liveRow!(c.number! - 1).stream_id));
    expect(ch.some((c) => /-{4,}/.test(c.name))).toBe(false);
    expect(ch.some((c) => c.catchupDays! > 0)).toBe(true);
  });

  it('has a guide for channels with an epg id', async () => {
    const g = (await src.guide!(signal()))!;
    const now = Math.floor(Date.now() / 1000);
    const ch = await allChannels(src);
    // Programmes stay in storage until a channel's page is read.
    expect(g.nowNext(ch[0]!.id, now)).toBeUndefined();
    await g.load(ch.map((c) => c.id));
    const onAir = ch.filter((c) => g.nowNext(c.id, now)?.[0]);
    expect(onAir.length).toBeGreaterThan(5);
    const w = g.window(onAir[0]!.id, now - 3600, now + 3600)!;
    for (let i = 1; i < w.length; i++) expect(w[i]!.start).toBeGreaterThanOrEqual(w[i - 1]!.end);
    // Descriptions are read from the stored text pages, one programme at a time.
    expect(Object.keys(w[0]!)).toEqual(['start', 'end', 'title']);
    const texts = await Promise.all(onAir.map((c) => g.description(c.id, g.nowNext(c.id, now)![0]!.start)));
    expect(texts.filter((d) => d && d.length > 10).length).toBeGreaterThan(3);
    // Its status: the panel's own guide, some channels with programmes of all of them, no link kept.
    const st = (await src.guideStatus!())!;
    expect(st).toMatchObject({ from: 'panel', own: true, guide: { channels: ch.length } });
    expect(st.guide!.matched).toBeGreaterThan(5);
    expect(st.guide!.until).toBeGreaterThan(now);
    expect(JSON.stringify(st)).not.toMatch(/http|xmltv/);
  });

  it('finds a movie by tmdb id, and by exact title and year', async () => {
    const cat = m.fixture().catalog;
    let byId: Record<string, unknown> | undefined, byName: Record<string, unknown> | undefined;
    for (let j = 0; j < cat.vod.unique && (!byId || !byName); j++) {
      const r = cat.vodRow!(j, 0);
      if (!byId && Number(r.tmdb) > 0) byId = r;
      if (!byName && !Number(r.tmdb) && /^[A-Za-z ]+$/.test(String(r.title))) byName = r;
    }
    const a = await src.find(
      { type: 'movie', tmdb: Number(byId!.tmdb), titles: [String(byId!.title)], year: Number(byId!.year) },
      signal(),
    );
    expect(a[0]).toMatchObject({
      key: `m:${byId!.stream_id}.${byId!.container_extension}`,
      sure: true,
      label: byId!.name,
    });
    const b = await src.find({ type: 'movie', titles: [String(byName!.title)], year: Number(byName!.year) }, signal());
    expect(b.map((c) => c.key)).toContain(`m:${byName!.stream_id}.${byName!.container_extension}`);
    expect(await src.find({ type: 'movie', titles: ['No Such Film Anywhere'], year: 1990 }, signal())).toEqual([]);
  });

  it("orders a film's copies by what get_vod_info says, best first, and asks it once", async () => {
    const cat = m.fixture().catalog;
    // A film with a 4K copy and another copy of the same title and year.
    let pair: Array<Record<string, unknown>> | undefined;
    const seen = new Map<string, Record<string, unknown>>();
    for (let j = 0; j < cat.vod.unique && !pair; j++) {
      const r = cat.vodRow!(j, 0);
      const k = `${r.title}|${r.year}|${r.tmdb}`;
      const o = seen.get(k);
      if (o && String(o.name).endsWith(' 4K') !== String(r.name).endsWith(' 4K')) pair = [o, r];
      else seen.set(k, r);
    }
    const [a] = pair!;
    const q = { type: 'movie' as const, titles: [String(a!.title)], year: Number(a!.year), tmdb: Number(a!.tmdb) || 0 };
    const before = m.stats().requests.length;
    const found = await src.find(q, signal());
    expect(found.length).toBeGreaterThan(1);
    const top = found[0]!;
    expect(top.label).toMatch(/ 4K$/);
    expect(top).toMatchObject({ resolution: 2160, videoCodec: 'HEVC', hdr: 'HDR10', audio: 'EAC3', channels: 6 });
    expect(top.tags!.slice(0, 4)).toEqual(['4K', 'HDR10', 'HEVC', 'EAC3 5.1']);
    expect(found[1]!.resolution).toBeLessThan(2160);
    const asked = m
      .stats()
      .requests.slice(before)
      .filter((r) => r.action === 'get_vod_info').length;
    expect(asked).toBe(Math.min(found.length, 6));
    expect(m.stats().streamOpens).toBe(0);
    await src.find(q, signal());
    expect(
      m
        .stats()
        .requests.slice(before)
        .filter((r) => r.action === 'get_vod_info').length,
    ).toBe(asked);
    expect(JSON.stringify(found)).not.toMatch(/http|password|player_api/);
  });

  it('says whether it has a film or a series from the stored index alone', async () => {
    const cat = m.fixture().catalog;
    let j = 0;
    while (!(Number(cat.vodRow!(j, 0).tmdb) > 0)) j++;
    const film = cat.vodRow!(j, 0);
    const asked = m.stats().requests.length;
    // By TMDB id whatever the name (a catalog in another language), by name without one.
    expect(await src.has!({ type: 'movie', tmdb: Number(film.tmdb), titles: ['Altro titolo'] })).toBe(true);
    expect(await src.has!({ type: 'movie', titles: [String(film.title)] })).toBe(true);
    expect(await src.has!({ type: 'movie', tmdb: 999999999, titles: ['No Such Film Anywhere'] })).toBe(false);
    expect(await src.has!({ type: 'series', titles: [String(cat.seriesName!(0).title)] })).toBe(true);
    expect(await src.has!({ type: 'series', titles: ['No Such Show Anywhere'] })).toBe(false);
    expect(m.stats().requests.length).toBe(asked);
  });

  it('finds an episode, reading get_series_info once per series', async () => {
    const cat = m.fixture().catalog;
    let s = 0;
    while (!(Number(cat.seriesRow!(s).tmdb) > 0)) s++;
    const row = cat.seriesRow!(s);
    const q = {
      type: 'series' as const,
      tmdb: Number(row.tmdb),
      titles: [String(cat.seriesName!(s).title)],
      season: 1,
      episode: 1,
    };
    const first = await src.find(q, signal());
    expect(first[0]).toMatchObject({
      key: expect.stringMatching(/^e:\d+\.\w+$/),
      group: `s:${row.series_id}`,
      sure: true,
    });
    await src.find(q, signal());
    const again = await openSource(src.entry);
    await again.find(q, signal());
    expect(m.stats().apiByAction.get_series_info).toBe(1);
  });

  it('reads seasons numbered from 0, which come as a list of lists, and asks again a series that came empty', async () => {
    const cat = m.fixture().catalog;
    // Not the series of the other test: its episodes are kept.
    let s = 0;
    while (!(Number(cat.seriesRow!(s).tmdb) > 0)) s++;
    while (!(Number(cat.seriesRow!(++s).tmdb) > 0));
    const q = {
      type: 'series' as const,
      tmdb: Number(cat.seriesRow!(s).tmdb),
      titles: [String(cat.seriesName!(s).title)],
    };
    const ep = (id: number, n: number) => ({ id, episode_num: n, title: `Ep ${id}`, container_extension: 'mkv' });
    const orig = platform.fetch;
    let episodes: unknown = [];
    (platform as { fetch: typeof fetch }).fetch = async (u, i) =>
      /get_series_info/.test(String(u)) ? Response.json({ episodes }) : orig(u, i);
    try {
      expect(await src.find({ ...q, season: 1, episode: 2 }, signal())).toEqual([]);
      episodes = [[ep(901, 1)], [ep(911, 1), ep(912, 2)]];
      expect((await src.find({ ...q, season: 1, episode: 2 }, signal())).map((c) => c.key)).toEqual(['e:912.mkv']);
      expect(await src.find({ ...q, season: 2, episode: 1 }, signal())).toEqual([]);
    } finally {
      (platform as { fetch: typeof fetch }).fetch = orig;
    }
  });

  it('builds the stream without asking the panel anything', async () => {
    const id = (await allChannels(src))[3]!.id;
    const a = await src.stream(id, signal(), { ts: true });
    expect(a).toEqual({ url: `${m.url}/live/${U}/${PE}/${id}.ts`, format: 'ts', live: true });
    // A device that does not play MPEG-TS gets the panel's HLS.
    expect(await src.stream(id, signal())).toEqual({
      url: `${m.url}/live/${U}/${PE}/${id}.m3u8`,
      format: 'hls',
      live: true,
    });
    expect(await src.stream('m:1000001.mkv', signal())).toEqual({
      url: `${m.url}/movie/${U}/${PE}/1000001.mkv`,
      format: 'mkv',
      live: false,
    });
    expect(m.stats().apiByAction).toEqual({});
    expect(streamRequests()).toBe(0);
  });

  it('builds catch-up in server time and refuses programmes that have not started', async () => {
    const now = Math.floor(Date.now() / 1000);
    const s = await src.stream('10001', signal(), {
      catchup: { start: now - 7200, end: now - 5400, title: 'x' },
      ts: true,
    });
    expect(s.url).toMatch(
      new RegExp(`^${m.url}/timeshift/${U}/${PE.replace(/%/g, '%')}/30/\\d{4}-\\d\\d-\\d\\d:\\d\\d-\\d\\d/10001\\.ts$`),
    );
    expect(s.live).toBe(false);
    const res = await fetch(s.url);
    expect(res.status).toBe(200);
    await res.body!.cancel();
    expect(
      await reason(src.stream('10001', signal(), { catchup: { start: now + 3600, end: now + 7200, title: 'x' } })),
    ).toBe('not-found');
  });

  it('removeSource wipes every value', async () => {
    const from = kvWrites.length;
    const tmp = await openSource(await add({ url: m.url, user: U, pass: P }));
    await tmp.sync!(signal());
    const prefix = `src:${tmp.entry.id}:`;
    const keys = kvWrites
      .slice(from)
      .map((w) => w.slice(0, w.indexOf('=')))
      .filter((k) => k.indexOf(prefix) === 0);
    for (const k of ['live#', 'live#1.0', 'movies#1.0', 'series#1.0', 'guide#1.0', 'clock', 'keys'])
      expect(keys).toContain(prefix + k);
    await removeSource(tmp.entry.id);
    for (const k of keys) expect(await platform.kv.get(k)).toBeUndefined();
    expect(await platform.secrets.get(`source:${tmp.entry.id}`)).toBeUndefined();
  });
});

describe('connections', () => {
  /** Opens a built stream the way the player does, and holds it. */
  const hold = async (url: string): Promise<AbortController> => {
    const held = new AbortController();
    const res = await fetch(url, { signal: held.signal });
    await res.body!.getReader().read();
    return held;
  };
  const api = (): number => m.stats().apiByAction.auth ?? 0;

  it('counts our closed stream while the panel still does; stream() asks nothing', async () => {
    const src = await openSource(await add({ url: `${m.url}/x/maxcons=1;tslag=8000`, user: U, pass: P }));
    // Zap: the player closed the stream (confirmed). The panel still counts it, and nothing tells whose it is.
    (await hold((await src.stream('10001', signal(), { ts: true })).url)).abort();
    expect(await src.inUse!(signal())).toEqual({ active: 1, max: 1 });
    const calls = api();
    expect((await src.stream('10002', signal(), { ts: true })).url).toBe(
      `${m.url}/x/maxcons=1;tslag=8000/live/${U}/${PE}/10002.ts`,
    );
    expect(api()).toBe(calls);
    expect(m.stats().streamOpens).toBe(1);
  });

  it('counts a connection someone else holds', async () => {
    const src = await openSource(await add({ url: `${m.url}/x/maxcons=1`, user: U, pass: P }));
    const other = await hold(`${m.url}/live/${U}/${PE}/10009.ts`);
    try {
      expect(await src.inUse!(signal())).toEqual({ active: 1, max: 1 });
    } finally {
      other.abort();
    }
  });

  it('counts the streams in use with storage full (a VIDAA U6 TV): the account row is a copy, not a step of Play', async () => {
    const src = await openSource(await add({ url: m.url, user: U, pass: P }));
    const set = platform.kv.set;
    platform.kv.set = async () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    try {
      expect(await src.inUse!(signal())).toEqual({ active: 0, max: 3 });
    } finally {
      platform.kv.set = set;
    }
  });

  it('counts nothing once the panel let the closed stream go', async () => {
    const src = await openSource(await add({ url: `${m.url}/x/maxcons=1;tslag=300`, user: U, pass: P }));
    (await hold((await src.stream('10001', signal(), { ts: true })).url)).abort();
    // The test only: wait for the mock's lag to pass.
    let u = await src.inUse!(signal());
    for (let i = 0; i < 40 && u?.active; i++) {
      await new Promise((r) => setTimeout(r, 50));
      u = await src.inUse!(signal());
    }
    expect(u).toEqual({ active: 0, max: 1 });
  });

  it('a rejected or expired login is refused', async () => {
    const e = await add({ url: m.url, user: U, pass: P });
    const src = await openSource(e);
    for (const base of [`${m.url}/x/auth=0`, `${m.url}/x/status=Expired`]) {
      await platform.secrets.set(`source:${e.id}`, JSON.stringify({ base, user: U, pass: P }));
      const err = await src.inUse!(signal()).then(
        () => undefined,
        (x: unknown) => x,
      );
      expect(err).toBeInstanceOf(StreamError);
      expect(err).toMatchObject({ reason: 'refused' });
    }
  });

  it('says nothing when the panel does not report a limit', async () => {
    const src = await openSource(await add({ url: m.url, user: U, pass: P }));
    const orig = platform.fetch;
    (platform as { fetch: typeof fetch }).fetch = async (u, i) => {
      const res = await orig(u, i);
      if (!/player_api/.test(String(u))) return res;
      const j = (await res.json()) as { user_info: Record<string, unknown> };
      delete j.user_info.max_connections;
      return new Response(JSON.stringify(j), { headers: { 'content-type': 'application/json' } });
    };
    try {
      expect(await src.inUse!(signal())).toBeUndefined();
    } finally {
      (platform as { fetch: typeof fetch }).fetch = orig;
    }
  });
});

describe('fallbacks and refusals during sync', { timeout: 30_000 }, () => {
  it('splits a bulk list the panel cannot send (512) into categories', async () => {
    const src = await openSource(await add({ url: `${m.url}/x/bulk=512`, user: U, pass: P }));
    await src.sync!(signal());
    expect((await allChannels(src)).length).toBeGreaterThan(250);
    expect(m.stats().apiByAction.get_live_streams).toBeGreaterThan(1);
  });

  it('keeps the stored list when the connection drops while the new one arrives', async () => {
    const src = await openSource(await add({ url: m.url, user: U, pass: P }));
    await src.sync!(signal());
    const before = (await allChannels(src)).length;
    const orig = platform.fetch;
    // With categories to fall back to, and with a panel that gives none.
    for (const categories of [true, false]) {
      let down = false;
      (platform as { fetch: typeof fetch }).fetch = async (u, i) => {
        if (down) throw new TypeError('no network');
        if (!categories && /get_live_categories/.test(String(u))) return Response.json([]);
        const res = await orig(u, i);
        if (!/get_live_streams/.test(String(u))) return res;
        down = true;
        const text = await res.text();
        return new Response(text.slice(0, text.length / 10));
      };
      try {
        expect(await reason(src.sync!(signal()))).toBe('unreachable');
      } finally {
        (platform as { fetch: typeof fetch }).fetch = orig;
      }
      expect((await allChannels(src)).length).toBe(before);
    }
  });

  it("gives a film's copies after 4 s, with the details a slow panel gave by then", async () => {
    const src = await openSource(await add({ url: m.url, user: U, pass: P }));
    const films = [1, 2, 3, 4, 5, 6].map((n) => ({
      stream_id: n,
      name: 'Big Film (2019)',
      container_extension: 'mkv',
    }));
    const orig = platform.fetch;
    const stop = new AbortController();
    let asked = 0;
    (platform as { fetch: typeof fetch }).fetch = (u, i) => {
      if (/get_vod_streams/.test(String(u))) return Promise.resolve(Response.json(films));
      if (!/get_vod_info/.test(String(u))) return orig(u, i);
      asked++;
      return new Promise((resolve, reject) => {
        setTimeout(() => resolve(Response.json({ info: { video: { codec_name: 'hevc', height: 1080 } } })), 1500);
        i!.signal!.addEventListener('abort', () => reject(new Error('aborted')));
      });
    };
    try {
      await src.sync!(signal());
      vi.useFakeTimers();
      const q = { type: 'movie' as const, titles: ['Big Film'], year: 2019 };
      let found: Array<string | undefined> = [];
      void src.find(q, stop.signal).then(
        (list) => (found = list.map((c) => c.videoCodec)),
        () => undefined,
      );
      await vi.advanceTimersByTimeAsync(4000);
      expect(found).toEqual(['HEVC', 'HEVC', undefined, undefined, undefined, undefined]);
      expect(asked).toBe(3);
    } finally {
      stop.abort();
      vi.useRealTimers();
      (platform as { fetch: typeof fetch }).fetch = orig;
    }
  });

  it('category by category: a drop at the end keeps the stored list, one broken category is left out', async () => {
    const src = await openSource(await add({ url: m.url, user: U, pass: P }));
    const orig = platform.fetch;
    const sync = async (answer: (url: string, category: string | undefined) => 'ok' | 'drop' | 'refuse') => {
      (platform as { fetch: typeof fetch }).fetch = async (u, i) => {
        const url = String(u);
        const cat = /get_live_streams/.test(url) ? (/category_id=([^&]+)/.exec(url)?.[1] ?? '') : undefined;
        const how = cat === '' ? 'refuse' : answer(url, cat);
        if (how === 'drop') throw new TypeError('no network');
        return how === 'refuse' ? new Response('', { status: 500 }) : orig(u, i);
      };
      try {
        return await reason(src.sync!(signal()));
      } finally {
        (platform as { fetch: typeof fetch }).fetch = orig;
      }
    };
    const cats: string[] = [];
    expect(await sync((_u, c) => (c && !cats.includes(c) && cats.push(c), 'ok'))).toBe('ok');
    const before = await allChannels(src);
    expect(cats.length).toBeGreaterThan(3);

    const last = cats[cats.length - 1];
    let down = false;
    expect(await sync((_u, c) => ((down ||= c === last), down ? 'drop' : 'ok'))).toBe('unreachable');
    expect((await allChannels(src)).length).toBe(before.length);

    // A category that fails once is asked again; one that always fails is the panel's own.
    let once = true;
    expect(await sync((_u, c) => (c === cats[1] && once ? ((once = false), 'drop') : 'ok'))).toBe('ok');
    expect((await allChannels(src)).length).toBe(before.length);
    expect(await sync((_u, c) => (c === cats[1] ? 'refuse' : 'ok'))).toBe('ok');
    const without = (await allChannels(src)).length;
    expect(without).toBeGreaterThan(0);
    expect(without).toBeLessThan(before.length);
  });

  it('uses the panel playlist when the API fails, with the same channel ids', async () => {
    const xt = await openSource(await add({ url: m.url, user: U, pass: P }));
    await xt.sync!(signal());
    const viaApi = (await allChannels(xt)).map((c) => c.id);
    const fb = await openSource(await add({ url: `${m.url}/get.php?username=${U}&password=${PE}&type=m3u_plus` }));
    expect(fb.entry.kind).toBe('xtream');
    const orig = platform.fetch;
    (platform as { fetch: typeof fetch }).fetch = (u, i) =>
      /player_api/.test(String(u)) ? Promise.resolve(new Response('busy', { status: 500 })) : orig(u, i);
    try {
      await fb.sync!(signal());
    } finally {
      (platform as { fetch: typeof fetch }).fetch = orig;
    }
    const viaM3u = (await allChannels(fb)).map((c) => c.id);
    expect(viaM3u.length).toBeGreaterThan(250);
    expect(viaM3u.filter((id) => viaApi.indexOf(id) < 0)).toEqual([]);
    const s = await fb.stream(viaM3u[0]!, signal(), { ts: true });
    expect(s.url).toBe(`${m.url}/live/${U}/${PE}/${viaM3u[0]}.ts`);
  });

  it('stops asking a host that rate-limits (Retry-After), without another request', async () => {
    const src = await openSource(await add({ url: `${m.url}/x/rate=429;after=1;retry=120`, user: U, pass: P }));
    expect(await reason(src.sync!(signal()))).toBe('unreachable');
    const n = m.stats().requests.length;
    expect(await reason(src.sync!(signal()))).toBe('unreachable');
    expect(m.stats().requests.length).toBe(n);
  });

  it('a login refusal blocks the sync, not Play, and re-entering the login clears it', async () => {
    const e = await add({ url: m.url, user: U, pass: P });
    const src = await openSource(e);
    const orig = platform.fetch;
    (platform as { fetch: typeof fetch }).fetch = (u, i) =>
      /player_api/.test(String(u)) ? Promise.resolve(new Response('no', { status: 403 })) : orig(u, i);
    try {
      expect(await reason(src.sync!(signal()))).toBe('auth');
    } finally {
      (platform as { fetch: typeof fetch }).fetch = orig;
    }
    expect(await reason(src.sync!(signal()))).toBe('auth');
    expect(await reason(src.stream('10001', signal()))).toBe('ok');
    expect('entry' in (await addSource({ url: m.url, user: U, pass: P }, signal(), e.id))).toBe(true);
    expect(await reason((await openSource(e)).sync!(signal()))).toBe('ok');
  });

  it('a panel that refuses its guide still gives the episodes of a series', async () => {
    const src = await openSource(await add({ url: m.url, user: U, pass: P }));
    const orig = platform.fetch;
    (platform as { fetch: typeof fetch }).fetch = (u, i) =>
      /xmltv\.php/.test(String(u)) ? Promise.resolve(new Response('no', { status: 403 })) : orig(u, i);
    try {
      await src.sync!(signal());
    } finally {
      (platform as { fetch: typeof fetch }).fetch = orig;
    }
    expect(await src.guideStatus!()).toMatchObject({ error: 'refused' });
    const s = m.fixture().catalog.seriesName!(0);
    const q = { type: 'series' as const, titles: [String(s.title)], year: Number(s.year), season: 1, episode: 1 };
    expect((await src.find(q, signal())).length).toBeGreaterThan(0);
  });

  it('an expired account fails the sync and the account check, not the stream', async () => {
    const e = await add({ url: m.url, user: U, pass: P });
    const src = await openSource(e);
    // The same login on a panel that now reports the account expired.
    await platform.secrets.set(
      `source:${e.id}`,
      JSON.stringify({ base: `${m.url}/x/status=Expired`, user: U, pass: P }),
    );
    expect(await reason(src.sync!(signal()))).toBe('expired');
    expect(await reason(src.inUse!(signal()))).toBe('refused');
  });

  it('a login that is gone refuses the stream (a StreamError, as every kind)', async () => {
    const e = await add({ url: m.url, user: U, pass: P });
    const src = await openSource(e);
    await platform.secrets.del(`source:${e.id}`);
    const err = await src.stream('10001', signal()).catch((x: unknown) => x);
    expect(err).toBeInstanceOf(StreamError);
    expect(err).toMatchObject({ reason: 'refused' });
  });
});
