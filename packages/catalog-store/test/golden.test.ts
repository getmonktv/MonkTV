// Golden bytes of SNAPSHOT_FORMAT 2: the same rows must give the same columns, hashes, prefix ids, manifest and chunks
// (key order included), or an unchanged list would look changed and saved ids would point elsewhere. Every value here
// was recorded before the w2 clean-up; a wanted format change bumps SNAPSHOT_FORMAT and records them again.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { EpisodeRow, LiveRow, MovieRow, PlayExtras, SeriesRow } from '@monktv/source-core';
import { toBuf } from '../src/columns';
import { createCatalogStore, readHotDirect, type Backend } from '../src/index';
import { createMemoryBackend } from '../src/memory';
import { PrefixTable, SectionBuilder } from '../src/pack';

const NOW = Date.UTC(2026, 10, 28, 20, 0, 0);
const opts = { deviceClass: 'desktop' as const, now: () => NOW };
const sha = (...parts: (string | ArrayBuffer)[]): string => {
  const h = createHash('sha256');
  for (const p of parts) h.update(typeof p === 'string' ? p : new Uint8Array(p));
  return h.digest('hex').slice(0, 16);
};

const PAIR = { u: 'usr', p: 'pw/1' };
const LIVE: LiveRow[] = [
  { rid: 1, name: 'Uno è €', cats: [0, 0, 1, 0], num: 0, logo: 'http://img.example/a/1.png', epgId: 'b.it', loc: { k: 'tpl', tpl: 2, id: 2 ** 33, ext: 1 } },
  { rid: 2, name: 'Due', cats: [7, 1, 1], epgId: 'a.it', loc: { k: 'url', url: 'http://cdn.example/usr/pw%2F1/2.ts?token=TOK&x=1#f' } },
  { rid: 3, name: 'Tre', cats: [], archiveDays: 0, flags: 1, epgId: 'b.it', logo: 'http://img.example/b/3.png?sig=ICON' },
  { rid: 4, name: '', cats: [2, 1, 2], num: 9, epgId: '', epgShiftMin: 60, loc: { k: 'url', url: 'udp://@239.0.0.1:1234' } },
  { rid: 5, name: 'Cinque 😀', cats: [1], ext: 2, archiveDays: 3, loc: { k: 'url', url: 'rel.ts?user=usr&pass=p2' } },
];
const EXTRAS = new Map<number, PlayExtras>([
  [1, { userAgent: 'UA', headers: { Authorization: 'Bearer B', Cookie: '', Referer: 'http://r.example/?token=RT&a=1', 'X-Token': '', 'X-Plain': 'v' } }],
  [2, { catchup: { type: 'default', days: 2, source: 'http://joe:pw9@cu.example/timeshift/usr/{p}/{utc}.ts?token=TOK' } }],
  [5, { headers: {}, catchup: { type: 'append', days: 1, source: '' }, drm: { kodiprop: { license_key: 'K', list: ['http://l.example/?sig=S', 1, null], n: 5 } } }],
]);
const MOVIES: MovieRow[] = [
  { rid: 'm#1', name: 'Film (2020)', cats: [0], year: 2020, rating10: 0, tmdb: 0, added: 5, ext: 4, imdb: 'tt1' },
  { rid: 12, name: 'Film (2020) 4K', cats: [0, 1], rating10: 71, poster: 'x.png' },
  { rid: 13, name: 'Altro', cats: [1], added: 0 },
];
const SERIES: SeriesRow[] = [{ rid: 2 ** 31, name: 'Serie', cats: [0], cover: 'http://img.example/a/s.png', updated: 7 }];
const ep = (series: string | number, rid: number, loc: EpisodeRow['loc']): EpisodeRow => ({ series, rid, season: 1, ep: rid, loc });

describe('golden columns of one section', () => {
  const cols = async (b: SectionBuilder) => {
    const p = await b.finish();
    return { p, out: Array.from(p.cols).map(([n, v]) => `${n} ${toBuf(v).byteLength} ${sha(toBuf(v))}`) };
  };

  it('live: duplicate, unknown and late categories, every locator kind, optional columns, scrubbed extras', async () => {
    const pfx = new PrefixTable(['seed/', 'seed2/', 'seed/'], [1]);
    const b = new SectionBuilder('live', 100, pfx);
    b.categories([{ rid: 'a', name: 'A', order: 0 }]);
    for (const r of LIVE) expect(b.add(r as never, EXTRAS.get(r.rid as number))).toBe(true);
    b.categories([{ rid: 'b', name: 'B', order: 1 }, { rid: 'c', name: 'C', order: 2 }, { rid: 'd', name: 'D', order: 3 }]); // after the rows
    const { p, out } = await cols(b);
    expect(Array.from(p.cols.get('cat.o') as Uint32Array)).toEqual([0, 1, 5, 6, 6]);
    expect(Array.from(p.cols.get('cat.m') as Uint32Array)).toEqual([0, 0, 1, 3, 4, 3]);
    expect(Array.from(p.cols.get('num') as Uint32Array)).toEqual([0, 0, 0, 9, 0]);
    expect(Array.from(p.cols.get('archiveDays') as Uint8Array)).toEqual([0, 0, 0, 0, 3]);
    expect(Array.from(p.cols.get('loc.k') as Uint8Array)).toEqual([1, 2, 0, 2, 2]);
    expect(Array.from(p.cols.get('loc.t') as Uint16Array)).toEqual([2, 7, 0xffff, 12, 0xffff]);
    expect(Array.from(p.cols.get('epgIdx') as Uint16Array)).toEqual([0, 1, 0, 0xffff, 0xffff]);
    expect(p.widths).toEqual({ 'icon.p': 'u16', epgIdx: 'u16', rid: 'i32', 'loc.t': 'u16' });
    expect(pfx.list).toMatchInlineSnapshot(`
      [
        "seed/",
        "seed2/",
        "seed/",
        "http://img.example/a/",
        "Bearer B",
        "RT",
        "TOK",
        "http://cdn.example/usr/pw%2F1/",
        "joe:pw9",
        "usr",
        "ICON",
        "http://img.example/b/",
        "udp://@239.0.0.1:1234",
        "p2",
        "K",
        "S",
      ]
    `);
    expect(Array.from(pfx.secret)).toMatchInlineSnapshot(`
      [
        1,
        4,
        5,
        6,
        8,
        9,
        10,
        13,
        14,
        15,
      ]
    `);
    expect(p.hash).toMatchInlineSnapshot(`867053663`);
    expect(p.count).toBe(5);
    expect(new TextDecoder().decode(p.cols.get('xtr.j') as ArrayBuffer)).toMatchInlineSnapshot(`"{"0":{"userAgent":"UA","headers":{"Authorization":"\\u00004\\u0000","Cookie":"","Referer":"http://r.example/?token=\\u00005\\u0000&a=1","X-Token":"","X-Plain":"v"}},"1":{"catchup":{"type":"default","days":2,"source":"http://\\u00008\\u0000@cu.example/timeshift/\\u00009\\u0000/{p}/{utc}.ts?token=\\u00006\\u0000"}},"4":{"headers":{},"catchup":{"type":"append","days":1,"source":""},"drm":{"kodiprop":{"license_key":"\\u000014\\u0000","list":["http://l.example/?sig=\\u000015\\u0000",1,null],"n":5}}}}"`);
    expect(out).toMatchInlineSnapshot(`
      [
        "name.b 27 f3b4d2c197af7288",
        "name.o 24 28b8a285071a894f",
        "icon.p 10 72b808f416682ca3",
        "icon.b 19 2daba47255d6ac1b",
        "icon.o 24 cd96778d91627c47",
        "flags 5 049971ba549e882a",
        "ext 5 89eefc18fa4b815b",
        "num 20 ffe53fc5fc33589a",
        "cat.j 133 0e52d28b49b9c1b1",
        "cat.o 20 81795016e420fbcd",
        "cat.m 24 29162d6aafd131ef",
        "archiveDays 5 016a682d1df4f869",
        "epgIdx 10 714b50e86e07c07d",
        "epg.j 15 7b75453d8714e8e8",
        "rid.i 20 4f6addc9659d6fb9",
        "hash 20 7cd2b4e6594f80af",
        "loc.k 5 9357f75dccbc70a9",
        "loc.t 10 309d5e8bea989148",
        "loc.i 40 a1e4df9fccb2ac37",
        "loc.x 5 957b88b12730e646",
        "loc.b 45 e8e3a2a6e0cb0ff3",
        "loc.o 24 6dcba71aeb8274c6",
        "xtr.j 486 eafb594adf3071f7",
      ]
    `);
  });

  it('an explicit 0 makes the optional column exist; without any value it does not', async () => {
    const col = async (row: Partial<MovieRow & LiveRow>): Promise<string[]> => {
      const b = new SectionBuilder('movie', 100, new PrefixTable());
      b.add({ rid: 1, name: 'x', cats: [], ...row } as never);
      return Array.from((await b.finish()).cols.keys()).filter((n) => ['num', 'year', 'rating10', 'ord.rating', 'tmdb', 'added', 'ord.added', 'archiveDays'].indexOf(n) >= 0);
    };
    expect(await col({})).toEqual([]);
    expect(await col({ num: 0 })).toEqual(['num']);
    expect(await col({ year: 0 })).toEqual(['year']);
    expect(await col({ rating10: 0 })).toEqual(['rating10', 'ord.rating']);
    expect(await col({ tmdb: 0 })).toEqual(['tmdb']);
    expect(await col({ added: 0 })).toEqual(['added', 'ord.added']);
    expect(await col({ archiveDays: 0 })).toEqual(['archiveDays']);
  });

  it('movies: string rids, hash of every field; no locator columns', async () => {
    const b = new SectionBuilder('movie', 100, new PrefixTable());
    b.categories([{ rid: 1, name: 'A', order: 0 }, { rid: 2, name: 'B', order: 1 }] as never);
    for (const r of MOVIES) b.add(r as never);
    const { p, out } = await cols(b);
    expect(p.widths).toEqual({ 'icon.p': 'u16', rid: 'str' });
    expect(p.hash).toMatchInlineSnapshot(`438482216`);
    expect(out).toMatchInlineSnapshot(`
      [
        "name.b 30 def74825a6ec8a35",
        "name.o 16 a0bfc4c2746fff35",
        "icon.p 6 ce8bee525d6736e9",
        "icon.b 5 3910c6508d0ae9c1",
        "icon.o 16 2254c516b05224d0",
        "flags 3 709e80c88487a241",
        "ext 3 3ee0d7c44a58950b",
        "cat.j 63 9493c9816e32bf5a",
        "cat.o 12 5c4f0026a5866967",
        "cat.m 16 f75a605a1fcbaea0",
        "year 6 7b526313b5bcde93",
        "rating10 3 987a4576a960d81c",
        "ord.rating 12 a890adf674b36ba6",
        "tmdb 12 15ec7bf0b50732b4",
        "added 12 65536c129f290987",
        "ord.added 12 ad5dc1478de06a4c",
        "rid.b 7 83dee0cfd9e4ed53",
        "rid.o 16 6c01f7a5f4e86691",
        "rid.k 3 fbb59ed10e9cd4ff",
        "hash 12 ba7bf8c5ea486619",
      ]
    `);
  });

  it('episodes: an empty batch alone gives none; with others it keeps its place in the index', async () => {
    const none = new SectionBuilder('series', 10, new PrefixTable());
    none.addEpisodes(5, []);
    expect(none.finishEpisodes()).toBeUndefined();
    const pfx = new PrefixTable();
    const b = new SectionBuilder('series', 10, pfx);
    b.addEpisodes(5, []);
    b.addEpisodes('s2', [ep('s2', 1, { k: 'tpl', tpl: 3, id: 9, ext: 2 }), ep('s2', 2, { k: 'url', url: 'http://cdn.example/v/2.mp4?token=E' })]);
    b.addEpisodes(6, []);
    const e = b.finishEpisodes()!;
    expect(e.idx).toEqual({ 5: 0, s2: 0, 6: 0 });
    expect(e.chunks.map((c) => new TextDecoder().decode(c))).toMatchInlineSnapshot(`
      [
        "{"5":[],"6":[],"s2":[[1,1,1,null,null,1,3,9,2],[2,1,2,null,null,2,1,"2.mp4?token=\\u00000\\u0000",0]]}",
      ]
    `);
    expect((await b.finish()).hash).toMatchInlineSnapshot(`101499306`);
    expect(pfx.list).toEqual(['E', 'http://cdn.example/v/']);
  });
});

describe('golden commits', () => {
  /** Records what each putGeneration gets: the manifest JSON (key order included) and every chunk in order. */
  function recording(b: Backend): { m: string; chunks: [string, ArrayBuffer][] }[] {
    const log: { m: string; chunks: [string, ArrayBuffer][] }[] = [];
    const put = b.putGeneration.bind(b);
    b.putGeneration = (s, m, c) => { log.push({ m: JSON.stringify(m), chunks: Array.from(c).map(([k, v]) => [k, v.slice(0)]) }); return put(s, m, c); };
    return log;
  }
  const digest = (x: { m: string; chunks: [string, ArrayBuffer][] }) => ({
    manifest: sha(x.m), chunks: x.chunks.length, keys: sha(x.chunks.map(([k]) => k).join('\n')), bytes: sha(...x.chunks.flat()),
  });
  const longId = (i: number): string => `series-${String(i).padStart(6, '0')}-${'x'.repeat(90)}`;

  it('commit, derive and a live-only commit: manifest, chunk keys, chunk bytes and secrets', async () => {
    const b = createMemoryBackend();
    const log = recording(b);
    const store = createCatalogStore(b, opts);
    await store.open();
    const w = store.writer('src_g', ['live', 'movie', 'series'], { pairs: [PAIR] });
    w.live!.categories([{ rid: 'a', name: 'A', order: 0 }, { rid: 'b', name: 'B', order: 1 }]);
    await w.live!.rows(LIVE, EXTRAS);
    w.movie!.categories([{ rid: '1', name: 'A', order: 0 }, { rid: '2', name: 'B', order: 1 }]);
    await w.movie!.rows(MOVIES);
    w.series!.categories([{ rid: '1', name: 'A', order: 0 }]);
    await w.series!.rows(SERIES);
    // An ep.idx above 1 MiB (always one chunk) and episodes in two ep.d chunks.
    for (let i = 0; i < 11_000; i++) await w.episodes!.episodes(longId(i), [ep(longId(i), i, { k: 'tpl', tpl: 3, id: i, ext: 3 })]);
    await w.episodes!.episodes('big', Array.from({ length: 60_000 }, (_v, i) => ep('big', i, { k: 'tpl', tpl: 3, id: i, ext: 3 })));
    await w.episodes!.episodes('url', [ep('url', 1, { k: 'url', url: 'http://cdn.example/usr/pw%2F1/v/1.mp4?token=EPTOK' })]);
    await w.episodes!.episodes('none', []);
    expect(await w.commit()).toMatchObject([
      { kind: 'live', rows: 5, changed: 5, partial: false }, { kind: 'movie', rows: 3, changed: 3 }, { kind: 'series', rows: 1, changed: 1 },
    ]);
    const first = log[0]!;
    const series = JSON.parse(first.m).sections.series;
    expect(Object.keys(series.chunks).slice(-2)).toEqual(['ep.idx', 'ep.d']);
    expect(series.chunks['ep.idx']).toEqual(['src_g:1.0:series:ep.idx:0']);
    expect(series.chunks['ep.d']).toEqual(['src_g:1.0:series:ep.d:0', 'src_g:1.0:series:ep.d:1']);
    expect(first.chunks.find(([k]) => k.endsWith(':ep.idx:0'))![1].byteLength).toBeGreaterThan(1 << 20);
    expect(digest(first)).toMatchInlineSnapshot(`
      {
        "bytes": "55e01497968ae4b8",
        "chunks": 63,
        "keys": "96529bcb8b3cb6e8",
        "manifest": "7696f5e9fd889b33",
      }
    `);
    expect(Array.from(b.secretMap)).toMatchInlineSnapshot(`
      [
        [
          "secrets:src_g",
          "{"1":"Bearer B","2":"RT","3":"TOK","4":"http://cdn.example/usr/pw%2F1/","5":"joe:pw9","6":"usr","7":"ICON","10":"p2","11":"K","12":"S","13":"EPTOK","14":"http://cdn.example/usr/pw%2F1/v/"}",
        ],
      ]
    `);

    await store.derive('src_g');
    expect(log.length).toBe(2);
    expect(log[1]!.chunks.map(([k]) => k).slice(0, 4)).toEqual(['group', 'reps.o', 'reps.m', 'ord.name'].map((c) => `src_g:1.1:live:${c}:0`));
    expect(digest(log[1]!)).toMatchInlineSnapshot(`
      {
        "bytes": "8294e1c27ccb3dde",
        "chunks": 12,
        "keys": "f671a0bf2a2877cb",
        "manifest": "c550a0217b641ed3",
      }
    `);
    expect(await store.row('src_g', 'live', 1)).toMatchObject({ loc: LIVE[1]!.loc, extras: EXTRAS.get(2) }); // lazy columns after derive

    // A live-only refresh (one renamed row) on a reopened store keeps the other kinds and every earlier prefix id.
    const s2 = createCatalogStore(b, opts);
    await s2.open();
    const before = s2.snapshot('src_g')!;
    const movieHits = (await s2.search('film', { kinds: ['movie'], limit: 10 })).hits;
    const w2 = s2.writer('src_g', ['live'], { pairs: [PAIR] });
    w2.live!.categories([{ rid: 'a', name: 'A', order: 0 }, { rid: 'b', name: 'B', order: 1 }]);
    await w2.live!.rows([...LIVE.slice(0, 4), { ...LIVE[4]!, name: 'Sei', logo: 'http://img.example/new/5.png' }], EXTRAS);
    // Today's count: the row hashes of a section read from storage are never loaded, so every row counts as changed.
    expect(await w2.commit()).toMatchObject([{ kind: 'live', rows: 5, changed: 5 }]);
    expect(digest(log[2]!)).toMatchInlineSnapshot(`
      {
        "bytes": "eab03d3b2a658dcc",
        "chunks": 24,
        "keys": "0867a863a8c569a2",
        "manifest": "9eec0b87d70ad420",
      }
    `);
    expect(Array.from(b.secretMap)).toMatchInlineSnapshot(`
      [
        [
          "secrets:src_g",
          "{"1":"Bearer B","2":"RT","3":"TOK","4":"http://cdn.example/usr/pw%2F1/","5":"joe:pw9","6":"usr","7":"ICON","10":"p2","11":"K","12":"S","13":"EPTOK","14":"http://cdn.example/usr/pw%2F1/v/"}",
        ],
      ]
    `);
    const after = s2.snapshot('src_g')!;
    expect(after.movie).toBe(before.movie);
    expect(after.series).toBe(before.series);
    expect(after.live).not.toBe(before.live);
    expect((await s2.search('film', { kinds: ['movie'], limit: 10 })).hits).toEqual(movieHits);
    expect((await s2.search('sei', { kinds: ['live'], limit: 10 })).hits.map((h) => h.idx)).toEqual([4]);
    expect((await s2.episodes('src_g', 'url')).map((e) => e.loc)).toEqual([{ k: 'url', url: 'http://cdn.example/usr/pw%2F1/v/1.mp4?token=EPTOK' }]);
    expect((await s2.episodes('src_g', 'big')).length).toBe(60_000);
    expect(await s2.episodes('src_g', 'none')).toEqual([]);
  });

  it('a commit of several kinds replaces only the sections that changed', async () => {
    const store = createCatalogStore(createMemoryBackend(), opts);
    await store.open();
    const write = async (live: string, movie: string) => {
      const w = store.writer('src_k', ['live', 'movie']);
      await w.live!.rows([{ rid: 1, name: live, cats: [] }]);
      await w.movie!.rows([{ rid: 1, name: movie, cats: [] }]);
      return (await w.commit()).map((r) => r.changed);
    };
    const find = async (q: string) => (await store.search(q, { kinds: ['live', 'movie'], limit: 5 })).hits.map((h) => h.kind);
    expect(await write('Alfa', 'Beta')).toEqual([1, 1]);
    expect(await find('beta')).toEqual(['movie']);
    const a = store.snapshot('src_k')!;
    expect(await write('Alfa', 'Gamma')).toEqual([0, 1]);
    const b = store.snapshot('src_k')!;
    expect([b.manifest.gen, b.live === a.live, b.movie === a.movie]).toEqual([2, true, false]);
    expect([await find('alfa'), await find('beta'), await find('gamma')]).toEqual([['live'], [], ['movie']]);
  });

  it('a reopened store keeps every prefix id, and a later commit leaves the previous list alone', async () => {
    const b = createMemoryBackend();
    const open = async () => { const s = createCatalogStore(b, opts); await s.open(); return s; };
    const write = async (s: Awaited<ReturnType<typeof open>>, rows: LiveRow[]): Promise<void> => {
      const w = s.writer('src_p', ['live']);
      w.live!.categories([{ rid: 'a', name: 'A', order: 0 }]);
      await w.live!.rows(rows);
      await w.commit();
    };
    const row = (rid: number, dir: string): LiveRow => ({ rid, name: `C${rid}`, cats: [0], loc: { k: 'url', url: `http://cdn.example/${dir}/${rid}.ts` } });
    await write(await open(), [row(1, 'a'), row(2, 'b')]);
    const s2 = await open();
    const old = s2.snapshot('src_p')!.live as unknown as { prefixes: readonly string[] };
    const list = old.prefixes.slice();
    expect(list).toEqual(['http://cdn.example/a/', 'http://cdn.example/b/']);
    await write(s2, [row(3, 'c'), row(2, 'b')]);
    expect(old.prefixes).toEqual(list);
    expect((s2.snapshot('src_p')!.live as unknown as { prefixes: readonly string[] }).prefixes).toEqual([...list, 'http://cdn.example/c/']);
    expect((await readHotDirect(b, 'src_p', 'live'))!.prefixes).toEqual([...list, 'http://cdn.example/c/']);
  });

  it('EPG arrays: channel ids and titles in first-use order', async () => {
    const b = createMemoryBackend();
    const store = createCatalogStore(b, opts);
    await store.open();
    const w = store.epg.writer('src_e');
    w.channel(' Zeta.IT ', []);
    await w.programmes([
      { ch: 'Beta', start: 20, stop: 30, title: 'T2', desc: 'd' }, { ch: 'zeta.it', start: 10, stop: 20, title: 'T1' },
      { ch: 'beta ', start: 10, stop: 20, title: 'T2' },
    ]);
    w.channel('alfa', []);
    await w.commit();
    const d = b.kvMap.get('epg:src_e') as Record<string, unknown>;
    expect(d).toEqual({
      v: 1, ids: ['zeta.it', 'beta', 'alfa'], off: Uint32Array.from([0, 1, 3, 3]), start: Uint32Array.from([10, 10, 20]),
      stop: Uint32Array.from([20, 20, 30]), title: Uint32Array.from([1, 0, 0]), titles: ['T2', 'T1'], horizon: 30,
    });
    expect(b.kvMap.get('epgd:src_e')).toEqual({ v: 1, desc: [null, null, 'd'] });
  });
});
