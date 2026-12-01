/**
 * @monktv/player-core public types (phase 1: web-relevant subset of docs/design/player-api.draft.ts).
 * Native/Vega-only types stay in docs/design/player-api.draft.ts as a draft and are not exported here.
 */

// ── Platforms and engines ────────────────────────────────────────────────────

export type PlatformId = 'web-chromium' | 'web-safari' | 'web-firefox' | 'electron' | 'tizen' | 'webos' | 'android' | 'ios';

// ── Host types ───────────────────────────────────────────────────────────────
// Core is compiled without the DOM lib (no DOM imports, no platform branches). These are the
// minimal structural shapes core needs; the real DOM objects (AbortSignal, Blob, HTMLVideoElement)
// are assignable to them, and @monktv/player-web narrows them where it uses DOM APIs.

/** Structural AbortSignal: a DOM AbortSignal is assignable. */
export interface AbortSignalLike {
  readonly aborted: boolean;
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}
/** Structural Blob: a DOM Blob is assignable. */
export interface BlobLike {
  readonly size: number;
  readonly type: string;
  text(): Promise<string>;
}
/** The host media element. On web it is an HTMLVideoElement; core never touches it. */
export type MediaElementLike = object;

/** Each id is one existing player; the package only adapts its API. 'media3' (Android) and 'mpv' (iPhone) are in
 *  @monktv/player-native. */
export type EngineId = 'html-video' | 'hlsjs' | 'shaka' | 'mpegts' | 'media3' | 'mpv';

/** 'smooth' (SmoothStreaming) is only recognised by @monktv/player-native: classifySource() never returns it unless `kind` says so. */
export type SourceKind = 'hls' | 'dash' | 'smooth' | 'mpegts-live' | 'flv-live' | 'progressive';

export type ContainerId =
  | 'mp4' | 'fmp4' | 'mov' | 'mkv' | 'webm' | 'mpegts' | 'm2ts' | 'avi' | 'flv' | 'ogg' | 'mp3' | 'aac-adts' | 'flac' | 'wav';
export type VideoCodecId =
  | 'h264' | 'h264-hi10p' | 'hevc' | 'hevc-main10' | 'vp8' | 'vp9' | 'vp9-profile2' | 'av1' | 'mpeg2' | 'mpeg4-asp' | 'vc1';
export type AudioCodecId =
  | 'aac' | 'mp3' | 'opus' | 'vorbis' | 'flac' | 'alac' | 'pcm' | 'ac3' | 'eac3' | 'eac3-joc' | 'dts' | 'truehd' | 'mp2';

// ── Source ───────────────────────────────────────────────────────────────────

export type KeySystem = 'widevine' | 'playready' | 'fairplay' | 'clearkey';

export interface KeySystemConfig {
  licenseUrl?: string;
  licenseHeaders?: Record<string, string>;
  certificateUrl?: string;
  /** Widevine/PlayReady robustness levels, most preferred first, e.g. ['HW_SECURE_ALL', 'SW_SECURE_CRYPTO']. */
  videoRobustness?: string[];
  audioRobustness?: string[];
  /** ClearKey only: kid(hex) -> key(hex). */
  clearKeys?: Record<string, string>;
  persistentLicense?: boolean;
}

export interface DrmConfig {
  systems: Partial<Record<KeySystem, KeySystemConfig>>;
  preferred?: KeySystem[];
  multiSession?: boolean;
}

export type SubtitleFormat = 'vtt' | 'srt' | 'ttml' | 'ass' | 'ssa';

/** Sidecar subtitle: by URL or by content (string or Blob). */
export type SubtitleInput = ({ url: string } | { content: string | BlobLike }) & {
  format: SubtitleFormat;
  language?: string;
  label?: string;
  default?: boolean;
  forced?: boolean;
  /** Text encoding of the content (e.g. 'windows-1252'). Informational for engines that decode text. */
  encoding?: string;
};

/** Open for declaration merging by plugins: `declare module '@monktv/player-core' { interface SourceMeta { imdbId?: string } }`. */
export interface SourceMeta {}

export interface SourceHints {
  /** Original filename (debrid/addon links are often extensionless). Used for kind/container classification. */
  filename?: string;
  sizeBytes?: number;
  /** The provider says the file is not web ready (e.g. MKV with AC-3). Caps the web verdict at 'maybe'. */
  notWebReady?: boolean;
}

export interface SourceRefreshContext {
  reason: 'auth' | 'gone' | 'reconnect';
  error?: PlayerError;
  signal: AbortSignalLike;
}

export interface PlayerSource {
  /** Stable id chosen by the app/plugin; echoed in errors and sessionEnd. */
  id?: string;
  url: string;
  headers?: Record<string, string>;
  /** Browsers never allow it: on web every engine answers NETWORK_HEADERS_UNSUPPORTED. */
  userAgent?: string;
  mimeType?: string;
  /** RFC 6381 codecs if known ('avc1.640028,mp4a.40.2'). */
  codecs?: string;
  kind?: SourceKind;
  live?: boolean;
  /** The app needs audio-track switching (multiple audio renditions): native HLS without audioTracks is skipped. */
  needsAudioTracks?: boolean;
  lowLatency?: boolean;
  drm?: DrmConfig;
  subtitles?: SubtitleInput[];
  startPosition?: number;
  metadata?: { title?: string; artist?: string; artworkUrl?: string };
  hints?: SourceHints;
  meta?: SourceMeta;
  /** Called by the player to obtain a fresh URL (expired token, 410, live reconnect). */
  refresh?: (ctx: SourceRefreshContext) => Promise<{ url: string; headers?: Record<string, string> }>;
}

// ── Tracks ───────────────────────────────────────────────────────────────────

export type HdrFormat = 'sdr' | 'hdr10' | 'hdr10plus' | 'hlg' | 'dolby-vision';

export interface TrackSupport {
  supported: boolean;
  reason?: PlaybackReasonCode;
}

export interface VideoQuality extends TrackSupport {
  id: string;
  width?: number;
  height?: number;
  bitrate?: number;
  frameRate?: number;
  codec?: string;
  hdr?: HdrFormat;
}

export interface AudioTrack extends TrackSupport {
  id: string;
  language?: string;
  label?: string;
  codec?: string;
  channels?: number;
  role?: 'main' | 'commentary' | 'description' | 'dub' | 'alternate';
  default?: boolean;
}

export interface TextTrack extends TrackSupport {
  id: string;
  language?: string;
  label?: string;
  format?: SubtitleFormat | 'cea608' | 'cea708' | 'webvtt-hls';
  origin: 'embedded' | 'sidecar' | 'closed-caption';
  forced?: boolean;
  default?: boolean;
}

export interface Tracks {
  video: VideoQuality[];
  audio: AudioTrack[];
  text: TextTrack[];
}

export interface TrackSelection {
  video: string | 'auto';
  audio: string | null;
  text: string | null;
}

// ── State, events, stats ─────────────────────────────────────────────────────

export type PlayerStatus =
  | 'idle' | 'loading' | 'ready' | 'playing' | 'paused' | 'buffering' | 'ended' | 'error' | 'destroyed';

export interface TimeRange {
  start: number;
  end: number;
}

export interface PlayerState {
  status: PlayerStatus;
  engine: EngineId | null;
  source: PlayerSource | null;
  currentTime: number;
  duration: number;
  buffered: TimeRange[];
  seekable: TimeRange[];
  live: boolean;
  liveLatency?: number;
  rate: number;
  volume: number;
  muted: boolean;
  tracks: Tracks;
  selection: TrackSelection;
  subtitleOffset: number;
  videoSize?: { width: number; height: number };
  error: PlayerError | null;
}

export interface PlaybackStats {
  engine: EngineId;
  currentBitrate?: number;
  bandwidthEstimate?: number;
  bufferAhead: number;
  droppedFrames?: number;
  decodedFrames?: number;
  startupTimeMs?: number;
  rebufferCount: number;
  rebufferTimeMs: number;
  liveLatency?: number;
}

export type SessionEndReason = 'ended' | 'stopped' | 'error' | 'replaced' | 'destroyed';

export interface PlayerEvents {
  statusChange: { status: PlayerStatus; previous: PlayerStatus };
  timeUpdate: { currentTime: number; duration: number };
  bufferedChange: { buffered: TimeRange[] };
  tracksChange: Tracks;
  selectionChange: TrackSelection;
  rateChange: { rate: number };
  volumeChange: { volume: number; muted: boolean };
  seeking: { target: number };
  seeked: { currentTime: number };
  ended: Record<string, never>;
  warning: PlayerError;
  error: PlayerError;
  stats: PlaybackStats;
  firstFrame: { startupMs: number };
  sessionEnd: { reason: SessionEndReason; position: number; duration: number; sourceId?: string };
  reconnecting: { attempt: number; max: number; delayMs: number };
}

export type Unsubscribe = () => void;

// ── Errors and reasons ───────────────────────────────────────────────────────

/**
 * Reason codes shared by canPlay() and runtime errors.
 * OPEN SET: new codes may be added in minor versions. Always handle unknown codes
 * (use `isKnownCode()` and fall back on `category` / `recovery`).
 */
export type PlaybackReasonCode =
  | 'UNSUPPORTED_CONTAINER'
  | 'UNSUPPORTED_CODEC'
  | 'UNSUPPORTED_CODEC_PROFILE'
  | 'UNSUPPORTED_RESOLUTION'
  | 'UNSUPPORTED_HDR'
  | 'UNSUPPORTED_STREAMING_PROTOCOL'
  | 'UNSUPPORTED_SUBTITLE_FORMAT'
  | 'UNSUPPORTED_FEATURE'
  | 'NO_MSE'
  | 'ENGINE_NOT_INSTALLED'
  | 'NETWORK_CORS'
  | 'NETWORK_MIXED_CONTENT'
  | 'NETWORK_HEADERS_UNSUPPORTED'
  | 'NETWORK_HTTP_STATUS'
  | 'NETWORK_UNAUTHORIZED'
  | 'NETWORK_FORBIDDEN'
  | 'NETWORK_GONE'
  | 'NETWORK_RATE_LIMITED'
  | 'NETWORK_UNREACHABLE'
  | 'NETWORK_TIMEOUT'
  | 'NETWORK_OFFLINE'
  | 'NETWORK_TLS'
  | 'NETWORK_NO_RANGE'
  | 'STARTUP_TIMEOUT'
  | 'STALL_TIMEOUT'
  | 'SOURCE_NOT_MEDIA'
  | 'SOURCE_NOT_WEB_READY'
  | 'DRM_UNSUPPORTED_KEY_SYSTEM'
  | 'DRM_LICENSE_REQUEST_FAILED'
  | 'DRM_ROBUSTNESS'
  | 'DRM_HDCP'
  | 'DRM_KEY_EXPIRED'
  | 'MANIFEST_PARSE'
  | 'MEDIA_CORRUPT'
  | 'DECODER_INIT_FAILED'
  | 'RESOURCE_CONSTRAINED'
  | 'LIVE_BEHIND_WINDOW'
  | 'ABORTED'
  | 'UNKNOWN';

export interface PlaybackReason {
  code: PlaybackReasonCode;
  /** English, specific, names the runtime and the missing piece. */
  message: string;
  scope?: 'source' | 'video' | 'audio' | 'text' | 'drm' | 'network';
  trackId?: string;
  engine?: EngineId;
  evidence?: 'static' | 'probe' | 'engine';
  /** 'likely' when the browser hides the cause (e.g. a status-0 response is probably CORS). */
  confidence?: 'certain' | 'likely';
  params?: Record<string, string | number>;
  alternative?: EngineId;
  detail?: Record<string, unknown>;
}

export type ErrorCategory =
  | 'container' | 'codec' | 'protocol' | 'network' | 'network-blocked' | 'auth' | 'rate-limit' | 'timeout'
  | 'source-gone' | 'not-media' | 'drm' | 'manifest' | 'media' | 'resource' | 'aborted' | 'unknown';

/** What the app (or a sources plugin) should do next. 'other-source' is cross-source failover, owned by the app. */
export type Recovery = 'retry-same' | 'refresh-source' | 'other-engine' | 'other-source' | 'none';

export interface PlayerError extends PlaybackReason {
  fatal: boolean;
  category: ErrorCategory;
  recovery: Recovery;
  phase: 'preflight' | 'startup' | 'playback';
  position?: number;
  /** True when at least one frame was shown in this session. */
  everPlayed: boolean;
  sourceId?: string;
  retryAfterMs?: number;
  attempt?: number;
  native?: { code?: string | number; message?: string; domain?: string };
}

// ── Capabilities ─────────────────────────────────────────────────────────────

export type SupportLevel = 'yes' | 'no' | 'device' | 'model' | 'extension' | 'passthrough' | 'unknown';

export interface CapabilityCell {
  level: SupportLevel;
  note?: string;
  since?: string;
  until?: string;
  /** Source tag or URL for the claim. Every generated cell carries one. */
  source?: string;
  /** How the claim is known. A runtime probe answer always overrides a static cell. */
  confidence?: CapConfidence;
}

/** 'spec' = vendor docs/standards, 'probed' = measured by a runtime probe, 'device-verified' = tested on a real device. */
export type CapConfidence = 'spec' | 'probed' | 'device-verified';

/** Outcome of http:// media on a secure (https) page, per runtime policy (Q7). */
export type MixedContentOutcome = 'blocked' | 'auto-upgraded' | 'allowed';

export interface MixedContentPolicy {
  id: string;
  outcome: MixedContentOutcome;
  /** For Chromium-based runtimes: the outcome applies from this major version; below it, `below` applies. */
  minChromium?: number;
  below?: MixedContentOutcome;
  confidence: CapConfidence;
  source: string;
}

/** Generated caps table (scripts/gen-caps.ts): pure data, one per packaged target. */
export interface CapsTable {
  id: 'web' | 'tizen' | 'webos' | 'android' | 'ios';
  /** Default engine order per source kind. Kinds left out follow the runtime rules of defaultEngineOrder(). */
  engineOrder: Partial<Record<SourceKind, readonly EngineId[]>>;
  /** How the app is served on this target, and the mixed-content policy for media fetched by the element vs by MSE engines (fetch/XHR). */
  origin: {
    packaged: 'https' | 'file' | 'any';
    mixedContent: { element: MixedContentPolicy; fetch: MixedContentPolicy };
  };
  table: StaticCapabilityTable;
}

/** Deterministic mixed-content report: never guessed, always tied to a policy id and its confidence. */
export interface MixedContentReport {
  isMixedContent: boolean;
  outcome: MixedContentOutcome | 'not-applicable' | 'unknown';
  policyId?: string;
  confidence?: CapConfidence;
  /** What decided it: page secure context/protocol and the media URL scheme. */
  basis: { secureContext: boolean; pageProtocol?: string; urlProtocol: string; fetchedBy: 'element' | 'fetch' };
}

export interface CapabilitySet {
  containers: Partial<Record<ContainerId, CapabilityCell>>;
  codecs: {
    video: Partial<Record<VideoCodecId, CapabilityCell>>;
    audio: Partial<Record<AudioCodecId, CapabilityCell>>;
  };
  streaming: Partial<Record<SourceKind | 'll-hls' | 'll-dash', CapabilityCell>>;
  subtitles: { sidecar: Partial<Record<SubtitleFormat, CapabilityCell>> };
  drm: Partial<Record<KeySystem, CapabilityCell>>;
  network: {
    customHeaders: CapabilityCell;
    userAgent: CapabilityCell;
    corsApplies: CapabilityCell;
    mixedContentBlocked: CapabilityCell;
  };
}

export type StaticCapabilityTable = { [P in PlatformId]?: Partial<Record<EngineId, CapabilitySet>> };

export type ProbeApi =
  | 'canPlayType' | 'MediaSource.isTypeSupported' | 'ManagedMediaSource.isTypeSupported'
  | 'MediaCapabilities.decodingInfo' | 'requestMediaKeySystemAccess' | 'static-table';

export interface DecoderProbe {
  supported: boolean;
  smooth?: boolean;
  powerEfficient?: boolean;
  raw?: string;
  via: ProbeApi;
}

/** Answer function used by evaluate(): (api, mime with codecs) -> probe result, or undefined when not probed. */
export interface RuntimeProbe {
  platform: PlatformId;
  webEngine?: { name: 'chromium' | 'webkit' | 'gecko'; version?: string };
  web: {
    mse: boolean;
    managedMediaSource: boolean;
    eme: boolean;
    /** canPlayType('application/vnd.apple.mpegurl') raw answer. */
    nativeHls: '' | 'maybe' | 'probably';
    /** HTMLMediaElement exposes audioTracks (needed to switch audio on native HLS). */
    audioTracks?: boolean;
    /** Chromium major version, when the runtime is Chromium-based (mixed-content policy by version). */
    chromium?: number;
    secureContext: boolean;
    pageOrigin?: string;
    pageProtocol?: string;
  };
  /**
   * Answers keyed by `${api}|${mime}` (mime includes codecs="..."). Only asked types are present.
   * A probe-less capability object (canPlayStatic) has an empty map.
   */
  answers: Record<string, DecoderProbe>;
  drm: Partial<Record<KeySystem, { supported: boolean; via: ProbeApi }>>;
  probedAt: number;
}

export interface Capabilities {
  platform: PlatformId;
  static: Partial<Record<EngineId, CapabilitySet>>;
  runtime: RuntimeProbe;
  engineOrder?: Partial<Record<SourceKind, readonly EngineId[]>>;
  /** Mixed-content policy of the caps table in use (absent when the app passed no table). */
  mixedContent?: CapsTable['origin']['mixedContent'];
}

export type CanPlayVerdict = 'yes' | 'no' | 'maybe';

export type CanPlayUnknown = 'codecs' | 'container' | 'cors' | 'redirect' | 'device-cell' | 'manifest';

export type KindEvidence = 'drm' | 'kind' | 'mimeType' | 'filename' | 'url-extension' | 'sniff' | 'default';

export interface CanPlayCandidate {
  engine: EngineId;
  verdict: CanPlayVerdict;
  reasons: PlaybackReason[];
}

export interface CanPlayResult {
  verdict: CanPlayVerdict;
  engine: EngineId | null;
  kind: SourceKind;
  container?: ContainerId;
  reasons: PlaybackReason[];
  degraded: PlaybackReason[];
  candidates: CanPlayCandidate[];
  unknowns: CanPlayUnknown[];
  kindEvidence: KindEvidence;
  /** Q7: deterministic mixed-content report for the selected engine. */
  mixedContent?: MixedContentReport;
}

export interface CanPlayOptions {
  /**
   * 'manifest' parses the manifest with the selected library; 'sniff' reads the first 4 KiB. Default 'none'.
   * Both make a request, so they only run while this player has no stream (open, opening or still closing);
   * otherwise the result is the one without inspection. A load() aborts an inspection in progress.
   */
  inspect?: 'none' | 'manifest' | 'sniff';
  timeoutMs?: number;
  signal?: AbortSignalLike;
  engines?: EngineId[];
}

// ── Engine contracts ─────────────────────────────────────────────────────────

export type RequestType = 'manifest' | 'segment' | 'key' | 'license' | 'subtitle' | 'media';

export interface FilterRequest {
  url: string;
  headers: Record<string, string>;
  type: RequestType;
}

export interface RequestPatch {
  url?: string;
  headers?: Record<string, string>;
}

export type RequestFilter = (req: FilterRequest) => void | RequestPatch | Promise<void | RequestPatch>;

export interface EngineEvaluation {
  verdict: CanPlayVerdict;
  reasons: PlaybackReason[];
  degraded: PlaybackReason[];
  unknowns?: CanPlayUnknown[];
}

export interface EngineLoadOptions {
  startPosition?: number;
  headers?: Record<string, string>;
  live?: boolean;
  container?: ContainerId;
}

export interface EngineEvents {
  state: Partial<Pick<PlayerState, 'tracks' | 'selection' | 'live' | 'seekable'>>;
  error: PlayerError;
  warning: PlayerError;
}

export interface EngineInstance {
  load(url: string, opts: EngineLoadOptions): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  seek(position: number): void;
  setRate(rate: number): void;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  selectAudio(id: string): void;
  selectText(id: string | null): void;
  selectQuality(id: string | 'auto'): void;
  addSubtitle?(sub: SubtitleInput): Promise<TextTrack>;
  setSubtitleOffset?(seconds: number): void;
  getTracks(): Tracks;
  getStats(): Partial<PlaybackStats>;
  destroy(): Promise<void>;
  on<E extends keyof EngineEvents>(event: E, cb: (payload: EngineEvents[E]) => void): Unsubscribe;
}

export interface EngineContext {
  video: MediaElementLike;
  source: PlayerSource;
  options: PlayerOptions;
  requestFilter?: RequestFilter;
  /** Builds a typed PlayerError with phase/position/sourceId filled by the player. */
  makeError(code: PlaybackReasonCode, partial?: Partial<PlayerError>): PlayerError;
  signal: AbortSignalLike;
  /** The canPlay result that selected this engine (used by D4: opaque MEDIA_ERR_SRC_NOT_SUPPORTED). */
  preflight?: CanPlayResult;
}

export interface EngineAdapter {
  id: EngineId;
  kinds: SourceKind[];
  /** Synchronous feature check (MSE present, etc). Never imports the library. */
  isAvailable(): boolean;
  evaluate(source: PlayerSource, kind: SourceKind, caps: Capabilities, container?: ContainerId): EngineEvaluation;
  /** True when the engine applies async per-request patches (url + headers) for every request type. */
  supportsRequestFilter: boolean;
  create(ctx: EngineContext): Promise<EngineInstance>;
  /**
   * Optional: reads the manifest with the library this adapter already imports (canPlay inspect: 'manifest').
   * The player calls it only on a registered adapter whose `kinds` include the source kind.
   * Resolves null when the manifest could not be read in time.
   */
  inspect?(url: string, kind: SourceKind, opts: EngineInspectOptions): Promise<EngineInspectResult | null>;
}

export interface EngineInspectOptions {
  signal?: AbortSignalLike;
  timeoutMs?: number;
  headers?: Record<string, string>;
  requestFilter?: RequestFilter;
}

export interface EngineInspectResult {
  /** RFC 6381 codecs found in the manifest, comma-separated. */
  codecs?: string;
  live?: boolean;
}

export interface PlayerPlugin {
  name: string;
  apiVersion: 1;
  setup(player: Player): Unsubscribe | void;
}

// ── Player ───────────────────────────────────────────────────────────────────

export type LogLevel = 'silent' | 'error' | 'warn' | 'info' | 'debug';

export interface Logger {
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

export interface PlayerOptions {
  /** Engines this app registered. Unregistered engines are never imported. Required on web. */
  engines: EngineAdapter[];
  /**
   * Static capabilities of the packaged target (from a preset or @monktv/player-core/caps/<target>).
   * Without it the player relies on runtime probes only. Nothing imports a caps table implicitly.
   */
  caps?: CapsTable;
  /** Renderers for sidecar formats the engine cannot show (e.g. ASS via @monktv/player-subs-ass). */
  subtitleRenderers?: SubtitleRenderer[];
  plugins?: PlayerPlugin[];
  /** Forces one registered engine (canPlay/load consider only that one). Default 'auto'. */
  engine?: EngineId | 'auto';
  engineOrder?: Partial<Record<SourceKind, readonly EngineId[]>>;
  /** After a fatal UNSUPPORTED_* error, try the next candidate once. Default false. */
  engineFallback?: boolean;
  requestFilter?: RequestFilter;
  /** Default 15000. */
  startupTimeoutMs?: number;
  /** Live only. Default 10000. */
  stallTimeoutMs?: number;
  /** Default 3. */
  maxReconnects?: number;
  logger?: Logger;
  /** Default 'warn'. */
  logLevel?: LogLevel;
  autoplay?: boolean;
  /** Sets video.loop on VOD sessions (ignored on live). */
  loop?: boolean;
  muted?: boolean;
  volume?: number;
  /** BCP 47 tags in order of preference; the first audio track that matches (primary subtag) is selected on start. */
  preferredAudioLanguages?: string[];
  /** BCP 47 tags in order of preference; the first matching text track is shown on start. No match = subtitles off. */
  preferredTextLanguages?: string[];
  timeUpdateIntervalMs?: number;
  engineConfig?: Partial<{
    hlsjs: Record<string, unknown>;
    /** Called once per hls.js instance before loadSource (e.g. features/airplay's hlsjsAirplay). Returns a cleanup. */
    hlsjsSetup: (hls: unknown, video: MediaElementLike, url: string) => (() => void) | void;
    shaka: Record<string, unknown>;
    mpegts: Record<string, unknown>;
  }>;
}

export interface LoadOptions {
  startPosition?: number;
  /** Reapply the audio/text language, volume, mute and rate of the previous session. */
  keepSelection?: boolean;
  signal?: AbortSignalLike;
}

export interface Player {
  readonly id: string;
  attach(video: MediaElementLike): void;
  getState(): PlayerState;
  getStats(): PlaybackStats | null;
  canPlay(source: PlayerSource, options?: CanPlayOptions): Promise<CanPlayResult>;
  load(source: PlayerSource, opts?: LoadOptions): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  seek(position: number): Promise<void>;
  stop(): Promise<void>;
  destroy(): Promise<void>;
  setRate(rate: number): void;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  selectAudioTrack(id: string): void;
  selectTextTrack(id: string | null): void;
  selectVideoQuality(id: string | 'auto'): void;
  addSubtitle(sub: SubtitleInput): Promise<TextTrack>;
  /** Shifts sidecar cues by `seconds` (positive = later). */
  setSubtitleOffset(seconds: number): void;
  on<E extends keyof PlayerEvents>(event: E, listener: (payload: PlayerEvents[E]) => void): Unsubscribe;
  subscribe(listener: () => void): Unsubscribe;
}

/** Renders a sidecar format the engines cannot (ASS/SSA). Shipped by optional packages, never by the presets. */
export interface SubtitleRenderer {
  readonly id: string;
  readonly formats: readonly SubtitleFormat[];
  /** Feature detection only (no UA sniffing). false -> the player falls back to the engine's text path. */
  isAvailable(): boolean;
  attach(video: MediaElementLike, sub: SubtitleInput, ctx: { signal: AbortSignalLike }): Promise<{ track: TextTrack; setOffset?(seconds: number): void; destroy(): void }>;
}
