// Test builds only (EXPO_PUBLIC_MONKTV_LAG=1): logs every time the JS thread did not answer for 100 ms or more, i.e. how
// long a key press would have waited, and the sync phase at that moment.
export function logLag(phase: () => string): void {
  const STEP = 20;
  let last = Date.now(), total = 0, worst = 0, n = 0;
  setInterval(() => {
    const now = Date.now(), late = now - last - STEP;
    last = now;
    if (late < 100) return;
    n++; total += late; worst = Math.max(worst, late);
    console.log(`LAG ${late} ms phase=${phase()} (n=${n} total=${total} worst=${worst})`);
  }, STEP);
}
