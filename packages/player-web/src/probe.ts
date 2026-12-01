import { capabilitiesFromTable, detectSignature } from '@monktv/player-core';
import type { Capabilities, CapsTable, DecoderProbe, KeySystem, PlatformId, ProbeApi, RuntimeProbe, SniffSignature } from '@monktv/player-core';
// Q9: no caps table is imported here. The table comes from the preset or the app (opts.caps).

const cache = new Map<string, DecoderProbe>();
const drmCache = new Map<KeySystem, boolean>();

export function detectPlatform(ua: string): { platform: PlatformId; webEngine: RuntimeProbe['webEngine'] } {
  if (/Electron\//.test(ua)) return { platform: 'electron', webEngine: { name: 'chromium' } };
  if (/Firefox\//.test(ua)) return { platform: 'web-firefox', webEngine: { name: 'gecko' } };
  if (/AppleWebKit/.test(ua) && !/Chrome\/|Chromium\/|Edg\//.test(ua)) return { platform: 'web-safari', webEngine: { name: 'webkit' } };
  return { platform: 'web-chromium', webEngine: { name: 'chromium' } };
}

export interface ProbeOptions {
  /** Static table of the packaged target (preset or @monktv/player-core/caps/<target>). Runtime answers override it. */
  caps?: CapsTable;
  /** Probe keys, as produced by core probeRequests(): api + full MIME with codecs. */
  requests?: Array<{ api: ProbeApi; mime: string }>;
  /** Plain RFC 6381 codecs: probed with isTypeSupported on video/mp4 or audio/mp4. */
  codecs?: string[];
  /** Ask requestMediaKeySystemAccess for these key systems (only when a DRM source is evaluated). */
  drm?: KeySystem[];
  /** MediaCapabilities.decodingInfo is called only with full configurations. */
  decodingConfigs?: MediaDecodingConfiguration[];
}

const KS: Record<KeySystem, string> = { widevine: 'com.widevine.alpha', playready: 'com.microsoft.playready', fairplay: 'com.apple.fps', clearkey: 'org.w3.clearkey' };

function answer(api: ProbeApi, mime: string): DecoderProbe {
  const key = `${api}|${mime}`;
  const hit = cache.get(key);
  if (hit) return hit;
  let res: DecoderProbe;
  const w = window as unknown as { MediaSource?: { isTypeSupported(t: string): boolean }; ManagedMediaSource?: { isTypeSupported(t: string): boolean } };
  if (api === 'canPlayType') {
    const raw = document.createElement('video').canPlayType(mime);
    res = { supported: raw !== '', raw, via: api };
  } else if (api === 'ManagedMediaSource.isTypeSupported') {
    res = { supported: !!w.ManagedMediaSource?.isTypeSupported(mime), via: api };
  } else {
    res = { supported: !!w.MediaSource?.isTypeSupported(mime), via: api };
  }
  cache.set(key, res);
  return res;
}

async function drmAnswer(ks: KeySystem): Promise<boolean> {
  const hit = drmCache.get(ks);
  if (hit !== undefined) return hit;
  let ok = false;
  try {
    await navigator.requestMediaKeySystemAccess(KS[ks], [{
      initDataTypes: ['cenc', 'sinf', 'skd', 'keyids'],
      videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.42E01E"' }],
      audioCapabilities: [{ contentType: 'audio/mp4; codecs="mp4a.40.2"' }],
    }]);
    ok = true;
  } catch { ok = false; }
  drmCache.set(ks, ok);
  return ok;
}

/** Runtime probe merged with the static table. Every browser access happens inside this function. */
export async function probeCapabilities(opts: ProbeOptions = {}): Promise<Capabilities> {
  const { platform, webEngine } = detectPlatform(navigator.userAgent);
  const w = window as unknown as Record<string, unknown>;
  const nativeHls = document.createElement('video').canPlayType('application/vnd.apple.mpegurl') as '' | 'maybe' | 'probably';
  const answers: Record<string, DecoderProbe> = {};
  const mse = typeof w.MediaSource === 'function';
  const mms = 'ManagedMediaSource' in window;
  for (const r of opts.requests ?? []) answers[`${r.api}|${r.mime}`] = answer(r.api, r.mime);
  for (const c of opts.codecs ?? []) {
    const mime = /^(mp4a|opus|ac-3|ec-3|flac|mp3)/i.test(c) ? `audio/mp4; codecs="${c}"` : `video/mp4; codecs="${c}"`;
    const api: ProbeApi = !mse && mms ? 'ManagedMediaSource.isTypeSupported' : 'MediaSource.isTypeSupported';
    answers[`${api}|${mime}`] = answer(api, mime);
  }
  if (opts.decodingConfigs && navigator.mediaCapabilities) {
    for (const cfg of opts.decodingConfigs) {
      try {
        const info = await navigator.mediaCapabilities.decodingInfo(cfg);
        const mime = cfg.video?.contentType ?? cfg.audio?.contentType ?? '';
        answers[`MediaCapabilities.decodingInfo|${mime}`] = { supported: info.supported, smooth: info.smooth, powerEfficient: info.powerEfficient, via: 'MediaCapabilities.decodingInfo' };
      } catch { /* invalid config: leave unanswered */ }
    }
  }
  const drm: RuntimeProbe['drm'] = {};
  const eme = typeof navigator.requestMediaKeySystemAccess === 'function';
  if (eme) for (const ks of opts.drm ?? []) drm[ks] = { supported: await drmAnswer(ks), via: 'requestMediaKeySystemAccess' };
  const cr = /(?:Chrome|Chromium)\/(\d+)/.exec(navigator.userAgent);
  const audioTracks = 'audioTracks' in HTMLMediaElement.prototype;
  return capabilitiesFromTable(opts.caps, {
    platform,
    webEngine,
    web: {
      mse, managedMediaSource: mms, eme, nativeHls, audioTracks, secureContext: !!window.isSecureContext, pageOrigin: location.origin, pageProtocol: location.protocol,
      ...(cr ? { chromium: Number(cr[1]) } : {}),
    },
    answers,
    drm,
    probedAt: Date.now(),
  });
}

export interface SniffResult {
  status: number;
  finalUrl: string;
  contentType?: string;
  signature: SniffSignature;
}

/**
 * Reads the first 4 KiB (Range: bytes=0-4095) and cancels. A status-0 TypeError returns an unknown result.
 * Used only for inspect: 'sniff' or diagnostics. canPlay() never calls it while a stream is active.
 */
export async function sniff(url: string, opts: { headers?: Record<string, string>; signal?: AbortSignal; timeoutMs?: number } = {}): Promise<SniffResult> {
  if (opts.signal?.aborted) return { status: 0, finalUrl: url, signature: {} };
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  opts.signal?.addEventListener('abort', onAbort);
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 5000);
  try {
    const res = await fetch(url, { headers: { ...(opts.headers ?? {}), Range: 'bytes=0-4095' }, signal: ctrl.signal });
    const ct = res.headers.get('content-type') ?? undefined;
    let bytes = new Uint8Array(0);
    if (res.body) {
      const reader = res.body.getReader();
      const first = await reader.read();
      if (first.value) bytes = first.value;
      reader.cancel().catch(() => undefined);
    }
    return { status: res.status, finalUrl: res.url, contentType: ct, signature: res.ok ? detectSignature(bytes.subarray(0, 4096), ct) : {} };
  } catch {
    return { status: 0, finalUrl: url, signature: {} };
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
}
