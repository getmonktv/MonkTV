// Long loops on a host without a worker (React Native): the host passes `breathe`, which answers a promise when its
// thread needs a pause. Without it nothing changes: no pause, and the plain sort.

/** Asked often; a promise is awaited before going on. */
export type Breathe = () => Promise<void> | undefined;

/** Rows between two questions: few enough for the slowest step (cleaning a title) on a slow TV. */
const STEP = 64;
/** Runs sorted at once before they are merged. */
const RUN = 512;

/** `each(i)` for every i in [0, n), in order. */
export async function eachRow(n: number, each: (i: number) => void, breathe?: Breathe): Promise<void> {
  for (let i = 0; i < n; i++) {
    if (breathe && i % STEP === 0) { const p = breathe(); if (p) await p; }
    each(i);
  }
}

/** Sorts in place. `cmp` must order every two different elements (no ties), so the result is that of a plain sort. */
export async function sortRows(a: Uint32Array, cmp: (x: number, y: number) => number, breathe?: Breathe): Promise<Uint32Array> {
  if (!breathe || a.length <= RUN) return a.sort(cmp);
  const n = a.length;
  for (let lo = 0; lo < n; lo += RUN) {
    const p = breathe();
    if (p) await p;
    a.subarray(lo, Math.min(n, lo + RUN)).sort(cmp);
  }
  let from: Uint32Array = a, to: Uint32Array = new Uint32Array(n);
  for (let width = RUN; width < n; width *= 2) {
    for (let lo = 0; lo < n; lo += 2 * width) {
      const mid = Math.min(n, lo + width), hi = Math.min(n, lo + 2 * width);
      let i = lo, j = mid;
      for (let k = lo; k < hi; k++) {
        if ((k - lo) % STEP === 0) { const p = breathe(); if (p) await p; }
        to[k] = i < mid && (j >= hi || cmp(from[i]!, from[j]!) <= 0) ? from[i++]! : from[j++]!;
      }
    }
    [from, to] = [to, from];
  }
  if (from !== a) a.set(from);
  return a;
}
