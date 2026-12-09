import { describe, expect, it, vi } from 'vitest';
import { clock } from '../../i18n';
import {
  AUDIO_DELAY,
  REST_MS,
  SPEEDS,
  STEP_MS,
  SUB_SIZE,
  TEXT_DELAY,
  actionsFor,
  canStep,
  createCountdown,
  createSeeker,
  delayText,
  endsAt,
  liveButtons,
  liveStep,
  restartable,
  toLive,
  segmentAt,
  skipTarget,
  sameSegment,
  withEnd,
  step,
  stepFor,
  untilNextMinute,
} from './model';

function fakeSeeker() {
  let t = 0;
  let due: { f: () => void; at: number } | undefined;
  const seeks: number[] = [];
  const targets: (number | undefined)[] = [];
  const s = createSeeker({
    seek: (x) => seeks.push(x),
    onTarget: (x) => targets.push(x),
    now: () => t,
    setTimer: (f, ms) => {
      due = { f, at: t + ms };
      return due;
    },
    clearTimer: (x) => {
      if (due === x) due = undefined;
    },
  });
  const advance = (ms: number): void => {
    t += ms;
    if (due && due.at <= t) {
      const f = due.f;
      due = undefined;
      f();
    }
  };
  return { s, seeks, targets, advance };
}

describe('seeker', () => {
  it('adds presses up and seeks once after the keys rest', () => {
    const { s, seeks, targets, advance } = fakeSeeker();
    s.press(1, false, 100, 1000);
    advance(200);
    s.press(1, false, 100, 1000);
    advance(200);
    s.press(-1, false, 100, 1000);
    expect(s.target()).toBe(110);
    expect(seeks).toEqual([]);
    advance(REST_MS);
    expect(seeks).toEqual([110]);
    expect(targets[targets.length - 1]).toBeUndefined();
  });

  it('seeks at once when the key is let go', () => {
    const { s, seeks } = fakeSeeker();
    s.press(-1, false, 100, 1000);
    s.release();
    expect(seeks).toEqual([90]);
    s.release();
    expect(seeks).toEqual([90]);
  });

  it('a held key speeds up, one step per STEP_MS whatever the repeat rate', () => {
    const { s, advance } = fakeSeeker();
    s.press(1, false, 0, 10000);
    expect(s.target()).toBe(10);
    advance(20);
    s.press(1, true, 0, 10000); // too soon: ignored
    expect(s.target()).toBe(10);
    advance(STEP_MS);
    s.press(1, true, 0, 10000);
    expect(s.target()).toBe(20);
    // Held for 1.5 s: repeats every 50 ms keep the seek back; steps grow to 30 s.
    for (let i = 0; i < 27; i++) {
      advance(50);
      s.press(1, true, 0, 10000);
    }
    const before = s.target()!;
    advance(STEP_MS);
    s.press(1, true, 0, 10000);
    expect(s.target()).toBe(before + 30);
    expect(stepFor(4000)).toBe(60);
  });

  it('stays inside the file and ignores files of unknown length', () => {
    const { s, seeks } = fakeSeeker();
    s.press(-1, false, 3, 100);
    expect(s.target()).toBe(0);
    s.cancel();
    s.press(1, false, 95, 100);
    expect(s.target()).toBe(99);
    s.cancel();
    s.press(1, false, 5, 0);
    expect(s.target()).toBeUndefined();
    expect(seeks).toEqual([]);
  });
});

describe('error actions', () => {
  it('a refused stream offers an explicit retry and other sources', () => {
    expect(actionsFor('refused', { other: true, retry: true })).toEqual(['retry', 'other', 'back']);
  });
  it('an account in use offers an explicit retry and other sources', () => {
    expect(actionsFor('in-use', { other: true, retry: true })).toEqual(['retry', 'other', 'back']);
  });
  it('an unsupported format only offers other sources', () => {
    expect(actionsFor('unsupported', { other: true, retry: true })).toEqual(['other', 'back']);
    expect(actionsFor('unsupported', { other: false, retry: true })).toEqual(['back']);
  });
  it('without sources it goes to settings', () => {
    expect(actionsFor('no-sources', { other: false, retry: false })).toEqual(['settings', 'back']);
  });
  it('a channel that is gone can be tried again', () => {
    expect(actionsFor('not-found', { other: false, retry: true })).toEqual(['retry', 'back']);
  });
});

describe('helpers', () => {
  it('formats a clock', () => {
    expect(clock(5)).toBe('0:05');
    expect(clock(3723)).toBe('1:02:03');
  });
  it('says when a paused file ends if played on', () => {
    const now = Date.UTC(2026, 11, 4, 21, 0, 30);
    expect(endsAt(now, 600, 6420)).toBe(Date.UTC(2026, 11, 4, 22, 37, 30));
    expect(endsAt(now, 7000, 6420)).toBe(now); // past the end: now
    expect(endsAt(now, 10, 0)).toBeUndefined(); // no duration (a live stream)
  });
  it('wakes when the end time turns to the next minute, never at once', () => {
    expect(untilNextMinute(Date.UTC(2026, 11, 4, 22, 37, 30))).toBe(30000);
    expect(untilNextMinute(Date.UTC(2026, 11, 4, 22, 37, 0))).toBe(60000);
    expect(untilNextMinute(Date.UTC(2026, 11, 4, 22, 37, 59, 999))).toBe(1);
  });
});

describe('Up Next countdown', () => {
  /** A clock and timers the test moves by hand. */
  function fake() {
    let t = 0;
    const timers = new Map<number, { at: number; f: () => void }>();
    let id = 0;
    return {
      now: () => t,
      setTimer: (f: () => void, ms: number) => {
        timers.set(++id, { at: t + ms, f });
        return id;
      },
      clearTimer: (x: unknown) => void timers.delete(x as number),
      pending: () => timers.size,
      /** Moves the clock to `to`; with `late`, timers fire only then (a busy TV), once each. */
      advance(to: number, late = false) {
        for (;;) {
          const due = [...timers.entries()].filter(([, x]) => x.at <= to).sort((a, b) => a[1].at - b[1].at)[0];
          if (!due) break;
          timers.delete(due[0]);
          t = late ? to : due[1].at;
          due[1].f();
        }
        t = to;
      },
    };
  }

  it('shows every second from 10 and plays once at 0', () => {
    const c = fake();
    const ticks: number[] = [];
    const done = vi.fn();
    createCountdown({ seconds: 10, onTick: (n) => ticks.push(n), onDone: done, ...c });
    c.advance(9_999);
    expect(ticks).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(done).not.toHaveBeenCalled();
    c.advance(10_000);
    expect(done).toHaveBeenCalledTimes(1);
    c.advance(60_000);
    expect(done).toHaveBeenCalledTimes(1);
    expect(c.pending()).toBe(0);
  });

  it('a late timer skips seconds instead of stretching them', () => {
    const c = fake();
    const ticks: number[] = [];
    const done = vi.fn();
    createCountdown({ seconds: 10, onTick: (n) => ticks.push(n), onDone: done, ...c });
    c.advance(6_500, true);
    expect(ticks).toEqual([10, 4]);
    c.advance(12_000, true);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('stop: no tick, no play, no timer left', () => {
    const c = fake();
    const ticks: number[] = [];
    const done = vi.fn();
    const cd = createCountdown({ seconds: 10, onTick: (n) => ticks.push(n), onDone: done, ...c });
    c.advance(3_000);
    cd.stop();
    expect(c.pending()).toBe(0);
    c.advance(20_000);
    expect(ticks).toEqual([10, 9, 8, 7]);
    expect(done).not.toHaveBeenCalled();
  });
});

describe('skip segments', () => {
  const intro = { kind: 'intro' as const, start: 3, end: 9 };
  const credits = { kind: 'credits' as const, start: 14, end: 20 };
  it('a segment shows from its start to 1 s before its end, only once the duration is known', () => {
    const list = [intro, credits];
    expect(segmentAt(list, 4, 0)).toBeUndefined();
    expect(segmentAt(list, 2.9, 20)).toBeUndefined();
    expect(segmentAt(list, 3, 20)).toBe(intro);
    expect(segmentAt(list, 7.9, 20)).toBe(intro);
    expect(segmentAt(list, 8, 20)).toBeUndefined();
    expect(segmentAt(list, 15, 20)).toBe(credits);
  });
  it('a segment that ends well past the file belongs to another cut', () => {
    expect(segmentAt([credits], 15, 14.9)).toBeUndefined();
    expect(segmentAt([credits], 15, 15)).toBe(credits);
  });
  it('an episode with a next one and no credits ends with NEAR_END_S of them, once it is long enough', () => {
    const end = { kind: 'credits', start: 1785, end: 1800 };
    expect(withEnd([intro], 1800, true)).toEqual([intro, end]);
    expect(segmentAt(withEnd([intro], 1800, true), 1790, 1800.4)).toEqual(end);
    // Its own credits, no next episode, a short file or one not known yet: as it is.
    const own = [intro, credits];
    expect(withEnd(own, 1800, true)).toBe(own);
    expect(withEnd([intro], 1800, false)).toEqual([intro]);
    expect(withEnd([intro], 299, true)).toEqual([intro]);
    expect(withEnd([], 0, true)).toEqual([]);
  });
  it('the end moved by a corrected length is still the same segment; another kind or time is not', () => {
    const a = withEnd([intro], 1800, true)[1];
    const b = withEnd([intro], 1801, true)[1];
    expect(a).not.toBe(b);
    expect(sameSegment(a, b)).toBe(true);
    expect(sameSegment(a, undefined)).toBe(false);
    expect(sameSegment(undefined, undefined)).toBe(true);
    expect(sameSegment(intro, { ...intro, kind: 'recap' })).toBe(false);
    expect(sameSegment(intro, { kind: 'intro', start: 9, end: 12 })).toBe(false);
  });
  it('Skip goes to the end, never past the last second', () => {
    expect(skipTarget(intro, 20)).toBe(9);
    expect(skipTarget(credits, 20)).toBe(19);
  });
});

describe('Playback sheet steppers', () => {
  it('walks a list and stops at its ends', () => {
    const SPEED = { list: SPEEDS };
    expect(step(1, 1, SPEED)).toBe(1.25);
    expect(step(1, -1, SPEED)).toBe(0.75);
    expect(step(2, 1, SPEED)).toBe(2);
    expect(canStep(0.5, -1, SPEED)).toBe(false);
    expect(step(1.1, -1, SPEED)).toBe(1); // a value between two goes to the next one
  });
  it('steps by a fixed amount within bounds, without float drift', () => {
    expect(step(100, 1, SUB_SIZE)).toBe(110);
    expect(step(200, 1, SUB_SIZE)).toBe(200);
    let d = 0;
    for (let i = 0; i < 3; i++) d = step(d, 1, TEXT_DELAY);
    expect(d).toBe(0.3);
    expect(step(-10, -1, AUDIO_DELAY)).toBe(-10);
  });
  it('shows delays with a sign', () => {
    expect(delayText(0)).toBe('0 s');
    expect(delayText(0.3)).toBe('+0.3 s');
    expect(delayText(-1.25)).toBe('−1.25 s');
  });
});

describe('live controls', () => {
  const at = (behind: number, back: number, ahead: number) => ({ position: 100, behind, back, ahead });
  it('Back with something held behind, Forward only behind live, Back to live from 10 s or over a past programme', () => {
    expect(liveButtons(at(0, 0, 0), false)).toEqual({ back: false, forward: false, toLive: false });
    expect(liveButtons(at(0, 40, 25), false)).toEqual({ back: true, forward: false, toLive: false });
    expect(liveButtons(at(12, 30, 12), false)).toEqual({ back: true, forward: true, toLive: true });
    expect(liveButtons(at(9, 30, 9), false).toLive).toBe(false);
    expect(liveButtons(at(0, 0, 0), true)).toEqual({ back: false, forward: false, toLive: true });
  });
  it('a step is 10 s, cut to what is held, never past the edge', () => {
    expect(liveStep(at(0, 40, 0), -1)).toBe(90);
    expect(liveStep(at(0, 4, 0), -1)).toBe(96);
    expect(liveStep(at(0, 0.5, 0), -1)).toBeUndefined();
    expect(liveStep(at(6, 30, 20), 1)).toBe(106);
    expect(liveStep(at(30, 30, 25), 1)).toBe(110);
  });
  it('Back to live seeks when the stream holds the edge, else opens the channel again', () => {
    expect(toLive(at(30, 10, 29))).toEqual({ seek: 129 });
    expect(toLive(at(15, 10, 6))).toEqual({ seek: 106 });
    expect(toLive(at(90, 10, 30))).toBe('reopen');
    expect(toLive(at(12, 0, 0))).toBe('reopen');
  });
  it('Restart: catch-up kept and a programme on air', () => {
    const p = { title: 'News', start: 1000, end: 4600 };
    expect(restartable({ id: '1', name: 'A', catchupDays: 3 }, p, 2000)).toBe(true);
    expect(restartable({ id: '1', name: 'A' }, p, 2000)).toBe(false);
    expect(restartable({ id: '1', name: 'A', catchupDays: 3 }, undefined, 2000)).toBe(false);
    expect(restartable({ id: '1', name: 'A', catchupDays: 3 }, p, 5000)).toBe(false);
  });
});
