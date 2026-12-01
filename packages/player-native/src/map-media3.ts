import { codeForHttpStatus } from '@monktv/player-core';
import type { PlaybackReasonCode, PlayerError } from '@monktv/player-core';

/** The Android fields of react-native-video's onError payload (OnVideoErrorData.error), and what the iPhone module says. */
export interface NativeError { errorString?: string; errorException?: string; errorStackTrace?: string; errorCode?: string;
  kind?: string; status?: number; code?: number }

type Scope = PlayerError['scope'];
type Rule = [code: PlaybackReasonCode, text: string, confidence?: 'certain' | 'likely', scope?: Scope];

/** Media3 PlaybackException.errorCode; react-native-video reports it as '2' + code (onPlayerError). */
const MEDIA3: Record<number, Rule> = {
  1002: ['LIVE_BEHIND_WINDOW', 'the position is no longer in the live window'],
  1003: ['RESOURCE_CONSTRAINED', 'an operation of the player timed out', 'likely'],
  2000: ['NETWORK_UNREACHABLE', 'the connection failed', 'likely', 'network'],
  2001: ['NETWORK_UNREACHABLE', 'the connection failed or was closed', 'likely', 'network'],
  2002: ['NETWORK_TIMEOUT', 'the connection timed out', 'certain', 'network'],
  2003: ['SOURCE_NOT_MEDIA', 'the response is not media (content type)', 'certain', 'source'],
  2004: ['NETWORK_HTTP_STATUS', 'the server answered with an HTTP error', 'likely', 'network'],
  2005: ['NETWORK_GONE', 'the file does not exist', 'certain', 'source'],
  2006: ['UNKNOWN', 'the app may not read this source (permission)', 'certain', 'source'],
  2007: ['NETWORK_TLS', 'http:// is not allowed by the app (Network Security Config, cleartextTrafficPermitted)', 'certain', 'network'],
  2008: ['NETWORK_NO_RANGE', 'the requested position is outside the file, or the server cannot seek in it', 'likely', 'source'],
  3001: ['MEDIA_CORRUPT', 'the container is malformed', 'certain', 'source'],
  3002: ['MANIFEST_PARSE', 'the manifest is malformed', 'certain', 'source'],
  // Also what an HTML page or a text answer ends in: no extractor recognises the bytes.
  3003: ['UNSUPPORTED_CONTAINER', 'no extractor recognises the container', 'likely', 'source'],
  3004: ['UNSUPPORTED_STREAMING_PROTOCOL', 'the manifest uses a feature that is not supported', 'certain', 'source'],
  4001: ['DECODER_INIT_FAILED', 'the decoder could not be started'],
  4002: ['DECODER_INIT_FAILED', 'the decoders could not be queried'],
  4003: ['MEDIA_CORRUPT', 'decoding failed', 'likely'],
  4004: ['UNSUPPORTED_CODEC_PROFILE', 'the format exceeds the decoder (profile, level, resolution or frame rate)'],
  4005: ['UNSUPPORTED_CODEC', 'the device has no decoder for this format'],
  4006: ['RESOURCE_CONSTRAINED', 'the system took the decoder away'],
  5001: ['DECODER_INIT_FAILED', 'the audio output could not be started', 'certain', 'audio'],
  5002: ['RESOURCE_CONSTRAINED', 'writing to the audio output failed', 'likely', 'audio'],
  5003: ['RESOURCE_CONSTRAINED', 'writing to the audio output failed', 'likely', 'audio'],
  5004: ['DECODER_INIT_FAILED', 'the audio output could not be started', 'certain', 'audio'],
  6000: ['DRM_LICENSE_REQUEST_FAILED', 'DRM error', 'likely', 'drm'],
  6001: ['DRM_UNSUPPORTED_KEY_SYSTEM', 'the DRM scheme is not supported', 'certain', 'drm'],
  6002: ['DRM_LICENSE_REQUEST_FAILED', 'DRM provisioning failed', 'certain', 'drm'],
  6003: ['MEDIA_CORRUPT', 'the protected content is malformed', 'likely', 'drm'],
  6004: ['DRM_LICENSE_REQUEST_FAILED', 'the licence could not be obtained', 'certain', 'drm'],
  6005: ['DRM_ROBUSTNESS', 'the licence does not allow this operation', 'likely', 'drm'],
  6006: ['DRM_LICENSE_REQUEST_FAILED', 'error of the DRM system', 'likely', 'drm'],
  6007: ['DRM_ROBUSTNESS', 'the device is revoked', 'certain', 'drm'],
  6008: ['DRM_KEY_EXPIRED', 'the licence has expired', 'certain', 'drm'],
  7000: ['DECODER_INIT_FAILED', 'the video processor could not be started', 'certain', 'video'],
  7001: ['MEDIA_CORRUPT', 'video processing failed', 'likely', 'video'],
};

/** react-native-video's own codes (ReactExoplayerView). */
const WRAPPER: Record<string, Rule> = {
  1001: ['UNKNOWN', 'the player could not be created'],
  3002: ['DRM_LICENSE_REQUEST_FAILED', 'DRM session error', 'likely', 'drm'],
  3003: ['DRM_UNSUPPORTED_KEY_SYSTEM', 'the DRM scheme is not supported', 'certain', 'drm'],
  3006: ['DRM_LICENSE_REQUEST_FAILED', 'the DRM session could not be created', 'likely', 'drm'],
  3007: ['DRM_LICENSE_REQUEST_FAILED', 'the DRM session could not be created', 'likely', 'drm'],
};

/**
 * Maps an onError payload. The library's texts can hold a URL or a host (and an Xtream URL has the password in its path,
 * which redact() does not mask), so none of them is copied: the message is ours, and `native`/`detail` only keep the
 * error code, its constant name and the class names of the exceptions.
 */
export function mapMedia3Error(e: NativeError | undefined): Pick<PlayerError, 'code' | 'message'> & Partial<PlayerError> {
  const raw = String(e?.errorCode ?? '');
  const media3 = /^2(\d{4})$/.exec(raw)?.[1];
  // Only the exception headers: the stack frames name classes of every layer (TLS, sockets) whatever went wrong.
  const headers = [e?.errorString ?? '', e?.errorException ?? '']
    .concat((e?.errorStackTrace ?? '').split('\n').filter((l) => !/^\s*(at |\.\.\. )/.test(l))).join('\n');
  const says = (re: RegExp) => re.test(headers);
  const io = !!media3 && media3[0] === '2';
  let [code, text, confidence = 'certain', scope]: Rule = (media3 ? MEDIA3[Number(media3)] : WRAPPER[raw])
    ?? (io ? MEDIA3[2000]! : ['UNKNOWN', 'playback failed', 'likely']);

  // Media3: InvalidResponseCodeException("Response code: 403"). Kept for every network error: the app decides on it.
  const status = io ? Number(/Response code: (\d{3})\b/.exec(headers)?.[1]) || undefined : undefined;
  if (status) [code, text, confidence, scope] = [codeForHttpStatus(status), `HTTP ${status}`, 'certain', 'network'];
  else if (says(/OutOfMemoryError/)) [code, text, confidence, scope] = ['RESOURCE_CONSTRAINED', 'the app is out of memory', 'certain', undefined];
  else if (says(/StuckPlayerException|Playback stuck/)) [code, text, confidence, scope] = ['STALL_TIMEOUT', 'the player is stuck', 'certain', undefined];
  else if (media3 === '2000' || media3 === '2001') {
    if (says(/javax\.net\.ssl\.|java\.security\.cert\./)) [code, text, confidence] = ['NETWORK_TLS', 'the secure connection could not be made (TLS or certificate)', 'certain'];
    else if (says(/java\.net\.SocketTimeoutException/)) [code, text, confidence] = ['NETWORK_TIMEOUT', 'the connection timed out', 'certain'];
    else if (says(/ENETUNREACH|Network is unreachable/)) [code, text, confidence] = ['NETWORK_OFFLINE', 'the device has no network', 'likely'];
    // No network and a wrong host name look the same here.
    else if (says(/java\.net\.UnknownHostException/)) text = 'the host name could not be resolved';
  } else if (raw === '1001') {
    const off = /(HLS|DASH|Smooth Streaming|RTSP) is not enabled/.exec(headers)?.[1];
    if (off) [code, text, scope] = ['UNSUPPORTED_STREAMING_PROTOCOL', `${off} is not in this build (react-native-video gradle flags)`, 'source'];
  }

  const name = /ERROR_CODE_[A-Z0-9_]+/.exec(e?.errorString ?? '')?.[0];
  const causes = (e?.errorStackTrace ?? '').split('\n')
    .map((l, i) => (i === 0 ? /^([A-Za-z_$][\w$]*(?:\.[\w$]+)+)(?::|$)/ : /^\s*Caused by: ([A-Za-z_$][\w$]*(?:\.[\w$]+)+)(?::|$)/).exec(l)?.[1])
    .filter((c): c is string => !!c);
  return {
    code, confidence, message: `Media3: ${text}${name ? ` (${name})` : ''}`,
    ...(scope ? { scope } : {}),
    ...(status ? { params: { httpStatus: status } } : {}),
    native: { domain: media3 ? 'media3' : 'react-native-video', ...(media3 || /^\d+$/.test(raw) ? { code: Number(media3 ?? raw) } : {}), ...(name ? { message: name } : {}) },
    ...(causes.length ? { detail: { causes } } : {}),
  };
}
