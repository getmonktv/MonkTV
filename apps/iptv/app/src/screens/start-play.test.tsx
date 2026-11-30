// @vitest-environment jsdom
// Presses on the real controller, as the screens make them: the newest one wins, leaving cancels a play that is still
// starting, and a finished or replaced press never stops a stream. The screen tests cover Live, Guide, Home, Search and
// Detail with delayed rows and plays; start-play.limits.test.tsx the whole app.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import type { PlayTarget } from '../contracts';
import { FAKE_SOURCE_ID } from '../testing/fake-data';
import { harness, realPlayback } from './live/testkit';
import { useLeave } from './start-play';

const req = (rid: number, kind: 'live' | 'movie' = 'live'): PlayTarget => {
  const ref = { source: FAKE_SOURCE_ID, kind, rid };
  return { ref, row: { ref, name: `Item ${rid}`, ext: 1 }, ...(rid >= 1000 ? { idx: rid - 1000 } : {}) };
};
function gate() {
  let open!: () => void, fail!: (e: Error) => void;
  const wait = new Promise<void>((res, rej) => { open = res; fail = rej; });
  wait.catch(() => undefined);
  return { wait, open, fail };
}
const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
/** `press` reads its row (`row`), plays it and notes what it shows. `o.hold` holds the account check: the play opens. */
function setup() {
  const h = harness();
  const o: Parameters<typeof realPlayback>[1] = { active: 0, max: 5 };
  const x = realPlayback(h, o);
  const shown: number[] = [];
  const left = new AbortController();
  const press = async (row: Promise<void>, rid: number, signal: AbortSignal = left.signal) => {
    if (await x.playback.play(async () => { await row; return req(rid); }, signal)) shown.push(rid);
  };
  return { o, x, shown, left, press, stop: vi.spyOn(x.playback, 'stop') };
}
const none = Promise.resolve();

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('start-play', () => {
  it('plays and hands over; leaving afterwards stops nothing', async () => {
    const { x, shown, left, press, stop } = setup();
    await press(none, 1);
    left.abort();
    await settle(1_000);
    expect([shown, x.loads, x.leases, stop.mock.calls.length]).toEqual([[1], [1], 1, 0]);
  });

  it('a screen that was left starts nothing', async () => {
    const { x, shown, left, press } = setup();
    left.abort();
    await press(none, 1);
    expect([shown, x.loads]).toEqual([[], []]);
  });

  it('a finished older press does not clear a newer one', async () => {
    const { x, shown, press } = setup();
    const a = gate(), b = gate();
    const first = press(a.wait, 1), second = press(b.wait, 2);
    a.open();
    await first;
    b.open();
    await second;
    expect([x.loads, shown]).toEqual([[2], [2]]);
  });

  it('a press that fails while reading its row shows nothing and never stops a stream that is shown', async () => {
    const { x, shown, press, stop } = setup();
    await press(Promise.reject(new Error('row')), 1);
    await press(none, 2);
    await press(Promise.reject(new Error('row')), 3);
    await settle(1_000);
    expect([shown, x.loads, x.leases, stop.mock.calls.length]).toEqual([[2], [2], 1, 0]);
    expect(x.playback.state()).toMatchObject({ status: 'playing', ref: { rid: 2 } });
  });

  it('a pick without a signal (Player) that fails never stops a stream that still opens', async () => {
    const { o, x, stop } = setup();
    const g = gate();
    o.hold = g.wait;
    const first = x.playback.play(req(1));
    await settle();
    await x.playback.play(() => Promise.reject(new Error('row')));
    g.open();
    await first;
    expect([x.loads, x.leases, stop.mock.calls.length]).toEqual([[1], 1, 0]);
  });

  it('a play that fails is shown with its error, and leaving stops nothing more', async () => {
    const { o, x, shown, left, press, stop } = setup();
    Object.assign(o, { active: 5 });
    const pressed = press(none, 1);
    await settle(6_000);                                  // a full account is asked for 6 s
    await pressed;
    left.abort();
    expect([shown, x.loads, stop.mock.calls.length, x.playback.state().status]).toEqual([[1], [], 0, 'error']);
  });

  it('an older press that fails late leaves the newer one alone', async () => {
    const { o, x, shown, press, stop } = setup();
    const a = gate(), g = gate();
    const first = press(a.wait, 1);
    o.hold = g.wait;
    const second = press(none, 2);
    await settle();
    a.fail(new Error('row'));
    await first;
    expect(stop).not.toHaveBeenCalled();
    g.open();
    await second;
    expect([shown, x.loads]).toEqual([[2], [2]]);
  });

  it('a press that plays nothing after replacing one that is still opening stops that one', async () => {
    for (const nothing of [() => Promise.reject(new Error('row')), () => Promise.resolve(undefined)]) {
      const { o, x, shown, left, press, stop } = setup();
      const g = gate();
      o.hold = g.wait;
      const first = press(none, 1);
      await settle();
      expect(await x.playback.play(nothing, left.signal)).toBe(false);
      expect(stop).toHaveBeenCalledTimes(1);
      g.open();
      await first;
      left.abort();
      await settle(1_000);
      expect([shown, x.loads, x.leases, stop.mock.calls.length]).toEqual([[], [], 0, 1]);
    }
  });

  it('CH± drops a press that reads its row, only when there is a channel to step from', async () => {
    for (const [name, before, plays, acts] of [
      ['a channel plays', async (s) => { await s.press(none, 1009); }, [1009, 1010], true],
      ['a channel failed', async (s) => { s.o.active = 5; const p = s.press(none, 1009); await settle(6_000); await p; s.o.active = 0; }, [1010], true],
      ['its stream is closing', async (s) => { await s.press(none, 1009); s.o.stopMs = 500; void s.x.playback.stop(); }, [1009, 1001], false],
      ['a film plays', async (s) => { await s.x.playback.play(req(9, 'movie')); }, [9, 1001], false],
      ['nothing plays', async () => undefined, [1001], false],
    ] as [string, (s: ReturnType<typeof setup>) => Promise<void>, number[], boolean][]) {
      const s = setup();
      await before(s);
      const row = gate();
      const pressed = s.press(row.wait, 1001);
      expect(s.x.playback.zap(1), name).toBe(acts);
      row.open();
      await settle(30_000);
      await pressed;
      expect(s.x.loads, name).toEqual(plays);
    }
  });

  it('a replaced play that still opens: CH± has nothing to step from; a newer play, a failure or leaving ends it', async () => {
    const after: [string, (s: ReturnType<typeof setup>, row: ReturnType<typeof gate>) => void, number[], number][] = [
      ['CH±', (s) => { expect(s.x.playback.zap(1)).toBe(false); }, [2], 0],
      ['a newer play', (_s, row) => { row.open(); }, [2], 0],
      ['a failed row', (_s, row) => { row.fail(new Error('row')); }, [], 1],
      ['leaving', (s) => { s.left.abort(); }, [], 1],
    ];
    for (const [name, act, want, stops] of after) {
      const s = setup();
      const g = gate(), row = gate();
      s.o.hold = g.wait;
      const first = s.press(none, 1);
      await settle();
      const second = s.press(row.wait, 2);
      g.open();
      await settle(5_000);
      expect([s.shown, s.x.loads, s.x.leases], name).toEqual([[], [], 0]); // it opens nothing before the newer press has its row
      act(s, row);
      row.open();
      await Promise.all([first, second]);                  // neither is left waiting
      expect([s.shown, s.x.loads], name).toEqual([want, want]);
      expect(s.stop, name).toHaveBeenCalledTimes(stops);
      s.left.abort();
      expect(s.stop, name).toHaveBeenCalledTimes(stops);
    }
  });

  it('unmounting leaves: a play that is opening is stopped once, a row still being read is only dropped', async () => {
    const { o, x, shown, press, stop } = setup();
    const g = gate(), row = gate();
    o.hold = g.wait;
    const a = renderHook(() => useLeave());
    const opening = press(none, 1, a.result.current);
    await settle();
    a.rerender();
    expect(stop).not.toHaveBeenCalled();
    a.unmount();
    g.open();
    await opening;
    expect(stop).toHaveBeenCalledTimes(1);
    const b = renderHook(() => useLeave());
    const reading = press(row.wait, 2, b.result.current);
    b.unmount();
    row.open();
    await reading;
    expect([shown, x.loads, x.leases, stop.mock.calls.length]).toEqual([[], [], 0, 1]);
  });
});
