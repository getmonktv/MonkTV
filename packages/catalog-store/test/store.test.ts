import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanTitle, INGEST_LIMITS, titlesAgree, type EpisodeRow, type LiveRow, type MovieRow, type PlayExtras } from '@monktv/source-core';
// The w1 generator (synthetic catalog, user scale: 9,086 live / 24,985 VOD streams / 7,463 series).
// @ts-ignore -- plain ESM module without types
import { generate } from '../../../fixtures/iptv/gen.mjs';
import { COLS, createCatalogStore, KvTtlCache, isWatchedProgress, migrateUser, openBackendWithFallback, readHotDirect, sectionFromExport, splitUrl, StoreError, USER_FORMAT } from '../src/index';
import { createIdbBackend } from '../src/idb';
import { createMemoryBackend } from '../src/memory';
import { canReuse } from '../src/search';
import { feed, FIXTURE_PAIR, fixtureRows, type FixtureRows } from './fixture-rows';

const NOW = Date.UTC(2026, 10, 28, 20, 0, 0);
const opts = { deviceClass: 'desktop' as const, now: () => NOW };
const report = (k: string, v: unknown): void => { console.log(`[report] ${k}: ${typeof v === 'number' ? v.toFixed(1) : JSON.stringify(v)}`); };

const fx: FixtureRows = fixtureRows(generate({ seed: 1, scale: 'user' }).catalog, { locators: true });

async function userStore() {
  const b = createMemoryBackend();
  const store = createCatalogStore(b, opts);
  await store.open();
  const t0 = performance.now();
  const w = store.writer('src_u', ['live', 'movie', 'series'], { pairs: [FIXTURE_PAIR] });
  await feed(w, fx);
  const reports = await w.commit();
  return { b, store, reports, packMs: performance.now() - t0 };
}

describe('pack / unpack at user scale', () => {
  it('round trips every hot/warm/cold value, within budget, ≤ 6 MB, no secret in chunks', async () => {
    const { b, reports, packMs } = await userStore();
    report('pack user scale ms (budget 400)', packMs);
    expect(packMs).toBeLessThan(800);
    expect(reports.map((r) => [r.kind, r.rows, r.partial])).toEqual([['live', fx.live.length, false], ['movie', fx.movie.length, false], ['series', fx.series.length, false]]);
    let bytes = 0;
    const dec = new TextDecoder('latin1');
    b.chunks.forEach((c) => {
      bytes += c.byteLength;
      const s = dec.decode(new Uint8Array(c));
      expect(s.includes(FIXTURE_PAIR.p) || s.includes(encodeURIComponent(FIXTURE_PAIR.p)) || s.includes('/u1/')).toBe(false);
    });
    report('snapshot bytes (budget 6 MB)', bytes);
    expect(bytes).toBeLessThanOrEqual(6 * 1024 * 1024);
    expect([...b.secretMap.values()].every((v) => v.includes(encodeURIComponent(FIXTURE_PAIR.p)))).toBe(true);

    const s2 = createCatalogStore(b, opts);
    await s2.open();
    const snap = s2.snapshot('src_u')!;
    for (const k of ['live', 'movie', 'series'] as const) {
      const sec = snap[k]!;
      const rows = fx[k] as (LiveRow & MovieRow)[];
      expect(sec.count).toBe(rows.length);
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i]!;
        if (sec.name(i) !== r.name) throw new Error(`${k} ${i} name`);
        if (sec.icon(i) !== (r.logo ?? r.poster ?? (r as { cover?: string }).cover)) throw new Error(`${k} ${i} icon ${sec.icon(i)}`);
        if (sec.rid(i) !== r.rid) throw new Error(`${k} ${i} rid`);
        if ((sec.year?.[i] ?? 0) !== (r.year ?? 0)) throw new Error(`${k} ${i} year`);
        if ((sec.tmdb?.[i] ?? 0) !== (r.tmdb ?? 0)) throw new Error(`${k} ${i} tmdb`);
      }
      const total = sec.categories.reduce((a, _c, ci) => a + sec.members(ci).length, 0);
      expect(total).toBe(rows.reduce((a, r) => a + r.cats.length, 0));
    }
    const live = snap.live!;
    for (const i of [0, 1, 5, 10, 9085]) {
      const v = await s2.row('src_u', 'live', i);
      expect(v.loc).toEqual(fx.live[i]!.loc);
      expect(v.epgId).toBe(fx.live[i]!.epgId);
    }
    expect(live.epgIdx).toBeInstanceOf(Uint16Array);
    expect(snap.manifest.sections.live!.widths.rid).toBe('i32');
  });

  it('switches widths: epgIdx u16 → u32 above 65,534 ids, rid i32 → f64 → string table', async () => {
    const b = createMemoryBackend();
    const store = createCatalogStore(b, opts);
    await store.open();
    const w = store.writer('src_w', ['live', 'movie', 'series']);
    w.live!.categories([{ rid: '1', name: 'All', order: 0 }]);
    const rows: LiveRow[] = [];
    for (let i = 0; i < 70_000; i++) rows.push({ rid: i, name: `Ch ${i}`, cats: [0], epgId: `ch${i}.example` });
    for (let i = 0; i < rows.length; i += 1000) await w.live!.rows(rows.slice(i, i + 1000));
    await w.movie!.rows([{ rid: 2 ** 31 + 5, name: 'Big', cats: [] }, { rid: 7, name: 'Small', cats: [] }]);
    await w.series!.rows([{ rid: 'abc#2', name: 'Str', cats: [] }, { rid: 9, name: 'Num', cats: [] }]);
    await w.commit();
    const s2 = createCatalogStore(b, opts);
    await s2.open();
    const snap = s2.snapshot('src_w')!;
    expect(snap.manifest.sections.live!.widths.epgIdx).toBe('u32');
    expect(snap.live!.epgIdx).toBeInstanceOf(Uint32Array);
    expect((await s2.row('src_w', 'live', 69_999)).epgId).toBe('ch69999.example');
    expect(snap.manifest.sections.live!.chunks['name.o']!.length).toBe(2);       // 70,001 offsets → 2 chunks of ≤ 64k
    expect(snap.manifest.sections.movie!.widths.rid).toBe('f64');
    expect([snap.movie!.rid(0), snap.movie!.rid(1)]).toEqual([2 ** 31 + 5, 7]);
    expect(snap.manifest.sections.series!.widths.rid).toBe('str');
    expect([snap.series!.rid(0), snap.series!.rid(1)]).toEqual(['abc#2', 9]);
  });

  it('admission caps → manifest.partial', async () => {
    const b = createMemoryBackend();
    const store = createCatalogStore(b, { ...opts, deviceClass: 'tv-low' });
    await store.open();
    const w = store.writer('src_c', ['live']);
    w.live!.categories([{ rid: '1', name: 'All', order: 0 }]);
    for (let k = 0; k < 61; k++) await w.live!.rows(Array.from({ length: 1000 }, (_, i) => ({ rid: k * 1000 + i, name: `C${k}-${i}`, cats: [0] })));
    const [r] = await w.commit();
    expect(r).toMatchObject({ rows: 60_000, partial: true, capped: { cap: 60_000, seen: 61_000 } });
    expect(store.snapshot('src_c')!.manifest.sections.live!.partial).toEqual({ cap: 60_000, seen: 61_000 });
  });

  it('a cap the source applied itself (SyncReport.capped) → manifest.partial', async () => {
    const b = createMemoryBackend();
    const store = createCatalogStore(b, { ...opts, deviceClass: 'tv-low' });
    await store.open();
    const w = store.writer('src_d', ['movie']);
    w.movie!.categories([{ rid: '1', name: 'All', order: 0 }]);
    await w.movie!.rows(Array.from({ length: 10 }, (_, i) => ({ rid: i, name: `M${i}`, cats: [0] })));
    w.capped('movie', { cap: 10, seen: 25 });
    const [r] = await w.commit();
    expect(r).toMatchObject({ rows: 10, partial: true, capped: { cap: 10, seen: 25 } });
    expect(store.snapshot('src_d')!.manifest.sections.movie!.partial).toEqual({ cap: 10, seen: 25 });
  });

  it('the store cap wins over a cap the source declared', async () => {
    const store = createCatalogStore(createMemoryBackend(), { ...opts, deviceClass: 'tv-low' });
    await store.open();
    const w = store.writer('src_e', ['live']);
    w.capped('live', { cap: 5, seen: 99_999 });
    await w.live!.rows(Array.from({ length: 60_010 }, (_, i) => ({ rid: i, name: `C${i}`, cats: [] })));
    const [r] = await w.commit();
    expect(r).toMatchObject({ rows: 60_000, partial: true, capped: { cap: 60_000, seen: 60_010 } });
    expect(store.snapshot('src_e')!.manifest.sections.live!.partial).toEqual({ cap: 60_000, seen: 60_010 });
  });

  it('the total cap across kinds reports the per-kind cap and every row seen', async () => {
    const store = createCatalogStore(createMemoryBackend(), opts);
    await store.open();
    const { maxRows, maxTotalRows } = INGEST_LIMITS.desktop;
    const w = store.writer('src_t', ['live', 'movie', 'series']);
    const rows = (n: number): LiveRow[] => new Array<LiveRow>(n).fill({ rid: 1, name: 'R', cats: [] });
    const left = maxTotalRows! - maxRows.live;
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThan(maxRows.movie);
    await w.live!.rows(rows(maxRows.live + 3));
    await w.movie!.rows(rows(left + 7));
    await w.series!.rows(rows(2));
    w.capped('series', { cap: 1, seen: 1 });             // loses to the store's own cap
    const live = { cap: maxRows.live, seen: maxRows.live + 3 }, movie = { cap: maxRows.movie, seen: left + 7 }, series = { cap: maxRows.series, seen: 2 };
    expect(await w.commit()).toMatchObject([
      { kind: 'live', rows: maxRows.live, partial: true, capped: live },
      { kind: 'movie', rows: left, partial: true, capped: movie },
      { kind: 'series', rows: 0, partial: true, capped: series },
    ]);
    const s = store.snapshot('src_t')!.manifest.sections;
    expect([s.live!.partial, s.movie!.partial, s.series!.partial]).toEqual([live, movie, series]);
  });

  it('unchanged refresh at user scale skips the commit', async () => {
    const { b, store } = await userStore();
    const before = b.stats.putGeneration;
    const t0 = performance.now();
    const w = store.writer('src_u', ['live', 'movie', 'series'], { pairs: [FIXTURE_PAIR] });
    await feed(w, fx);
    const rep = await w.commit();
    report('unchanged refresh ms', performance.now() - t0);
    expect(rep.map((r) => r.changed)).toEqual([0, 0, 0]);
    expect(b.stats.putGeneration).toBe(before);
  });
});

describe('derive (gen x.1)', () => {
  it('groups versions (tmdb AND titlesAgree), keeps mis-tagged ids apart, reps and name order, within budget', async () => {
    const { store } = await userStore();
    const t0 = performance.now();
    await store.derive('src_u');
    const ms = performance.now() - t0;
    report('derive user scale ms (budget 600)', ms);
    expect(ms).toBeLessThan(1200);
    const mv = store.snapshot('src_u')!.movie!;
    expect(store.snapshot('src_u')!.manifest.rev).toBe(1);
    const g = mv.group!;
    let grouped = 0;
    for (let i = 0; i < mv.count; i++) {
      if (g[i] === i) continue;
      grouped++;
      const a = cleanTitle(mv.name(i)).title, b = cleanTitle(mv.name(g[i]!)).title;
      if (mv.tmdb![i]) {
        expect(mv.tmdb![i]).toBe(mv.tmdb![g[i]!]);
        expect(a === b || titlesAgree(a, b)).toBe(true);
      } else expect(a).toBe(b);
    }
    report('movie rows grouped under a representative', grouped);
    expect(grouped).toBeGreaterThan(1000);
    // reps ⊆ members, one per group per category
    for (let c = 0; c < Math.min(mv.categories.length, 40); c++) {
      const reps = mv.reps(c), mem = new Set(mv.members(c));
      const groups = new Set<number>();
      for (const i of reps) { expect(mem.has(i)).toBe(true); expect(groups.has(g[i]!)).toBe(false); groups.add(g[i]!); }
      for (const i of mem) expect(groups.has(g[i]!)).toBe(true);
    }
    // name order: plain '<' on cleaned titles
    const ord = mv.order('name');
    expect(ord.length).toBe(mv.count);
    for (let k = 1; k < ord.length; k++) expect(cleanTitle(mv.name(ord[k - 1]!)).title <= cleanTitle(mv.name(ord[k]!)).title).toBe(true);
    // per-category name order is the global order filtered
    const c0 = mv.order('name', 0);
    expect(new Set(c0)).toEqual(new Set(mv.members(0)));
  });

  it('a mis-tagged TMDB id never joins a different film', async () => {
    const b = createMemoryBackend();
    const store = createCatalogStore(b, opts);
    await store.open();
    const w = store.writer('src_m', ['movie']);
    w.movie!.categories([{ rid: '1', name: 'All', order: 0 }]);
    await w.movie!.rows([
      { rid: 1, name: 'Notte Stellata (2010) FHD', cats: [0], tmdb: 42 },
      { rid: 2, name: 'Notte Stellata (2010) 4K', cats: [0], tmdb: 42 },
      { rid: 3, name: 'Il Ritorno del Gatto (2015)', cats: [0], tmdb: 42 },   // mis-tagged
      { rid: 4, name: 'Senza Id (2001)', cats: [0] },
      { rid: 5, name: 'Senza Id (2001) SUB ITA', cats: [0] },
      { rid: 6, name: 'Senza Id (2003)', cats: [0] },
    ]);
    await w.commit();
    await store.derive('src_m');
    const mv = store.snapshot('src_m')!.movie!;
    expect(Array.from(mv.group!)).toEqual([0, 0, 2, 3, 3, 5]);
    expect(Array.from(mv.reps(0))).toEqual([0, 2, 3, 5]);
  });
});

describe('search', () => {
  it('ranking table, prev idxs equivalence, latency', async () => {
    const { store } = await userStore();
    await store.derive('src_u');
    const mv = store.snapshot('src_u')!.movie!;
    // ranking: an exact title query puts that title first
    const target = 1234;
    const title = cleanTitle(mv.name(target)).title;
    const r = await store.search(title, { kinds: ['movie'], limit: 50, source: 'src_u' });
    expect(r.hits.length).toBeGreaterThan(0);
    expect(r.hits.length).toBeLessThanOrEqual(50);
    expect(cleanTitle(mv.name(r.hits[0]!.idx)).title).toBe(title);
    // typeahead equivalence: every prefix with prev token == a fresh search
    const word = title.split(' ').sort((a, b) => b.length - a.length)[0]!;
    const q = `${word} ${title.split(' ')[0]}`;
    let prev: Awaited<ReturnType<typeof store.search>>['token'] | undefined;
    const times: number[] = [];
    let reused = 0;
    for (let n = 1; n <= q.length; n++) {
      const part = q.slice(0, n);
      const t0 = performance.now();
      const a = await store.search(part, { kinds: ['live', 'movie', 'series'], limit: 50, source: 'src_u', focus: 'movie', ...(prev ? { prev } : {}) });
      times.push(performance.now() - t0);
      if (prev && canReuse(prev.q.toLowerCase().trim(), part.toLowerCase().trim())) reused++;
      const b = await store.search(part, { kinds: ['live', 'movie', 'series'], limit: 50, source: 'src_u', focus: 'movie' });
      expect(a.hits).toEqual(b.hits);
      prev = a.token;
    }
    expect(reused).toBeGreaterThan(0);
    times.sort((x, y) => x - y);
    const p90 = times[Math.floor(times.length * 0.9)]!;
    report('search keystroke p90 ms (budget 30)', p90);
    expect(p90).toBeLessThan(60);
    // digits match the channel number first
    const d = await store.search('42', { kinds: ['live'], limit: 50, source: 'src_u' });
    expect(store.snapshot('src_u')!.live!.num![d.hits[0]!.idx]).toBe(42);
    // adult rows excluded unless asked for
    {
      const ab = createMemoryBackend();
      const as = createCatalogStore(ab, opts);
      await as.open();
      const aw = as.writer('src_x', ['movie']);
      aw.movie!.categories([{ rid: '1', name: 'Film', order: 0 }, { rid: '2', name: 'XXX', order: 1, adult: true }]);
      await aw.movie!.rows([
        { rid: 1, name: 'Notte Proibita 1 (2020)', cats: [0], flags: 2 },
        { rid: 2, name: 'Notte Proibita 2 (2020)', cats: [1] },
        { rid: 3, name: 'Notte Proibita Family (2020)', cats: [0] },
      ]);
      await aw.commit();
      await as.derive('src_x');
      const off = await as.search('notte proibita', { kinds: ['movie'], limit: 50 });
      expect(off.hits.map((h) => h.idx)).toEqual([2]);
      const on = await as.search('notte proibita', { kinds: ['movie'], limit: 50, includeAdult: true });
      expect(on.hits.map((h) => h.idx).sort()).toEqual([0, 1, 2]);
    }
    // locked categories excluded
    const live = store.snapshot('src_u')!.live!;
    const first = (await store.search(live.name(100), { kinds: ['live'], limit: 50, source: 'src_u' })).hits.map((h) => h.idx);
    expect(first).toContain(100);
    const catOf100 = live.categories.findIndex((_c, ci) => Array.from(live.members(ci)).includes(100));
    await store.user.setGroups('src_u', { hidden: [], renamed: {}, locked: [live.categories[catOf100]!.rid] });
    const after = (await store.search(live.name(100), { kinds: ['live'], limit: 50, source: 'src_u' })).hits.map((h) => h.idx);
    expect(after).not.toContain(100);
  });

  it.each<[string[], boolean, number[]]>([
    [[], false, [0, 4]],
    [[], true, [0, 1, 2, 3, 4]],
    [['missing'], false, [0, 4]],
    [['missing'], true, [0, 1, 2, 3, 4]],
    [['film'], false, [4]],
    [['film'], true, [1, 4]],
    [['kids'], false, [0]],
    [['kids'], true, [0, 1, 2, 3]],
    [['xxx'], false, [0, 4]],
    [['xxx'], true, [0, 3, 4]],
  ])('locked %j, includeAdult %s: rows %j', async (locked, includeAdult, rows) => {
    const store = createCatalogStore(createMemoryBackend(), opts);
    await store.open();
    const w = store.writer('src_l', ['movie']);
    w.movie!.categories([{ rid: 'film', name: 'Film', order: 0 }, { rid: 'xxx', name: 'XXX', order: 1, adult: true }, { rid: 'kids', name: 'Kids', order: 2 }]);
    await w.movie!.rows([
      { rid: 1, name: 'Notte', cats: [0] },
      { rid: 2, name: 'Notte', cats: [1] },
      { rid: 3, name: 'Notte', cats: [0, 1] },             // in a hidden and a visible category
      { rid: 4, name: 'Notte', cats: [0], flags: 2 },      // adult by its own flag only
      { rid: 5, name: 'Notte', cats: [2] },
    ]);
    await w.commit();
    await store.user.setGroups('src_l', { hidden: [], renamed: {}, locked });
    const { hits } = await store.search('notte', { kinds: ['movie'], limit: 10, includeAdult });
    expect(hits.map((h) => h.idx).sort()).toEqual(rows);
  });
});

describe('search and the parental PIN', () => {
  const locked = { kinds: ['movie'] as const, limit: 10, source: 'src_p' };
  async function open() {
    const store = createCatalogStore(createMemoryBackend(), opts);
    await store.open();
    const w = store.writer('src_p', ['movie']);
    w.movie!.categories([{ rid: 'film', name: 'Film', order: 0 }, { rid: 'xxx', name: 'XXX', order: 1, adult: true }, { rid: 'kids', name: 'Kids', order: 2 }]);
    await w.movie!.rows([
      { rid: 1, name: 'Notte uno', cats: [0] }, { rid: 2, name: 'Notte due', cats: [1] }, { rid: 3, name: 'Notte tre', cats: [0, 2] },
      { rid: 4, name: 'Notte quattro', cats: [0], flags: 2 },
    ]);
    await w.commit();
    await store.user.setGroups('src_p', { hidden: [], renamed: {}, locked: ['kids'] });
    return store;
  }
  const idx = (r: { hits: readonly { idx: number }[] }) => r.hits.map((h) => h.idx).sort();

  it('unlocked adds adult rows and locked categories; locked again leaves them out', async () => {
    const store = await open();
    expect(idx(await store.search('notte', locked))).toEqual([0]);
    expect(idx(await store.search('notte', { ...locked, unlocked: true }))).toEqual([0, 1, 2, 3]);
    expect(idx(await store.search('notte', locked))).toEqual([0]);
    const q = [{ titles: ['Notte due'] }];
    expect(store.matchTitles(q, { deep: true })[0]).toEqual([]);
    expect(store.matchTitles(q, { deep: true, unlocked: true })[0]!.map((m) => m.idx)).toEqual([1]);
  });

  it('a token of the other lock state is never reused, and no hidden row comes back through one', async () => {
    const store = await open();
    for (const q of ['notte', 'notte d', 'notte due']) {
      const open = await store.search('notte', { ...locked, unlocked: true });
      expect(open.token.unlocked).toBe(true);
      const after = await store.search(q, { ...locked, prev: open.token });
      expect(after.hits).toEqual((await store.search(q, locked)).hits);
      expect(idx(after).filter((i) => i !== 0)).toEqual([]);
      expect(after.token.unlocked).toBeUndefined();
    }
    // A token that names only one row would narrow the answer to it: its lock state decides whether it is used.
    const only = { q: 'notte', source: 'src_p', idxs: { movie: [1] } };
    expect(idx(await store.search('notte', { ...locked, prev: { ...only, unlocked: true } }))).toEqual([0]);
    expect(idx(await store.search('notte', { ...locked, unlocked: true, prev: only }))).toEqual([0, 1, 2, 3]);
    expect(idx(await store.search('notte', { ...locked, unlocked: true, prev: { ...only, unlocked: true } }))).toEqual([1]);
    expect(idx(await store.search('notte', { ...locked, prev: only }))).toEqual([]);
  });
});

describe('search ranking limit (1,000 matches)', () => {
  // Every row matches; the last one is the only exact match. Up to 1,000 matches are ranked, above that the provider
  // order is kept.
  const hits = async (n: number, limit: number, exclude?: (i: number) => boolean) => {
    const store = createCatalogStore(createMemoryBackend(), { ...opts, exclude: (_s, _k, i) => !!exclude && exclude(i) });
    await store.open();
    const w = store.writer('src_r', ['movie']);
    for (let from = 0; from < n; from += 1000) {
      await w.movie!.rows(Array.from({ length: Math.min(1000, n - from) }, (_, k) => ({ rid: from + k, name: from + k === n - 1 ? 'Notte' : `La lunga notte ${from + k}`, cats: [] })));
    }
    await w.commit();
    const r = await store.search('notte', { kinds: ['movie'], limit, source: 'src_r' });
    return { idx: r.hits.map((h) => h.idx), token: r.token.idxs.movie!.length };
  };

  it('1,000 matches are ranked, and blocked rows do not use up the limit', async () => {
    const all = await hits(1000, 3);
    expect(all.token).toBe(1000);
    expect(all.idx[0]).toBe(999);
    expect(all.idx.length).toBe(3);
    const [a, b, c] = (await hits(1000, 4)).idx.slice(1);
    expect((await hits(1000, 3, (i) => i === 999)).idx).toEqual([a, b, c]);
  });

  it('1,001 matches keep the provider order, and blocked rows do not use up the limit', async () => {
    expect(await hits(1001, 3)).toEqual({ idx: [0, 1, 2], token: 1001 });
    expect((await hits(1001, 3, (i) => i === 1)).idx).toEqual([0, 2, 3]);
    expect((await hits(1001, 3, () => true)).idx).toEqual([]);
  });
});

describe('./idb quota errors', () => {
  const full = (): Error => Object.assign(new Error('full'), { name: 'QuotaExceededError' });
  afterEach(() => { vi.restoreAllMocks(); });

  it('a plain QuotaExceededError in kv.set and in deleteSource becomes STORAGE_QUOTA with its cause', async () => {
    const b = await createIdbBackend({ name: `quota-${Math.random().toString(36).slice(2)}` });
    const e = full();
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw e; });
    await expect(b.kv.set('k', 1)).rejects.toMatchObject({ name: 'StoreError', code: 'STORAGE_QUOTA', cause: e });
    vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(() => Promise.reject(e) as never);
    await expect(b.deleteSource('src_a')).rejects.toMatchObject({ name: 'StoreError', code: 'STORAGE_QUOTA', cause: e });
    const other = new Error('closed');
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw other; });
    await expect(b.kv.set('k', 1)).rejects.toBe(other);
    b.close();
  });
});

describe('hot export, caches, user state, recovery', () => {
  it('exportHot → transferable copies → sectionFromExport', async () => {
    const { store } = await userStore();
    const x = store.exportHot('src_u', 'movie')!;
    const s = sectionFromExport(x);
    const src = store.snapshot('src_u')!.movie!;
    expect(s.count).toBe(src.count);
    expect(s.name(77)).toBe(src.name(77));
    expect(s.icon(77)).toBe(src.icon(77));
    expect(Array.from(s.order('added', 3))).toEqual(Array.from(src.order('added', 3)));
    expect(x.transfer.length).toBe(Object.keys(x.columns).length);
    expect(x.columns['rid.i']).toBeUndefined();
    const hot = (): string[] => Object.keys(store.snapshot('src_u')!.manifest.sections.movie!.chunks).filter((n) => COLS[n]![1] === 'hot').sort();
    expect(Object.keys(x.columns).sort()).toEqual(hot());
    await store.derive('src_u');
    expect(hot()).toContain('ord.name');
    expect(Object.keys(store.exportHot('src_u', 'movie')!.columns).sort()).toEqual(hot());
    const d = store.exportHot('src_u', 'movie', ['reps.o', 'reps.m', 'ord.name'])!;
    const s2 = sectionFromExport(d, s);
    expect(Array.from(s2.order('name').slice(0, 20))).toEqual(Array.from(store.snapshot('src_u')!.movie!.order('name').slice(0, 20)));
  });

  it('TtlCache: TTL expiry and LRU cap', async () => {
    let now = 0;
    const b = createMemoryBackend();
    const c = new KvTtlCache<string, number>(b.kv, 't', 3, 1000, () => now);
    await c.set('a', 1); await c.set('b', 2); await c.set('c', 3);
    expect(await c.get('a')).toBe(1);           // touch a
    await c.set('d', 4);                         // evicts b (least recently used)
    expect(await c.get('b')).toBeUndefined();
    expect([await c.get('a'), await c.get('c'), await c.get('d')]).toEqual([1, 3, 4]);
    now = 1001;
    expect(await c.get('a')).toBeUndefined();
    expect(c.size).toBe(2);
    await c.set('e', new Error('x') as never);
    expect(await c.get('e')).toBeUndefined();
    const tv = createCatalogStore(b, { ...opts, deviceClass: 'tv' });
    expect((tv.details as KvTtlCache<string, unknown>).cap).toBe(3000);
    expect((createCatalogStore(b, opts).details as KvTtlCache<string, unknown>).cap).toBe(20000);
  });

  it('user progress / watched rule / migrations', async () => {
    expect(isWatchedProgress({ pos: 6480, dur: 7200, at: 0 })).toBe(true);    // ≥ 0.9 × dur
    expect(isWatchedProgress({ pos: 6000, dur: 7200, at: 0 })).toBe(false);
    expect(isWatchedProgress({ pos: 500, dur: 600, at: 0 })).toBe(true);      // 83 %, but < 120 s left
    expect(isWatchedProgress({ pos: 400, dur: 600, at: 0 })).toBe(false);
    expect(isWatchedProgress({ pos: 10, dur: 0, at: 0 })).toBe(false);        // unknown duration
    const b = createMemoryBackend();
    const s = createCatalogStore(b, opts);
    await s.open();
    const k = 'src|series|1|e|9' as const;
    await s.user.setProgress(k, { pos: 100, dur: 3000, at: NOW });
    expect(s.user.isWatched(k)).toBe(false);
    await s.user.setWatched([k], true);
    expect(s.user.isWatched(k)).toBe(true);
    await s.user.setWatched([k], false);
    await s.user.setProgress(k, { pos: 2950, dur: 3000, at: NOW });
    expect(s.user.isWatched(k)).toBe(false);                                  // an explicit unwatched mark wins
    for (let i = 0; i < 250; i++) await s.user.pushHistory(`src|live|${i}`);
    expect(s.user.history().length).toBe(200);
    expect(s.user.history()[0]).toBe('src|live|249');
    const s2 = createCatalogStore(b, opts);
    await s2.open();
    expect(s2.user.progress(k)).toEqual({ pos: 2950, dur: 3000, at: NOW });
  });

  it('quota: evict caches and retry once, else memory-only', async () => {
    const b = createMemoryBackend();
    const warnings: string[] = [];
    const store = createCatalogStore(b, { ...opts, onWarning: (w) => warnings.push(w) });
    await store.open();
    for (let i = 0; i < 10; i++) await store.details.set(`s|movie|${i}`, { ref: { source: 's', kind: 'movie', rid: i } });
    const quota = (): Error => new StoreError('STORAGE_QUOTA', 'full');
    b.inject('putGeneration', quota, 1);
    let w = store.writer('src_q', ['live']);
    w.live!.categories([{ rid: '1', name: 'A', order: 0 }]);
    await w.live!.rows([{ rid: 1, name: 'One', cats: [0] }]);
    await w.commit();
    expect(warnings).toEqual(['quota']);
    expect(store.details.size).toBe(5);
    expect(b.manifestMap.has('src_q')).toBe(true);
    b.inject('putGeneration', quota, 2);
    w = store.writer('src_q', ['live']);
    w.live!.categories([{ rid: '1', name: 'A', order: 0 }]);
    await w.live!.rows([{ rid: 1, name: 'Uno', cats: [0] }]);
    await w.commit();
    expect(warnings).toEqual(['quota', 'quota', 'memory-only']);
    expect(store.snapshot('src_q')!.live!.name(0)).toBe('Uno');
    expect((await store.row('src_q', 'live', 0)).name).toBe('Uno');
    expect(b.manifestMap.get('src_q')!.gen).toBe(1);   // persisted generation untouched
  });

  it('EPG descriptions: each commit has its own; from memory when they could not be saved', async () => {
    const b = createMemoryBackend();
    const store = createCatalogStore(b, opts);
    await store.open();
    const w = store.writer('src_e', ['live']);
    await w.live!.rows([{ rid: 1, name: 'Uno', cats: [], epgId: 'uno.it' }]);
    await w.commit();
    const commit = async (desc?: string) => {
      const e = store.epg.writer('src_e');
      await e.programmes([{ ch: 'uno.it', start: 100, stop: 200, title: 'T', ...(desc ? { desc } : {}) }]);
      await e.commit();
    };
    const desc = () => store.epg.desc(0, 100, 'src_e');
    await commit('first');
    expect(await desc()).toBe('first');
    await commit('second');
    expect(await desc()).toBe('second');
    await commit();
    expect(await desc()).toBeUndefined();
    await commit('saved');
    const set = b.kv.set;
    b.kv.set = async (k, v) => { if (k === 'epgd:src_e') throw new StoreError('STORAGE_QUOTA', 'full'); return set(k, v); };
    await commit('not saved');                           // the guide itself was saved
    expect(store.warnings).toContain('memory-only');
    expect([await desc(), await desc()]).toEqual(['not saved', 'not saved']);
    b.kv.set = async () => { throw new Error('closed'); };
    await expect(commit('lost')).rejects.toThrow('closed');
    expect(await desc()).toBe('not saved');
    b.kv.set = set;
    await commit('saved again');
    expect(await desc()).toBe('saved again');
  });

  it('EPG descriptions: they stay with the guide in memory during a commit and after a failed one', async () => {
    const b = createMemoryBackend();
    const store = createCatalogStore(b, opts);
    await store.open();
    const w = store.writer('src_e', ['live']);
    await w.live!.rows([{ rid: 1, name: 'Uno', cats: [], epgId: 'uno.it' }]);
    await w.commit();
    const commit = async (...starts: number[]) => {
      const e = store.epg.writer('src_e');
      await e.programmes(starts.map((start) => ({ ch: 'uno.it', start, stop: start + 100, title: `T${start}`, desc: `D${start}` })));
      await e.commit();
    };
    const desc = (start: number) => store.epg.desc(0, start, 'src_e');
    const guide = async () => {
      const { title } = await store.epg.window([0], 0, 1000, 'src_e');
      return [title, await desc(100), await desc(200), await desc(300)];
    };
    const old = [['T200', 'T300'], undefined, 'D200', 'D300'];
    // The index is the last write: by then the new guide and descriptions are stored.
    const set = b.kv.set;
    const onIndex = (fn: () => Promise<void>) => { b.kv.set = async (k, v) => { if (k === 'epg:#') await fn(); return set(k, v); }; };
    await commit(200, 300);
    onIndex(async () => { throw new Error('disk'); });
    await expect(commit(100, 200)).rejects.toThrow('disk');
    expect(await guide()).toEqual(old);

    b.kv.set = set;
    await commit(200, 300);
    let during: unknown;
    onIndex(async () => { during = await guide(); });
    await commit(100, 200);
    expect(during).toEqual(old);
    expect(await guide()).toEqual([['T100', 'T200'], 'D100', 'D200', undefined]);
  });

  it('a failed orphan cleanup, or a failed read of the user record, rejects open()', async () => {
    const b = createMemoryBackend();
    b.inject('deleteOrphans', new Error('cleanup'));
    await expect(createCatalogStore(b, opts).open()).rejects.toThrow('cleanup');
    const get = b.kv.get;
    b.kv.get = async (k) => { if (k === 'user') throw new Error('user'); return get(k); };
    await expect(createCatalogStore(b, opts).open()).rejects.toThrow('user');
    b.inject('deleteOrphans', new Error('cleanup'));
    await expect(createCatalogStore(b, opts).open()).rejects.toThrow(/cleanup|user/);   // both at once: no unhandled rejection
    b.kv.get = get;
    expect(await createCatalogStore(b, opts).open()).toMatchObject({ sources: [], resync: [], orphansDeleted: 0 });
  });

  it('IDB open failure → ./memory fallback; user format migration', async () => {
    const r = await openBackendWithFallback(() => Promise.reject(new Error('InvalidStateError')), () => createMemoryBackend());
    expect(r.fellBack).toBe(true);
    expect(r.backend.kind).toBe('memory');
    const thrown = new Error('no indexedDB');
    expect(await openBackendWithFallback(() => { throw thrown; }, () => createMemoryBackend())).toMatchObject({ fellBack: true, error: thrown });
    expect(await openBackendWithFallback(() => new Promise(() => undefined), () => createMemoryBackend(), { timeoutMs: 5 }))
      .toMatchObject({ fellBack: true, error: { message: 'backend open timed out' } });
    const m = migrateUser({ favorites: ['a|live|1'], progress: { 'a|movie|2': [10, 100, 5] } });
    expect(m.format).toBe(USER_FORMAT);
    expect(m.progress['a|movie|2']).toEqual({ pos: 10, dur: 100, at: 5 });
    expect(m.watched).toEqual({});
  });

  it('splitUrl keeps credential queries in the prefix', () => {
    expect(splitUrl('http://h/a/b/c.ts')).toEqual(['http://h/a/b/', 'c.ts']);
    expect(splitUrl('http://h/live.m3u8?token=abc')).toEqual(['http://h/live.m3u8?token=abc', '']);
    expect(splitUrl('http://h')).toEqual(['http://h', '']);
    expect(splitUrl('udp://@239.0.0.1:1234')).toEqual(['udp://@239.0.0.1:1234', '']);
  });

  it('splitUrl with a secret ref keeps the path prefix and references each secret query value', () => {
    const seen: string[] = [];
    const ref = (v: string): string => { seen.push(v); return `<${seen.length - 1}>`; };
    expect(splitUrl('http://h/a/live.m3u8?token=abc&x=1#f', ref)).toEqual(['http://h/a/', 'live.m3u8?token=<0>&x=1#f']);
    expect(splitUrl('http://h?password=p1', ref)).toEqual(['http://h', '?password=<1>']);
    expect(splitUrl('x.ts?user=u&pass=p', ref)).toEqual(['', 'x.ts?user=<2>&pass=<3>']);
    expect(seen).toEqual(['abc', 'p1', 'u', 'p']);
  });
});

describe('credentials outside the play URL (DESIGN §2: no secret in any chunk)', () => {
  const SECRETS = ['SECRETTOK', 'zzuser', 'zzpass', 'pw9', 'SECRETBEARER', 'SECRETCOOKIE', 'SECRETLIC', 'ICONTOK', 'EPTOK'];
  const extras: PlayExtras[] = [
    { catchup: { type: 'default', days: 3, source: 'http://cu.example.invalid/arch/{utc}.ts?token=SECRETTOK&x={duration}' } },
    { catchup: { type: 'default', days: 2, source: 'http://cu.example.invalid/timeshift/zzuser/zzpass/{duration}/{Y}-{m}-{d}:{H}-{M}/7.ts' } },
    { catchup: { type: 'append', days: 1, source: 'http://joe:pw9@cu.example.invalid/x?utc={utc}' } },
    { headers: { Authorization: 'Bearer SECRETBEARER', Cookie: 'sid=SECRETCOOKIE', Referer: 'http://r.example.invalid/' }, userAgent: 'UA/1' },
    { drm: { kodiprop: { 'inputstream.adaptive.license_type': 'clearkey', 'inputstream.adaptive.license_key': 'https://lic.example.invalid/k?SECRETLIC' } } },
    { catchup: { type: 'default', days: 1, source: 'http://cu.example.invalid/timeshift/{u}/{p}/{duration}/{start}/8.ts' } },
  ];
  const rows = (n: number, token = 'SAMETOKEN'): LiveRow[] => Array.from({ length: n }, (_v, i) => ({
    rid: i + 1, name: `Ch ${i}`, cats: [0], ext: 2,
    ...(i === 0 ? { logo: 'http://img.example.invalid/l/1.png?token=ICONTOK' } : {}),
    loc: { k: 'url' as const, url: `http://cdn.example.invalid/hls/${i + 1}.m3u8?token=${token}` },
  }));

  it('extras, tokenized URLs, icons and episodes: no secret in chunks, exact values on read, one secret record', async () => {
    const b = createMemoryBackend();
    let sets = 0, gets = 0;
    const set = b.secrets.set, get = b.secrets.get;
    b.secrets.set = (k, v) => { sets++; return set(k, v); };
    b.secrets.get = (k) => { gets++; return get(k); };
    const store = createCatalogStore(b, opts);
    await store.open();
    const w = store.writer('src_x', ['live', 'series']);
    w.live!.categories([{ rid: '1', name: 'All', order: 0 }]);
    const live = rows(9000);
    const ex = new Map(extras.map((x, i) => [i + 1, x] as const));
    for (let i = 0; i < live.length; i += 1000) await w.live!.rows(live.slice(i, i + 1000), ex);
    w.series!.categories([{ rid: '2', name: 'S', order: 0 }]);
    await w.series!.rows([{ rid: 5, name: 'S', cats: [0] }]);
    const ep: EpisodeRow = { series: 5, rid: 50, season: 1, ep: 1, loc: { k: 'url', url: 'http://cdn.example.invalid/vod/50.mp4?token=EPTOK' } };
    await w.episodes!.episodes(5, [ep]);
    await w.commit();
    expect(sets).toBe(1);
    const dec = new TextDecoder('latin1');
    b.chunks.forEach((c, key) => {
      const text = dec.decode(new Uint8Array(c));
      for (const sv of [...SECRETS, 'SAMETOKEN']) if (text.includes(sv)) throw new Error(`${sv} in chunk ${key}`);
    });
    const secretRec = [...b.secretMap.values()].join('\n');
    for (const sv of [...SECRETS, 'SAMETOKEN']) expect(secretRec).toContain(sv);
    const pfx = JSON.parse(dec.decode(new Uint8Array(b.chunks.get([...b.chunks.keys()].find((k) => k.includes(':live:pfx:'))!)!)));
    expect(pfx.length).toBeLessThan(40);             // one entry per distinct prefix / secret value, not one per row

    const s2 = createCatalogStore(b, opts);
    gets = 0;
    await s2.open();
    expect(gets).toBeLessThanOrEqual(2);              // one read per section that has secret entries
    for (let i = 0; i < extras.length; i++) expect((await s2.row('src_x', 'live', i)).extras).toEqual(extras[i]);
    for (const i of [0, 1, 8999]) expect((await s2.row('src_x', 'live', i)).loc).toEqual(live[i]!.loc);
    expect(s2.snapshot('src_x')!.live!.icon(0)).toBe(live[0]!.logo);
    expect(await s2.episodes('src_x', 5)).toEqual([ep]);

    gets = 0;
    const t0 = performance.now();
    const hot = await readHotDirect(b, 'src_x', 'live');
    report('readHotDirect 9k tokenized rows ms', performance.now() - t0);
    expect(gets).toBe(1);
    expect(hot!.icon(0)).toBe(live[0]!.logo);

    // A refresh keeps earlier secret ids secret and adds one entry for a rotated token.
    const w2 = s2.writer('src_x', ['live']);
    w2.live!.categories([{ rid: '1', name: 'All', order: 0 }]);
    await w2.live!.rows(rows(10, 'ROTATED'));
    await w2.commit();
    b.chunks.forEach((c, key) => {
      const text = dec.decode(new Uint8Array(c));
      for (const sv of ['ROTATED', 'SAMETOKEN', 'SECRETTOK']) if (text.includes(sv)) throw new Error(`${sv} in chunk ${key}`);
    });
    expect((await s2.row('src_x', 'live', 3)).loc).toEqual({ k: 'url', url: 'http://cdn.example.invalid/hls/4.m3u8?token=ROTATED' });
  });

  it('user format 2 EPG matches (row-index keys) are dropped by the format 3 migration', () => {
    const m = migrateUser({ format: 2, favorites: [], history: [], progress: {}, watched: {}, groups: {}, epg: { src_a: { 2: 'x.it' } } });
    expect(m.format).toBe(3);
    expect(m.epg).toEqual({});
  });
});
