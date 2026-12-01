import { codeForHttpStatus } from '@monktv/player-core';
import type { PlayerError } from '@monktv/player-core';
import type { NativeError } from './map-media3';

/** libmpv's mpv_error values that say what is wrong with a file (client.h). */
const NOTHING_TO_PLAY = -16, UNKNOWN_FORMAT = -17, UNSUPPORTED = -18;

/** Maps what the iPhone module reports. It never passes a text of mpv on: those hold URLs, with passwords in them. */
export function mapMpvError(e: NativeError | undefined): Pick<PlayerError, 'code' | 'message'> & Partial<PlayerError> {
  const native = { domain: 'mpv', ...(typeof e?.code === 'number' ? { code: e.code } : {}) };
  switch (e?.kind) {
    case 'http': {
      const status = e.status ?? 0;
      return { code: codeForHttpStatus(status), message: `mpv: HTTP ${status}`, scope: 'network', confidence: 'certain', params: { httpStatus: status }, native };
    }
    case 'tls': return { code: 'NETWORK_TLS', message: 'mpv: the certificate of the server is not valid', scope: 'network', confidence: 'certain', native };
    case 'source': return { code: 'UNSUPPORTED_STREAMING_PROTOCOL', message: 'mpv: only http and https links are played', scope: 'source', confidence: 'certain', native };
    case 'stillOpen': return { code: 'RESOURCE_CONSTRAINED', message: 'The previous stream did not close in time: this one was not opened', confidence: 'certain', native };
    case 'player': return { code: 'DECODER_INIT_FAILED', message: 'mpv could not be started', confidence: 'certain', native };
    default:
  }
  if (e?.code === UNKNOWN_FORMAT) return { code: 'UNSUPPORTED_CONTAINER', message: 'mpv: the format is not recognised', scope: 'source', confidence: 'likely', native };
  if (e?.code === NOTHING_TO_PLAY) return { code: 'SOURCE_NOT_MEDIA', message: 'mpv: no audio or video in this source', scope: 'source', confidence: 'likely', native };
  if (e?.code === UNSUPPORTED) return { code: 'UNSUPPORTED_CODEC', message: 'mpv: this format cannot be played here', confidence: 'likely', native };
  return { code: 'NETWORK_UNREACHABLE', message: 'mpv: the source could not be opened or read', scope: 'network', confidence: 'likely', native };
}
