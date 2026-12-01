// The client against tests/stremio-mock/server.mjs, through the real HttpRouter. It also covers the mock: request log,
// counters, media. Cache fields: stremio-addon-sdk docs/api/requests/defineStreamHandler.md and src/getRouter.js.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
// @ts-ignore -- plain ESM module without types
import { HASH, MANIFESTS, start } from '../../../tests/stremio-mock/server.mjs';
import { createHttpRouter } from '@monktv/source-core';
import type { FetchLike, HttpRouter, ResponseLike } from '@monktv/source-core';
import { catalogRequest, createAddonClient, parseInstallUrl, parseManifest, streamVerdict, toPlayerSource } from '../src/index';
import type { AddonClientOptions, AddonInstall, AddonStreams, InstalledAddon, StreamRequest } from '../src/index';

let m: any;
let ctl: AbortController;
let clock: number;
const film: StreamRequest = { type: 'movie', imdb: 'tt1254207' };

beforeAll(async () => { m = await start(); });
afterAll(() => m.close());
beforeEach(() => { m.reset(); m.state.slowMs = 60_000; ctl = new AbortController(); clock = 1_000_000; });
// No test plays anything: no stream URL is ever contacted.
afterEach(() => { ctl.abort(); expect(m.stats().media).toBe(0); expect(m.stats().preflights).toBe(0); });

/** A browser's CORS check, which Node's fetch does not do: no header, no answer. */
const browserFetch: FetchLike = async (url, init) => {
  const r = await fetch(url, init as RequestInit);
  if (!r.headers.get('access-control-allow-origin')) throw new TypeError('Failed to fetch');
  return r as unknown as ResponseLike;
};
/** One router per add-on, as the app should do. */
function client(o: Partial<AddonClientOptions> = {}) {
  const routers = new Map<string, HttpRouter>();
  const http = (id: string): HttpRouter => {
    const r = routers.get(id) ?? createHttpRouter({ fetch: browserFetch, canSetForbiddenHeaders: false, corsApplies: true }, { policy: { minSpacingMs: 0 } });
    routers.set(id, r);
    return r;
  };
  return createAddonClient({ http, now: () => clock, ...o });
}
const install = (name: string, configuration?: string): AddonInstall => {
  const r = parseInstallUrl(m.manifest(name, configuration));
  if (!r.ok) throw new Error(r.reason);
  return r.install;
};
const addon = (name: string, configuration?: string): InstalledAddon => {
  const raw = MANIFESTS[name];
  const r = parseManifest(typeof raw === 'function' ? raw(configuration) : raw);
  if (!r.ok) throw new Error(r.field);
  return { install: install(name, configuration), manifest: r.manifest };
};
const ask = async (c: ReturnType<typeof client>, a: InstalledAddon): Promise<AddonStreams> => {
  const t = c.title(film, [a], { signal: ctl.signal });
  await t.ask();
  return t.results()[0]!;
};

describe('manifest', () => {
  it('reads an add-on with one simple GET', async () => {
    expect(await client().manifest(install('simple'))).toMatchObject({ ok: true, manifest: { id: 'org.example.simple', idPrefixes: ['tt'] } });
    expect(m.stats().requests).toHaveLength(1);
    expect(m.stats().requests[0]).toMatchObject({ method: 'GET', path: '/simple/manifest.json' });
    expect(m.stats().requests[0].headers['content-type']).toBeUndefined();
  });

  it('gives the hints, and a reason for each failure', async () => {
    const c = client();
    expect(await c.manifest(install('adult'))).toMatchObject({ ok: true, manifest: { behaviorHints: { adult: true } } });
    expect(await c.manifest(install('p2p'))).toMatchObject({ ok: true, manifest: { behaviorHints: { p2p: true } } });
    expect(await c.manifest(install('invalid'))).toEqual({ ok: false, error: { reason: 'invalid-manifest', field: 'resources' } });
    expect(await c.manifest(install('huge'))).toEqual({ ok: false, error: { reason: 'too-large' } });
    expect(await c.manifest(install('missing'))).toEqual({ ok: false, error: { reason: 'http-status', status: 404 } });
    expect(await c.manifest(install('nocors'))).toEqual({ ok: false, error: { reason: 'cors' } });
  });

  it('needs its configuration first; the configured URL is kept as it is', async () => {
    const c = client();
    const r = await c.manifest(install('config'));
    expect(r).toMatchObject({ ok: false, error: { reason: 'needs-configuration' }, configureUrl: `${m.url}/config/configure` });
    expect(m.count('config', 'configure')).toBe(0);
    expect(await c.manifest(install('config', 'K%7Cey=S3cret|x'))).toMatchObject({ ok: true });
    expect(m.stats().requests[1].path).toBe('/config/K%7Cey=S3cret|x/manifest.json');
  });

  it('refuses http on an https page without a request', async () => {
    expect(await client({ pageProtocol: 'https:' }).manifest(install('simple'))).toEqual({ ok: false, error: { reason: 'mixed-content' } });
    expect(m.stats().requests).toHaveLength(0);
  });

  it('an unreachable host and an abort, with nothing of the URL in the result', async () => {
    const gone = parseInstallUrl('http://127.0.0.1:1/S3cretPath/manifest.json?k=S3cretKey');
    if (!gone.ok) throw new Error();
    const r = await client().manifest(gone.install);
    expect(r).toEqual({ ok: false, error: { reason: 'cors' } });
    const native = createHttpRouter({ fetch: fetch as unknown as FetchLike, canSetForbiddenHeaders: true, corsApplies: false });
    expect(await createAddonClient({ http: native }).manifest(gone.install)).toEqual({ ok: false, error: { reason: 'network' } });
    expect(await client().manifest(install('simple'), AbortSignal.abort())).toEqual({ ok: false, error: { reason: 'aborted' } });
    expect(JSON.stringify(gone.install.id + JSON.stringify(r))).not.toContain('S3cret');
  });
});

describe('title', () => {
  it('asks only the add-ons that answer the title, each once; creating it asks nothing', async () => {
    const c = client();
    const all = ['simple', 'object', 'prefixes', 'tmdb', 'config', 'catalog'].map((n) => addon(n));
    const t = c.title({ type: 'movie', imdb: 'tt0000001', tmdb: 603 }, [...all, all[0]!], { signal: ctl.signal });
    expect(t.addons).toEqual([install('simple').id, install('tmdb').id]);
    expect(t.results()).toEqual([]);
    expect(m.stats().requests).toHaveLength(0);
    await Promise.all([t.ask(), t.ask()]);
    await t.ask();
    expect(m.stats().requests.map((r: any) => r.path)).toEqual(expect.arrayContaining(['/simple/stream/movie/tt0000001.json', '/tmdb/stream/movie/tmdb%3A603.json']));
    expect(m.stats().requests).toHaveLength(2);
    expect(t.results().map((r) => [r.status, r.streams.length])).toEqual([['done', 1], ['done', 1]]);
  });

  it('encodes an episode, and keeps the configuration and the query of the URL', async () => {
    const a = addon('config', 'K%7Cey=S3cret|x');
    const withQuery = parseInstallUrl(`${a.install.url}?q=a%20b`);
    if (!withQuery.ok) throw new Error();
    const t = client().title({ type: 'series', imdb: 'tt0898266', season: 9, episode: 17 }, [{ ...a, install: withQuery.install }], { signal: ctl.signal });
    await t.ask();
    expect(m.stats().requests[0].path).toBe('/config/K%7Cey=S3cret|x/stream/series/tt0898266%3A9%3A17.json?q=a%20b');
    expect(JSON.stringify(t.results().map((r) => ({ ...r, streams: [] })))).not.toContain('S3cret');
  });

  it('one add-on that is slow or fails does not hold the others; results come one at a time, in order', async () => {
    m.state.slowMs = 300;
    const seen: string[] = [];
    const t = client().title(film, ['slow', 'fail', 'simple'].map((n) => addon(n)), {
      signal: ctl.signal, onChange: () => seen.push(t.results().map((r) => r.status[0]).join('')),
    });
    const done = t.ask();
    expect(seen).toEqual(['lll']);
    await done;
    expect(seen).toHaveLength(4);
    expect(seen[2]).toBe('led');
    expect(seen[3]).toBe('ded');
    expect(t.results()[1]!.error).toEqual({ reason: 'http-status', status: 500 });
  });

  it('gives a reason for each failure', async () => {
    const c = client({ timeoutMs: 400 });
    expect((await ask(c, addon('slow'))).error).toEqual({ reason: 'timeout' });
    await new Promise((r) => setTimeout(r, 50));
    expect(m.stats().aborted).toBe(1); // the request ended too
    expect((await ask(c, addon('notjson'))).error).toEqual({ reason: 'invalid-json' });
    expect((await ask(c, addon('bigstreams'))).error).toEqual({ reason: 'too-large' });
    expect((await ask(c, addon('nocors'))).error).toEqual({ reason: 'cors' });
    expect((await ask(c, addon('denied'))).error).toMatchObject({ reason: 'http-status', status: 403, retryAt: expect.any(Number) });
    expect((await ask(c, addon('denied'))).error).toMatchObject({ reason: 'cooldown', retryAt: expect.any(Number) });
    expect(m.count('denied')).toBe(1);
    expect(await ask(c, addon('empty'))).toMatchObject({ status: 'done', streams: [], skipped: {} });
    expect(await ask(c, addon('redirect'))).toMatchObject({ status: 'done', streams: [{ name: 'Mock 360p' }] });
  });

  it('the deadline covers the wait in a shared queue', async () => {
    const shared = createHttpRouter({ fetch: browserFetch, canSetForbiddenHeaders: false, corsApplies: true }, { policy: { minSpacingMs: 5000 } });
    const t = client({ http: shared, timeoutMs: 300 }).title(film, [addon('simple'), addon('cache')], { signal: ctl.signal });
    await t.ask();
    expect(t.results().map((r) => r.error?.reason)).toEqual([undefined, 'timeout']);
    expect(m.stats().requests).toHaveLength(1);
  });

  it('an abort ends the requests and nothing changes any more', async () => {
    m.state.slowMs = 200;
    let changes = 0;
    const t = client().title(film, [addon('slow')], { signal: ctl.signal, onChange: () => { changes++; } });
    const done = t.ask();
    await expect.poll(() => m.count('slow')).toBe(1);
    const before = t.results();
    ctl.abort();
    await done;
    await new Promise((r) => setTimeout(r, 300));
    expect(t.results()).toBe(before);
    expect(changes).toBe(1);
    expect(m.stats().aborted).toBe(1);
    await t.refresh();
    expect(m.count('slow')).toBe(1);
    const late = client().title(film, [addon('simple')], { signal: ctl.signal });
    await late.ask();
    expect([late.results(), m.count('simple')]).toEqual([[], 0]);
  });

  it('a late answer to an older request does not replace a newer one', async () => {
    const waiting: ((body: string) => void)[] = [];
    const fetchLike: FetchLike = () => new Promise((resolve) => { waiting.push((body) => resolve(new Response(body) as unknown as ResponseLike)); });
    // A router per request, so that both run at once.
    const t = client({ http: () => createHttpRouter({ fetch: fetchLike, canSetForbiddenHeaders: true, corsApplies: false }) }).title(film, [addon('simple')], { signal: ctl.signal });
    const body = (name: string) => JSON.stringify({ streams: [{ url: 'https://media.example.org/x.mp4', name }], cacheMaxAge: 60 });
    const first = t.ask(), second = t.refresh();
    waiting[1]!(body('new'));
    await second;
    waiting[0]!(body('old'));
    await first;
    expect(t.results()[0]!.streams[0]!.name).toBe('new');
  });

  it('refresh asks one add-on or all again, and ask() does not repeat it', async () => {
    const c = client(), a = addon('cache'), b = addon('simple');
    const t = c.title(film, [a, b], { signal: ctl.signal });
    await t.refresh(a.install.id);
    expect([m.count('cache'), m.count('simple')]).toEqual([1, 0]);
    await t.ask();
    expect([m.count('cache'), m.count('simple')]).toEqual([1, 1]);
    await t.refresh();
    expect([m.count('cache'), m.count('simple')]).toEqual([2, 2]);
    expect(t.results()[0]!.streams[0]!.description).toBe('Mock answer 2');
    await t.refresh('addon_unknown');
    expect(m.stats().requests).toHaveLength(4);
  });

  it('a listener that throws changes nothing', async () => {
    const t = client().title(film, [addon('simple')], { signal: ctl.signal, onChange: () => { throw new Error('x'); } });
    await t.ask();
    expect(t.results()[0]!.status).toBe('done');
  });
});

describe('memory', () => {
  const asks = async (c: ReturnType<typeof client>, name: string, at: number): Promise<number> => {
    clock = 1_000_000 + at * 1000;
    await ask(c, addon(name));
    return m.count(name);
  };

  it('cacheMaxAge, Cache-Control, no-store, and nothing without a lifetime', async () => {
    const c = client();
    expect([await asks(c, 'cache', 0), await asks(c, 'cache', 119), await asks(c, 'cache', 121)]).toEqual([1, 1, 2]);
    expect([await asks(c, 'header', 0), await asks(c, 'header', 29), await asks(c, 'header', 31)]).toEqual([1, 1, 2]);
    expect([await asks(c, 'nostore', 0), await asks(c, 'nostore', 1)]).toEqual([1, 2]);
    expect([await asks(c, 'simple', 0), await asks(c, 'simple', 1)]).toEqual([1, 2]);
  });

  it('a link that can be temporary is kept for at most a minute', async () => {
    const c = client();
    expect([await asks(c, 'temporary', 0), await asks(c, 'temporary', 59), await asks(c, 'temporary', 61)]).toEqual([1, 1, 2]);
  });

  it('staleRevalidate shows the older answer while it asks; staleError keeps it when that fails', async () => {
    const c = client(), a = addon('stale');
    await ask(c, a);
    clock += 30_000;
    const seen: unknown[] = [];
    const t = c.title(film, [a], { signal: ctl.signal, onChange: () => { const r = t.results()[0]!; seen.push([r.status, r.stale, r.streams[0]?.description]); } });
    await t.ask();
    expect(seen).toEqual([['loading', true, 'Mock answer 1'], ['done', undefined, 'Mock answer 2']]);
    clock += 150_000;
    m.state.down.add('stale');
    expect(await ask(c, a)).toMatchObject({ status: 'error', stale: true, error: { reason: 'http-status', status: 500 }, streams: [{ description: 'Mock answer 2' }] });
    clock += 100_000;
    expect(await ask(c, a)).toMatchObject({ status: 'error', streams: [] });
  });

  it('failures are not kept', async () => {
    const c = client();
    m.state.down.add('cache');
    expect((await ask(c, addon('cache'))).status).toBe('error');
    m.state.down.clear();
    expect((await ask(c, addon('cache'))).status).toBe('done');
    expect(m.count('cache')).toBe(2);
  });

  it('is bounded, and forget() also drops an answer on its way', async () => {
    const c = client(), a = addon('cache');
    const get = async (n: number) => { await c.title({ type: 'movie', imdb: `tt${n}` }, [a], { signal: ctl.signal }).ask(); };
    for (let n = 1; n <= 41; n++) await get(n);
    await get(41);
    expect(m.count('cache')).toBe(41);
    await get(1); // the oldest one went
    expect(m.count('cache')).toBe(42);
    c.forget(addon('simple').install);
    await get(41);
    expect(m.count('cache')).toBe(42);
    c.forget(a.install);
    await get(41);
    expect(m.count('cache')).toBe(43);
    const onItsWay = get(99);
    c.forget();
    await onItsWay;
    await get(99);
    expect(m.count('cache')).toBe(45);
  });
});

describe('streams of every kind', () => {
  it('only http(s) links are kept; the rest is counted; no stream URL is contacted', async () => {
    const c = client();
    const kinds = await ask(c, addon('kinds'));
    expect(kinds.streams.map((s) => streamVerdict(s, { canSetForbiddenHeaders: false, pageProtocol: 'https:' }).verdict)).toEqual(['no', 'maybe', 'no', 'maybe']);
    expect(kinds.skipped).toEqual({ torrent: 2, youtube: 1, external: 2, usenet: 1, archive: 5, scheme: 3 });
    expect(await ask(c, addon('p2p'))).toMatchObject({ status: 'done', streams: [], skipped: { torrent: 3 } });
    expect(JSON.stringify(await ask(c, addon('p2p')))).not.toContain(HASH);
    expect((await ask(c, addon('malformed')))).toMatchObject({ streams: [{ url: 'https://media.example.org/ok.mp4' }], skipped: { malformed: 9 } });
    const [referer, custom] = (await ask(c, addon('headers'))).streams;
    const web = { canSetForbiddenHeaders: false };
    expect(streamVerdict(referer!, web).issues[0]).toEqual({ code: 'headers-forbidden', headers: ['Referer'] });
    expect(toPlayerSource(referer!, web).headers).toBeUndefined();
    expect(toPlayerSource(custom!, web)).toMatchObject({ headers: { Authorization: 'Bearer mock-secret' }, mimeType: 'video/mp4' });
    const subs = toPlayerSource((await ask(c, addon('subtitles'))).streams[0]!, web).subtitles;
    expect(subs!.map((s) => [s.format, s.language])).toEqual([['vtt', 'eng'], ['srt', 'ita']]);
    expect(m.stats().requests.every((r: any) => r.resource === 'stream')).toBe(true);
  });
});

describe('catalog', () => {
  it('reads pages, a search and a required genre', async () => {
    const c = client(), a = addon('catalog');
    const [all, genre, search] = a.manifest.catalogs as any[];
    const first = await c.catalog(a, all, catalogRequest(all)!);
    expect(first).toMatchObject({ ok: true, next: 100 });
    expect(first.ok && first.cards[0]).toEqual({ id: 'tt0000001', type: 'movie', name: 'Mock Film 1', poster: 'https://example.org/poster/1.png', year: 2000 });
    const second = await c.catalog(a, all, catalogRequest(all, { skip: 100 })!);
    expect(second.ok && [second.cards.length, second.next]).toEqual([30, undefined]);
    expect(await c.catalog(a, all, catalogRequest(all, { search: 'a & b=c/è' })!)).toMatchObject({ ok: true, cards: [{ name: 'Found' }] });
    expect(await c.catalog(a, genre, catalogRequest(genre)!)).toMatchObject({ ok: true, cards: expect.arrayContaining([expect.objectContaining({ name: 'Action & more Film 1' })]) });
    expect(catalogRequest(search)).toBeUndefined();
    expect(m.stats().requests.map((r: any) => r.path.slice('/catalog/catalog/movie/'.length))).toEqual([
      'all%20films%2F%C3%A8.json', 'all%20films%2F%C3%A8/skip=100.json', 'all%20films%2F%C3%A8/search=a%20%26%20b%3Dc%2F%C3%A8.json', 'genre/genre=Action%20%26%20more.json',
    ]);
  });

  it('a failure has a reason', async () => {
    const a = addon('catalog');
    m.state.down.add('catalog');
    expect(await client().catalog(a, a.manifest.catalogs[0]!, [])).toEqual({ ok: false, error: { reason: 'http-status', status: 500 } });
  });
});

describe('the mock', () => {
  it('counts every media request, HEAD and Range too', async () => {
    const url = `${m.url}/media/mp4_h264_aac.mp4`;
    const part = await fetch(url, { headers: { Range: 'bytes=0-9' } });
    expect([part.status, (await part.arrayBuffer()).byteLength]).toEqual([206, 10]);
    await fetch(url, { method: 'HEAD' });
    expect((await (await fetch(`${m.url}/__stats`)).json()).media).toBe(2);
    m.reset();
  });
});
