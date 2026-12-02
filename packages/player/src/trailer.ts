// The trailer runner: YouTube's rules and the one-video rule, once for both drivers (DOM on the web, a WebView on
// phones). A driver is one YouTube embedded player; this decides when it loads, shows, plays and goes.
import type { Platform } from '@monktv/platform/types';
import type { Playback, TrailerEnd, TrailerProps } from './types';

/** What a driver reports. `error` carries YouTube's code (2, 5, 100, 101, 150, 152, 153). */
export type DriverEvent = { type: 'ready' } | { type: 'playing' } | { type: 'ended' } | { type: 'error'; code: number };

/** One YouTube player. Nothing touches the network before `load`. */
export interface Driver {
  /** Creates the player with `id` cued and invisible; 'ready' once it is cued. */
  load(id: string, muted: boolean): void;
  /** Shows the player (a 200 ms fade where animations are on). */
  reveal(): void;
  play(): void;
  /** Cues `id` in the same player; 'ready' again once it is cued. */
  next(id: string): void;
  mute(on: boolean): void;
  /** Removes the player; resolves once it and its requests are gone. */
  destroy(): Promise<void>;
}

/** Failure limits, not waits: YouTube unreachable, a browser too old for its player, a video that never starts. */
export const READY_MS = 15_000;
export const PLAY_MS = 15_000;
/** YouTube's minimum player viewport (Required Minimum Functionality). */
const MIN = 200;
/** Removed, private, embedding disabled: the next id may play. */
const NEXT = [100, 101, 150];
/** Player configuration (no Referer): every trailer fails on this device, so none is tried again this run. */
const REFUSED = [152, 153];
let refusedHere = false;

export interface Run {
  mute(on: boolean): void;
  /** The component unmounts: the trailer stops and reports nothing. */
  stop(): void;
}

export function runTrailer(
  p: Pick<TrailerProps, 'ids' | 'width' | 'height' | 'muted'> & { onState(s: 'playing' | TrailerEnd): void },
  make: (on: (e: DriverEvent) => void) => Driver,
  playback: Pick<Playback, 'lend'>,
  platform: Pick<Platform, 'onVisibility'>,
): Run {
  let over: Promise<void> | undefined;
  let loaded = false,
    playing = false,
    muted = p.muted,
    at = 0;
  let lease: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = (ms: number) => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => void end('failed'), ms);
  };
  let unwatch = () => undefined as void;

  const driver = make((e) => {
    if (over) return;
    if (e.type === 'ready') {
      driver.reveal();
      arm(PLAY_MS);
      const go = () => {
        if (!over) driver.play();
      };
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go);
      else setTimeout(go, 0);
    } else if (e.type === 'playing') {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      if (!playing) p.onState('playing');
      playing = true;
    } else if (e.type === 'ended') void end('ended');
    else if (NEXT.indexOf(e.code) >= 0 && at + 1 < p.ids.length) {
      driver.next(p.ids[++at]!);
      arm(READY_MS);
    } else {
      if (REFUSED.indexOf(e.code) >= 0) refusedHere = true;
      void end('failed');
    }
  });

  /** Every end: timers off, the player gone, the video given back, then one report (none on unmount). */
  function end(why: TrailerEnd | undefined): Promise<void> {
    if (over) return over;
    if (timer !== undefined) clearTimeout(timer);
    unwatch();
    over = (async () => {
      if (loaded) await driver.destroy().catch(() => undefined);
      lease?.();
      if (why) p.onState(why);
    })();
    return over;
  }

  void (async () => {
    if (p.width < MIN || p.height < MIN || refusedHere || !p.ids.length) return end('failed');
    const got = await playback.lend(() => end('stopped'));
    if (over) return got?.();
    if (!got) return end('failed'); // something plays or opens, here or in another tab
    lease = got;
    unwatch = platform.onVisibility((v) => {
      if (!v) void end('stopped');
    });
    loaded = true;
    arm(READY_MS);
    driver.load(p.ids[0]!, muted);
  })();

  return {
    mute(on) {
      muted = on;
      if (loaded && !over) driver.mute(on);
    },
    stop: () => void end(undefined),
  };
}

