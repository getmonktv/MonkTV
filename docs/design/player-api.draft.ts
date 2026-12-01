/**
 * STATUS (27-11-2026): phase 1 is implemented in packages/player-core/src/types.ts, which is now the
 * source of truth for the web-relevant API. Changes applied there and not yet mirrored below:
 *  - PlayerSource: id, hints {filename, sizeBytes, notWebReady}, meta: SourceMeta (declaration merging), refresh(ctx).
 *  - ExternalSubtitle -> SubtitleInput ({url} | {content: string|Blob}) & {format, language, label, default, forced, encoding}.
 *  - KeySystemConfig.videoRobustness/audioRobustness: string[].
 *  - New codes: NETWORK_UNAUTHORIZED/FORBIDDEN/GONE/RATE_LIMITED/UNREACHABLE, STARTUP_TIMEOUT, STALL_TIMEOUT,
 *    SOURCE_NOT_MEDIA, SOURCE_NOT_WEB_READY. The code union is an open set (isKnownCode()).
 *  - PlaybackReason: confidence, params. PlayerError: category, recovery, phase, position, everPlayed, sourceId,
 *    retryAfterMs, attempt.
 *  - CanPlayResult: candidates, unknowns, kindEvidence. CanPlayOptions.inspect replaces inspectManifest.
 *  - PlayerOptions: engines (required on web), plugins, requestFilter, startupTimeoutMs, stallTimeoutMs,
 *    maxReconnects, logger, logLevel. Player.attach(), load(source, {startPosition, keepSelection, signal}),
 *    addSubtitle(SubtitleInput), setSubtitleOffset(). Events firstFrame, sessionEnd, reconnecting.
 *  - Engine contracts: EngineAdapter, EngineInstance, EngineContext, PlayerPlugin; PLUGIN_API_VERSION = ENGINE_API_VERSION = 1.
 * The native/Vega parts below remain a draft and are not exported by any package.
 */
/**
 * @monktv/player — common TypeScript API (types and interfaces only, no implementation).
 *
 * One Player interface on React Native (Android, Android TV, Fire OS, iOS, tvOS, Vega OS)
 * and on React Native Web / web runtimes (browsers, Tizen, webOS, VIDAA, Electron, Tauri).
 *
 * Project rule: every engine is an existing, maintained player used in its documented way.
 * There is no client-side transcoding or remuxing of our own. If no engine on a runtime can
 * play a source, canPlay() says so and why, and load() fails with a typed reason.
 */

// ─────────────────────────────────────────────────────────────────────────────
// 1. Platforms and engines
// ─────────────────────────────────────────────────────────────────────────────

export type PlatformId =
  | 'android' // phones/tablets
  | 'android-tv' // Android TV / Google TV
  | 'fire-os' // Fire TV on Fire OS 7/8 (Android based)
  | 'ios'
  | 'ipados'
  | 'tvos'
  | 'vega' // Amazon Vega OS (React Native for Vega)
  | 'web-chromium' // Chrome, Edge, Opera, Android Chrome
  | 'web-safari' // macOS Safari, iOS/iPadOS WebKit (incl. WKWebView)
  | 'web-firefox'
  | 'tizen' // Samsung Tizen web app
  | 'webos' // LG webOS web app
  | 'vidaa' // Hisense VIDAA web app
  | 'electron' // Chromium + Electron's bundled FFmpeg
  | 'tauri'; // OS webview: WKWebView (macOS), WebView2 (Windows), WebKitGTK (Linux)

/** Each id is one existing player. The package only adapts its API. */
export type EngineId =
  // native (Expo Modules API)
  | 'media3' // androidx.media3 ExoPlayer (+ official decoder extensions when bundled)
  | 'libvlc-android' // org.videolan.android:libvlc-all
  | 'avplayer' // AVFoundation AVPlayer / AVKit
  | 'vlckit' // MobileVLCKit / TVVLCKit (VLCKit 4)
  | 'mpvkit' // libmpv via MPVKit (alternative to vlckit, opt-in)
  // Vega
  | 'vega-w3c' // Vega Media Player (W3C HTMLMediaElement/MSE/EME), URL mode
  | 'vega-shaka' // Shaka Player on the Vega Media Player MSE mode
  // web
  | 'html-video' // <video src> (incl. Safari native HLS, webOS native pipeline)
  | 'hlsjs'
  | 'mpegts'
  | 'shaka'
  | 'dashjs'
  | 'tizen-avplay'; // Samsung webapis.avplay

/** Source kinds that drive engine selection (see engines.md §3). */
export type SourceKind =
  | 'hls' // .m3u8
  | 'dash' // .mpd
  | 'smooth' // .ism/Manifest
  | 'mpegts-live' // live MPEG-TS over HTTP (IPTV) or WebSocket
  | 'flv-live' // HTTP-FLV / WS-FLV
  | 'rtsp'
  | 'progressive'; // a single file: mp4, mov, mkv, webm, ts, avi, ...

// ─────────────────────────────────────────────────────────────────────────────
// 2. Source
// ─────────────────────────────────────────────────────────────────────────────

export type KeySystem = 'widevine' | 'playready' | 'fairplay' | 'clearkey';

export interface DrmConfig {
  /** One entry per key system the source is packaged for. The engine picks the one the device supports. */
  systems: Partial<Record<KeySystem, KeySystemConfig>>;
  /** Prefer this order when several are supported (default: platform order, e.g. fairplay first on Apple). */
  preferred?: KeySystem[];
  /** Multi-key/multi-session content (Media3 setMultiSession, Shaka drm.* config). */
  multiSession?: boolean;
}

export interface KeySystemConfig {
  licenseUrl: string;
  licenseHeaders?: Record<string, string>;
  /** FairPlay: application certificate URL (AVContentKeySession / Shaka serverCertificateUri). */
  certificateUrl?: string;
  /** Widevine/PlayReady robustness, e.g. 'HW_SECURE_ALL' | 'SW_SECURE_CRYPTO'. */
  videoRobustness?: string;
  audioRobustness?: string;
  /** ClearKey only: kid(hex) -> key(hex). */
  clearKeys?: Record<string, string>;
  /** Offline / persistent license (Media3 OfflineLicenseHelper, AVContentKeySession persistable keys). */
  persistentLicense?: boolean;
}

export type SubtitleFormat = 'vtt' | 'srt' | 'ttml' | 'ass' | 'ssa';

export interface ExternalSubtitle {
  url: string;
  format: SubtitleFormat;
  language?: string; // BCP-47
  label?: string;
  default?: boolean;
  forced?: boolean;
}

export interface PlayerSource {
  url: string;
  /** Request headers for media, manifest and segment requests. Not every engine can send them (see Capabilities.network). */
  headers?: Record<string, string>;
  /** Separate from headers because browsers never allow it (NETWORK_HEADERS_UNSUPPORTED). */
  userAgent?: string;
  /** MIME hint, e.g. 'application/x-mpegURL', 'video/mp4', 'video/x-matroska'. Overrides extension sniffing. */
  mimeType?: string;
  /** RFC 6381 codecs if known ('avc1.640028,ec-3'). Lets canPlay() answer 'yes'/'no' instead of 'maybe'. */
  codecs?: string;
  /** Explicit kind. Default: derived from mimeType, then URL extension. */
  kind?: SourceKind;
  /** Live stream. Default: detected from the manifest (HLS without ENDLIST, DASH type=dynamic). */
  live?: boolean;
  /** Low-latency live (LL-HLS, LL-DASH). Only engines that support it honour it. */
  lowLatency?: boolean;
  drm?: DrmConfig;
  subtitles?: ExternalSubtitle[];
  /** Start position in seconds (VOD) or offset from live edge (negative, live). */
  startPosition?: number;
  /** Shown by the OS (Now Playing, lock screen, media session). */
  metadata?: { title?: string; artist?: string; artworkUrl?: string };
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Tracks
// ─────────────────────────────────────────────────────────────────────────────

export type HdrFormat = 'sdr' | 'hdr10' | 'hdr10plus' | 'hlg' | 'dolby-vision';

/** Present only when the engine reports a track it cannot decode; the track stays listed but is not selectable. */
export interface TrackSupport {
  supported: boolean;
  reason?: PlaybackReasonCode;
}

export interface VideoQuality extends TrackSupport {
  id: string;
  width?: number;
  height?: number;
  bitrate?: number; // bits/s
  frameRate?: number;
  codec?: string; // RFC 6381 when known
  hdr?: HdrFormat;
}

export interface AudioTrack extends TrackSupport {
  id: string;
  language?: string;
  label?: string;
  codec?: string; // 'mp4a.40.2', 'ac-3', 'ec-3', 'dtsc', 'mlpa', 'opus' ...
  channels?: number;
  /** Atmos (E-AC-3 JOC / TrueHD Atmos) when the engine reports it. */
  spatial?: boolean;
  role?: 'main' | 'commentary' | 'description' | 'dub' | 'alternate';
  default?: boolean;
  /** True when the engine sends this track as a bitstream to HDMI/S/PDIF instead of decoding it. */
  passthrough?: boolean;
}

export interface TextTrack extends TrackSupport {
  id: string;
  language?: string;
  label?: string;
  format?: SubtitleFormat | 'cea608' | 'cea708' | 'pgs' | 'dvbsub' | 'vobsub' | 'webvtt-hls' | 'tx3g';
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
  /** 'auto' = engine ABR. */
  video: string | 'auto';
  audio: string | null;
  /** null = subtitles off. */
  text: string | null;
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. State, events, stats
// ─────────────────────────────────────────────────────────────────────────────

export type PlayerStatus =
  | 'idle' // nothing loaded, or after stop()
  | 'loading' // load() in progress (manifest, DRM, first segments)
  | 'ready' // loaded, not playing
  | 'playing'
  | 'paused'
  | 'buffering' // wants to play, waiting for data
  | 'ended'
  | 'error'
  | 'destroyed';

export interface TimeRange {
  start: number;
  end: number;
}

export interface PlayerState {
  status: PlayerStatus;
  engine: EngineId | null;
  source: PlayerSource | null;
  currentTime: number; // seconds
  /** Infinity for live without DVR window, NaN before metadata. */
  duration: number;
  buffered: TimeRange[];
  /** Live: DVR window. VOD: [0, duration]. */
  seekable: TimeRange[];
  live: boolean;
  /** Live: seconds behind the live edge, when known. */
  liveLatency?: number;
  rate: number;
  volume: number; // 0..1
  muted: boolean;
  tracks: Tracks;
  selection: TrackSelection;
  videoSize?: { width: number; height: number };
  error: PlayerError | null;
}

export interface PlaybackStats {
  engine: EngineId;
  /** Android: MediaCodec decoder name (e.g. 'c2.android.hevc.decoder'); web: n/a. */
  videoDecoder?: string;
  audioDecoder?: string;
  hwDecoding?: boolean;
  currentBitrate?: number; // selected variant, bits/s
  bandwidthEstimate?: number; // ABR estimate, bits/s
  bufferAhead: number; // seconds
  droppedFrames?: number;
  decodedFrames?: number;
  startupTimeMs?: number; // load() -> first frame
  rebufferCount: number;
  rebufferTimeMs: number;
  liveLatency?: number;
}

export interface PlayerEvents {
  statusChange: { status: PlayerStatus; previous: PlayerStatus };
  /** Throttled (default 250 ms). */
  timeUpdate: { currentTime: number; duration: number };
  bufferedChange: { buffered: TimeRange[] };
  tracksChange: Tracks;
  selectionChange: TrackSelection;
  qualityChange: { video: VideoQuality; auto: boolean };
  rateChange: { rate: number };
  volumeChange: { volume: number; muted: boolean };
  seeking: { target: number };
  seeked: { currentTime: number };
  ended: Record<string, never>;
  /** Non-fatal: the engine recovered or continues (e.g. one segment 404, one track unsupported). */
  warning: PlayerError;
  /** Fatal: status becomes 'error'. */
  error: PlayerError;
  /** Emitted every statsInterval ms while loaded. */
  stats: PlaybackStats;
  /** Text cues for engines that hand cues to JS instead of rendering them (rendered by <Player> overlay). */
  cues: { trackId: string; cues: Array<{ start: number; end: number; text: string }> };
}

export type Unsubscribe = () => void;

// ─────────────────────────────────────────────────────────────────────────────
// 5. Errors and reason codes (shared by canPlay() and runtime errors)
// ─────────────────────────────────────────────────────────────────────────────

export type PlaybackReasonCode =
  // format
  | 'UNSUPPORTED_CONTAINER' // no engine here parses the container (e.g. MKV in Safari, AVI on AVPlayer)
  | 'UNSUPPORTED_CODEC' // container OK, a required track codec has no decoder (e.g. AC-3 in Firefox)
  | 'UNSUPPORTED_CODEC_PROFILE' // codec known, profile/level/bit depth not (H.264 Hi10P, HEVC Main10 on 8-bit HW)
  | 'UNSUPPORTED_RESOLUTION' // above decoder max, or above the MSE cap (Tizen MSE: FHD only)
  | 'UNSUPPORTED_HDR' // HDR format the display/decoder cannot render
  | 'UNSUPPORTED_STREAMING_PROTOCOL' // e.g. DASH on AVPlayer, RTSP on web
  | 'UNSUPPORTED_SUBTITLE_FORMAT' // e.g. SRT sidecar on an engine that only takes WebVTT
  | 'UNSUPPORTED_FEATURE' // rate, PiP, low latency, etc. not offered by the engine
  | 'NO_MSE' // MSE/MMS missing and the source needs an MSE player
  | 'ENGINE_NOT_INSTALLED' // e.g. vlckit not linked into this build, Media3 FFmpeg extension not bundled
  // network
  | 'NETWORK_CORS' // cross-origin request blocked: server lacks Access-Control-Allow-Origin
  | 'NETWORK_MIXED_CONTENT' // http:// media on an https:// page
  | 'NETWORK_HEADERS_UNSUPPORTED' // engine cannot send custom headers / User-Agent (e.g. <video src>)
  | 'NETWORK_HTTP_STATUS' // 4xx/5xx (detail.httpStatus)
  | 'NETWORK_TIMEOUT'
  | 'NETWORK_OFFLINE'
  | 'NETWORK_TLS' // certificate / cleartext policy (Android cleartext, iOS ATS)
  | 'NETWORK_NO_RANGE' // server ignores Range, engine needs it for seeking
  // DRM
  | 'DRM_UNSUPPORTED_KEY_SYSTEM'
  | 'DRM_LICENSE_REQUEST_FAILED'
  | 'DRM_ROBUSTNESS' // required security level not available (L3 device, SL2000 only)
  | 'DRM_HDCP' // output protection not satisfied
  | 'DRM_KEY_EXPIRED'
  // media / runtime
  | 'MANIFEST_PARSE'
  | 'MEDIA_CORRUPT' // demux/decode error on data the engine claims to support
  | 'DECODER_INIT_FAILED' // decoder exists but failed or is busy (e.g. second HW decoder on a TV)
  | 'RESOURCE_CONSTRAINED' // out of memory / decoder slots
  | 'LIVE_BEHIND_WINDOW' // fell outside the live DVR window
  | 'ABORTED' // superseded by another load() / stop()
  | 'UNKNOWN';

export interface PlaybackReason {
  code: PlaybackReasonCode;
  /** Human-readable, in English, specific: "Firefox has no AC-3 decoder (track 2: ac-3, 6ch)". */
  message: string;
  /** Which part of the source it concerns. */
  scope?: 'source' | 'video' | 'audio' | 'text' | 'drm' | 'network';
  trackId?: string;
  /** Engine that produced the verdict or error. */
  engine?: EngineId;
  /** 'static' = capability table, 'probe' = runtime API answer, 'engine' = error raised by the player. */
  evidence?: 'static' | 'probe' | 'engine';
  /** Whether another engine available on this platform could play it (informational, not automatic). */
  alternative?: EngineId;
  detail?: Record<string, unknown>;
}

export interface PlayerError extends PlaybackReason {
  fatal: boolean;
  /**
   * The engine's own error, unmodified, for logging:
   * Media3 PlaybackException.errorCode name, AVPlayerItem.error domain/code, MediaError.code,
   * hls.js ErrorDetails, Shaka error code, mpegts.js ErrorTypes/ErrorDetails, AVPlay onerror string.
   */
  native?: { code?: string | number; message?: string; domain?: string };
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. Capabilities: static table + runtime probe + canPlay preflight
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Static support level for one capability item on one (platform, engine).
 * - 'yes' / 'no': documented by the vendor or library.
 * - 'device': depends on device hardware; the runtime probe decides (MediaCodecList, isTypeSupported).
 * - 'model': depends on model year / OS version (Tizen, webOS); `since` / `until` narrow it.
 * - 'extension': needs an optional official extension in the build (e.g. Media3 decoder_ffmpeg).
 * - 'passthrough': not decoded, only sent as bitstream to an external AVR/TV.
 * - 'unknown': no primary source; test on device.
 */
export type SupportLevel = 'yes' | 'no' | 'device' | 'model' | 'extension' | 'passthrough' | 'unknown';

export interface CapabilityCell {
  level: SupportLevel;
  note?: string;
  /** e.g. 'tizen 2020', 'webOS 24', 'iOS 17.1', 'Media3 1.4'. */
  since?: string;
  until?: string;
  /** Source tag or URL for the claim. */
  source?: string;
}

export type ContainerId =
  | 'mp4' | 'fmp4' | 'mov' | 'mkv' | 'webm' | 'mpegts' | 'm2ts' | 'avi' | 'asf' | 'flv' | 'ogg' | 'mp3' | 'aac-adts' | 'flac' | 'wav';
export type VideoCodecId =
  | 'h264' | 'h264-hi10p' | 'hevc' | 'hevc-main10' | 'vp8' | 'vp9' | 'vp9-profile2' | 'av1' | 'mpeg2' | 'mpeg4-asp' | 'vc1' | 'wmv3' | 'dolby-vision';
export type AudioCodecId =
  | 'aac' | 'he-aac' | 'mp3' | 'opus' | 'vorbis' | 'flac' | 'alac' | 'pcm' | 'ac3' | 'eac3' | 'eac3-joc' | 'ac4' | 'dts' | 'dts-hd' | 'truehd' | 'mpeg-h' | 'wma';

export interface CapabilitySet {
  containers: Partial<Record<ContainerId, CapabilityCell>>;
  codecs: {
    video: Partial<Record<VideoCodecId, CapabilityCell>>;
    audio: Partial<Record<AudioCodecId, CapabilityCell>>;
  };
  streaming: Partial<Record<SourceKind | 'll-hls' | 'll-dash' | 'abr-manual' | 'dvr-window', CapabilityCell>>;
  hdr: Partial<Record<Exclude<HdrFormat, 'sdr'>, CapabilityCell>>;
  audioOutput: {
    multichannelPcm?: CapabilityCell;
    passthrough?: Partial<Record<'ac3' | 'eac3' | 'eac3-joc' | 'dts' | 'dts-hd' | 'truehd', CapabilityCell>>;
    spatialAudio?: CapabilityCell; // Atmos rendering / Apple spatial audio
  };
  subtitles: {
    embedded: Partial<Record<NonNullable<TextTrack['format']>, CapabilityCell>>;
    sidecar: Partial<Record<SubtitleFormat, CapabilityCell>>;
    styling?: CapabilityCell; // ASS styling/positioning honoured
  };
  drm: Partial<Record<KeySystem, CapabilityCell & { securityLevels?: string[] }>>;
  network: {
    customHeaders: CapabilityCell;
    userAgent: CapabilityCell;
    cookies?: CapabilityCell;
    corsApplies: CapabilityCell; // 'yes' on web MSE engines
    mixedContentBlocked: CapabilityCell;
    cleartextHttp: CapabilityCell; // Android usesCleartextTraffic, iOS ATS
    rangeRequired?: CapabilityCell;
  };
  playbackFeatures: {
    rateRange?: CapabilityCell & { min?: number; max?: number };
    pictureInPicture?: CapabilityCell;
    backgroundAudio?: CapabilityCell;
    airplay?: CapabilityCell;
    cast?: CapabilityCell;
    trickPlayThumbnails?: CapabilityCell;
    frameAccurateSeek?: CapabilityCell;
    audioTrackSwitch?: CapabilityCell;
    lowLatencyLive?: CapabilityCell;
    maxDecoderInstances?: CapabilityCell & { count?: number };
  };
}

/** Shipped with the package; generated from the capability matrix doc. */
export type StaticCapabilityTable = {
  [P in PlatformId]?: Partial<Record<EngineId, CapabilitySet>>;
};

/** One codec answer from a runtime API. */
export interface DecoderProbe {
  supported: boolean;
  hardware?: boolean; // MediaCodecInfo.isHardwareAccelerated, MediaCapabilities.powerEfficient
  smooth?: boolean; // MediaCapabilities.smooth
  maxWidth?: number;
  maxHeight?: number;
  maxFrameRate?: number;
  profiles?: string[];
  /** Raw answer, e.g. canPlayType() -> 'probably' | 'maybe' | ''. */
  raw?: string;
  via: ProbeApi;
}

export type ProbeApi =
  | 'MediaCodecList' // Android
  | 'AudioCapabilities' // Android passthrough encodings (Media3 AudioCapabilities)
  | 'MediaDrm' // Android DRM security level
  | 'AVURLAsset.isPlayableExtendedMIMEType' // Apple
  | 'VTIsHardwareDecodeSupported' // Apple
  | 'AVPlayer.availableHDRModes' // Apple display HDR
  | 'canPlayType'
  | 'MediaSource.isTypeSupported'
  | 'ManagedMediaSource.isTypeSupported'
  | 'MediaCapabilities.decodingInfo'
  | 'requestMediaKeySystemAccess'
  | 'webapis.avinfo' // Tizen HDR/Dolby info
  | 'webapis.productinfo' // Tizen model/year
  | 'tizen.systeminfo'
  | 'webOS.deviceInfo' // webOSTV.js
  | 'vega-w3c' // Vega Media Player isTypeSupported / EME
  | 'libvlc' // VLC module list (static per build)
  | 'static-table';

/** What this device actually supports. Produced once by probeCapabilities(), cached per session. */
export interface RuntimeProbe {
  platform: PlatformId;
  osVersion?: string;
  model?: string; // e.g. 'Tizen 7.0 / 2023', 'AFTKRT', 'Apple TV 4K (3rd gen)'
  /** Chromium/WebKit version for web runtimes. */
  webEngine?: { name: 'chromium' | 'webkit' | 'gecko'; version?: string };
  enginesAvailable: EngineId[];
  web?: {
    mse: boolean;
    managedMediaSource: boolean;
    eme: boolean;
    nativeHls: boolean; // canPlayType('application/vnd.apple.mpegurl')
    secureContext: boolean;
    pageOrigin?: string;
  };
  /** Keys: RFC 6381 strings or VideoCodecId/AudioCodecId. Only codecs actually asked are present. */
  video: Record<string, DecoderProbe>;
  audio: Record<string, DecoderProbe>;
  passthrough: Partial<Record<'ac3' | 'eac3' | 'eac3-joc' | 'dts' | 'dts-hd' | 'truehd', boolean>>;
  maxAudioChannels?: number;
  display: { hdr: HdrFormat[]; maxWidth?: number; maxHeight?: number };
  drm: Partial<Record<KeySystem, { supported: boolean; securityLevel?: string; hdcp?: string; via: ProbeApi }>>;
  probedAt: number;
}

/** Merged view: static table narrowed by the runtime probe. */
export interface Capabilities {
  platform: PlatformId;
  static: Partial<Record<EngineId, CapabilitySet>>;
  runtime: RuntimeProbe;
  /** Engine order used by selection for each source kind on this device. */
  engineOrder: Record<SourceKind, EngineId[]>;
}

export type CanPlayVerdict = 'yes' | 'no' | 'maybe';

export interface CanPlayResult {
  verdict: CanPlayVerdict;
  /** Engine load() would use. null when verdict is 'no'. */
  engine: EngineId | null;
  kind: SourceKind;
  /**
   * Every reason that lowers the verdict, most severe first.
   * 'no' has at least one blocking reason. 'maybe' explains what is unknown
   * (codecs not declared, device-dependent cell, manifest not inspected).
   */
  reasons: PlaybackReason[];
  /** Tracks that will be missing or degraded but do not block (e.g. DTS audio track 2, other tracks fine). */
  degraded: PlaybackReason[];
}

export interface CanPlayOptions {
  /** Fetch and parse the manifest (HLS CODECS, DASH @codecs) through the selected library's parser. Default false. */
  inspectManifest?: boolean;
  /** Only consider these engines. */
  engines?: EngineId[];
  signal?: AbortSignal;
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. Player
// ─────────────────────────────────────────────────────────────────────────────

export interface PlayerOptions {
  /** 'auto' (default) = selection rule in engines.md §3. */
  engine?: EngineId | 'auto';
  /** Per-kind override of the engine order, e.g. { hls: ['hlsjs', 'html-video'] }. */
  engineOrder?: Partial<Record<SourceKind, EngineId[]>>;
  /**
   * After a fatal UNSUPPORTED_* error, load the same source once with the next engine
   * in engineOrder that canPlay() rates 'yes'/'maybe'. Off by default; never chains more than once.
   */
  engineFallback?: boolean;
  autoplay?: boolean;
  loop?: boolean;
  muted?: boolean;
  volume?: number;
  /** Preferred languages for initial track choice (BCP-47). */
  preferredAudioLanguages?: string[];
  preferredTextLanguages?: string[];
  /** Cap ABR (e.g. 1080 on a 1080p TV panel). */
  maxVideoHeight?: number;
  /** Buffer goals passed to the engine's own config (Media3 LoadControl, hls.js maxBufferLength, Shaka streaming.bufferingGoal). */
  buffer?: { minSeconds?: number; maxSeconds?: number; backSeconds?: number };
  timeUpdateIntervalMs?: number; // default 250
  statsIntervalMs?: number; // default 1000, 0 = off
  /** Show OS media controls / Now Playing (MediaSession, MPNowPlayingInfoCenter, Media3 MediaSession). */
  systemControls?: boolean;
  /** Raw engine config, merged last. Typed escape hatch for documented options only. */
  engineConfig?: Partial<{
    hlsjs: Record<string, unknown>; // Hls config
    shaka: Record<string, unknown>; // player.configure()
    mpegts: Record<string, unknown>;
    dashjs: Record<string, unknown>;
    media3: Record<string, unknown>; // mapped to builder options in the native module
    libvlc: string[]; // libVLC media options, e.g. ':network-caching=1500'
    avplayer: Record<string, unknown>;
    avplay: Record<string, string>; // setStreamingProperty pairs
  }>;
}

export interface SeekOptions {
  /** 'exact' (default) or 'keyframe' (faster, Media3 SeekParameters.CLOSEST_SYNC, AVPlayer tolerance). */
  mode?: 'exact' | 'keyframe';
}

export interface Player {
  readonly id: string;
  /** Snapshot; stable object identity until the next change (works with useSyncExternalStore). */
  getState(): PlayerState;
  getStats(): PlaybackStats | null;
  getCapabilities(): Promise<Capabilities>;
  canPlay(source: PlayerSource, options?: CanPlayOptions): Promise<CanPlayResult>;

  /** Runs canPlay() first. Rejects with PlayerError (and emits 'error') when the verdict is 'no'. */
  load(source: PlayerSource): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  seek(position: number, options?: SeekOptions): Promise<void>;
  /** Live only. */
  seekToLiveEdge(): Promise<void>;
  /** Unloads the source, keeps the instance. Status -> 'idle'. */
  stop(): Promise<void>;
  /** Releases the engine and decoders. The instance is unusable afterwards. */
  destroy(): Promise<void>;

  setRate(rate: number): void;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;

  selectAudioTrack(id: string): void;
  /** null turns subtitles off. */
  selectTextTrack(id: string | null): void;
  /** 'auto' re-enables ABR. */
  selectVideoQuality(id: string | 'auto'): void;
  /** Adds a sidecar subtitle after load. Rejects with UNSUPPORTED_SUBTITLE_FORMAT where the engine cannot take it. */
  addSubtitle(subtitle: ExternalSubtitle): Promise<TextTrack>;

  on<E extends keyof PlayerEvents>(event: E, listener: (payload: PlayerEvents[E]) => void): Unsubscribe;
  /** For useSyncExternalStore. */
  subscribe(listener: () => void): Unsubscribe;
}

/** Package entry points. */
export interface PlayerModule {
  createPlayer(options?: PlayerOptions): Player;
  /** Static table for any platform (no device access). */
  getStaticCapabilities(platform?: PlatformId): StaticCapabilityTable[PlatformId];
  /** Probes this device; cached. */
  probeCapabilities(options?: { codecs?: string[]; force?: boolean }): Promise<Capabilities>;
  /** Preflight without creating a player. */
  canPlay(source: PlayerSource, options?: CanPlayOptions): Promise<CanPlayResult>;
  /** Pure function used by canPlay/load; exported for tests. */
  classifySource(source: PlayerSource): SourceKind;
}

// ─────────────────────────────────────────────────────────────────────────────
// 8. React surface (identical on React Native and React Native Web)
// ─────────────────────────────────────────────────────────────────────────────

export type ResizeMode = 'contain' | 'cover' | 'stretch';

export interface UsePlayerOptions extends PlayerOptions {
  /** Called once after creation, e.g. to load or attach listeners. */
  setup?: (player: Player) => void;
}

/**
 * const player = usePlayer(source, options)
 * Creates one Player per component, loads `source` when it changes (by url + drm + headers),
 * destroys on unmount.
 */
export type UsePlayer = (source: PlayerSource | null, options?: UsePlayerOptions) => Player;

/** const state = usePlayerState(player) — re-renders on state change. Selector form avoids extra renders. */
export type UsePlayerState = <T = PlayerState>(player: Player, selector?: (state: PlayerState) => T) => T;

export interface PlayerViewProps {
  player: Player;
  /** RN: ViewStyle; web: CSSProperties via react-native-web. */
  style?: unknown;
  resizeMode?: ResizeMode;
  /** Render text cues for engines that emit 'cues' instead of drawing subtitles themselves. Default true. */
  showSubtitles?: boolean;
  /** Native controls of the engine (AVPlayerViewController, Media3 PlayerView controller, <video controls>). Default false. */
  nativeControls?: boolean;
  /** tvOS/Android TV focus. */
  focusable?: boolean;
  allowsPictureInPicture?: boolean;
  /** Android: SurfaceView (default, required for secure DRM output and HDR) or TextureView. */
  surfaceType?: 'surface' | 'texture';
  testID?: string;
}
