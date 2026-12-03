// The trailer runner: YouTube's rules and the one-video rule, once for every driver (DOM on the web, a WebView on
// phones, and on phones first the device's own player when the stream can be had: native/direct.ts). A driver is one
// player; this decides when it loads, shows, plays, falls back and goes.
import type { Platform } from '@monktv/platform/types';
import type { Playback, TrailerEnd, TrailerProps } from './types';

/** What a driver reports. `error` carries YouTube's code (2, 5, 100, 101, 150, 152, 153); the direct driver only -1
 *  (no stream, or its player failed). */
export type DriverEvent = { type: 'ready' } | { type: 'playing' } | { type: 'ended' } | { type: 'error'; code: number };

/** One player. Nothing touches the network before `load`. */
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
export type MakeDriver = (on: (e: DriverEvent) => void) => Driver;

/** Failure limits, not waits: YouTube unreachable, a browser too old for its player, a video that never starts. */
export const READY_MS = 15_000;
export const PLAY_MS = 15_000;
/** YouTube's minimum player viewport (Required Minimum Functionality). */
const MIN = 200;
/** Removed, private, embedding disabled: the next id may play. */
const NEXT = [100, 101, 150];
/** Player configuration (no Referer): YouTube's player fails every trailer on this device, so it is not tried again
 *  this run. */
const REFUSED = [152, 153];
/** A limit ran out. */
const LATE = -2;
let refusedHere = false;

export interface Run {
  mute(on: boolean): void;
  /** The component unmounts: the trailer stops and reports nothing. */
  stop(): void;
}

/**
 * `embed` is YouTube's player. `direct`, where given, plays first; when it fails before playing (no stream, the
 * player's error, a limit), the old player is destroyed and the same id goes to `embed`, whose own codes then say
 * whether the video is gone. A removed or blocked id (100, 101, 150) moves to the next id in the same driver.
 */
export function runTrailer(
  p: Pick<TrailerProps, 'ids' | 'width' | 'height' | 'muted'> & { onState(s: 'playing' | TrailerEnd): void },
  embed: MakeDriver,
  playback: Pick<Playback, 'lend'>,
  platform: Pick<Platform, 'onVisibility'>,
  direct?: MakeDriver,
): Run {
  let over: Promise<void> | undefined;
  /** The loaded driver; `going` is one being destroyed before the next loads. */
  let driver: Driver | undefined;
  let going: Promise<void> = Promise.resolve();
  let fallback = false;
  let playing = false,
    muted = p.muted,
    at = 0;
  let lease: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = (ms: number) => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => fail(LATE), ms);
  };
  let unwatch = () => undefined as void;

  function start(make: MakeDriver, id: string): void {
    const d: Driver = make((e) => {
      if (!over && driver === d) handle(d, e);
    });
    driver = d;
    fallback = make === direct && !refusedHere;
    arm(READY_MS);
    d.load(id, muted);
  }

  function handle(d: Driver, e: DriverEvent): void {
    if (e.type === 'ready') {
      d.reveal();
      arm(PLAY_MS);
      const go = () => {
        if (!over && driver === d) d.play();
      };
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go);
      else setTimeout(go, 0);
    } else if (e.type === 'playing') {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      if (!playing) p.onState('playing');
      playing = true;
    } else if (e.type === 'ended') void end('ended');
    else fail(e.code);
  }

  function fail(code: number): void {
    if (over || !driver) return;
    if (fallback && !playing) void toEmbed(driver);
    else if (NEXT.indexOf(code) >= 0 && at + 1 < p.ids.length) {
      driver.next(p.ids[++at]!);
      arm(READY_MS);
    } else {
      if (REFUSED.indexOf(code) >= 0) refusedHere = true;
      void end('failed');
    }
  }

  /** The direct driver failed before playing: it goes entirely, then YouTube's player takes the same id. */
  async function toEmbed(old: Driver): Promise<void> {
    if (timer !== undefined) clearTimeout(timer);
    driver = undefined;
    going = old.destroy().catch(() => undefined);
    await going;
    if (!over) start(embed, p.ids[at]!);
  }

  /** Every end: timers off, the player gone, the video given back, then one report (none on unmount). */
  function end(why: TrailerEnd | undefined): Promise<void> {
    if (over) return over;
    if (timer !== undefined) clearTimeout(timer);
    unwatch();
    const d = driver;
    over = (async () => {
      await going;
      if (d) await d.destroy().catch(() => undefined);
      lease?.();
      if (why) p.onState(why);
    })();
    return over;
  }

  void (async () => {
    if (p.width < MIN || p.height < MIN || (refusedHere && !direct) || !p.ids.length) return end('failed');
    const got = await playback.lend(() => end('stopped'));
    if (over) return got?.();
    if (!got) return end('failed'); // something plays or opens, here or in another tab
    lease = got;
    unwatch = platform.onVisibility((v) => {
      if (!v) void end('stopped');
    });
    start(direct ?? embed, p.ids[0]!);
  })();

  return {
    mute(on) {
      muted = on;
      if (driver && !over) driver.mute(on);
    },
    stop: () => void end(undefined),
  };
}
