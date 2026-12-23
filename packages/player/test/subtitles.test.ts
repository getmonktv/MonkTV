import { afterEach, describe, expect, it, vi } from 'vitest';
import { cueAt, FileLine, fetchSubtitle, parseVtt, SUB_MAX, sidecarTracks, toVtt } from '../src/subtitles';
import { cueTimer } from '../src/web/engine';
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
  it('are listed as x0…xN with their language and who gives them', () => {
    expect(
      sidecarTracks([
        { ...sub, from: 'OpenSubtitles v3' },
        { url: 'u', label: '', format: 'vtt' },
      ]),
    ).toEqual([
      { id: 'x0', label: 'Italiano', language: 'it', from: 'OpenSubtitles v3' },
      { id: 'x1', label: '', from: '' },
    ]);
    expect(sidecarTracks()).toEqual([]);
  });

  it('SubRip becomes WebVTT; WebVTT stays as it is', () => {
    expect(toVtt('﻿1\r\n00:00:01,500 --> 00:00:02,000\r\n{\\an8}Ciao\r\n')).toBe(
      'WEBVTT\n\n1\n00:00:01.500 --> 00:00:02.000\nCiao\n',
    );
    expect(toVtt('WEBVTT\n\n00:01.000 --> 00:02.000\nHi\n')).toBe('WEBVTT\n\n00:01.000 --> 00:02.000\nHi\n');
  });

  it('WebVTT becomes cues in seconds, in time order, without markup, notes or empty cues', () => {
    expect(
      parseVtt(
        'WEBVTT\n\nNOTE a note\n\n2\n01:02:03.5 --> 01:02:04,250\n<i>Two</i>\nlines\n\n' +
          '00:01.000 --> 00:02.000 line:90%\nOne\n\n00:03.000 --> 00:04.000\n<b></b>\n',
      ),
    ).toEqual([
      { start: 1, end: 2, text: 'One' },
      { start: 3723.5, end: 3724.25, text: 'Two\nlines' },
    ]);
    expect(parseVtt(toVtt('1\r\n00:00:01,500 --> 00:00:02,000\r\nCiao\r\n'))).toEqual([
      { start: 1.5, end: 2, text: 'Ciao' },
    ]);
  });

  it("decodes WebVTT's character references once, after the tags are gone", () => {
    const cue = (t: string) => parseVtt(`WEBVTT\n\n00:01.000 --> 00:02.000\n${t}\n`)[0]?.text;
    expect(cue('Tom &amp; Jerry')).toBe('Tom & Jerry');
    expect(cue('a &lt;b&gt; <i>c</i>')).toBe('a <b> c');
    expect(cue('&amp;lt; &#233;&#xE8;&nbsp;&lrm;x &bogus;')).toBe('&lt; éè\u00a0\u200ex &bogus;');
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

describe('the web subtitle delay (cueTimer)', () => {
  const cue = (s: number) => ({ startTime: s, endTime: s + 1 }) as unknown as TextTrackCue;
  const track = (starts: number[]) =>
    ({ mode: 'disabled', cues: starts.map(cue) }) as unknown as TextTrack & {
      mode: string;
      cues: TextTrackCue[];
    };
  const starts = (t: { cues: TextTrackCue[] }) => t.cues.map((c) => c.startTime);
  const setup = () => {
    const a = track([10, 20]);
    const b = track([15, 25]); // as many cues as a: two languages of one film
    const v = { textTracks: Object.assign([a, b], { length: 2 }) } as unknown as HTMLVideoElement;
    return { a, b, timer: cueTimer(v) };
  };

  it('moves the shown track only, from each cue’s own times', () => {
    const { a, b, timer } = setup();
    a.mode = 'showing';
    timer.setDelay(1);
    expect(starts(a)).toEqual([11, 21]);
    expect(a.cues[0]!.endTime).toBe(12);
    expect(starts(b)).toEqual([15, 25]);
    timer.setDelay(-0.5);
    expect(starts(a)).toEqual([9.5, 19.5]);
  });

  it('a track switch with as many cues, and a delay changed while a track was hidden', () => {
    const { a, b, timer } = setup();
    a.mode = 'showing';
    timer.setDelay(1);
    a.mode = 'disabled';
    b.mode = 'showing';
    timer.apply(); // selectText
    expect(starts(b)).toEqual([16, 26]);
    b.mode = 'disabled';
    timer.setDelay(2); // nothing shown
    timer.setDelay(0);
    a.mode = 'showing';
    timer.apply();
    expect(starts(a)).toEqual([10, 20]); // not left at +1
    timer.setDelay(2);
    a.mode = 'disabled';
    b.mode = 'showing';
    timer.apply();
    expect(starts(b)).toEqual([17, 27]);
  });

  it('cues added and dropped while it plays (as many as before) are moved at the next check', () => {
    const { a, timer } = setup();
    a.mode = 'showing';
    timer.setDelay(1);
    a.cues.shift();
    a.cues.push(cue(30));
    timer.apply(); // timeupdate
    expect(starts(a)).toEqual([21, 31]);
  });
});

describe('cueAt', () => {
  const cues = [
    { start: 1, end: 2, text: 'a' },
    { start: 5, end: 6, text: 'b' },
  ];
  it('gives the line at a time and its next change', () => {
    expect(cueAt(cues, 0)).toEqual({ text: '', edge: 1 });
    expect(cueAt(cues, 1.5)).toEqual({ text: 'a', edge: 2 });
    expect(cueAt(cues, 3)).toEqual({ text: '', edge: 5 });
    expect(cueAt(cues, 7)).toEqual({ text: '' });
  });

  it('shows cues that overlap together, each for its own time', () => {
    const two = [
      { start: 10, end: 14, text: 'First' },
      { start: 11, end: 13, text: 'Second' },
    ];
    expect(cueAt(two, 10)).toEqual({ text: 'First', edge: 11 });
    expect(cueAt(two, 12)).toEqual({ text: 'First\nSecond', edge: 13 });
    expect(cueAt(two, 13.5)).toEqual({ text: 'First', edge: 14 });
  });
});

describe('FileLine', () => {
  const SRT = ['a', 'b', 'c', 'd'].map((t, i) => `00:00:0${i + 1},000 --> 00:00:0${i + 2},000\n${t}\n`).join('\n');
  const playing = async (rate: number) => {
    serve(SRT);
    const shown: string[] = [];
    const line = new FileLine((t) => shown.push(t));
    line.load(sub);
    await vi.waitFor(() => expect(shown.length).toBe(2)); // cleared, then read
    vi.useFakeTimers();
    line.set({ paused: false, rate });
    line.at(1);
    return { line, last: () => shown[shown.length - 1] };
  };
  afterEach(() => vi.useRealTimers());

  it('brings the next cue between two time reports, and stops with a picture that buffers', async () => {
    const { line, last } = await playing(1);
    expect(last()).toBe('a');
    vi.advanceTimersByTime(1010);
    expect(last()).toBe('b');
    vi.advanceTimersByTime(20_000); // no report: the picture waits
    expect(last()).toBe('c');
    line.at(4);
    expect(last()).toBe('d');
    line.stop();
  });

  it('changes on time at another speed', async () => {
    const { line, last } = await playing(2);
    vi.advanceTimersByTime(510);
    expect(last()).toBe('b');
    line.stop();
  });
});
