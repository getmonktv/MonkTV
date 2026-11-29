// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { RowFlag, type EpgWindow, type RowView } from '../../contracts';
import { lockNow, unlock } from '../../data/access';
import { FAKE_SOURCE_ID } from '../../testing/fake-data';
import { setFocus } from '../../focus';
import { useLiveSession } from '../live/session';
import { harness, installLayout, press, renderWith } from '../live/testkit';
import { cellBox, nowLine, openingStart, programmeAt, programmesIn, shiftStart, snap, SNAP_SEC, TV_WIDTH_SEC } from './grid';
import { Screen } from './index';
import { strings } from './strings';

const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const NOW = Date.UTC(2026, 10, 28, 20, 47, 0);

/** Two channels: 0 has 30-min programmes from 18:00, 1 has none. */
function win(): EpgWindow {
  const t0 = Date.UTC(2026, 10, 28, 18, 0, 0) / 1000;
  const n = 12;
  return {
    ch: Uint32Array.of(7, 9), start: Uint32Array.from({ length: n }, (_, k) => t0 + k * 1800),
    stop: Uint32Array.from({ length: n }, (_, k) => t0 + (k + 1) * 1800), title: Array.from({ length: n }, (_, k) => `P${k}`),
    offsets: Uint32Array.of(0, n, n),
  };
}

describe('guide grid model', () => {
  it('opens snapped to 30 min with the now-line near 1/3', () => {
    const now = NOW / 1000;
    const start = openingStart(now);
    expect(start % SNAP_SEC).toBe(0);
    const f = nowLine(now, start)!;
    expect(f).toBeGreaterThanOrEqual(1 / 3);
    expect(f).toBeLessThan(1 / 3 + SNAP_SEC / TV_WIDTH_SEC);
    expect(nowLine(now, start + TV_WIDTH_SEC + 60)).toBeUndefined();
  });

  it('shifts the window by 30 min steps', () => {
    const s = snap(NOW / 1000);
    expect(shiftStart(s, 1)).toBe(s + 1800);
    expect(shiftStart(s, -3)).toBe(s - 5400);
    expect(shiftStart(s, -10, s - 3600)).toBe(s - 3600);
  });

  it('finds the programmes of a row by binary search', () => {
    const w = win();
    const from = Date.UTC(2026, 10, 28, 19, 15, 0) / 1000; // inside P2 (19:00-19:30)
    const [a, b] = programmesIn(w, 0, from, from + TV_WIDTH_SEC);
    expect(w.title.slice(a, b)).toEqual(['P2', 'P3', 'P4', 'P5', 'P6']);
    expect(programmesIn(w, 1, from, from + TV_WIDTH_SEC)).toEqual([12, 12]);
    expect(w.title[programmeAt(w, a, b, from + 1800)]).toBe('P3');
    const box = cellBox(w.start[a]!, w.stop[a]!, from);
    expect(box.left).toBe(0);
    expect(box.width).toBeCloseTo(15 / 120);
  });
});

describe('Guide screen', () => {
  beforeAll(() => installLayout());
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  async function mount(railId = 'cat:1') {
    const h = harness({ now: () => NOW });
    useLiveSession.setState({ railId });
    const r = renderWith(h, <Screen nav={h.nav} />);
    await flush(100);
    return { h, r, s: h.data.section(FAKE_SOURCE_ID, 'live')! };
  }

  it('lists every channel of the selected group; rows without data get one "No information" block', async () => {
    const { h, s } = await mount();
    const members = Array.from(s.members(1));
    const channels = members.filter((i) => !(s.flags[i]! & RowFlag.separator));
    const noEpg = channels.map((i) => members.indexOf(i)).filter((p) => !h.data.hasEpg(members[p]!));
    const withEpg = channels.map((i) => members.indexOf(i)).filter((p) => h.data.hasEpg(members[p]!));
    for (const p of noEpg) {
      if (!screen.queryByTestId(`guide-row-${p}`)) continue; // not mounted (virtualized)
      expect(screen.getByTestId(`guide-noinfo-${p}`).textContent).toBe(strings.en.noInfo);
    }
    for (const p of withEpg) {
      if (!screen.queryByTestId(`guide-row-${p}`)) continue;
      expect(screen.queryByTestId(`guide-noinfo-${p}`)).toBeNull();
      expect(screen.getByTestId(`guide-cell-${p}-0`)).toBeTruthy();
    }
    expect(screen.getAllByRole('heading').length).toBeGreaterThan(0); // the group's separator row
    // one batched window request for the mounted rows only
    const calls = h.data.calls.filter((c) => c.method === 'epg.window');
    expect(calls).toHaveLength(1);
    expect((calls[0]!.args[1] as number[]).every((i) => !(s.flags[i]! & RowFlag.separator))).toBe(true);
  });

  it('draws the now-line at ~1/3 and shifts the window on FF/RW, refetching the window', async () => {
    const { h } = await mount();
    const frac = Number(screen.getByTestId('guide-now-line').getAttribute('data-frac'));
    expect(frac).toBeGreaterThanOrEqual(1 / 3);
    expect(frac).toBeLessThan(1 / 3 + 0.25);
    const windows = () => h.data.calls.filter((c) => c.method === 'epg.window').map((c) => c.args[2] as number);
    const first = windows()[0]!;
    expect(first).toBe(openingStart(NOW / 1000));
    press('MediaFastForward');
    await flush(100);
    expect(windows()).toEqual([first, first + 1800]);
    const frac2 = Number(screen.getByTestId('guide-now-line').getAttribute('data-frac'));
    expect(frac2).toBeCloseTo(frac - 0.25, 5);
    press('MediaRewind'); press('MediaRewind');
    await flush(100);
    expect(windows().slice(-1)).toEqual([first - 1800]);
  });

  it('Back pops through nav and marks returning', async () => {
    const { h } = await mount();
    press('Escape');
    expect(h.navCalls).toEqual([{ method: 'back' }]);
    expect(useLiveSession.getState().returning).toBe(true);
  });

  describe('a play that is still starting', () => {
    /** Presses the k-th programme cell on screen (one per channel row). */
    const press2 = async (k: number) => {
      const rows = Array.from(document.querySelectorAll('[data-testid^="guide-row-"]'));
      fireEvent.click(rows[k]!.querySelector('[data-testid^="guide-cell-"],[data-testid^="guide-noinfo-"]')!);
      await act(async () => { await Promise.resolve(); });
    };

    it('leaving while the row is read plays nothing and adds no history', async () => {
      const { h, r } = await mount();
      const rows = holdRows(h);
      await press2(0);
      expect(rows).toHaveLength(1);
      r.unmount();
      rows[0]!.open();
      await flush(50);
      expect(h.playback.callsOf('play')).toHaveLength(0);
      expect(h.playback.callsOf('stop')).toHaveLength(0);
      expect(h.data.user.history()).toEqual([]);
      expect(useLiveSession.getState().recent).toEqual([]);
      expect(h.navCalls).toEqual([]);
    });

    it('leaving during play() stops it once and opens no Player', async () => {
      const { h, r } = await mount();
      const g = gate();
      h.playback.holdPlay = g.wait;
      await press2(0);
      await flush(10);
      expect(h.playback.callsOf('play')).toHaveLength(1);
      r.unmount();
      g.open();
      await flush(50);
      expect(h.playback.callsOf('stop')).toHaveLength(1);
      expect(h.navCalls).toEqual([]);
    });

    it.each([['in order', [0, 1]], ['the newest first', [1, 0]]])('two presses, rows answering %s: only the newest plays; leaving after it stops nothing', async (_n, order) => {
      const { h, r } = await mount();
      const rows = holdRows(h);
      await press2(0);
      await press2(1);
      for (const k of order as number[]) { rows[k]!.open(); await flush(10); }
      expect(h.playback.callsOf('play').map((c) => c.args[0].ref.rid)).toEqual([1000 + rows[1]!.i]);
      expect(h.data.user.history()).toEqual([]);       // the controller writes it (play-index.test.tsx)
      expect(h.navCalls).toEqual([{ method: 'push', screen: 'player', params: { idx: rows[1]!.i } }]);
      r.unmount();
      expect(h.playback.callsOf('stop')).toHaveLength(0);
    });
  });
});

describe('Guide parental locks', () => {
  beforeAll(() => installLayout());
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
  afterEach(() => { cleanup(); lockNow(); vi.useRealTimers(); });

  /** Category 1 is locked and was the one selected in Live. */
  async function mount() {
    const h = harness({ now: () => NOW });
    const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
    await h.data.user.setGroups(FAKE_SOURCE_ID, { hidden: [], renamed: {}, locked: [s.categories[1]!.rid] });
    await h.data.user.pin.set('1234');
    useLiveSession.setState({ railId: 'cat:1' });
    renderWith(h, <Screen nav={h.nav} />);
    await flush(100);
    return { h, s, hidden: new Set([...s.members(1), ...s.members(s.categories.findIndex((c) => c.adult))]) };
  }
  const click = async (id: string) => { await act(async () => { screen.getByTestId(id).click(); }); await flush(100); };
  const asked = (h: Awaited<ReturnType<typeof mount>>['h']) => h.data.calls.filter((c) => c.method === 'epg.window').reduce<number[]>((l, c) => l.concat(c.args[1] as number[]), []);

  it('locked → unlocked with the shared PIN → relocked: rail, rows, panel and programme requests', async () => {
    const { h, s, hidden } = await mount();
    const inCat1 = (text: string) => Array.from(s.members(1)).some((i) => text.includes(s.name(i)));
    const closed = () => {
      expect(screen.queryByTestId('guide-rail-cat:1')).toBeNull();
      expect(screen.getByTestId('guide-rail-locked')).toBeTruthy();
      expect(screen.getAllByTestId(/^guide-row-/).length).toBeGreaterThan(0);
      expect(screen.getAllByTestId(/^guide-row-/).some((e) => inCat1(e.textContent!))).toBe(false);
      expect(inCat1(screen.getByTestId('guide-preview').textContent!)).toBe(false);
    };
    closed();
    expect(asked(h).some((i) => hidden.has(i))).toBe(false);
    await click('guide-rail-locked');
    expect(screen.queryAllByTestId(/^guide-row-/)).toHaveLength(0);
    act(() => { for (const d of '1234') press(d); });
    await flush(100);
    expect(screen.queryByTestId('live-pin')).toBeNull();
    await click('guide-rail-cat:1');
    expect(screen.getAllByTestId(/^guide-row-/).every((e) => inCat1(e.textContent!))).toBe(true);
    await act(async () => { await setFocus('guide-rail-relock'); });
    await flush(1000);                                                      // focus alone does not lock
    expect(screen.getByTestId('guide-rail-cat:1')).toBeTruthy();
    const before = asked(h).length;
    await click('guide-rail-relock');
    closed();
    expect(asked(h).slice(before).some((i) => hidden.has(i))).toBe(false);
  });

  it('a press whose row is still read when the lock closes plays nothing', async () => {
    const { h } = await mount();
    act(unlock);
    await click('guide-rail-cat:1');
    const rows = holdRows(h);
    await act(async () => { screen.getAllByTestId(/^guide-(cell-\d+-0|noinfo-\d+)$/)[0]!.click(); });
    expect(rows).toHaveLength(1);
    act(lockNow);
    rows[0]!.open();
    await flush(50);
    expect(h.playback.callsOf('play')).toHaveLength(0);
    expect(h.navCalls).toEqual([]);
  });
});

/** A promise the test resolves. */
function gate() {
  let open!: () => void;
  const wait = new Promise<void>((r) => { open = r; });
  return { wait, open };
}
/** Rows answer (per request, in order) only when the test opens them. */
function holdRows(h: ReturnType<typeof harness>) {
  const real = h.data.row.bind(h.data);
  const rows: { i: number; open(): void }[] = [];
  h.data.row = (source, kind, i) => new Promise<RowView>((resolve) => { rows.push({ i, open: () => resolve(real(source, kind, i)) }); });
  return rows;
}

describe('strings', () => {
  it('exist in both locales for Guide', () => {
    expect(Object.keys(strings.it).sort()).toEqual(Object.keys(strings.en).sort());
    for (const v of [...Object.values(strings.it), ...Object.values(strings.en)]) expect(v.length).toBeGreaterThan(0);
  });
});
