// One minute ticker atom (DESIGN §5.5): a single timer updates "now"; only mounted (visible) rows subscribe.
// The timer runs only while at least one component subscribes.
import { useEffect } from 'react';
import { create } from 'zustand';

interface NowState { nowSec: number; skewMs: number }
export const useNowStore = create<NowState>(() => ({ nowSec: Math.floor(Date.now() / 1000), skewMs: 0 }));

let subscribers = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function tick() {
  const skew = useNowStore.getState().skewMs;
  const ms = Date.now() + skew;
  useNowStore.setState({ nowSec: Math.floor(ms / 1000) });
  // align to the next minute boundary
  timer = setTimeout(tick, 60_000 - (ms % 60_000));
}

/** Server clock skew (server − device, ms): applied to now-lines, progress and the HUD clock. */
export function setClockSkew(skewMs: number): void {
  useNowStore.setState({ skewMs, nowSec: Math.floor((Date.now() + skewMs) / 1000) });
}

/** Current time in epoch seconds (with skew), updated once per minute. */
export function useNowSec(): number {
  useEffect(() => {
    if (subscribers++ === 0) { if (timer) clearTimeout(timer); tick(); }
    return () => {
      if (--subscribers === 0 && timer) { clearTimeout(timer); timer = undefined; }
    };
  }, []);
  return useNowStore((s) => s.nowSec);
}

/** Forces a tick now (tests, resume from background). */
export function refreshNow(): void {
  const skew = useNowStore.getState().skewMs;
  useNowStore.setState({ nowSec: Math.floor((Date.now() + skew) / 1000) });
}
