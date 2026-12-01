// The play resolver with a real HttpClient of source-core in its context, against the local mock (synthetic data).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { LiveRow, MovieRow, SeriesDetail } from '@monktv/source-core';
// @ts-ignore -- plain ESM module without types
import { startMock } from '../../../tests/iptv-mock/server.mjs';
import { hasIdentity, playableUrl, readCmd, splitCmd, storeCmd } from '../src/cmd';
import type { StalkerCfg } from '../src/descriptor';
import { stalkerSource } from '../src/index';
import { failure, MAC, makeCtx, NEVER, play, sync, view } from './helpers';

let m: any;
let n = 0;
const cfgFor = (toggles = '', more: Partial<StalkerCfg> = {}): StalkerCfg =>
  ({ portal: `${m.url}${toggles ? `/x/${toggles}` : ''}/stalker_portal/c`, mac: MAC, xUserAgent: `play test ${++n}`, ...more });
const links = (): string[] => m.stats().requests.filter((x: any) => x.cls === 'create_link').map((x: any) => x.action);
const LIVE = view('live', { rid: 10001, name: 'Live', loc: { k: 'url', url: 'http://localhost/ch/10001_#tuo:ffmpeg:0' } });
const ENDPOINT = 'http://h.example.test:8080/c/server/load.php';
const CFG: StalkerCfg = { portal: 'http://h.example.test:8080/c', mac: MAC, login: 'synthetic-login', password: 'p@ss word' };

beforeAll(async () => { m = await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: false }); });
afterAll(async () => { await m?.close(); });
beforeEach(() => m.reset());

describe('create_link', () => {
  it('a channel: exactly one call, with the command as the portal gave it', async () => {
    const ctx = makeCtx();
    const src = await play(cfgFor(), ctx, LIVE);
    expect(links()).toEqual(['itv|0|ffmpeg http://localhost/ch/10001_']);
    expect(ctx.actions()).toEqual(['stb.handshake', 'stb.get_profile', 'itv.create_link']);
    expect(ctx.calls[2]!.q.get('forced_storage')).toBe('undefined');
    expect(src).toMatchObject({ id: 'src_test00000001|live|10001', live: true, metadata: { title: 'Live' }, meta: { monktv: LIVE.ref } });
    expect(src.url).toMatch(/^http:\/\/[^/]+\/live\/stbuser\/stbpass\/10001\.ts\?play_token=/);
    expect(m.stats().streamOpens).toBe(0); // the link itself is never opened
  });

  it('the stream gets the User-Agent and no portal header, and the player gets no refresh of its own', async () => {
    const src = await play(cfgFor('', { userAgent: 'Mine' }), makeCtx(), LIVE);
    expect(src.headers).toBeUndefined();
    expect(src.refresh).toBeUndefined();
    expect(src.userAgent).toBe('Mine');
  });

  it('each attempt asks for its own link, never an old one, and goes on with the session', async () => {
    const ctx = makeCtx(), cfg = cfgFor();
    await play(cfg, ctx, LIVE);
    await play(cfg, ctx, LIVE);
    expect(links()).toHaveLength(2);
    expect(ctx.actions().filter((a) => a === 'stb.handshake')).toHaveLength(1);
  });

  it('browsing never asks for one: sync, details, EPG and account', async () => {
    const ctx = makeCtx(), cfg = cfgFor();
    const { rec } = await sync(cfg, ctx);
    const s = stalkerSource.open(cfg, ctx);
    await s.account!(NEVER);
    await s.detail!({ source: 'src_x', kind: 'series', rid: rec.series[0]!.rid }, view('series', rec.series[0]!), NEVER);
    await s.detail!({ source: 'src_x', kind: 'movie', rid: rec.movie[0]!.rid }, view('movie', rec.movie[0]!), NEVER);
    await s.epg!.shortEpg!({ source: 'src_x', kind: 'live', rid: rec.live[0]!.rid }, view('live', rec.live[0]!), NEVER);
    s.dispose();
    expect(links()).toEqual([]);
    expect(ctx.actions().some((a) => a.includes('create_link'))).toBe(false);
    expect(m.stats().streamOpens).toBe(0);
  });

  it('a film from the synced row: type=vod', async () => {
    const cfg = cfgFor(), ctx = makeCtx();
    const row = (await sync(cfg, ctx, { kinds: ['movie'] })).rec.movie[0] as MovieRow;
    const src = await play(cfg, ctx, view('movie', row));
    expect(links()).toEqual([expect.stringMatching(/^vod\|0\|\/media\//)]);
    expect(src.live).toBe(false);
  });

  it('episodes: one per season command with its number, or one for the file of the episode', async () => {
    const cfg = cfgFor(), ctx = makeCtx();
    const row = (await sync(cfg, ctx, { kinds: ['series'] })).rec.series[0]!;
    const s = stalkerSource.open(cfg, ctx);
    const d = await s.detail!({ source: 'src_x', kind: 'series', rid: row.rid }, view('series', row), NEVER) as SeriesDetail;
    s.dispose();
    const src = await play(cfg, ctx, view('series', row), { episode: { rid: d.episodes[1]!.rid } });
    const id = decodeURIComponent(String(d.episodes[1]!.rid).split('/')[2]!);
    expect(links()).toEqual([expect.stringMatching(new RegExp(`^vod\\|0\\|/media/series/${id}\\.`))]);
    expect(src.id).toBe(`src_test00000001|series|${row.rid}|e|${d.episodes[1]!.rid}`);
    m.reset();
    await play(cfg, ctx, view('series', { rid: 'v:s77', name: 'x' }), { episode: { rid: 'e/s77-s1/s77-s1-e16' } });
    expect(links()).toEqual(['vod|0|/media/file_s77s1e16.mpg']);

    const one = makeCtx({ fetch: async (url) => {
      const a = new URL(url).searchParams.get('action');
      const js = a === 'handshake' ? { token: 't' } : a === 'get_profile' ? { id: 1, status: 0 } : a === 'create_link' ? { cmd: 'ffmpeg http://v.example.test/1.mkv' }
        : { data: [{ id: '280:1', cmd: 'other', series: [1] }, { id: '280:2', cmd: 'season two', series: [1, 2, 3] }] };
      return Object.defineProperty(new Response(JSON.stringify({ js })), 'url', { value: url }) as never;
    } });
    await play(cfgFor(), one, view('series', { rid: 280, name: 'x' }), { episode: { rid: 's/280%3A2/3' } });
    const made = one.calls.filter((c) => c.action === 'vod.create_link');
    expect(made.map((c) => [c.q.get('cmd'), c.q.get('series'), c.q.get('forced_storage')])).toEqual([['season two', '3', '0']]);
    expect((await failure(play(cfgFor(), makeCtx(), view('series', { rid: 280, name: 'x' }), { episode: { rid: 'junk' } }))).code).toBe('STALKER_NOTHING_TO_PLAY');
  });

  it("catch-up: the portal's own programme id, then one tv_archive link", async () => {
    const hour = Math.floor(Date.now() / 3600000) * 3600;
    const ctx = makeCtx();
    const src = await play(cfgFor(), ctx, LIVE, { catchup: { start: hour - 3600 + 60, durationSec: 600 } });
    expect(links()).toEqual(['tv_archive|0|auto /media/9022_10001.mpg']);
    expect(src).toMatchObject({ live: false });
    expect(ctx.calls.find((c) => c.action === 'epg.get_simple_data_table')!.q.get('date')).toMatch(/^\d{4}-\d\d-\d\d$/);
    m.reset();
    expect((await failure(play(cfgFor(), makeCtx(), LIVE, { catchup: { start: hour - 9 * 86400, durationSec: 60 } }))).code).toBe('STALKER_NO_ARCHIVE');
    const future = makeCtx();
    expect((await failure(play(cfgFor(), future, LIVE, { catchup: { start: hour + 7200, durationSec: 60 } }))).code).toBe('STALKER_NO_ARCHIVE');
    expect(future.calls).toEqual([]);
    expect(links()).toEqual([]);
  });

  it('a direct row on the portal is played as it is, without create_link and without an old play_token', async () => {
    const cfg = cfgFor(), ctx = makeCtx();
    const row = (await sync(cfg, ctx, { kinds: ['live'] })).rec.live.find((r: LiveRow) => r.loc?.k === 'url' && r.loc.url.endsWith(':1'))!;
    const src = await play(cfg, ctx, view('live', row));
    expect(links()).toEqual([]);
    expect(src.url).toBe(`${m.url}/play/live.php?mac=${encodeURIComponent(MAC)}&stream=${row.rid}&extension=ts`);
    expect(src.hints).toEqual({ filename: `${row.rid}.ts` });
  });

  it.each([['none', 'STALKER_NO_LINK'], ['nothing_to_play', 'STALKER_NOTHING_TO_PLAY'], ['link_fault', 'STALKER_LINK_FAULT'], ['other', 'STALKER_LINK_REFUSED'],
    ['file', 'STALKER_BAD_LINK'], ['rtmp', 'STALKER_BAD_LINK'], ['args', 'STALKER_BAD_LINK'], ['local', 'STALKER_BAD_LINK'], ['away', 'STALKER_LINK_OTHER_ORIGIN']])(
    'a %s answer → %s after one call, with no portal text, link or secret in the error or the log', async (link, code) => {
      const ctx = makeCtx();
      const r = await failure(play(cfgFor(`link=${link}`), ctx, LIVE));
      expect(r.code).toBe(code);
      expect(links()).toHaveLength(1);
      expect(r.origin).toBe(link === 'away' ? 'http://cdn.example.test' : undefined);
      const said = JSON.stringify([r, ctx.logged]);
      for (const v of [MAC, 'play_token', 'portal text', '/ch/', 'live.php', 'passwd', 'rtmp']) expect(said).not.toContain(v);
    });

  it.each(['quoted', 'ffrt', 'auto', 'plain', 'relative', 'cdn'])('a %s answer plays', async (link) => {
    const src = await play(cfgFor(`link=${link}`), makeCtx(), LIVE);
    expect(src.url).toMatch(/^http:\/\/[^\s"]+\/(live\/stbuser\/stbpass\/10001\.ts|live\/1\.ts)/);
    expect(links()).toHaveLength(1);
  });

  it('a token that is dead at create_link: one call, a typed error, and the next attempt signs in again', async () => {
    const cfg = cfgFor('rotate=1'), ctx = makeCtx();
    await play(cfg, ctx, LIVE);
    await fetch(`${ctx.calls[0]!.url.replace(/\?.*/, '')}?type=stb&action=handshake`, { headers: { cookie: `mac=${encodeURIComponent(MAC)}` } });
    ctx.calls.length = 0;
    expect((await failure(play(cfg, ctx, LIVE))).code).toBe('STALKER_SESSION_REFUSED');
    expect(ctx.actions()).toEqual(['itv.create_link']);
    ctx.calls.length = 0;
    await play(cfg, ctx, LIVE);
    expect(ctx.actions()).toEqual(['stb.handshake', 'stb.get_profile', 'itv.create_link']);
  });

  it.each([['body=empty', 'STALKER_EMPTY'], ['body=html', 'STALKER_MALFORMED'], ['code=500', 'network'], ['code=403', 'cooldown']])('%s at create_link → %s, never a second call', async (t, code) => {
    const ctx = makeCtx();
    expect((await failure(play(cfgFor(`${t};on=itv.create_link`), ctx, LIVE))).code).toBe(code);
    expect(ctx.actions().filter((a) => a === 'itv.create_link')).toHaveLength(1);
  });

  it('a redirect of create_link is not followed, not even on the same origin', async () => {
    const ctx = makeCtx({ fetch: async (url, init) => (url.includes('create_link')
      ? Object.defineProperty(new Response(null, { status: 302, headers: { location: url.replace('/x', '') } }), 'url', { value: url }) as never : fetch(url, init as RequestInit) as never) });
    expect((await failure(play(cfgFor(), ctx, LIVE))).code).toBe('STALKER_REDIRECTS');
    expect(ctx.actions().filter((a) => a === 'itv.create_link')).toHaveLength(1);
  });

  it('aborted before: no request; aborted during: no link', async () => {
    const gone = new AbortController();
    gone.abort();
    const ctx = makeCtx();
    expect((await failure(play(cfgFor(), ctx, LIVE, {}, { signal: gone.signal }))).code).toBe('aborted');
    expect(ctx.calls).toEqual([]);
    const ac = new AbortController(), slow = makeCtx();
    const p = failure(play(cfgFor('ttfb=2000'), slow, LIVE, {}, { signal: ac.signal }));
    setTimeout(() => ac.abort(), 30);
    expect((await p).code).toBe('aborted');
    expect(links()).toEqual([]);
  });

  it('refused before any request: an alternate format, no router, a web target, a series without an episode, a row without a command', async () => {
    const ctx = makeCtx();
    const web = { ...ctx.target, canSetForbiddenHeaders: false, corsApplies: true };
    expect((await failure(play(cfgFor(), ctx, LIVE, { alternate: true }))).code).toBe('STALKER_UNSUPPORTED');
    expect((await failure(play(cfgFor(), ctx, LIVE, {}, { http: undefined }))).code).toBe('STALKER_UNSUPPORTED');
    expect((await failure(play(cfgFor(), ctx, LIVE, {}, { target: web }))).code).toBe('STALKER_UNSUPPORTED');
    expect((await failure(play(cfgFor(), ctx, view('series', { rid: 1, name: 'x' })))).code).toBe('STALKER_NOTHING_TO_PLAY');
    expect(ctx.calls).toEqual([]);
    expect((await failure(play(cfgFor(), ctx, view('live', { rid: 1, name: 'x' })))).code).toBe('STALKER_NOTHING_TO_PLAY');
    expect(links()).toEqual([]);
  });
});

describe('commands', () => {
  it('splitCmd: prefixes and quotes', () => {
    expect([' ffmpeg http://h/a ', 'FFRT3  http://h/a', "ffrt 'http://h/a'", 'auto "/media/1.mpg"', 'http://h/a', 'ffmpeghttp://h/a', '"http://h/a'].map(splitCmd))
      .toEqual([['ffmpeg', 'http://h/a'], ['ffrt3', 'http://h/a'], ['ffrt', 'http://h/a'], ['auto', '/media/1.mpg'], ['', 'http://h/a'], ['', 'ffmpeghttp://h/a'], ['', '"http://h/a']]);
  });

  it('a stored command has no MAC and no play_token, and comes back as the portal needs it', () => {
    const keep = (raw: string, tmp = false) => storeCmd(raw, tmp, CFG, ENDPOINT);
    expect(keep('ffmpeg http://localhost/ch/7_')).toBe('http://localhost/ch/7_#tuo:ffmpeg:0');
    expect(readCmd('http://localhost/ch/7_#tuo:ffmpeg:0', CFG)).toEqual({ cmd: 'ffmpeg http://localhost/ch/7_', direct: false });
    for (const mac of [MAC, MAC.toLowerCase(), encodeURIComponent(MAC), '00%3a1a%3a79%3a12%3a34%3a56']) {
      const kept = keep(`ffmpeg http://h.example.test:8080/play/live.php?mac=${mac}&stream=7&play_token=abc&extension=ts`);
      expect(kept).toBe('http://h.example.test:8080/play/live.php?mac={mac}&stream=7&extension=ts#tuo:ffmpeg:1');
      expect(readCmd(kept!, CFG)).toEqual({ cmd: `http://h.example.test:8080/play/live.php?mac=${encodeURIComponent(MAC)}&stream=7&extension=ts`, direct: true });
    }
    expect([keep('http://s.example.test/a.ts?play_token=x'), keep('http://s.example.test/a.ts?play_token=x&b=1'), keep('http://s.example.test/a.ts?b=1&play_token=x')])
      .toEqual(['http://s.example.test/a.ts#tuo::1', 'http://s.example.test/a.ts?b=1#tuo::1', 'http://s.example.test/a.ts?b=1#tuo::1']);
    expect(keep('ffmpeg http://s.example.test/a.ts', true)).toBe('http://s.example.test/a.ts#tuo:ffmpeg:0'); // a temporary link
    expect(keep('http://s.example.test/ch/7_')).toBe('http://s.example.test/ch/7_#tuo::0');
    expect(keep('eyJ0eXBlIjoibW92aWUifQ==')).toBe('eyJ0eXBlIjoibW92aWUifQ==#tuo::0');
    for (const none of ['', '  ', undefined, null, 5, 'x'.repeat(9000)]) expect(storeCmd(none, false, CFG, ENDPOINT)).toBeUndefined();
  });

  it('only http(s) without anything else, and no placeholder of another machine', () => {
    const url = (raw: unknown) => playableUrl(raw, CFG, ENDPOINT);
    expect(url('ffmpeg "https://s.example.test/a.m3u8?x=1"')).toBe('https://s.example.test/a.m3u8?x=1');
    expect(url('/media/1.ts')).toBe('http://h.example.test:8080/media/1.ts');
    for (const bad of [undefined, null, {}, '', 'ffmpeg', 'ffmpeg ', 'file:///x', 'ftp://h/x', 'javascript:1', '//h/x', 'http://', 'http:///x', 'http://h/a b', 'http://h/a\nb', 'http://h/a"b', 'http://h/a`b',
      'http://h\\@e/', 'http://localhost/ch/1_', 'http://127.0.0.1:9/x', 'http://127.1.2.3/x', 'http://[::1]/x', 'http://0.0.0.0/x', `http://h/${'a'.repeat(9000)}`]) {
      expect(() => url(bad), String(bad).slice(0, 40)).toThrow('http(s) link');
    }
    // The portal's own machine is no placeholder.
    expect(playableUrl('http://localhost:4000/a.ts', CFG, 'http://localhost:4000/server/load.php')).toBe('http://localhost:4000/a.ts');
  });

  it("a link with the user's identity only plays on the portal's origin", () => {
    const mine = `http://h.example.test:8080/play/live.php?mac=${MAC}`;
    expect(playableUrl(mine, CFG, ENDPOINT)).toBe(mine);
    for (const host of ['http://h.example.test', 'https://h.example.test:8080', 'http://cdn.example.test:8080']) {
      for (const q of [`mac=${MAC}`, `m=${encodeURIComponent(MAC).toLowerCase()}`, 'l=synthetic-login', `p=${encodeURIComponent('p@ss word')}`]) {
        expect(() => playableUrl(`${host}/x.ts?${q}`, CFG, ENDPOINT), `${host} ${q}`).toThrow(`the link takes the account data to ${host}`);
      }
    }
    expect(hasIdentity('http://cdn/x.ts?play_token=1', CFG)).toBe(false);
  });
});
