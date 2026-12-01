/// <reference types="node" />
// Content runtime against the local mock's TMDB and Cinemeta: which provider is active, when requests are made, what is
// kept and for how long, what a change of provider, key or language drops, and what a wrong id may show.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cinemetaEntry } from '@monktv/meta-cinemeta/descriptor';
import { CINEMETA_MAX_AGE_MS, isFailedResult } from '@monktv/meta-core';
import { mdblistEntry } from '@monktv/meta-mdblist/descriptor';
import { tmdbEntry } from '@monktv/meta-tmdb/descriptor';
import type { BuildTarget, FetchLike, ItemRef, RowView } from '@monktv/source-core';
// @ts-ignore untyped .mjs test helper (tests/iptv-mock)
import { startMock } from '../../../../../tests/iptv-mock/server.mjs';
import { PREF } from '../settings/prefs';
import { createSettingsBackend } from '../settings/backend';
import { createContent, metaBaseParam, PROVIDER_LISTS } from './index';
import { createSession, IDS_MAX } from './session';

interface Mock { url: string; reset(): void; close(): Promise<void> }
let m: Mock;
beforeAll(async () => { m = await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: false }) as Mock; });
afterAll(async () => { await m.close(); });
beforeEach(() => { m.reset(); });

const TARGET: BuildTarget = { id: 'web', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'desktop' };
const KEY = PREF.metaSecret('tmdb', 'apiKey');
const GOOD = 'tmdb-test-key';
// Work 1 of the synthetic catalog (known to both services) and an outside title.
const W1 = { title: 'La Ponte Infinito Ombra', year: 2010, tmdb: 10003, imdb: 'tt1000001' };

function fetcher() {
  const urls: URL[] = [];
  let hold: Promise<void> | undefined;
  const fetchLike: FetchLike = async (url, init) => {
    urls.push(new URL(url));
    if (hold) await hold;
    return await fetch(url, init as RequestInit) as unknown as Awaited<ReturnType<FetchLike>>;
  };
  return { fetchLike, urls, paths: () => urls.map((u) => decodeURIComponent(u.pathname)), hold(p: Promise<void> | undefined) { hold = p; } };
}

function setup(o: { saved?: Record<string, string>; prefs?: Record<string, unknown>; hydrated?: (p: Promise<void>) => Promise<void> } = {}) {
  const prefs = new Map(Object.entries(o.prefs ?? {}).map(([k, v]) => [`set:${k}`, JSON.stringify(v)]));
  const settings = createSettingsBackend({ get: (k) => prefs.get(k), set: (k, v) => { prefs.set(k, v); } },
    { read: () => Promise.resolve(o.saved ?? {}), write: () => Promise.resolve() });
  const f = fetcher();
  const hydrated = settings.hydrate([KEY]);
  const { content, meta } = createContent({
    entries: [cinemetaEntry, tmdbEntry], settings, hydrated: o.hydrated ? o.hydrated(hydrated) : hydrated, deviceLocale: 'it', target: TARGET,
    fetch: f.fetchLike, testBase: m.url,
  });
  let changes = 0;
  content.on(() => { changes++; });
  return { settings, content, meta, f, changes: () => changes };
}
const TMDB_ON = { [PREF.metaEnabled('tmdb')]: true };
const CINEMETA_ON = { [PREF.metaAccepted('cinemeta')]: true, [PREF.metaEnabled('cinemeta')]: true };
const tick = () => new Promise((r) => setTimeout(r, 5));
const deferred = () => { let open = (): void => undefined; const wait = new Promise<void>((r) => { open = r; }); return { wait, open }; };

describe('the active provider', () => {
  it('none: nothing is asked and nothing answered', async () => {
    const cases: [Record<string, unknown>, Record<string, string>][] = [
      [{}, {}], [{}, { [KEY]: GOOD }], [TMDB_ON, {}], [{ [PREF.metaEnabled('cinemeta')]: true }, {}], [{ [PREF.metaAccepted('cinemeta')]: true }, {}],
    ];
    for (const [prefs, saved] of cases) {
      const { content, meta, f } = setup({ prefs, saved });
      await tick();
      expect([content.provider(), content.lists(), content.attribution()]).toEqual([undefined, [], undefined]);
      expect([await content.list('popular'), await content.search('quartz'), await content.title('tmdb:movie:900001')]).toEqual([[], [], undefined]);
      expect(await meta.view(refOf('movie'), rowOf(`${W1.title} (${W1.year})`))).toBeUndefined();
      expect(f.urls.length).toBe(0);
    }
  });

  it('TMDB with its key first, else Cinemeta; changes are told and follow Settings', async () => {
    const { settings, content, changes } = setup({ prefs: { ...TMDB_ON, ...CINEMETA_ON }, saved: { [KEY]: GOOD } });
    // The key is still loading: neither TMDB nor Cinemeta yet.
    expect(content.provider()).toBeUndefined();
    await tick();
    expect([content.provider(), changes()]).toEqual(['tmdb', 1]);
    expect(content.attribution()).toContain('TMDB');
    await settings.secrets.del(KEY);
    expect([content.provider(), content.lists(), content.attribution(), changes()]).toEqual(['cinemeta', ['popular', 'featured'], undefined, 2]);
    await settings.secrets.set(KEY, GOOD);
    expect(content.provider()).toBe('tmdb');
    await settings.set(PREF.metaEnabled('tmdb'), false);
    expect(content.provider()).toBe('cinemeta');
    await settings.set(PREF.metaEnabled('cinemeta'), false);
    expect([content.provider(), changes()]).toEqual([undefined, 5]);
    await settings.set(PREF.previews, true);
    expect(changes()).toBe(5);
  });

  it('falls back to Cinemeta when the saved secrets cannot be read', async () => {
    const { content } = setup({ prefs: { ...TMDB_ON, ...CINEMETA_ON }, hydrated: (p) => p.then(() => { throw new Error('storage'); }) });
    await tick();
    expect(content.provider()).toBe('cinemeta');
  });

  it('the list names known before the provider is loaded are the provider\'s own', async () => {
    expect((await tmdbEntry.load()).content!.lists).toEqual(PROVIDER_LISTS.tmdb);
    expect((await cinemetaEntry.load()).content!.lists).toEqual(PROVIDER_LISTS.cinemeta);
  });
});

describe('lists, searches and titles', () => {
  it('TMDB: one request each, shared in flight and kept; the language of Settings; cards by id; title with every name', async () => {
    const { content, f } = setup({ prefs: TMDB_ON, saved: { [KEY]: GOOD } });
    await tick();
    const [a, b] = await Promise.all([content.list('trending'), content.list('trending')]);
    expect(a).toBe(b);
    expect(a.length).toBe(20);
    await content.list('trending');
    expect(f.paths()).toEqual(['/tmdb/3/trending/movie/week']);
    expect(f.urls[0]!.searchParams.get('language')).toBe('it');
    expect(content.card('tmdb:movie:900001')!.title).toBe('Quartz Meridian');
    expect((await content.search(' Quartz ')).map((c) => c.id)).toEqual(['tmdb:movie:900001']);
    await content.search('quartz');
    expect(await content.search('  ')).toEqual([]);
    const t = await content.title('tmdb:movie:900001');
    await content.title('tmdb:movie:900001');
    expect([t!.title, t!.titles]).toEqual(['Quartz Meridian', ['Quartz Meridian', 'English Quartz Meridian', 'Otra Quartz Meridian']]);
    expect(await content.title('tmdb:movie:999999')).toBeUndefined();
    expect(f.paths().slice(1)).toEqual(['/tmdb/3/search/movie', '/tmdb/3/movie/900001', '/tmdb/3/movie/999999']);
  });

  it('Cinemeta: its own lists, search and titles', async () => {
    const { content, f } = setup({ prefs: CINEMETA_ON });
    expect((await content.list('featured')).length).toBe(50);
    expect((await content.search('quartz')).map((c) => c.id)).toEqual(['imdb:tt9000001']);
    expect((await content.title('imdb:tt9000001'))!.titles).toEqual(['Quartz Meridian']);
    expect(f.paths()).toEqual(['/cinemeta/catalog/movie/imdbRating.json', '/cinemeta/catalog/movie/top/search=quartz.json', '/cinemeta/meta/movie/tt9000001.json']);
  });

  it('series have their own lists, search and cache entries; default is movies', async () => {
    const { content, f } = setup({ prefs: TMDB_ON, saved: { [KEY]: GOOD } });
    await tick();
    expect(content.lists('series')).toEqual(['trending', 'today', 'now', 'popular', 'top', 'anime', 'kdrama']);
    const [movies, series] = await Promise.all([content.list('popular'), content.list('popular', 'series')]);
    expect([movies.every((c) => c.kind === 'movie'), series.every((c) => c.kind === 'series'), series.some((c) => c.title === 'Adult Series Row')]).toEqual([true, true, false]);
    expect(await content.list('popular', 'movie')).toBe(movies);
    expect(await content.list('popular', 'series')).toBe(series);
    await content.list('now', 'series');
    expect((await content.search('Quartz', 'series')).map((c) => c.id)).toEqual(['tmdb:tv:910002']);
    expect((await content.search('quartz')).map((c) => c.id)).toEqual(['tmdb:movie:900001']);
    await content.search('QUARTZ', 'series');
    const t = await content.title('tmdb:tv:910002');
    expect([t!.titles, t!.seasons]).toEqual([['Quartz Harbour', 'English Quartz Harbour', 'Otra Quartz Harbour'], 2]);
    expect(f.paths().map((p) => p.replace('/tmdb/3/', '')).sort()).toEqual(['movie/popular', 'search/movie', 'search/tv', 'tv/910002', 'tv/on_the_air', 'tv/popular']);
  });

  it('Cinemeta series: top and imdbRating, search, and the record of a card without a second guess', async () => {
    const { content, f } = setup({ prefs: CINEMETA_ON });
    const popular = await content.list('popular', 'series');
    expect([popular.length, popular.every((c) => c.kind === 'series'), content.lists('series')]).toEqual([50, true, ['popular', 'featured']]);
    await content.list('featured', 'series');
    expect((await content.search('quartz', 'series')).map((c) => c.id)).toEqual(['imdb:tt9100002']);
    expect((await content.title('imdb:tt9100002'))!.title).toBe('Quartz Harbour');
    expect(f.paths()).toEqual(['/cinemeta/catalog/series/top.json', '/cinemeta/catalog/series/imdbRating.json',
      '/cinemeta/catalog/series/top/search=quartz.json', '/cinemeta/meta/series/tt9100002.json']);
  });

  it('a new key, provider or language drops what was known', async () => {
    const { settings, content, f } = setup({ prefs: { ...TMDB_ON, ...CINEMETA_ON }, saved: { [KEY]: GOOD } });
    await tick();
    await content.list('popular');
    await settings.set(PREF.locale, 'en');
    expect(content.card('tmdb:movie:900001')).toBeUndefined();
    await content.list('popular');
    expect(f.urls.map((u) => u.searchParams.get('language'))).toEqual(['it', 'en']);
    await settings.secrets.del(KEY);
    expect((await content.list('popular'))[0]!.id).toMatch(/^imdb:/);
    expect([content.card('tmdb:movie:900001'), content.card('imdb:tt9000001')?.tmdb]).toEqual([undefined, 900001]);
  });

  it('a late answer of the old provider is ignored, and its queued requests are not sent', async () => {
    const { settings, content, f } = setup({ prefs: TMDB_ON, saved: { [KEY]: GOOD } });
    await tick();
    const gate = deferred();
    f.hold(gate.wait);
    const asked = [content.list('popular'), content.list('top'), content.list('now')];
    while (!f.urls.length) await tick();
    await settings.set(PREF.metaEnabled('tmdb'), false);
    const sent = f.urls.length;
    gate.open();
    for (const l of await Promise.all(asked)) expect([l, isFailedResult(l)]).toEqual([[], true]);
    await new Promise((r) => setTimeout(r, 120));
    expect([sent, f.urls.length, content.card('tmdb:movie:900001')]).toEqual([1, 1, undefined]);
  });

  it('close() ends what runs and what waits; a late answer is not used; the next call opens a new session', async () => {
    const { content, f, changes } = setup({ prefs: TMDB_ON, saved: { [KEY]: GOOD } });
    await tick();
    const before = changes();
    content.close();                                       // nothing open yet
    const gate = deferred();
    f.hold(gate.wait);
    const all = [content.list('popular'), content.list('trending'), content.search('quartz'), content.list('top'), content.list('now'), content.search('b'), content.search('c')];
    while (!f.urls.length) await tick();
    content.close();
    const lists = await Promise.all(all);
    const sent = f.urls.length;
    expect(lists.every((l) => l.length === 0 && isFailedResult(l))).toBe(true);
    gate.open();
    f.hold(undefined);
    await new Promise((r) => setTimeout(r, 300));
    expect(f.urls.length).toBe(sent);
    expect([content.provider(), changes()]).toEqual(['tmdb', before]);
    expect((await content.list('popular')).length).toBeGreaterThan(0);
  });

  it('a late good answer is ignored too (a provider that does not stop on abort)', async () => {
    const gate = deferred();
    let asked = 0;
    const card = { id: 'tmdb:movie:1', kind: 'movie', title: 'Old' } as const;
    const slow = { ...tmdbEntry, load: async () => ({ ...await tmdbEntry.load(), content: { lists: { movie: ['popular'], series: ['popular'] } as const, search: async () => [], list: async () => { asked++; await gate.wait; return [card]; } } }) };
    const settings = createSettingsBackend({ get: () => undefined, set: () => undefined }, { read: async () => ({ [KEY]: GOOD }), write: async () => undefined });
    await settings.set(PREF.metaEnabled('tmdb'), true);
    const hydrated = settings.hydrate([KEY]);
    const { content } = createContent({ entries: [slow], settings, hydrated, deviceLocale: 'it', target: TARGET, fetch: fetcher().fetchLike });
    await hydrated; await tick();
    const late = content.list('popular');
    while (!asked) await tick();
    await settings.set(PREF.locale, 'en');
    gate.open();
    const r = await late;
    expect([r, isFailedResult(r), content.card('tmdb:movie:1')]).toEqual([[], true, undefined]);
    expect(await content.list('popular')).toEqual([card]);
  });

  it('a wrong key fails without being kept; a new key works at once (new router, no 401 block)', async () => {
    const { settings, content, f } = setup({ prefs: TMDB_ON, saved: { [KEY]: 'wrong' } });
    await tick();
    const bad = await content.list('popular');
    expect([bad, isFailedResult(bad), f.urls.length]).toEqual([[], true, 1]);
    expect(await content.title('tmdb:movie:900001')).toBeUndefined();
    expect(f.urls.length).toBe(1);                                          // the router blocks the host after a 401
    await settings.secrets.set(KEY, GOOD);
    expect((await content.list('popular')).length).toBe(20);
    expect((await content.title('tmdb:movie:900001'))!.title).toBe('Quartz Meridian');
  });
});

describe('a session', () => {
  const open = (entry: typeof tmdbEntry, baseUrl: string, now: () => number) => {
    const f = fetcher();
    return { f, s: createSession({ entry, secrets: { apiKey: GOOD }, lang: 'it', target: TARGET, fetch: f.fetchLike, baseUrl, now }) };
  };
  it('keeps TMDB answers 6 h and Cinemeta answers for their max-age; a failure is asked again', async () => {
    let clock = 0;
    const t = open(tmdbEntry, `${m.url}/tmdb/3`, () => clock);
    await t.s.list('top', 'movie'); clock = 6 * 3_600_000 - 1; await t.s.list('top', 'movie');
    expect(t.f.urls.length).toBe(1);
    clock += 1; await t.s.list('top', 'movie');
    expect(t.f.urls.length).toBe(2);
    // A stand-in without a cache of its own (the real Cinemeta client also keeps answers, by its own clock).
    let asked = 0;
    const plain = { ...cinemetaEntry, load: async () => ({ ...await cinemetaEntry.load(), content: { lists: { movie: ['popular'], series: ['popular'] } as const, search: async () => [], list: async () => { asked++; return []; } } }) };
    clock = 0;
    const c = open(plain, '', () => clock);
    await c.s.list('popular', 'movie'); clock = CINEMETA_MAX_AGE_MS - 1; await c.s.list('popular', 'movie');
    expect(asked).toBe(1);
    clock += 1; await c.s.list('popular', 'movie');
    expect(asked).toBe(2);
    const gone = open(cinemetaEntry, `${m.url}/nowhere`, () => 0);
    await gone.s.list('popular', 'movie'); await gone.s.list('popular', 'movie');
    expect(gone.f.urls.length).toBe(2);
  });
  it('honours 429: waits for Retry-After and tries once more', async () => {
    const { s, f } = open(tmdbEntry, `${m.url}/x/rate=429;retry=1/tmdb/3`, () => Date.now());
    const t0 = Date.now();
    const r = await s.list('top', 'movie');
    expect([r, isFailedResult(r), f.urls.length]).toEqual([[], true, 2]);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(950);
  });
  it('is bounded: the oldest answer is asked again', async () => {
    const { s, f } = open(tmdbEntry, `${m.url}/tmdb/3`, () => 0);
    await s.title('tmdb:movie:900001');
    for (let i = 0; i < 399; i++) await s.title(`imdb:bad${i}`);             // no request: not an IMDb id
    await s.title('tmdb:movie:900001');
    expect(f.urls.length).toBe(1);
    for (let i = 0; i < 400; i++) await s.title(`imdb:bad${i}`);
    await s.title('tmdb:movie:900001');
    expect(f.urls.length).toBe(2);
  });
});

const refOf = (kind: 'live' | 'movie' | 'series'): ItemRef => ({ source: 'src_a', kind, rid: 1 });
const rowOf = (name: string): RowView => ({ ref: refOf('movie'), name, ext: 4 });

describe('meta.view', () => {
  const tmdb = async () => { const x = setup({ prefs: TMDB_ON, saved: { [KEY]: GOOD } }); await tick(); return x; };

  it('by the id of the detail, or by the cleaned title; the provider detail is merged in', async () => {
    const { meta, f } = await tmdb();
    const ref = refOf('movie');
    const byId = await meta.view(ref, rowOf(`IT| ${W1.title} (${W1.year}) 4K`), { ref, tmdb: W1.tmdb, plot: 'Trama', runtimeSec: 60 });
    expect(byId).toMatchObject({ id: `tmdb:movie:${W1.tmdb}`, title: W1.title, sources: { title: 'tmdb', plot: 'tmdb' } });
    expect(f.paths()).toEqual([`/tmdb/3/movie/${W1.tmdb}`]);
    const byTitle = await meta.view(ref, rowOf(`${W1.title} (${W1.year})`));
    expect([byTitle!.id, f.paths().slice(1)]).toEqual([`tmdb:movie:${W1.tmdb}`, ['/tmdb/3/search/movie']]);
    await meta.view(ref, rowOf(`${W1.title} (${W1.year})`));
    expect(f.urls.length).toBe(2);
  });

  it('a wrong id never shows another film; a wrong title or year alone does not hide it', async () => {
    const { meta } = await tmdb();
    const ref = refOf('movie');
    const view = (name: string) => meta.view(ref, rowOf(name), { ref, tmdb: W1.tmdb, released: '2010-01-01' });
    expect(await view('Totally Other Film (1985)')).toBeUndefined();
    expect((await view(`${W1.title} (1985)`))?.title).toBe(W1.title);
    expect((await view(`English ${W1.title} (1985)`))?.title).toBe(W1.title);
    expect((await view('Titolo Italiano (2011)'))?.title).toBe(W1.title);
    expect((await view('Titolo Italiano'))?.title).toBe(W1.title);
  });

  it('Cinemeta: English, so an Italian user keeps the provider\'s plot; live rows, no match and failures give undefined', async () => {
    const { meta, f } = setup({ prefs: CINEMETA_ON });
    const ref = refOf('movie');
    const v = await meta.view(ref, rowOf(`${W1.title} (${W1.year})`), { ref, tmdb: W1.tmdb, plot: 'Trama' });
    expect(v).toMatchObject({ id: `imdb:${W1.imdb}`, overview: 'Trama', lang: 'it', title: W1.title });
    expect((await meta.view(ref, rowOf(`${W1.title} (${W1.year})`)))!.overview).toMatch(/^EN /);
    const n = f.urls.length;
    expect(await meta.view(refOf('live'), rowOf('Rai 1'))).toBeUndefined();
    expect(f.urls.length).toBe(n);
    expect(await meta.view(ref, rowOf('Zzzq (1999)'))).toBeUndefined();
    expect(await meta.view(ref, undefined as never)).toBeUndefined();
  });
});

it('metaBase accepts only plain http URLs of this machine', () => {
  const of = (u: string) => metaBaseParam(`?muted=1&metaBase=${encodeURIComponent(u)}`);
  expect(of('http://127.0.0.1:4100/')).toBe('http://127.0.0.1:4100');
  expect(of('http://localhost:4100/x/rate=429;retry=1')).toBe('http://localhost:4100/x/rate=429;retry=1');
  for (const bad of ['https://evil.example', 'http://localhost.evil.example', 'http://localhost@evil.example', 'http://localhost:80@evil.example',
    'http://127.0.0.1.evil.example/', 'http://127.0.0.1:1/a@b', 'http://127.0.0.1:1/?x', 'javascript:alert(1)', '']) expect(of(bad)).toBeUndefined();
  expect([metaBaseParam(''), metaBaseParam('?metaBase=%')]).toEqual([undefined, undefined]);
});

describe('list services (MDBList)', () => {
  /** TMDB and MDBList on their real addresses, without the network. `mdb` answers each list. */
  function world(mdb: (path: string) => { status?: number; json?: unknown }, o: { noCard?: number } = {}) {
    const urls: URL[] = [];
    const fetchLike = (async (url: string) => {
      const u = new URL(url);
      urls.push(u);
      const id = Number(u.pathname.split('/').pop());
      const r = u.host === 'mdblist.com' ? mdb(u.pathname)
        : /\/(movie|tv)\/\d+$/.test(u.pathname) ? (id === o.noCard ? { status: 500, json: {} } : { json: { id, title: `T${id}`, name: `T${id}` } })
          : { json: { results: [{ id: 7, title: 'From TMDB', name: 'From TMDB' }] } };
      return new Response(JSON.stringify(r.json ?? null), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
    }) as unknown as FetchLike;
    let clock = 0;
    const open = (lists = [mdblistEntry]) => createSession({ entry: tmdbEntry, lists, secrets: { apiKey: GOOD }, lang: 'it', target: { ...TARGET, corsApplies: false }, fetch: fetchLike, now: () => clock });
    return { urls, open, pass(ms: number) { clock += ms; }, mdb: () => urls.filter((u) => u.host === 'mdblist.com'), cards: () => urls.filter((u) => /\/(movie|tv)\/\d+$/.test(u.pathname)) };
  }
  const items = (n: number, from = 100) => Array.from({ length: n }, (_, k) => ({ id: from + k, mediatype: 'movie' }));

  it('the service says what is in the list, TMDB supplies at most 12 cards, in its order, each asked once', async () => {
    const x = world((p) => ({ json: p.includes('trending') ? items(200) : items(200, 106) }));
    const s = x.open();
    expect((await s.list('trending', 'movie')).map((c) => c.id)).toEqual(items(IDS_MAX).map((i) => `tmdb:movie:${i.id}`));
    await s.list('imdb', 'movie');                        // 6 of its 12 are known already
    await s.list('trending', 'movie');
    expect([x.mdb().length, x.cards().length]).toEqual([2, 18]);
    expect(x.urls.some((u) => u.pathname.includes('trending/movie'))).toBe(false);
  });

  it('the TMDB key never reaches the service, and nothing is sent in the query', async () => {
    const x = world(() => ({ json: items(2) }));
    await x.open().list('watched', 'movie');
    expect(x.mdb().map((u) => u.href)).toEqual(['https://mdblist.com/lists/linaspurinis/top-watched-movies-of-the-week/json']);
    expect(x.cards().every((u) => u.host === 'api.themoviedb.org')).toBe(true);
  });

  it('a refusal (403) is not asked again: not for another list, nor for the same one', async () => {
    const x = world(() => ({ status: 403 }));
    const s = x.open();
    expect((await s.list('digital', 'movie')).map((c) => c.title)).toEqual(['From TMDB']);
    for (const id of ['imdb', 'watched', 'imdb', 'trending'] as const) await s.list(id, 'movie');
    expect(x.mdb()).toHaveLength(1);
  });

  it('lists asked for together: one failure (no CORS permission on a TV) is the only request', async () => {
    const x = world(() => { throw new TypeError('Failed to fetch'); });
    const s = x.open();
    const got = await Promise.all((['trending', 'imdb', 'digital', 'watched', 'upcoming'] as const).map((id) => s.list(id, 'movie')));
    expect([got.map((c) => c.length), x.mdb().length]).toEqual([[1, 0, 1, 0, 1], 1]);
  });

  // 500 and not 403: the router blocks a host that answers 403 for 5 minutes of the real clock, which a test cannot pass.
  it('a failure: TMDB has its own list or the row is empty and not kept; the service is left alone for 30 minutes', async () => {
    let refuse = true;
    const x = world(() => (refuse ? { status: 500 } : { json: items(3) }));
    const s = x.open();
    expect((await s.list('digital', 'movie')).map((c) => c.title)).toEqual(['From TMDB']);
    const none = await s.list('imdb', 'movie');
    expect([none, isFailedResult(none), x.mdb().length]).toEqual([[], true, 1]);
    refuse = false;
    x.pass(30 * 60_000 - 1);
    expect(await s.list('imdb', 'movie')).toEqual([]);
    expect(x.mdb()).toHaveLength(1);
    x.pass(1);
    expect((await s.list('imdb', 'movie')).map((c) => c.tmdb)).toEqual([100, 101, 102]);
    expect(x.mdb()).toHaveLength(2);
  });

  it('a card that fails leaves the others, and the list is asked again without asking the service again', async () => {
    const x = world(() => ({ json: items(3) }), { noCard: 101 });
    const s = x.open();
    const got = await s.list('imdb', 'movie');
    expect([got.map((c) => c.tmdb), isFailedResult(got)]).toEqual([[100, 102], true]);
    await s.list('imdb', 'movie');
    expect([x.mdb().length, x.cards().length]).toEqual([1, 4]);
  });

  it('only with TMDB, only in a build that has it, and not when it is turned off', async () => {
    const of = async (prefs: Record<string, unknown>, lists?: typeof mdblistEntry[]) => {
      const kv = new Map(Object.entries(prefs).map(([k, v]) => [`set:${k}`, JSON.stringify(v)]));
      const settings = createSettingsBackend({ get: (k) => kv.get(k), set: (k, v) => { kv.set(k, v); } }, { read: async () => ({ [KEY]: GOOD }), write: async () => undefined });
      const hydrated = settings.hydrate([KEY]);
      const { content } = createContent({ entries: [cinemetaEntry, tmdbEntry], ...(lists ? { lists } : {}), settings, hydrated, deviceLocale: 'it', target: TARGET, fetch: fetcher().fetchLike });
      await hydrated; await tick();
      return { content, settings };
    };
    const has = (c: { lists(k: 'movie'): readonly string[] }) => c.lists('movie').indexOf('watched') >= 0;
    expect(has((await of(TMDB_ON)).content)).toBe(false);
    expect(has((await of(CINEMETA_ON, [mdblistEntry])).content)).toBe(false);
    const { content, settings } = await of(TMDB_ON, [mdblistEntry]);
    expect(has(content)).toBe(true);
    let changes = 0;
    content.on(() => { changes++; });
    await settings.set(PREF.metaEnabled('mdblist'), false);
    expect([has(content), changes]).toEqual([false, 1]);
  });
});
