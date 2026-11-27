import type { PlaybackReasonCode } from '@tuo/player-core';
import { networkCode, networkMessage, parseRetryAfter } from './common';
import type { MappedError } from './map-hlsjs';

/** shaka.util.Error shape (severity 1 RECOVERABLE / 2 CRITICAL, category, code, data). */
export interface ShakaErrorLike {
  severity: number;
  category: number;
  code: number;
  data?: unknown[];
  message?: string;
}

export function mapShakaError(e: ShakaErrorLike, crossOrigin: (url: string) => boolean): MappedError & { fatal: boolean } {
  const fatal = e.severity === 2;
  const data = e.data ?? [];
  const tag = `Shaka error ${e.code}`;
  const out = (code: PlaybackReasonCode, message: string, extra: Partial<MappedError> = {}) =>
    // Object.assign, not object spread: spread is ES2018 and the ES2017 build would pull in a helper (Q9 budget).
    Object.assign({ code, confidence: 'certain' as MappedError['confidence'], message, fatal }, extra);
  switch (e.code) {
    case 1001: { // BAD_HTTP_STATUS: [uri, status, responseText, headers, requestType]
      const status = Number(data[1]) || 0;
      const nc = networkCode(status, String(data[0] ?? ''));
      const headers = (data[3] ?? {}) as Record<string, string>;
      const retryAfterMs = status === 429 ? parseRetryAfter(headers['retry-after'] ?? headers['Retry-After']) : undefined;
      const r = out(nc.code, `${networkMessage(nc.code, status, 'Shaka')} (${tag} BAD_HTTP_STATUS)`, { httpStatus: status, scope: 'network', confidence: nc.confidence });
      if (retryAfterMs !== undefined) r.retryAfterMs = retryAfterMs;
      return r;
    }
    case 1002: { // HTTP_ERROR: status 0, the browser hides the cause
      const url = String(data[0] ?? '');
      const cors = crossOrigin(url);
      const code = cors ? 'NETWORK_CORS' : 'NETWORK_UNREACHABLE';
      return out(code, `${networkMessage(code, 0, 'Shaka')} (${tag} HTTP_ERROR)`, { httpStatus: 0, scope: 'network', confidence: 'likely' });
    }
    case 1003: return out('NETWORK_TIMEOUT', `Shaka: request timed out (${tag} TIMEOUT)`, { scope: 'network' });
    case 4032: return out('UNSUPPORTED_CODEC', `Shaka: no variant is playable by this browser (${tag} CONTENT_UNSUPPORTED_BY_BROWSER)`, { scope: 'video' });
    case 6001: return out('DRM_UNSUPPORTED_KEY_SYSTEM', `Shaka: none of the configured key systems is available (${tag} REQUESTED_KEY_SYSTEM_CONFIG_UNAVAILABLE)`, { scope: 'drm' });
    case 6007: return out('DRM_LICENSE_REQUEST_FAILED', `Shaka: license request failed (${tag} LICENSE_REQUEST_FAILED)`, { scope: 'drm' });
    case 6014: return out('DRM_KEY_EXPIRED', `Shaka: key expired (${tag} EXPIRED)`, { scope: 'drm' });
    case 7000: case 7001: case 7002: return out('ABORTED', `Shaka: load interrupted (${tag})`);
    case 3016: return out('MEDIA_CORRUPT', `Shaka: the media element reported an error (${tag} VIDEO_ERROR)`, { confidence: 'likely' });
    default: break;
  }
  switch (e.category) {
    case 1: return out('NETWORK_UNREACHABLE', `Shaka: network error (${tag})`, { scope: 'network', confidence: 'likely' });
    case 4: return out('MANIFEST_PARSE', `Shaka: manifest error (${tag})`, { scope: 'source' });
    case 6: return out('DRM_LICENSE_REQUEST_FAILED', `Shaka: DRM error (${tag})`, { scope: 'drm' });
    case 3: return out('MEDIA_CORRUPT', `Shaka: media error (${tag})`, { confidence: 'likely' });
    case 2: return out('MANIFEST_PARSE', `Shaka: text parsing error (${tag})`);
    default: return out('UNKNOWN', `Shaka: ${tag}`, { confidence: 'likely' });
  }
}
