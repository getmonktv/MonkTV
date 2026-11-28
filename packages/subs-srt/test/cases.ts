// Expectations for test/corpus/*.srt (files written by corpus/gen.mjs). Cue = [startMs, endMs, payload].
// `known-loss` marks a subsrt-ts gap documented in the README (reported upstream, never patched): the expectation records
// what the library does today, and the drop guard must surface it as a warning or a typed error.
export type Cue = [number, number, string];
export interface Case {
  file: string;
  note?: string;
  encoding?: string;
  /** Converted output: number of cues, first and last cue, lines that look like timings, dropped count (warning). */
  cues?: number;
  first?: Cue;
  last?: Cue;
  expected?: number;
  dropped?: number;
  /** The conversion rejects with UNSUPPORTED_SUBTITLE_FORMAT and this params.reason. */
  error?: 'parse' | 'encoding';
}

const HELLO: Cue = [1000, 2500, 'Hello there'];
const GREETING: Cue = [3000, 4000, 'General greeting'];
const ok2 = (file: string, note?: string): Case => ({ file, note, cues: 2, first: HELLO, last: GREETING, expected: 2 });

export const CASES: Case[] = [
  // R-srt cases (pkg-design/w3/R-srt.md), rewritten.
  ok2('lf-basic.srt'),
  ok2('crlf.srt'),
  ok2('utf8-bom.srt', 'bytes: TextDecoder strips the BOM (subsrt-ts alone drops cue 1)'),
  ok2('bom-crlf.srt'),
  ok2('cr-only.srt', 'fixed by line-ending normalisation (subsrt-ts alone: 0 cues)'),
  { file: 'missing-blank-line.srt', note: 'known-loss: cue 2 merged into cue 1 text', cues: 1, first: [1000, 2500, 'Hello there\n2\n00:00:03,000 → 00:00:04,000\nGeneral greeting'], last: [1000, 2500, 'Hello there\n2\n00:00:03,000 → 00:00:04,000\nGeneral greeting'], expected: 2, dropped: 1 },
  ok2('dot-ms.srt'),
  ok2('mixed-comma-dot.srt'),
  ok2('one-digit-hour.srt'),
  { file: 'hours-100-only.srt', note: 'known-loss: > 99 h dropped, nothing left', expected: 1, error: 'parse' },
  { file: 'hours-100-mixed.srt', note: 'known-loss: > 99 h dropped', cues: 1, first: [1000, 2000, 'Early'], last: [1000, 2000, 'Early'], expected: 2, dropped: 1 },
  { file: 'hours-25.srt', cues: 1, first: [90001000, 90002000, 'Next day'], last: [90001000, 90002000, 'Next day'], expected: 1 },
  { file: 'overlap.srt', cues: 2, first: [1000, 5000, 'Long one'], last: [2000, 3000, 'Short one'], expected: 2 },
  { file: 'end-before-start.srt', note: 'kept as is', cues: 2, first: [5000, 1000, 'Backwards'], last: [6000, 7000, 'Forwards'], expected: 2 },
  { file: 'negative-time.srt', note: 'negative cue dropped; not a timing line for the guard', cues: 1, first: [6000, 7000, 'Positive'], last: [6000, 7000, 'Positive'], expected: 1 },
  { file: 'html-tags.srt', note: '<i>/<b>/<u>/<font> kept raw (from caption.content)', cues: 1, first: [1000, 2000, '<i>slanted</i> <b>heavy</b> <u>under</u> <font color="#00ff00">green</font>'], last: [1000, 2000, '<i>slanted</i> <b>heavy</b> <u>under</u> <font color="#00ff00">green</font>'], expected: 1 },
  { file: 'ass-an8.srt', note: '{\\an8} and {\\i1} stripped', cues: 2, first: [1000, 2000, 'On top'], last: [3000, 4000, 'Tilted words'], expected: 2 },
  { file: 'multi-line.srt', cues: 1, first: [1000, 2000, 'first\nsecond\nthird'], last: [1000, 2000, 'first\nsecond\nthird'], expected: 1 },
  ok2('index-gaps.srt'),
  { file: 'missing-index.srt', note: 'known-loss: every cue dropped', expected: 2, error: 'parse' },
  { file: 'numeric-text-line.srt', cues: 2, first: [1000, 2500, '2049'], last: GREETING, expected: 2 },
  ok2('extra-blank-lines.srt'),
  ok2('trailing-garbage.srt'),
  ok2('garbage-block.srt'),
  ok2('no-trailing-newline.srt'),
  { file: 'coords.srt', note: 'known-loss: coordinate suffix drops the cue', cues: 1, first: GREETING, last: GREETING, expected: 2, dropped: 1 },
  { file: 'loose-arrow.srt', cues: 1, first: [1000, 2500, 'Tight arrow'], last: [1000, 2500, 'Tight arrow'], expected: 1 },
  { file: 'two-digit-ms.srt', note: 'documented: ,50 = 50 ms and ,5 = 5 ms (subsrt-ts reads the digits as milliseconds)', cues: 1, first: [1050, 2005, 'Short fractions'], last: [1050, 2005, 'Short fractions'], expected: 1 },
  { file: 'empty-cue-text.srt', note: 'documented: a cue without text is dropped', cues: 1, first: GREETING, last: GREETING, expected: 2, dropped: 1 },
  // Additions.
  ok2('index-trailing-blank.srt', 'trailing space / tab on index lines'),
  ok2('timing-trailing-space.srt'),
  ok2('trailing-nbsp.srt', 'NBSP after index, timing and text'),
  ok2('crlf-trailing-space.srt'),
  { file: 'utf16le-bom.srt', cues: 2, first: [1000, 2000, 'Café crème À bientôt'], last: [3000, 4000, 'Naïve → façade'], expected: 2 },
  { file: 'utf16be-bom.srt', cues: 2, first: [1000, 2000, 'Café crème À bientôt'], last: [3000, 4000, 'Naïve → façade'], expected: 2 },
  { file: 'windows-1252.srt', encoding: 'windows-1252', cues: 2, first: [1000, 2000, 'Café crème, 5 €'], last: [3000, 4000, 'It’s late'], expected: 2 },
  { file: 'arrow-in-text.srt', note: "'-->' in text becomes '→'", cues: 2, first: [1000, 2000, 'left → right'], last: [3000, 4000, '→'], expected: 2 },
  { file: 'leading-space-index.srt', note: 'known-loss: leading space before the index', cues: 1, first: HELLO, last: HELLO, expected: 2, dropped: 1 },
  { file: 'empty.srt', cues: 0, expected: 0 },
  { file: 'garbage-only.srt', expected: 0, error: 'parse' },
  { file: 'partial.srt', note: '3 of 10 cues lack an index', cues: 7, first: [1000, 2000, 'Line 1'], last: [19000, 20000, 'Line 10'], expected: 10, dropped: 3 },
];
