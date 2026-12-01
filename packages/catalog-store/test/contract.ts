// Store contract suite, framework-agnostic: runs in vitest (./memory, ./idb over fake-indexeddb, ./sqlite) and in the browser
// page (./idb over real IndexedDB in Chromium, Firefox, WebKit). Each case gets a fresh backend.
import type { EpgProgram, LiveRow, MovieRow, RowView, SeriesRow } from '@monktv/source-core';
import { createCatalogStore, readHotDirect, SNAPSHOT_FORMAT, type Backend, type Manifest } from '../src/index';
import { feed, FIXTURE_PAIR, type FixtureRows } from './fixture-rows';

export type MakeBackend = (name: string) => Promise<Backend>;
export interface CaseResult { name: string; ok: boolean; error?: string; ms: number }

function assert(c: unknown, msg: string): asserts c {
  if (!c) throw new Error(`assertion failed: ${msg}`);
}
const eq = (a: unknown, b: unknown, msg: string): void => {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(`${msg}: expected ${y}, got ${x}`);
};

const NOW = Date.UTC(2026, 10, 28, 20, 0, 0);
const opts = { deviceClass: 'desktop' as const, now: () => NOW };
const ENC = encodeURIComponent(FIXTURE_PAIR.p);

function smallRows(): { live: LiveRow[]; movie: MovieRow[]; series: SeriesRow[] } {
  const live: LiveRow[] = [
    { rid: 101, name: 'IT: Rai 1 FHD', cats: [0], num: 1, logo: 'http://cdn.example.invalid/logos/a/rai1.png', epgId: 'Rai1.it', ext: 1,
      loc: { k: 'url', url: `http://h.example.invalid/${FIXTURE_PAIR.u}/${ENC}/101` } },
    { rid: 102, name: 'IT: Rai 1 HEVC', cats: [0], num: 2, logo: 'http://cdn.example.invalid/logos/a/rai1b.png', epgId: 'Rai1.it', ext: 1,
      loc: { k: 'tpl', tpl: 1, id: 102, ext: 1 } },
    { rid: 103, name: 'IT: Canale 5', cats: [0, 1], num: 3, epgId: 'Canale5.it', ext: 1 },
    { rid: 104, name: '---Sport---', cats: [1], flags: 1, ext: 1 },
    { rid: 105, name: 'Sport Uno HD', cats: [1], num: 15, archiveDays: 3, flags: 8, epgId: 'SportUno.it', ext: 1 },
  ];
  const movie: MovieRow[] = [
    { rid: 2001, name: 'Il Mare (2020) FHD', cats: [0], tmdb: 555, year: 2020, rating10: 71, added: 1700000000, ext: 4 },
    { rid: 2002, name: 'Il Mare (2020) 4K', cats: [0, 1], tmdb: 555, year: 2020, rating10: 71, added: 1700000100, ext: 4 },
    { rid: 2003, name: 'Totally Other Movie (2019)', cats: [1], tmdb: 555, year: 2019, rating10: 50, added: 1600000000, ext: 3 },
    { rid: 2004, name: 'Alba (2001)', cats: [1], year: 2001, added: 1500000000, ext: 3 },
  ];
  const series: SeriesRow[] = [{ rid: 1, name: 'La Casa (2018)', cats: [0], tmdb: 9001, year: 2018, updated: 1690000000 }];
  return { live, movie, series };
}
function smallFx(): FixtureRows {
  const r = smallRows();
  return { ...r, cats: {
    live: [{ rid: '1', name: 'Italia', order: 0 }, { rid: '2', name: 'Sport', order: 1 }],
    movie: [{ rid: '10', name: 'Film', order: 0 }, { rid: '11', name: 'Nuovi', order: 1 }],
    series: [{ rid: '20', name: 'Serie', order: 0 }],
  } };
}

async function writeSmall(b: Backend) {
  const store = createCatalogStore(b, opts);
  await store.open();
  const w = store.writer('src_a', ['live', 'movie', 'series'], { pairs: [FIXTURE_PAIR] });
  await feed(w, smallFx());
  await w.episodes!.episodes(1, [
    { series: 1, rid: 70001, season: 1, ep: 1, title: 'Pilot', ext: 3, loc: { k: 'url', url: `http://h.example.invalid/series/${FIXTURE_PAIR.u}/${ENC}/70001.mp4` } },
    { series: 1, rid: 70002, season: 1, ep: 2, loc: { k: 'tpl', tpl: 3, id: 70002, ext: 3 } },
  ]);
  const reports = await w.commit();
  return { store, reports };
}

function scanSecrets(bufs: Iterable<ArrayBuffer>): string | undefined {
  const dec = new TextDecoder('latin1');
  for (const b of bufs) {
    const s = dec.decode(new Uint8Array(b));
    for (const needle of [FIXTURE_PAIR.p, ENC, `/${FIXTURE_PAIR.u}/`]) if (s.indexOf(needle) >= 0) return needle;
  }
  return undefined;
}

export const CASES: Record<string, (make: MakeBackend, name: string) => Promise<void>> = {
  async 'commit + reopen round trip'(make, n) {
    const b = await make(n);
    const { reports } = await writeSmall(b);
    eq(reports.map((r) => [r.kind, r.rows, r.changed, r.partial]), [['live', 5, 5, false], ['movie', 4, 4, false], ['series', 1, 1, false]], 'reports');
    const s2 = createCatalogStore(b, opts);
    const rep = await s2.open();
    eq(rep.sources, ['src_a'], 'sources');
    const live = s2.snapshot('src_a')!.live!;
    eq(live.count, 5, 'count');
    eq([live.name(0), live.name(3)], ['IT: Rai 1 FHD', '---Sport---'], 'names');
    eq(live.icon(0), 'http://cdn.example.invalid/logos/a/rai1.png', 'icon');
    eq(live.icon(2), undefined, 'no icon');
    eq(Array.from(live.members(1)), [2, 3, 4], 'members');
    eq(live.categories.map((c) => c.name), ['Italia', 'Sport'], 'categories');
    eq(Array.from(live.num!), [1, 2, 3, 0, 15], 'num');
    eq(live.rid(4), 105, 'rid');
    const row = await s2.row('src_a', 'live', 0);
    eq(row.loc, { k: 'url', url: `http://h.example.invalid/${FIXTURE_PAIR.u}/${ENC}/101` }, 'secret prefix resolved on row()');
    eq(row.epgId, 'Rai1.it', 'epgId');
    eq((await s2.row('src_a', 'live', 1)).loc, { k: 'tpl', tpl: 1, id: 102, ext: 1 }, 'tpl locator');
    const movie = s2.snapshot('src_a')!.movie!;
    eq(Array.from(movie.order('added')), [1, 0, 2, 3], 'added order');
    eq(Array.from(movie.order('rating', 1)), [1, 2, 3], 'rating order in category');
  },
  async 'chunks hold no secret (fixture pair)'(make, n) {
    const b = await make(n);
    await writeSmall(b);
    const m = (await b.manifests())[0]!;
    const keys: string[] = [];
    for (const s of Object.values(m.sections)) if (s) for (const k of Object.values(s.chunks)) keys.push(...k);
    const bufs = (await b.getChunks(keys)).filter((x): x is ArrayBuffer => !!x);
    eq(bufs.length, keys.length, 'all chunks readable');
    eq(scanSecrets(bufs), undefined, 'secret in chunks');
    assert(JSON.stringify(m).indexOf(ENC) < 0, 'secret in manifest');
  },
  async 'unchanged refresh skips the commit'(make, n) {
    const b = await make(n);
    const { store } = await writeSmall(b);
    const gen = store.snapshot('src_a')!.manifest.gen;
    const w = store.writer('src_a', ['live', 'movie', 'series'], { pairs: [FIXTURE_PAIR] });
    const fx = smallFx();
    await feed(w, fx);
    await w.episodes!.episodes(1, [
      { series: 1, rid: 70001, season: 1, ep: 1, title: 'Pilot', ext: 3, loc: { k: 'url', url: `http://h.example.invalid/series/${FIXTURE_PAIR.u}/${ENC}/70001.mp4` } },
      { series: 1, rid: 70002, season: 1, ep: 2, loc: { k: 'tpl', tpl: 3, id: 70002, ext: 3 } },
    ]);
    const rep = await w.commit();
    eq(rep.map((r) => r.changed), [0, 0, 0], 'changed');
    eq(store.snapshot('src_a')!.manifest.gen, gen, 'gen unchanged');
    const w2 = store.writer('src_a', ['live']);
    const fx2 = smallFx();
    fx2.live[2] = { ...fx2.live[2]!, name: 'IT: Canale 5 HD' };
    await feed(w2, fx2, ['live']);
    const rep2 = await w2.commit();
    eq(rep2.map((r) => [r.kind, r.changed]), [['live', 1]], 'one changed row');
    const snap = store.snapshot('src_a')!;
    eq(snap.manifest.gen, gen + 1, 'gen + 1');
    eq(snap.live!.name(2), 'IT: Canale 5 HD', 'new name');
    eq(snap.movie!.count, 4, 'movie section carried over');
  },
  async 'derive gen x.1 persists only new columns'(make, n) {
    const b = await make(n);
    const { store } = await writeSmall(b);
    const before = store.snapshot('src_a')!.manifest;
    await store.derive('src_a');
    const m = store.snapshot('src_a')!.manifest;
    eq([m.gen, m.rev], [before.gen, 1], 'gen/rev');
    eq(m.sections.live!.chunks['name.b'], before.sections.live!.chunks['name.b'], 'base chunks kept');
    const s2 = createCatalogStore(b, opts);
    await s2.open();
    const mv = s2.snapshot('src_a')!.movie!;
    eq(Array.from(mv.group!), [0, 0, 2, 3], 'version groups (mis-tagged tmdb stays apart)');
    eq(Array.from(mv.reps(1)), [1, 2, 3], 'reps');
    eq(Array.from(mv.order('name')), [3, 0, 1, 2], 'name order');
    const lv = s2.snapshot('src_a')!.live!;
    eq(lv.group![1], 0, 'live variant group');
  },
  async 'episodes from EpisodeSink chunks'(make, n) {
    const b = await make(n);
    await writeSmall(b);
    const s2 = createCatalogStore(b, opts);
    await s2.open();
    const eps = await s2.episodes('src_a', 1);
    eq(eps.map((e) => [e.rid, e.season, e.ep, e.title]), [[70001, 1, 1, 'Pilot'], [70002, 1, 2, undefined]], 'episodes');
    eq(eps[0]!.loc, { k: 'url', url: `http://h.example.invalid/series/${FIXTURE_PAIR.u}/${ENC}/70001.mp4` }, 'episode locator');
    eq(await s2.episodes('src_a', 999), [], 'unknown series');
  },
  async 'search: ranking, digits, adult excluded'(make, n) {
    const b = await make(n);
    const { store } = await writeSmall(b);
    await store.derive('src_a');
    const r = await store.search('rai', { kinds: ['live', 'movie'], limit: 10 });
    eq(r.hits.map((h) => [h.kind, h.idx]), [['live', 0], ['live', 1]], 'rai');
    const d = await store.search('15', { kinds: ['live'], limit: 10 });
    eq(d.hits.map((h) => h.idx), [4], 'channel number');
    const f = await store.search('mare', { kinds: ['live', 'movie'], limit: 10, focus: 'movie' });
    eq(f.hits.map((h) => h.kind), ['movie', 'movie'], 'focus section');
  },
  async 'epg window / nowNext / horizon / desc'(make, n) {
    const b = await make(n);
    const { store } = await writeSmall(b);
    const t = NOW / 1000;
    const progs: EpgProgram[] = [];
    for (let k = -2; k < 4; k++) progs.push({ ch: 'rai1.it', start: t + k * 1800, stop: t + (k + 1) * 1800, title: `R${k}`, desc: `D${k}` });
    progs.push({ ch: 'SportUno.it', start: t + 600, stop: t + 4200, title: 'Match' });
    const w = store.epg.writer('src_a');
    w.channel('Rai1.it', ['Rai 1']);
    await w.programmes(progs.slice().reverse());
    await w.commit();
    eq(store.epg.horizon('src_a'), t + 4 * 1800, 'horizon');
    const nn = await store.epg.nowNext([0, 2, 4], 'src_a');
    eq(Array.from(nn.offsets), [0, 2, 2, 3], 'nowNext offsets');
    eq(nn.title, ['R0', 'R1', 'Match'], 'nowNext titles (no current programme on row 4: next only)');
    const win = await store.epg.window([1], t - 1000, t + 1000, 'src_a');
    eq(win.title, ['R-1', 'R0'], 'window via shared epg id');
    eq(await store.epg.desc(0, t, 'src_a'), 'D0', 'desc');
    const s2 = createCatalogStore(b, opts);
    await s2.open();
    eq(s2.epg.horizon('src_a'), t + 4 * 1800, 'horizon after reopen');
    eq((await s2.epg.window([0], t, t + 1, 'src_a')).title, ['R0'], 'window after reopen');
    await s2.user.setEpgMatch('src_a', 103, 'SportUno.it');      // row 2 = rid 103
    eq((await s2.epg.nowNext([2], 'src_a')).title, ['Match'], 'user EPG match');
    // A refresh that inserts a channel before rid 103 moves it to row 3: the match follows the rid, not the index.
    const fx = smallFx();
    fx.live.unshift({ rid: 99, name: 'New First', cats: [0], ext: 1 });
    const w2 = s2.writer('src_a', ['live'], { pairs: [FIXTURE_PAIR] });
    await feed(w2, { ...fx, movie: [], series: [] });
    await w2.commit();
    eq((await s2.epg.nowNext([3], 'src_a')).title, ['Match'], 'match follows the rid after a refresh');
    eq((await s2.epg.nowNext([2], 'src_a')).title, ['R0', 'R1'], 'row 2 is now rid 102 (its own epg id)');
  },
  async 'caches and user state persist'(make, n) {
    const b = await make(n);
    const s = createCatalogStore(b, opts);
    await s.open();
    await s.details.set('src_a|movie|1', { ref: { source: 'src_a', kind: 'movie', rid: 1 }, plot: 'x' });
    await s.details.set('src_a|movie|2', new Error('500') as never);
    await s.user.setFavorite('src_a|live|101', true);
    await s.user.setProgress('src_a|series|1|e|70001', { pos: 1700, dur: 1800, at: NOW });
    await s.user.pin.set('1234');
    const s2 = createCatalogStore(b, opts);
    await s2.open();
    eq((await s2.details.get('src_a|movie|1'))?.plot, 'x', 'detail cached');
    eq(await s2.details.get('src_a|movie|2'), undefined, 'errors never cached');
    eq(s2.user.favorites(), ['src_a|live|101'], 'favorites');
    assert(s2.user.isWatched('src_a|series|1|e|70001'), 'watched (< 120 s left)');
    assert(await s2.user.pin.verify('1234'), 'pin ok');
    assert(!(await s2.user.pin.verify('0000')), 'pin wrong');
  },
  async 'format mismatch discards and reports resync'(make, n) {
    const b = await make(n);
    await writeSmall(b);
    const stale: Manifest = { format: (SNAPSHOT_FORMAT + 1) as never, source: 'src_old', gen: 3, rev: 0, builtAt: 0,
      sections: { live: { count: 1, widths: {}, chunks: { 'name.b': ['src_old:3.0:live:name.b:0'] } } } };
    await b.putGeneration('src_old', stale, new Map([['src_old:3.0:live:name.b:0', new Uint8Array([65]).buffer]]));
    const s2 = createCatalogStore(b, opts);
    const rep = await s2.open();
    eq(rep.resync, ['src_old'], 'resync');
    eq(rep.sources, ['src_a'], 'kept source');
    eq((await b.manifests()).map((m) => m.source), ['src_a'], 'stale manifest removed');
    eq((await b.getChunks(['src_old:3.0:live:name.b:0']))[0], undefined, 'stale chunks removed');
  },
  async 'orphan chunks are deleted on open'(make, n) {
    const b = await make(n);
    const { store } = await writeSmall(b);
    const m = store.snapshot('src_a')!.manifest;
    // A generation whose manifest never landed: write chunks with the current manifest (they stay unreferenced).
    await b.putGeneration('src_a', m, new Map([['src_a:99.0:live:name.b:0', new Uint8Array(4).buffer]]));
    const s2 = createCatalogStore(b, opts);
    const rep = await s2.open();
    eq(rep.orphansDeleted, 1, 'orphans');
    eq(s2.snapshot('src_a')!.live!.count, 5, 'snapshot intact');
  },
  async 'readHotDirect reads hot columns only'(make, n) {
    const b = await make(n);
    await writeSmall(b);
    const s = await readHotDirect(b, 'src_a', 'live');
    assert(s, 'section');
    eq([s.count, s.name(1), s.icon(1)], [5, 'IT: Rai 1 HEVC', 'http://cdn.example.invalid/logos/a/rai1b.png'], 'hot');
    eq(s.year, undefined, 'no warm columns');
    let code = '';
    try { s.rid(0); } catch (e) { code = (e as { code: string }).code; }
    eq(code, 'NOT_LOADED', 'rid is cold');
    const get = b.getChunks.bind(b);
    let reads = 0;
    b.getChunks = (keys) => { reads++; return get(keys); };
    eq([await s.locator(0), await s.extras(0), reads], [undefined, undefined, 0], 'lazy columns are never loaded');
    const s2 = createCatalogStore(b, opts);
    await s2.open();
    reads = 0;
    const live = s2.snapshot('src_a')!.live!;
    eq(await live.locator(1), { k: 'tpl', tpl: 1, id: 102, ext: 1 }, 'a store section loads its locators lazily');
    await live.extras(1);
    eq(reads, 1, 'one lazy read');
  },
  async 'row() works while the first commit after a reopen is written'(make, n) {
    // That commit deletes chunks no reader has loaded yet (locators, extras): readers keep gen N until the swap.
    const b = await make(n);
    const w = createCatalogStore(b, opts).writer('src_r', ['live'], { pairs: [FIXTURE_PAIR] });
    const extras = new Map([[101, { userAgent: 'UA' }]]);
    const fx = smallFx();
    w.live!.categories(fx.cats.live);
    await w.live!.rows(fx.live, extras);
    await w.commit();
    const s2 = createCatalogStore(b, opts);
    await s2.open();
    const put = b.putGeneration.bind(b);
    let during: Promise<RowView> | undefined;
    b.putGeneration = async (...a) => {
      const p = put(...a);
      during = s2.row('src_r', 'live', 0);
      during.catch(() => undefined);
      await p;
    };
    const w2 = s2.writer('src_r', ['live'], { pairs: [FIXTURE_PAIR] });
    w2.live!.categories(fx.cats.live);
    await w2.live!.rows([{ ...fx.live[0]!, name: 'New' }, ...fx.live.slice(1)], extras);
    await w2.commit();
    const loc = fx.live[0]!.loc;
    const old = await during!;
    eq([old.name, old.loc, old.extras], ['IT: Rai 1 FHD', loc, { userAgent: 'UA' }], 'row of the old generation');
    const now = await s2.row('src_r', 'live', 0);
    eq([now.name, now.loc, now.extras], ['New', loc, { userAgent: 'UA' }], 'row of the new generation');
  },
  async 'removeSource wipes chunks and secrets'(make, n) {
    const b = await make(n);
    const { store } = await writeSmall(b);
    await store.removeSource('src_a');
    eq(await b.manifests(), [], 'manifests');
    eq(await b.secrets.get('secrets:src_a'), undefined, 'secret table removed');
  },
};

export async function runContract(make: MakeBackend, prefix = 'c'): Promise<CaseResult[]> {
  const out: CaseResult[] = [];
  let i = 0;
  for (const name of Object.keys(CASES)) {
    const t0 = Date.now();
    if (typeof console !== 'undefined' && (globalThis as { __contractTrace?: boolean }).__contractTrace) console.log(`[contract] ${name}`);
    try { await CASES[name]!(make, `${prefix}-${i++}`); out.push({ name, ok: true, ms: Date.now() - t0 }); } catch (e) {
      out.push({ name, ok: false, error: e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e), ms: Date.now() - t0 });
    }
  }
  return out;
}

/** User-scale write/read timings for one backend: pack (sinks → columns), backend write, raw chunk read, store open. */
export async function benchUserScale(make: MakeBackend, fx: FixtureRows, name = 'bench'): Promise<{ packMs: number; writeMs: number; readMs: number; openMs: number; bytes: number }> {
  const raw = await make(name);
  let writeMs = 0;
  const b: Backend = {
    kind: raw.kind, getChunks: (k) => raw.getChunks(k), deleteOrphans: () => raw.deleteOrphans(), manifests: () => raw.manifests(),
    deleteSource: (s) => raw.deleteSource(s), kv: raw.kv, secrets: raw.secrets,
    async putGeneration(s, m, c) { const t = performance.now(); await raw.putGeneration(s, m, c); writeMs += performance.now() - t; },
  };
  const store = createCatalogStore(b, opts);
  await store.open();
  const t0 = performance.now();
  const w = store.writer('src_u', ['live', 'movie', 'series'], { pairs: [FIXTURE_PAIR] });
  await feed(w, fx);
  await w.commit();
  const packMs = performance.now() - t0 - writeMs;
  const m = (await raw.manifests()).filter((x) => x.source === 'src_u')[0]!;
  const keys: string[] = [];
  for (const s of Object.values(m.sections)) if (s) for (const k of Object.values(s.chunks)) keys.push(...k);
  const t1 = performance.now();
  const bufs = await raw.getChunks(keys);
  const readMs = performance.now() - t1;
  let bytes = 0;
  for (const x of bufs) bytes += x ? x.byteLength : 0;
  const t2 = performance.now();
  const s2 = createCatalogStore(raw, opts);
  await s2.open();
  const openMs = performance.now() - t2;
  return { packMs, writeMs, readMs, openMs, bytes };
}
