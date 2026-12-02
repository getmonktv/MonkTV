import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchSubtitle, SUB_MAX, sidecarTracks, toVtt } from '../src/subtitles';
import type { Subtitle } from '../src/types';

const sub: Subtitle = { url: 'http://subs/a.srt', label: 'Italiano', language: 'it', format: 'srt' };
/** fetch answers these bytes, and records how it was asked. */
const serve = (body: Uint8Array | string, status = 200) => {
  const f = vi.fn(async (_url: string, _init?: RequestInit) => new Response(body as BodyInit, { status }));
  vi.stubGlobal('fetch', f);
  return f;
};
const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('subtitle files', () => {
  it('are listed as x0…xN with their language', () => {
    expect(sidecarTracks([sub, { url: 'u', label: '', format: 'vtt' }])).toEqual([
      { id: 'x0', label: 'Italiano', language: 'it' },
      { id: 'x1', label: '' },
    ]);
    expect(sidecarTracks()).toEqual([]);
  });

  it('SubRip becomes WebVTT; WebVTT stays as it is', () => {
    expect(toVtt('﻿1\r\n00:00:01,500 --> 00:00:02,000\r\n{\\an8}Ciao\r\n')).toBe(
      'WEBVTT\n\n1\n00:00:01.500 --> 00:00:02.000\nCiao\n',
    );
    expect(toVtt('WEBVTT\n\n00:01.000 --> 00:02.000\nHi\n')).toBe('WEBVTT\n\n00:01.000 --> 00:02.000\nHi\n');
  });

  it('are fetched with no credentials and no referrer, and decoded as UTF-8', async () => {
    const f = serve('1\n00:00:01,000 --> 00:00:02,000\nPerché\n');
    expect(await fetchSubtitle(sub, new AbortController().signal)).toBe(
      'WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.000\nPerché\n',
    );
    expect(f.mock.calls[0]![1]).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
  });

  it('are decoded as Windows-1252 when they are not UTF-8, else as Latin-1 (Hermes has no such decoder)', async () => {
    const bytes = latin1('1\n00:00:01,000 --> 00:00:02,000\nPerchè \u0093sì\u0094\n');
    serve(bytes);
    expect(await fetchSubtitle(sub, new AbortController().signal)).toMatch(/Perchè “sì”\n$/);
    const Real = TextDecoder;
    vi.stubGlobal(
      'TextDecoder',
      class extends Real {
        constructor(label?: string, options?: TextDecoderOptions) {
          if (label === 'windows-1252') throw new RangeError('unsupported encoding');
          super(label, options);
        }
      },
    );
    serve(bytes);
    expect(await fetchSubtitle(sub, new AbortController().signal)).toMatch(/Perchè \u0093sì\u0094\n$/);
  });

  it('a refusal or a file over 5 MB rejects', async () => {
    serve('', 404);
    await expect(fetchSubtitle(sub, new AbortController().signal)).rejects.toThrow('HTTP 404');
    serve(new Uint8Array(SUB_MAX + 1));
    await expect(fetchSubtitle(sub, new AbortController().signal)).rejects.toThrow('too large');
  });
});
