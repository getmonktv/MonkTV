import type { ErrorCategory, PlaybackReasonCode, PlayerError, Recovery } from './types';

export interface ErrorRule {
  category: ErrorCategory;
  recovery: Recovery;
  defaultConfidence: 'certain' | 'likely';
}

const r = (category: ErrorCategory, recovery: Recovery, defaultConfidence: 'certain' | 'likely' = 'certain'): ErrorRule =>
  ({ category, recovery, defaultConfidence });

/** Every known code. Recovery here is the static default; resolveRecovery() refines it with runtime context. */
export const ERROR_TABLE: Readonly<Record<PlaybackReasonCode, ErrorRule>> = {
  UNSUPPORTED_CONTAINER: r('container', 'other-engine'),
  UNSUPPORTED_CODEC: r('codec', 'other-engine'),
  UNSUPPORTED_CODEC_PROFILE: r('codec', 'other-engine'),
  UNSUPPORTED_RESOLUTION: r('codec', 'other-engine'),
  UNSUPPORTED_HDR: r('codec', 'other-engine'),
  UNSUPPORTED_STREAMING_PROTOCOL: r('protocol', 'other-engine'),
  UNSUPPORTED_SUBTITLE_FORMAT: r('protocol', 'none'),
  UNSUPPORTED_FEATURE: r('protocol', 'none'),
  NO_MSE: r('protocol', 'other-engine'),
  ENGINE_NOT_INSTALLED: r('protocol', 'other-engine'),
  NETWORK_CORS: r('network-blocked', 'other-source', 'likely'),
  NETWORK_MIXED_CONTENT: r('network-blocked', 'other-source'),
  NETWORK_HEADERS_UNSUPPORTED: r('protocol', 'other-engine'),
  NETWORK_HTTP_STATUS: r('network', 'other-source'),
  NETWORK_UNAUTHORIZED: r('auth', 'refresh-source'),
  NETWORK_FORBIDDEN: r('auth', 'refresh-source'),
  NETWORK_GONE: r('source-gone', 'refresh-source'),
  NETWORK_RATE_LIMITED: r('rate-limit', 'retry-same'),
  NETWORK_UNREACHABLE: r('network', 'retry-same', 'likely'),
  NETWORK_TIMEOUT: r('timeout', 'other-source'),
  NETWORK_OFFLINE: r('network', 'retry-same'),
  NETWORK_TLS: r('network-blocked', 'other-source'),
  NETWORK_NO_RANGE: r('protocol', 'other-engine'),
  STARTUP_TIMEOUT: r('timeout', 'other-source'),
  STALL_TIMEOUT: r('timeout', 'other-source'),
  SOURCE_NOT_MEDIA: r('not-media', 'other-source'),
  SOURCE_NOT_WEB_READY: r('container', 'other-source', 'likely'),
  DRM_UNSUPPORTED_KEY_SYSTEM: r('drm', 'none'),
  DRM_LICENSE_REQUEST_FAILED: r('drm', 'retry-same'),
  DRM_ROBUSTNESS: r('drm', 'none'),
  DRM_HDCP: r('drm', 'none'),
  DRM_KEY_EXPIRED: r('drm', 'none'),
  MANIFEST_PARSE: r('manifest', 'other-source'),
  MEDIA_CORRUPT: r('media', 'other-engine'),
  DECODER_INIT_FAILED: r('resource', 'retry-same'),
  RESOURCE_CONSTRAINED: r('resource', 'retry-same'),
  LIVE_BEHIND_WINDOW: r('timeout', 'retry-same'),
  ABORTED: r('aborted', 'none'),
  UNKNOWN: r('unknown', 'other-source', 'likely'),
};

export function isKnownCode(code: string): code is PlaybackReasonCode {
  return Object.prototype.hasOwnProperty.call(ERROR_TABLE, code);
}

export function categoryOf(code: string): ErrorCategory {
  return isKnownCode(code) ? ERROR_TABLE[code].category : 'unknown';
}

export function defaultRecovery(code: string): Recovery {
  return isKnownCode(code) ? ERROR_TABLE[code].recovery : 'other-source';
}

export interface RecoveryContext {
  phase?: PlayerError['phase'];
  live?: boolean;
  httpStatus?: number;
  /** Another registered engine rated yes/maybe for this source. */
  hasOtherEngine?: boolean;
  /** source.refresh exists and has not been used for this error yet. */
  canRefresh?: boolean;
}

/** Runtime refinement of the static recovery (spec 1.6). */
export function resolveRecovery(code: string, ctx: RecoveryContext = {}): Recovery {
  const cat = categoryOf(code);
  if (cat === 'container' || cat === 'codec' || code === 'UNSUPPORTED_STREAMING_PROTOCOL' || code === 'NETWORK_HEADERS_UNSUPPORTED' || code === 'MEDIA_CORRUPT' || code === 'NO_MSE' || code === 'ENGINE_NOT_INSTALLED' || code === 'NETWORK_NO_RANGE') {
    if (code === 'SOURCE_NOT_WEB_READY') return 'other-source';
    return ctx.hasOtherEngine === false ? 'other-source' : 'other-engine';
  }
  if (cat === 'timeout') return ctx.live && ctx.phase === 'playback' ? 'retry-same' : 'other-source';
  if (code === 'NETWORK_HTTP_STATUS') {
    return ctx.httpStatus !== undefined && ctx.httpStatus >= 500 ? 'retry-same' : 'other-source';
  }
  if (code === 'NETWORK_GONE' || code === 'NETWORK_UNAUTHORIZED' || code === 'NETWORK_FORBIDDEN') {
    return ctx.canRefresh === false ? 'other-source' : 'refresh-source';
  }
  return defaultRecovery(code);
}

/** Maps an HTTP status to a code. */
export function codeForHttpStatus(status: number): PlaybackReasonCode {
  if (status === 401) return 'NETWORK_UNAUTHORIZED';
  if (status === 403) return 'NETWORK_FORBIDDEN';
  if (status === 404 || status === 410) return 'NETWORK_GONE';
  if (status === 429) return 'NETWORK_RATE_LIMITED';
  return 'NETWORK_HTTP_STATUS';
}

export function makeError(code: PlaybackReasonCode, partial: Partial<PlayerError> = {}): PlayerError {
  const rule = isKnownCode(code) ? ERROR_TABLE[code] : ERROR_TABLE.UNKNOWN;
  return {
    code,
    message: partial.message ?? code,
    fatal: partial.fatal ?? true,
    category: partial.category ?? rule.category,
    recovery: partial.recovery ?? rule.recovery,
    phase: partial.phase ?? 'startup',
    everPlayed: partial.everPlayed ?? false,
    confidence: partial.confidence ?? rule.defaultConfidence,
    ...partial,
  } as PlayerError;
}

/** Normalises anything thrown into a PlayerError (already-typed errors pass through). */
export function classifyError(err: unknown, partial: Partial<PlayerError> = {}): PlayerError {
  if (err && typeof err === 'object' && 'code' in err && 'category' in err && 'recovery' in err) {
    return { ...(err as PlayerError), ...partial };
  }
  if (err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError') {
    return makeError('ABORTED', { message: 'Load aborted', ...partial });
  }
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : 'Unknown error';
  return makeError('UNKNOWN', { message, confidence: 'likely', native: { message }, ...partial });
}
