import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { loadSrtConverter, srtConverter, srtToVtt } from '../src/index';
import { CASES, type Cue } from './cases';

const corpus = (file: string): Uint8Array => new Uint8Array(readFileSync(new URL(`./corpus/${file}`, import.meta.url)));

const TS = /^(\d{2,}):([0-5]\d):([0-5]\d)\.(\d{3})$/;
const ms = (t: string): number => {
  const m = TS.exec(t);
  if (!m) throw new Error(`bad WebVTT timestamp '${t}'`);
  return ((Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 + Number(m[4]);
};

/**
 * Strict structural WebVTT check for what srtToVtt emits: the `WEBVTT` header and a blank line, then blocks of
 * [identifier without '-->'] + `HH:MM:SS.mmm --> HH:MM:SS.mmm` + non-empty payload lines without '-->'. Returns the cues.
 */
function checkVtt(vtt: string): Cue[] {
  expect(vtt.startsWith('WEBVTT\n\n')).toBe(true);
  expect(vtt).not.toMatch(/\r/);
  const body = vtt.slice('WEBVTT\n\n'.length);
  if (body === '') return [];
  expect(body.endsWith('\n\n')).toBe(true);
  const cues: Cue[] = [];
  for (const block of body.slice(0, -2).split('\n\n')) {
    const lines = block.split('\n');
    let i = 0;
    if (!lines[0]!.includes('-->')) i = 1; // cue identifier
    const timing = /^(\S+) --> (\S+)$/.exec(lines[i] ?? '');
    if (!timing) throw new Error(`block without a timing line: ${JSON.stringify(block)}`);
    const payload = lines.slice(i + 1);
    for (const l of payload) {
      expect(l).not.toContain('-->');
      expect(l).not.toBe('');
    }
    cues.push([ms(timing[1]!), ms(timing[2]!), payload.join('\n')]);
  }
  return cues;
}

describe('srtToVtt corpus', () => {
  it('covers every corpus file', () => {
    const files = readdirSync(new URL('./corpus/', import.meta.url)).filter((f) => f.endsWith('.srt')).sort();
    expect(CASES.map((c) => c.file).sort()).toEqual(files);
    expect(files.length).toBeGreaterThanOrEqual(41);
  });

  for (const c of CASES) {
    it(`${c.file}${c.note ? ` (${c.note})` : ''}`, async () => {
      const run = srtToVtt(corpus(c.file), c.encoding ? { encoding: c.encoding } : undefined);
      if (c.error) {
        await expect(run).rejects.toMatchObject({
          code: 'UNSUPPORTED_SUBTITLE_FORMAT', fatal: false, scope: 'text', params: { reason: c.error },
        });
        return;
      }
      const r = await run;
      const cues = checkVtt(r.vtt);
      expect(r.cues).toBe(c.cues);
      expect(cues.length).toBe(c.cues);
      expect(r.expected).toBe(c.expected);
      expect(r.warnings).toEqual(c.dropped ? [{ code: 'partial-parse', dropped: c.dropped }] : []);
      if (c.first) expect(cues[0]).toEqual(c.first);
      if (c.last) expect(cues[cues.length - 1]).toEqual(c.last);
    });
  }
});

describe('srtToVtt input forms', () => {
  it('string input gives the same result as bytes, and a leftover U+FEFF is ignored', async () => {
    const text = new TextDecoder().decode(corpus('crlf.srt'));
    const fromBytes = await srtToVtt(corpus('crlf.srt'));
    expect(await srtToVtt(text)).toEqual(fromBytes);
    expect(await srtToVtt('﻿' + text)).toEqual(fromBytes);
  });

  it('a BOM wins over the encoding option', async () => {
    const r = await srtToVtt(corpus('utf16le-bom.srt'), { encoding: 'windows-1252' });
    expect(checkVtt(r.vtt)[0]![2]).toBe('Café crème À bientôt');
  });

  it('windows-1252 bytes without the option decode as UTF-8 (replacement chars, still 2 cues)', async () => {
    const r = await srtToVtt(corpus('windows-1252.srt'));
    expect(r.cues).toBe(2);
    expect(checkVtt(r.vtt)[0]![2]).toContain('�');
  });

  it('an unsupported encoding label rejects with reason "encoding"', async () => {
    await expect(srtToVtt(corpus('lf-basic.srt'), { encoding: 'x-not-an-encoding' })).rejects.toMatchObject({
      code: 'UNSUPPORTED_SUBTITLE_FORMAT', fatal: false, category: 'protocol', recovery: 'none', params: { format: 'srt', reason: 'encoding' },
    });
  });

  it('an empty file is an empty WebVTT document', async () => {
    expect(await srtToVtt('')).toEqual({ vtt: 'WEBVTT\n\n', cues: 0, expected: 0, warnings: [] });
    expect(await srtToVtt(' \n\t\n')).toEqual({ vtt: 'WEBVTT\n\n', cues: 0, expected: 0, warnings: [] });
  });

  it('the warning threshold is 90 % of the timing lines', async () => {
    const block = (i: number, idx = true) => `${idx ? `${i}\n` : ''}00:00:${String(i).padStart(2, '0')},000 --> 00:00:${String(i).padStart(2, '0')},500\nx${i}\n`;
    const ten = (missing: number[]) => Array.from({ length: 10 }, (_, k) => block(k + 1, !missing.includes(k + 1))).join('\n');
    expect((await srtToVtt(ten([5]))).warnings).toEqual([]); // 9 of 10 = 90 %
    expect((await srtToVtt(ten([5, 6]))).warnings).toEqual([{ code: 'partial-parse', dropped: 2 }]);
  });
});

describe('srtConverter (proposed U1 shape)', () => {
  it('converts text to WebVTT', async () => {
    expect(srtConverter.formats).toEqual(['srt']);
    const text = new TextDecoder().decode(corpus('html-tags.srt'));
    const vtt = await srtConverter.convert(text, { content: text, format: 'srt' });
    expect(vtt).toBe((await srtToVtt(text)).vtt);
    expect(checkVtt(vtt)).toHaveLength(1);
  });

  it('propagates the typed parse error', async () => {
    await expect(srtConverter.convert('garbage', { content: 'garbage', format: 'srt' })).rejects.toMatchObject({
      code: 'UNSUPPORTED_SUBTITLE_FORMAT', params: { reason: 'parse' },
    });
  });
});

describe('lazy loading', () => {
  it('loadSrtConverter resolves the subsrt-ts default export once', async () => {
    const a = loadSrtConverter();
    expect(loadSrtConverter()).toBe(a);
    const lib = await a;
    expect(typeof lib.parse).toBe('function');
    expect(typeof lib.build).toBe('function');
  });

  it('dist/index.js references subsrt-ts only through a dynamic import()', () => {
    const file = new URL('../dist/index.js', import.meta.url);
    expect(existsSync(file), 'run `pnpm --filter @monktv/player-subs-srt build` first').toBe(true);
    const src = readFileSync(file, 'utf8');
    expect(src).not.toMatch(/from\s*["']subsrt-ts/);
    expect(src).not.toMatch(/\bimport\s*["']subsrt-ts/);
    expect(src).not.toMatch(/subsrt-ts\/dist/);
    expect(src).toMatch(/\bimport\s*\(\s*["']subsrt-ts["']\s*\)/);
  });
});

describe('performance', () => {
  function bigSrt(n: number): string {
    const p = (v: number, l = 2) => String(v).padStart(l, '0');
    const ts = (t: number) => `${p(Math.floor(t / 3600000))}:${p(Math.floor(t / 60000) % 60)}:${p(Math.floor(t / 1000) % 60)},${p(t % 1000, 3)}`;
    let s = '';
    for (let i = 0; i < n; i++) {
      const a = i * 2000;
      s += `${i + 1}\r\n${ts(a)} --> ${ts(a + 1500)}\r\n<i>Line ${i} first</i>\r\nsecond line ${i} {\\an8}\r\n\r\n`;
    }
    return s;
  }

  it('converts a 10k-cue file (target < 100 ms at 1x, asserted < 300 ms)', async () => {
    const bytes = new TextEncoder().encode(bigSrt(10_000));
    await loadSrtConverter(); // the chunk load is not part of the conversion budget
    await srtToVtt(bytes.subarray(0, 4096)); // warm the JIT on a small slice
    const times: number[] = [];
    let last: Awaited<ReturnType<typeof srtToVtt>> | undefined;
    for (let k = 0; k < 5; k++) {
      const t0 = performance.now();
      last = await srtToVtt(bytes);
      times.push(performance.now() - t0);
    }
    const first = times[0]!;
    const median = [...times].sort((x, y) => x - y)[2]!;
    console.log(`subs-srt perf: 10k cues, ${(bytes.length / 1024).toFixed(0)} KiB: first ${first.toFixed(1)} ms, median of 5 ${median.toFixed(1)} ms`);
    expect(last!.cues).toBe(10_000);
    expect(last!.expected).toBe(10_000);
    expect(last!.warnings).toEqual([]);
    const cues = checkVtt(last!.vtt);
    expect(cues[9_999]).toEqual([19_998_000, 19_999_500, '<i>Line 9999 first</i>\nsecond line 9999']);
    expect(first).toBeLessThan(300);
  });
});
