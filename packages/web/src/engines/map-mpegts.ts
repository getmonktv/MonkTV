import { networkCode, networkMessage } from './common';
import type { MappedError } from './map-hlsjs';

/** mpegts.js Events.ERROR arguments: (type: ErrorTypes, detail: ErrorDetails, info: {code, msg}). */
export function mapMpegtsError(type: string, detail: string, info: { code?: number; msg?: string } | undefined, url: string, crossOrigin: (u: string) => boolean): MappedError {
  const msg = info?.msg ?? '';
  if (type === 'NetworkError') {
    if (detail === 'HttpStatusCodeInvalid') {
      const status = info?.code ?? 0;
      const nc = networkCode(status, url, crossOrigin);
      return { code: nc.code, confidence: nc.confidence, message: `${networkMessage(nc.code, status, 'mpegts.js')} (HttpStatusCodeInvalid)`, httpStatus: status, scope: 'network' };
    }
    if (detail === 'Exception') {
      const nc = networkCode(0, url, crossOrigin);
      return { code: nc.code, confidence: nc.confidence, message: `${networkMessage(nc.code, 0, 'mpegts.js')} (Exception: ${msg})`, httpStatus: 0, scope: 'network' };
    }
    if (detail === 'ConnectingTimeout') return { code: 'NETWORK_TIMEOUT', confidence: 'certain', message: 'mpegts.js: connecting timeout', scope: 'network' };
    if (detail === 'UnrecoverableEarlyEof') return { code: 'NETWORK_UNREACHABLE', confidence: 'certain', message: 'mpegts.js: connection dropped (UnrecoverableEarlyEof)', scope: 'network' };
    return { code: 'NETWORK_UNREACHABLE', confidence: 'likely', message: `mpegts.js: network error (${detail})`, scope: 'network' };
  }
  if (type === 'MediaError') {
    if (detail === 'FormatUnsupported' || detail === 'CodecUnsupported') {
      return { code: 'UNSUPPORTED_CODEC', confidence: 'certain', message: `mpegts.js: ${detail}${msg ? ` (${msg})` : ''}; mpegts.js passes H.264/H.265/AV1 + AAC/Opus/AC-3/E-AC-3/MP3 to MSE only`, scope: 'video' };
    }
    if (detail === 'FormatError') return { code: 'SOURCE_NOT_MEDIA', confidence: 'likely', message: `mpegts.js: the response is not an MPEG-TS/FLV stream (FormatError${msg ? `: ${msg}` : ''})`, scope: 'source' };
    return { code: 'MEDIA_CORRUPT', confidence: 'likely', message: `mpegts.js: ${detail}${msg ? ` (${msg})` : ''}` };
  }
  return { code: 'UNKNOWN', confidence: 'likely', message: `mpegts.js: ${type}/${detail} ${msg}`.trim() };
}
