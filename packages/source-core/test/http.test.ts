import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { classifyFinalUrl, createAccountMeter, createConnectionGuard, createHttpRouter, isHttpError } from '../src/index';
import type { HttpRouterOptions } from '../src/index';
import { enc, scriptedFetch } from './helpers';

const H = 'http://panel.example.test';
const timers = (): Pick<HttpRouterOptions, 'now' | 'setTimeout' | 'clearTimeout'> => ({
  now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
});
const tick = (ms: number): Promise<void> => vi.advanceTimersByTimeAsync(ms).then(() => undefined);
const kindOf = async (p: Promise<unknown>): Promise<string> => p.then(() => 'ok', (e) => (isHttpError(e) ? e.kind : `other:${String(e)}`));

beforeEach(() => { vi.useFakeTimers({ now: 1_000_000 }); });
afterEach(() => { vi.useRealTimers(); });

describe('HttpRouter lanes', () => {
  it('foreground overtakes queued background requests and never waits for them', async () => {
    const t0 = Date.now();
    const fetch = scriptedFetch(() => Date.now() - t0);
    const r = createHttpRouter({ fetch, canSetForbiddenHeaders: false, corsApplies: false }, timers());
    const c = r.for(`${H}/player_api.php`);
    const bg = [1, 2, 3].map((i) => c.get(`${H}/bg${i}`, { lane: 'background', as: 'text' }));
    await tick(0);
    const fg = c.get(`${H}/fg`, { lane: 'foreground', as: 'text' });
    await tick(0);
    expect(fetch.calls.map((x) => x.url)).toEqual([`${H}/bg1`, `${H}/fg`]); // fg started while bg1 is in flight
    fetch.calls[1]!.resolve({ body: 'f' });
    expect((await fg).text).toBe('f');
    await tick(1000);
    expect(fetch.calls).toHaveLength(2); // maxInFlight 1 on the background lane
    fetch.calls[0]!.resolve({ body: '1' });
    await tick(0);
    expect(fetch.calls).toHaveLength(3);
    fetch.calls[2]!.resolve({ body: '2' });
    await tick(300);
    fetch.calls[3]!.resolve({ body: '3' });
    expect((await Promise.all(bg)).map((x) => x.text)).toEqual(['1', '2', '3']);
  });

  it('250 ms spacing between starts per lane', async () => {
    const t0 = Date.now();
    const fetch = scriptedFetch(() => Date.now() - t0, () => ({ body: '[]' }));
    const r = createHttpRouter({ fetch, canSetForbiddenHeaders: false, corsApplies: false }, timers());
    const c = r.for(H);
    const all = Promise.all([1, 2, 3].map((i) => c.get(`${H}/x${i}`, { lane: 'foreground' })));
    await tick(1000);
    await all;
    expect(fetch.calls.map((x) => x.at)).toEqual([0, 250, 500]);
  });

  it('one client per host; hosts do not share lanes', async () => {
    const fetch = scriptedFetch(() => 0);
    const r = createHttpRouter({ fetch, canSetForbiddenHeaders: false, corsApplies: false }, timers());
    expect(r.for(`${H}/a`)).toBe(r.for(`${H}/b?x`));
    void r.for(`${H}/a`).get(`${H}/a`, { lane: 'background' });
    void r.for('http://other.example.test/').get('http://other.example.test/b', { lane: 'background' });
    await tick(0);
    expect(fetch.calls).toHaveLength(2);
    expect(r.hosts()).toEqual([H, 'http://other.example.test']);
  });

  it('background waits while paused(); foreground does not', async () => {
    let paused = true;
    const fetch = scriptedFetch(() => 0, () => ({ body: '1' }));
    const r = createHttpRouter({ fetch, canSetForbiddenHeaders: false, corsApplies: false }, { ...timers(), paused: () => paused });
    const bg = r.for(H).get(`${H}/bg`, { lane: 'background', as: 'text' });
    const fg = r.for(H).get(`${H}/fg`, { lane: 'foreground', as: 'text' });
    await tick(5000);
    expect(fetch.calls.map((x) => x.url)).toEqual([`${H}/fg`]);
    await fg;
    paused = false;
    r.resume();
    await tick(0);
    expect((await bg).text).toBe('1');
  });

  it('abort while queued: rejected, never fetched', async () => {
    const fetch = scriptedFetch(() => 0);
    const r = createHttpRouter({ fetch, canSetForbiddenHeaders: false, corsApplies: false }, timers());
    const ac = new AbortController();
    void r.for(H).get(`${H}/first`, { lane: 'background' });
    const second = r.for(H).get(`${H}/second`, { lane: 'background', signal: ac.signal });
    await tick(0);
    ac.abort();
    expect(await kindOf(second)).toBe('aborted');
    fetch.calls[0]!.resolve({ body: '{}' });
    await tick(1000);
    expect(fetch.calls).toHaveLength(1);
  });

  it('timeouts via AbortController + setTimeout', async () => {
    const fetch = scriptedFetch(() => 0);
    const r = createHttpRouter({ fetch, canSetForbiddenHeaders: false, corsApplies: false }, timers());
    const p = kindOf(r.for(H).get(`${H}/slow`, { lane: 'foreground', timeoutMs: 15_000 }));
    await tick(14_999);
    expect(fetch.calls[0]!.done).toBe(false);
    await tick(2);
    expect(await p).toBe('timeout');
    expect(fetch.calls[0]!.init?.signal?.aborted).toBe(true);
  });
});

describe('cooldowns', () => {
  it('401/403 → auth cooldown 300 s for the host', async () => {
    const fetch = scriptedFetch(() => 0, (u) => (u.endsWith('/denied') ? { status: 401 } : { body: '{}' }));
    const r = createHttpRouter({ fetch, canSetForbiddenHeaders: false, corsApplies: false }, timers());
    const res = await r.for(H).get(`${H}/denied`, { lane: 'foreground' });
    expect(res.status).toBe(401);
    expect(await kindOf(r.for(H).get(`${H}/ok`, { lane: 'foreground' }))).toBe('cooldown');
    await tick(299_000);
    expect(await kindOf(r.for(H).get(`${H}/ok`, { lane: 'background' }))).toBe('cooldown');
    await tick(1_001);
    expect(await kindOf(r.for(H).get(`${H}/ok`, { lane: 'background' }))).toBe('ok');
  });

  it.each([['5', 30_000], ['120', 120_000], ['5000', 900_000], [undefined, 60_000]])('Retry-After %s → %i ms (clamped to [30 s, 900 s])', async (ra, ms) => {
    const headers: Record<string, string> = ra ? { 'Retry-After': ra } : {};
    const fetch = scriptedFetch(() => 0, (u) => (u.endsWith('/busy') ? { status: 429, headers } : { body: '{}' }));
    const r = createHttpRouter({ fetch, canSetForbiddenHeaders: false, corsApplies: false }, timers());
    expect((await r.for(H).get(`${H}/busy`, { lane: 'foreground' })).status).toBe(429);
    await tick(ms - 10);
    expect(await kindOf(r.for(H).get(`${H}/ok`, { lane: 'foreground' }))).toBe('cooldown');
    await tick(20);
    expect(await kindOf(r.for(H).get(`${H}/ok`, { lane: 'foreground' }))).toBe('ok');
  });
});

describe('bodies', () => {
  it("'bytes' returns a counted reader plus finalUrl/redirected/contentLength; the lane is held until the body ends", async () => {
    const fetch = scriptedFetch(() => 0, (u) => (u.endsWith('/list') ? { chunks: [enc('[1,'), enc('2]')], headers: { 'Content-Length': '5' }, url: `${H}/cdn/list`, redirected: true } : { body: '{}' }));
    const r = createHttpRouter({ fetch, canSetForbiddenHeaders: false, corsApplies: false }, timers());
    const res = await r.for(H).get(`${H}/list`, { as: 'bytes', lane: 'background' });
    expect(res).toMatchObject({ status: 200, finalUrl: `${H}/cdn/list`, redirected: true, contentLength: 5 });
    const next = r.for(H).get(`${H}/next`, { lane: 'background' });
    await tick(1000);
    expect(fetch.calls).toHaveLength(1);
    const body = res.body!;
    expect((await body.read()).value).toEqual(enc('[1,'));
    await body.read();
    expect(body.bytesRead).toBe(5);
    expect((await body.read()).done).toBe(true);
    await tick(0);
    await next;
    expect(fetch.calls).toHaveLength(2);
  });

  it('maxBytes aborts (Content-Length and running count)', async () => {
    const fetch = scriptedFetch(() => 0, (u) => (u.endsWith('/cl') ? { body: 'x'.repeat(100), headers: { 'content-length': '100' } } : { chunks: [enc('a'.repeat(60)), enc('b'.repeat(60))] }));
    const r = createHttpRouter({ fetch, canSetForbiddenHeaders: false, corsApplies: false }, timers());
    expect(await kindOf(r.for(H).get(`${H}/cl`, { as: 'text', maxBytes: 50, lane: 'foreground' }))).toBe('too-large');
    await tick(300);
    expect(await kindOf(r.for(H).get(`${H}/count`, { as: 'text', maxBytes: 100, lane: 'foreground' }))).toBe('too-large');
    await tick(300);
    const res = await r.for(H).get(`${H}/count`, { as: 'bytes', maxBytes: 100, lane: 'foreground' });
    await res.body!.read();
    expect(await kindOf(res.body!.read())).toBe('too-large');
  });

  it("'json' parses; non-JSON → 'parse'; non-2xx returns the status without a body", async () => {
    const fetch = scriptedFetch(() => 0, (u) => (u.endsWith('/j') ? { body: '{"a":1}' } : u.endsWith('/html') ? { body: '<html>' } : { status: 512, body: 'err' }));
    const r = createHttpRouter({ fetch, canSetForbiddenHeaders: false, corsApplies: false }, { ...timers(), policy: { minSpacingMs: 0 } });
    expect((await r.for(H).get(`${H}/j`)).json).toEqual({ a: 1 });
    expect(await kindOf(r.for(H).get(`${H}/html`))).toBe('parse');
    const e = await r.for(H).get(`${H}/e`);
    expect(e.status).toBe(512);
    expect(e.json).toBeUndefined();
  });
});

describe('CORS, mixed content, simple GETs', () => {
  it('status 0 / opaque / TypeError → cors (web); TypeError → network (native)', async () => {
    const opaque = scriptedFetch(() => 0, () => ({ status: 0, type: 'opaque' }));
    const r = createHttpRouter({ fetch: opaque, canSetForbiddenHeaders: false, corsApplies: true }, timers());
    expect(await kindOf(r.for(H).get(`${H}/x`, { lane: 'foreground' }))).toBe('cors');
    const failing = (() => Promise.reject(new TypeError('Failed to fetch'))) as never;
    const web = createHttpRouter({ fetch: failing, canSetForbiddenHeaders: false, corsApplies: true }, timers());
    expect(await kindOf(web.for(H).get(`${H}/x`, { lane: 'foreground' }))).toBe('cors');
    const native = createHttpRouter({ fetch: failing, canSetForbiddenHeaders: true, corsApplies: false }, timers());
    expect(await kindOf(native.for(H).get(`${H}/x`, { lane: 'foreground' }))).toBe('network');
  });

  it('classifyFinalUrl and mixed-content from an https page', async () => {
    expect(classifyFinalUrl('https:', 'http://edge.example.test/a')).toBe('mixed-content');
    expect(classifyFinalUrl('https:', 'https://edge.example.test/a')).toBe('ok');
    expect(classifyFinalUrl('http:', 'http://edge.example.test/a')).toBe('ok');
    expect(classifyFinalUrl(undefined, 'http://edge.example.test/a')).toBe('ok');
    const redirect = scriptedFetch(() => 0, () => ({ url: 'http://edge.example.test/list', redirected: true, body: '[]' }));
    const r = createHttpRouter({ fetch: redirect, canSetForbiddenHeaders: false, corsApplies: true }, { ...timers(), pageProtocol: 'https:' });
    expect(await kindOf(r.for('https://panel.example.test').get('https://panel.example.test/list', { lane: 'foreground' }))).toBe('mixed-content');
    const failing = (() => Promise.reject(new TypeError('Failed to fetch'))) as never;
    const r2 = createHttpRouter({ fetch: failing, canSetForbiddenHeaders: false, corsApplies: true }, { ...timers(), pageProtocol: 'https:' });
    expect(await kindOf(r2.for(H).get(`${H}/x`, { lane: 'foreground' }))).toBe('mixed-content');
  });

  it('never sends Content-Type; no headers at all where CORS applies; GET + credentials omit', async () => {
    const f1 = scriptedFetch(() => 0, () => ({ body: '{}' }));
    const web = createHttpRouter({ fetch: f1, canSetForbiddenHeaders: false, corsApplies: true }, timers());
    await web.for(H).get(`${H}/a`, { headers: { 'X-Custom': '1', 'Content-Type': 'application/json' }, lane: 'foreground' });
    expect(f1.calls[0]!.init).toMatchObject({ method: 'GET', credentials: 'omit' });
    expect(f1.calls[0]!.init?.headers).toBeUndefined();
    const f2 = scriptedFetch(() => 0, () => ({ body: '{}' }));
    const native = createHttpRouter({ fetch: f2, canSetForbiddenHeaders: true, corsApplies: false }, timers());
    await native.for(H).get(`${H}/a`, { headers: { 'User-Agent': 'UA', 'Content-Type': 'application/json' }, lane: 'foreground' });
    expect(f2.calls[0]!.init?.headers).toEqual({ 'User-Agent': 'UA' });
  });
});

describe('router + account meter', () => {
  it('max 1: lanes merge into one slot, foreground goes first', async () => {
    const meter = createAccountMeter(1);
    const fetch = scriptedFetch(() => 0);
    const r = createHttpRouter({ fetch, canSetForbiddenHeaders: false, corsApplies: false }, { ...timers(), meterFor: () => meter });
    const bg1 = r.for(H).get(`${H}/bg1`, { lane: 'background', as: 'text' });
    await tick(0);
    const bg2 = r.for('http://second.example.test').get('http://second.example.test/bg2', { lane: 'background', as: 'text' });
    const fg = r.for(H).get(`${H}/fg`, { lane: 'foreground', as: 'text' });
    await tick(0);
    expect(fetch.calls.map((c) => c.url)).toEqual([`${H}/bg1`]);
    fetch.calls[0]!.resolve({ body: '1' });
    await tick(0);
    expect(fetch.calls.map((c) => c.url)).toEqual([`${H}/bg1`, `${H}/fg`]);
    fetch.calls[1]!.resolve({ body: 'f' });
    await tick(0);
    fetch.calls[2]!.resolve({ body: '2' });
    await Promise.all([bg1, bg2, fg]);
    expect(meter.api).toBe(0);
  });

  it('abort while waiting for a meter slot rejects at once, drops the waiter and frees the lane', async () => {
    const meter = createAccountMeter(1);
    const lease = await createConnectionGuard(meter).acquire('acc', 'main'); // the single stream is playing
    const fetch = scriptedFetch(() => 0, () => ({ body: 'ok' }));
    const r = createHttpRouter({ fetch, canSetForbiddenHeaders: false, corsApplies: false }, { ...timers(), meterFor: () => meter });
    const ac = new AbortController();
    const bg = r.for(H).get(`${H}/bg`, { lane: 'background', as: 'text', signal: ac.signal });
    const outcome = kindOf(bg);
    await tick(10);
    expect(fetch.calls.length).toBe(0); // background may not run beside the single stream
    const t0 = Date.now();
    ac.abort();
    let kind = '';
    void outcome.then((k) => { kind = k; });
    await tick(0);
    expect(kind).toBe('aborted');
    expect(Date.now() - t0).toBeLessThan(100);
    // The lane is free again: a later background request runs once the stream ends.
    const next = r.for(H).get(`${H}/next`, { lane: 'background', as: 'text' });
    lease.release();
    await tick(300);
    expect((await next).text).toBe('ok');
    expect(fetch.calls.map((c) => c.url)).toEqual([`${H}/next`]);
    expect(meter.api).toBe(0);
  });

  it('abort while the foreground lane waits at the combined ceiling (max 2) rejects at once', async () => {
    const meter = createAccountMeter(2);
    const g = createConnectionGuard(meter);
    const a = await g.acquire('acc', 'main');
    const holdBg = await meter.acquireApi('foreground'); // streams + api = 2
    const fetch = scriptedFetch(() => 0, () => ({ body: 'ok' }));
    const r = createHttpRouter({ fetch, canSetForbiddenHeaders: false, corsApplies: false }, { ...timers(), meterFor: () => meter });
    const ac = new AbortController();
    const outcome = kindOf(r.for(H).get(`${H}/fg`, { lane: 'foreground', as: 'text', signal: ac.signal }));
    await tick(5);
    ac.abort();
    let kind = '';
    void outcome.then((k) => { kind = k; });
    await tick(0);
    expect(kind).toBe('aborted');
    expect(fetch.calls.length).toBe(0);
    holdBg(); a.release();
    expect(meter.api + meter.streams).toBe(0);
  });
});
