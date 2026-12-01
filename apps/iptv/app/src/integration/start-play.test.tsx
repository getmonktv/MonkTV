// @vitest-environment jsdom
// Presses on the real controller, as the screens make them: the newest one wins, leaving cancels a press that still
// reads its row, the Player is shown while the stream opens, and a press never stops a stream. The screen tests cover
// Live, Guide, Home, Search and Detail with delayed rows and plays; start-play.limits.test.tsx the whole app.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import type { PlayTarget } from '../contracts';
import { FAKE_SOURCE_ID } from '../testing/fake-data';
import { harness, realPlayback } from '../screens/live/testkit';
import { useLeave } from '../hooks/leave';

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
    await settle();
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
    await settle();
    expect([shown, x.loads]).toEqual([[2], [2]]);
  });

  it('is answered while its stream still opens, and the screen left behind does not stop it', async () => {
    const { o, x, shown, left, press, stop } = setup();
    const g = gate();
    o.hold = g.wait;
    await press(none, 1);
    expect([shown, x.loads, x.playback.state().status]).toEqual([[1], [], 'loading']);
    left.abort();                                         // the Player is over it now
    g.open();
    await settle(1_000);
    expect([x.loads, x.leases, stop.mock.calls.length]).toEqual([[1], 1, 0]);
  });

  it('without a signal (Player) it is answered when the stream has opened', async () => {
    const { o, x } = setup();
    const g = gate(), done = vi.fn();
    o.hold = g.wait;
    void x.playback.play(req(1)).then(done);
    await settle(1_000);
    expect(done).not.toHaveBeenCalled();
    g.open();
    await settle();
    expect([done.mock.calls.length, x.loads]).toEqual([1, [1]]);
  });

  it('a press that plays nothing leaves the one that still opens alone', async () => {
    for (const nothing of [() => Promise.reject(new Error('row')), () => Promise.resolve(undefined)]) {
      const { o, x, shown, left, press, stop } = setup();
      const g = gate();
      o.hold = g.wait;
      await press(none, 1);
      expect(await x.playback.play(nothing, left.signal)).toBe(false);
      g.open();
      await settle(1_000);
      expect([shown, x.loads, x.leases, stop.mock.calls.length]).toEqual([[1], [1], 1, 0]);
    }
  });

  it('CH± drops a press that reads its row, only when there is a channel to step from', async () => {
    for (const [name, before, plays, acts] of [
      ['a channel plays', async (s) => { await s.press(none, 1009); await settle(); }, [1009, 1010], true],
      ['a channel failed', async (s) => { s.o.active = 5; const p = s.press(none, 1009); await settle(6_000); await p; s.o.active = 0; }, [1010], true],
      ['its stream is closing', async (s) => { await s.press(none, 1009); await settle(); s.o.stopMs = 500; void s.x.playback.stop(); }, [1009, 1001], false],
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

  it('a play that still opens waits for a newer press that reads: one stream opens, whatever that press does', async () => {
    const after: [string, (s: ReturnType<typeof setup>, row: ReturnType<typeof gate>) => void, number[], number][] = [
      ['CH±', (s) => { expect(s.x.playback.zap(1)).toBe(true); }, [1009], 1010],
      ['it plays', (_s, row) => { row.open(); }, [1009, 2], 2],
      ['its row fails', (_s, row) => { row.fail(new Error('row')); }, [1009], 1009],
      ['leaving', (s) => { s.left.abort(); }, [1009], 1009],
    ];
    for (const [name, act, shown, loads] of after) {
      const s = setup();
      const g = gate(), row = gate();
      s.o.hold = g.wait;
      await s.press(none, 1009);
      const second = s.press(row.wait, 2);
      g.open();
      await settle(5_000);
      expect([s.x.loads, s.x.leases], name).toEqual([[], 0]); // it opens nothing before the newer press has its row
      act(s, row);
      row.open();
      await second;
      await settle(5_000);
      expect([s.shown, s.x.loads, s.x.leases, s.stop.mock.calls.length], name).toEqual([shown, [loads], 1, 0]);
    }
  });

  it('unmounting leaves: a row still being read is dropped, a play that opens belongs to the Player', async () => {
    const { o, x, shown, press, stop } = setup();
    const g = gate(), row = gate();
    o.hold = g.wait;
    const a = renderHook(() => useLeave());
    await press(none, 1, a.result.current);
    a.rerender();
    a.unmount();
    const b = renderHook(() => useLeave());
    const reading = press(row.wait, 2, b.result.current);
    b.unmount();
    row.open();
    await reading;
    g.open();
    await settle(1_000);
    expect([shown, x.loads, x.leases, stop.mock.calls.length]).toEqual([[1], [1], 1, 0]);
  });
});
