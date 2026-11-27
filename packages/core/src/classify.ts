import type { ContainerId, KindEvidence, PlayerSource, SourceKind } from './types';

export interface SniffSignature {
  kind?: SourceKind;
  container?: ContainerId;
  notMedia?: boolean;
}

export interface Classification {
  kind: SourceKind;
  container?: ContainerId;
  evidence: KindEvidence;
}

const MIME: Record<string, { kind?: SourceKind; container?: ContainerId }> = {
  'application/vnd.apple.mpegurl': { kind: 'hls' },
  'application/x-mpegurl': { kind: 'hls' },
  'audio/mpegurl': { kind: 'hls' },
  'audio/x-mpegurl': { kind: 'hls' },
  'application/dash+xml': { kind: 'dash' },
  'video/mp2t': { container: 'mpegts' },
  'video/x-flv': { kind: 'flv-live', container: 'flv' },
  'video/mp4': { kind: 'progressive', container: 'mp4' },
  'audio/mp4': { kind: 'progressive', container: 'mp4' },
  'video/webm': { kind: 'progressive', container: 'webm' },
  'audio/webm': { kind: 'progressive', container: 'webm' },
  'video/x-matroska': { kind: 'progressive', container: 'mkv' },
  'video/quicktime': { kind: 'progressive', container: 'mov' },
  'video/ogg': { kind: 'progressive', container: 'ogg' },
  'audio/mpeg': { kind: 'progressive', container: 'mp3' },
};

const EXT: Record<string, { kind?: SourceKind; container?: ContainerId }> = {
  m3u8: { kind: 'hls' },
  m3u: { kind: 'hls' },
  mpd: { kind: 'dash' },
  ts: { container: 'mpegts' },
  mts: { container: 'm2ts' },
  m2ts: { container: 'm2ts' },
  flv: { container: 'flv' },
  mp4: { container: 'mp4' },
  m4v: { container: 'mp4' },
  m4a: { container: 'mp4' },
  mov: { container: 'mov' },
  mkv: { container: 'mkv' },
  webm: { container: 'webm' },
  avi: { container: 'avi' },
  ogg: { container: 'ogg' },
  ogv: { container: 'ogg' },
  mp3: { container: 'mp3' },
  aac: { container: 'aac-adts' },
  flac: { container: 'flac' },
  wav: { container: 'wav' },
};

/** Extension of the last path segment, lower-case, without query/fragment. Query params are never parsed. */
export function extensionOf(pathOrName: string): string | undefined {
  const noQuery = pathOrName.split(/[?#]/)[0] ?? '';
  const last = noQuery.split('/').pop() ?? '';
  const dot = last.lastIndexOf('.');
  if (dot <= 0 || dot === last.length - 1) return undefined;
  return last.slice(dot + 1).toLowerCase();
}

function urlPathname(url: string): string {
  const m = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*([^?#]*)/i.exec(url);
  return m ? (m[1] ?? '') : (url.split(/[?#]/)[0] ?? '');
}

/** Turns a container-only hint into a kind, honouring the live flag for TS/FLV. */
function resolve(
  hit: { kind?: SourceKind; container?: ContainerId },
  live: boolean | undefined,
): { kind: SourceKind; container?: ContainerId } {
  if (hit.kind === 'flv-live' && !live) return { kind: 'progressive', container: 'flv' };
  if (hit.kind) return hit.container ? { kind: hit.kind, container: hit.container } : { kind: hit.kind };
  const c = hit.container;
  if ((c === 'mpegts' || c === 'm2ts') && live) return { kind: 'mpegts-live', container: c };
  if (c === 'flv' && live) return { kind: 'flv-live', container: c };
  return c ? { kind: 'progressive', container: c } : { kind: 'progressive' };
}

/**
 * Order: kind > mimeType > hints.filename extension > URL pathname extension > sniff > 'progressive'.
 * DRM does not change the kind (the engine rule routes DRM sources to Shaka); evidence is 'drm' only
 * when nothing else decided.
 */
export function classifySource(source: PlayerSource, sniff?: SniffSignature): Classification {
  const live = source.live;
  if (source.kind) {
    const fromName = source.hints?.filename ? EXT[extensionOf(source.hints.filename) ?? ''] : undefined;
    const fromUrl = EXT[extensionOf(urlPathname(source.url)) ?? ''];
    const container = fromName?.container ?? fromUrl?.container ?? sniff?.container;
    return container ? { kind: source.kind, container, evidence: 'kind' } : { kind: source.kind, evidence: 'kind' };
  }
  if (source.mimeType) {
    const base = source.mimeType.split(';')[0]!.trim().toLowerCase();
    const hit = MIME[base];
    if (hit) return { ...resolve(hit, live), evidence: 'mimeType' };
  }
  if (source.hints?.filename) {
    const hit = EXT[extensionOf(source.hints.filename) ?? ''];
    if (hit) return { ...resolve(hit, live), evidence: 'filename' };
  }
  const ext = extensionOf(urlPathname(source.url));
  if (ext) {
    const hit = EXT[ext];
    if (hit) return { ...resolve(hit, live), evidence: 'url-extension' };
  }
  if (sniff && (sniff.kind || sniff.container)) {
    return { ...resolve({ kind: sniff.kind, container: sniff.container }, live), evidence: 'sniff' };
  }
  if (ext) return { kind: 'progressive', evidence: 'url-extension' };
  return { kind: 'progressive', evidence: source.drm ? 'drm' : 'default' };
}
