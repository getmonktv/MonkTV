// createCatalogStore (DESIGN §2.2, §2.5, §2.7, §2.8): worker-side store over one Backend.
import { INGEST_LIMITS, isSecretPrefix } from '@monktv/source-core';
import type {
  CatalogSink, CatalogSinks, DeviceClass, EpgProgram, EpisodeRow, ItemKey, Locator, MediaKind, MovieDetail, PlayExtras, RemoteId,
  RowOf, RowView, SeriesDetail, SourceId, SyncReport, UrlTemplate,
} from '@monktv/source-core';
import { bufToJson, jsonToBuf } from './bytes';
import { DAY, KvTtlCache } from './cache';
import { colType, columnLoader, DERIVED_COLS, putChunks, splitColumn, toBuf } from './columns';
import { buildHaystack, deriveSection, haystackOf } from './derive';
import {
  buildWindow, EPG_INDEX_KEY, EpgBuilder, epgDescKey, epgKey, firstEndingAfter, normCh, type EpgData, type EpgDesc,
} from './epg';
import { exportSection, loadSection, secretIdsOf, secretTableKey, type HotExport } from './hot';
import { MAX_MATCHES, matchSection, wantedOf } from './match';
import { PrefixTable, SectionBuilder, unref, type Packed } from './pack';
import { canReuse, MAX_PER_SECTION, needleOf, searchHaystack, TOKEN_IDXS_MAX } from './search';
import { SectionImpl } from './section';
import {
  isQuotaError, SNAPSHOT_FORMAT, StoreError, type Backend, type CatalogStore, type EpgSink, type EpgWindow, type Manifest,
  type ManifestSection, type MetaId, type OpenReport, type SearchHit, type SearchOptions, type SearchResult,
  type StoreWarning, type TitleMatch, type TitleQuery,
} from './types';
import type { Breathe } from './slices';
import { KvUserState, type PinCrypto, type UserRecord } from './user';

export interface CatalogStoreOptions {
  deviceClass: DeviceClass;
  now(): number;
  /** Extra search exclusion (adult rows and locked categories are already excluded). */
  exclude?(source: SourceId, kind: MediaKind, idx: number): boolean;
  /** Storage warnings after open: quota (caches evicted), memory-only (generation kept in memory), resync. */
  onWarning?(w: StoreWarning, source?: SourceId): void;
  /** Pauses for the long steps (commit, derive, EPG commit), on a host without a worker. */
  breathe?: Breathe;
  /** For the PIN, on a host without Web Crypto. */
  pinCrypto?: PinCrypto;
}

export interface WriterOptions {
  /** Credential pairs (from SyncReport.templates or the credential record): URL prefixes containing them are secret. */
  pairs?: readonly { u: string; p: string }[];
}

export type StoreWriter = CatalogSinks & {
  commit(): Promise<SyncReport[]>; abort(): void;
  /** Declares the sync's templates before commit; their pairs mark prefixes as secret. */
  templates(t: readonly UrlTemplate[]): void;
  /** Declares an admission cap the source applied itself (`SyncReport.capped`), so the manifest records it (§2.8). */
  capped(kind: MediaKind, c: { cap: number; seen: number }): void;
};

export interface CatalogStoreExt<MetaRec extends object> extends CatalogStore<MetaRec> {
  writer(source: SourceId, kinds: readonly MediaKind[], o?: WriterOptions): StoreWriter;
  /** Hot columns as transferable copies for the UI thread (`only` = a subset, e.g. the derived columns after derive). */
  exportHot(source: SourceId, kind: MediaKind, only?: readonly string[]): HotExport | undefined;
  /** Movies of every source that match public titles, one list per query: the sure ones first, then provider order. The
   *  same rows as search are left out (adult, locked). `deep` also compares titles, not only TMDB ids. */
  matchTitles(qs: readonly TitleQuery[], o?: { deep?: boolean; unlocked?: boolean }): TitleMatch[][];
  /** Rows of the same derived group (movie versions, channel feeds): its first row, then provider order. `[idx]` when
   *  there are none, or before derive. */
  groupOf(source: SourceId, kind: MediaKind, idx: number): number[];
  /** A copy of the user record as it is in memory, changes still being saved included. */
  userRecord(): UserRecord;
  /** Removes a source: manifest, chunks, secret prefixes, EPG. It waits for the writes in progress first; they, and every
   *  writer made before, are rejected with StoreError 'REMOVED' and leave nothing behind. */
  removeSource(source: SourceId): Promise<void>;
  /** Warnings raised since open. */
  readonly warnings: readonly StoreWarning[];
}

interface Loaded {
  manifest: Manifest;
  sections: Partial<Record<MediaKind, SectionImpl>>;
  hay: Partial<Record<MediaKind, string[]>>;
  prefixes: string[];
  /** Prefix-table ids that are secret (kept secret by the next writer even when no rule would flag them again). */
  secretIds: number[];
}

const KINDS: readonly MediaKind[] = ['live', 'movie', 'series'];
const LIVE_TIERS = ['hot', 'warm', 'cold'] as const;
let persistAsked = false;

export function createCatalogStore<MetaRec extends object = object>(backend: Backend, o: CatalogStoreOptions): CatalogStoreExt<MetaRec> {
  const limits = INGEST_LIMITS[o.deviceClass];
  const cacheCap = o.deviceClass === 'tv' || o.deviceClass === 'tv-low' ? 3000 : 20000;
  const loaded = new Map<SourceId, Loaded>();
  const overlay = new Map<string, ArrayBuffer>();       // memory-only generations (quota)
  const warnings: StoreWarning[] = [];
  const epgData = new Map<SourceId, Promise<EpgData | undefined>>();
  const epgDescs = new Map<SourceId, Promise<EpgDesc | undefined>>();
  let epgIndex: Record<string, number> = {};
  let lastEpg: SourceId | undefined;
  const details = new KvTtlCache<ItemKey, MovieDetail | SeriesDetail>(backend.kv, 'details', cacheCap, 7 * DAY, o.now);
  const meta = new KvTtlCache<MetaId, MetaRec>(backend.kv, 'meta', cacheCap, 7 * DAY, o.now);
  const user = new KvUserState(backend.kv, o.pinCrypto);
  const epCache = new Map<string, Record<string, unknown[][]>>();

  /** Removals so far per source, and its writes in progress: a write overtaken by a removal stops. */
  const removals = new Map<SourceId, number>();
  const writing = new Map<SourceId, Set<Promise<unknown>>>();
  const lifeOf = (source: SourceId): number => removals.get(source) ?? 0;
  const checkLife = (source: SourceId, life: number): void => {
    if (lifeOf(source) !== life) throw new StoreError('REMOVED', `source ${source} was removed`);
  };
  /** Runs a write that removeSource waits for. */
  function tracked<T>(source: SourceId, write: () => Promise<T>): Promise<T> {
    const set = writing.get(source) ?? new Set();
    writing.set(source, set);
    const p = write();
    set.add(p);
    const drop = (): void => { set.delete(p); };
    p.then(drop, drop);
    return p;
  }

  const warn = (w: StoreWarning, s?: SourceId): void => {
    if (warnings.indexOf(w) < 0) warnings.push(w);
    try { o.onWarning?.(w, s); } catch { /* listener */ }
  };
  const read = async (keys: readonly string[]): Promise<(ArrayBuffer | undefined)[]> => {
    if (!overlay.size) return backend.getChunks(keys);
    const miss = keys.filter((k) => !overlay.has(k));
    const got = miss.length ? await backend.getChunks(miss) : [];
    const m = new Map<string, ArrayBuffer | undefined>();
    miss.forEach((k, i) => m.set(k, got[i]));
    return keys.map((k) => overlay.get(k) ?? m.get(k));
  };

  /** Quota policy (§2.2): evict meta/details LRU, retry once; a second quota error is rethrown. */
  async function withQuota<T>(fn: () => Promise<T>, source?: SourceId): Promise<T> {
    try { return await fn(); } catch (e) {
      if (!isQuotaError(e)) throw e;
      warn('quota', source);
      await details.evict(0.5); await meta.evict(0.5);
      return fn();
    }
  }

  async function putGen(source: SourceId, m: Manifest, chunks: Map<string, ArrayBuffer>): Promise<void> {
    try {
      await withQuota(() => backend.putGeneration(source, m, chunks), source);
    } catch (e) {
      if (!isQuotaError(e)) throw e;
      chunks.forEach((b, k) => overlay.set(k, b));
      warn('memory-only', source);
    }
  }

  async function loadSnapshot(m: Manifest): Promise<Loaded> {
    const L: Loaded = { manifest: m, sections: {}, hay: {}, prefixes: [], secretIds: [] };
    for (const k of KINDS) {
      const s = await loadSection(backend, m, k, LIVE_TIERS, read);
      if (!s) continue;
      L.sections[k] = s;
      if (s.prefixes.length > L.prefixes.length) {
        L.prefixes = s.prefixes.slice();
        const pj = s.cols.get('pfx') as ArrayBuffer | undefined;
        L.secretIds = pj ? secretIdsOf(bufToJson<(string | null)[]>(pj)) : [];
      }
    }
    return L;
  }

  function sectionOrThrow(source: SourceId, kind: MediaKind): SectionImpl {
    const s = loaded.get(source)?.sections[kind];
    if (!s) throw new Error(`no ${kind} section for source ${source}`);
    return s;
  }

  function hayOf(L: Loaded, kind: MediaKind): string[] | undefined {
    const s = L.sections[kind];
    if (!s) return undefined;
    return L.hay[kind] ?? (L.hay[kind] = haystackOf(s));
  }

  async function open(): Promise<OpenReport> {
    // Started first: user writes wait for it, so they must also settle when a later step fails.
    const userLoad = user.load();
    userLoad.catch(() => undefined); // awaited below
    const resync: SourceId[] = [];
    const all = await backend.manifests();
    for (const m of all) {
      if (m.format !== SNAPSHOT_FORMAT) { await backend.deleteSource(m.source); resync.push(m.source); continue; }
      try { loaded.set(m.source, await loadSnapshot(m)); } catch {
        await backend.deleteSource(m.source); resync.push(m.source);
      }
    }
    if (resync.length) warn('resync');
    // Independent of each other; orphans only after the old formats are gone.
    const [orphansDeleted, idx] = await Promise.all([
      backend.deleteOrphans(), backend.kv.get(EPG_INDEX_KEY), userLoad, details.load(), meta.load(),
    ]);
    epgIndex = idx && typeof idx === 'object' ? { ...(idx as Record<string, number>) } : {};
    const report: { -readonly [K in keyof OpenReport]: OpenReport[K] } = {
      backend: backend.kind, sources: Array.from(loaded.keys()), resync, orphansDeleted, warnings,
    };
    const nav = (typeof navigator !== 'undefined' ? navigator : undefined) as { storage?: { persist?(): Promise<boolean> } } | undefined;
    if (backend.kind === 'idb' && !persistAsked && nav?.storage?.persist) {
      persistAsked = true;
      // Never awaited: Firefox may hold the promise on a permission prompt. The report is filled in when it settles.
      try {
        nav.storage.persist().then((ok) => { report.persisted = ok; if (!ok) warn('persist-denied'); }, () => undefined);
      } catch { /* optional API */ }
    }
    return report;
  }

  function writer(source: SourceId, kinds: readonly MediaKind[], wo: WriterOptions = {}): StoreWriter {
    const life = lifeOf(source);
    const prev = loaded.get(source);
    const pfx = new PrefixTable(prev?.prefixes ?? [], prev?.secretIds ?? []);
    const pairs: { u: string; p: string }[] = (wo.pairs ?? []).slice();
    const b: Partial<Record<MediaKind, SectionBuilder>> = {};
    for (const k of kinds) b[k] = new SectionBuilder(k, limits.maxRows[k], pfx);
    const maxTotal = limits.maxTotalRows ?? Infinity;
    let total = 0, done = false;
    const sinkOf = <K extends MediaKind>(k: K): CatalogSink<K> => ({
      categories: (cats) => { b[k]!.categories(cats); },
      rows: (batch: readonly RowOf<K>[], extras?: ReadonlyMap<RemoteId, PlayExtras>) => {
        if (done) throw new Error('writer already committed or aborted');
        const sb = b[k]!;
        for (const r of batch) {
          if (total >= maxTotal) { sb.seen++; continue; }
          if (sb.add(r as never, extras?.get(r.rid))) total++;
        }
        return o.breathe?.();
      },
      checkpoint: () => Promise.resolve(),
    });
    const sinks: StoreWriter = {
      templates: (t) => { for (const x of t) if (x.pair) pairs.push(x.pair); },
      capped: (k, c) => { const sb = b[k]; if (sb) sb.capped = { cap: c.cap, seen: c.seen }; },
      abort: () => { done = true; },
      commit: async () => {
        if (done) throw new Error('writer already committed or aborted');
        done = true;
        return tracked(source, () => commitWriter(source, life, kinds, b, pfx, pairs));
      },
    };
    if (b.live) sinks.live = sinkOf('live');
    if (b.movie) sinks.movie = sinkOf('movie');
    if (b.series) {
      sinks.series = sinkOf('series');
      sinks.episodes = { episodes: (series, batch) => { b.series!.addEpisodes(series, batch); } };
    }
    return sinks;
  }

  async function commitWriter(source: SourceId, life: number, kinds: readonly MediaKind[],
    b: Partial<Record<MediaKind, SectionBuilder>>, pfx: PrefixTable, pairs: readonly { u: string; p: string }[]): Promise<SyncReport[]> {
    checkLife(source, life);
    const t0 = Date.now();
    const packs: { k: MediaKind; sb: SectionBuilder; p: Packed }[] = [];
    for (const k of kinds) packs.push({ k, sb: b[k]!, p: await b[k]!.finish(o.breathe) });
    checkLife(source, life);
    // After the pauses: what is loaded now is what this generation follows.
    const prev = loaded.get(source);
    const reports: SyncReport[] = [];
    const fresh: typeof packs = [];
    for (const pack of packs) {
      const { k, p } = pack;
      const ps = prev?.manifest.sections[k], old = prev?.sections[k];
      let changed = 0;
      if (!ps || ps.hash !== p.hash || ps.count !== p.count) {
        fresh.push(pack);
        changed = p.count;
        if (old) {
          // Also loads the old locators before putGeneration deletes their chunks: readers keep gen N until the swap.
          const hashes = await old.ensureLazy().then(() => old.cols.get('hash') as Uint32Array | undefined, () => undefined);
          if (hashes) changed = countNew(p.cols.get('hash') as Uint32Array, hashes);
        }
      }
      const r: SyncReport = { kind: k, rows: p.count, changed, ms: 0, partial: !!p.partial };
      if (p.partial) r.capped = p.partial;
      reports.push(r);
    }
    if (!fresh.length) {
      const ms = Date.now() - t0;
      return reports.map((r) => ({ ...r, ms }));
    }
    // Prefix table: secret prefixes and secret values go to backend.secrets as ONE record per source (one write here,
    // one read per section load), never into chunks.
    const table: (string | null)[] = pfx.list.slice();
    const secret: Record<number, string> = {};
    const secretIds: number[] = [];
    table.forEach((p, i) => {
      if (p && (pfx.secret.has(i) || isSecretPrefix(p, pairs))) { secret[i] = p; table[i] = null; secretIds.push(i); }
    });
    checkLife(source, life);
    if (secretIds.length) {
      await backend.secrets.set(secretTableKey(source), JSON.stringify(secret));
      checkLife(source, life);
    }
    const gen = (prev?.manifest.gen ?? 0) + 1;
    const m: Manifest = { format: SNAPSHOT_FORMAT, source, gen, rev: 0, builtAt: o.now(), sections: { ...(prev?.manifest.sections ?? {}) } };
    const chunks = new Map<string, ArrayBuffer>();
    for (const { k, p, sb } of fresh) {
      p.cols.set('pfx', jsonToBuf(table));
      const sec: ManifestSection = { count: p.count, widths: p.widths, chunks: {}, hash: p.hash };
      if (p.partial) sec.partial = p.partial;
      p.cols.forEach((v, name) => { putChunks(chunks, m, k, sec, name, splitColumn(colType(name, p.widths), toBuf(v))); });
      const ep = sb.finishEpisodes();
      if (ep) {
        const idx = jsonToBuf(ep.idx);
        p.cols.set('ep.idx', idx);
        putChunks(chunks, m, k, sec, 'ep.idx', [idx]); // always one chunk, whatever its size
        putChunks(chunks, m, k, sec, 'ep.d', ep.chunks);
      }
      m.sections[k] = sec;
    }
    await putGen(source, m, chunks);
    checkLife(source, life);
    // Swap: readers keep gen N until this point.
    const L: Loaded = { manifest: m, sections: { ...prev?.sections }, hay: { ...prev?.hay }, prefixes: pfx.list.slice(), secretIds };
    for (const { k, p } of fresh) {
      const sec = m.sections[k]!;
      L.sections[k] = new SectionImpl(k, sec, p.cols, L.prefixes, gen, 0, columnLoader(read, sec, p.cols));
      delete L.hay[k];
    }
    loaded.set(source, L);
    const ms = Date.now() - t0;
    return reports.map((r) => ({ ...r, ms }));
  }

  async function deriveSource(source: SourceId): Promise<void> {
    const life = lifeOf(source);
    const L = loaded.get(source);
    if (!L) throw new Error(`no snapshot for source ${source}`);
    const m = L.manifest;
    const rev = m.rev + 1;
    const nm: Manifest = { ...m, rev, sections: { ...m.sections } };
    const chunks = new Map<string, ArrayBuffer>();
    const next: Partial<Record<MediaKind, SectionImpl>> = {};
    for (const k of KINDS) {
      const s = L.sections[k];
      if (!s) continue;
      if (s.cols.has('group') && s.cols.has('ord.name')) { L.hay[k] ??= await buildHaystack(s, o.breathe); continue; }
      const d = await deriveSection(s, o.breathe);
      L.hay[k] = d.haystack;
      const sec: ManifestSection = { ...m.sections[k]!, chunks: { ...m.sections[k]!.chunks } };
      for (const name of DERIVED_COLS) {
        putChunks(chunks, nm, k, sec, name, splitColumn(colType(name, sec.widths), toBuf(d.cols.get(name)!)));
      }
      nm.sections[k] = sec;
      const cols = new Map(s.cols);
      d.cols.forEach((v, n) => cols.set(n, v));
      next[k] = new SectionImpl(k, sec, cols, s.prefixes, m.gen, rev, columnLoader(read, sec, cols));
    }
    if (!chunks.size) return;
    checkLife(source, life);
    // A commit made during the pauses: this work is of the generation before it, and must not be stored over it.
    if (loaded.get(source) !== L || L.manifest !== m) return;
    await putGen(source, nm, chunks);
    checkLife(source, life);
    L.manifest = nm;
    for (const k of KINDS) if (next[k]) L.sections[k] = next[k];
  }

  async function row(source: SourceId, kind: MediaKind, i: number): Promise<RowView> {
    const s = sectionOrThrow(source, kind);
    if (i < 0 || i >= s.count) throw new RangeError(`row ${i} out of range`);
    await s.ensureLazy();
    const v: RowView = { ref: { source, kind, rid: s.rid(i) }, name: s.name(i), ext: s.ext[i]! };
    const logo = s.icon(i); if (logo) v.logo = logo;
    if (s.num && s.num[i]) v.num = s.num[i]!;
    const e = s.epgId(i); if (e) v.epgId = e;
    if (s.archiveDays && s.archiveDays[i]) v.archiveDays = s.archiveDays[i]!;
    const loc = s.locatorSync(i); if (loc) v.loc = loc;
    const x = await s.extras(i); if (x) v.extras = x;
    return v;
  }

  function groupOf(source: SourceId, kind: MediaKind, idx: number): number[] {
    const group = loaded.get(source)?.sections[kind]?.group;
    const g = group && group[idx];
    if (!group || g === undefined) return [idx];
    const out: number[] = [];
    for (let i = 0; i < group.length; i++) if (group[i] === g) out.push(i); // its first row names the group
    return out;
  }

  async function search(q: string, so: SearchOptions): Promise<SearchResult> {
    const needle = needleOf(q);
    const token: { q: string; source?: SourceId; unlocked?: boolean; idxs: Partial<Record<MediaKind, number[]>> } = { q, idxs: {} };
    if (so.unlocked) token.unlocked = true;
    if (so.source) token.source = so.source;
    if (!needle) return { hits: [], token };
    const sources = so.source ? [so.source] : Array.from(loaded.keys());
    const kinds = so.focus && so.kinds.indexOf(so.focus) >= 0 ? [so.focus, ...so.kinds.filter((k) => k !== so.focus)] : so.kinds.slice();
    const limit = Math.min(so.limit, MAX_PER_SECTION);
    const prev = so.prev;
    const reuse = !!prev && sources.length === 1 && prev.source === so.source && !!prev.unlocked === !!so.unlocked && canReuse(needleOf(prev.q), needle);
    const digits = /^\d+$/.test(needle) ? Number(needle) : -1;
    const hits: SearchHit[] = [];
    for (const k of kinds) {
      for (const src of sources) {
        const L = loaded.get(src);
        const s = L?.sections[k];
        const hay = L && hayOf(L, k);
        if (!s || !hay) continue;
        const allow = allowFn(src, k, s, !!so.includeAdult, !!so.unlocked);
        const out: number[] = [];
        if (digits >= 0 && s.num) {
          for (let i = 0; i < s.count && out.length < limit; i++) if (s.num[i] === digits && allow(i)) out.push(i);
        }
        const r = searchHaystack(hay, needle, limit, reuse ? prev!.idxs[k] : undefined, allow);
        for (const i of r.ranked) { if (out.length >= limit) break; if (out.indexOf(i) < 0) out.push(i); }
        out.forEach((idx, rank) => hits.push({ source: src, kind: k, idx, score: limit - rank }));
        if (sources.length === 1 && r.idxs.length <= TOKEN_IDXS_MAX) token.idxs[k] = r.idxs;
      }
    }
    return { hits, token };
  }

  function matchTitles(qs: readonly TitleQuery[], mo: { deep?: boolean; unlocked?: boolean } = {}): TitleMatch[][] {
    const out = qs.map((): TitleMatch[] => []);
    for (const kind of ['movie', 'series'] as const) {
      const at: number[] = [];
      qs.forEach((q, qi) => { if ((q.kind || 'movie') === kind) at.push(qi); });
      if (!at.length) continue;
      const wanted = at.map((qi) => wantedOf(qs[qi]!));
      loaded.forEach((L, source) => {
        const s = L.sections[kind];
        if (!s) return;
        const found = matchSection(s, wanted, allowFn(source, kind, s, false, !!mo.unlocked), mo.deep ? hayOf(L, kind) : undefined);
        found.forEach((list, k) => { for (const x of list) out[at[k]!]!.push({ source, idx: x.idx, sure: x.sure }); });
      });
    }
    return out.map((l) => l.filter((x) => x.sure).concat(l.filter((x) => !x.sure)).slice(0, MAX_MATCHES));
  }

  /** Rows that search and matchTitles may return. */
  function allowFn(source: SourceId, kind: MediaKind, s: SectionImpl, includeAdult: boolean, unlocked: boolean): (i: number) => boolean {
    if (unlocked) { const x = o.exclude; return (i) => !(x && x(source, kind, i)); }
    const locked = user.groups(source).locked;
    let hidden: Uint8Array | undefined;
    for (let ci = 0; ci < s.categories.length; ci++) {
      const c = s.categories[ci]!;
      if (locked.indexOf(c.rid) < 0 && (!c.adult || includeAdult)) continue;
      hidden = hidden ?? new Uint8Array(s.count);
      const m = s.members(ci);
      for (let j = 0; j < m.length; j++) hidden[m[j]!] = 1;
    }
    const ex = o.exclude;
    return (i) => {
      if (!includeAdult && (s.flags[i]! & 2)) return false;
      if (hidden && hidden[i]) return false;
      return !(ex && ex(source, kind, i));
    };
  }

  // ── EPG ──────────────────────────────────────────────────────────────────
  function epgOf(source: SourceId): Promise<EpgData | undefined> {
    let p = epgData.get(source);
    if (!p) { p = backend.kv.get(epgKey(source)).then((v) => v as EpgData | undefined); epgData.set(source, p); }
    return p;
  }
  const chMaps = new WeakMap<EpgData, Map<string, number>>();
  function chOfFn(source: SourceId, data: EpgData | undefined): (row: number) => number {
    if (!data) return () => -1;
    let map = chMaps.get(data);
    if (!map) { map = new Map(); data.ids.forEach((id, i) => map!.set(id, i)); chMaps.set(data, map); }
    const live = loaded.get(source)?.sections.live;
    const mp = map;
    // Persisted matches are keyed by rid (stable across generations and the M3U/Xtream fallback), not by row index.
    const um = live ? user.rec.epg[source] : undefined;
    return (row) => {
      const id = (um ? um[String(live!.rid(row))] : undefined) ?? live?.epgId(row);
      if (!id) return -1;
      const c = mp.get(normCh(id));
      return c === undefined ? -1 : c;
    };
  }
  const epgSource = (s?: SourceId): SourceId | undefined => s ?? lastEpg ?? Object.keys(epgIndex)[0];

  const epg: CatalogStoreExt<MetaRec>['epg'] = {
    writer(source: SourceId): EpgSink & { commit(): Promise<void>; abort(): void } {
      const life = lifeOf(source);
      const eb = new EpgBuilder();
      let done = false;
      return {
        channel: (id) => { eb.channel(id); },
        programmes: (batch: readonly EpgProgram[]) => { if (done) throw new Error('EPG writer closed'); eb.programmes(batch); },
        abort: () => { done = true; },
        commit: async () => {
          if (done) throw new Error('EPG writer closed');
          done = true;
          checkLife(source, life);
          const { data, desc } = await eb.finish(o.breathe);
          checkLife(source, life);
          const write = async (): Promise<void> => {
            await backend.kv.set(epgKey(source), data);
            checkLife(source, life);
            if (desc) await backend.kv.set(epgDescKey(source), desc); else await backend.kv.del(epgDescKey(source));
            checkLife(source, life);
            await backend.kv.set(EPG_INDEX_KEY, { ...epgIndex, [source]: data.horizon });
          };
          await tracked(source, async () => {
            try { await withQuota(write, source); } catch (e) { if (!isQuotaError(e)) throw e; warn('memory-only', source); }
          });
          checkLife(source, life);
          epgIndex = { ...epgIndex, [source]: data.horizon };
          epgData.set(source, Promise.resolve(data));
          epgDescs.set(source, Promise.resolve(desc));
          lastEpg = source;
        },
      };
    },
    async window(ch: readonly number[], from: number, to: number, source?: SourceId): Promise<EpgWindow> {
      const src = epgSource(source);
      const data = src ? await epgOf(src) : undefined;
      return buildWindow(data, ch, chOfFn(src ?? '', data), (d, c) => {
        const a = firstEndingAfter(d.stop, d.off[c]!, d.off[c + 1]!, from);
        let b = a;
        while (b < d.off[c + 1]! && d.start[b]! < to) b++;
        return [a, b];
      });
    },
    async nowNext(ch: readonly number[], source?: SourceId): Promise<EpgWindow> {
      const src = epgSource(source);
      const data = src ? await epgOf(src) : undefined;
      const t = Math.floor(o.now() / 1000);
      return buildWindow(data, ch, chOfFn(src ?? '', data), (d, c) => {
        const end = d.off[c + 1]!;
        const a = firstEndingAfter(d.stop, d.off[c]!, end, t);
        return [a, Math.min(end, a + 2)];
      });
    },
    horizon(source: SourceId): number { return epgIndex[source] ?? 0; },
    async desc(ch: number, start: number, source?: SourceId): Promise<string | undefined> {
      const src = epgSource(source);
      if (!src) return undefined;
      const data = await epgOf(src);
      const c = chOfFn(src, data)(ch);
      if (!data || c < 0) return undefined;
      let lo = data.off[c]!, hi = data.off[c + 1]!;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (data.start[mid]! < start) lo = mid + 1; else hi = mid; }
      if (lo >= data.off[c + 1]! || data.start[lo] !== start) return undefined;
      let dp = epgDescs.get(src);
      if (!dp) { dp = backend.kv.get(epgDescKey(src)).then((v) => v as EpgDesc | undefined); epgDescs.set(src, dp); }
      const d = await dp;
      return d?.desc[lo] ?? undefined;
    },
  };

  async function episodes(source: SourceId, series: RemoteId): Promise<readonly EpisodeRow[]> {
    const L = loaded.get(source);
    const s = L?.sections.series;
    if (!s) return [];
    await s.ensureLazy();
    const ij = s.cols.get('ep.idx') as ArrayBuffer | undefined;
    if (!ij) return [];
    const key = String(series);
    const n = bufToJson<Record<string, number>>(ij)[key];
    const ck = n === undefined ? undefined : s.meta.chunks['ep.d']?.[n];
    if (!ck) return [];
    let chunk = epCache.get(ck);
    if (!chunk) {
      const [buf] = await read([ck]);
      if (!buf) throw new StoreError('STORAGE_FAILED', `missing chunk ${ck}`);
      chunk = bufToJson<Record<string, unknown[][]>>(buf);
      if (epCache.size >= 4) epCache.clear();
      epCache.set(ck, chunk);
    }
    return (chunk[key] ?? []).map((e) => {
      const [rid, season, ep, title, ext, lk, la, lb, lc] = e as [RemoteId, number, number, string | null, number | null, number, number, number | string, number];
      const loc: Locator = lk === 1 ? { k: 'tpl', tpl: la, id: lb as number, ext: lc }
        : { k: 'url', url: (la >= 0 ? s.prefixes[la] ?? '' : '') + unref(String(lb), s.prefixes) };
      const row: EpisodeRow = { series, rid, season, ep, loc };
      if (title !== null) row.title = title;
      if (ext !== null) row.ext = ext;
      return row;
    });
  }

  async function removeSource(source: SourceId): Promise<void> {
    removals.set(source, lifeOf(source) + 1);
    loaded.delete(source);
    await Promise.all(Array.from(writing.get(source) ?? [], (p) => p.catch(() => undefined)));
    overlay.forEach((_b, k) => { if (k.indexOf(`${source}:`) === 0) overlay.delete(k); });
    epCache.clear();
    await backend.deleteSource(source);
    await backend.secrets.del(secretTableKey(source));
    await backend.kv.del(epgKey(source)); await backend.kv.del(epgDescKey(source));
    const rest = { ...epgIndex };
    delete rest[source];
    epgIndex = rest;
    await backend.kv.set(EPG_INDEX_KEY, epgIndex);
    epgData.delete(source); epgDescs.delete(source);
    if (lastEpg === source) lastEpg = undefined;
  }

  return {
    open,
    snapshot: (source) => { const L = loaded.get(source); return L ? { manifest: L.manifest, ...L.sections } : undefined; },
    writer,
    derive: (source) => tracked(source, () => deriveSource(source)),
    row,
    groupOf,
    search,
    matchTitles,
    epg,
    episodes,
    details,
    meta,
    user,
    userRecord: () => user.record(),
    exportHot: (source, kind, only) => {
      const s = loaded.get(source)?.sections[kind];
      return s ? exportSection(source, s, only) : undefined;
    },
    removeSource,
    get warnings() { return warnings; },
  };
}

/** Rows of `next` whose hash does not occur in `old` (multiset difference on sorted copies). */
function countNew(next: Uint32Array, old: Uint32Array): number {
  const a = next.slice().sort(), b = old.slice().sort();
  let i = 0, j = 0, n = 0;
  while (i < a.length) {
    if (j >= b.length || a[i]! < b[j]!) { n++; i++; } else if (a[i]! > b[j]!) j++; else { i++; j++; }
  }
  return n;
}
