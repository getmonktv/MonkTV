// @monktv/player-subs-srt: SRT → WebVTT converter on subsrt-ts@2.1.3 (DESIGN §1.5, judges' verdict J3).
// subsrt-ts is only ever loaded with a dynamic import() inside loadSrtConverter(), never statically, so the root
// entry stays tiny and the 5 kB library is fetched only when an SRT sidecar actually exists.
// Everything here is integration code around the documented default export (parse + build); the library is never patched.
import { makeError } from '@monktv/player-core';
import type { PlayerError, SubtitleInput } from '@monktv/player-core';

/** The documented default export of subsrt-ts (type only; erased at build time). */
export type Subsrt = typeof import('subsrt-ts').default;

/** Non-fatal: subsrt-ts kept fewer than 90 % of the timing lines found in the file. */
export interface SubtitleWarning { code: 'partial-parse'; dropped: number }
export interface SrtToVttResult {
  /** A WebVTT document, ready for `{ content: vtt, format: 'vtt' }`. */
  vtt: string;
  /** Cues written to `vtt`. */
  cues: number;
  /** Lines in the input that look like an SRT timing line (the drop-guard reference). */
  expected: number;
  warnings: SubtitleWarning[];
}
export interface SrtToVttOptions {
  /** WHATWG encoding label used when the bytes carry no BOM (e.g. 'windows-1252'). Default 'utf-8'. Ignored for strings. */
  encoding?: string;
}

let loading: Promise<Subsrt> | undefined;

/** The lazy `import('subsrt-ts')`, memoised (a failed load is retried on the next call). */
export function loadSrtConverter(): Promise<Subsrt> {
  if (!loading) {
    loading = import('subsrt-ts').then((m) => m.default, (e: unknown) => {
      loading = undefined;
      throw e;
    });
  }
  return loading;
}

const unsupported = (reason: 'encoding' | 'parse', message: string): PlayerError =>
  makeError('UNSUPPORTED_SUBTITLE_FORMAT', { fatal: false, scope: 'text', message, params: { format: 'srt', reason } });

/** Step 1: BOM sniff (EF BB BF / FF FE / FE FF), else the given label. TextDecoder strips the matching BOM itself. */
function decode(input: string | Uint8Array, encoding: string | undefined): string {
  // A string was decoded by someone else; a leftover U+FEFF is an encoding artefact, not content.
  if (typeof input === 'string') return input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const a = input[0];
  const b = input[1];
  const label = a === 0xef && b === 0xbb && input[2] === 0xbf ? 'utf-8'
    : a === 0xff && b === 0xfe ? 'utf-16le'
    : a === 0xfe && b === 0xff ? 'utf-16be'
    : encoding || 'utf-8';
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(label);
  } catch {
    throw unsupported('encoding', `subs-srt: this runtime's TextDecoder does not support the encoding '${label}'`);
  }
  return decoder.decode(input);
}

// Timing-line shape for the drop guard. Deliberately looser than subsrt-ts (any hour width, leading blanks, any suffix)
// so the cues it silently drops (> 99 h, coordinates, leading space, missing index/blank line) are still counted.
const TIMING = /^[ \t]*\d+:\d{1,2}:\d{1,2}(?:[.,]\d{1,3})?[ \t]*-->[ \t]*\d+:\d{1,2}:\d{1,2}/gm;
const ASS_OVERRIDE = /\{\\[^}]*\}/g;
const ARROW = /-->/g;
const BLANK_LINES = /\n\s*\n/g;

/** Step 4: cue payload from the raw `content` (never the tag-stripped `.text`), safe for a WebVTT cue. */
function payload(content: string): string {
  return content.replace(ASS_OVERRIDE, '').replace(ARROW, '→').replace(BLANK_LINES, '\n').trim();
}

/**
 * Converts an SRT file (bytes or text) to WebVTT. Rejects with a non-fatal `UNSUPPORTED_SUBTITLE_FORMAT` PlayerError:
 * `params.reason 'encoding'` for an encoding label this runtime cannot decode, `'parse'` when a non-empty file yields no cue.
 */
export async function srtToVtt(input: string | Uint8Array, o?: SrtToVttOptions): Promise<SrtToVttResult> {
  // Step 2: decoding-layer normalisation only. Line endings, then trailing space/tab/NBSP per line. Structure is never repaired.
  const text = decode(input, o && o.encoding).replace(/\r\n?/g, '\n').replace(/[ \t ]+$/gm, '');
  const expected = (text.match(TIMING) || []).length;
  const subsrt = await loadSrtConverter();
  // Step 3.
  const caps = subsrt.parse(text, { format: 'srt', eol: '\n' });
  let cues = 0;
  for (const c of caps) {
    if (c.type === 'caption') {
      c.text = payload(c.content);
      cues++;
    }
  }
  // Step 5: drop guard.
  if (cues === 0 && (expected > 0 || /\S/.test(text))) {
    throw unsupported('parse', `subs-srt: no SRT cue could be read (${expected} timing line(s) found)`);
  }
  const warnings: SubtitleWarning[] = cues < 0.9 * expected ? [{ code: 'partial-parse', dropped: expected - cues }] : [];
  const vtt = subsrt.build(caps, { format: 'vtt', eol: '\n' });
  return { vtt, cues, expected, warnings };
}

/** Converter shape proposed for the U1 `subtitleConverters` hook; exported, not registered anywhere. */
export const srtConverter = {
  formats: ['srt'] as const,
  async convert(text: string, sub: SubtitleInput): Promise<string> {
    return (await srtToVtt(text, { encoding: sub.encoding })).vtt;
  },
};
