// Contract types of @monktv/catalog-store, transcribed from docs/design/iptv-app.md §2.2 and §2.5.
// Helper types named by DESIGN but not spelled out (TtlCache, UserState, SearchHit, SearchToken, OpenReport, SortKey,
// SearchOptions) are small structural types at the end of this file.
import type {
  Category, CatalogSinks, EpgProgram, EpisodeKey, EpisodeRow, ItemKey, Locator, MediaKind, MovieDetail, PlayExtras, RemoteId,
  RowView, SeriesDetail, SourceId, SyncReport,
} from '@monktv/source-core';

// ── §2.2 Columnar snapshot ─────────────────────────────────────────────────

// one Snapshot per source; generations swap atomically after a full commit
// bump = discard + resync; user state has its own USER_FORMAT with migrations.
// 2: secret values are references into the prefix table; secret entries live in one backend.secrets record per source.
export const SNAPSHOT_FORMAT = 2;
export interface Section {
  readonly kind: MediaKind; readonly count: number; readonly categories: readonly Category[];
  // HOT: read at start (UI reads them directly from IDB, §5.8)
  name(i: number): string;                // UTF-8 blob + Uint32 offsets, decoded per cell (small LRU)
  icon(i: number): string | undefined;    // Uint16 prefix-table id + suffix (631/215/74 prefixes measured)
  readonly flags: Uint8Array; readonly ext: Uint8Array; readonly num?: Uint32Array;
  members(cat: number): Uint32Array;      // CSR view, provider order
  reps(cat: number): Uint32Array;         // one representative per version group, provider order (grids); = members until gen x.1
  order(sort: 'provider' | 'name' | 'added' | 'rating', cat?: number): Uint32Array; // 'name' exists from gen x.1
  // WARM: read after first focus
  readonly year?: Uint16Array; readonly rating10?: Uint8Array; readonly tmdb?: Uint32Array; readonly added?: Uint32Array;
  readonly archiveDays?: Uint8Array;
  readonly epgIdx?: Uint16Array | Uint32Array;  // width chosen at pack time (> 65,534 epg ids → Uint32), sentinel = max value
  readonly group?: Uint32Array;           // gen x.1: version group (movies: tmdb AND cleaned title agree) / live variant group
  // COLD: read per item, async (worker side)
  rid(i: number): RemoteId;               // Int32Array, or Float64Array when an id ≥ 2^31 appears, or a string table
  locator(i: number): Promise<Locator | undefined>;
  extras(i: number): Promise<PlayExtras | undefined>;
}
export interface Manifest { format: typeof SNAPSHOT_FORMAT; source: SourceId; gen: number; rev: number /* x.1 = rev 1 */;
  builtAt: number; sections: Partial<Record<MediaKind, ManifestSection>> }
/** One section of a manifest. `hash` (FNV-1a over row hashes + categories) is an addition to DESIGN §2.2: it lets an
 *  unchanged refresh skip the commit. */
export interface ManifestSection { count: number; widths: Record<string, 'u16' | 'u32' | 'i32' | 'f64' | 'str'>;
  chunks: Record<string, string[]> /* column → chunk keys */; partial?: { cap: number; seen: number }; hash?: number }
export interface Snapshot { readonly manifest: Manifest; readonly live?: Section; readonly movie?: Section; readonly series?: Section }

// ── §2.5 Store contract ─────────────────────────────────────────────────────

/** Deviation from DESIGN §2.5: `MetaRec` is a type parameter (meta records are a meta-core type, see MetaId below). */
export interface CatalogStore<MetaRec extends object = object> {
  open(): Promise<OpenReport>;                              // manifests, GC of orphans, format checks
  snapshot(source: SourceId): Snapshot | undefined;
  writer(source: SourceId, kinds: readonly MediaKind[]): CatalogSinks & { commit(): Promise<SyncReport[]>; abort(): void };
  derive(source: SourceId): Promise<void>;                  // gen x.1: cleanTitle, group, reps, folded haystack, 'name' order
  row(source: SourceId, kind: MediaKind, i: number): Promise<RowView>;
  search(q: string, o: SearchOptions): Promise<SearchResult>;
  /** `ch` are live row indices of `source` (an addition: the trailing `source` argument; when omitted, the source of the
   *  most recent EPG commit). Each row maps to its EPG channel through user.epgMatch() or the row's epg id. */
  epg: { writer(source: SourceId): EpgSink & { commit(): Promise<void>; abort(): void };
         window(ch: readonly number[], from: number, to: number, source?: SourceId): Promise<EpgWindow>;
         nowNext(ch: readonly number[], source?: SourceId): Promise<EpgWindow>;
         horizon(source: SourceId): number;                 // max(stop) over owned channels, drives refresh (§5.6)
         desc(ch: number, start: number, source?: SourceId): Promise<string | undefined> };
  episodes(source: SourceId, series: RemoteId): Promise<readonly EpisodeRow[]>;  // m3u-only mode
  details: TtlCache<ItemKey, MovieDetail | SeriesDetail>;   // 7 d
  meta: TtlCache<MetaId, MetaRec>;                          // §4.4 (DESIGN: Partial<MetaRecord>); match cache: TtlCache<ItemKey, MetaMatch | null>
  user: UserState;                                          // favorites, history, progress (EpisodeKey), hidden/renamed groups, PIN hash, EPG matches
}
export interface SearchResult { hits: readonly SearchHit[]; token: SearchToken /* carries prior idxs per section */ }
/** CSR layout: `ch[i]` is the i-th requested channel; its programmes are `[offsets[i], offsets[i+1])` of start/stop/title. */
export interface EpgWindow { ch: Uint32Array; start: Uint32Array; stop: Uint32Array; title: readonly string[]; offsets: Uint32Array }
export interface Backend {  // the only per-platform part: ./idb, ./sqlite, ./memory
  /** Addition to DESIGN §2.5: which backend this is (OpenReport.backend, persist() request). */
  readonly kind: 'idb' | 'sqlite' | 'memory';
  getChunks(keys: readonly string[]): Promise<(ArrayBuffer | undefined)[]>;
  /** Atomic swap: writes `chunks`, replaces the source's manifest and deletes the chunks of the previous manifest that
   *  the new one no longer references, all in one transaction. `chunks` may hold only new columns (derive, gen x.1):
   *  the manifest may reference chunk keys of the previous generation. */
  putGeneration(source: SourceId, manifest: Manifest, chunks: ReadonlyMap<string, ArrayBuffer>): Promise<void>; // atomic swap
  /** Deletes chunks no manifest references (crash leftovers); returns how many. */
  deleteOrphans(): Promise<number>;
  /** Addition to DESIGN §2.5: every stored manifest (open(), readHotDirect). */
  manifests(): Promise<Manifest[]>;
  /** Addition to DESIGN §2.5: removes a source's manifest and chunks (format discard, remove source). */
  deleteSource(source: SourceId): Promise<void>;
  kv: { get(k: string): Promise<unknown>; set(k: string, v: unknown): Promise<void>; del(k: string): Promise<void> };
  secrets: { get(k: string): Promise<string | undefined>; set(k: string, v: string): Promise<void>; del(k: string): Promise<void> };
}

// ── Helper types (named by DESIGN, shapes chosen by w0-scaffold) ────────────

/** Metadata id the `meta` cache is keyed by: a structural copy of @monktv/meta-core's MetaId. The store must not depend on
 *  the metadata layer (DESIGN §1.2), so the record type is CatalogStore's type parameter (the app binds
 *  `Partial<MetaRecord>` from meta-core). */
export type MetaId = `tmdb:movie:${number}` | `tmdb:tv:${number}` | `imdb:${string}`;

/** Structural copy of @monktv/epg-xmltv's EpgSink (DESIGN §2.5): the store must not depend on a plugin package. */
export interface EpgSink { channel(id: string, names: readonly string[], icon?: string): void;
                           programmes(batch: readonly EpgProgram[]): void | Promise<void> }

/** Persistent cache with TTL and an LRU cap (TV 3k entries, native/web 20k). Error responses are never stored. */
export interface TtlCache<K extends string, V> {
  get(k: K): Promise<V | undefined>;
  set(k: K, v: V, ttlMs?: number): Promise<void>;
  del(k: K): Promise<void>;
  clear(): Promise<void>;
  readonly size: number;
}

/** Sort orders of Section.order ('name' exists from gen x.1). */
export type SortKey = 'provider' | 'name' | 'added' | 'rating';

/** Options of CatalogStore.search (DESIGN §2.5 inline type, named). */
export interface SearchOptions { kinds: readonly MediaKind[]; limit: number; source?: SourceId; focus?: MediaKind; prev?: SearchToken;
  /** Adult rows are excluded unless true (locked categories are always excluded, see CatalogStoreOptions.exclude). */
  includeAdult?: boolean;
  /** The parental PIN was entered: adult rows and locked categories are included too. */
  unlocked?: boolean }
/** One search result: a row index into the source's section. */
export interface SearchHit { source: SourceId; kind: MediaKind; idx: number; score: number }
/** Plain data (crosses postMessage): the previous query and the matched idxs per section, for uFuzzy's `filter(…, prevIdxs)`. */
export interface SearchToken { readonly q: string; readonly source?: SourceId;
  /** The search was made with the PIN: only a search in the same lock state reuses the token. */
  readonly unlocked?: boolean; readonly idxs: Partial<Record<MediaKind, readonly number[]>> }

/** A public title to find in the library: its TMDB id, every known title and its year. */
export interface TitleQuery { kind?: 'movie' | 'series' /* default movie */; tmdb?: number; titles: readonly string[]; year?: number }
/** A library item of the query's kind. Not `sure` = only a possible match (the rules are in match.ts). */
export interface TitleMatch { source: SourceId; idx: number; sure: boolean }

/** Result of CatalogStore.open (versioning and recovery, DESIGN §2.2). */
export interface OpenReport {
  backend: 'idb' | 'sqlite' | 'memory';
  /** Sources with a usable snapshot. */
  sources: readonly SourceId[];
  /** Sources whose snapshot was discarded (format mismatch) and need a resync. */
  resync: readonly SourceId[];
  orphansDeleted: number;
  /** navigator.storage.persist() result where it exists. */
  persisted?: boolean;
  warnings: readonly StoreWarning[];
}
export type StoreWarning = 'quota' | 'memory-only' | 'persist-denied' | 'resync';

/** Typed storage errors. Backends map IndexedDB's QuotaExceededError to code 'STORAGE_QUOTA'. */
export class StoreError extends Error {
  /** REMOVED: the source was removed before this write ended; nothing of it is kept. */
  readonly code: 'STORAGE_QUOTA' | 'STORAGE_FAILED' | 'NOT_LOADED' | 'REMOVED';
  constructor(code: StoreError['code'], message: string, readonly cause?: unknown) {
    super(message);
    this.name = 'StoreError';
    this.code = code;
  }
}
export function isQuotaError(e: unknown): boolean {
  if (e instanceof StoreError) return e.code === 'STORAGE_QUOTA';
  const n = (e as { name?: unknown } | null)?.name;
  return n === 'QuotaExceededError' || n === 'NS_ERROR_DOM_QUOTA_REACHED';
}

/** Watch progress (DESIGN §2.1): written every 10 s while playing and on pause/stop/background/zap. */
export interface ProgressEntry { pos: number; dur: number; at: number }
/** Per-source group preferences (hide/rename/reorder, parental locks). */
export interface GroupPrefs { hidden: readonly string[]; renamed: Readonly<Record<string, string>>; order?: readonly string[]; locked: readonly string[] }

/** User state: favorites, history, progress, watched marks, group prefs, EPG matches, parental PIN. Reads are synchronous
 *  (held in memory after open), writes persist asynchronously. Keys are ItemKey / EpisodeKey (DESIGN §2.1). */
export interface UserState {
  favorites(): readonly ItemKey[];
  isFavorite(k: ItemKey): boolean;
  setFavorite(k: ItemKey, on: boolean): Promise<void>;
  history(): readonly ItemKey[];
  pushHistory(k: ItemKey): Promise<void>;
  progress(k: ItemKey | EpisodeKey): ProgressEntry | undefined;
  setProgress(k: ItemKey | EpisodeKey, p: ProgressEntry): Promise<void>;
  /** pos ≥ 0.9 × dur or dur − pos < 120 s, or an explicit mark. */
  isWatched(k: ItemKey | EpisodeKey): boolean;
  setWatched(keys: readonly (ItemKey | EpisodeKey)[], watched: boolean): Promise<void>;
  groups(source: SourceId): GroupPrefs;
  setGroups(source: SourceId, prefs: GroupPrefs): Promise<void>;
  /** XMLTV channel id matched to a live channel (exact or accepted name match), keyed by the channel's rid so a match
   *  survives refreshes that insert or remove channels and the M3U/Xtream fallback (same rids, DESIGN §2.1). */
  epgMatch(source: SourceId, rid: RemoteId): string | undefined;
  setEpgMatch(source: SourceId, rid: RemoteId, epgId: string | undefined): Promise<void>;
  pin: { isSet(): boolean; set(pin: string): Promise<void>; verify(pin: string): Promise<boolean>; clear(): Promise<void> };
  on(cb: () => void): () => void;
}

/** Programme rows as the EPG writer receives them (re-exported for store consumers). */
export type { EpgProgram };
