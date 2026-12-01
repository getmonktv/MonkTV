// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { RowFlag, type EpgWindow, type RowView, type SectionView } from '../../contracts';
import { lockNow, unlock } from '../../data/access';
import { FAKE_SOURCE_ID } from '../../testing/fake-data';
import { getCurrentFocusKey, setFocus } from '../../focus';
import { useLiveSession } from '../../features/live/session';
import { Screen as Live } from '../live';
import { harness, installLayout, press, renderWith, type Harness } from '../live/testkit';
import { ServicesContext } from '../../services';
import { cellBox, nowLine, openingStart, programmeAt, programmesIn, shiftStart, snap, SNAP_SEC, TV_WIDTH_SEC } from './grid';
import { Screen } from './index';
import { guideStrings, nearDay, strings, timing } from './strings';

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

/** Opens the group selector when it is closed. */
async function openGroups() {
  if (!document.querySelector('[data-testid^="guide-rail-"]')) { await act(async () => { screen.getByTestId('guide-group').click(); }); await flush(100); }
}
/** Answers epg.window only when the test opens them; the title tells which channel and request it was made for. */
function holdWindows(h: Harness, tag = 'T') {
  const asks: { idx: number[]; from: number; open(): Promise<void> }[] = [];
  h.data.epg.window = (source, idx, from, to) => {
    h.data.calls.push({ method: 'epg.window', args: [source, idx, from, to] });
    return new Promise<EpgWindow>((resolve) => {
      const n = asks.length;
      asks.push({ idx: [...idx], from, open: async () => {
        // two programmes each, so a shift moves their edge
        const two = idx.flatMap((i) => [i, i]);
        resolve({ ch: Uint32Array.from(idx), start: Uint32Array.from(two, (_, k) => (k % 2 ? from + 3600 : from - 600)), stop: Uint32Array.from(two, (_, k) => (k % 2 ? to + 600 : from + 3600)),
          title: two.map((i) => `${tag}${n}<${i}>`), offsets: Uint32Array.from({ length: idx.length + 1 }, (_, k) => k * 2) });
        await flush(0);
      } });
    });
  };
  return asks;
}
/** A whole press of OK: norigin counts a key as held until its keyup. */
function ok() {
  press('Enter');
  document.body.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
}
const panelText = () => screen.getByTestId('guide-preview').textContent!;
/** Channel indexes of the programmes the panel shows. */
const panelOf = () => Array.from(panelText().matchAll(/<(\d+)>/g), (m) => Number(m[1]));

describe('Guide groups', () => {
  beforeAll(() => installLayout());
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  async function mount() {
    const h = harness({ now: () => NOW });
    useLiveSession.setState({ railId: 'cat:1' });
    const r = renderWith(h, <Screen nav={h.nav} />);
    await flush(100);
    const applied: string[] = [];
    const off = useLiveSession.subscribe((st, was) => { if (st.railId && st.railId !== was.railId) applied.push(st.railId); });
    await openGroups();
    return { h, r, applied, off };
  }
  const focus = async (id: string, ms: number) => { await act(async () => { await setFocus(`guide-rail-${id}`); }); await flush(ms); };

  it('moving quickly through five groups applies only the one the focus rests on', async () => {
    const { h, applied, off } = await mount();
    const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
    const before = h.data.calls.length;
    for (const c of [2, 3, 4, 5, 6]) await focus(`cat:${c}`, 50);
    expect(applied).toEqual([]);
    await flush(1000);
    await flush(100);                                          // the new rows ask after that render
    off();
    expect(applied).toEqual(['cat:6']);
    const asked = h.data.calls.slice(before).filter((c) => c.method === 'epg.window').flatMap((c) => c.args[1] as number[]);
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every((i) => s.members(6).indexOf(i) >= 0)).toBe(true);
  });

  it('OK applies at once and cancels the waiting group; leaving cancels it too', async () => {
    const { r, applied, off } = await mount();
    await focus('cat:2', 100);
    await act(async () => { screen.getByTestId('guide-rail-cat:3').click(); });
    expect(applied).toEqual(['cat:3']);
    await flush(1000);
    expect(applied).toEqual(['cat:3']);
    await openGroups();
    await focus('cat:4', 100);
    r.unmount();
    await flush(1000);
    off();
    expect(applied).toEqual(['cat:3']);
  });

  it('names separators as Live does, the original name included when nothing else is left', async () => {
    const odd = ['★ • _Sport_ • ★', '*****'];
    const heads = async (C: typeof Screen) => {
      const h = harness({ now: () => NOW });
      const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
      const seps = Array.from(s.members(1)).filter((i) => s.flags[i]! & RowFlag.separator).concat(Array.from(s.members(2)).filter((i) => s.flags[i]! & RowFlag.separator));
      const view: SectionView = { ...s, name: (i) => (i === seps[0] ? odd[0]! : i === seps[1] ? odd[1]! : s.name(i)) };
      h.data.section = () => view;
      const out: string[] = [];
      for (const id of ['cat:1', 'cat:2']) {
        useLiveSession.setState({ source: FAKE_SOURCE_ID, railId: id });
        renderWith(h, <C nav={h.nav} />);
        await flush(100);
        out.push(screen.getAllByRole('heading').map((e) => e.textContent!).find((x) => x === 'Sport' || x === '*****' || x === '')!);
        cleanup();
      }
      return out;
    };
    const live = await heads(Live);
    expect(live).toEqual(['Sport', '*****']);
    expect(await heads(Screen)).toEqual(live);
  });
});

describe('Guide programmes', () => {
  beforeAll(() => installLayout());
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  async function mount(hold?: boolean) {
    const h = harness({ now: () => NOW });
    const asks = hold ? holdWindows(h) : [];
    useLiveSession.setState({ railId: 'all' });
    const r = renderWith(h, <Screen nav={h.nav} />);
    await flush(100);
    return { h, r, asks, s: h.data.section(FAKE_SOURCE_ID, 'live')! };
  }

  it.each(['MediaFastForward', 'MediaRewind'])('%s: the window and its programmes change in one update', async (k) => {
    const { h, asks } = await mount(true);
    await asks[0]!.open();
    expect(document.querySelectorAll('[data-testid^="guide-cell-"]').length).toBeGreaterThan(3);
    const touched: string[] = [];
    const note = (l: MutationRecord[]) => {
      for (const m of l) {
        const el = m.target as HTMLElement;
        if (m.type === 'attributes' && /^guide-cell-/.test(el.dataset.testid ?? '') && el.textContent!.includes('T0')) touched.push(el.style.cssText);
      }
    };
    const seen = new MutationObserver(note);
    seen.observe(document.body, { subtree: true, childList: true, attributes: true });
    await act(async () => { press(k); });
    note(seen.takeRecords());
    seen.disconnect();
    expect(touched).toEqual([]);                               // no old programme was drawn again at the new times
    expect(document.querySelectorAll('[data-testid^="guide-cell-"]')).toHaveLength(0);
    expect(panelText()).not.toContain('T0');
    await flush(100);
    expect(h.marks).toContain('epg:window-shifted');
    await asks[1]!.open();
    expect(panelText()).toContain('T1');
  });

  it('a late answer for an older window is dropped', async () => {
    const { asks } = await mount(true);
    press('MediaFastForward');
    await flush(100);
    expect(asks[1]!.from).toBe(asks[0]!.from + 1800);
    await asks[0]!.open();
    expect(document.querySelectorAll('[data-testid^="guide-cell-"]')).toHaveLength(0);
    await asks[1]!.open();
    expect(document.querySelectorAll('[data-testid^="guide-cell-"]').length).toBeGreaterThan(3);
  });

  it('browsing (rows, programmes, windows, groups, old days) reads stored programmes only and opens no stream', async () => {
    const { h, s } = await mount();
    const at = Array.from(s.order('provider')).findIndex((i) => s.flags[i]! & RowFlag.archive);
    expect(at).toBeGreaterThan(0);
    h.data.calls.length = 0;
    for (let k = 0; k < at + 2; k++) { press('ArrowDown'); await flush(20); }
    for (const k of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'ArrowUp']) { press(k); await flush(100); }
    for (let k = 0; k < 14; k++) { press('MediaRewind'); await flush(100); }
    for (let k = 0; k < at; k++) { press(k % 2 ? 'ArrowDown' : 'ArrowUp'); press('MediaRewind'); await flush(100); }
    await flush(2000);
    expect(new Set(h.data.calls.map((c) => c.method))).toEqual(new Set(['epg.window']));
    expect(h.playback.calls.filter((c) => c.method !== 'canPlay')).toEqual([]);
  });

  it('the panel shows only programmes of its own channel, whatever order the answers come in', async () => {
    const { asks, s } = await mount(true);
    const list = Array.from(s.order('provider'));
    const channels = list.filter((i) => !(s.flags[i]! & RowFlag.separator));
    for (let k = 1; k <= 9; k++) {
      press('ArrowDown');
      await flush(k % 3 ? 10 : 80);
      expect(panelOf().every((i) => i === channels[k])).toBe(true);
    }
    expect(panelText()).toContain(s.name(channels[9]!));
    for (const a of asks.slice().reverse()) {
      await a.open();
      expect(panelOf().every((i) => i === channels[9])).toBe(true);
    }
    expect(panelOf()).toEqual([channels[9]]);
  });

  it('a late answer for an older catalogue is dropped: its row numbers mean other channels', async () => {
    const { h, r, asks, s } = await mount(true);
    expect(asks).toHaveLength(1);
    const next: SectionView = { ...s, order: (sort, cat) => Uint32Array.from(s.order(sort, cat)) };
    h.data.section = () => next;
    r.rerender(<ServicesContext.Provider value={{ ...h.services }}><Screen nav={h.nav} /></ServicesContext.Provider>);
    await asks[0]!.open();
    expect(document.body.textContent).not.toContain('T0');
    await flush(100);
    await asks[1]!.open();
    expect(document.body.textContent).toContain('T1');
  });

  it('Left, Right and the window edges move between programmes; Up and Down keep the time; the focus is never lost', async () => {
    const { asks, s } = await mount(true);
    const channels = Array.from(s.order('provider')).filter((i) => !(s.flags[i]! & RowFlag.separator));
    await asks[0]!.open();
    const focused = () => Array.from(document.querySelectorAll('[data-testid^="guide-"][data-focus="1"]'), (e) => (e as HTMLElement).dataset.testid);
    const from = asks[0]!.from;
    expect(focused()).toEqual(['guide-cell-1-0']);
    press('ArrowRight'); await flush(20);
    expect(focused()).toEqual(['guide-cell-1-1']);
    press('ArrowDown'); await flush(20);
    expect(focused()).toEqual(['guide-cell-2-1']);
    expect(panelOf()).toEqual([channels[1]]);
    press('ArrowUp'); await flush(20);
    expect(focused()).toEqual(['guide-cell-1-1']);
    press('ArrowRight'); await flush(100);                 // past the last one
    expect(asks[1]!.from).toBe(from + 1800);
    expect(getCurrentFocusKey()).toBe('guide-1-0');
    expect(focused()).toEqual(['guide-noinfo-1']);         // still focused while it waits
    await asks[1]!.open();
    expect(focused()).toEqual(['guide-cell-1-1']);
    press('ArrowLeft'); await flush(20);
    expect(focused()).toEqual(['guide-cell-1-0']);
    for (const k of [2, 3, 4]) {                           // every Left on the first one moves the window, as perf.spec expects
      press('ArrowLeft'); await flush(100);
      expect(asks[k]!.from).toBe(from + 1800 * (2 - k));
      await asks[k]!.open();
      expect(getCurrentFocusKey()).toBe('guide-1-0');
      expect(focused()).toEqual(['guide-cell-1-0']);
    }
  });

  it('a held Left moves the window at every repeat, before the programmes arrive', async () => {
    const { h, asks } = await mount(true);
    for (let k = 0; k < 5; k++) { press('ArrowLeft', { repeat: true }); await flush(10); }
    await flush(100);
    expect(getCurrentFocusKey()).toBe('guide-1-0');
    expect(asks.map((a) => a.from)).toEqual([openingStart(NOW / 1000), openingStart(NOW / 1000) - 5 * 1800]);
    expect(h.marks.filter((m) => m === 'epg:window-shifted').length).toBeGreaterThan(0);
  });

  it('opens on the programme on air, not on the one that has ended', async () => {
    // 21:05, five minutes after a change of programme: the window opens at 20:00, on the one before.
    vi.setSystemTime(NOW + 18 * 60_000);
    const { asks } = await mount(true);
    expect(asks[asks.length - 1]!.from).toBe(openingStart((NOW + 18 * 60_000) / 1000));
    await asks[asks.length - 1]!.open();
    expect(screen.getByTestId('guide-progress')).toBeTruthy();
    expect(screen.getByTestId('guide-channel').textContent).toContain('min left');
  });

  it('"Now" comes back to the opening window and to the programme on air', async () => {
    const { asks } = await mount(true);
    for (let k = 0; k < 4; k++) press('MediaFastForward');
    await flush(100);
    expect(screen.queryByTestId('guide-now-line')).toBeNull();
    await act(async () => { screen.getByTestId('guide-now').click(); });
    await flush(100);
    const last = asks[asks.length - 1]!;
    expect(last.from).toBe(openingStart(NOW / 1000));
    await last.open();
    expect(screen.getByTestId('guide-now-line')).toBeTruthy();
    expect(screen.getByTestId('guide-progress')).toBeTruthy();
    expect(screen.getByTestId('guide-channel').textContent).toContain('13 min left'); // 20:47, until 21:00
    expect(getCurrentFocusKey()).toBe('guide-1-0');
  });

  it('earlier programmes of an archive channel: only OK asks for them, once; then OK plays the channel', async () => {
    const { h, s } = await mount();
    const pos = Array.from(s.order('provider')).findIndex((i) => s.flags[i]! & RowFlag.archive && !h.data.hasEpg(i));
    const i = s.order('provider')[pos]!;
    await act(async () => { await setFocus(`guide-${pos}-0`); });
    for (let k = 0; k < 6; k++) press('MediaRewind');
    await flush(200);
    const asked = () => h.data.calls.filter((c) => c.method === 'epg.archive').map((c) => (c.args[0] as { rid: number }).rid);
    expect(screen.getByTestId(`guide-noinfo-${pos}`).textContent).toBe(strings.en.loadEarlier);
    expect(asked()).toEqual([]);
    ok(); ok();
    await flush(50);
    expect(asked()).toEqual([1000 + i]);
    expect(h.playback.callsOf('play')).toEqual([]);
    expect(screen.queryByTestId(`guide-noinfo-${pos}`)).toBeNull();
    expect(screen.getByTestId(`guide-cell-${pos}-0`)).toBeTruthy();
    expect(screen.getByTestId('guide-preview').textContent).toContain(screen.getByTestId(`guide-cell-${pos}-0`).firstElementChild!.textContent);
    press('MediaRewind');
    await flush(100);
    expect(asked()).toHaveLength(1);
    fireEvent.click(screen.getByTestId(`guide-cell-${pos}-0`));
    await flush(50);
    expect(h.playback.callsOf('play')).toHaveLength(1);
  });

  it('a press whose row is still read when the catalogue changes plays nothing: the row number may mean another channel', async () => {
    const { h, s } = await mount();
    const rows = holdRows(h);
    fireEvent.click(screen.getByTestId('guide-row-2').querySelector('[data-testid^="guide-cell-"],[data-testid^="guide-noinfo-"]')!);
    await flush(0);
    expect(rows).toHaveLength(1);
    const next: SectionView = { ...s };
    h.data.section = () => next;
    rows[0]!.open();
    await flush(50);
    expect(h.playback.callsOf('play')).toEqual([]);
    expect(h.navCalls).toEqual([]);
  });

  it('marks the channel that plays', async () => {
    const { h, s } = await mount();
    const colour = (pos: number) => getComputedStyle(Array.from(screen.getByTestId(`guide-row-${pos}`).querySelectorAll('div')).find((e) => e.childElementCount === 0 && e.textContent === String(s.num![pos]))!).color;
    const plain = colour(2);
    fireEvent.click(screen.getByTestId('guide-row-2').querySelector('[data-testid^="guide-cell-"],[data-testid^="guide-noinfo-"]')!);
    await flush(50);
    expect(h.playback.state().status).toBe('playing');
    expect(colour(2)).not.toBe(plain);
    expect(colour(3)).toBe(plain);
    await act(async () => { await h.playback.stop(); });
    expect(colour(2)).toBe(plain);
  });

  it('Back closes the group selector first, then leaves; closing cancels the waiting group', async () => {
    const { h } = await mount();
    await openGroups();
    expect(getCurrentFocusKey()).toBe('guide-rail-all');
    await act(async () => { await setFocus('guide-rail-cat:2'); });
    press('Escape');
    await flush(500);
    expect(screen.queryByTestId('guide-groups')).toBeNull();
    expect(getCurrentFocusKey()).toBe('guide-group');
    expect(useLiveSession.getState().railId).toBe('all');
    expect(h.navCalls).toEqual([]);
    press('Escape');
    expect(h.navCalls).toEqual([{ method: 'back' }]);
  });

  it('a group that rests keeps the focus in the selector; OK closes it on the first channel', async () => {
    const { s } = await mount();
    await openGroups();
    await act(async () => { await setFocus('guide-rail-cat:2'); });
    await flush(500); await flush(100);
    expect(useLiveSession.getState().railId).toBe('cat:2');
    expect(getCurrentFocusKey()).toBe('guide-rail-cat:2');
    ok();
    await flush(100); await flush(100);
    expect(screen.queryByTestId('guide-groups')).toBeNull();
    const first = Array.from(s.members(2)).findIndex((i) => !(s.flags[i]! & RowFlag.separator));
    expect(getCurrentFocusKey()).toBe(`guide-${first}-0`);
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
  const click = async (id: string) => {
    if (id.startsWith('guide-rail-')) await openGroups();
    await act(async () => { screen.getByTestId(id).click(); });
    await flush(100);
  };
  const asked = (h: Awaited<ReturnType<typeof mount>>['h']) => h.data.calls.filter((c) => c.method === 'epg.window').reduce<number[]>((l, c) => l.concat(c.args[1] as number[]), []);

  it('locked → unlocked with the shared PIN → relocked: rail, rows, panel and programme requests', async () => {
    const { h, s, hidden } = await mount();
    // By number (the text starts with it): a channel name may be part of another one.
    const inCat1 = (text: string) => Array.from(s.members(1)).some((i) => s.num![i] === parseInt(text, 10));
    const closed = async () => {
      await openGroups();
      expect(screen.queryByTestId('guide-rail-cat:1')).toBeNull();
      expect(screen.getByTestId('guide-rail-locked')).toBeTruthy();
      expect(screen.getAllByTestId(/^guide-row-/).length).toBeGreaterThan(0);
      expect(screen.getAllByTestId(/^guide-row-/).some((e) => inCat1(e.textContent!))).toBe(false);
      expect(screen.getByTestId('guide-channel').textContent).toMatch(/^\d/);
      expect(inCat1(screen.getByTestId('guide-channel').textContent!)).toBe(false);
    };
    await closed();
    expect(asked(h).some((i) => hidden.has(i))).toBe(false);
    await click('guide-rail-locked');
    expect(screen.queryAllByTestId(/^guide-row-/)).toHaveLength(0);
    act(() => { for (const d of '1234') press(d); });
    await flush(100);
    expect(screen.queryByTestId('live-pin')).toBeNull();
    await click('guide-rail-cat:1');
    expect(screen.getAllByTestId(/^guide-row-/).every((e) => inCat1(e.textContent!))).toBe(true);
    await openGroups();
    await act(async () => { await setFocus('guide-rail-relock'); });
    await flush(1000);                                                      // focus alone does not lock
    expect(screen.getByTestId('guide-rail-cat:1')).toBeTruthy();
    const before = asked(h).length;
    await click('guide-rail-relock');
    await closed();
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
  it('say when a programme starts and how long it lasts, in both languages', () => {
    const it = guideStrings('it'), en = guideStrings('en');
    const now = 1_000_000_000;
    expect(timing(it, now + 16 * 60 - 5, now + 9000, now)).toBe('inizia tra 16 min');
    expect(timing(it, now - 60, now + 77 * 60, now)).toBe('mancano 1 h 17 min');
    expect(timing(en, now - 60, now + 60 * 60, now)).toBe('1 h left');
    expect(timing(it, now - 60, now, now)).toBe('terminato');
  });

  it('name the near days across a clock change', () => {
    const t = guideStrings('it');
    const at = (d: number, h: number) => new Date(2026, 9, d, h, 30).getTime() / 1000; // 25 October 2026: winter time in Europe
    expect([24, 25, 26, 27].map((d) => nearDay(t, at(d, 23), at(25, 0)))).toEqual(['Ieri', 'Oggi', 'Domani', undefined]);
  });

  it('exist in both locales for Guide', () => {
    expect(Object.keys(strings.it).sort()).toEqual(Object.keys(strings.en).sort());
    for (const v of [...Object.values(strings.it), ...Object.values(strings.en)]) expect(v.length).toBeGreaterThan(0);
  });
});
