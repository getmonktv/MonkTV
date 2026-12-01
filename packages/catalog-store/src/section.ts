// Section reader over typed column views (DESIGN §2.2). Hot and warm columns are plain fields; rid is loaded with the
// worker's snapshot; locators, extras, row hashes and episodes are read lazily through `lazy`.
import type { Category, Locator, MediaKind, PlayExtras, RemoteId } from '@monktv/source-core';
import { bufToJson, utf8Slice } from './bytes';
import type { ColValue } from './columns';
import { unref, unrefDeep } from './pack';
import { StoreError, type ManifestSection, type Section, type SortKey } from './types';

export type Cols = Map<string, ColValue>;
const NAME_LRU = 512;

export class SectionImpl implements Section {
  readonly count: number;
  readonly categories: readonly Category[];
  readonly flags: Uint8Array;
  readonly ext: Uint8Array;
  readonly num?: Uint32Array;
  readonly year?: Uint16Array;
  readonly rating10?: Uint8Array;
  readonly tmdb?: Uint32Array;
  readonly added?: Uint32Array;
  readonly archiveDays?: Uint8Array;
  readonly epgIdx?: Uint16Array | Uint32Array;
  readonly group?: Uint32Array;
  /** Epg id table (epgIdx → id); sentinel = max value of epgIdx's type. */
  readonly epgIds?: readonly string[];
  private readonly nameB: Uint8Array;
  private readonly nameO: Uint32Array;
  private readonly iconP?: Uint16Array | Uint32Array;
  private readonly iconB?: Uint8Array;
  private readonly iconO?: Uint32Array;
  private readonly catO: Uint32Array;
  private readonly catM: Uint32Array;
  private readonly lru = new Map<number, string>();
  private readonly orders = new Map<string, Uint32Array>();
  private ident?: Uint32Array;
  private lazyLoaded?: Promise<void>;

  constructor(
    readonly kind: MediaKind,
    readonly meta: ManifestSection,
    readonly cols: Cols,
    /** Resolved prefix table (secret entries already filled in from backend.secrets; suffixes and extras reference them). */
    readonly prefixes: readonly string[],
    readonly gen: number,
    readonly rev: number,
    private readonly lazy?: (names: readonly string[]) => Promise<Cols>,
  ) {
    this.count = meta.count;
    const g = <T>(n: string): T | undefined => cols.get(n) as T | undefined;
    this.nameB = g<Uint8Array>('name.b') ?? new Uint8Array(0);
    this.nameO = g<Uint32Array>('name.o') ?? new Uint32Array(1);
    this.iconP = g('icon.p'); this.iconB = g('icon.b'); this.iconO = g('icon.o');
    this.flags = g<Uint8Array>('flags') ?? new Uint8Array(this.count);
    this.ext = g<Uint8Array>('ext') ?? new Uint8Array(this.count);
    this.num = g('num'); this.year = g('year'); this.rating10 = g('rating10'); this.tmdb = g('tmdb'); this.added = g('added');
    this.archiveDays = g('archiveDays'); this.epgIdx = g('epgIdx'); this.group = g('group');
    const cj = g<ArrayBuffer>('cat.j');
    this.categories = cj ? bufToJson<Category[]>(cj) : [];
    this.catO = g<Uint32Array>('cat.o') ?? new Uint32Array(1);
    this.catM = g<Uint32Array>('cat.m') ?? new Uint32Array(0);
    const ej = g<ArrayBuffer>('epg.j');
    if (ej) this.epgIds = bufToJson<string[]>(ej);
  }

  name(i: number): string {
    let s = this.lru.get(i);
    if (s !== undefined) return s;
    s = utf8Slice(this.nameB, this.nameO[i]!, this.nameO[i + 1]!);
    if (this.lru.size >= NAME_LRU) this.lru.delete(this.lru.keys().next().value as number);
    this.lru.set(i, s);
    return s;
  }

  /** Name without touching the LRU (bulk passes: derive, haystack). */
  rawName(i: number): string { return utf8Slice(this.nameB, this.nameO[i]!, this.nameO[i + 1]!); }

  icon(i: number): string | undefined {
    const p = this.iconP, o = this.iconO;
    if (!p || !o || !this.iconB) return undefined;
    const suffix = utf8Slice(this.iconB, o[i]!, o[i + 1]!);
    const id = p[i]!;
    const none = p instanceof Uint16Array ? 0xffff : 0xffffffff;
    if (id === none) return unref(suffix, this.prefixes) || undefined;
    return (this.prefixes[id] ?? '') + unref(suffix, this.prefixes);
  }

  members(cat: number): Uint32Array {
    if (cat < 0 || cat + 1 >= this.catO.length) return new Uint32Array(0);
    return this.catM.subarray(this.catO[cat]!, this.catO[cat + 1]!);
  }

  reps(cat: number): Uint32Array {
    const o = this.cols.get('reps.o') as Uint32Array | undefined, m = this.cols.get('reps.m') as Uint32Array | undefined;
    if (!o || !m) return this.members(cat);
    if (cat < 0 || cat + 1 >= o.length) return new Uint32Array(0);
    return m.subarray(o[cat]!, o[cat + 1]!);
  }

  /** Global order of a sort key; 'name' before gen x.1 and keys without a column fall back to provider order. */
  private global(sort: SortKey): Uint32Array {
    if (sort !== 'provider') {
      const c = this.cols.get(`ord.${sort}`) as Uint32Array | undefined;
      if (c) return c;
    }
    if (!this.ident) { const a = new Uint32Array(this.count); for (let i = 0; i < a.length; i++) a[i] = i; this.ident = a; }
    return this.ident;
  }

  order(sort: SortKey, cat?: number): Uint32Array {
    const g = this.global(sort);
    if (cat === undefined) return g;
    if (sort === 'provider' || g === this.ident) return this.members(cat);
    const key = `${sort}|${cat}`;
    const hit = this.orders.get(key);
    if (hit) return hit;
    const m = this.members(cat);
    const inCat = new Uint8Array(this.count);
    for (let i = 0; i < m.length; i++) inCat[m[i]!] = 1;
    const out = new Uint32Array(m.length);
    let k = 0;
    for (let i = 0; i < g.length; i++) if (inCat[g[i]!]) out[k++] = g[i]!;
    if (this.orders.size > 64) this.orders.clear();
    this.orders.set(key, out);
    return out;
  }

  rid(i: number): RemoteId {
    const ri = this.cols.get('rid.i') as Int32Array | undefined;
    if (ri) return ri[i]!;
    const rf = this.cols.get('rid.f') as Float64Array | undefined;
    if (rf) return rf[i]!;
    const rb = this.cols.get('rid.b') as Uint8Array | undefined, ro = this.cols.get('rid.o') as Uint32Array | undefined;
    if (rb && ro) {
      const s = utf8Slice(rb, ro[i]!, ro[i + 1]!);
      const rk = this.cols.get('rid.k') as Uint8Array | undefined;
      return rk && rk[i] ? Number(s) : s;
    }
    throw new StoreError('NOT_LOADED', 'rid is a cold column: read rows through the store (worker side)');
  }

  epgId(i: number): string | undefined {
    const e = this.epgIdx, t = this.epgIds;
    if (!e || !t) return undefined;
    return t[e[i]!];
  }

  async ensureLazy(): Promise<void> {
    if (!this.lazy) return;
    if (!this.lazyLoaded) {
      this.lazyLoaded = this.lazy(['loc.k', 'loc.t', 'loc.i', 'loc.x', 'loc.b', 'loc.o', 'xtr.j', 'ep.idx']).then((m) => {
        m.forEach((v, k) => { this.cols.set(k, v); });
      });
      this.lazyLoaded.catch(() => { this.lazyLoaded = undefined; });
    }
    return this.lazyLoaded;
  }

  async locator(i: number): Promise<Locator | undefined> {
    await this.ensureLazy();
    return this.locatorSync(i);
  }

  locatorSync(i: number): Locator | undefined {
    const k = this.cols.get('loc.k') as Uint8Array | undefined;
    if (!k || !k[i]) return undefined;
    const t = (this.cols.get('loc.t') as Uint16Array | Uint32Array)[i]!;
    if (k[i] === 1) {
      return { k: 'tpl', tpl: t, id: (this.cols.get('loc.i') as Float64Array)[i]!, ext: (this.cols.get('loc.x') as Uint8Array)[i]! };
    }
    const b = this.cols.get('loc.b') as Uint8Array, o = this.cols.get('loc.o') as Uint32Array;
    const none = this.cols.get('loc.t') instanceof Uint16Array ? 0xffff : 0xffffffff;
    return { k: 'url', url: (t === none ? '' : this.prefixes[t] ?? '') + unref(utf8Slice(b, o[i]!, o[i + 1]!), this.prefixes) };
  }

  private xtr?: Record<string, PlayExtras>;
  async extras(i: number): Promise<PlayExtras | undefined> {
    await this.ensureLazy();
    if (!this.xtr) { const j = this.cols.get('xtr.j') as ArrayBuffer | undefined; this.xtr = j ? bufToJson(j) : {}; }
    const x = this.xtr[i];
    return x === undefined ? undefined : unrefDeep(x, this.prefixes);
  }
}
