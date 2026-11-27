import type { PlaybackReasonCode } from '@tuo/player-core';
import { networkCode, networkMessage, parseRetryAfter } from './common';

/** Subset of hls.js ErrorData we read (hls.js 1.7.4 docs/API.md "Errors"). */
export interface HlsErrorLike {
  type?: string;
  details: string;
  fatal: boolean;
  response?: { code: number; text?: string };
  url?: string;
  context?: { url?: string };
  frag?: { url?: string };
  networkDetails?: { getResponseHeader?: (n: string) => string | null } | null;
  reason?: string;
  error?: { message?: string };
}

export interface MappedError {
  code: PlaybackReasonCode;
  confidence: 'certain' | 'likely';
  message: string;
  httpStatus?: number;
  retryAfterMs?: number;
  scope?: 'network' | 'source' | 'audio' | 'video' | 'drm';
}

const LOAD_ERRORS = ['manifestLoadError', 'levelLoadError', 'fragLoadError', 'audioTrackLoadError', 'subtitleTrackLoadError', 'keyLoadError'];

export function mapHlsError(data: HlsErrorLike, crossOrigin: (url: string) => boolean): MappedError {
  const d = data.details;
  const url = data.url ?? data.context?.url ?? data.frag?.url ?? '';
  if (LOAD_ERRORS.indexOf(d) >= 0) {
    const status = data.response?.code ?? 0;
    const nc = status === 0
      ? { code: (crossOrigin(url) ? 'NETWORK_CORS' : 'NETWORK_UNREACHABLE') as PlaybackReasonCode, confidence: 'likely' as const }
      : networkCode(status, url);
    let retryAfterMs: number | undefined;
    if (status === 429) {
      try { retryAfterMs = parseRetryAfter(data.networkDetails?.getResponseHeader?.('Retry-After')); } catch { /* header not exposed by CORS */ }
    }
    return { code: nc.code, confidence: nc.confidence, message: `${networkMessage(nc.code, status, 'hls.js')} (${d})`, httpStatus: status, retryAfterMs, scope: 'network' };
  }
  if (/TimeOut$/i.test(d)) return { code: 'NETWORK_TIMEOUT', confidence: 'certain', message: `hls.js: ${d}`, scope: 'network' };
  if (d === 'bufferAddCodecError' || d === 'manifestIncompatibleCodecsError' || d === 'bufferIncompatibleCodecsError') {
    return { code: 'UNSUPPORTED_CODEC', confidence: 'certain', message: `hls.js: the browser's MediaSource rejected the stream codecs (${d})`, scope: 'video' };
  }
  if (d === 'manifestParsingError' || d === 'levelParsingError' || d === 'levelEmptyError') {
    return { code: 'MANIFEST_PARSE', confidence: 'certain', message: `hls.js: playlist could not be parsed (${d}${data.reason ? `: ${data.reason}` : ''})`, scope: 'source' };
  }
  if (d === 'keySystemNoAccess' || d === 'keySystemNoKeys' || d === 'keySystemNoConfiguredLicense') {
    return { code: 'DRM_UNSUPPORTED_KEY_SYSTEM', confidence: 'certain', message: `hls.js: ${d}`, scope: 'drm' };
  }
  if (d === 'keySystemLicenseRequestFailed') return { code: 'DRM_LICENSE_REQUEST_FAILED', confidence: 'certain', message: `hls.js: ${d}`, scope: 'drm' };
  if (d === 'internalAbort') return { code: 'ABORTED', confidence: 'certain', message: 'hls.js: request aborted' };
  if (data.type === 'mediaError') return { code: 'MEDIA_CORRUPT', confidence: 'likely', message: `hls.js: media error (${d})` };
  if (data.type === 'networkError') return { code: 'NETWORK_UNREACHABLE', confidence: 'likely', message: `hls.js: network error (${d})`, scope: 'network' };
  return { code: 'UNKNOWN', confidence: 'likely', message: `hls.js: ${d}${data.error?.message ? ` (${data.error.message})` : ''}` };
}
