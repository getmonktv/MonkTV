// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen } from '@testing-library/react';
import { RowFlag } from '../../contracts';
import { setFocus } from '../../focus';
import { FAKE_SOURCE_ID } from '../../testing/fake-data';
import { Screen } from './index';
import { cellRenderProbe } from './ChannelRow';
import { findByNumber, groupNumbers, initials, numbering } from './channels';
import { buildRail, RUN_MIN, runPrefix, visibleRail } from './rail';
import { useLiveSession } from './session';
import { strings } from './strings';
import { harness, installLayout, press, renderWith, type Harness } from './testkit';

const last = <T,>(a: readonly T[]): T | undefined => a[a.length - 1];
const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

beforeAll(() => installLayout());
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); cellRenderProbe.current = undefined; vi.useRealTimers(); });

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

  it('initials placeholder', () => {
    expect(initials('IT: Rai 1')).toBe('R1');
    expect(initials('Canale Cinque HD')).toBe('CC');
    expect(initials('---')).toBe('·');
  });
});

describe('Live parental locks', () => {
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
    expect(useLiveSession.getState().unlocked).toBe(true);
    expect(screen.getByTestId(`live-rail-cat:${adult}`)).toBeTruthy();
    expect(r.container.querySelector('[data-testid="live-rail-locked"]')).toBeNull();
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
