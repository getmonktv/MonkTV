import { describe, expect, it } from 'vitest';
import { REST_MS, STEP_MS, actionsFor, clock, createSeeker, nearEnd, stepFor } from './model';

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
  it('knows the end', () => {
    expect(nearEnd(2600, 2640)).toBe(true);
    expect(nearEnd(1000, 2640)).toBe(false);
    expect(nearEnd(10, 0)).toBe(false);
  });
});
