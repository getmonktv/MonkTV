// Structural access to host globals that are not part of the ES lib (no DOM lib in this package). Every access happens
// at call time, never at import time, so the module imports in plain Node and in workers. Chrome 68 has all of these.
import type { AbortSignalLike } from './types';

export interface AbortControllerLike { readonly signal: AbortSignalLike; abort(reason?: unknown): void }
interface TextDecoderLike { decode(input?: Uint8Array, o?: { stream?: boolean }): string }

declare const AbortController: (new () => AbortControllerLike) | undefined;
declare const TextDecoder: (new (label?: string) => TextDecoderLike) | undefined;
declare const setTimeout: (fn: () => void, ms: number) => unknown;
declare const clearTimeout: (h: unknown) => void;

export type SetTimeoutLike = (fn: () => void, ms: number) => unknown;
export type ClearTimeoutLike = (h: unknown) => void;

export const hostSetTimeout: SetTimeoutLike = (fn, ms) => setTimeout(fn, ms);
export const hostClearTimeout: ClearTimeoutLike = (h) => clearTimeout(h);

export function newAbortController(): AbortControllerLike | undefined {
  return typeof AbortController === 'function' ? new AbortController() : undefined;
}

export function newTextDecoder(): TextDecoderLike | undefined {
  return typeof TextDecoder === 'function' ? new TextDecoder('utf-8') : undefined;
}

/** Concatenates byte chunks into one buffer. */
export function concatBytes(chunks: readonly Uint8Array[], total?: number): Uint8Array {
  if (chunks.length === 1) return chunks[0] as Uint8Array;
  let n = total ?? 0;
  if (total === undefined) for (const c of chunks) n += c.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

/** UTF-8 decode (BOM stripped by TextDecoder). */
export function decodeUtf8(u8: Uint8Array): string {
  const d = newTextDecoder();
  if (!d) throw new Error('TextDecoder is not available in this runtime');
  return d.decode(u8);
}
