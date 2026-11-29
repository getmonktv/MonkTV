// @vitest-environment jsdom
// The screens' starter: the newest press wins, leaving cancels a play that is still starting, and a finished or replaced
// press never stops a stream. The screen tests cover Live, Guide, Home, Search and Detail with delayed rows and plays.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import { FakePlaybackController } from '../testing/fake-playback';
import { createStarter, useStartPlay, type StartRequest } from './start-play';

const req = (rid: number) => ({ ref: { source: 'src_a', kind: 'live' as const, rid } });
function gate() {
  let open!: () => void, fail!: (e: Error) => void;
  const wait = new Promise<void>((res, rej) => { open = res; fail = rej; });
  return { wait, open, fail };
}
/** A press as the screens write it: read the row, play it, hand it over. */
const press = (row: Promise<void>, rid: number, shown: number[]) => async (r: StartRequest): Promise<void> => {
  await row;
  if (!r.current()) return;
  await r.play(req(rid));
  if (!r.current()) return;
  r.finish();
  shown.push(rid);
};
const tick = async () => { for (let k = 0; k < 10; k++) await Promise.resolve(); };

afterEach(cleanup);

describe('start-play', () => {
  it('plays and hands over; leaving afterwards stops nothing', async () => {
    const p = new FakePlaybackController();
    const s = createStarter(p);
    const shown: number[] = [];
    await s.start(press(Promise.resolve(), 1, shown));
    s.leave();
    expect(shown).toEqual([1]);
    expect(p.callsOf('stop')).toHaveLength(0);
  });

  it('a finished older press does not clear a newer one', async () => {
    const p = new FakePlaybackController();
    const s = createStarter(p);
    const shown: number[] = [];
    const a = gate(), b = gate();
    const first = s.start(press(a.wait, 1, shown));
    const second = s.start(press(b.wait, 2, shown));
    a.open();
    await first;
    b.open();
    await second;
    expect(p.callsOf('play').map((c) => c.args[0].ref.rid)).toEqual([2]);
    expect(shown).toEqual([2]);
  });

  it('a press that fails while reading its row only finishes; a failed play() stops nothing', async () => {
    const p = new FakePlaybackController();
    const s = createStarter(p);
    await expect(s.start(press(Promise.reject(new Error('row')), 1, []))).rejects.toThrow('row');
    p.play = () => Promise.reject(new Error('play'));
    await expect(s.start(press(Promise.resolve(), 1, []))).rejects.toThrow('play');
    s.leave();
    expect(p.callsOf('stop')).toHaveLength(0);
  });

  it('an older press that fails late leaves the newer one alone', async () => {
    const p = new FakePlaybackController();
    const s = createStarter(p);
    const shown: number[] = [];
    const a = gate(), g = gate();
    const first = s.start(press(a.wait, 1, shown));
    p.holdPlay = g.wait;
    const second = s.start(press(Promise.resolve(), 2, shown));
    await tick();
    a.fail(new Error('row'));
    await expect(first).rejects.toThrow('row');
    expect(p.callsOf('stop')).toHaveLength(0);
    g.open();
    await second;
    expect(shown).toEqual([2]);
  });

  it('a press that fails after replacing one whose play() is still opening stops that play', async () => {
    const p = new FakePlaybackController();
    const s = createStarter(p);
    const shown: number[] = [];
    const g = gate();
    p.holdPlay = g.wait;
    const first = s.start(press(Promise.resolve(), 1, shown));
    await tick();
    await expect(s.start(press(Promise.reject(new Error('row')), 2, shown))).rejects.toThrow('row');
    expect(p.callsOf('stop')).toHaveLength(1);
    g.open();
    await first;
    s.leave();
    expect(shown).toEqual([]);
    expect(p.callsOf('stop')).toHaveLength(1);
  });

  it('unmounting leaves: a play that is opening is stopped once, a row still being read is only dropped', async () => {
    const p = new FakePlaybackController();
    const shown: number[] = [];
    const g = gate(), row = gate();
    p.holdPlay = g.wait;
    const a = renderHook(() => useStartPlay(p));
    const opening = a.result.current(press(Promise.resolve(), 1, shown));
    await tick();
    a.rerender();
    expect(p.callsOf('stop')).toHaveLength(0);
    a.unmount();
    g.open();
    await opening;
    expect(p.callsOf('stop')).toHaveLength(1);
    const b = renderHook(() => useStartPlay(p));
    const reading = b.result.current(press(row.wait, 2, shown));
    b.unmount();
    row.open();
    await reading;
    expect(p.callsOf('play')).toHaveLength(1);
    expect(p.callsOf('stop')).toHaveLength(1);
    expect(shown).toEqual([]);
  });
});
