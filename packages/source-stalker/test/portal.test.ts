// Discovery, sign-in, redirects and the shared session, against the local mock or raw loopback servers (port 0).
import { createServer } from 'node:http';
import type { IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import type { FetchLike } from '@monktv/source-core';
import { runSourceConformance } from '@monktv/source-core/testing';
// @ts-ignore -- plain ESM module without types
import { startMock } from '../../../tests/iptv-mock/server.mjs';
import type { StalkerCfg } from '../src/descriptor';
import { stalkerSource } from '../src/index';
import { answerOf, candidates, createPortal, resolveLocation, sameOrigin, USER_AGENT, X_USER_AGENT } from '../src/portal';
import { failure, limits, MAC, makeCtx, NEVER, play, recordingSinks, sync, view } from './helpers';

let m: any;
let n = 0;
/** A new account key each time: a session that an older test left in memory is never used. */
const cfgFor = (toggles = '', path = '/stalker_portal/c', more: Partial<StalkerCfg> = {}): StalkerCfg =>
  ({ portal: `${m.url}${toggles ? `/x/${toggles}` : ''}${path}`, mac: MAC, xUserAgent: `test ${++n}`, ...more });
const HS = 'stb.handshake', GP = 'stb.get_profile', DA = 'stb.do_auth';
const net = (ctx: ReturnType<typeof makeCtx>, signal = NEVER) => ({ http: ctx.http, signal });

beforeAll(async () => { m = await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: false }); });
afterAll(async () => { await m?.close(); });
beforeEach(() => m.reset());
afterEach(() => { vi.useRealTimers(); });

describe('discovery', () => {
  it('candidates', () => {
    expect(candidates('http://h/portal.php')).toEqual(['http://h/portal.php']);
    expect(candidates('http://h/a/c/')).toEqual(['http://h/a/server/load.php', 'http://h/a/portal.php']);
    expect(candidates('http://h/c/index.html?x#y')).toEqual(['http://h/server/load.php', 'http://h/portal.php']);
    expect(candidates('http://h:8080')).toEqual(['http://h:8080/server/load.php', 'http://h:8080/stalker_portal/server/load.php', 'http://h:8080/portal.php', 'http://h:8080/stalker_portal/portal.php']);
  });

  it('a portal path: two requests, the saved endpoint, and the token goes on to the first sync', async () => {
    const ctx = makeCtx(), cfg = cfgFor();
    const r = await stalkerSource.probe(cfg, ctx);
    expect(r).toMatchObject({ ok: true, cfg: { ...cfg, endpoint: `${m.url}/stalker_portal/server/load.php` }, account: { status: 'active', expiresAt: Date.UTC(2027, 2, 1) / 1000 } });
    expect(ctx.actions()).toEqual([HS, GP]);
    if (r.ok) await sync(r.cfg, ctx, { kinds: ['live'] });
    expect(ctx.actions().filter((a) => a === HS)).toHaveLength(1);
  });

  it.each([['load', 1], ['stalker', 2], ['portal', 3]])('a bare address finds %s after %i handshake(s)', async (ep, hs) => {
    const ctx = makeCtx();
    const r = await stalkerSource.probe(cfgFor(`ep=${ep}`, ''), ctx);
    expect(r.ok).toBe(true);
    expect(ctx.actions()).toEqual([...Array(hs).fill(HS), GP]);
  });

  it('a bare address: `/` is asked last, without identity, and its same-origin redirect names the install', async () => {
    const ctx = makeCtx();
    const r = await stalkerSource.probe(cfgFor('ep=install;hint=1', ''), ctx);
    expect(r).toMatchObject({ ok: true, cfg: { endpoint: expect.stringMatching(/\/install\/server\/load\.php$/) } });
    expect(ctx.calls).toHaveLength(7); // 4 + the hint + the new address + get_profile
    expect(ctx.calls[4]!.headers).toEqual({});
    expect(m.stats().requests.filter((x: any) => x.cls === 'stalker-hint')).toMatchObject([{ action: 'clean' }]);
  });

  it('the limits: 6 requests for discovery and 9 for the whole probe, whatever the portal does', async () => {
    const none = makeCtx();
    expect(await stalkerSource.probe(cfgFor('ep=nowhere', ''), none)).toEqual({ ok: false, reason: 'not-this-protocol' });
    expect(none.calls).toHaveLength(5); // 4 addresses and `/`, which redirects nowhere
    const empty = makeCtx(); // each address is tried again with mac= in the query
    expect(await stalkerSource.probe(cfgFor('body=empty', ''), empty)).toEqual({ ok: false, reason: 'not-this-protocol' });
    expect(empty.calls).toHaveLength(6);
    const loop = makeCtx();
    expect(await stalkerSource.probe(cfgFor('hop=loop', ''), loop)).toEqual({ ok: false, reason: 'not-this-protocol' });
    expect(loop.calls).toHaveLength(6);
    // Every call is redirected twice on the same origin: handshake, profile, do_auth and profile would take 12 requests.
    const hops = makeCtx({ fetch: async (url) => {
      const u = new URL(url), h = Number(u.searchParams.get('h') ?? 0), a = u.searchParams.get('action');
      u.searchParams.set('h', String(h + 1));
      const r = h < 2 ? new Response(null, { status: 302, headers: { location: u.pathname + u.search } })
        : new Response(JSON.stringify({ js: a === 'handshake' ? { token: 't' } : a === 'do_auth' ? true : { id: 1, status: 0 } }));
      return Object.defineProperty(r, 'url', { value: url }) as never;
    } });
    const cfg = { portal: 'http://portal.example.test/c', mac: MAC, login: 'l', password: 'p' };
    expect(await stalkerSource.probe(cfg, hops)).toEqual({ ok: false, reason: 'not-this-protocol' });
    expect(hops.actions()).toEqual([HS, HS, HS, GP, GP, GP, DA, DA, DA]);
    expect(stalkerSource.capabilities.probeRequests).toBe(9);
  });

  it('an empty 200 without mac= in the query: learned once, so create_link is sent once', async () => {
    const ctx = makeCtx();
    const r = await stalkerSource.probe(cfgFor('macq=1'), ctx);
    expect(ctx.actions()).toEqual([HS, HS, GP]);
    if (!r.ok) throw new Error('probe');
    expect(r.cfg.macInQuery).toBe(true);
    await play(r.cfg, ctx, view('live', { rid: 1, name: 'x', loc: { k: 'url', url: 'http://localhost/ch/10001_#tuo:ffmpeg:0' } }));
    const links = ctx.calls.filter((c) => c.action === 'itv.create_link');
    expect(links.map((c) => c.q.get('mac'))).toEqual([MAC]);
  });

  it.each([['body=html', 'not-this-protocol'], ['body=bad', 'not-this-protocol'], ['body=nojs', 'not-this-protocol'], ['code=500', 'not-this-protocol'],
    ['body=refused', 'auth-rejected']])('%s → %s', async (t, reason) => {
    expect(await stalkerSource.probe(cfgFor(t), makeCtx())).toEqual({ ok: false, reason });
  });

  it('a 403 ends discovery: one request, then the router keeps the host closed for 5 minutes', async () => {
    const ctx = makeCtx(), cfg = cfgFor('code=403', '');
    expect(await stalkerSource.probe(cfg, ctx)).toEqual({ ok: false, reason: 'auth-rejected' });
    expect(await failure(stalkerSource.probe(cfg, ctx))).toMatchObject({ code: 'cooldown' });
    expect(ctx.calls).toHaveLength(1);
  });

  it('no request without a valid MAC, or where the headers cannot be sent', async () => {
    const ctx = makeCtx();
    expect(await stalkerSource.probe(cfgFor('', '/c', { mac: null }), ctx)).toEqual({ ok: false, reason: 'auth-rejected' });
    const web = makeCtx({ target: { ...ctx.target, id: 'web', canSetForbiddenHeaders: false, corsApplies: true } });
    expect(await stalkerSource.probe(cfgFor(), web)).toEqual({ ok: false, reason: 'transport-unsupported' });
    expect([...ctx.calls, ...web.calls]).toEqual([]);
  });

  it('timeout, network and abort', async () => {
    expect(await stalkerSource.probe(cfgFor('ttfb=1500'), makeCtx({ timeScale: 0.01 }))).toEqual({ ok: false, reason: 'timeout' });
    const down = makeCtx({ fetch: () => Promise.reject(new TypeError('down')) });
    expect(await stalkerSource.probe(cfgFor('', ''), down)).toEqual({ ok: false, reason: 'network' });
    expect(down.calls).toHaveLength(1); // a host that does not answer is not asked four times
    const ac = new AbortController();
    const ctx = makeCtx({ signal: ac.signal });
    const p = failure(stalkerSource.probe(cfgFor('ttfb=2000'), ctx));
    setTimeout(() => ac.abort(), 20);
    expect((await p).code).toBe('aborted');
  });
});

describe('identity and sign-in', () => {
  it('the documented headers, only what the user typed, no cookie store, never a followed redirect', async () => {
    const ctx = makeCtx();
    await stalkerSource.probe({ portal: cfgFor().portal, mac: MAC }, ctx);
    const [hs, gp] = ctx.calls as [typeof ctx.calls[0], typeof ctx.calls[0]];
    expect(hs.headers).toMatchObject({ 'User-Agent': USER_AGENT, 'X-User-Agent': X_USER_AGENT, Accept: '*/*', Referer: `${m.url}/stalker_portal/c/` });
    expect(hs.headers.Cookie).toMatch(/^mac=00%3A1A%3A79%3A12%3A34%3A56; stb_lang=en; timezone=[^;]+$/);
    expect(hs.headers.Authorization).toBeUndefined();
    expect(gp.headers.Authorization).toMatch(/^Bearer \S+$/);
    expect(Array.from(gp.q.keys()).sort()).toEqual(['JsHttpRequest', 'action', 'auth_second_step', 'hd', 'type']);
    for (const c of ctx.calls) expect([c.redirect, c.credentials]).toEqual(['manual', 'omit']);
  });

  it('typed ids and header overrides are sent as typed', async () => {
    const ctx = makeCtx();
    await stalkerSource.probe(cfgFor('', undefined, { sn: 'typed-sn', deviceId: 'typed-1', deviceId2: 'typed-2', signature: 'typed-sig', userAgent: 'My UA\r\nX-Evil: 1', xUserAgent: 'Model: Mine' }), ctx);
    const gp = ctx.calls[1]!;
    expect(['sn', 'device_id', 'device_id2', 'signature'].map((k) => gp.q.get(k))).toEqual(['typed-sn', 'typed-1', 'typed-2', 'typed-sig']);
    expect(gp.headers).toMatchObject({ 'User-Agent': 'My UAX-Evil: 1', 'X-User-Agent': 'Model: Mine' });
  });

  it('do_auth only with a typed login: handshake, profile, do_auth, profile again', async () => {
    const ctx = makeCtx();
    expect(await stalkerSource.probe(cfgFor('login=1', undefined, { login: 'stbuser', password: 'stbpass' }), ctx)).toMatchObject({ ok: true });
    expect(ctx.actions()).toEqual([HS, GP, DA, GP]);
    expect(ctx.calls.map((c) => c.q.get('auth_second_step'))).toEqual([null, '0', null, '1']);
    const none = makeCtx();
    expect(await stalkerSource.probe(cfgFor('login=1'), none)).toEqual({ ok: false, reason: 'auth-rejected' });
    expect(none.actions()).toEqual([HS, GP]);
    const wrong = makeCtx();
    expect(await stalkerSource.probe(cfgFor('login=1', undefined, { login: 'stbuser', password: 'wrong-password' }), wrong)).toEqual({ ok: false, reason: 'auth-rejected' });
    expect(wrong.actions()).toEqual([HS, GP, DA]);
    expect(JSON.stringify([ctx.logged, wrong.logged])).not.toMatch(/stbuser|stbpass|wrong-password|do_auth/);
  });

  it('a blocked account: kept with its endpoint, reported as disabled, and nothing is retried', async () => {
    const ctx = makeCtx(), cfg = cfgFor('profile=1');
    expect(await stalkerSource.probe(cfg, ctx)).toMatchObject({ ok: true, cfg: { endpoint: expect.stringContaining('/server/load.php') }, account: { status: 'disabled' } });
    expect(ctx.actions()).toEqual([HS, GP]);
    const s = stalkerSource.open(cfg, ctx);
    expect(await s.account!(NEVER)).toEqual({ status: 'disabled' });
    expect((await failure(s.detail!({ source: 'src_x', kind: 'series', rid: 1 }, view('series', { rid: 1, name: 'x' }), NEVER))).code).toBe('STALKER_ACCOUNT_BLOCKED');
    s.dispose();
    expect(ctx.actions()).toEqual([HS, GP, HS, GP]); // the detail call used the same answer
  });

  it('a device conflict is an error, never a second try with other values', async () => {
    const ctx = makeCtx();
    expect(await stalkerSource.probe(cfgFor('device=1'), ctx)).toEqual({ ok: false, reason: 'device-rejected' });
    expect(ctx.actions()).toEqual([HS, GP]);
    expect(await stalkerSource.probe(cfgFor('device=1', undefined, { deviceId: 'typed-device' }), makeCtx())).toMatchObject({ ok: true });
  });

  it("the portal's cookies stay with the session and cannot replace the MAC", async () => {
    const ctx = makeCtx();
    await sync(cfgFor('cookie=1'), ctx, { kinds: ['live'] });
    const cookies = ctx.calls.map((c) => c.headers.Cookie!);
    expect(cookies[0]).not.toContain('PHPSESSID');
    for (const c of cookies.slice(1)) { expect(c).toContain('PHPSESSID=s1'); expect(c).not.toContain('evil'); }
    expect(ctx.actions().filter((a) => a === HS)).toHaveLength(1);
  });

  it('account(): the date of get_main_info; a failure of that call is not a failure', async () => {
    const ctx = makeCtx();
    const s = stalkerSource.open(cfgFor(), ctx);
    expect(await s.account!(NEVER)).toEqual({ status: 'active', expiresAt: Date.UTC(2027, 2, 1) / 1000 });
    s.dispose();
    const b = makeCtx(), t = stalkerSource.open(cfgFor('body=refused;on=account_info.get_main_info'), b);
    expect(await t.account!(NEVER)).toMatchObject({ status: 'active' });
    t.dispose();
    expect(b.actions()).toEqual([HS, GP, 'account_info.get_main_info']); // best effort: no new sign-in for it
  });
});

describe('answers', () => {
  it.each([['', 'empty'], [' \n', 'empty'], ['Authorization failed.', 'refused'], ['{"js":{"error":"not_valid_token"}}', 'refused'], ['{"js":"invalid token"}', 'refused'],
    ['<html></html>', 'malformed'], ['{"js":', 'malformed'], ['[]', 'malformed'], ['null', 'malformed'], ['{"js":false}', 'js']])('%j → %s', (text, k) => {
    expect(answerOf(text).k).toBe(k);
  });
});

describe('redirects', () => {
  it('resolveLocation and sameOrigin read an address only one way', () => {
    const from = 'http://h:8080/a/load.php?x=1';
    expect(['/b?y#z', 'c.php', '?q=1', '//o/p', 'https://h:8080/'].map((l) => resolveLocation(l, from)))
      .toEqual(['http://h:8080/b?y', 'http://h:8080/a/c.php', 'http://h:8080/a/load.php?q=1', 'http://o/p', 'https://h:8080/']);
    for (const bad of ['', 'javascript:x', 'file:///x', 'http:evil.test', 'http:///evil.test', 'http://h:8080\\@evil.test/', 'http://u@h:8080/', '///evil.test/', 'http://h\t:8080/', 'http://h%2eevil/']) {
      expect(resolveLocation(bad, from), bad).toBeUndefined();
    }
    expect(sameOrigin('http://h/a', 'http://H:80/b')).toBe(true);
    for (const o of ['https://h/', 'http://h:8080/', 'http://h2/', 'http://h.evil/', 'http://h@evil/']) expect(sameOrigin('http://h/', o), o).toBe(false);
  });

  it('a same-origin hop is followed through the router, and later calls go straight to where it led', async () => {
    const ctx = makeCtx();
    const r = await stalkerSource.probe(cfgFor('hop=1', '/c'), ctx);
    expect(r).toMatchObject({ ok: true, cfg: { endpoint: expect.stringMatching(/\/stalker_portal\/server\/load\.php$/) } });
    expect(ctx.actions()).toEqual([HS, HS, GP]);
    expect(ctx.calls.every((c) => c.redirect === 'manual')).toBe(true);
  });

  it('the error names only the origin, and a transport that follows by itself is not trusted', async () => {
    const follows = makeCtx({ fetch: (url, init) => fetch(url, { ...init, redirect: 'follow' } as RequestInit) as never });
    expect(await stalkerSource.probe(cfgFor('redirect=cross-host'), follows)).toEqual({ ok: false, reason: 'moved', origin: `http://127.0.0.1:${m.ports.http2}` });
  });

  describe('with identity in every place it can be', () => {
    const SECRETS = { mac: MAC, login: 'synthetic-login', password: 'synthetic-pass', sn: 'synthetic-sn', deviceId: 'synthetic-dev', deviceId2: 'synthetic-dev2', signature: 'synthetic-sig' };
    let first: Server, other: Server, atOther: IncomingMessage[] = [], away = '';
    const at = (s: Server): string => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
    const listen = (h: Parameters<typeof createServer>[1]): Promise<Server> => new Promise((r) => { const s = createServer(h as never); s.listen(0, '127.0.0.1', () => r(s)); });
    beforeAll(async () => {
      other = await listen((q, s) => { atOther.push(q); s.end('{"js":{"token":"x"}}'); });
      first = await listen((q, s) => {
        const action = new URL(q.url!, 'http://x').searchParams.get('action') ?? '';
        if (action === away) { s.writeHead(307, { Location: `${at(other)}${q.url}&portal_secret=1` }); return s.end(); }
        const js = action === 'handshake' ? { token: 'synthetic-token' } : action === 'get_profile' ? { id: 1, status: 0 } : action === 'get_genres' ? [{ id: '1', title: 'A' }]
          : action === 'create_link' ? { cmd: 'ffmpeg http://h.example.test/x.ts' } : true;
        s.end(JSON.stringify({ js }));
      });
    });
    afterAll(() => { first.close(); other.close(); });
    beforeEach(() => { atOther = []; });

    it.each(['handshake', 'get_profile', 'do_auth', 'get_genres', 'get_all_channels', 'create_link'])('%s: the other origin gets nothing at all', async (action) => {
      away = action;
      const cfg: StalkerCfg = { portal: `${at(first)}/c`, ...SECRETS, macInQuery: true, xUserAgent: `test ${++n}` };
      const ctx = makeCtx();
      const r = action === 'create_link'
        ? await failure(play(cfg, ctx, view('live', { rid: 1, name: 'x', loc: { k: 'url', url: 'http://localhost/ch/1_#tuo:ffmpeg:0' } })))
        : await failure(sync(cfg, ctx, { kinds: ['live'] }));
      expect(r).toEqual({ code: 'STALKER_MOVED', origin: at(other), message: `stalker: the portal redirects to ${at(other)}` });
      expect(atOther).toEqual([]);
      expect(ctx.calls.every((c) => c.url.startsWith(`${at(first)}/`))).toBe(true);
      expect(ctx.calls.some((c) => c.q.get('action') === action && c.headers.Cookie!.includes('mac='))).toBe(true);
      const said = JSON.stringify([r, ctx.logged]);
      for (const v of [...Object.values(SECRETS), 'synthetic-token', encodeURIComponent(MAC), 'portal_secret', 'load.php']) expect(said).not.toContain(v);
    });
  });
});

describe('the shared session', () => {
  it('concurrent callers share one sign-in, and one of them can give up', async () => {
    const ctx = makeCtx(), p = createPortal(cfgFor('ttfb=30'));
    const ac = new AbortController();
    const gone = failure(p.session(net(ctx, ac.signal)));
    const others = [p.session(net(ctx)), p.session(net(ctx))];
    setTimeout(() => ac.abort(), 5);
    expect((await gone).code).toBe('aborted');
    const [a, b] = await Promise.all(others);
    expect(a).toBe(b);
    expect(ctx.actions()).toEqual([HS, GP]);
  });

  it('when every caller gives up, the sign-in ends too, and the next caller starts a new one', async () => {
    const ctx = makeCtx(), p = createPortal(cfgFor('ttfb=60'));
    const ac = new AbortController();
    const gone = failure(p.session(net(ctx, ac.signal)));
    setTimeout(() => ac.abort(), 5);
    expect((await gone).code).toBe('aborted');
    await p.session(net(ctx));
    expect(ctx.actions()).toEqual([HS, HS, GP]);
  });

  it('a dead token: concurrent callers renew it once and each call is sent once more', async () => {
    const ctx = makeCtx(), p = createPortal(cfgFor('rotate=1'));
    const s = await p.session(net(ctx));
    await fetch(`${s.endpoint}?type=stb&action=handshake`, { headers: { cookie: `mac=${encodeURIComponent(MAC)}` } }); // another box signs in
    ctx.calls.length = 0;
    const get = (lane: 'foreground' | 'background') => p.call(net(ctx), { type: 'itv', action: 'get_genres' }, { lane });
    const all = await Promise.all([get('foreground'), get('background'), get('foreground')]);
    expect(all.every((x) => Array.isArray(x))).toBe(true);
    const a = ctx.actions();
    expect(a.filter((x) => x === HS)).toHaveLength(1);
    expect(a.filter((x) => x === GP)).toHaveLength(1);
    expect(a.filter((x) => x === 'itv.get_genres').length).toBeLessThanOrEqual(6);
  });

  it('never a loop: one renewal per call, none within a minute, and then no request at all', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: 1_900_000_000_000 });
    const ctx = makeCtx(), p = createPortal(cfgFor('body=refused;on=itv.get_genres'));
    const call = () => failure(p.call(net(ctx), { type: 'itv', action: 'get_genres' }));
    expect((await call()).code).toBe('STALKER_SESSION_REFUSED');
    expect(ctx.actions()).toEqual([HS, GP, 'itv.get_genres', HS, GP, 'itv.get_genres']);
    ctx.calls.length = 0;
    expect((await call()).code).toBe('STALKER_SESSION_REFUSED');
    expect(ctx.actions()).toEqual(['itv.get_genres']); // within the minute: no renewal
    vi.setSystemTime(Date.now() + 61_000);
    ctx.calls.length = 0;
    await call();
    expect(ctx.actions().filter((x) => x === HS)).toHaveLength(1);
  });

  it('a refused sign-in is remembered for a minute', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: 1_900_000_000_000 });
    const ctx = makeCtx(), p = createPortal(cfgFor('device=1'));
    for (let i = 0; i < 3; i++) expect((await failure(p.session(net(ctx)))).code).toBe('STALKER_DEVICE_REJECTED');
    expect(ctx.actions()).toEqual([HS, GP]);
    vi.setSystemTime(Date.now() + 61_000);
    await failure(p.session(net(ctx)));
    expect(ctx.actions()).toEqual([HS, GP, HS, GP]);
  });

  it('a session ends at the watchdog time of the profile (120 s here)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: 1_900_000_000_000 });
    const ctx = makeCtx(), p = createPortal(cfgFor());
    await p.session(net(ctx));
    vi.setSystemTime(Date.now() + 119_000);
    await p.session(net(ctx));
    expect(ctx.actions()).toEqual([HS, GP]);
    vi.setSystemTime(Date.now() + 2_000);
    await p.session(net(ctx));
    expect(ctx.actions()).toEqual([HS, GP, HS, GP]);
  });

  it('a sign-in that a paused background caller needs never waits for the pause (a play may share it)', async () => {
    const ctx = makeCtx({ paused: () => true }), p = createPortal(cfgFor());
    const ac = new AbortController();
    const bg = failure(p.call(net(ctx, ac.signal), { type: 'itv', action: 'get_genres' }, { lane: 'background' }));
    expect(await p.call(net(ctx), { type: 'itv', action: 'get_genres' })).toBeInstanceOf(Array);
    expect(ctx.actions()).toEqual([HS, GP, 'itv.get_genres']); // the background call itself still waits
    ac.abort();
    expect((await bg).code).toBe('aborted');
  });

  it('the last sync session that closes forgets the token', async () => {
    const ctx = makeCtx(), cfg = cfgFor();
    await sync(cfg, ctx, { kinds: ['live'] });
    await sync(cfg, ctx, { kinds: ['live'] });
    expect(ctx.actions().filter((x) => x === HS)).toHaveLength(2);
    ctx.calls.length = 0;
    const a = stalkerSource.open(cfg, ctx), b = stalkerSource.open(cfg, ctx);
    await a.account!(NEVER);
    a.dispose(); a.dispose();
    await b.account!(NEVER);
    b.dispose();
    expect(ctx.actions().filter((x) => x === HS)).toHaveLength(1);
  });
});

describe('conformance', () => {
  it('passes the kit of source-core, with every identity value as a secret', async () => {
    const secrets = { login: 'stbuser', password: 'stbpass', sn: 'synthetic-sn', deviceId: 'typed-device', deviceId2: 'synthetic-dev2', signature: 'synthetic-sig' };
    // Without the resolver: its create_link is a request by contract (DESIGN §2.6). resolver.test.ts covers it.
    const failures = await runSourceConformance({
      plugin: stalkerSource, cfg: cfgFor('login=1;device=1', undefined, secrets), secrets: [MAC, ...Object.values(secrets)],
      fetch: ((u: string, i: unknown) => fetch(u, i as RequestInit)) as unknown as FetchLike,
      target: makeCtx().target, mockStats: async () => m.stats(),
      detectInputs: [{ text: `${m.url}/c/`, fields: { portal: `${m.url}/c/`, mac: MAC } }, { text: '' }, { text: 'a b c' }],
    });
    expect(failures).toEqual([]);
    expect(m.stats().requests.some((x: any) => x.cls === 'create_link')).toBe(false);
  }, 60_000);

  it('aborting a sync that waits for the portal', async () => {
    const ac = new AbortController(), ctx = makeCtx();
    const { sinks } = recordingSinks();
    const t0 = Date.now();
    setTimeout(() => ac.abort(), 30);
    expect((await failure(sync(cfgFor('ttfb=3000'), ctx, { signal: ac.signal, sinks, limits: limits() }))).code).toBe('aborted');
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(ctx.calls).toHaveLength(1);
  });
});
