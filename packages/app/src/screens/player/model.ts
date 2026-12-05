// The player's rules that need no React: seeking with the remote, the error screen's actions, the Up Next countdown,
// skip segments.
//
// Seeking with the remote. Presses add to a target that only the screen shows; one seek goes to the player once the
// keys rest or the key is let go, so a burst of presses costs one seek (a seek may be a close and a reopen). A held key
// takes bigger steps the longer it is held, at most one step per STEP_MS whatever the key repeat rate.

import type { Segment } from '@monktv/catalog';

/** Seconds per press, then while held for 1.5 s and 4 s. */
export const STEPS: readonly (readonly [heldMs: number, seconds: number])[] = [
  [0, 10],
  [1500, 30],
  [4000, 60],
];
/** A held key adds a step at most this often. */
export const STEP_MS = 150;
/** The seek goes out after this much rest without a press (remotes that never send a key release). */
export const REST_MS = 600;

export interface SeekerDeps {
  seek(seconds: number): void;
  /** The target changed (undefined: nothing pending). */
  onTarget(target: number | undefined): void;
  now?(): number;
  setTimer?(f: () => void, ms: number): unknown;
  clearTimer?(t: unknown): void;
}

export interface Seeker {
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
  const now = d.now ?? (() => Date.now());
  const setTimer = d.setTimer ?? ((f: () => void, ms: number) => setTimeout(f, ms));
  const clearTimer = d.clearTimer ?? ((t: unknown) => clearTimeout(t as ReturnType<typeof setTimeout>));
  let to: number | undefined;
  let heldSince = 0;
  let lastStep = -Infinity;
  let timer: unknown;

  const stopTimer = (): void => {
    if (timer !== undefined) clearTimer(timer);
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
      const t = now();
      if (!repeat) heldSince = t;
      else if (t - lastStep < STEP_MS) return;
      lastStep = t;
      const from = to ?? position;
      const step = stepFor(repeat ? t - heldSince : 0);
      // Never past the end: the last seconds stay reachable without ending the file by accident.
      to = Math.max(0, Math.min(Math.max(0, duration - 1), Math.round(from + dir * step)));
      d.onTarget(to);
      stopTimer();
      timer = setTimer(commit, REST_MS);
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

/** "1:02:03" or "2:03". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    r = s % 60;
  const two = (x: number): string => (x < 10 ? `0${x}` : String(x));
  return h ? `${h}:${two(m)}:${two(r)}` : `${m}:${two(r)}`;
}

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
 *  for this device, where a browser cannot do what the app can. */
export type FailAction = 'app' | 'retry' | 'other' | 'settings' | 'back';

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
    case 'in-use':
    case 'network':
      retry();
      other();
      break;
    case 'offline':
    case 'busy':
      retry();
      break;
    case 'unsupported':
    case 'unsure':
    case 'not-ready':
    case 'not-searched':
      other();
      break;
    case 'not-found':
      if (can.other) other();
      else retry();
      break;
    case 'no-sources':
      out.push('settings');
      break;
    case 'nothing-found':
      other();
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
// The card that offers the next episode. It opens when an episode ends ('ended'); a later "credits started" signal opens
// the same card before the end ('credits'), over the credits that go on playing. Back there hides it and the episode
// plays on; at the end it leaves for the title page.

export type UpNextReason = 'ended' | 'credits';

/** Seconds the card counts down before the next episode plays (with Settings › Play the next episode on). */
export const UP_NEXT_S = 10;

export interface CountdownDeps {
  seconds: number;
  /** Seconds left: at once, then at every whole second. */
  onTick(left: number): void;
  /** Reached 0: once, and never after stop(). */
  onDone(): void;
  now?(): number;
  setTimer?(f: () => void, ms: number): unknown;
  clearTimer?(t: unknown): void;
}

/** Counts to a deadline, not in ticks: a late timer (a slow TV, a throttled tab) skips seconds instead of stretching
 *  them. One timer at a time, none after the end or stop(). */
export function createCountdown(d: CountdownDeps): { stop(): void } {
  const now = d.now ?? (() => Date.now());
  const setTimer = d.setTimer ?? ((f: () => void, ms: number) => setTimeout(f, ms));
  const clearTimer = d.clearTimer ?? ((t: unknown) => clearTimeout(t as ReturnType<typeof setTimeout>));
  const end = now() + d.seconds * 1000;
  let timer: unknown;
  let over = false;
  const tick = (): void => {
    timer = undefined;
    if (over) return;
    const ms = end - now();
    if (ms <= 0) {
      over = true;
      d.onDone();
      return;
    }
    const left = Math.ceil(ms / 1000);
    d.onTick(left);
    // Wake when the shown second changes.
    timer = setTimer(tick, ms - (left - 1) * 1000);
  };
  tick();
  return {
    stop() {
      over = true;
      if (timer !== undefined) clearTimer(timer);
      timer = undefined;
    },
  };
}

// ── Skip segments ──
// Intro, recap and credits times from public databases (`findSegments`). The Skip button shows from a segment's start
// to 1 s before its end (a skip then would gain nothing); a segment that does not fit in the file is someone else's cut.

/** The segment that plays at `position` (seconds) in a file of `duration` seconds (0: not known yet). */
export function segmentAt(list: readonly Segment[], position: number, duration: number): Segment | undefined {
  if (!(duration > 0)) return undefined;
  for (const s of list) if (s.end <= duration + 5 && position >= s.start && position < s.end - 1) return s;
  return undefined;
}

/** Where Skip goes: the segment's end, never past the file's last second. */
export const skipTarget = (s: Segment, duration: number): number => Math.max(0, Math.min(s.end, duration - 1));

// ── The Playback sheet's steppers ──

/** A stepper's values: a list, or steps of `by` between `min` and `max`. */
export type Steps = { list: readonly number[] } | { by: number; min: number; max: number };
export const SPEED: Steps = { list: [0.5, 0.75, 1, 1.25, 1.5, 2] };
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

/** A delay as the sheet shows it: "0 s", "+0.25 s", "−1.5 s". */
export function delayText(seconds: number): string {
  if (Math.abs(seconds) < 0.001) return '0 s';
  const t = String(Math.round(Math.abs(seconds) * 1000) / 1000);
  return `${seconds > 0 ? '+' : '−'}${t} s`;
}
