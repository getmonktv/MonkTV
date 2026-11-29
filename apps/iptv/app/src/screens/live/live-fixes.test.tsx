// @vitest-environment jsdom
// Three Live bugs: an ended programme left its line blank, row indexes outlived their section (a catalogue refresh moves
// the rows), and plays started elsewhere did not count for '0' and the highlight.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen } from '@testing-library/react';
import { RowFlag, type EpgWindow, type ItemRef, type SectionView } from '../../contracts';
import { lockNow } from '../../data/access';
import { setFocus } from '../../focus';
import { FAKE_SOURCE_ID } from '../../testing/fake-data';
import { createStarter } from '../start-play';
import { playChannel } from '../title/library';
import { Screen } from './index';
import { useLiveSession } from './session';
import { strings } from './strings';
import { harness, installLayout, press, realPlayback, renderWith, type Harness } from './testkit';

const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
beforeAll(() => installLayout());
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); lockNow(); vi.restoreAllMocks(); vi.useRealTimers(); });

async function mount(h: Harness, params?: Record<string, string | number>) {
  const r = renderWith(h, <Screen nav={h.nav} {...(params ? { params } : {})} />);
  await flush(100);
  return r;
}
const ok = async (pos: number) => { await act(async () => { await setFocus(`live-ch-${pos}`); }); press('Enter'); await flush(20); };
const rids = (h: Harness) => h.playback.callsOf('play').map((c) => c.args[0].ref.rid);
const focusedText = () => document.querySelector('[data-testid^="live-row-"][data-focus="1"]')?.textContent ?? '';

describe('Live: a programme ends in a visible row', () => {
  type P = readonly [start: number, stop: number, title: string];
  const pack = (idx: readonly number[], of: (i: number) => readonly P[]): EpgWindow => {
    const rows = idx.map(of), offsets = [0];
    for (const r of rows) offsets.push(offsets[offsets.length - 1]! + r.length);
    const all = rows.reduce<P[]>((a, r) => a.concat(r), []);
    return { ch: Uint32Array.from(idx), start: Uint32Array.from(all, (p) => p[0]), stop: Uint32Array.from(all, (p) => p[1]), title: all.map((p) => p[2]), offsets: Uint32Array.from(offsets) };
  };
  /** Every row: "One" until `end`, then what `after` says. */
  async function setup(after: { next?: P; stored?: (now: number) => Promise<readonly P[]> }) {
    const h = harness();
    const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
    for (let i = 0; i < s.count; i++) s.flags[i] = s.flags[i]! & ~RowFlag.noEpg;
    const t0 = Math.floor(Date.now() / 1000), end = t0 + 90;
    const nowNext = vi.fn(async (_s: string, idx: readonly number[]) => pack(idx, () => [[t0 - 600, end, 'One'], ...(after.next ? [after.next] : [])]));
    const stored = vi.fn(async (_s: string, idx: readonly number[], from: number, _to: number) => {
      const ps = after.stored ? await after.stored(from) : [];
      return pack(idx, () => ps);
    });
    h.data.epg.nowNext = nowNext;
    const r = await mount(h);
    h.data.epg.window = stored;                           // the info pane's own read is over
    await flush(1000);
    stored.mockClear();
    return { h, r, end, nowNext, stored, text: () => screen.getByTestId('live-row-1').textContent! };
  }
  const inOneCall = (stored: { mock: { calls: unknown[][] } }, r: { container: HTMLElement }) => {
    const rows = stored.mock.calls.filter((c) => (c[1] as number[]).length > 1);
    expect(rows).toHaveLength(1);
    expect((rows[0]![1] as number[]).length).toBe(r.container.querySelectorAll('[data-testid^="live-row-"]').length);
  };

  it('reads the stored guide once for all the rows and shows the next programme, with no provider request', async () => {
    const at = Math.floor(Date.now() / 1000) + 90;
    const { r, nowNext, stored, text } = await setup({ stored: async () => [[at, at + 3600, 'Two'], [at + 3600, at + 7200, 'Three']] });
    expect(text()).toContain('One');
    await flush(180_000);
    expect(text()).toContain('Two');
    expect(text()).not.toContain('One');
    inOneCall(stored, r);
    expect(nowNext).toHaveBeenCalledTimes(1);
  });

  it('the next programme already known shows at once and stays when the stored guide has nothing', async () => {
    const at = Math.floor(Date.now() / 1000) + 90;
    const { r, nowNext, stored, text } = await setup({ next: [at, at + 3600, 'Two'] });
    await flush(180_000);
    expect(text()).toContain('Two');
    inOneCall(stored, r);
    await flush(600_000);
    inOneCall(stored, r);
    expect(nowNext).toHaveBeenCalledTimes(1);
  });

  it('an answer that has ended, an empty or a failed one does not ask again', async () => {
    const at = Math.floor(Date.now() / 1000);
    for (const answer of [async () => [[at - 900, at + 60, 'Old'] as P], async () => [], async () => { throw new Error('x'); }]) {
      vi.setSystemTime(at * 1000);
      const { r, nowNext, stored, text } = await setup({ stored: answer });
      await flush(900_000);
      expect(text()).not.toMatch(/One|Old/);
      inOneCall(stored, r);
      expect(nowNext).toHaveBeenCalledTimes(1);
      r.unmount();
    }
  });

  it('rows without a guide say so and are never asked again; leaving the screen drops the request', async () => {
    const h = harness();
    const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
    for (let i = 0; i < s.count; i++) s.flags[i] = s.flags[i]! | RowFlag.noEpg;
    const nowNext = vi.spyOn(h.data.epg, 'nowNext'), stored = vi.spyOn(h.data.epg, 'window');
    await mount(h);
    await flush(600_000);
    expect(screen.getByTestId('live-row-1').textContent!.endsWith(strings.en.noInfo)).toBe(true);
    expect([nowNext.mock.calls, stored.mock.calls]).toEqual([[], []]);
    cleanup();
    const x = await setup({});
    await flush(x.end * 1000 - Date.now() + 10);
    x.r.unmount();
    await flush(120_000);
    expect(x.stored.mock.calls.filter((c) => c[1].length > 1)).toEqual([]);
  });
});

/** A catalogue refresh: the row at the new index i is the old row `from(i)`, and the categories are in the opposite order. */
function refresh(h: Harness, from = (i: number, n: number) => (i + 2) % n) {
  const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
  const n = s.count, at = Array.from({ length: n }, (_, i) => from(i, n));
  const to: number[] = [];
  at.forEach((old, i) => { to[old] = i; });
  const cats = s.categories.length;
  const order = Uint32Array.from(at, (_, i) => i);
  const next: SectionView = {
    ...s, name: (i) => s.name(at[i]!), icon: (i) => s.icon(at[i]!), flags: s.flags.map((_, i) => s.flags[at[i]!]!), num: Uint32Array.from(at, (o) => s.num![o]!),
    categories: s.categories.slice().reverse().map((c, i) => ({ ...c, order: i })),
    members: (c) => Uint32Array.from(s.members(cats - 1 - c), (o) => to[o]!).sort(), order: () => order,
  };
  const row = h.data.row.bind(h.data), indexOf = h.data.indexOf.bind(h.data);
  h.data.section = (_src, kind) => (kind === 'live' ? next : undefined);
  h.data.row = (src, kind, i) => row(src, kind, at[i]!);
  h.data.indexOf = (ref: ItemRef) => { const o = indexOf(ref); return o < 0 ? o : to[o]!; };
  return { old: s, next, to, go: async () => { await act(async () => { h.data.emitSync({ source: FAKE_SOURCE_ID, phase: 'idle' }); }); await flush(100); } };
}

describe('Live: a catalogue refresh moves the rows', () => {
  it("'0', the recent channels and the CH± list keep their channels", async () => {
    const h = harness();
    await mount(h);
    await ok(5);
    await ok(8);
    expect(useLiveSession.getState().recent).toEqual([8, 5]);
    const before = useLiveSession.getState().list;
    const x = refresh(h);
    await x.go();
    expect(useLiveSession.getState().recent).toEqual([x.to[8], x.to[5]]);
    expect(Array.from(useLiveSession.getState().list).sort()).toEqual(before.map((i) => x.to[i]!).sort());
    press('0');
    await flush(20);
    expect(rids(h)).toEqual([1005, 1008, 1005]);
    expect(h.playback.callsOf('play')[2]!.args[0].idx).toBe(x.to[5]);
  });

  it('also while Live is not on screen, where an unknown channel is dropped', async () => {
    const h = harness();
    const r = await mount(h);
    await ok(5);
    await ok(8);
    await ok(9);
    r.unmount();
    const x = refresh(h);
    const indexOf = h.data.indexOf.bind(h.data);
    h.data.indexOf = (ref) => (Number(ref.rid) === 1008 ? -1 : indexOf(ref));
    await x.go();
    expect(useLiveSession.getState().recent).toEqual([x.to[9], x.to[5]]);
    await mount(h);
    press('0');
    await flush(20);
    expect(rids(h).pop()).toBe(1005);
  });

  it.each([['fav', [5, 8]], ['hist', [8, 5]]])('%s lists the same channels', async (id, want) => {
    const h = harness();
    for (const rid of [1005, 1008]) { await h.data.user.setFavorite(`${FAKE_SOURCE_ID}|live|${rid}`, true); await h.data.user.pushHistory(`${FAKE_SOURCE_ID}|live|${rid}`); }
    await mount(h);
    await act(async () => { screen.getByTestId(`live-rail-${id}`).click(); });
    await flush(100);
    const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
    const shown = () => screen.getAllByTestId(/^live-row-\d+$/).map((e) => e.textContent!).sort();
    const names = want.map((i) => s.name(i));
    expect(names.every((n, k) => shown().some((x) => x.includes(n) && x.includes(String(s.num![want[k]!]))))).toBe(true);
    await refresh(h).go();
    expect(shown()).toHaveLength(2);
    expect(names.every((n, k) => shown().some((x) => x.includes(n) && x.includes(String(s.num![want[k]!]))))).toBe(true);
  });

  it('the focused channel and the open category stay, and OK plays that channel', async () => {
    const h = harness();
    await mount(h);
    await act(async () => { screen.getByTestId('live-rail-cat:1').click(); });
    await flush(100);
    await act(async () => { await setFocus('live-ch-4'); });
    await flush(1000);
    const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
    const i = s.members(1)[4]!;
    expect(focusedText()).toContain(s.name(i));
    const x = refresh(h);
    await x.go();
    const cat = s.categories.length - 2;
    expect(useLiveSession.getState().railId).toBe(`cat:${cat}`);
    expect(focusedText()).toContain(s.name(i));
    press('Enter');
    await flush(20);
    expect(rids(h)).toEqual([1000 + i]);
  });

  it('Live opened again after the refresh focuses the same channel', async () => {
    const h = harness();
    const r = await mount(h);
    await ok(6);
    r.unmount();
    const x = refresh(h);
    await x.go();
    await mount(h);
    expect(focusedText()).toContain(x.old.name(6));
    press('Enter');
    await flush(20);
    expect(rids(h).every((rid) => rid === 1006)).toBe(true);
  });

  it('Live opened again focuses a channel far down the list, whose row is mounted', async () => {
    const h = harness();
    const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
    const at = Array.from(s.order('provider')).findIndex((i, p) => p > 150 && !(s.flags[i]! & RowFlag.separator));
    useLiveSession.setState({ place: { source: FAKE_SOURCE_ID, section: s, idx: s.order('provider')[at]! } });
    await mount(h);
    const row = document.querySelector('[data-testid^="live-row-"][data-focus="1"]')!;
    expect(row.getAttribute('data-testid')).toBe(`live-row-${at}`);
    press('Enter');
    await flush(20);
    expect(rids(h)).toEqual([1000 + s.order('provider')[at]!]);
  });

  it('a press whose row is read during the refresh never plays another channel', async () => {
    const h = harness();
    await mount(h);
    let open = (): void => undefined;
    const wait = new Promise<void>((r) => { open = r; });
    const row = h.data.row.bind(h.data);
    h.data.row = async (src, kind, i) => { await wait; return row(src, kind, i + 2); };   // the answer of the new catalogue
    await act(async () => { await setFocus('live-ch-5'); });
    press('Enter');
    h.data.section = ((next) => () => next)({ ...h.data.section(FAKE_SOURCE_ID, 'live')! });
    open();
    await flush(50);
    expect(rids(h)).toEqual([]);
    expect(useLiveSession.getState().recent).toEqual([]);
  });
});

describe('Live: a channel started from Home, Guide or Search', () => {
  const fromHome = async (h: Harness, idx: number) => {
    await act(async () => { await createStarter(h.services.playback).start((p) => playChannel(p, h.services, h.nav, FAKE_SOURCE_ID, idx)); });
    await flush(50);
  };

  it("counts for '0', which goes back and forth between the last two", async () => {
    const h = harness();
    const r = await mount(h);
    await ok(3);
    r.unmount();
    await fromHome(h, 6);
    await fromHome(h, 9);
    await h.playback.stop();
    await mount(h);
    expect(useLiveSession.getState().recent).toEqual([9, 6, 3]);
    press('0');
    await flush(20);
    press('0');
    await flush(20);
    expect(rids(h)).toEqual([1003, 1006, 1009, 1006, 1009]);
  });

  it('is the highlighted row while it plays, also after a refresh', async () => {
    const h = harness();
    const x = realPlayback(h, { active: 0, max: 5 });
    await mount(h);
    const playing = () => Array.from(document.querySelectorAll('[data-testid^="live-row-"][data-playing="1"]')).map((e) => e.textContent!);
    expect(playing()).toEqual([]);
    const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
    await fromHome(h, 6);
    expect(playing()).toHaveLength(1);
    expect(playing()[0]).toContain(s.name(6));
    await refresh(h).go();
    expect(playing()).toHaveLength(1);
    expect(playing()[0]).toContain(s.name(6));
    await act(async () => { await x.playback.stop(); });
    await flush(50);
    expect(playing()).toEqual([]);
  });

  it('of another source: its list is not used for this one', async () => {
    const h = harness();
    await mount(h);
    await ok(3);
    expect(useLiveSession.getState().list.length).toBeGreaterThan(0);
    const row = await h.data.row(FAKE_SOURCE_ID, 'live', 4);
    const indexOf = h.data.indexOf.bind(h.data);
    h.data.indexOf = (ref) => indexOf({ ...ref, source: FAKE_SOURCE_ID });
    await act(async () => { await h.playback.play({ ref: { ...row.ref, source: 'src_b' }, row: { ...row, ref: { ...row.ref, source: 'src_b' } } }); });
    await flush(20);
    expect(useLiveSession.getState()).toMatchObject({ source: 'src_b', list: [] });
  });
});
