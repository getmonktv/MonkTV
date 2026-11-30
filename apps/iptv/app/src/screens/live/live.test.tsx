// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { RowFlag, type RowView, type SectionView } from '../../contracts';
import { blockedRows, isUnlocked, lockNow, unlock } from '../../data/access';
import { itemKeyOf } from '../../data/item-key';
import { getCurrentFocusKey, setFocus } from '../../focus';
import { createNavStore } from '../../nav/store';
import { ServicesContext } from '../../services';
import { Shell, type ShellProps } from '../../shell/Shell';
import { FAKE_SOURCE_ID } from '../../testing/fake-data';
import { Screen as PlayerScreen } from '../player/index';
import { PinPrompt } from '../access/PinPrompt';
import { PREF } from '../settings/prefs';
import { Screen } from './index';
import { cellRenderProbe } from './ChannelRow';
import { findByNumber, groupNumbers, initials, numbering } from './channels';
import { buildRail, RUN_MIN, runPrefix, sectionStats, visibleRail } from './rail';
import { notePlayed, previousChannel, useLiveSession } from './session';
import { strings } from './strings';
import { harness, installLayout, press, realPlayback, renderWith, type Harness } from './testkit';

const last = <T,>(a: readonly T[]): T | undefined => a[a.length - 1];
const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

beforeAll(() => installLayout());
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); cellRenderProbe.current = undefined; lockNow(); vi.restoreAllMocks(); vi.useRealTimers(); });

async function mount(h: Harness = harness(), params?: Record<string, string | number>) {
  const r = renderWith(h, <Screen nav={h.nav} {...(params ? { params } : {})} />);
  await flush(100); // past the EPG batch window
  return { h, r, s: h.data.section(FAKE_SOURCE_ID, 'live')! };
}

describe('Live screen', () => {
  it('renders rail, list and preview; separators render as headers', async () => {
    const { r, s } = await mount();
    expect(screen.getByTestId('live-rail-all')).toBeTruthy();
    expect(screen.getByTestId('live-rail-fav')).toBeTruthy();
    expect(screen.getByTestId('live-rail-catchup')).toBeTruthy();
    expect(screen.getByTestId(`live-rail-cat:0`).textContent).toContain('Generalisti');
    const headers = screen.getAllByRole('heading');
    expect(headers.length).toBeGreaterThan(0);
    expect(headers[0]!.textContent).toBe('Generalisti');
    // the separator row is a header, not a focusable channel row
    expect(s.flags[0]! & RowFlag.separator).toBeTruthy();
    expect(r.container.querySelector('[data-testid="live-row-0"]')).toBeNull();
    expect(screen.getByTestId('live-row-1').textContent).toContain('1');
    expect(screen.getByTestId('live-preview')).toBeTruthy();
  });

  it('applies rail focus after 200 ms of rest: 5 quick focus moves → 1 list rebuild', async () => {
    const { h, s } = await mount();
    const spy = vi.spyOn(s, 'members');
    h.marks.length = 0;
    const firstGroup = visibleRail(buildRail({ section: s, source: FAKE_SOURCE_ID, t: strings.en, favorites: [], history: [] }), new Set())
      .findIndex((e) => e.id === 'cat:0');
    for (let k = 0; k < 5; k++) { await act(async () => { await setFocus(`live-rail-${firstGroup + k}`); }); await flush(50); }
    expect(spy).not.toHaveBeenCalled();
    await flush(250);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(4);
    expect(h.marks.filter((m) => m === 'nav:category-painted')).toHaveLength(1);
    expect(useLiveSession.getState().railId).toBe('cat:4');
  });

  it('a focus change re-renders at most 2 cells', async () => {
    await mount();
    await act(async () => { await setFocus('live-ch-2'); });
    await flush(20);
    const rendered = new Set<number>();
    let renders = 0;
    cellRenderProbe.current = (pos) => { rendered.add(pos); renders++; };
    await act(async () => { await setFocus('live-ch-3'); });
    await flush(20);
    expect([...rendered].sort()).toEqual([2, 3]);
    expect(renders).toBeLessThanOrEqual(4); // norigin + zustand may each touch the two cells
  });

  it('OK plays the focused row through playback.play and opens the player', async () => {
    const { h, s } = await mount();
    await act(async () => { await setFocus('live-ch-3'); });
    press('Enter');
    await flush(10);
    const plays = h.playback.callsOf('play');
    expect(plays).toHaveLength(1);
    expect(plays[0]!.args[0].ref.rid).toBe(1000 + 3);
    expect(plays[0]!.args[0].row?.name).toBe(s.name(3));
    expect(last(h.navCalls)).toMatchObject({ method: 'push', screen: 'player' });
  });

  it('number entry plays the row with that number; 0 = last channel', async () => {
    const { h, s } = await mount();
    press('1'); press('2');
    await flush(10);
    const want = s.num!.indexOf(12);
    expect(screen.getByTestId('live-number-name').textContent).toBe(s.name(want));
    expect(h.playback.callsOf('play')).toHaveLength(0);
    await flush(2100);
    expect(h.playback.callsOf('play').map((c) => c.args[0].ref.rid)).toEqual([1000 + want]);
    // a second number committed with OK, then '0' goes back to 12
    press('3'); press('0'); press('Enter');
    await flush(10);
    const thirty = s.num!.indexOf(30);
    press('0');
    await flush(10);
    expect(h.playback.callsOf('play').map((c) => c.args[0].ref.rid)).toEqual([1000 + want, 1000 + thirty, 1000 + want]);
  });

  it('caps number entry at 6 digits and reports unknown numbers', async () => {
    await mount();
    for (const d of '9876543') press(d);
    await flush(10);
    expect(screen.getByTestId('live-number').textContent).toContain('987654');
    expect(screen.getByTestId('live-number').textContent).not.toContain('9876543');
    expect(screen.getByTestId('live-number-name').textContent).toBe(strings.en.numberNotFound);
  });

  it('CH± calls playback.zap', async () => {
    const { h } = await mount();
    press('PageUp'); press('PageDown'); press('PageUp');
    expect(h.playback.callsOf('zap').map((c) => c.args[0])).toEqual([1, -1, 1]);
  });

  it('defers logos while a key repeats faster than 8 Hz and sets them after 120 ms of rest', async () => {
    const { r } = await mount();
    expect(r.container.querySelectorAll('[data-testid="live-logo"]').length).toBeGreaterThan(0);
    // hold a key at 20 Hz while the rail moves to another group: the new rows mount during the repeat
    await act(async () => { await setFocus('live-rail-5'); });
    for (let k = 0; k < 8; k++) { press('F3', { repeat: k > 0 }); await flush(50); }
    expect(r.container.querySelectorAll('[data-testid="live-logo"]').length).toBe(0);
    expect(r.container.querySelectorAll('[data-testid="live-logo-placeholder"]').length).toBeGreaterThan(0);
    await flush(130);
    expect(r.container.querySelectorAll('[data-testid="live-logo"]').length).toBeGreaterThan(0);
  });

  it('fetches now/next only for mounted rows, in one batch', async () => {
    const { h, r } = await mount();
    const calls = h.data.calls.filter((c) => c.method === 'epg.nowNext');
    expect(calls).toHaveLength(1);
    const asked = calls[0]!.args[1] as number[];
    const mounted = r.container.querySelectorAll('[data-testid^="live-row-"]').length;
    expect(asked.length).toBeLessThanOrEqual(mounted);
    expect(asked.every((i) => h.data.hasEpg(i))).toBe(true);
  });

  it('now/next is empty while it loads, then the programme or "No information"', async () => {
    const h = harness();
    const answer = gate();
    // Every mounted row is asked; the answer leaves out the last one (no slot).
    const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
    for (let i = 0; i < s.count; i++) s.flags[i] = s.flags[i]! & ~RowFlag.noEpg;
    const real = h.data.epg.nowNext;
    let asked: readonly number[] = [];
    h.data.epg.nowNext = async (source, idx) => { asked = idx; await answer.wait; return real(source, idx.slice(0, -1)); };
    await mount(h);
    const line = (i: number) => screen.getByTestId(`live-row-${i}`).textContent!;
    const noInfo = (i: number) => line(i).endsWith(strings.en.noInfo);
    expect(asked.length).toBeGreaterThan(2);
    expect(asked.some(noInfo)).toBe(false);
    answer.open();
    await flush(10);
    const missing = last(asked)!;
    for (const i of asked) expect(noInfo(i)).toBe(i === missing || !h.data.hasEpg(i));
    const w = await real(FAKE_SOURCE_ID, asked);
    asked.forEach((i, k) => { if (!noInfo(i)) expect(line(i)).toContain(w.title[w.offsets[k]!]); });
    expect(asked.some((i) => h.data.hasEpg(i) && i !== missing)).toBe(true);
  });

  it('Back closes overlays, then leaves the list for the rail, then pops the screen', async () => {
    const { h } = await mount();
    press('4');
    press('Escape');
    expect(screen.queryByTestId('live-number')).toBeNull();
    expect(h.navCalls).toHaveLength(0);
    press('Escape'); // list → rail
    expect(h.navCalls).toHaveLength(0);
    press('Escape'); // rail → nav.back
    expect(last(h.navCalls)).toMatchObject({ method: 'back' });
  });

  it('emits nav:back-focused when returning from the player', async () => {
    const h = harness();
    useLiveSession.setState({ returning: true });
    await mount(h);
    await flush(20);
    expect(h.marks).toContain('nav:back-focused');
    expect(useLiveSession.getState().returning).toBe(false);
  });

  it('"OK previews first" plays in the preview pane, the second OK goes full screen', async () => {
    const { h } = await mount(harness(), { okPreviews: 1 });
    await act(async () => { await setFocus('live-ch-2'); });
    press('Enter');
    await flush(10);
    expect(h.playback.callsOf('play')).toHaveLength(1);
    expect(last(h.playback.callsOf('layout'))!.args[0]).toBe('preview');
    expect(h.navCalls).toHaveLength(0);
    press('Enter');
    await flush(10);
    expect(h.playback.callsOf('play')).toHaveLength(1);
    expect(last(h.navCalls)).toMatchObject({ method: 'push', screen: 'player' });
  });
});

/** A promise the test resolves. */
function gate() {
  let open!: () => void;
  const wait = new Promise<void>((r) => { open = r; });
  return { wait, open };
}
/** Live rows answer (per request, in order) only when the test opens them. */
function holdRows(h: Harness) {
  const real = h.data.row.bind(h.data);
  const asked: { i: number; open(): void }[] = [];
  h.data.row = (source, kind, i) => new Promise<RowView>((resolve) => { asked.push({ i, open: () => resolve(real(source, kind, i)) }); });
  return asked;
}
const ok = async (pos: number) => { await act(async () => { await setFocus(`live-ch-${pos}`); }); press('Enter'); await act(async () => { await Promise.resolve(); }); };
const pushes = (h: Harness) => h.navCalls.filter((c) => c.screen === 'player').length;

describe('Live: a play that is still starting', () => {
  const modes: [string, Record<string, string | number> | undefined][] = [['full screen', undefined], ['preview first', { okPreviews: 1 }]];

  it.each(modes)('%s: leaving while the row is read plays nothing', async (_n, params) => {
    const { h, r } = await mount(harness(), params);
    const rows = holdRows(h);
    await ok(3);
    expect(rows.map((x) => x.i)).toEqual([3]);
    r.unmount();
    rows[0]!.open();
    await flush(50);
    expect(h.playback.callsOf('play')).toHaveLength(0);
    expect(h.playback.callsOf('stop')).toHaveLength(0);
    expect(h.playback.callsOf('layout')).toHaveLength(0);
    expect(pushes(h)).toBe(0);
    expect(useLiveSession.getState().recent).toEqual([]);
  });

  it.each(modes)('%s: leaving during play() stops it once, with no Player and no preview', async (_n, params) => {
    const { h, r } = await mount(harness(), params);
    const g = gate();
    h.playback.holdPlay = g.wait;
    await ok(3);
    await flush(10);
    expect(h.playback.callsOf('play')).toHaveLength(1);
    r.unmount();
    expect(h.playback.callsOf('stop')).toHaveLength(1);
    g.open();
    await flush(50);
    expect(h.playback.callsOf('stop')).toHaveLength(1);
    expect(h.playback.callsOf('layout')).toHaveLength(0);
    expect(pushes(h)).toBe(0);
  });

  it('leaving while the preview is measured sets no layout any more (the Shell stops the preview: start-play.limits)', async () => {
    const { h, r } = await mount(harness(), { okPreviews: 1 });
    await ok(3);
    for (let k = 0; k < 20; k++) await act(async () => { await Promise.resolve(); }); // no timer: the box is still measured
    expect(h.playback.state()).toMatchObject({ status: 'playing', layout: 'preview' }); // the stream has its picture at once
    r.unmount();
    await h.playback.stop();
    const layouts = h.playback.callsOf('layout').length;
    await flush(50);
    expect(h.playback.callsOf('layout')).toHaveLength(layouts);
    expect(h.playback.state().layout).toBe('hidden');
  });

  it('a source change during play() stops it', async () => {
    const { h } = await mount();
    const g = gate();
    h.playback.holdPlay = g.wait;
    await ok(3);
    await flush(10);
    const section = h.data.section.bind(h.data);
    h.data.activeSource = () => 'src_b';
    h.data.section = (_s, kind) => section(FAKE_SOURCE_ID, kind);
    await act(async () => { h.data.emitSync({ source: 'src_b', phase: 'idle' }); });
    expect(h.playback.callsOf('stop')).toHaveLength(1);
    g.open();
    await flush(50);
    expect(pushes(h)).toBe(0);
  });

  it.each([['in order', [0, 1]], ['the newest first', [1, 0]]])('two OKs, rows answering %s: only the newest plays, Player opens once', async (_n, order) => {
    for (const [, params] of modes) {
      const { h, r } = await mount(harness(), params);
      const rows = holdRows(h);
      await ok(3);
      await ok(4);
      for (const k of order as number[]) { rows[k]!.open(); await flush(20); }
      expect(h.playback.callsOf('play').map((c) => c.args[0].ref.rid)).toEqual([1004]);
      expect(useLiveSession.getState().recent).toEqual([4]);
      expect(pushes(h)).toBe(params ? 0 : 1);
      expect(new Set(h.playback.callsOf('layout').map((c) => c.args[0]))).toEqual(new Set(params ? ['preview'] : [])); // set, then measured
      r.unmount();
      expect(h.playback.callsOf('stop')).toHaveLength(0);
    }
  });

  it('a replaced press never stops the newer play or opens Player again', async () => {
    const { h, r } = await mount();
    const g = gate();
    h.playback.holdPlay = g.wait;
    await ok(3);
    await flush(10);
    h.playback.holdPlay = undefined;
    await ok(4);
    await flush(10);
    expect(pushes(h)).toBe(1);
    r.unmount();                                          // Player opened
    g.open();
    await flush(50);
    expect(h.playback.callsOf('play').map((c) => c.args[0].ref.rid)).toEqual([1003, 1004]);
    expect(h.playback.callsOf('stop')).toHaveLength(0);
    expect(pushes(h)).toBe(1);
  });

  it('leaving while a newer press still reads its row also stops the older play that is opening', async () => {
    const { h, r } = await mount();
    const g = gate();
    h.playback.holdPlay = g.wait;
    await ok(3);
    await flush(10);
    holdRows(h);
    await ok(4);
    r.unmount();
    expect(h.playback.callsOf('stop')).toHaveLength(1);
    g.open();
    await flush(50);
    expect(pushes(h)).toBe(0);
  });

  it('a finished play is never stopped: full screen, preview, and the second and third OK on the same preview', async () => {
    const full = await mount();
    await ok(3);
    await flush(10);
    expect(pushes(full.h)).toBe(1);
    full.r.unmount();
    expect(full.h.playback.callsOf('stop')).toHaveLength(0);
    const { h, r } = await mount(harness(), { okPreviews: 1 });
    await ok(3);
    await flush(10);
    await ok(3);                                          // second OK: layout only, Player opens
    await flush(10);
    expect(pushes(h)).toBe(1);
    r.unmount();
    h.playback.layout('full');                            // Player, then Back to the preview pane
    h.playback.layout('preview');
    const back = renderWith(h, <Screen nav={h.nav} params={{ okPreviews: 1 }} />);
    await flush(100);
    await ok(3);                                          // third OK
    await flush(10);
    expect(pushes(h)).toBe(2);
    back.unmount();
    expect(h.playback.callsOf('play')).toHaveLength(1);
    expect(h.playback.callsOf('stop')).toHaveLength(0);
  });

  it('real controller: leaving during the account check opens nothing and leaves no lease', async () => {
    const h = harness();
    const g = gate();
    const x = realPlayback(h, { active: 0, max: 1, hold: g.wait });
    const { r } = await mount(h, { okPreviews: 1 });
    await ok(3);
    await flush(10);
    expect(x.asks).toBe(1);
    r.unmount();
    g.open();
    await flush(30_000);
    expect(x.loads).toEqual([]);
    expect(x.leases).toBe(0);
    expect(x.playback.state()).toMatchObject({ status: 'idle', layout: 'hidden' });
    expect(pushes(h)).toBe(0);
  });
  it('real controller: Back during the opening cancels it and keeps the focus; the next Back goes to the categories', async () => {
    const g = gate();
    const h = harness();
    const x = realPlayback(h, { active: 0, max: 1, hold: g.wait });
    await mount(h, {});
    await ok(3);
    await flush(100);
    expect(x.asks).toBe(1);
    press('Escape');
    await flush(100);
    expect(getCurrentFocusKey()).toBe('live-ch-3');
    g.open();
    await flush(10_000);
    expect([x.loads, x.leases, pushes(h), x.playback.state().status]).toEqual([[], 0, 0, 'idle']);
    press('Escape');
    await flush(100);
    expect(getCurrentFocusKey()).toMatch(/^live-rail-/);
  });
});

describe('hide and show with the real controller: Player has its picture', () => {
  it('a channel pick whose row arrives while the app is hidden', async () => {
    const h = harness();
    const x = realPlayback(h, { active: 0, max: 5 });
    const row = await h.data.row(FAKE_SOURCE_ID, 'live', 4);
    const r = renderWith(h, <PlayerScreen nav={h.nav} params={{ idx: 4 }} />);
    await act(async () => { await x.playback.play({ ref: row.ref, row }); });
    await flush(15_000);
    useLiveSession.setState({ source: FAKE_SOURCE_ID, list: [2, 4] });
    press('ArrowLeft');
    await flush(10);
    const rows = holdRows(h);
    fireEvent.click(r.container.querySelector('[data-testid^="player-opt-"]')!);
    await act(async () => { void x.playback.setHidden(true); await vi.advanceTimersByTimeAsync(1_000); });
    expect(rows.map((y) => y.i)).toEqual([2]);
    rows[0]!.open();
    await flush(10);
    await act(async () => { void x.playback.setHidden(false); await vi.advanceTimersByTimeAsync(5_000); });
    expect(x.loads).toEqual([1004, 1002]);
    expect(x.leases).toBe(1);
    expect(x.playback.state()).toMatchObject({ status: 'playing', layout: 'full' });
  });

  it.each([0, 80])('an OK in Live that opens Player while hidden, during the account check (close of %d ms)', async (stopMs) => {
    const h = harness();
    const g = gate();
    const x = realPlayback(h, { active: 0, max: 5, hold: g.wait, stopMs });
    h.nav = { ...h.nav, push: (screen, params) => {
      if (screen === 'player') r.rerender(<ServicesContext.Provider value={h.services}><PlayerScreen nav={h.nav} {...(params ? { params } : {})} /></ServicesContext.Provider>);
    } };
    const { r } = await mount(h);
    await ok(3);
    await flush(10);
    expect(x.asks).toBe(1);
    await act(async () => { void x.playback.setHidden(true); await vi.advanceTimersByTimeAsync(1_000); });
    g.open();
    expect(screen.getByTestId('screen-player')).toBeTruthy();
    expect(x.loads).toEqual([]);
    await act(async () => { void x.playback.setHidden(false); await vi.advanceTimersByTimeAsync(5_000); });
    expect(x.loads).toEqual([1003]);
    expect(x.leases).toBe(1);
    expect(x.playback.state()).toMatchObject({ status: 'playing', layout: 'full' });
  });
});

describe('Live: CH± while an OK still reads its row', () => {
  const previews = { okPreviews: 1 };

  it.each([['CH+', 'PageUp', 1004], ['CH-', 'PageDown', 1002]])('%s wins: it steps from the preview and the OK opens nothing', async (_n, key, next) => {
    const h = harness();
    const x = realPlayback(h, { active: 0, max: 5 });
    await mount(h, previews);
    await ok(3);
    await flush(15_000);
    expect(x.playback.state()).toMatchObject({ status: 'playing', layout: 'preview' });
    const rows = holdRows(h);
    await ok(6);
    press(key);
    await flush(50);
    rows[0]!.open();
    await flush(5_000);
    expect(x.loads).toEqual([1003, next]);
    expect(x.leases).toBe(1);
    expect(x.playback.state()).toMatchObject({ status: 'playing', layout: 'preview' });
    expect(useLiveSession.getState().recent).toEqual([next - 1000, 3]); // the channel CH± opened, never row 6
  });

  it.each([['full screen', undefined], ['preview first', previews]])('%s: with an older play that is still opening there is nothing to step from: the OK plays', async (_n, params) => {
    const h = harness();
    const g = gate();
    const x = realPlayback(h, { active: 0, max: 5, hold: g.wait });
    await mount(h, params);
    await ok(3);                                          // waits for the panel
    await flush(10);
    const rows = holdRows(h);
    await ok(6);
    press('PageUp');
    g.open();
    await flush(50);
    rows[0]!.open();
    await flush(5_000);
    expect(x.loads).toEqual([1006]);
    expect(x.leases).toBe(1);
    expect(pushes(h)).toBe(params ? 0 : 1);
    expect(x.playback.state().layout).toBe(params ? 'preview' : 'hidden'); // Player sets 'full' when it opens
  });

  it.each([['full screen', undefined], ['preview first', previews]])('%s: the older play opens nothing while the OK reads its row, and CH± leaves the OK', async (_n, params) => {
    const h = harness();
    const g = gate();
    const x = realPlayback(h, { active: 0, max: 5, hold: g.wait });
    const { r } = await mount(h, params);
    await ok(3);
    await flush(10);
    const rows = holdRows(h);
    await ok(6);
    g.open();
    await flush(5_000);                                   // the OK on 6 is newer than 1003
    expect([x.loads, x.leases]).toEqual([[], 0]);
    expect(pushes(h)).toBe(0);
    expect(x.playback.state().layout).toBe('hidden');
    press('PageUp');
    rows[0]!.open();
    await flush(5_000);
    expect(x.loads).toEqual([1006]);
    expect(pushes(h)).toBe(params ? 0 : 1);
    expect(x.playback.state().layout).toBe(params ? 'preview' : 'hidden');
    r.unmount();                                          // handed over: leaving stops nothing
    await flush(50);
    expect(x.leases).toBe(1);
  });

  it('CH± from a preview that is still measured: the OK that reads its row opens nothing', async () => {
    const h = harness();
    const x = realPlayback(h, { active: 0, max: 5 });
    await mount(h, previews);
    await ok(3);
    for (let k = 0; k < 30; k++) await act(async () => { await Promise.resolve(); }); // no timer: the box is still measured
    expect(x.playback.state()).toMatchObject({ status: 'playing', layout: 'preview' });
    holdRows(h);
    await ok(6);
    await flush(5_000);
    press('PageUp');
    await flush(5_000);
    expect(x.loads).toEqual([1003, 1004]);
    expect(x.playback.state()).toMatchObject({ status: 'playing', layout: 'preview' });
  });

  it.each([['CH+', 'PageUp', 1004], ['CH-', 'PageDown', 1002]])('%s also cancels the digits typed before it', async (_n, key, next) => {
    const h = harness();
    const x = realPlayback(h, { active: 0, max: 5 });
    await mount(h, previews);
    await ok(3);
    await flush(15_000);
    press('1'); press('2');
    await flush(100);
    press(key);
    await flush(10);
    expect(screen.queryByTestId('live-number')).toBeNull();
    await flush(10_000);
    expect(x.loads).toEqual([1003, next]);
    expect(x.playback.state()).toMatchObject({ status: 'playing', layout: 'preview' });
    press('3');                                           // a new number starts empty
    await flush(10);
    expect(screen.getByTestId('live-number').textContent).toMatch(/^3\D/);
  });

  it.each([['when nothing plays', undefined], ['while its stream still closes', 3_000]])('with nothing to step from (%s) CH± keeps the digits', async (_n, stopMs) => {
    const h = harness();
    const x = realPlayback(h, { active: 0, max: 5, ...(stopMs ? { stopMs } : {}) });
    if (stopMs) {
      const row = await h.data.row(FAKE_SOURCE_ID, 'live', 3);
      await x.playback.play({ ref: row.ref, row });
      await flush(15_000);
      void x.playback.stop();
    }
    const { s } = await mount(h, previews);
    press('1'); press('2');
    await flush(100);
    press('PageUp');
    await flush(10);
    expect(screen.getByTestId('live-number')).toBeTruthy();
    await flush(25_000);
    expect(x.loads).toEqual([...(stopMs ? [1003] : []), 1000 + s.num!.indexOf(12)]);
  });

  it('with nothing to step from CH± does nothing and the OK plays', async () => {
    const { h } = await mount();
    const rows = holdRows(h);
    await ok(3);
    press('PageUp');
    rows[0]!.open();
    await flush(50);
    expect(h.playback.callsOf('play').map((c) => c.args[0].ref.rid)).toEqual([1003]);
    expect(pushes(h)).toBe(1);
  });

  it('back from Player while its stream still closes, CH± does nothing and the OK plays', async () => {
    const h = harness();
    const x = realPlayback(h, { active: 0, max: 5, stopMs: 500 });
    const row = await h.data.row(FAKE_SOURCE_ID, 'live', 3);
    await x.playback.play({ ref: row.ref, row });
    x.playback.layout('full');
    await flush(15_000);
    x.playback.layout('hidden');                          // as Player's Back
    void x.playback.stop();
    await mount(h);
    const rows = holdRows(h);
    await ok(6);
    press('PageUp');
    rows[0]!.open();
    await flush(5_000);
    expect(x.loads).toEqual([1003, 1006]);
    expect(pushes(h)).toBe(1);
  });

  it('CH± after play() has started still opens Player', async () => {
    const { h } = await mount();
    const g = gate();
    h.playback.holdPlay = g.wait;
    await ok(3);
    await flush(10);
    press('PageUp');
    g.open();
    await flush(50);
    expect(h.playback.callsOf('zap').map((c) => c.args[0])).toEqual([1]);
    expect(pushes(h)).toBe(1);
    expect(h.playback.callsOf('stop')).toHaveLength(0);
  });
});

describe('Live: the old stream still closes (real Shell, Player and controller)', () => {
  const closes = [80, 500];
  beforeAll(async () => { await Promise.all([import('../player/index'), import('../home/index')]); }); // the Shell's lazy screens

  /** The app on Live; 'OK previews first' with `previews`. */
  async function app(previews: boolean) {
    const h = harness();
    const o: Parameters<typeof realPlayback>[1] = { active: 0, max: 5 };
    const x = realPlayback(h, o);
    Object.assign(h.data, { warnings: () => [], thread: () => undefined, setActivity: () => undefined });
    const services = { ...h.services, settings: { get: (k: string) => (k === PREF.previews ? previews : undefined), on: () => () => undefined } };
    const nav = createNavStore('live');
    renderWith(h, <Shell services={services as unknown as ShellProps['services']} nav={nav} />);
    await flush(100);
    const go = async (f: () => void) => { await act(async () => { f(); }); await flush(5); };
    const top = () => nav.getState().stack[nav.getState().stack.length - 1]!.screen;
    /** To Home and back to Live, before the close ends. */
    const homeAndBack = async () => {
      await go(() => nav.push('home'));
      expect(screen.getByTestId('screen-home')).toBeTruthy();
      await go(() => nav.back());
      expect(screen.getByTestId('screen-live')).toBeTruthy();
    };
    return { h, o, x, top, homeAndBack };
  }
  const playing = (x: ReturnType<typeof realPlayback>, rid: number, layout: string) => {
    expect(x.leases).toBe(1);
    expect(x.playback.state()).toMatchObject({ status: 'playing', layout, ref: { rid } });
  };

  it.each(closes)('T1, %d ms: preview > Home > back > OK on another channel > CH+: the OK plays', async (stopMs) => {
    const { h, o, x, homeAndBack } = await app(true);
    await ok(3);
    await flush(15_000);
    playing(x, 1003, 'preview');
    o.stopMs = stopMs;
    await homeAndBack();
    const rows = holdRows(h);
    await ok(6);
    press('PageUp');
    await flush(30);
    expect(x.playback.state().status).toBe('playing');    // still closing
    rows[0]!.open();
    await flush(10_000);
    expect(x.loads).toEqual([1003, 1006]);
    playing(x, 1006, 'preview');
  });

  it.each(closes)('T2, %d ms: Player > Back > OK on the same channel plays it again', async (stopMs) => {
    const { o, x, top } = await app(false);
    await ok(3);
    await flush(15_000);
    expect(top()).toBe('player');
    playing(x, 1003, 'full');
    o.stopMs = stopMs;
    press('Escape');
    await flush(5);
    expect(top()).toBe('live');
    await ok(3);
    await flush(10_000);
    expect(x.loads).toEqual([1003, 1003]);
    expect(top()).toBe('player');
    playing(x, 1003, 'full');
  });

  it.each(closes)('T3, %d ms: OK (opening) > Home > back > OK on the same channel plays it', async (stopMs) => {
    const { o, x, top, homeAndBack } = await app(false);
    await ok(3);                                          // the player exists, idle
    await flush(15_000);
    press('Escape');
    await flush(30_000);                                  // a cold start: the panel is asked
    const g = gate();
    Object.assign(o, { hold: g.wait, stopMs });
    await ok(6);
    await flush(stopMs + 50);
    expect(x.asks).toBe(2);                               // waits for the panel
    await homeAndBack();
    g.open();
    o.hold = undefined;
    await ok(6);
    await flush(10_000);
    expect(x.loads).toEqual([1003, 1006]);
    expect(top()).toBe('player');
    playing(x, 1006, 'full');
  });

  it.each(closes)('T6, %d ms: preview > Home > back > OK on the same channel plays it in the preview', async (stopMs) => {
    const { o, x, top, homeAndBack } = await app(true);
    await ok(3);
    await flush(15_000);
    o.stopMs = stopMs;
    await homeAndBack();
    await ok(3);
    await flush(10_000);
    expect(x.loads).toEqual([1003, 1003]);
    expect(top()).toBe('live');
    playing(x, 1003, 'preview');
  });

  it.each(closes)('lease revoked, %d ms: OK on the same channel plays it again in the preview', async (stopMs) => {
    const { o, x, top } = await app(true);
    await ok(3);
    await flush(15_000);
    o.stopMs = stopMs;
    await act(async () => { x.revoke(); });
    await ok(3);
    await flush(25_000);
    expect(x.loads).toEqual([1003, 1003]);
    expect(top()).toBe('live');
    playing(x, 1003, 'preview');
  });

  it.each(closes)('lease revoked, %d ms: CH+ leaves the OK that reads its row', async (stopMs) => {
    const { h, o, x } = await app(true);
    await ok(3);
    await flush(15_000);
    o.stopMs = stopMs;
    await act(async () => { x.revoke(); });
    const rows = holdRows(h);
    await ok(6);
    press('PageUp');
    await flush(30);
    rows[0]!.open();
    await flush(25_000);
    expect(x.loads).toEqual([1003, 1006]);
    playing(x, 1006, 'preview');
  });

  it.each([['during the close', 80, 5], ['during the close', 500, 5], ['after it', 80, 1_000]])('lease revoked in Player, a channel pick %s (%d ms) has its picture', async (_n, stopMs, after) => {
    const { h, o, x, top } = await app(false);
    await ok(3);
    await flush(15_000);
    playing(x, 1003, 'full');
    o.stopMs = stopMs;
    await act(async () => { x.revoke(); });
    await flush(after);
    press('ArrowLeft');
    await flush(10);
    const options = Array.from(document.querySelectorAll('[data-testid^="player-opt-"]'));
    fireEvent.click(options.find((e) => e.textContent!.includes(h.data.section(FAKE_SOURCE_ID, 'live')!.name(4)))!);
    await flush(25_000);
    expect(x.loads).toEqual([1003, 1004]);
    expect(top()).toBe('player');
    playing(x, 1004, 'full');
  });

  it.each(closes)('app hidden, %d ms: OK on another channel, then on the one that was playing: show plays that one', async (stopMs) => {
    const { o, x } = await app(true);
    await ok(3);
    await flush(15_000);
    o.stopMs = stopMs;
    await act(async () => { void x.playback.setHidden(true); });
    await ok(6);
    await flush(20);
    await ok(3);
    await flush(25_000);
    expect(x.loads).toEqual([1003]);
    await act(async () => { void x.playback.setHidden(false); });
    await flush(10_000);
    expect(x.loads).toEqual([1003, 1003]);
    playing(x, 1003, 'preview');
  });

  it.each([0, ...closes])('app hidden, %d ms: Back from Player to the preview still shows the stream there after show', async (stopMs) => {
    const { o, x, top } = await app(true);
    await ok(3);
    await flush(15_000);
    await ok(3);                                          // second OK: Player
    await flush(10);
    expect(top()).toBe('player');
    o.stopMs = stopMs;
    await act(async () => { void x.playback.setHidden(true); });
    press('Escape');
    await flush(25_000);
    expect(top()).toBe('live');
    await act(async () => { void x.playback.setHidden(false); });
    await flush(10_000);
    expect(x.loads).toEqual([1003, 1003]);
    playing(x, 1003, 'preview');
  });
});

describe('Live: what rebuilds the rail and the list', () => {
  /** Counts the reads of the section's categories (only the rail and the locks read them). */
  function countRail(s: SectionView) {
    const categories = s.categories;
    const x = { reads: 0 };
    Object.defineProperty(s, 'categories', { configurable: true, get: () => { x.reads++; return categories; } });
    return x;
  }

  it('user changes rebuild the rail; a status event alone does not', async () => {
    const h = harness();
    const rail = countRail(h.data.section(FAKE_SOURCE_ID, 'live')!);
    await mount(h);
    expect(rail.reads).toBeGreaterThan(0);
    rail.reads = 0;
    for (const phase of ['account', 'vod', 'idle'] as const) await act(async () => { h.data.emitSync({ source: FAKE_SOURCE_ID, phase }); });
    expect(rail.reads).toBe(0);
    await act(async () => { await h.data.user.setFavorite(`${FAKE_SOURCE_ID}|live|1005`, true); });
    expect(rail.reads).toBeGreaterThan(0);
    expect(screen.getByTestId('live-rail-fav').textContent).toContain('1');
    await act(async () => { await h.data.user.pushHistory(`${FAKE_SOURCE_ID}|live|1006`); });
    expect(screen.getByTestId('live-rail-hist').textContent).toContain('1');
    await act(async () => { await h.data.user.setGroups(FAKE_SOURCE_ID, { hidden: ['101'], renamed: { 100: 'Renamed' }, locked: ['102'] }); });
    expect(screen.getByTestId('live-rail-cat:0').textContent).toContain('Renamed');
    expect(screen.queryByTestId('live-rail-cat:1')).toBeNull();
    expect(screen.queryByTestId('live-rail-cat:2')).toBeNull();
  });

  it('a new section shows without user input: first load, refresh and source change', async () => {
    const h = harness();
    const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
    let now: SectionView | undefined;
    h.data.section = () => now;
    const r = renderWith(h, <Screen nav={h.nav} />);
    await flush(100);
    expect(screen.getByTestId('screen-live').textContent).toBe(strings.en.noChannels);
    const show = async (x: SectionView) => {
      now = x;
      const source = h.data.activeSource()!;
      await act(async () => { h.data.emitSync({ source, phase: 'idle' }); });
      await flush(100);
    };
    await show(s);
    expect(screen.getByTestId('live-row-1').textContent).toContain(s.name(1));
    await show({ ...s, name: (i) => `Refreshed ${i}` });   // the same rev
    expect(screen.getByTestId('live-row-1').textContent).toContain('Refreshed 1');
    await h.data.addSource({});                            // activates the new source
    await show({ ...s, name: (i) => `Other ${i}` });
    expect(screen.getByTestId('live-row-1').textContent).toContain('Other 1');
    expect(r.container.textContent).not.toContain('Refreshed');
  });

  it('a new section looks the missing favorites up again and lists the ones it has', async () => {
    const h = harness();
    const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
    await h.data.user.setFavorite(`${FAKE_SOURCE_ID}|live|7777`, true);
    useLiveSession.setState({ source: FAKE_SOURCE_ID, railId: 'fav' });
    const lookup = vi.spyOn(h.data, 'indexOf').mockResolvedValue(-1);
    await mount(h);
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('live-row-0')).toBeNull();
    lookup.mockResolvedValue(5);
    const next = { ...s };
    h.data.section = () => next;
    await act(async () => { h.data.emitSync({ source: FAKE_SOURCE_ID, phase: 'idle' }); });
    await flush(100);
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('live-row-0').textContent).toContain(s.name(5));
  });
});

describe('Live model', () => {
  it('collapses editorial runs of more than 20 similar categories', () => {
    const h = harness();
    const base = h.data.section(FAKE_SOURCE_ID, 'live')!;
    const categories = [
      ...base.categories.slice(0, 2),
      ...Array.from({ length: RUN_MIN }, (_, k) => ({ rid: `s${k}`, name: `Saga: Film ${k}`, order: 10 + k })),
      { rid: 'x', name: 'Saga: alone', order: 100 }, { rid: 'y', name: 'Other', order: 101 },
    ];
    const s = { ...base, categories, members: () => new Uint32Array(0) };
    const rail = buildRail({ section: s, source: FAKE_SOURCE_ID, t: strings.en, favorites: [], history: [] });
    const run = rail.find((e) => e.kind === 'run')!;
    expect(run).toMatchObject({ label: 'Saga', count: RUN_MIN + 1 });
    expect(visibleRail(rail, new Set()).filter((e) => e.kind === 'group')).toHaveLength(3);
    expect(visibleRail(rail, new Set(['saga'])).filter((e) => e.kind === 'group')).toHaveLength(RUN_MIN + 4);
    expect(runPrefix('Saga: Rocky')).toBe('saga');
    expect(runPrefix('Sport')).toBe('');
  });

  it('numbering modes: provider, per group and 1..n', () => {
    const h = harness();
    const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
    const group = Array.from(s.members(1));
    expect(findByNumber('provider', 5, s, group)).toBe(s.num!.indexOf(5));
    expect(findByNumber('group', 1, s, group)).toBe(group[1]); // group[0] is the separator
    expect(groupNumbers(s, group)[0]).toBe(0);
    expect(groupNumbers(s, group)[1]).toBe(1);
    const n = numbering(s);
    expect(findByNumber('sequential', 1, s, group)).toBe(1);
    expect(n.seq[1]).toBe(1);
    expect(findByNumber('sequential', 100_000, s, group)).toBeUndefined();
  });

  it('per-section data is built once and again for a new section object, even with the same rev', () => {
    const s = harness().data.section(FAKE_SOURCE_ID, 'live')!;
    const order = vi.spyOn(s, 'order');
    const builders = [sectionStats, numbering];
    for (const build of builders) {
      order.mockClear();
      const first = build(s);
      expect(build(s)).toBe(first);
      expect(order).toHaveBeenCalledTimes(1);
      // A refresh replaced the rows: the new section holds one channel, with the same rev.
      const next = { ...s, count: 2, flags: Uint8Array.of(RowFlag.separator, RowFlag.archive), categories: [], order: () => Uint32Array.of(0, 1) };
      expect(next.rev).toBe(s.rev);
      expect(build(next)).not.toBe(first);
    }
    const one = { ...s, count: 2, flags: Uint8Array.of(RowFlag.separator, RowFlag.archive), categories: [], order: () => Uint32Array.of(0, 1) };
    expect(sectionStats(one)).toEqual({ counts: new Uint32Array(0), archive: Uint32Array.of(1), channels: 1 });
    expect(Array.from(numbering(one).bySeq)).toEqual([0, 1]);
  });

  it('blockedRows follows the locks on the same section', () => {
    const s = harness().data.section(FAKE_SOURCE_ID, 'live')!;
    const inCat = (c: number) => Array.from(s.members(c));
    const a = blockedRows(s, new Set([0]))!;
    expect(inCat(0).every((i) => a[i] === 1)).toBe(true);
    expect(inCat(1).some((i) => a[i] === 1)).toBe(false);
    expect(blockedRows(s, new Set([0]))).toBe(a);
    const b = blockedRows(s, new Set([1]))!;
    expect(inCat(0).some((i) => b[i] === 1)).toBe(false);
    expect(inCat(1).every((i) => b[i] === 1)).toBe(true);
    const none = blockedRows(s, new Set())!;              // adult rows only
    expect([...inCat(0), ...inCat(1)].some((i) => none[i] === 1)).toBe(false);
    expect(blockedRows({ ...s }, new Set([1]))).not.toBe(b);
  });

  it('initials placeholder', () => {
    expect(initials('IT: Rai 1')).toBe('R1');
    expect(initials('Canale Cinque HD')).toBe('CC');
    expect(initials('---')).toBe('·');
  });
});

describe('Live parental locks', () => {
  /** Row indexes on screen, by name (`live-row-N` is a list position). */
  const shownIn = (s: SectionView) => {
    const texts = screen.queryAllByTestId(/^live-row-\d+$/).map((e) => e.textContent!);
    return Array.from({ length: s.count }, (_, i) => i).filter((i) => !(s.flags[i]! & RowFlag.separator) && texts.some((x) => x.includes(`${s.num![i]}`) && x.includes(s.name(i))));
  };
  it('adult and Settings-locked categories are hidden, also from All, until the PIN is entered', async () => {
    const h = harness();
    const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
    const adult = s.categories.findIndex((c) => c.adult);
    const lockedCat = adult === 0 ? 1 : 0;
    await h.data.user.setGroups(FAKE_SOURCE_ID, { hidden: [], renamed: {}, locked: [s.categories[lockedCat]!.rid] });
    await h.data.user.pin.set('1234');
    const { r } = await mount(h);
    expect(r.container.querySelector(`[data-testid="live-rail-cat:${adult}"]`)).toBeNull();
    expect(r.container.querySelector(`[data-testid="live-rail-cat:${lockedCat}"]`)).toBeNull();
    expect(screen.getByTestId('live-rail-locked').textContent).toContain('2');
    // 'All' leaves out the rows of locked categories
    const lockedRows = new Set([...s.members(adult), ...s.members(lockedCat)]);
    const allCount = Number(screen.getByTestId('live-rail-all').textContent!.replace(/\D+/g, ''));
    let expected = 0;
    for (let i = 0; i < s.count; i++) if (!(s.flags[i]! & RowFlag.separator) && !lockedRows.has(i) && !(s.flags[i]! & RowFlag.adult)) expected++;
    expect(allCount).toBe(expected);
    const first = s.members(adult)[1]!;
    expect(r.container.querySelector(`[data-testid="live-row-${first}"]`)).toBeNull();
    expect(shownIn(s).length).toBeGreaterThan(0);
    expect(shownIn(s).some((i) => lockedRows.has(i))).toBe(false);
    expect(lockedRows.size).toBeGreaterThan(0);
    // open the locked entry and type a wrong, then the right PIN
    await act(async () => { screen.getByTestId('live-rail-locked').click(); });
    await flush(10);
    expect(screen.getByTestId('live-pin')).toBeTruthy();
    for (const d of '9999') { await act(async () => { screen.getByTestId(`live-pin-${d}`).click(); }); }
    await flush(10);
    expect(screen.getByTestId('live-pin-message').textContent).toBe(strings.en.pinWrong);
    for (const d of '1234') { await act(async () => { screen.getByTestId(`live-pin-${d}`).click(); }); }
    await flush(10);
    expect(isUnlocked()).toBe(true);
    expect(screen.getByTestId(`live-rail-cat:${adult}`)).toBeTruthy();
    expect(r.container.querySelector('[data-testid="live-rail-locked"]')).toBeNull();
  });

  /** A harness with the PIN set and category 1 locked; `adult` is the adult category. */
  async function lockedHarness() {
    const h = harness();
    const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
    await h.data.user.setGroups(FAKE_SOURCE_ID, { hidden: [], renamed: {}, locked: [s.categories[1]!.rid] });
    await h.data.user.pin.set('1234');
    const hidden = new Set([...s.members(1), ...s.members(s.categories.findIndex((c) => c.adult))]);
    const row = s.members(1)[3]!, open = s.members(0)[3]!;
    return { h, s, hidden, row, open };
  }
  const plays = (h: Harness) => h.playback.callsOf('play').map((c) => c.args[0].idx);

  it('Lock again (a press, never focus alone) hides the open category, its rows and its preview at once', async () => {
    const { h, s, hidden, row } = await lockedHarness();
    const shownRows = () => shownIn(s);
    await mount(h);
    expect(screen.queryByTestId('live-rail-relock')).toBeNull();
    act(unlock);
    await act(async () => { screen.getByTestId('live-rail-cat:1').click(); });
    await flush(100);
    expect(shownRows()).toContain(row);
    const relock = screen.getAllByTestId(/^live-rail-/).findIndex((e) => e.getAttribute('data-testid') === 'live-rail-relock');
    await act(async () => { await setFocus(`live-rail-${relock}`); });
    await flush(1000);
    expect(isUnlocked()).toBe(true);
    expect(shownRows()).toContain(row);
    await act(async () => { screen.getByTestId('live-rail-relock').click(); });
    await flush(300);
    expect(isUnlocked()).toBe(false);
    expect(screen.queryByTestId('live-rail-cat:1')).toBeNull();
    expect(screen.getByTestId('live-rail-locked')).toBeTruthy();
    expect(shownRows().length).toBeGreaterThan(0);
    expect(shownRows().some((i) => hidden.has(i))).toBe(false);
    expect(useLiveSession.getState().railId).toBe('all');
  });

  it.each(['fav', 'hist'])('%s: hidden channels are left out of the list and the count', async (id) => {
    const { h, s, row, open } = await lockedHarness();
    const shownRows = () => shownIn(s);
    for (const i of [row, open]) {
      const key = itemKeyOf((await h.data.row(FAKE_SOURCE_ID, 'live', i)).ref);
      await h.data.user.setFavorite(key, true);
      await h.data.user.pushHistory(key);
    }
    await mount(h);
    const count = () => screen.getByTestId(`live-rail-${id}`).textContent!.replace(/\D+/g, '');
    expect(count()).toBe('1');
    await act(async () => { screen.getByTestId(`live-rail-${id}`).click(); });
    await flush(20);
    expect(shownRows()).toEqual([open]);
    act(unlock);
    await flush(20);
    expect(count()).toBe('2');
    expect(shownRows()).toEqual([open, row].sort((a, b) => a - b));
    act(lockNow);
    await flush(20);
    expect([count(), shownRows()]).toEqual(['1', [open]]);
  });

  it("'0' goes to the newest channel that may be shown; a number never reaches or names a hidden row", async () => {
    const { h, s, row, open } = await lockedHarness();
    const other = s.members(0)[5]!;
    for (const i of [open, row, other]) notePlayed(FAKE_SOURCE_ID, i);      // recent: other, row, open
    expect(previousChannel(FAKE_SOURCE_ID)).toBe(row);
    await mount(h);
    press('0');
    await flush(10);
    expect(plays(h)).toEqual([open]);
    const dial = async () => {
      for (const d of String(s.num![row])) press(d);
      await flush(10);
      return screen.getByTestId('live-number-name').textContent;
    };
    expect(await dial()).toBe(strings.en.numberNotFound);
    await flush(4000);
    expect(plays(h)).toEqual([open]);
    act(unlock);
    expect(await dial()).toBe(s.name(row));
    act(lockNow);                                                           // digits typed before the relock
    await flush(4000);
    expect(plays(h)).toEqual([open]);
    act(unlock);
    await dial();
    await flush(4000);
    expect(plays(h)).toEqual([open, row]);
  });

  it('a sync that replaces the section keeps the digits typed so far', async () => {
    const { h, s, open } = await lockedHarness();
    await mount(h);
    press(String(s.num![open]));
    await flush(10);
    const next = { ...s };
    vi.spyOn(h.data, 'section').mockImplementation(() => next);
    await act(async () => { h.data.emitSync({ source: FAKE_SOURCE_ID, phase: 'idle' }); });
    await flush(10);
    expect(screen.getByTestId('live-number-name').textContent).toBe(s.name(open));
  });

  it('findByNumber: hidden rows have no number, in every numbering mode; a duplicate number finds the allowed row', () => {
    const s = harness().data.section(FAKE_SOURCE_ID, 'live')!;
    const a = s.members(0)[1]!, b = s.members(1)[1]!;
    const num = Uint32Array.from(s.num!);
    num[b] = num[a]!;
    const dup: SectionView = { ...s, num };
    const blocked = new Uint8Array(s.count);
    blocked[a] = 1;
    expect(findByNumber('provider', num[a]!, dup, [])).toBe(a);
    expect(findByNumber('provider', num[a]!, dup, [], blocked)).toBe(b);
    expect(findByNumber('sequential', numbering(s).seq[a]!, s, [], blocked)).toBeUndefined();
    expect(findByNumber('sequential', numbering(s).seq[b]!, s, [], blocked)).toBe(b);
  });

  it('a press whose row is still read when the lock closes plays nothing', async () => {
    const { h, row } = await lockedHarness();
    act(unlock);
    await mount(h);
    await act(async () => { screen.getByTestId('live-rail-cat:1').click(); });
    await flush(100);
    const read = h.data.row.bind(h.data);
    let release = (): void => undefined;
    const gate = new Promise<void>((r) => { release = r; });
    vi.spyOn(h.data, 'row').mockImplementation((...a) => gate.then(() => read(...a)));
    await act(async () => { screen.getByTestId('live-row-3').click(); });    // position 3 of category 1
    act(lockNow);
    release();
    await flush(100);
    expect(plays(h)).toEqual([]);
    expect(useLiveSession.getState().recent).toEqual([]);
    expect(h.navCalls).toEqual([]);
  });

  it('the feed picker lists allowed feeds only and closes with the lock', async () => {
    const { h, s } = await lockedHarness();
    const [a, b] = [s.members(0)[1]!, s.members(0)[2]!], c = s.members(1)[1]!;
    const name = s.name.bind(s);
    vi.spyOn(s, 'name').mockImplementation((i) => (i === a ? 'Uno HD' : i === b ? 'Uno FHD' : i === c ? 'Uno 4K' : name(i)));
    h.data.groupOf = async () => [a, b, c];
    await mount(h);
    const feeds = () => screen.queryAllByTestId(/^live-feed-\d+$/).map((e) => e.textContent);
    await act(async () => { await setFocus('live-ch-1'); });
    await flush(10);
    press('i');
    await flush(50);
    expect(feeds()).toEqual(['Uno HD', 'Uno FHD']);
    press('Escape');
    act(unlock);
    await act(async () => { await setFocus('live-ch-1'); });
    press('i');
    await flush(50);
    expect(feeds()).toEqual(['Uno HD', 'Uno FHD', 'Uno 4K']);
    act(lockNow);
    await flush(50);
    expect(feeds()).toEqual([]);
  });

  it('the feed picker stays closed when the lock closed, the focus moved or the rows changed while the group was read', async () => {
    for (const act3 of [lockNow, () => setFocus('live-ch-2'), (h: Harness) => { const next = { ...h.data.section(FAKE_SOURCE_ID, 'live')! }; h.data.section = () => next; }]) {
      const { h, s } = await lockedHarness();
      unlock();
      const a = s.members(0)[1]!, c = s.members(1)[1]!, g = gate();
      h.data.groupOf = async () => { await g.wait; return [a, c]; };
      const { r } = await mount(h);
      await act(async () => { await setFocus('live-ch-1'); });
      press('i');
      await act(async () => { await act3(h); });
      g.open();
      await flush(50);
      expect(screen.queryByTestId('live-feeds')).toBeNull();
      r.unmount();
    }
  });

  it('digits typed faster than renders count, extra ones are not tries, and a lockout shows in every prompt', async () => {
    const { h } = await lockedHarness();
    const verify = vi.spyOn(h.data.user.pin, 'verify');
    const onUnlocked = vi.fn();
    const one = renderWith(h, <PinPrompt testID="a-pin" onUnlocked={onUnlocked} />);
    act(() => { for (const d of '99991') press(d); });                       // the fifth while the first four are checked
    await flush(50);
    expect(verify.mock.calls).toEqual([['9999']]);
    expect(screen.getByTestId('a-pin-message').textContent).toBe(strings.en.pinWrong);
    for (let k = 0; k < 2; k++) { act(() => { for (const d of '0000') press(d); }); await flush(50); }
    one.unmount();
    const onCancel = vi.fn();
    const two = renderWith(h, <PinPrompt testID="b-pin" onUnlocked={onUnlocked} onCancel={onCancel} />);
    for (let k = 0; k < 2; k++) { act(() => { for (const d of '0000') press(d); }); await flush(50); }
    expect(screen.getByTestId('b-pin-message').textContent).toBe(strings.en.pinLockedOut);
    two.unmount();
    renderWith(h, <PinPrompt onUnlocked={onUnlocked} onCancel={onCancel} />);
    expect(screen.getByTestId('live-pin-message').textContent).toBe(strings.en.pinLockedOut);
    act(() => { for (const d of '1234') press(d); });
    await flush(50);
    expect(verify).toHaveBeenCalledTimes(5);
    expect([isUnlocked(), onUnlocked.mock.calls.length]).toEqual([false, 0]);
    press('Escape');
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('a prompt that is closed while its PIN is checked does not unlock', async () => {
    const { h } = await lockedHarness();
    const r = renderWith(h, <PinPrompt onUnlocked={() => undefined} />);
    act(() => { for (const d of '1234') press(d); });
    r.unmount();
    await flush(50);
    expect(isUnlocked()).toBe(false);
  });

  it('Shell feeds CH± the list without hidden rows, again at each relock and lock change', async () => {
    const { h, s, hidden, row, open } = await lockedHarness();
    const fed: number[][] = [];
    const playback = Object.assign(h.playback, { setZapList: (_s: string, l: ArrayLike<number>) => { fed.push(Array.from(l)); }, setHidden: async () => undefined });
    const data = Object.assign(h.data, { warnings: () => [], thread: () => 'ui', setActivity: () => undefined });
    const nav = createNavStore('live');
    renderWith(h, <Shell services={{ ...h.services, data, playback } as unknown as ShellProps['services']} nav={nav} />);
    await flush(100);
    act(unlock);
    act(() => { notePlayed(FAKE_SOURCE_ID, row, [row, open]); });
    expect(last(fed)).toEqual([row, open]);
    act(lockNow);
    expect(last(fed)).toEqual([open]);
    const n = fed.length;
    await act(async () => { await h.data.user.setFavorite(`${FAKE_SOURCE_ID}|live|1` as never, true); });
    expect(fed).toHaveLength(n);                                            // nothing about the rule changed
    await act(async () => { await h.data.user.setGroups(FAKE_SOURCE_ID, { hidden: [], renamed: {}, locked: [0, 1].map((c) => s.categories[c]!.rid) }); });
    expect(last(fed)).toEqual([]);                                          // the old list is replaced, not kept
    expect(hidden.has(open)).toBe(false);
  });

  it('OK records live history once (the controller does it), and data events do not emit nav:category-painted', async () => {
    const { h } = await mount();
    h.marks.length = 0;
    await act(async () => { await h.data.user.setFavorite(`${FAKE_SOURCE_ID}|live|1` as never, true); });
    await act(async () => { h.data.emitSync({ source: FAKE_SOURCE_ID, phase: 'vod' }); });
    await flush(50);
    expect(h.marks.filter((m) => m === 'nav:category-painted')).toHaveLength(0);
    const before = h.data.user.history().length;
    await act(async () => { screen.getByTestId('live-row-1').click(); });
    await flush(10);
    expect(h.playback.callsOf('play')).toHaveLength(1);
    expect(h.data.user.history().length).toBe(before); // FakePlaybackController does not write history; Live no longer does
  });
});

describe('strings', () => {
  it('exist in both locales for Live', () => {
    expect(Object.keys(strings.it).sort()).toEqual(Object.keys(strings.en).sort());
    for (const v of [...Object.values(strings.it), ...Object.values(strings.en)]) expect(v.length).toBeGreaterThan(0);
  });
});
