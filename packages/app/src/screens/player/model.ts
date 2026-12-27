// The player's rules that need no React: seeking with the remote, the live controls, the error screen's actions, the
// Up Next countdown, skip segments.
//
// Seeking with the remote. Presses add to a target that only the screen shows; one seek goes to the player once the
// keys rest or the key is let go, so a burst of presses costs one seek (a seek may be a close and a reopen). A held key
// takes bigger steps the longer it is held, at most one step per STEP_MS whatever the key repeat rate.

import type { Segment } from '@monktv/catalog';
import type { PlaybackState } from '@monktv/player/types';
import type { Channel, Programme } from '@monktv/sources';
import { formatNumber, type Lang } from '../../i18n';

/** Seconds per press, then while held for 1.5 s and 4 s. */
const STEPS: readonly (readonly [heldMs: number, seconds: number])[] = [
  [0, 10],
  [1500, 30],
  [4000, 60],
];
/** A held key adds a step at most this often. */
export const STEP_MS = 150;
/** The seek goes out after this much rest without a press (remotes that never send a key release). */
export const REST_MS = 600;

interface SeekerDeps {
  seek(seconds: number): void;
  /** The target changed (undefined: nothing pending). */
  onTarget(target: number | undefined): void;
}

interface Seeker {
  /** A press (or a repeat) towards `dir`, from `position` (seconds) in a file of `duration` seconds. */
  press(dir: 1 | -1, repeat: boolean, position: number, duration: number): void;
  /** The key was let go: seek now. */
  release(): void;
  /** Where a seek is going, if one waits. */
  target(): number | undefined;
  cancel(): void;
}

export function stepFor(heldMs: number): number {
  let s = STEPS[0]![1];
  for (const [ms, sec] of STEPS) if (heldMs >= ms) s = sec;
  return s;
}

export function createSeeker(d: SeekerDeps): Seeker {
  let to: number | undefined;
  let heldSince = 0;
  let lastStep = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stopTimer = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const commit = (): void => {
    stopTimer();
    if (to === undefined) return;
    const t = to;
    to = undefined;
    d.seek(t);
    d.onTarget(undefined);
  };

  return {
    press(dir, repeat, position, duration) {
      if (!(duration > 0)) return;
      const t = Date.now();
      if (!repeat) heldSince = t;
      else if (t - lastStep < STEP_MS) return;
      lastStep = t;
      const from = to ?? position;
      const step = stepFor(repeat ? t - heldSince : 0);
      // Never past the end: the last seconds stay reachable without ending the file by accident.
      to = Math.max(0, Math.min(Math.max(0, duration - 1), Math.round(from + dir * step)));
      d.onTarget(to);
      stopTimer();
      timer = setTimeout(commit, REST_MS);
    },
    release: commit,
    target: () => to,
    cancel() {
      stopTimer();
      if (to !== undefined) {
        to = undefined;
        d.onTarget(undefined);
      }
    },
  };
}

// ── Live controls (the full-screen live HUD) ──
// Back and Forward only move inside what the open stream already holds, so they never cost a new request. Back to
// live either seeks inside that stream or asks the caller to open the channel again. Nothing here touches a stream.

/** From this far behind the live edge the picture counts as behind: Back to live shows and the badge shows a clock. */
export const LIVE_GAP_S = 10;
/** One Back or Forward press on a live channel. */
const LIVE_STEP_S = 10;

/** The part of the player's state the live controls read, in seconds. */
type Live = Pick<PlaybackState, 'position' | 'behind' | 'back' | 'ahead'>;

interface LiveControls {
  back: boolean;
  forward: boolean;
  toLive: boolean;
}

/** Which controls a live channel shows. A past programme (catch-up) only offers the way back to live. Forward also
 *  needs the picture behind live, since what an engine reports held ahead can run past the edge. */
export function liveButtons(s: Live, catchup: boolean): LiveControls {
  if (catchup) return { back: false, forward: false, toLive: true };
  return {
    back: s.back >= 1,
    forward: s.behind >= 1 && s.ahead >= 1,
    toLive: s.behind >= LIVE_GAP_S,
  };
}

/** The position after one Back (-1) or Forward (1) press, or undefined when the stream holds less than a second that
 *  way. Forward is also capped by the live edge, so a press never lands in the future. */
export function liveStep(s: Live, dir: 1 | -1): number | undefined {
  const limits = dir > 0 ? [s.ahead, s.behind] : [s.back];
  const room = Math.min(...limits);
  if (!(room >= 1)) return undefined;
  const move = Math.min(LIVE_STEP_S, room);
  return dir > 0 ? s.position + move : s.position - move;
}

/** What Back to live does on the live stream. When what the stream holds ahead comes within LIVE_GAP_S of the edge, a
 *  seek to its end is enough and costs no request; otherwise the channel has to be opened again. */
export function toLive(s: Live): { seek: number } | 'reopen' {
  // Where the held part ends, measured back from the live edge.
  const endBehind = s.behind - s.ahead;
  return s.ahead >= 1 && endBehind < LIVE_GAP_S ? { seek: s.position + s.ahead } : 'reopen';
}

/** Whether Restart can play the programme on air from its start: the channel must keep catch-up and the programme must
 *  be on air at `now` (epoch seconds, like the guide). At its first second it has nothing to restart yet. */
export const restartable = (channel: Channel, p: Programme | undefined, now: number): p is Programme =>
  p !== undefined && (channel.catchupDays ?? 0) > 0 && p.start < now && now < p.end;

// ── Paused ──

/** When a file at `position` of `duration` seconds ends if played on from `nowMs`, in epoch ms; undefined without a
 *  duration. */
export function endsAt(nowMs: number, position: number, duration: number): number | undefined {
  return duration > 0 ? nowMs + Math.max(0, duration - Math.max(0, position)) * 1000 : undefined;
}

/** Ms until the minute of `end` (epoch ms) turns, as a clock running on from it shows. */
export function untilNextMinute(end: number): number {
  return 60000 - (((end % 60000) + 60000) % 60000);
}

// ── The error screen ──

/** What the error screen offers. 'other': the title page, where every source found is listed; 'app': the MonkTV app
 *  for this device, where a browser cannot do what the app can; 'add': the form that adds a source. */
export type FailAction = 'app' | 'retry' | 'other' | 'add' | 'settings' | 'back';

/** The actions after a failure, the first one focused. Retry is only ever the user's own press: nothing retries alone.
 *  `other`: the title page can list other sources; `retry`: what failed is known, so it can be opened again. */
export function actionsFor(message: string, can: { other: boolean; retry: boolean; app?: boolean }): FailAction[] {
  const out: FailAction[] = can.app ? ['app'] : [];
  const retry = (): void => {
    if (can.retry) out.push('retry');
  };
  const other = (): void => {
    if (can.other) out.push('other');
  };
  switch (message) {
    case 'refused':
    case 'refused-shared':
    case 'unknown':
    case 'unknown-shared':
    case 'network':
    case 'not-ready':
    case 'not-searched':
      retry();
      other();
      break;
    case 'offline':
    case 'busy':
      retry();
      break;
    case 'unsupported':
    case 'unsure':
    case 'limits':
      other();
      break;
    case 'not-found':
      if (can.other) other();
      else retry();
      break;
    // Every source answered and none has it: only another source could.
    case 'no-sources':
    case 'nothing-found':
      out.push('add');
      break;
    case 'torrserver':
      out.push('settings');
      break;
    default:
      retry();
      other();
  }
  out.push('back');
  return out;
}

// ── Up Next ──
// The card that offers the next episode, once an episode ends: never before, so the credits play on undisturbed (the
// screen offers Next episode in Skip's place over them).

/** Seconds the card counts down before the next episode plays (with Settings › Playback › Next episode automatically on). */
export const UP_NEXT_S = 10;

interface CountdownDeps {
  seconds: number;
  /** Seconds left: at once, then at every whole second. */
  onTick(left: number): void;
  /** Reached 0: once, and never after stop(). */
  onDone(): void;
}

/** Counts to a deadline, not in ticks: a late timer (a slow TV, a throttled tab) skips seconds instead of stretching
 *  them. One timer at a time, none after the end or stop(). */
export function createCountdown(d: CountdownDeps): { stop(): void } {
  const end = Date.now() + d.seconds * 1000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let over = false;
  const tick = (): void => {
    timer = undefined;
    if (over) return;
    const ms = end - Date.now();
    if (ms <= 0) {
      over = true;
      d.onDone();
      return;
    }
    const left = Math.ceil(ms / 1000);
    d.onTick(left);
    // Wake when the shown second changes.
    timer = setTimeout(tick, ms - (left - 1) * 1000);
  };
  tick();
  return {
    stop() {
      over = true;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    },
  };
}

// ── Skip segments ──
// Intro, recap and credits times from public databases (`findSegments`). The Skip button shows from a segment's start
// to 1 s before its end (a skip then would gain nothing); a segment that does not fit in the file is someone else's cut.

/** Whether a segment fits in a file of `duration` seconds: one ending later is another cut's. */
const fits = (s: Segment, duration: number): boolean => s.end <= duration + 5;

/** The segment that plays at `position` (seconds) in a file of `duration` seconds (0: not known yet). */
export function segmentAt(list: readonly Segment[], position: number, duration: number): Segment | undefined {
  if (!(duration > 0)) return undefined;
  for (const s of list) if (fits(s, duration) && position >= s.start && position < s.end - 1) return s;
  return undefined;
}

/** An episode whose next one is known and that has no credits segment fitting in its file ends with one NEAR_END_S
 *  long (for the Next episode button), when it lasts NEAR_END_MIN_S or more (`length`: whole seconds, 0 while not
 *  known) and about as long as the catalog says (`runtime`: minutes): an engine's guess at a length is never taken for
 *  the episode's end. */
export const NEAR_END_S = 15;
const NEAR_END_MIN_S = 300;
export function withEnd(
  list: readonly Segment[],
  length: number,
  next: boolean,
  runtime: number | undefined,
): readonly Segment[] {
  if (!next || length < NEAR_END_MIN_S || list.some((x) => x.kind === 'credits' && fits(x, length))) return list;
  // A quarter either way: a catalog's runtime is rounded, and some give the show's usual one.
  if (!runtime || Math.abs(length - runtime * 60) > (runtime * 60) / 4) return list;
  return [...list, { kind: 'credits', start: length - NEAR_END_S, end: length }];
}

/** One segment seen twice: the same kind over overlapping times. withEnd's moves when a length is corrected before the
 *  first picture or by the last frame (the gate drops one that moves more): it stays the one the user hid. */
export const sameSegment = (a: Segment | undefined, b: Segment | undefined): boolean =>
  a === b || (!!a && !!b && a.kind === b.kind && a.start < b.end && b.start < a.end);

/** Where Skip goes: the segment's end, never past the file's last second. */
export const skipTarget = (s: Segment, duration: number): number => Math.max(0, Math.min(s.end, duration - 1));

// ── The Playback sheet's steppers ──

/** A stepper's values: a list, or steps of `by` between `min` and `max`. */
export type Steps = { list: readonly number[] } | { by: number; min: number; max: number };
/** The speeds a file of known length plays at (the Speed panel). */
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
export const SUB_SIZE: Steps = { by: 10, min: 50, max: 200 };
export const SUB_POSITION: Steps = { by: 5, min: 0, max: 40 };
export const TEXT_DELAY: Steps = { by: 0.1, min: -30, max: 30 };
export const AUDIO_DELAY: Steps = { by: 0.05, min: -10, max: 10 };

/** The value one step from `v` towards `dir`; `v` itself at an end. */
export function step(v: number, dir: 1 | -1, s: Steps): number {
  if ('list' in s) {
    const l = s.list;
    if (dir > 0) return l.find((x) => x > v + 1e-9) ?? v;
    for (let i = l.length - 1; i >= 0; i--) if (l[i]! < v - 1e-9) return l[i]!;
    return v;
  }
  const n = Math.round((v + dir * s.by) * 1000) / 1000;
  return Math.min(s.max, Math.max(s.min, n));
}

/** Whether a step towards `dir` changes `v`. */
export const canStep = (v: number, dir: 1 | -1, s: Steps): boolean => step(v, dir, s) !== v;

/** A delay as the sheet shows it, with the language's decimals: "0 s", "+0.25 s", "−1,5 s". */
export function delayText(seconds: number, lang: Lang): string {
  if (Math.abs(seconds) < 0.001) return '0 s';
  const t = Math.round(Math.abs(seconds) * 1000) / 1000;
  return `${seconds > 0 ? '+' : '−'}${formatNumber(t, lang, String(t).split('.')[1]?.length)} s`;
}
