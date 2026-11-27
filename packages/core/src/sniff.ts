import type { SniffSignature } from './classify';

const td = (b: Uint8Array, start: number, end: number): string => {
  let s = '';
  for (let i = start; i < Math.min(end, b.length); i++) s += String.fromCharCode(b[i]!);
  return s;
};

function skipBomAndSpace(b: Uint8Array): number {
  let i = 0;
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) i = 3;
  while (i < b.length && (b[i] === 0x20 || b[i] === 0x09 || b[i] === 0x0a || b[i] === 0x0d)) i++;
  return i;
}

/** Pure byte-signature detection. Content-Type is consulted only when no signature matched. */
export function detectSignature(bytes: Uint8Array, contentType?: string): SniffSignature {
  const b = bytes;
  const hasBom = b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf;
  const textStart = hasBom ? 3 : 0;
  if (td(b, textStart, textStart + 7) === '#EXTM3U') return { kind: 'hls' };
  if (b.length > 376 && b[0] === 0x47 && b[188] === 0x47 && b[376] === 0x47) return { container: 'mpegts' };
  if (b.length > 384 && b[4] === 0x47 && b[196] === 0x47 && b[388] === 0x47) return { container: 'm2ts' };
  if (td(b, 4, 8) === 'ftyp') return { container: 'mp4' };
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
    return { container: td(b, 0, 64).indexOf('webm') >= 0 ? 'webm' : 'mkv' };
  }
  if (td(b, 0, 3) === 'FLV') return { container: 'flv' };
  const start = skipBomAndSpace(b);
  const head = td(b, start, start + 512);
  if (head.indexOf('<MPD') >= 0 && (head.startsWith('<?xml') || head.startsWith('<MPD') || head.startsWith('<!--'))) {
    return { kind: 'dash' };
  }
  const lower = head.slice(0, 64).toLowerCase();
  if (lower.startsWith('<!doctype html') || lower.startsWith('<html')) return { notMedia: true };
  if (contentType) {
    const ct = contentType.split(';')[0]!.trim().toLowerCase();
    if (ct === 'text/html') return { notMedia: true };
    if (ct === 'application/vnd.apple.mpegurl' || ct === 'application/x-mpegurl') return { kind: 'hls' };
    if (ct === 'application/dash+xml') return { kind: 'dash' };
    if (ct === 'video/mp2t') return { container: 'mpegts' };
    if (ct === 'video/mp4') return { container: 'mp4' };
    if (ct === 'video/webm') return { container: 'webm' };
    if (ct === 'video/x-matroska') return { container: 'mkv' };
  }
  return {};
}
