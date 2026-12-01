import { describe, expect, it } from 'vitest';
import { detectSignature } from '../src/sniff';

const enc = (s: string) => new TextEncoder().encode(s);
const bytes = (...parts: Array<number[] | string>) => {
  const arrs = parts.map((p) => (typeof p === 'string' ? enc(p) : Uint8Array.from(p)));
  const out = new Uint8Array(arrs.reduce((n, a) => n + a.length, 0));
  let o = 0;
  for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
};

describe('detectSignature', () => {
  it('hls with and without BOM', () => {
    expect(detectSignature(enc('#EXTM3U\n#EXT-X-VERSION:3'))).toEqual({ kind: 'hls' });
    expect(detectSignature(bytes([0xef, 0xbb, 0xbf], '#EXTM3U\n'))).toEqual({ kind: 'hls' });
  });
  it('mpegts sync bytes at 0/188/376', () => {
    const b = new Uint8Array(564);
    b[0] = b[188] = b[376] = 0x47;
    expect(detectSignature(b)).toEqual({ container: 'mpegts' });
    b[188] = 0;
    expect(detectSignature(b)).toEqual({});
  });
  it('dash with prolog', () => {
    expect(detectSignature(enc('<?xml version="1.0"?>\n<MPD xmlns="urn:mpeg:dash:schema:mpd:2011">'))).toEqual({ kind: 'dash' });
    expect(detectSignature(bytes([0xef, 0xbb, 0xbf], '<MPD>'))).toEqual({ kind: 'dash' });
  });
  it('mp4 ftyp', () => expect(detectSignature(bytes([0, 0, 0, 0x20], 'ftypisom'))).toEqual({ container: 'mp4' }));
  it('mkv vs webm doctype', () => {
    expect(detectSignature(bytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x88], 'matroska'))).toEqual({ container: 'mkv' });
    expect(detectSignature(bytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x84], 'webm'))).toEqual({ container: 'webm' });
  });
  it('flv', () => expect(detectSignature(bytes('FLV', [1, 5]))).toEqual({ container: 'flv' }));
  it('html is not media', () => {
    expect(detectSignature(enc('  \n<!DOCTYPE html><html>'))).toEqual({ notMedia: true });
    expect(detectSignature(enc('<HTML><body>login'))).toEqual({ notMedia: true });
  });
  it('content-type only when nothing matched', () => {
    expect(detectSignature(enc('garbage'), 'application/vnd.apple.mpegurl')).toEqual({ kind: 'hls' });
    expect(detectSignature(enc('#EXTM3U'), 'text/html')).toEqual({ kind: 'hls' });
    expect(detectSignature(enc('xx'), 'text/html; charset=utf-8')).toEqual({ notMedia: true });
  });
});
