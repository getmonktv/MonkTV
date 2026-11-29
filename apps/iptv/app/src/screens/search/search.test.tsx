// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent } from '@testing-library/react';
import { RowFlag, type MediaKind, type RowView, type SearchResult } from '../../contracts';
import { lockNow, unlock } from '../../data/access';
import { FAKE_SOURCE_ID, FakeDataClient } from '../../testing/fake-data';
import { harness, renderScreen, settle } from '../movies/testkit';
import { DEBOUNCE_TV_MS, PER_SECTION, createSearchRunner, groupResults } from './model';
import { Screen } from './index';
import { strings } from './strings';

afterEach(() => { cleanup(); lockNow(); vi.useRealTimers(); });

function runner(data: FakeDataClient, focus?: MediaKind) {
  const results: { q: string; r: SearchResult | undefined }[] = [];
  const spy = vi.spyOn(data, 'search');
  const r = createSearchRunner({ search: (q, o) => data.search(q, o), source: FAKE_SOURCE_ID, delayMs: DEBOUNCE_TV_MS, focus: () => focus,
    onResult: (q, res) => results.push({ q, r: res }) });
  return { r, spy, results };
}

describe('search runner', () => {
  it('debounces keystrokes by 150 ms on TV', async () => {
    vi.useFakeTimers();
    const { r, spy } = runner(new FakeDataClient());
    r.input('a'); vi.advanceTimersByTime(50);
    r.input('al'); vi.advanceTimersByTime(50);
    r.input('alb');
    vi.advanceTimersByTime(DEBOUNCE_TV_MS - 1);
    expect(spy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]![0]).toBe('alb');
    r.dispose();
  });

  it('reuses the previous token only when the query extends the previous one', async () => {
    vi.useFakeTimers();
    const { r, spy, results } = runner(new FakeDataClient());
    r.input('al');
    await vi.advanceTimersByTimeAsync(DEBOUNCE_TV_MS);
    expect(spy.mock.calls[0]![1].prev).toBeUndefined();
    const first = results[results.length - 1]!.r!;
    r.input('alb');
    await vi.advanceTimersByTimeAsync(DEBOUNCE_TV_MS);
    expect(spy.mock.calls[1]![1].prev).toBe(first.token);
    r.input('mare');
    await vi.advanceTimersByTimeAsync(DEBOUNCE_TV_MS);
    expect(spy.mock.calls[2]![1].prev).toBeUndefined();
    expect(spy.mock.calls[2]![1]).toMatchObject({ limit: PER_SECTION, source: FAKE_SOURCE_ID, kinds: ['live', 'movie', 'series'] });
    r.input('');
    expect(results[results.length - 1]).toEqual({ q: '', r: undefined });
    r.dispose();
  });

  it('asks for the focused section first and drops stale responses', async () => {
    vi.useFakeTimers();
    const data = new FakeDataClient({ latencyMs: 300 });
    const { r, spy, results } = runner(data, 'movie');
    r.input('al');
    await vi.advanceTimersByTimeAsync(DEBOUNCE_TV_MS);   // 'al' in flight until +300 ms
    r.input('alb');                                       // 'alb' issued at +150 ms, before 'al' answers
    await vi.advanceTimersByTimeAsync(DEBOUNCE_TV_MS + 300);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[0]![1]).toMatchObject({ focus: 'movie', kinds: ['movie', 'live', 'series'] });
    expect(results.map((x) => x.q)).toEqual(['alb']);
    r.dispose();
  });
});

describe('grouping', () => {
  it('groups Live / Movies / Series, focused first, ≤ 50 each, and drops adult rows', async () => {
    const data = new FakeDataClient();
    const sec = (k: MediaKind) => data.section(FAKE_SOURCE_ID, k);
    const res = await data.search('a', { kinds: ['live', 'movie', 'series'], limit: 50 });
    const live = sec('live')!;
    const adult = Array.from({ length: live.count }, (_, i) => i).find((i) => live.flags[i]! & RowFlag.adult)!;
    const injected: SearchResult = { ...res, hits: [{ source: FAKE_SOURCE_ID, kind: 'live', idx: adult, score: 9 }, ...res.hits] };
    const items = groupResults(injected, 'series', sec);
    const heads = items.filter((x) => x.t === 'h').map((x) => x.kind);
    expect(heads[0]).toBe('series');
    expect(heads).toEqual(['series', 'live', 'movie']);
    for (const k of ['live', 'movie', 'series'] as const) expect(items.filter((x) => x.t === 'hit' && x.kind === k).length).toBeLessThanOrEqual(PER_SECTION);
    expect(items.some((x) => x.t === 'hit' && x.kind === 'live' && x.idx === adult)).toBe(false);
  });
});

describe('Search screen', () => {
  it('types, shows grouped results, emits search:results and opens a hit', async () => {
    const h = harness({ deviceClass: 'tv' });
    const spy = vi.spyOn(h.data, 'search');
    const { getByTestId } = renderScreen(Screen, h);
    act(() => { fireEvent.change(getByTestId('search-input'), { target: { value: 'Mar' } }); });
    act(() => { fireEvent.change(getByTestId('search-input'), { target: { value: 'Mare' } }); });
    await settle(DEBOUNCE_TV_MS + 50);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]![0]).toBe('Mare');
    expect(h.marks).toContain('search:results');
    expect(getByTestId('results-live').textContent).toContain(strings.en.live);
    const liveHit = getByTestId('screen-search').querySelector('[data-testid^="hit-live-"]')!;
    const idx = Number(liveHit.getAttribute('data-testid')!.slice('hit-live-'.length));
    fireEvent.click(liveHit);
    await settle();
    expect(h.playback.callsOf('play')[0]!.args[0].ref.rid).toBe(1000 + idx);
    expect(h.pushes).toEqual([{ screen: 'player' }]);
  });

  it('digits match channel numbers', async () => {
    const h = harness();
    const { getByTestId } = renderScreen(Screen, h);
    act(() => { fireEvent.change(getByTestId('search-input'), { target: { value: '12' } }); });
    await settle(150);
    const live = h.data.section(FAKE_SOURCE_ID, 'live')!;
    const ch12 = Array.from({ length: live.count }, (_, i) => i).find((i) => live.num![i] === 12)!;
    expect(getByTestId(`hit-live-${ch12}`)).toBeTruthy();
  });
});

describe('Search: hidden rows', () => {
  it('are found only after the PIN, with no token kept across a lock change, and go at once on a relock, late answers too', async () => {
    const h = harness();
    const sec = h.data.section(FAKE_SOURCE_ID, 'series')!;
    const name = sec.name(7), cat = sec.categories.find((_, c) => sec.members(c).indexOf(7) >= 0)!;
    await h.data.user.setGroups(FAKE_SOURCE_ID, { hidden: [], renamed: {}, locked: [cat.rid] });
    const spy = vi.spyOn(h.data, 'search');
    const { getByTestId, queryByTestId } = renderScreen(Screen, h);
    act(() => { fireEvent.change(getByTestId('search-input'), { target: { value: name.slice(0, -1) } }); });
    await settle(150);
    expect(queryByTestId('hit-series-7')).toBeNull();
    act(() => unlock());
    await settle(150);
    expect(getByTestId('hit-series-7')).toBeTruthy();
    act(() => { fireEvent.change(getByTestId('search-input'), { target: { value: name } }); });
    await settle(150);
    const asked = () => spy.mock.calls.map((c) => [!!c[1].unlocked, !!c[1].prev]);
    expect(asked()).toEqual([[false, false], [true, false], [true, true]]);
    const real = spy.getMockImplementation() ?? FakeDataClient.prototype.search.bind(h.data);
    let answer!: () => void;
    spy.mockImplementationOnce((q, o) => new Promise((res) => { answer = () => { void real(q, o).then(res); }; }));
    act(() => { fireEvent.change(getByTestId('search-input'), { target: { value: name.slice(0, 4) } }); });
    await settle(150);
    act(() => lockNow());
    expect(queryByTestId('hit-series-7')).toBeNull();
    await act(async () => { answer(); });
    await settle(150);
    expect(queryByTestId('hit-series-7')).toBeNull();
    expect(asked().slice(3)).toEqual([[true, false], [false, false]]);
  });

  it('adult rows are shown after the PIN', async () => {
    const data = new FakeDataClient();
    const live = data.section(FAKE_SOURCE_ID, 'live')!;
    const adult = Array.from({ length: live.count }, (_, i) => i).find((i) => live.flags[i]! & RowFlag.adult)!;
    const h = harness({ dataClient: data });
    const { getByTestId, queryByTestId } = renderScreen(Screen, h);
    act(() => { fireEvent.change(getByTestId('search-input'), { target: { value: String(live.num![adult]) } }); });
    await settle(150);
    expect(queryByTestId(`hit-live-${adult}`)).toBeNull();
    act(() => unlock());
    await settle(150);
    expect(getByTestId(`hit-live-${adult}`)).toBeTruthy();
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

describe('Search: a channel hit that is still starting', () => {
  async function mount() {
    const h = harness();
    const r = renderScreen(Screen, h);
    act(() => { fireEvent.change(r.getByTestId('search-input'), { target: { value: 'Mare' } }); });
    await settle(250);
    const hits = Array.from(r.container.querySelectorAll('[data-testid^="hit-live-"]'));
    expect(hits.length).toBeGreaterThan(1);
    const idx = hits.map((x) => Number(x.getAttribute('data-testid')!.slice('hit-live-'.length)));
    return { h, r, idx, press: async (k: number) => { fireEvent.click(hits[k]!); await settle(5); } };
  }

  it('leaving while the row is read plays nothing', async () => {
    const { h, r, idx, press } = await mount();
    const rows = holdRows(h);
    await press(0);
    expect(rows.map((x) => x.i)).toEqual([idx[0]]);
    r.unmount();
    rows[0]!.open();
    await settle();
    expect(h.playback.callsOf('play')).toHaveLength(0);
    expect(h.playback.callsOf('stop')).toHaveLength(0);
    expect(h.pushes).toEqual([]);
  });

  it('leaving during play() stops it once and opens no Player', async () => {
    const { h, r, press } = await mount();
    const g = gate();
    h.playback.holdPlay = g.wait;
    await press(0);
    expect(h.playback.callsOf('play')).toHaveLength(1);
    r.unmount();
    g.open();
    await settle();
    expect(h.playback.callsOf('stop')).toHaveLength(1);
    expect(h.pushes).toEqual([]);
  });

  it.each([['in order', [0, 1]], ['the newest first', [1, 0]]])('two presses, rows answering %s: only the newest plays; leaving after it stops nothing', async (_n, order) => {
    const { h, r, idx, press } = await mount();
    const rows = holdRows(h);
    await press(0);
    await press(1);
    for (const k of order as number[]) { rows[k]!.open(); await settle(5); }
    expect(h.playback.callsOf('play').map((c) => c.args[0].ref.rid)).toEqual([1000 + idx[1]!]);
    expect(h.pushes).toEqual([{ screen: 'player' }]);
    r.unmount();
    expect(h.playback.callsOf('stop')).toHaveLength(0);
  });
});

describe('strings', () => {
  it('both locales have the same non-empty keys', () => {
    expect(Object.keys(strings.it).sort()).toEqual(Object.keys(strings.en).sort());
    for (const v of [...Object.values(strings.it), ...Object.values(strings.en)]) expect(v.length).toBeGreaterThan(0);
  });
});
