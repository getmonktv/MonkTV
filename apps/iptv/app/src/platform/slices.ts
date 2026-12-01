// Long work on the thread that also answers the remote (native builds have no worker): it runs in slices, and between two
// slices the thread handles keys, timers and renders. No react-native import: tested in Node.
import type { ByteChunk, ByteReaderLike } from '@monktv/source-core';

/** Below one frame at 60 Hz, with room for the app's own work. */
export const SLICE_MS = 8;
/** What a parser gets at once: the slice cannot end inside it. */
export const SLICE_BYTES = 16_384;

/** Call it often; await what it answers. undefined = go on: there is no cost, not even a microtask. */
export type Breathe = () => Promise<void> | undefined;

export function createBreather(o: { now?(): number; next?(resume: () => void): void } = {}): Breathe {
  const now = o.now ?? (() => Date.now());
  // A timer, not a microtask: microtasks run before any key press or render.
  const next = o.next ?? ((resume) => { setTimeout(resume, 0); });
  let start = -Infinity, waiting: Promise<void> | undefined;
  return () => {
    // Work that runs side by side shares the slice and its pause.
    if (waiting) return waiting;
    // Time spent waiting for the network counts too: it cannot be told from one long piece of work, and a pause is cheap.
    if (now() - start < SLICE_MS) return undefined;
    waiting = new Promise<void>((resolve) => next(() => { waiting = undefined; start = now(); resolve(); }));
    return waiting;
  };
}

/** The same bytes in small pieces, with a pause when the slice is used up. */
export function slicedReader(body: ByteReaderLike, breathe: Breathe, max = SLICE_BYTES): ByteReaderLike {
  let rest: Uint8Array | undefined;
  return {
    async read(): Promise<ByteChunk> {
      const pause = breathe();
      if (pause) await pause;
      if (!rest || !rest.length) {
        const r = await body.read();
        if (r.done || !r.value) return r;
        rest = r.value;
      }
      const value = rest.length <= max ? rest : rest.subarray(0, max);
      rest = rest.length <= max ? undefined : rest.subarray(max);
      return { done: false, value };
    },
    cancel(reason?: unknown) { rest = undefined; return body.cancel(reason); },
  };
}
