import { classifySource, type SniffSignature } from './classify';
import { selectEngine } from './select';
import type {
  AudioCodecId,
  CanPlayCandidate,
  CanPlayResult,
  CanPlayUnknown,
  CanPlayVerdict,
  Capabilities,
  ContainerId,
  EngineAdapter,
  EngineEvaluation,
  MixedContentReport,
  EngineId,
  PlaybackReason,
  PlaybackReasonCode,
  PlayerSource,
  ProbeApi,
  SourceKind,
  VideoCodecId,
} from './types';

// ── helpers ──────────────────────────────────────────────────────────────────

const RANK: Record<CanPlayVerdict, number> = { no: 0, maybe: 1, yes: 2 };
const minVerdict = (a: CanPlayVerdict, b: CanPlayVerdict): CanPlayVerdict => (RANK[a] <= RANK[b] ? a : b);

export function runtimeName(caps: Capabilities): string {
  switch (caps.platform) {
    case 'web-chromium': return 'Chromium (Chrome/Edge)';
    case 'web-firefox': return 'Firefox';
    case 'web-safari': return 'WebKit (Safari)';
    case 'electron': return 'Electron';
    default: return caps.platform;
  }
}

const ENGINE_NAME: Record<EngineId, string> = {
  'html-video': '<video src>',
  hlsjs: 'hls.js',
  shaka: 'Shaka Player',
  mpegts: 'mpegts.js',
};

export const MSE_ENGINES: EngineId[] = ['hlsjs', 'shaka', 'mpegts'];

export interface CodecInfo {
  raw: string;
  type: 'video' | 'audio';
  id: VideoCodecId | AudioCodecId;
}

/** RFC 6381 codec string -> our codec id. Returns undefined for strings we cannot classify. */
export function parseCodec(raw: string): CodecInfo | undefined {
  const c = raw.trim();
  const l = c.toLowerCase();
  const v = (id: VideoCodecId): CodecInfo => ({ raw: c, type: 'video', id });
  const a = (id: AudioCodecId): CodecInfo => ({ raw: c, type: 'audio', id });
  if (/^(avc1|avc3)\.6e/.test(l)) return v('h264-hi10p');
  if (/^(avc1|avc3)/.test(l)) return v('h264');
  if (/^(hvc1|hev1)\.2/.test(l)) return v('hevc-main10');
  if (/^(hvc1|hev1)/.test(l)) return v('hevc');
  if (/^(vp09|vp9)/.test(l)) return v('vp9');
  if (/^vp8/.test(l)) return v('vp8');
  if (/^av01/.test(l)) return v('av1');
  if (/^mp4v\.(6[0-5]|61)/.test(l)) return v('mpeg2');
  if (/^mp4a\.(40|67)/.test(l)) return a('aac');
  if (/^mp4a\.(69|6b)$|^mp3$/.test(l)) return a('mp3');
  if (l === 'opus') return a('opus');
  if (l === 'vorbis') return a('vorbis');
  if (l === 'flac' || l === 'fLaC'.toLowerCase()) return a('flac');
  if (l === 'ac-3' || l === 'ac3' || l === 'mp4a.a5') return a('ac3');
  if (l === 'ec-3' || l === 'eac3' || l === 'mp4a.a6') return a('eac3');
  if (/^(dtsc|dtse|dtsh|dtsl|dtsx)$/.test(l)) return a('dts');
  if (l === 'mlpa') return a('truehd');
  return undefined;
}

export function splitCodecs(codecs: string | undefined): string[] {
  return codecs ? codecs.split(',').map((s) => s.trim()).filter(Boolean) : [];
}

const WEBM_CODECS = /^(vp8|vp9|vp09|opus|vorbis)/i;

/** MIME used to probe one codec for one engine (MSE engines transmux TS/FLV into fMP4). */
export function probeMime(engine: EngineId, kind: SourceKind, container: ContainerId | undefined, codec: CodecInfo): string {
  if (engine === 'html-video') {
    const base =
      kind === 'hls' ? 'application/vnd.apple.mpegurl'
      : container === 'webm' ? 'video/webm'
      : container === 'mkv' ? 'video/x-matroska'
      : container === 'mov' ? 'video/quicktime'
      : container === 'mpegts' || container === 'm2ts' ? 'video/mp2t'
      : container === 'ogg' ? 'video/ogg'
      : 'video/mp4';
    return `${base}; codecs="${codec.raw}"`;
  }
  const webm = (container === 'webm' || (kind === 'dash' && WEBM_CODECS.test(codec.raw))) && kind !== 'hls';
  return `${codec.type}/${webm ? 'webm' : 'mp4'}; codecs="${codec.raw}"`;
}

export function probeApiFor(engine: EngineId, caps: Capabilities): ProbeApi {
  if (engine === 'html-video') return 'canPlayType';
  return !caps.runtime.web.mse && caps.runtime.web.managedMediaSource ? 'ManagedMediaSource.isTypeSupported' : 'MediaSource.isTypeSupported';
}

export interface ProbeRequest {
  api: ProbeApi;
  mime: string;
}

/** Probe keys evaluate() will read for this source; the web probe fills them. */
export function probeRequests(
  source: PlayerSource,
  engines: EngineId[],
  caps: Capabilities,
  codecsOverride?: string,
): ProbeRequest[] {
  const { kind, container } = classifySource(source);
  const out: ProbeRequest[] = [];
  for (const engine of engines) {
    for (const raw of splitCodecs(codecsOverride ?? source.codecs)) {
      const info = parseCodec(raw);
      if (!info) continue;
      out.push({ api: probeApiFor(engine, caps), mime: probeMime(engine, kind, container, info) });
    }
  }
  return out;
}

function urlOrigin(url: string): string | undefined {
  const m = /^([a-z][a-z0-9+.-]*:\/\/[^/?#]+)/i.exec(url);
  return m ? m[1]!.toLowerCase() : undefined;
}

function reason(
  code: PlaybackReasonCode,
  message: string,
  extra: Partial<PlaybackReason> = {},
): PlaybackReason {
  return { code, message, confidence: 'certain', ...extra };
}

// ── per-engine format evaluation (used by every adapter's evaluate()) ───────

export interface FormatContext {
  container?: ContainerId;
  codecs?: string;
}

/**
 * Format, protocol, codec and DRM checks for one engine (engines.md §4 steps 1-4, strict rules of spec 1.5).
 * Network rules shared by all engines (mixed content, UA, headers/requestFilter) are applied by evaluate().
 */
export function evaluateFormat(
  engine: EngineId,
  source: PlayerSource,
  kind: SourceKind,
  caps: Capabilities,
  ctx: FormatContext = {},
): EngineEvaluation {
  const rt = runtimeName(caps);
  const en = ENGINE_NAME[engine];
  const reasons: PlaybackReason[] = [];
  const degraded: PlaybackReason[] = [];
  const unknowns: CanPlayUnknown[] = [];
  let verdict: CanPlayVerdict = 'yes';
  let confirmed = true;
  const block = (r: PlaybackReason) => { reasons.push({ engine, ...r }); verdict = 'no'; };
  const soften = (r: PlaybackReason | null, u?: CanPlayUnknown) => {
    if (r) reasons.push({ engine, ...r });
    if (u && unknowns.indexOf(u) < 0) unknowns.push(u);
    verdict = minVerdict(verdict, 'maybe');
  };
  const set = caps.static[engine];
  const container = ctx.container;
  const isMse = MSE_ENGINES.indexOf(engine) >= 0;

  if (!set) soften(reason('UNKNOWN', `No capability table for ${en} on ${rt}`, { evidence: 'static', confidence: 'likely' }), 'device-cell');

  // MSE availability
  if (isMse && !caps.runtime.web.mse && !caps.runtime.web.managedMediaSource) {
    block(reason('NO_MSE', `${rt} exposes neither MediaSource nor ManagedMediaSource; ${en} needs one`, { evidence: 'probe', params: { runtime: rt, engine: en } }));
  }

  // Streaming protocol
  if (engine === 'html-video' && kind === 'hls') {
    if (caps.runtime.web.nativeHls === '') {
      block(reason('UNSUPPORTED_STREAMING_PROTOCOL', `${rt} has no native HLS (canPlayType('application/vnd.apple.mpegurl') returned ''); register hls.js`, { evidence: 'probe', scope: 'source', params: { runtime: rt, protocol: 'hls' } }));
    } else if (caps.runtime.web.nativeHls === 'maybe') {
      soften(reason('UNSUPPORTED_STREAMING_PROTOCOL', `${rt} answers 'maybe' for native HLS`, { evidence: 'probe', confidence: 'likely' }), 'device-cell');
    }
  } else if (set) {
    const cell = set.streaming[kind];
    if (!cell || cell.level === 'no') {
      block(reason('UNSUPPORTED_STREAMING_PROTOCOL', `${en} does not play ${kind} sources`, { evidence: 'static', scope: 'source', params: { engine: en, kind }, detail: cell?.source ? { source: cell.source } : undefined }));
    } else if (cell.level !== 'yes' && !(engine === 'mpegts' && kind === 'progressive')) {
      soften(reason('UNSUPPORTED_STREAMING_PROTOCOL', `${kind} on ${en} in ${rt} depends on the device: ${cell.note ?? 'not documented'}`, { evidence: 'static', confidence: 'likely' }), 'device-cell');
    }
  }

  // TS/FLV VOD through mpegts.js: documented limit, seek not supported
  if (engine === 'mpegts' && kind === 'progressive') {
    soften(null);
    degraded.push(reason('UNSUPPORTED_FEATURE', 'Seek is not supported for static MPEG-TS per the mpegts.js README; playback is linear only', { engine, evidence: 'static', scope: 'source', params: { feature: 'seek' }, detail: { source: 'https://github.com/xqq/mpegts.js#readme' } }));
  }

  // DRM
  if (source.drm) {
    const asked = Object.keys(source.drm.systems) as Array<keyof typeof source.drm.systems>;
    if (engine !== 'shaka') {
      block(reason('DRM_UNSUPPORTED_KEY_SYSTEM', `${en} does not handle DRM on ${rt}; DRM sources need Shaka Player (EME)`, { evidence: 'static', scope: 'drm' }));
    } else if (!caps.runtime.web.eme) {
      block(reason('DRM_UNSUPPORTED_KEY_SYSTEM', `${rt} has no EME (navigator.requestMediaKeySystemAccess missing or not a secure context)`, { evidence: 'probe', scope: 'drm' }));
    } else {
      const answered = asked.filter((k) => caps.runtime.drm[k] !== undefined);
      const ok = asked.filter((k) => caps.runtime.drm[k]?.supported);
      if (answered.length === asked.length && ok.length === 0) {
        block(reason('DRM_UNSUPPORTED_KEY_SYSTEM', `${rt} supports none of the requested key systems (${asked.join(', ')})`, { evidence: 'probe', scope: 'drm', params: { keySystems: asked.join(',') } }));
      } else if (ok.length === 0) {
        soften(reason('DRM_UNSUPPORTED_KEY_SYSTEM', `Key system support not probed yet (${asked.join(', ')})`, { evidence: 'static', confidence: 'likely', scope: 'drm' }), 'device-cell');
      }
    }
  }

  // Container
  if (container && set) {
    const cell = set.containers[container];
    if (cell && cell.level === 'no') {
      block(reason('UNSUPPORTED_CONTAINER', `${en} on ${rt} cannot demux ${container.toUpperCase()}${cell.note ? ` (${cell.note})` : ''}`, { evidence: 'static', scope: 'source', params: { container, runtime: rt }, detail: { source: cell.source } }));
    } else if (!cell || cell.level !== 'yes') {
      soften(reason('UNSUPPORTED_CONTAINER', `${container.toUpperCase()} on ${en} in ${rt} depends on the tracks inside: ${cell?.note ?? 'not documented'}`, { evidence: 'static', confidence: 'likely', params: { container } }), 'device-cell');
    }
  } else if (!container && kind === 'progressive') {
    soften(reason('UNKNOWN', 'Container unknown: the URL has no extension and no filename hint or mimeType was given', { confidence: 'likely', params: { missing: 'container' } }), 'container');
  }

  // Not web ready (provider hint)
  if (source.hints?.notWebReady) {
    soften(reason('SOURCE_NOT_WEB_READY', `The provider marks this file as not web ready; ${rt} may lack a decoder for one of its tracks`, { evidence: 'static', confidence: 'likely' }));
  }

  // Codecs
  const list = splitCodecs(ctx.codecs ?? source.codecs);
  if (list.length === 0) {
    confirmed = false;
    soften(reason('UNKNOWN', `Codecs not declared; ${rt} can only be confirmed with source.codecs or inspect: 'manifest'`, { confidence: 'likely', params: { missing: 'codecs', runtime: rt } }), 'codecs');
  } else {
    const infos = list.map(parseCodec);
    const audioCount = infos.filter((i) => i?.type === 'audio').length;
    const api = probeApiFor(engine, caps);
    for (let i = 0; i < list.length; i++) {
      const info = infos[i];
      if (!info) {
        confirmed = false;
        soften(reason('UNKNOWN', `Codec '${list[i]}' is not recognised`, { confidence: 'likely', params: { codec: list[i]! } }), 'codecs');
        continue;
      }
      const cell = set?.codecs[info.type][info.id as never] as { level: string; note?: string; source?: string } | undefined;
      const mime = probeMime(engine, kind, container, info);
      const answer = caps.runtime.answers[`${api}|${mime}`];
      const unsupported = (evidence: 'static' | 'probe') => {
        const r = reason('UNSUPPORTED_CODEC', `${rt} has no ${info.type} decoder for ${info.raw} (${info.id})${evidence === 'probe' ? ` (${api} said no)` : ''}`, {
          evidence, scope: info.type, engine, params: { codec: info.raw, runtime: rt, api: evidence === 'probe' ? api : 'static-table' },
        });
        if (info.type === 'audio' && audioCount > 1) degraded.push(r);
        else block(r);
      };
      if (answer) {
        const ok = engine === 'html-video' ? answer.raw === 'probably' || answer.raw === 'maybe' : answer.supported;
        if (!ok) { unsupported('probe'); continue; }
        if (engine === 'html-video' && !(answer.raw === 'probably' && cell?.level === 'yes')) {
          confirmed = false;
          soften(reason('UNKNOWN', `canPlayType answered '${answer.raw}' for ${mime}`, { evidence: 'probe', confidence: 'likely', params: { codec: info.raw } }), 'device-cell');
        }
      } else if (cell && cell.level === 'no') {
        unsupported('static');
      } else {
        confirmed = false;
        soften(cell && cell.level !== 'yes'
          ? reason('UNKNOWN', `${info.raw} on ${rt} depends on the device: ${cell.note ?? ''}`.trim(), { evidence: 'static', confidence: 'likely', params: { codec: info.raw } })
          : null, 'device-cell');
      }
    }
  }

  // Cross-origin on MSE engines: CORS is unknown until the first request (never a 'no').
  if (isMse) {
    const pageOrigin = caps.runtime.web.pageOrigin?.toLowerCase();
    const o = urlOrigin(source.url);
    if (pageOrigin && o && o !== pageOrigin && unknowns.indexOf('cors') < 0) unknowns.push('cors');
  }

  if (verdict === 'yes' && !confirmed) verdict = 'maybe';
  return { verdict, reasons, degraded, unknowns };
}

// ── whole-source evaluation ──────────────────────────────────────────────────

export interface EvaluateOptions {
  hasRequestFilter?: boolean;
  engineOrder?: Partial<Record<SourceKind, readonly EngineId[]>>;
  /** Only consider these engines. */
  only?: EngineId[];
  sniff?: SniffSignature;
  /** Codecs found by inspect: 'manifest'. */
  inspectedCodecs?: string;
}

const SEVERITY: Partial<Record<PlaybackReasonCode, number>> = {
  NETWORK_MIXED_CONTENT: 0, SOURCE_NOT_MEDIA: 0, NETWORK_HEADERS_UNSUPPORTED: 1, DRM_UNSUPPORTED_KEY_SYSTEM: 1,
  UNSUPPORTED_STREAMING_PROTOCOL: 2, UNSUPPORTED_CONTAINER: 2, UNSUPPORTED_CODEC: 3, NO_MSE: 3, ENGINE_NOT_INSTALLED: 4,
};
const sev = (r: PlaybackReason) => (r.confidence === 'likely' ? 10 : 0) + (SEVERITY[r.code] ?? 5);

/** Pure, synchronous canPlay verdict (spec 1.5). */
/**
 * Q7: deterministic mixed-content report. isMixedContent comes only from the page (secure context, protocol)
 * and the media URL scheme; the outcome comes only from the caps table policy (with its id and confidence).
 * Without a table the outcome is 'unknown': it is never guessed.
 */
export function mixedContentReport(caps: Capabilities, url: string, engine: EngineId): MixedContentReport {
  const w = caps.runtime.web;
  const m = /^([a-z][a-z0-9+.-]*:)/i.exec(url);
  const urlProtocol = m ? m[1]!.toLowerCase() : (w.pageProtocol ?? '');
  const fetchedBy = engine === 'html-video' ? 'element' : 'fetch';
  const basis = { secureContext: w.secureContext, ...(w.pageProtocol ? { pageProtocol: w.pageProtocol } : {}), urlProtocol, fetchedBy } as const;
  const isMixedContent = w.pageProtocol === 'https:' && (urlProtocol === 'http:' || urlProtocol === 'ws:');
  if (!isMixedContent) return { isMixedContent, outcome: 'not-applicable', basis };
  const policy = caps.mixedContent?.[fetchedBy];
  if (!policy) return { isMixedContent, outcome: 'unknown', basis };
  const outcome = policy.minChromium !== undefined && w.chromium !== undefined && w.chromium < policy.minChromium && policy.below ? policy.below : policy.outcome;
  return { isMixedContent, outcome, policyId: policy.id, confidence: policy.confidence, basis };
}

export function evaluate(
  source: PlayerSource,
  caps: Capabilities,
  engines: EngineAdapter[],
  opts: EvaluateOptions = {},
): CanPlayResult {
  const cls = classifySource(source, opts.sniff);
  const kind = cls.kind;
  const container = cls.container;
  const kindEvidence = source.drm && cls.evidence === 'default' ? 'drm' : cls.evidence;
  const rt = runtimeName(caps);
  const base = { kind, kindEvidence, ...(container ? { container } : {}) } as const;

  if (opts.sniff?.notMedia) {
    const r = reason('SOURCE_NOT_MEDIA', 'The URL returned an HTML page, not media (login wall, expired link or error page)', { evidence: 'probe', scope: 'source' });
    return { ...base, verdict: 'no', engine: null, reasons: [r], degraded: [], candidates: [], unknowns: [] };
  }

  let ranked = selectEngine(kind, container, engines, caps, source, { hasRequestFilter: opts.hasRequestFilter, engineOrder: opts.engineOrder });
  if (opts.only) ranked = ranked.filter((r) => opts.only!.indexOf(r.engine) >= 0);

  const hasHeaders = !!source.headers && Object.keys(source.headers).length > 0;

  const candidates: Array<CanPlayCandidate & { degraded: PlaybackReason[]; unknowns: CanPlayUnknown[] }> = [];
  for (const r of ranked) {
    const en = ENGINE_NAME[r.engine];
    if (!r.installed || !r.adapter) {
      candidates.push({ engine: r.engine, verdict: 'no', reasons: [reason('ENGINE_NOT_INSTALLED', `${en} would play this ${kind} source but its adapter is not registered (add it to options.engines)`, { engine: r.engine, evidence: 'static', params: { engine: r.engine } })], degraded: [], unknowns: [] });
      continue;
    }
    if (!r.adapter.isAvailable()) {
      candidates.push({ engine: r.engine, verdict: 'no', reasons: [reason('NO_MSE', `${en} is not available on ${rt} (feature check failed)`, { engine: r.engine, evidence: 'probe' })], degraded: [], unknowns: [] });
      continue;
    }
    const pre: PlaybackReason[] = [];
    const preDegraded: PlaybackReason[] = [];
    let preVerdict: CanPlayVerdict = 'yes';
    const mc = mixedContentReport(caps, source.url, r.engine);
    if (mc.isMixedContent) {
      const params = { pageProtocol: 'https:', urlProtocol: mc.basis.urlProtocol, outcome: mc.outcome, ...(mc.policyId ? { policyId: mc.policyId, confidence: mc.confidence! } : {}) };
      if (mc.outcome === 'blocked') {
        pre.push(reason('NETWORK_MIXED_CONTENT', `http:// media on an https:// page is blocked by ${rt} (${mc.policyId})`, { engine: r.engine, evidence: 'static', scope: 'network', params }));
        preVerdict = 'no';
      } else if (mc.outcome !== 'allowed') {
        preDegraded.push(reason('NETWORK_MIXED_CONTENT', `http:// media on an https:// page: ${mc.outcome} (${mc.policyId ?? 'no policy in caps'})`, { engine: r.engine, evidence: 'static', scope: 'network', params }));
        if (preVerdict === 'yes') preVerdict = 'maybe';
      }
    }
    if (source.userAgent) {
      pre.push(reason('NETWORK_HEADERS_UNSUPPORTED', `Browsers forbid setting User-Agent; ${en} on ${rt} cannot send it`, { engine: r.engine, evidence: 'static', scope: 'network', params: { header: 'User-Agent' } }));
      preVerdict = 'no';
    }
    const headerCell = caps.static[r.engine]?.network.customHeaders.level;
    if (hasHeaders && headerCell !== 'yes' && !r.adapter.supportsRequestFilter) {
      pre.push(reason('NETWORK_HEADERS_UNSUPPORTED', `${en} cannot send custom request headers on ${rt}`, { engine: r.engine, evidence: 'static', scope: 'network', params: { headers: Object.keys(source.headers!).length } }));
      preVerdict = 'no';
    }
    if (opts.hasRequestFilter && !r.adapter.supportsRequestFilter) {
      if (headerCell === 'yes') {
        preDegraded.push(reason('UNSUPPORTED_FEATURE', `${en} applies requestFilter once, as static headers on the initial request; per-request URL rewrites are not supported`, { engine: r.engine, evidence: 'static', scope: 'network', params: { feature: 'requestFilter' } }));
      } else {
        pre.push(reason('NETWORK_HEADERS_UNSUPPORTED', `${en} cannot apply requestFilter (no request hook on ${rt})`, { engine: r.engine, evidence: 'static', scope: 'network', params: { feature: 'requestFilter' } }));
        preVerdict = 'no';
      }
    }
    const ev = r.adapter.evaluate(source, kind, caps, container);
    const codecEv = opts.inspectedCodecs && !source.codecs
      ? r.adapter.evaluate({ ...source, codecs: opts.inspectedCodecs }, kind, caps, container)
      : ev;
    candidates.push({
      engine: r.engine,
      verdict: minVerdict(preVerdict, codecEv.verdict),
      reasons: pre.concat(codecEv.reasons),
      degraded: preDegraded.concat(codecEv.degraded),
      unknowns: codecEv.unknowns ?? [],
    });
  }

  const picked = candidates.find((c) => c.verdict === 'yes') ?? candidates.find((c) => c.verdict === 'maybe');
  let reasons: PlaybackReason[];
  if (picked) {
    reasons = picked.reasons.slice();
  } else {
    const seen = new Set<string>();
    reasons = [];
    for (const c of candidates) for (const r of c.reasons) {
      const k = `${r.code}|${r.engine ?? ''}`;
      if (!seen.has(k)) { seen.add(k); reasons.push(r); }
    }
    if (candidates.length === 0) {
      reasons.push(reason('UNSUPPORTED_STREAMING_PROTOCOL', `No web engine plays ${kind} sources`, { evidence: 'static' }));
    }
  }
  reasons.sort((a, b) => sev(a) - sev(b));

  return {
    ...base,
    verdict: picked ? picked.verdict : 'no',
    engine: picked ? picked.engine : null,
    reasons,
    degraded: picked ? picked.degraded : [],
    candidates: candidates.map((c) => ({ engine: c.engine, verdict: c.verdict, reasons: c.reasons })),
    unknowns: picked ? picked.unknowns : [],
    ...(picked ? { mixedContent: mixedContentReport(caps, source.url, picked.engine) } : {}),
  };
}

/** Capabilities with no runtime answers: verdicts come from the static table only (never 'yes'). */
export function staticCapabilities(caps: Capabilities): Capabilities {
  return { ...caps, runtime: { ...caps.runtime, answers: {}, drm: {} } };
}

/** canPlayStatic = evaluate with probe-less capabilities. */
export function canPlayStatic(source: PlayerSource, caps: Capabilities, engines: EngineAdapter[], opts: EvaluateOptions = {}): CanPlayResult {
  return evaluate(source, staticCapabilities(caps), engines, opts);
}
