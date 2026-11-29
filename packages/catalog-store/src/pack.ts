// Packing of sink batches into columns (DESIGN §2.2, §2.7, §2.8). One SectionBuilder per kind; a PrefixTable per
// source shared by icons and URL locators (Uint16 ids, Uint32 above 65,535 entries).
import { SECRET_PARAM_RE, parseQuery } from '@tuo/source-core';
import type { Category, EpisodeRow, Locator, MediaKind, PlayExtras, RemoteId, RowOf } from '@tuo/source-core';
import { BlobBuilder, FNV0, Grow, hNum, hStr, jsonToBuf } from './bytes';
import type { ColValue } from './columns';
import type { ManifestSection } from './types';

/** A secret value inside a stored string is replaced by `\u0000<prefix-table id>\u0000`; the table entry itself is secret
 *  (null in the `pfx` chunk, value in backend.secrets). NUL never occurs in a URL, a header value or a catch-up template. */
const REF = '\u0000';
const REF_RE = /\u0000(\d+)\u0000/g;
export type SecretRef = (value: string) => string;

/** Restores the secret values referenced in `s` from the resolved prefix table. */
export function unref(s: string, table: readonly string[]): string {
  return s.indexOf(REF) < 0 ? s : s.replace(REF_RE, (_m, n: string) => table[+n] ?? '');
}

/** Deep unref of a JSON value (PlayExtras read back from `xtr.j`). */
export function unrefDeep<T>(v: T, table: readonly string[]): T {
  if (typeof v === 'string') return unref(v, table) as T;
  if (Array.isArray(v)) return v.map((x) => unrefDeep(x, table)) as T;
  if (v && typeof v === 'object') {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(v)) o[k] = unrefDeep((v as Record<string, unknown>)[k], table);
    return o as T;
  }
  return v;
}

export class PrefixTable {
  readonly list: string[];
  /** Ids whose entry is a credential (secret prefixes and secret values): never written into a chunk. */
  readonly secret: Set<number>;
  private readonly map = new Map<string, number>();
  constructor(seed: readonly string[] = [], secretIds: Iterable<number> = []) {
    this.list = seed.slice();
    this.list.forEach((p, i) => this.map.set(p, i));
    this.secret = new Set(secretIds);
  }
  id(p: string): number {
    let i = this.map.get(p);
    if (i === undefined) { i = this.list.length; this.list.push(p); this.map.set(p, i); }
    return i;
  }
  /** Interns a secret value once per distinct value and returns its placeholder. */
  ref(v: string): string {
    const i = this.id(v);
    this.secret.add(i);
    return REF + i + REF;
  }
}

const decodeKey = (k: string): string => { try { return decodeURIComponent(k); } catch { return k; } };
/** A catch-up grammar placeholder such as `{utc}`, `${start}` or the `{u}`/`{p}` the M3U plugin already templated. */
const isTemplateToken = (v: string): boolean => /^\$?\{[^}]*\}$/.test(v);

/** Query string with every credential-like parameter value (SECRET_PARAM_RE) replaced through `ref`. */
function refQuery(query: string, ref: SecretRef): string {
  return query.split('&').map((part) => {
    const eq = part.indexOf('=');
    if (eq <= 0) return part;
    const v = part.slice(eq + 1);
    if (!v || isTemplateToken(v) || v.indexOf(REF) >= 0 || !SECRET_PARAM_RE.test(decodeKey(part.slice(0, eq)))) return part;
    return `${part.slice(0, eq + 1)}${ref(v)}`;
  }).join('&');
}

/** prefix = scheme + authority + path up to the last '/'. A query with a credential-like parameter: with `ref`, each
 *  secret value is replaced by a reference (one secret entry per distinct value, so a playlist-wide `?token=` costs one
 *  entry, not one per row); without `ref` the whole URL becomes the prefix. Returns [prefix, suffix]; prefix '' = none. */
export function splitUrl(url: string, ref?: SecretRef): [string, string] {
  const q = url.indexOf('?');
  const path = q >= 0 ? url.slice(0, q) : url;
  let tail: string | undefined;
  if (q >= 0) {
    const h = url.indexOf('#', q);
    const query = url.slice(q + 1, h < 0 ? undefined : h);
    const qs = parseQuery(query);
    let secret = false;
    for (const k of Object.keys(qs)) if (SECRET_PARAM_RE.test(k) && qs[k]) { secret = true; break; }
    if (secret) {
      if (!ref) return [url, ''];
      tail = `?${refQuery(query, ref)}${h < 0 ? '' : url.slice(h)}`;
    }
  }
  const sch = path.indexOf('://');
  const authEnd = sch >= 0 ? path.indexOf('/', sch + 3) : -1;
  const rest = (from: number): string => (tail === undefined ? url.slice(from) : path.slice(from) + tail);
  if (sch >= 0 && authEnd < 0) return tail === undefined ? [url, ''] : [path, tail];
  const cut = path.lastIndexOf('/') + 1;
  if (cut <= 0 || (sch >= 0 && cut <= authEnd)) return ['', rest(0)];
  return [path.slice(0, cut), rest(cut)];
}

/** Header names whose whole value is a credential. */
const SENSITIVE_KEY_RE = /auth|cookie|token|secret|pass|key|session|sig/i;

/** Credential parts of a free-form string (catch-up source, header value, DRM property): userinfo, an Xtream-shaped
 *  `/live|movie|series|timeshift/U/P/` pair and credential-like query values (DESIGN §2: credentials never enter a chunk). */
export function scrubText(s: string, ref: SecretRef): string {
  let out = s.replace(/^([a-z][a-z0-9+.-]*:\/\/)([^/?#@\s]+)@/i, (_m, a: string, ui: string) => `${a}${ref(ui)}@`);
  out = out.replace(/\/(live|movie|series|timeshift)\/([^/?#]+)\/([^/?#]+)\//gi, (m, k: string, u: string, p: string) =>
    (isTemplateToken(u) && isTemplateToken(p) ? m : `/${k}/${isTemplateToken(u) ? u : ref(u)}/${isTemplateToken(p) ? p : ref(p)}/`));
  const q = out.indexOf('?');
  if (q >= 0) {
    const h = out.indexOf('#', q);
    out = `${out.slice(0, q + 1)}${refQuery(out.slice(q + 1, h < 0 ? undefined : h), ref)}${h < 0 ? '' : out.slice(h)}`;
  }
  return out;
}

function scrubDeep(v: unknown, ref: SecretRef, sensitive: boolean): unknown {
  if (typeof v === 'string') return !v ? v : sensitive ? ref(v) : scrubText(v, ref);
  if (Array.isArray(v)) return v.map((x) => scrubDeep(x, ref, sensitive));
  if (v && typeof v === 'object') {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(v)) o[k] = scrubDeep((v as Record<string, unknown>)[k], ref, sensitive || SENSITIVE_KEY_RE.test(k));
    return o;
  }
  return v;
}

/** PlayExtras as stored in `xtr.j`: credential-bearing values (Authorization/Cookie/token headers, catch-up sources
 *  with userinfo, Xtream pairs or secret query values, DRM keys) become references into the secret table. */
export function scrubExtras(x: PlayExtras, ref: SecretRef): PlayExtras {
  const out: PlayExtras = { ...x };
  if (x.headers) {
    const h: Record<string, string> = {};
    for (const k of Object.keys(x.headers)) {
      const v = x.headers[k]!;
      h[k] = !v ? v : SENSITIVE_KEY_RE.test(k) ? ref(v) : scrubText(v, ref);
    }
    out.headers = h;
  }
  if (x.catchup && x.catchup.source) out.catchup = { ...x.catchup, source: scrubText(x.catchup.source, ref) };
  if (x.drm !== undefined) out.drm = scrubDeep(x.drm, ref, false);
  return out;
}

type AnyRow = RowOf<'live'> & RowOf<'movie'> & RowOf<'series'>;

export interface Packed {
  cols: Map<string, ColValue>;
  widths: ManifestSection['widths'];
  count: number;
  hash: number;
  rowHashes: Uint32Array;
  partial?: { cap: number; seen: number };
}

const ID_NONE16 = 0xffff;

export class SectionBuilder {
  cats: Category[] = [];
  seen = 0;
  /** A cap the source applied itself (SyncReport.capped); the builder's own cap wins. */
  capped?: { cap: number; seen: number };
  private readonly name = new BlobBuilder();
  private readonly iconP = new Grow(Uint32Array);
  private readonly icon = new BlobBuilder();
  private hasIcon = false;
  private readonly flags = new Grow(Uint8Array);
  private readonly ext = new Grow(Uint8Array);
  private readonly num = new Grow(Uint32Array);
  private hasNum = false;
  private readonly rowCatOff = new Grow(Uint32Array);
  private readonly rowCats = new Grow(Uint32Array);
  private readonly year = new Grow(Uint16Array); private hasYear = false;
  private readonly rating = new Grow(Uint8Array); private hasRating = false;
  private readonly tmdb = new Grow(Uint32Array); private hasTmdb = false;
  private readonly added = new Grow(Uint32Array); private hasAdded = false;
  private readonly arch = new Grow(Uint8Array); private hasArch = false;
  private readonly epgIdx = new Grow(Uint32Array);
  private readonly epgMap = new Map<string, number>();
  private readonly epgIds: string[] = [];
  private readonly rids: RemoteId[] = [];
  private readonly hashes = new Grow(Uint32Array);
  private readonly locK = new Grow(Uint8Array);
  private readonly locT = new Grow(Uint32Array);
  private readonly locI = new Grow(Float64Array);
  private readonly locX = new Grow(Uint8Array);
  private readonly locS = new BlobBuilder();
  private hasLoc = false;
  private readonly xtr: Record<number, PlayExtras> = {};
  private hasXtr = false;
  readonly episodes = new Map<string, unknown[][]>();
  private episodeCount = 0;
  private epHash = FNV0;

  private readonly ref: SecretRef;

  constructor(readonly kind: MediaKind, readonly cap: number, private readonly pfx: PrefixTable) {
    this.rowCatOff.push(0);
    this.ref = (v) => pfx.ref(v);
  }

  get count(): number { return this.name.count; }

  categories(cats: readonly Category[]): void { for (const c of cats) this.cats.push(c); }

  /** Returns false when the row was refused by the admission cap. */
  add(r: AnyRow, extras?: PlayExtras): boolean {
    this.seen++;
    if (this.count >= this.cap) return false;
    let h = FNV0;
    h = hStr(h, typeof r.rid === 'number' ? `n${r.rid}` : `s${r.rid}`);
    h = hStr(h, r.name);
    this.name.add(r.name);
    const icon = r.logo ?? r.poster ?? r.cover;
    h = hStr(h, icon);
    if (icon) {
      this.hasIcon = true;
      const [p, s] = splitUrl(icon, this.ref);
      this.iconP.push(p ? this.pfx.id(p) : 0xffffffff);
      this.icon.add(s);
    } else { this.iconP.push(0xffffffff); this.icon.add(''); }
    const flags = (r.flags ?? 0) | (r.loc ? 64 : 0) | (extras ? 16 : 0);
    this.flags.push(flags); h = hNum(h, flags);
    this.ext.push(r.ext ?? 0); h = hNum(h, r.ext);
    if (r.num !== undefined) this.hasNum = true;
    this.num.push(r.num ?? 0); h = hNum(h, r.num);
    for (const c of r.cats) { this.rowCats.push(c); h = hNum(h, c); }
    this.rowCatOff.push(this.rowCats.n);
    if (r.year !== undefined) this.hasYear = true;
    this.year.push(r.year ?? 0); h = hNum(h, r.year);
    if (r.rating10 !== undefined) this.hasRating = true;
    this.rating.push(r.rating10 ?? 0); h = hNum(h, r.rating10);
    if (r.tmdb !== undefined) this.hasTmdb = true;
    this.tmdb.push(r.tmdb ?? 0); h = hNum(h, r.tmdb); h = hStr(h, r.imdb);
    const added = r.added ?? r.updated;
    if (added !== undefined) this.hasAdded = true;
    this.added.push(added ?? 0); h = hNum(h, added);
    if (r.archiveDays !== undefined) this.hasArch = true;
    this.arch.push(r.archiveDays ?? 0); h = hNum(h, r.archiveDays); h = hNum(h, r.epgShiftMin);
    const e = r.epgId;
    h = hStr(h, e);
    if (e) {
      let ix = this.epgMap.get(e);
      if (ix === undefined) { ix = this.epgIds.length; this.epgIds.push(e); this.epgMap.set(e, ix); }
      this.epgIdx.push(ix);
    } else this.epgIdx.push(0xffffffff);
    this.rids.push(r.rid);
    const loc = r.loc;
    if (loc) {
      this.hasLoc = true;
      if (loc.k === 'tpl') {
        this.locK.push(1); this.locT.push(loc.tpl); this.locI.push(loc.id); this.locX.push(loc.ext); this.locS.add('');
        h = hNum(hNum(hNum(h, loc.tpl), loc.id), loc.ext);
      } else {
        const [p, s] = splitUrl(loc.url, this.ref);
        this.locK.push(2); this.locT.push(p ? this.pfx.id(p) : 0xffffffff); this.locI.push(0); this.locX.push(0); this.locS.add(s);
        h = hStr(h, loc.url);
      }
    } else { this.locK.push(0); this.locT.push(0xffffffff); this.locI.push(0); this.locX.push(0); this.locS.add(''); }
    if (extras) { this.hasXtr = true; this.xtr[this.count - 1] = scrubExtras(extras, this.ref); h = hStr(h, JSON.stringify(extras)); }
    this.hashes.push(h >>> 0);
    return true;
  }

  addEpisodes(series: RemoteId, batch: readonly EpisodeRow[]): void {
    const key = String(series);
    let list = this.episodes.get(key);
    if (!list) { list = []; this.episodes.set(key, list); }
    let h = hStr(this.epHash, key);
    for (const e of batch) {
      let lk = 0, la = 0, lb: number | string = 0, lc = 0;
      const loc: Locator = e.loc;
      if (loc.k === 'tpl') { lk = 1; la = loc.tpl; lb = loc.id; lc = loc.ext; } else {
        const [p, s] = splitUrl(loc.url, this.ref);
        lk = 2; la = p ? this.pfx.id(p) : -1; lb = s;
      }
      list.push([e.rid, e.season, e.ep, e.title ?? null, e.ext ?? null, lk, la, lb, lc]);
      h = hStr(hNum(hNum(hStr(h, String(e.rid)), e.season), e.ep), e.title);
      h = hStr(h, loc.k === 'tpl' ? `${loc.tpl}/${loc.id}/${loc.ext}` : loc.url);
      this.episodeCount++;
    }
    this.epHash = h;
  }

  finish(): Packed {
    const n = this.count;
    const cols = new Map<string, ColValue>();
    const widths: ManifestSection['widths'] = {};
    cols.set('name.b', this.name.bytes.done());
    cols.set('name.o', this.name.off.done());
    const pfxWide = this.pfx.list.length >= ID_NONE16;
    if (this.hasIcon) {
      cols.set('icon.p', narrow(this.iconP.done(), pfxWide));
      widths['icon.p'] = pfxWide ? 'u32' : 'u16';
      cols.set('icon.b', this.icon.bytes.done());
      cols.set('icon.o', this.icon.off.done());
    }
    cols.set('flags', this.flags.done());
    cols.set('ext', this.ext.done());
    if (this.hasNum) cols.set('num', this.num.done());
    // CSR categories, provider order. Row cats are indices into the categories array (DESIGN §2.1 `cats`).
    const C = this.cats.length;
    const cnt = new Uint32Array(C + 1);
    const rc = this.rowCats.a, ro = this.rowCatOff.a;
    for (let i = 0; i < n; i++) for (let k = ro[i]!; k < ro[i + 1]!; k++) { const c = rc[k]!; if (c < C) cnt[c + 1]!++; }
    for (let c = 0; c < C; c++) cnt[c + 1]! += cnt[c]!;
    const fill = cnt.slice(0, C);
    const members = new Uint32Array(cnt[C]!);
    for (let i = 0; i < n; i++) {
      for (let k = ro[i]!; k < ro[i + 1]!; k++) {
        const c = rc[k]!;
        if (c >= C) continue;
        // a row listed twice in one category is kept once
        const at = fill[c]!;
        if (at > cnt[c]! && members[at - 1] === i) continue;
        members[fill[c]!++] = i;
      }
    }
    // compact duplicates out (rare): rebuild offsets from fill
    const offs = new Uint32Array(C + 1);
    let w = 0;
    for (let c = 0; c < C; c++) { offs[c] = w; for (let k = cnt[c]!; k < fill[c]!; k++) members[w++] = members[k]!; }
    offs[C] = w;
    cols.set('cat.j', jsonToBuf(this.cats));
    cols.set('cat.o', offs);
    cols.set('cat.m', members.slice(0, w));
    if (this.hasYear) cols.set('year', this.year.done());
    if (this.hasRating) { const r = this.rating.done(); cols.set('rating10', r); cols.set('ord.rating', orderDesc(r)); }
    if (this.hasTmdb) cols.set('tmdb', this.tmdb.done());
    if (this.hasAdded) { const a = this.added.done(); cols.set('added', a); cols.set('ord.added', orderDesc(a)); }
    if (this.hasArch) cols.set('archiveDays', this.arch.done());
    if (this.epgIds.length) {
      const wide = this.epgIds.length > 65534;
      cols.set('epgIdx', narrow(this.epgIdx.done(), wide));
      widths.epgIdx = wide ? 'u32' : 'u16';
      cols.set('epg.j', jsonToBuf(this.epgIds));
    }
    packRids(this.rids, cols, widths);
    const rowHashes = this.hashes.done();
    cols.set('hash', rowHashes);
    if (this.hasLoc) {
      cols.set('loc.k', this.locK.done());
      cols.set('loc.t', narrow(this.locT.done(), pfxWide));
      widths['loc.t'] = pfxWide ? 'u32' : 'u16';
      cols.set('loc.i', this.locI.done());
      cols.set('loc.x', this.locX.done());
      cols.set('loc.b', this.locS.bytes.done());
      cols.set('loc.o', this.locS.off.done());
    }
    if (this.hasXtr) cols.set('xtr.j', jsonToBuf(this.xtr));
    let hash = FNV0;
    for (let i = 0; i < n; i++) hash = Math.imul(hash ^ rowHashes[i]!, 0x01000193);
    hash = hStr(hash, JSON.stringify(this.cats));
    hash = Math.imul(hash ^ (this.epHash >>> 0), 0x01000193);
    const out: Packed = { cols, widths, count: n, hash: hash >>> 0, rowHashes };
    const partial = this.seen > n ? { cap: this.cap, seen: this.seen } : this.capped;
    if (partial) out.partial = partial;
    return out;
  }

  /** Episodes as JSON chunks of ≤ 64k rows: returns the chunk buffers and the series → chunk index. */
  finishEpisodes(): { chunks: ArrayBuffer[]; idx: Record<string, number> } | undefined {
    if (!this.episodeCount) return undefined;
    const chunks: ArrayBuffer[] = [];
    const idx: Record<string, number> = {};
    let cur: Record<string, unknown[][]> = {}, rows = 0;
    this.episodes.forEach((list, key) => {
      if (rows && rows + list.length > 65536) { chunks.push(jsonToBuf(cur)); cur = {}; rows = 0; }
      cur[key] = list; idx[key] = chunks.length; rows += list.length;
    });
    if (rows) chunks.push(jsonToBuf(cur));
    return { chunks, idx };
  }
}

function narrow(a: Uint32Array, wide: boolean): Uint16Array | Uint32Array {
  if (wide) return a;
  const out = new Uint16Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i]! === 0xffffffff ? 0xffff : a[i]!;
  return out;
}

/** Stable descending order (newest / best first); ties keep provider order. */
function orderDesc(v: ArrayLike<number>): Uint32Array {
  const idx = new Uint32Array(v.length);
  for (let i = 0; i < idx.length; i++) idx[i] = i;
  return idx.sort((a, b) => (v[b]! - v[a]!) || (a - b));
}

/** rid width: Int32 when every id is an integer in int32 range, Float64 when a larger number appears, else strings. */
function packRids(rids: readonly RemoteId[], cols: Map<string, ColValue>, widths: ManifestSection['widths']): void {
  let mode: 'i32' | 'f64' | 'str' = 'i32';
  for (const r of rids) {
    if (typeof r === 'string') { mode = 'str'; break; }
    if (mode === 'i32' && (r !== (r | 0))) mode = 'f64';
  }
  widths.rid = mode;
  if (mode === 'i32') { cols.set('rid.i', Int32Array.from(rids as number[])); return; }
  if (mode === 'f64') { cols.set('rid.f', Float64Array.from(rids as number[])); return; }
  const b = new BlobBuilder();
  const k = new Uint8Array(rids.length);
  rids.forEach((r, i) => { b.add(String(r)); if (typeof r === 'number') k[i] = 1; });
  cols.set('rid.b', b.bytes.done()); cols.set('rid.o', b.off.done()); cols.set('rid.k', k);
}
