// Streaming invariance: the same bytes split at every offset (2 chunks) and at random 3-7 chunk splits give identical
// rows, categories, extras, episodes and reports (UTF-8 sequences, CRLF pairs and the BOM are split too).
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { chunkFetch, comparable, enc, runSync } from './helpers';

const DIR = resolve(dirname(fileURLToPath(import.meta.url)), 'corpus');
const read = (f: string): string => readFileSync(resolve(DIR, f), 'utf8');
const BASE = 'http://cdn.example.test/lists/dir/list.m3u';

// ≈ 5 kB: BOM + CRLF first, then quotes, commas, VLC options, duplicates, catch-up, Xtream shapes, Unicode, KODIPROP.
const TEXT = [
  '07-bom-crlf-header.m3u', '02-single-and-raw-quotes.m3u', '03-commas.m3u', '09-extvlcopt-before-after.m3u', '10-duplicates.m3u',
  '14-catchup.m3u', '17-xtream-shapes.m3u', '15-kodiprop-extgrp-exthttp.m3u', '08-pipe-headers.m3u', '16-shift-chno-nospace-schemes.m3u', '11-missing-url.m3u',
].map(read).join('') + '#EXTINF:-1 tvg-id="uni.x" group-title="Ελληνικά 日本",Κανάλι 🎬 Ένα\r\nhttp://cdn.example.test/a/x.ts';
const BYTES = enc(TEXT);

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const split = (b: Uint8Array, cuts: number[]): Uint8Array[] => {
  const out: Uint8Array[] = [];
  let prev = 0;
  for (const c of cuts) { out.push(b.subarray(prev, c)); prev = c; }
  out.push(b.subarray(prev));
  return out;
};

const runChunks = (chunks: Uint8Array[]) => runSync({ url: BASE }, chunkFetch(() => chunks), { episodes: true });

describe('chunk boundaries', () => {
  it('the test file is about 5 kB and contains multi-byte UTF-8, a BOM and CRLF', () => {
    expect(BYTES.length).toBeGreaterThan(4500);
    expect(BYTES.length).toBeLessThan(6500);
    expect(BYTES[0]).toBe(0xef);
    expect(TEXT).toContain('\r\n');
  });

  it('every byte offset (2 chunks) yields identical output', async () => {
    const ref = JSON.stringify(comparable(await runChunks([BYTES])));
    expect(JSON.parse(ref).rows.live.length).toBeGreaterThan(20);
    let mismatches = 0;
    for (let i = 1; i < BYTES.length; i++) {
      const got = JSON.stringify(comparable(await runChunks(split(BYTES, [i]))));
      if (got !== ref) { mismatches++; if (mismatches < 3) expect(got, `split at byte ${i}`).toBe(ref); }
    }
    expect(mismatches).toBe(0);
  }, 120_000);

  it('random 3-7 chunk splits yield identical output', async () => {
    const ref = JSON.stringify(comparable(await runChunks([BYTES])));
    const rnd = mulberry32(42);
    for (let run = 0; run < 300; run++) {
      const n = 3 + Math.floor(rnd() * 5);
      const cuts = new Set<number>();
      while (cuts.size < n - 1) cuts.add(1 + Math.floor(rnd() * (BYTES.length - 1)));
      const sorted = Array.from(cuts).sort((a, b) => a - b);
      const got = JSON.stringify(comparable(await runChunks(split(BYTES, sorted))));
      expect(got, `cuts ${sorted.join(',')}`).toBe(ref);
    }
  }, 120_000);

  it('the in-memory text path (file sources) matches the byte path', async () => {
    const a = JSON.stringify(comparable(await runChunks([BYTES])));
    const b = JSON.stringify(comparable(await runSync({ text: TEXT, url: BASE }, chunkFetch(() => []), { episodes: true })));
    expect(b).toBe(a);
  });
});
