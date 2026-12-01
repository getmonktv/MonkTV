// Contract types of @monktv/source-core, transcribed from docs/design/iptv-app.md §2.1, §2.3, §2.4 and §2.6 (PlayRequest).
// Helper types that DESIGN names but does not spell out are small structural types at the end of this file
// ("Helper types"); their owners may refine them and record the change under README "Deviations".
// No DOM lib: every host type is structural.
import type { PlayerSource, AbortSignalLike, Logger as PlayerLogger } from '@monktv/player-core';

export type { AbortSignalLike };

// ── §2.1 Identity, hot rows, cold details ───────────────────────────────────

export const SOURCE_API_VERSION = 1 as const;

export type MediaKind = 'live' | 'movie' | 'series';
export type SourceId = string;          // random 'src_' + 12 base36 chars at add time; never derived from credentials
/** Numeric whenever the provider has ids. M3U: id parsed from an Xtream-shaped URL (/live|movie|series/U/P/ID.ext or
 *  the short /U/P/ID form, 100 % agreement in R-data §2) → else tvg-id → else FNV-1a of the credential-stripped URL;
 *  `#n` only breaks ties between identical keys. Same rule in Xtream and M3U mode, so ItemKeys survive the fallback.
 *  Known limit: an M3U carries episode ids but no series_id, so series-level keys (series favorites) differ in degraded
 *  mode (rid = FNV-1a of the cleaned series name); episode keys and progress still match. Documented. */
export type RemoteId = number | string;
export interface ItemRef { source: SourceId; kind: MediaKind; rid: RemoteId }
export type ItemKey = `${SourceId}|${MediaKind}|${string}`;          // favorites, history, progress, match cache
export interface EpisodeRef extends ItemRef { kind: 'series'; episode: RemoteId }
export type EpisodeKey = `${ItemKey}|e|${string}`;                    // episode progress, watched marks

export const RowFlag = { separator: 1, adult: 2, radio: 4, archive: 8, hasExtras: 16, noEpg: 32, hasLocator: 64 } as const;
export const Ext = { none: 0, ts: 1, m3u8: 2, mp4: 3, mkv: 4, avi: 5, other: 15 } as const; // 4-bit enum

export interface Category { rid: string; name: string; order: number; adult?: boolean }

/** Where an M3U entry plays. Xtream rows need none (kind + rid + ext suffice). */
export type Locator =
  | { k: 'tpl'; tpl: number; id: number; ext: number }   // tpl → UrlTemplate declared in SyncReport.templates
  | { k: 'url'; url: string };                            // stored prefix-compressed; secret prefixes go to the credential record
export interface UrlTemplate { id: number; pattern: string /* '{base}/live/{u}/{p}/{id}.{ext}' | '{base}/{u}/{p}/{id}' */;
                               base: string; secret: 'xtream-pair';   // u/p resolved from the credential record at play time
                               pair?: { u: string; p: string } }      // only in the SyncReport handed to the app, which moves it to the
                                                                      // credential record and strips it before the template is persisted

/** Hot rows: only what a list cell, sort, filter, group or link needs. Emitted in batches of <= 1000. */
export interface LiveRow   { rid: RemoteId; name: string; cats: readonly number[]; num?: number; logo?: string;
                             epgId?: string; epgShiftMin?: number /* tvg-shift */; archiveDays?: number /* tv_archive_duration | catchup-days | tvg-rec */;
                             flags?: number; ext?: number; loc?: Locator }
export interface MovieRow  { rid: RemoteId; name: string; cats: readonly number[]; poster?: string; year?: number;
                             rating10?: number; tmdb?: number; imdb?: string; added?: number; ext?: number; flags?: number; loc?: Locator }
export interface SeriesRow { rid: RemoteId; name: string; cats: readonly number[]; cover?: string; year?: number;
                             rating10?: number; tmdb?: number; imdb?: string; updated?: number; flags?: number }
/** m3u-only mode: episodes go to cold per-series chunks, never into the hot snapshot. */
export interface EpisodeRow { series: RemoteId; rid: RemoteId; season: number; ep: number; title?: string; ext?: number; loc: Locator }
export type RowOf<K extends MediaKind> = K extends 'live' ? LiveRow : K extends 'movie' ? MovieRow : SeriesRow;
/** Per-entry play extras (M3U headers, catchup-source, KODIPROP). Side table, only when present. */
export interface PlayExtras { headers?: Record<string, string>; userAgent?: string; catchup?: CatchupSpec; drm?: unknown }
export interface CatchupSpec { type: 'xtream' | 'default' | 'append' | 'shift' | 'flussonic'; days: number; source?: string; correctionMin?: number }

/** Cold: fetched on the detail screen, cached with TTL. */
export interface MovieDetail  { ref: ItemRef; plot?: string; cast?: string[]; director?: string; genres?: string[];
                                runtimeSec?: number; backdrops?: string[]; trailerYt?: string; tmdb?: number; released?: string;
                                bitrateKbps?: number; containerExt?: number }
export interface Season  { n: number; name?: string; cover?: string; airDate?: string; count: number }
export interface Episode { rid: RemoteId; season: number; ep: number; title?: string; ext?: number;
                           durationSec?: number; airDate?: string; still?: string; plot?: string }   // ~100 B each (R-data §8)
export interface SeriesDetail { ref: ItemRef; plot?: string; cast?: string[]; genres?: string[]; backdrops?: string[];
                                tmdb?: number; seasons: Season[]; episodes: Episode[] } // seasons derived from episode keys when seasons[] is empty (R-data §6)
export interface EpgProgram { ch: string /* normalized id: trim+lowercase */; start: number; stop: number /* UTC epoch s */;
                              title: string; desc?: string /* cold: stored apart, never in EpgWindow */ }

// ── §2.3 Plugin contracts: descriptor (everywhere), sync (worker), resolver (UI thread) ──

/** ./descriptor of every source plugin: pure, ≤ 1 kB gz, importable by every build. */
export interface SourceDescriptor<Cfg extends object = object> {
  readonly id: string;                        // 'm3u' | 'xtream' | 'stalker' | 'stremio-addon' ...
  readonly apiVersion: typeof SOURCE_API_VERSION;
  readonly label: string;
  readonly priority: number;                  // tie-break after score (xtream 30, stalker 40, m3u 10)
  readonly capabilities: SourceCapabilities;
  readonly form: readonly SettingField[];     // remote-friendly add-source fields
  readonly settings?: readonly SettingField[];// per-source settings (UA, EPG URL, format preference)
  readonly secrets: readonly (keyof Cfg & string)[]; // routed to secure store / IDB secrets; masked by the logger
  /** Pure: no network, no timers. */
  detect(input: SourceInput): Detection<Cfg> | null;
}
export interface SettingField { key: string; kind: 'url' | 'text' | 'secret' | 'mac' | 'file' | 'toggle' | 'number' | 'select';
  label: string; required?: boolean; options?: readonly string[]; nativeOnly?: boolean; validate?(v: string): string | null }
export interface SourceCapabilities {
  kinds: readonly MediaKind[]; detail: readonly MediaKind[];
  epg: readonly ('xmltv-url' | 'short-epg' | 'archive-table' | 'bulk')[]; catchup: boolean; account: boolean;
  ids: 'numeric' | 'string' | 'derived';
  needs: { forbiddenHeaders?: boolean; cors?: boolean };
  /** 'none': the user's own server, with no provider limit on streams (the app still plays one at a time). */
  streamLimit?: 'none';
  /** Most requests one probe() may make, redirect hops included (default 1; more only when the protocol has to look for
   *  its endpoint). The conformance kit checks it. */
  probeRequests?: number;
}
export interface SourceInput { text?: string; fields?: Record<string, string>; fileName?: string }
/** score: 0-100. Fixed table, tested: stalker get.php conjunction 95, xtream URL with creds 90, jellyfin fields 90, xtream triplet/fields 85,
 *  jellyfin web link 80,
 *  xtream stream URL 70, xtream short stream URL /u/p/id[.ts|.m3u8] 60, m3u text starting #EXTM3U 60, m3u URL ending
 *  .m3u/.m3u8 50, m3u any other http(s) URL 10. Ties → higher priority. */
export interface Detection<Cfg> { plugin: string; cfg: Cfg; score: number; fallback?: SourceInput; formatHint?: 'm3u8' | 'ts' }
export type DetectResult<Cfg = object> =
  | { descriptor: SourceDescriptor; detection: Detection<Cfg>; available: true }
  | { descriptor: SourceDescriptor; detection: Detection<Cfg>; available: false; reason: 'transport-unsupported' | 'plugin-not-in-build' };

/** Root entry of a source plugin: worker side (web/TV) or JS thread (RN). */
export interface SourcePlugin<Cfg extends object = object> extends SourceDescriptor<Cfg> {
  probe(cfg: Cfg, ctx: SourceContext): Promise<ProbeResult<Cfg>>;     // at most capabilities.probeRequests (1) requests (conformance kit asserts)
  open(cfg: Cfg, ctx: SourceContext): SyncSession;
}
export type ProbeResult<Cfg> =
  | { ok: true; cfg: Cfg; account?: AccountInfo }
  | { ok: false; reason: 'auth-rejected' | 'account-inactive' | 'not-this-protocol' | 'network' | 'cors' | 'mixed-content' | 'timeout' | 'transport-unsupported'
      | 'device-rejected' /* the account is bound to another device */ | 'moved' /* the server redirects to another origin, which got nothing */;
      /** With 'moved' only: `scheme://host[:port]`, never a path or a query, for the user to enter. */
      origin?: string };
export interface AccountInfo { status?: 'active' | 'expired' | 'banned' | 'disabled' | string; expiresAt?: number; maxConnections?: number;
  activeConnections?: number; outputs?: readonly string[] /* informative only, §2.6 */; serverOffsetMin?: number; serverTz?: string; serverNow?: number }

export interface SourceContext { http: HttpRouter; signal: AbortSignalLike; log: Logger /* redacting, knows `secrets` */;
                                 target: BuildTarget; now(): number }
export interface BuildTarget { id: 'android' | 'android-tv' | 'ios' | 'tvos' | 'web' | 'electron' | 'tizen' | 'webos' | 'vidaa';
                               liveFormats: readonly ('m3u8' | 'ts')[];   // preference order for this build (§2.6)
                               canSetForbiddenHeaders: boolean; corsApplies: boolean; deviceClass: DeviceClass }

export interface SyncSession {
  account?(signal: AbortSignalLike): Promise<AccountInfo>;
  /** One call feeds every requested kind; M3U does it in a single pass over one download. Streams into sinks, never returns arrays. */
  sync(kinds: readonly MediaKind[], sinks: CatalogSinks, opts: SyncOptions): Promise<SyncReport[]>;
  detail?(ref: ItemRef, row: RowView, signal: AbortSignalLike): Promise<MovieDetail | SeriesDetail>;
  epg?: { xmltvUrls(): readonly string[];
          shortEpg?(ref: ItemRef, row: RowView, signal: AbortSignalLike): Promise<EpgProgram[]>;
          archive?(ref: ItemRef, row: RowView, signal: AbortSignalLike): Promise<EpgProgram[]> };  // Xtream get_simple_data_table
  dispose(): void;
}
export interface SyncOptions { signal: AbortSignalLike; cursor?: string; firstCategory?: string; paused(): boolean; limits: IngestLimits }
export interface CatalogSinks { live?: CatalogSink<'live'>; movie?: CatalogSink<'movie'>; series?: CatalogSink<'series'>; episodes?: EpisodeSink }
export interface CatalogSink<K extends MediaKind> {
  /** Appends to the kind's category list. Each category is sent once, before the first batch that refers to it; `cats`
   *  of a row are indices into all the lists of this kind joined in call order (= `Category.order`). */
  categories(cats: readonly Category[]): void;
  rows(batch: readonly RowOf<K>[], extras?: ReadonlyMap<RemoteId, PlayExtras>): void | Promise<void>; // await = backpressure
  checkpoint(cursor: string): Promise<void>;
}
export interface EpisodeSink { episodes(series: RemoteId, batch: readonly EpisodeRow[]): void | Promise<void> }
export interface SyncReport { kind: MediaKind; rows: number; changed: number; ms: number; partial: boolean;
                              capped?: { cap: number; seen: number }; templates?: readonly UrlTemplate[] }

/** ./resolver: UI thread, pure for Xtream/M3U (no network per zap); refresh closures live here, never cross postMessage. */
export interface PlayResolver<Cfg extends object = object> {
  readonly plugin: string;
  resolve(req: PlayRequest, ctx: ResolveContext<Cfg>): Promise<PlayerSource>;
  /** Called once when the source this request resolved to reached playback (first 'playing'): lessons that must only be
   *  stored when the attempt worked (DESIGN §2.6 format swap) are written here, never in resolve(). */
  played?(req: PlayRequest, ctx: ResolveContext<Cfg>): void;
}
export interface ResolveContext<Cfg> { cfg: Cfg /* with secrets, UI side */; target: BuildTarget; lessons: LessonStore;
                                       http?: HttpRouter /* Stalker create_link only */; signal: AbortSignalLike;
                                       /** Stream connections this device may hold on the account (the per-source "Connection limit on this
                                        *  device" over the provider allowance, §2.4); Infinity = no limit; undefined = unknown. */
                                       connectionLimit?: number }
export interface RowView { ref: ItemRef; name: string; logo?: string; ext: number; num?: number; epgId?: string;
                           archiveDays?: number; loc?: Locator; extras?: PlayExtras; containerExt?: number }
export interface LessonStore { get(k: string): string | undefined; set(k: string, v: string, ttlMs: number): void } // e.g. no-hls-variant, catch-up shape

/** App wiring, one file per target and thread, each ending in `satisfies`.
 *  Deviation from DESIGN §2.3: `MetaProviderEntry` and `SubtitleProviderEntry` live in @monktv/meta-core, which depends on
 *  this package, so they are type parameters here; the app binds them (apps/iptv/app/src/contracts). */
export interface AppPluginsUi<MetaEntry = unknown, SubtitleEntry = unknown> { target: BuildTarget; sources: readonly SourceDescriptor[];
  resolvers: Readonly<Record<string, () => Promise<PlayResolver>>>; meta: readonly MetaEntry[]; subtitles?: readonly SubtitleEntry[] }
export interface AppPluginsWorker { target: BuildTarget; loadSource(id: string): Promise<SourcePlugin> }

/** SourceRecord orchestration (source-core, the only place that knows about upgrades and fallbacks). */
export interface SourceRecord { id: SourceId; plugin: string; label: string; cfg: object /* public part */; secretsKey: string;
  fallback?: { plugin: string; inputKey: string /* credential record: the original get.php URL */ };
  upgrade?: { plugin: string; nextProbeAt: number };       // plain M3U that looked like Xtream but the probe failed: re-probe ≤ 1/24 h
  mode: 'primary' | 'degraded'; addedAt: number;
  /** Runtime-fallback bookkeeping (source-core addition, README "Deviations"): consecutive primary live-sync failures,
   *  when the record went degraded, and when the primary may be re-probed (≤ 1 per 24 h). */
  health?: { liveFailures: number; degradedAt?: number; nextProbeAt?: number } }

// ── §2.4 Transport, request lanes, connection guard ─────────────────────────

export interface FetchLike { (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignalLike; credentials?: 'omit'; method?: 'GET' | 'HEAD' | 'POST'; body?: string;
  redirect?: 'follow' | 'manual' }): Promise<ResponseLike> }
export interface HttpRouter { for(url: string): HttpClient }   // one HttpClient (budget) per host, created lazily
export interface HttpClient {
  get(url: string, o?: { as?: 'json' | 'text' | 'bytes'; headers?: Record<string, string>; signal?: AbortSignalLike;
                         timeoutMs?: number; lane?: 'foreground' | 'background'; maxBytes?: number;
                         /** 'manual': a 3xx is the result (`headers('location')`) and nothing is sent to its target. For a
                          *  request with identity in its headers or query: a followed redirect sends them on to other
                          *  origins. Omitted: the transport follows. A browser hides the 3xx ('cors'). */
                         redirect?: 'follow' | 'manual';
                         /** A JSON body: the request is a POST (sign-in calls of media servers). Same lanes and limits. */
                         post?: string }): Promise<HttpResult>;
}
export interface HttpResult { status: number; finalUrl: string; redirected: boolean; contentLength?: number;
  headers: (name: string) => string | null; json?: unknown; text?: string; body?: ByteReaderLike /* 'bytes': counted chunks */;
  /** Set by the HttpRouter when this response (401, 403, 429, 503, 513) blocked the host: epoch ms when it accepts
   *  requests again. The router alone decides this wait; a retry that comes earlier is refused ('cooldown'). */
  retryAt?: number }
export interface Transport { fetch: FetchLike; canSetForbiddenHeaders: boolean; corsApplies: boolean }
export interface BudgetPolicy { perLane: 1; minSpacingMs: 250; cooldownAuthMs: 300_000; retryAfterClampMs: [30_000, 900_000] }
export interface ConnectionGuard {   // per account; maxConnections from AccountInfo (default 1 when unknown)
  acquire(account: string, purpose: 'main' | 'preview' | 'probe'): Promise<StreamLease>; // closes this device's oldest main lease
  readonly inUse: number;
}
export interface StreamLease { release(): void; onRevoke(cb: () => void): void }  // the player subscribes and calls stop()

// ── §2.6 Play resolution → PlayerSource ─────────────────────────────────────

export interface PlayRequest { ref: ItemRef; row: RowView; episode?: { rid: RemoteId; ext?: number };
                               catchup?: { start: number; durationSec: number }; alternate?: boolean /* one-shot format swap */ }

// ── Helper types (named by DESIGN, shapes chosen by w0-scaffold) ────────────

/** §4.5: `tv-low` = Tizen ≤ 2021, webOS ≤ 6, or an Android TV with ≤ 1.5 GB RAM. */
export type DeviceClass = 'tv-low' | 'tv' | 'phone' | 'tablet' | 'desktop';

/** Same shape as the player's logger; the source-core implementation redacts URLs and the descriptor's `secrets`. */
export type Logger = PlayerLogger;

/** One chunk of a byte stream. A DOM ReadableStreamDefaultReader<Uint8Array> is assignable to ByteReaderLike. */
export interface ByteChunk { done: boolean; value?: Uint8Array | undefined }
/** Structural reader over a response body ('bytes' mode counts what it hands out in `bytesRead`). */
export interface ByteReaderLike {
  read(): Promise<ByteChunk>;
  cancel(reason?: unknown): Promise<void>;
  readonly bytesRead?: number;
}
/** Structural fetch Response: the parts FetchLike implementations must provide. */
export interface ResponseLike {
  readonly status: number;
  readonly ok: boolean;
  readonly url: string;
  readonly redirected: boolean;
  readonly type?: string;                              // 'opaque' / 'error' → NETWORK_CORS
  readonly headers: { get(name: string): string | null };
  readonly body?: { getReader(): ByteReaderLike } | null;
  text(): Promise<string>;
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** §2.8: bounded ingest limits per DeviceClass. */
export interface IngestLimits {
  readonly deviceClass: DeviceClass;
  /** Below this the body is concatenated and JSON.parse'd; above it the streaming parser is used. */
  readonly jsonParseMaxBytes: number;
  /** Response-size hard stop (4 × jsonParseMaxBytes). */
  readonly hardMaxBytes: number;
  /** Admission caps per kind; rows beyond are not packed and the section is committed as partial. */
  readonly maxRows: Readonly<Record<MediaKind, number>>;
  /** Optional cap over all kinds (phone/tablet/desktop/native: 500k). */
  readonly maxTotalRows?: number;
  /** Rows per sink batch (≤ 1000). */
  readonly batchRows: number;
}

/** Credential record access (expo-secure-store on native, IDB `secrets` on web/TV). */
export interface SecretStore {
  get(k: string): Promise<string | undefined>;
  set(k: string, v: string): Promise<void>;
  del(k: string): Promise<void>;
}

/** Everything addSource / resolveSourceRecord need; injected so tests run against the mock. */
export interface SourceDeps {
  descriptors: readonly SourceDescriptor[];
  /** Root entries available in this build/thread (worker side). */
  loadPlugin(id: string): Promise<SourcePlugin>;
  target: BuildTarget;
  http: HttpRouter;
  secrets: SecretStore;
  log: Logger;
  now(): number;
  signal?: AbortSignalLike;
  /** Plugin ids whose root entry this build contains; a missing id yields `plugin-not-in-build`. */
  inBuild?: ReadonlySet<string>;
  /** SourceId factory ('src_' + 12 base36 chars); injectable for tests. */
  newId?(): SourceId;
}

/** Result of addSource, one variant per row of the DESIGN §3 probe-outcome table. */
export type AddSourceResult =
  /** Probe OK and account active. `upgraded` = a get.php/M3U input became a typed Xtream source. */
  | { status: 'added'; record: SourceRecord; detection: DetectResult; account?: AccountInfo; upgraded: boolean }
  /** auth == 1 but expired/banned/disabled: record kept, no list download. */
  | { status: 'account-inactive'; record: SourceRecord; detection: DetectResult; account: AccountInfo }
  /** auth == 0: the user may keep the input as M3U anyway (`keepAsM3u` is the input to re-submit). */
  | { status: 'auth-rejected'; detection: DetectResult; keepAsM3u?: SourceInput }
  /** Network/timeout/non-JSON/4xx/5xx/CORS on the probe: kept as plain M3U with a scheduled re-probe. */
  | { status: 'kept-m3u'; record: SourceRecord; detection: DetectResult; reason: 'network' | 'timeout' | 'not-this-protocol' | 'cors' | 'mixed-content'; nextProbeAt: number }
  /** The best candidate cannot run in this build (e.g. Stalker on web/TV). */
  | { status: 'unavailable'; detection: DetectResult & { available: false } }
  /** The probe failed and no fallback applies. */
  | { status: 'failed'; detection: DetectResult; reason: Extract<ProbeResult<object>, { ok: false }>['reason']; origin?: string /* with 'moved' */ }
  /** The probe never reached the provider: the host is in a local cooldown (after a 401/403 or 429/503; retry at
   *  `retryAt`) or the caller aborted. Not a probe outcome of DESIGN §3: no record is created, nothing is scheduled. */
  | { status: 'retry-later'; detection: DetectResult; reason: 'cooldown' | 'aborted'; retryAt?: number }
  /** No descriptor recognised the input. */
  | { status: 'no-match' };

/** What resolveSourceRecord picked for this session. */
export interface ActiveSource {
  record: SourceRecord;
  /** Plugin id that serves this session: record.plugin (primary) or record.fallback.plugin (degraded). */
  plugin: string;
  mode: 'primary' | 'degraded';
  /** Public cfg for that plugin (secrets are merged in by the caller from deps.secrets). */
  cfg: object;
  /** True when a re-probe (of `record.upgrade`, or of the primary while degraded) is due now. */
  reprobeDue: boolean;
  /** Credential-record key whose JSON value holds this mode's secret cfg fields (source-core addition). */
  secretsKey: string;
}

/** Output of the shared title cleaner (`names`, §4.2 step 3). */
export interface CleanTitle {
  /** Folded, lowercased, collapsed title used for matching and grouping. */
  title: string;
  year?: number;
  /** Release/quality tags removed from the title (FHD, 4K, SUB ITA, HEVC, [K] ...). */
  tags: readonly string[];
  /** Language prefix code when one was stripped (e.g. 'EN'). */
  lang?: string;
}
