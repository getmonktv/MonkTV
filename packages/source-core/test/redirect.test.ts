// `redirect` of HttpClient.get over real sockets (loopback, port 0; two ports are two origins). Synthetic values only.
import { createServer } from 'node:http';
import type { IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHttpRouter } from '../src/index';
import type { FetchLike } from '../src/index';

const IDENTITY = { Cookie: 'mac=00%3A1A%3A79%3A00%3A00%3A01', Authorization: 'Bearer synthetic-token', 'X-User-Agent': 'Model: MAG250; Link: WiFi' };
const QUERY = '?action=do_auth&login=synthetic-login&password=synthetic-pass&mac=00%3A1A%3A79%3A00%3A00%3A01';
let first: Server, other: Server;
let atOther: IncomingMessage[] = [];
const inits: Parameters<FetchLike>[1][] = [];
const at = (s: Server): string => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
const listen = (h: Parameters<typeof createServer>[1]): Promise<Server> => new Promise((r) => { const s = createServer(h as never); s.listen(0, '127.0.0.1', () => r(s)); });
const transport: FetchLike = (url, init) => { inits.push(init); return fetch(url, init as RequestInit) as never; };
const client = () => createHttpRouter({ fetch: transport, canSetForbiddenHeaders: true, corsApplies: false }, { policy: { minSpacingMs: 0 } }).for(at(first));

beforeAll(async () => {
  other = await listen((q, s) => { atOther.push(q); s.end('{}'); });
  first = await listen((q, s) => { s.writeHead(302, { Location: at(other) + q.url }); s.end(); });
});
afterAll(() => { first.close(); other.close(); });
beforeEach(() => { atOther = []; inits.length = 0; });

describe('redirect', () => {
  it('the default is unchanged: no option is passed on, and the transport follows', async () => {
    const r = await client().get(`${at(first)}/x`, { lane: 'foreground' });
    expect(inits).toHaveLength(1);
    expect('redirect' in inits[0]!).toBe(false);
    expect(inits[0]).toMatchObject({ method: 'GET', credentials: 'omit' });
    expect(r).toMatchObject({ status: 200, redirected: true, finalUrl: `${at(other)}/x` });
    expect(atOther).toHaveLength(1);
  });

  it("'follow' and 'manual' reach the transport", async () => {
    await client().get(`${at(first)}/x`, { lane: 'foreground', redirect: 'follow' });
    await client().get(`${at(first)}/x`, { lane: 'foreground', redirect: 'manual' });
    expect(inits.map((i) => i!.redirect)).toEqual(['follow', 'manual']);
  });

  it("'manual': the 3xx is the result, its Location is readable, and the other origin gets no header, no query, nothing", async () => {
    const c = client();
    const r = await c.get(`${at(first)}/portal.php${QUERY}`, { lane: 'foreground', redirect: 'manual', headers: IDENTITY });
    expect(r).toMatchObject({ status: 302, redirected: false, finalUrl: `${at(first)}/portal.php${QUERY}` });
    expect(r.headers('location')).toBe(`${at(other)}/portal.php${QUERY}`);
    expect(inits[0]!.headers).toEqual(IDENTITY);
    expect(atOther).toEqual([]);
    // The lane and the host stay usable: a redirect is no refusal.
    expect((await c.get(`${at(first)}/again`, { lane: 'foreground', redirect: 'manual' })).status).toBe(302);
    expect(atOther).toEqual([]);
  });
});
