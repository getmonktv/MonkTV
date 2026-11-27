import { describe, expect, it } from 'vitest';
import { classifySource } from '../src/classify';
import type { PlayerSource } from '../src/types';

const cases: Array<[string, PlayerSource, string, string | undefined, string]> = [
  ['m3u8 ext', { url: 'https://a/x/master.m3u8?token=1' }, 'hls', undefined, 'url-extension'],
  ['mpd ext', { url: 'https://a/x/manifest.mpd' }, 'dash', undefined, 'url-extension'],
  ['mp4 ext', { url: 'https://a/v.mp4' }, 'progressive', 'mp4', 'url-extension'],
  ['mkv ext', { url: 'https://a/v.MKV' }, 'progressive', 'mkv', 'url-extension'],
  ['ts vod', { url: 'https://a/v.ts' }, 'progressive', 'mpegts', 'url-extension'],
  ['ts live', { url: 'https://a/live.ts', live: true }, 'mpegts-live', 'mpegts', 'url-extension'],
  ['m2ts', { url: 'https://a/v.m2ts' }, 'progressive', 'm2ts', 'url-extension'],
  ['flv live', { url: 'https://a/live.flv', live: true }, 'flv-live', 'flv', 'url-extension'],
  ['flv vod', { url: 'https://a/v.flv' }, 'progressive', 'flv', 'url-extension'],
  ['query never parsed', { url: 'https://a/dl?file=movie.m3u8' }, 'progressive', undefined, 'default'],
  ['extensionless', { url: 'https://debrid.example/dl/AbC123' }, 'progressive', undefined, 'default'],
  ['extensionless + filename', { url: 'https://debrid.example/dl/AbC123', hints: { filename: 'Movie.2020.mkv' } }, 'progressive', 'mkv', 'filename'],
  ['extensionless + filename ts live', { url: 'https://iptv/x/123', live: true, hints: { filename: 'ch.ts' } }, 'mpegts-live', 'mpegts', 'filename'],
  ['mime hls beats ext', { url: 'https://a/v.mp4', mimeType: 'application/x-mpegURL' }, 'hls', undefined, 'mimeType'],
  ['mime vnd.apple', { url: 'https://a/v', mimeType: 'application/vnd.apple.mpegurl' }, 'hls', undefined, 'mimeType'],
  ['mime dash', { url: 'https://a/v', mimeType: 'application/dash+xml' }, 'dash', undefined, 'mimeType'],
  ['mime mp2t live', { url: 'https://a/v', mimeType: 'video/mp2t', live: true }, 'mpegts-live', 'mpegts', 'mimeType'],
  ['mime mp2t vod', { url: 'https://a/v', mimeType: 'video/mp2t' }, 'progressive', 'mpegts', 'mimeType'],
  ['kind wins', { url: 'https://a/v.mp4', kind: 'hls', mimeType: 'video/mp4' }, 'hls', 'mp4', 'kind'],
  ['drm only', { url: 'https://a/v', drm: { systems: { clearkey: {} } } }, 'progressive', undefined, 'drm'],
];

describe('classifySource', () => {
  it.each(cases)('%s', (_n, src, kind, container, evidence) => {
    const r = classifySource(src);
    expect(r.kind).toBe(kind);
    expect(r.container).toBe(container);
    expect(r.evidence).toBe(evidence);
  });
  it('uses sniff only after extension/filename', () => {
    expect(classifySource({ url: 'https://a/dl/1' }, { kind: 'hls' })).toEqual({ kind: 'hls', evidence: 'sniff' });
    expect(classifySource({ url: 'https://a/dl/1', live: true }, { container: 'mpegts' })).toEqual({ kind: 'mpegts-live', container: 'mpegts', evidence: 'sniff' });
    expect(classifySource({ url: 'https://a/x.mp4' }, { kind: 'hls' }).kind).toBe('progressive');
  });
});
