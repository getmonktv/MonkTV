// @tuo/player-subs-srt: SRT → WebVTT converter, lazily loading subsrt-ts@2.1.3 (DESIGN §1.5). Skeleton (w0-scaffold).
// subsrt-ts is only ever loaded with a dynamic import() inside srtToVtt, never statically.
import type { SubtitleInput } from '@tuo/player-core';

export interface SubtitleWarning { code: 'partial-parse'; dropped: number }
export interface SrtToVttResult { vtt: string; cues: number; expected: number; warnings: SubtitleWarning[] }

export function srtToVtt(input: string | Uint8Array, o?: { encoding?: string }): Promise<SrtToVttResult> {
  void input; void o;
  throw new Error('not implemented: srtToVtt');
}

/** The lazy `import('subsrt-ts')`. */
export function loadSrtConverter(): Promise<unknown> {
  throw new Error('not implemented: loadSrtConverter');
}

/** Converter shape proposed for the U1 `subtitleConverters` hook; exported, not registered anywhere. */
export const srtConverter = {
  formats: ['srt'] as const,
  convert(text: string, sub: SubtitleInput): Promise<string> {
    void text; void sub;
    throw new Error('not implemented: srtConverter.convert');
  },
};
