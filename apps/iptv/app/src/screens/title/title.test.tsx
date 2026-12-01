// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent } from '@testing-library/react';
import type { MetaRecord, RowView, TitleMatch } from '../../contracts';
import { lockNow, unlock } from '../../data/access';
import { itemKeyOf } from '../../data/item-key';
import { getCurrentFocusKey, setFocus } from '../../focus';
import { FAKE_SOURCE_ID } from '../../testing/fake-data';
import { harness, renderScreen, settle, type Harness } from '../movies/testkit';
import { createSettingsBackend } from '../../settings/backend';
import { PREF } from '../../settings/prefs';
import { displayName, playChannel, playItem, queryOf, rowGuard } from '../../features/library/library';
import { Screen } from './index';
import { strings } from './strings';
import { cardOf, deferred, seriesCardOf, withContent } from './testkit';

afterEach(() => { cleanup(); lockNow(); });
const s = strings.en;
const ID = 'tmdb:movie:7';
const ref = (idx: number, source = FAKE_SOURCE_ID) => ({ source, kind: 'movie' as const, rid: 50_000 + idx });

async function mount(matches: TitleMatch[] | Error, o: Parameters<typeof harness>[0] = {}, prepare?: (h: Harness) => void | Promise<void>) {
  const h = harness(o);
  const content = withContent(h);
  content.cards.set(ID, cardOf(7, 'The Film', { overview: 'From the card', originalTitle: 'Il film' }));
  const ask = vi.fn(() => (matches instanceof Error ? Promise.reject(matches) : Promise.resolve([matches])));
  h.data.matchTitles = ask;
  await prepare?.(h);
  const r = renderScreen(Screen, h, { id: ID });
  await settle();
  return { h, content, ask, ...r };
}
const sure = (idx: number, source = FAKE_SOURCE_ID): TitleMatch => ({ source, idx, sure: true });
const maybe = (idx: number, source = FAKE_SOURCE_ID): TitleMatch => ({ source, idx, sure: false });

/** The fake rows of a second source (the fake client knows one). */
function secondSource(h: Harness): void {
  const row = h.data.row.bind(h.data), sources = h.data.sources.bind(h.data), section = h.data.section.bind(h.data);
  h.data.sources = () => [...sources(), { ...sources()[0]!, id: 'other', label: 'Other provider' }];
  h.data.section = (src, kind) => (src === 'other' ? undefined : section(src, kind));
  h.data.row = async (src, kind, i) => {
    const r = await row(FAKE_SOURCE_ID, kind, i);
    return { ...r, ref: { ...r.ref, source: src } };
  };
}

describe('title page: loading', () => {
  it('shows the card at once, then the record, and looks for every known title', async () => {
    const h = harness();
    const content = withContent(h);
    content.cards.set(ID, cardOf(7, 'The Film', { overview: 'From the card' }));
    content.notice = 'TMDB notice';
    const record = deferred<Partial<MetaRecord> | undefined>();
    content.titleOf = () => record.promise;
    const ask = vi.fn(() => Promise.resolve([[]]));
    h.data.matchTitles = ask;
    const { getByTestId } = renderScreen(Screen, h, { id: ID });
    expect(getByTestId('title-title').textContent).toBe('The Film');
    expect(getByTestId('title-plot').textContent).toBe('From the card');
    expect(getByTestId('title-attribution').textContent).toBe('TMDB notice');
    expect(ask).not.toHaveBeenCalled();
    await act(async () => {
      record.resolve({ title: 'The Film', titles: ['The Film', 'Il film'], year: 2021, runtimeMin: 118, genres: ['Drama'], overview: 'Full', director: ['Ann'], cast: [{ name: 'Bob' }] });
    });
    await settle();
    expect(getByTestId('title-info').textContent).toBe('2021 · Drama · 1 h 58 min');
    expect(getByTestId('title-plot').textContent).toBe('Full');
    expect(getByTestId('title-credits').textContent).toBe('Directed by Ann · With Bob');
    expect(ask.mock.calls).toEqual([[[{ tmdb: 7, titles: ['The Film', 'Il film'], year: 2021 }], { deep: true }]]);
    expect(h.data.calls.filter((c) => c.method === 'detail')).toEqual([]); // no provider request
  });

  it('offline keeps the card, says so and still looks in the library', async () => {
    const h = harness();
    const content = withContent(h);
    content.cards.set(ID, cardOf(7, 'The Film', { originalTitle: 'Il film' }));
    content.titleOf = () => Promise.reject(new Error('offline'));
    const ask = vi.fn(() => Promise.resolve([[sure(3)]]));
    h.data.matchTitles = ask;
    const { getByTestId } = renderScreen(Screen, h, { id: ID });
    await settle();
    expect(getByTestId('title-partial').textContent).toBe(s.partial);
    expect(ask.mock.calls[0]).toEqual([[{ tmdb: 7, titles: ['The Film', 'Il film'], year: 2020 }], { deep: true }]);
    expect(getByTestId('title-play')).toBeTruthy();
  });

  it('an unknown id, and no content service, say the title is not available', async () => {
    for (const on of [true, false]) {
      const h = harness();
      if (on) withContent(h);
      const { getByTestId, unmount } = renderScreen(Screen, h, { id: 'tmdb:movie:404' });
      await settle();
      expect(getByTestId('title-unavailable').textContent).toBe(s.unavailable);
      unmount();
    }
  });

  it('leaving while the record or the matches load asks and plays nothing more', async () => {
    const h = harness();
    const content = withContent(h);
    content.cards.set(ID, cardOf(7));
    const record = deferred<Partial<MetaRecord> | undefined>(), found = deferred<TitleMatch[][]>();
    content.titleOf = () => record.promise;
    const ask = vi.fn(() => found.promise);
    h.data.matchTitles = ask;
    const a = renderScreen(Screen, h, { id: ID });
    a.unmount();
    record.resolve({ title: 'Late' });
    await settle();
    expect(ask).not.toHaveBeenCalled();
    const b = renderScreen(Screen, h, { id: ID });
    await settle();
    expect(ask).toHaveBeenCalledTimes(1);
    b.unmount();
    const rows = vi.spyOn(h.data, 'row');
    found.resolve([[sure(1)]]);
    await settle();
    expect(rows).not.toHaveBeenCalled();
    expect(h.playback.callsOf('play')).toEqual([]);
  });

  it('a library that cannot be checked is not reported as "not in your library"', async () => {
    const { getByTestId, queryByTestId } = await mount(new Error('worker'));
    expect(getByTestId('title-match-failed')).toBeTruthy();
    expect(queryByTestId('title-none')).toBeNull();
  });
});

describe('title page: sure matches', () => {
  it('opens no stream by itself; Play plays the match by its ref, adds history and shows the Player', async () => {
    const { h, getByTestId, queryByTestId } = await mount([sure(3)]);
    expect(getByTestId('title-in-library').textContent).toBe(s.inLibrary);
    expect(queryByTestId('title-search')).toBeNull();
    expect(h.playback.callsOf('play')).toEqual([]);
    expect(h.pushes).toEqual([]);
    fireEvent.click(getByTestId('title-play'));
    await settle();
    expect(h.playback.callsOf('play').map((c) => c.args[0].ref)).toEqual([ref(3)]);
    expect(h.data.user.history()[0]).toBe(itemKeyOf(ref(3)));
    expect(h.pushes).toEqual([{ screen: 'player' }]);
  });

  it('focuses the first action when nothing has the focus', async () => {
    await act(async () => { await setFocus('nothing-here'); });
    await mount([sure(3)]);
    const key = getCurrentFocusKey();
    expect(document.querySelector('[data-testid="title-play"]')!.getAttribute('data-focused')).toBe('true');
    expect(key).not.toBe('title-page');
  });

  it('never chooses an unsupported version, marks it, and plays it only once it is picked', async () => {
    const { h, getByTestId } = await mount([sure(1), sure(2)], { playback: { canPlay: (r) => (r.ref.rid === 50_001 ? 'no' : 'unknown') } });
    expect(getByTestId(`title-version-${FAKE_SOURCE_ID}-1`).getAttribute('data-active')).toBe('0');
    expect(getByTestId(`title-version-${FAKE_SOURCE_ID}-2`).getAttribute('data-active')).toBe('1');
    expect(getByTestId(`title-unsupported-${FAKE_SOURCE_ID}-1`)).toBeTruthy();
    fireEvent.click(getByTestId(`title-version-${FAKE_SOURCE_ID}-1`));
    expect(h.playback.callsOf('play')).toEqual([]);
    fireEvent.click(getByTestId('title-play'));
    await settle();
    expect(h.playback.callsOf('play').map((c) => c.args[0].ref.rid)).toEqual([50_001]);
  });

  it('only unsupported versions: no Play until one is picked', async () => {
    const { getByTestId, queryByTestId } = await mount([sure(1)], { playback: { canPlay: () => 'no' } });
    expect(queryByTestId('title-play')).toBeNull();
    expect(getByTestId('title-none-supported')).toBeTruthy();
    fireEvent.click(getByTestId(`title-version-${FAKE_SOURCE_ID}-1`));
    expect(getByTestId('title-play')).toBeTruthy();
  });

  it('resumes the version left half-way; Start over resets it first', async () => {
    const { h, getByTestId } = await mount([sure(1), sure(2)], {}, (x) => x.data.user.setProgress(itemKeyOf(ref(2)), { pos: 754, dur: 6000, at: 1 }));
    expect(getByTestId('title-resume').textContent).toBe('Resume from 12:34');
    fireEvent.click(getByTestId('title-start-over'));
    await settle();
    expect(h.data.user.progress(itemKeyOf(ref(2)))!.pos).toBe(0);
    expect(h.playback.callsOf('play').map((c) => c.args[0].ref)).toEqual([ref(2)]);
  });

  it('a match of another source names it and plays with its own ref', async () => {
    const { h, getByTestId } = await mount([sure(4, 'other'), sure(5)], { playback: { canPlay: (r) => (r.ref.source === 'other' ? 'yes' : 'unknown') } }, secondSource);
    expect(getByTestId('title-version-other-4').textContent).toContain('Other provider');
    fireEvent.click(getByTestId('title-play'));
    await settle();
    expect(h.playback.callsOf('play').map((c) => c.args[0].ref)).toEqual([ref(4, 'other')]);
  });

  it('asks again when the library changes', async () => {
    const { h, ask } = await mount([sure(3)]);
    expect(ask).toHaveBeenCalledTimes(1);
    await act(async () => { h.data.emitSync({ phase: 'epg' }); });
    expect(ask).toHaveBeenCalledTimes(1); // same sections
    const section = h.data.section.bind(h.data);
    const next = { ...section(FAKE_SOURCE_ID, 'movie')! };
    h.data.section = (src, kind) => (kind === 'movie' ? next : section(src, kind));
    await act(async () => { h.data.emitSync({ phase: 'idle' }); });
    await settle();
    expect(ask).toHaveBeenCalledTimes(2);
  });
});

describe('title page: possible and missing matches', () => {
  it('a possible match is never Play: in the active source its press opens the library item', async () => {
    const { h, getByTestId, queryByTestId } = await mount([maybe(6)]);
    expect(queryByTestId('title-play')).toBeNull();
    expect(queryByTestId('title-in-library')).toBeNull();
    expect(getByTestId('title-search')).toBeTruthy();
    fireEvent.click(getByTestId(`title-possible-${FAKE_SOURCE_ID}-6`));
    await settle();
    expect(h.playback.callsOf('play')).toEqual([]);
    expect(h.pushes).toEqual([{ screen: 'detail', params: { kind: 'movie', idx: 6 } }]);
  });

  it('in another source its press opens that source\'s item, without changing the active source', async () => {
    const { h, getByTestId, queryByTestId } = await mount([maybe(6, 'other')], {}, secondSource);
    expect(queryByTestId('title-play')).toBeNull();
    fireEvent.click(getByTestId('title-possible-other-6'));
    await settle();
    expect(h.pushes).toEqual([{ screen: 'detail', params: { kind: 'movie', idx: 6, source: 'other' } }]);
    expect(h.playback.callsOf('play')).toEqual([]);
    expect(h.data.calls.filter((c) => c.method === 'setActiveSource')).toEqual([]);
  });

  it('a held OK that opened the page does not also press Play: only its first press counts', async () => {
    const { h } = await mount([sure(3)]);
    const enter = (type: 'keydown' | 'keyup') => act(async () => {
      const e = new KeyboardEvent(type, { key: 'Enter', bubbles: true });
      Object.defineProperty(e, 'keyCode', { value: 13 });
      window.dispatchEvent(e);
    });
    const play = getCurrentFocusKey();
    await act(async () => { await setFocus('nothing-here'); });
    await enter('keydown');                                         // the press that opened the page
    await act(async () => { await setFocus(play); });
    await enter('keydown');                                         // still held
    await settle();
    expect(h.playback.callsOf('play')).toEqual([]);
    await enter('keyup');
    await enter('keydown');
    await settle();
    expect(h.playback.callsOf('play')).toHaveLength(1);
    await enter('keyup');
  });

  it('sure and possible matches: Play is the sure one', async () => {
    const { h, getByTestId } = await mount([maybe(6), sure(3)]);
    fireEvent.click(getByTestId('title-play'));
    await settle();
    expect(h.playback.callsOf('play').map((c) => c.args[0].ref)).toEqual([ref(3)]);
  });

  it('no match: says so and offers the library search with the title', async () => {
    const { h, getByTestId, queryByTestId } = await mount([]);
    expect(getByTestId('title-none').textContent).toBe(s.none);
    expect(queryByTestId('title-play')).toBeNull();
    fireEvent.click(getByTestId('title-search'));
    expect(h.pushes).toEqual([{ screen: 'search', params: { q: 'The Film' } }]);
  });
});

const TV = 'tmdb:tv:9';
async function mountSeries(matches: TitleMatch[], prepare?: (h: Harness) => void, record?: Partial<MetaRecord>) {
  const h = harness();
  const content = withContent(h);
  content.cards.set(TV, seriesCardOf(9, 'The Series', { overview: 'From the card' }));
  content.titleOf = () => Promise.resolve(record);
  const ask = vi.fn(() => Promise.resolve([matches]));
  h.data.matchTitles = ask;
  prepare?.(h);
  const r = renderScreen(Screen, h, { id: TV, kind: 'series' });
  await settle();
  return { h, content, ask, ...r };
}
const requestsOf = (h: Harness) => h.data.calls.filter((c) => c.method === 'detail' || c.method === 'sync.refresh');

describe('title page: series', () => {
  it('shows the record with its seasons, and looks only among the series', async () => {
    const { h, content, ask, getByTestId } = await mountSeries([], undefined,
      { title: 'The Series', titles: ['The Series', 'La serie'], year: 2021, genres: ['Drama'], overview: 'Full', cast: [{ name: 'Bob' }], director: ['Ann'], seasons: 3, id: TV });
    expect(getByTestId('title-info').textContent).toBe('2021 · Drama · 3 seasons');
    expect(getByTestId('title-plot').textContent).toBe('Full');
    expect(getByTestId('title-credits').textContent).toBe('Created by Ann · With Bob');
    expect(ask.mock.calls).toEqual([[[{ kind: 'series', tmdb: 9, titles: ['The Series', 'La serie'], year: 2021 }], { deep: true }]]);
    expect(getByTestId('title-none').textContent).toBe(s.none);
    expect(content.requests).toEqual([`title ${TV}`]);
    expect(requestsOf(h)).toEqual([]);
  });

  it('counts the seasons of the listed episodes, without the specials', async () => {
    const { getByTestId } = await mountSeries([], undefined,
      { title: 'The Series', year: 2021, episodes: [{ season: 0, ep: 1 }, { season: 1, ep: 1 }, { season: 1, ep: 2 }] });
    expect(getByTestId('title-info').textContent).toBe('2021 · 1 season');
  });

  it('a sure match: "Watch episodes" opens the library series; no stream and no provider request before that', async () => {
    const { h, getByTestId, queryByTestId } = await mountSeries([sure(4)]);
    expect(getByTestId('title-in-library').textContent).toBe(s.inLibrary);
    expect(getByTestId('title-episodes').textContent).toBe(s.episodes);
    expect([queryByTestId('title-play'), queryByTestId('title-versions'), queryByTestId('title-none')]).toEqual([null, null, null]);
    expect([h.pushes, requestsOf(h)]).toEqual([[], []]);
    fireEvent.click(getByTestId('title-episodes'));
    await settle();
    expect(h.pushes).toEqual([{ screen: 'detail', params: { kind: 'series', idx: 4 } }]);
    expect(h.playback.callsOf('play')).toEqual([]);
    expect(requestsOf(h)).toEqual([]);
  });

  it('several sure matches show their source; the active one is the default and the chosen one opens in its own source', async () => {
    const { h, getByTestId } = await mountSeries([sure(5, 'other'), sure(4)], secondSource);
    expect(getByTestId('title-version-other-5').textContent).toContain('Other provider');
    expect(getByTestId(`title-version-${FAKE_SOURCE_ID}-4`).textContent).toContain('Fake provider');
    expect(getByTestId(`title-version-${FAKE_SOURCE_ID}-4`).getAttribute('data-active')).toBe('1');
    fireEvent.click(getByTestId('title-version-other-5'));
    expect(h.pushes).toEqual([]);
    fireEvent.click(getByTestId('title-episodes'));
    expect(h.pushes).toEqual([{ screen: 'detail', params: { kind: 'series', idx: 5, source: 'other' } }]);
    expect(h.data.calls.filter((c) => c.method === 'setActiveSource')).toEqual([]);
  });

  it('a possible match is in its own section and never the default', async () => {
    const { h, getByTestId, queryByTestId } = await mountSeries([maybe(6)]);
    expect([queryByTestId('title-episodes'), queryByTestId('title-in-library')]).toEqual([null, null]);
    fireEvent.click(getByTestId(`title-possible-${FAKE_SOURCE_ID}-6`));
    await settle();
    expect(h.pushes).toEqual([{ screen: 'detail', params: { kind: 'series', idx: 6 } }]);
    expect(requestsOf(h)).toEqual([]);
  });

  it('a film with the same title as a library series matches nothing', async () => {
    const h = harness();
    const content = withContent(h);
    const sec = h.data.section(FAKE_SOURCE_ID, 'series')!, movies = h.data.section(FAKE_SOURCE_ID, 'movie')!;
    const films = new Set(Array.from({ length: movies.count }, (_, i) => displayName(movies.name(i)).title));
    const idx = Array.from({ length: sec.count }, (_, i) => i).find((i) => !films.has(displayName(sec.name(i)).title))!;
    const { title, year } = displayName(sec.name(idx));
    content.cards.set(ID, cardOf(7, title, { year: year! }));
    content.cards.set(TV, seriesCardOf(9, title, { year: year! }));
    const film = renderScreen(Screen, h, { id: ID });
    await settle();
    expect(film.getByTestId('title-none')).toBeTruthy();
    film.unmount();
    const series = renderScreen(Screen, h, { id: TV });
    await settle();
    expect(series.getByTestId('title-episodes')).toBeTruthy();
  });
});

const lockAll = (h: Harness, kind: 'movie' | 'series' | 'live') => h.data.user.setGroups(FAKE_SOURCE_ID,
  { hidden: [], renamed: {}, locked: h.data.section(FAKE_SOURCE_ID, kind)!.categories.map((c) => c.rid) });

describe('title page: the parental rule', () => {
  it('while public content is locked it shows and asks nothing; the PIN opens it, and a relock closes it at once', async () => {
    const { h, content, ask, container, getByTestId, queryByTestId } = await mount([sure(3)], {}, (x) => x.data.user.pin.set('1234'));
    expect(getByTestId('title-pin')).toBeTruthy();
    expect(container.textContent).not.toContain('The Film');
    expect([content.requests, ask.mock.calls]).toEqual([[], []]);
    for (const d of '1234') fireEvent.click(getByTestId(`title-pin-${d}`));
    await settle();
    expect(getByTestId('title-title').textContent).toBe('The Film');
    expect(ask.mock.calls).toEqual([[[expect.anything()], { deep: true, unlocked: true }]]);
    expect(getByTestId('title-play')).toBeTruthy();
    act(() => lockNow());
    expect(container.textContent).not.toContain('The Film');
    expect([queryByTestId('title-play'), !!getByTestId('title-pin')]).toEqual([null, true]);
  });

  it('answers that arrive after a relock are not shown', async () => {
    const h = harness();
    const content = withContent(h);
    content.cards.set(ID, cardOf(7, 'The Film'));
    const record = deferred<Partial<MetaRecord> | undefined>();
    content.titleOf = () => record.promise;
    await h.data.user.pin.set('1234');
    unlock();
    const ask = vi.spyOn(h.data, 'matchTitles');
    const { container } = renderScreen(Screen, h, { id: ID });
    await settle();
    act(() => lockNow());
    await act(async () => { record.resolve({ title: 'Late title', id: ID }); });
    await settle();
    expect(container.textContent).not.toMatch(/Late title|The Film/);
    expect(ask).not.toHaveBeenCalled();
  });

  it('with the setting off it stays open, but hidden matches need the PIN and go at once on a relock', async () => {
    const asked: unknown[] = [];
    const h = harness();
    const content = withContent(h);
    content.cards.set(ID, cardOf(7, 'The Film'));
    const settings = createSettingsBackend({ get: () => undefined, set: () => undefined }, { read: async () => ({}), write: async () => undefined });
    Object.assign(h.services, { settings });
    await settings.set(PREF.publicNeedsPin, false);
    await h.data.user.pin.set('1234');
    const late = deferred<TitleMatch[][]>();
    h.data.matchTitles = (_q, o) => { asked.push(o); return o?.unlocked ? Promise.resolve([[sure(1), maybe(2)]]) : asked.length > 2 ? late.promise : Promise.resolve([[]]); };
    const { getByTestId, queryByTestId, container } = renderScreen(Screen, h, { id: ID });
    await settle();
    expect(getByTestId('title-none')).toBeTruthy();
    act(() => unlock());
    await settle();
    expect(asked).toEqual([{ deep: true }, { deep: true, unlocked: true }]);
    expect([!!getByTestId('title-play'), !!getByTestId(`title-possible-${FAKE_SOURCE_ID}-2`)]).toEqual([true, true]);
    act(() => lockNow());
    expect([queryByTestId('title-play'), queryByTestId('title-possible'), queryByTestId('title-in-library')]).toEqual([null, null, null]);
    expect(container.textContent).toContain('The Film');
    await act(async () => { late.resolve([[]]); });
    await settle();
    expect(getByTestId('title-none')).toBeTruthy();
    await act(async () => { await settings.set(PREF.publicNeedsPin, true); });
    expect(getByTestId('title-pin')).toBeTruthy();
    await act(async () => { await h.data.user.pin.clear(); });
    expect(getByTestId('title-title')).toBeTruthy();
  });

  it('nothing is asked until the user data (the PIN) has been read', async () => {
    const h = harness();
    const content = withContent(h);
    content.cards.set(ID, cardOf(7, 'The Film'));
    const ready = deferred<void>();
    Object.assign(h.data, { ready: ready.promise });
    const { container, getByTestId } = renderScreen(Screen, h, { id: ID });
    await settle();
    expect([content.requests, container.textContent!.includes('The Film')]).toEqual([[], false]);
    await h.data.user.pin.set('1234');
    await act(async () => { ready.resolve(); });
    await settle();
    expect([content.requests, !!getByTestId('title-pin')]).toEqual([[], true]);
  });
});

describe('starting a hidden row', () => {
  const leave = new AbortController().signal;
  const plays = (h: { playback: { callsOf(m: 'play'): unknown[] } }) => h.playback.callsOf('play').length;

  it('is refused at the press, after the row is read and after play(), which is then stopped', async () => {
    const h = harness();
    const row = await h.data.row(FAKE_SOURCE_ID, 'movie', 1);
    await lockAll(h, 'movie');
    await playItem(h.services, h.nav, leave, { row, idx: 1 });
    expect([plays(h), h.data.user.history()]).toEqual([0, []]);
    // Relocked while the stored position is reset.
    unlock();
    await h.data.user.setProgress(itemKeyOf(row.ref), { pos: 500, dur: 6000, at: 1 });
    const setProgress = h.data.user.setProgress.bind(h.data.user);
    h.data.user.setProgress = async (k, p) => { await setProgress(k, p); lockNow(); };
    await playItem(h.services, h.nav, leave, { row, idx: 1, fromStart: true });
    expect([plays(h), h.data.user.history()]).toEqual([0, []]);
    // Relocked while the stream opens.
    unlock();
    const open = deferred<void>();
    h.playback.holdPlay = open.promise;
    const started = playItem(h.services, h.nav, leave, { row, idx: 1 });
    await settle();
    expect(plays(h)).toBe(1);
    lockNow();
    open.resolve();
    await started;
    expect([h.playback.callsOf('stop').length, h.pushes]).toEqual([1, []]);
  });

  it('a channel too', async () => {
    const h = harness();
    await lockAll(h, 'live');
    const rows = vi.spyOn(h.data, 'row');
    await playChannel(h.services, h.nav, leave, FAKE_SOURCE_ID, 1);
    expect(rows).not.toHaveBeenCalled();
    unlock();
    const answer = deferred<RowView>();
    rows.mockImplementation(() => answer.promise);
    const started = playChannel(h.services, h.nav, leave, FAKE_SOURCE_ID, 1);
    lockNow();
    answer.resolve({ ref: { source: FAKE_SOURCE_ID, kind: 'live', rid: 1001 }, name: 'x', ext: 1 });
    await started;
    expect(plays(h)).toBe(0);
  });

  it('in a source whose lists are not loaded here, the worker decides and only for the groups it was asked with', async () => {
    const h = harness();
    secondSource(h);
    const row = await h.data.row('other', 'movie', 2);
    h.data.matchTitles = vi.fn(() => Promise.resolve([[maybe(2, 'other')]]));
    const guard = rowGuard(h.data, 'other', 'movie', 2);
    expect([guard.ok(), await guard.check(row), guard.ok()]).toEqual([false, true, true]);
    await h.data.user.setGroups('other', { hidden: [], renamed: {}, locked: ['200'] });
    expect(guard.ok()).toBe(false);
    h.data.matchTitles = () => Promise.reject(new Error('worker'));
    expect(await guard.check(row)).toBe(false);
  });
});

describe('helpers', () => {
  it('asks with the known titles, else the card titles once each', () => {
    expect(queryOf(cardOf(1, 'A', { originalTitle: 'A' }))).toEqual({ tmdb: 1, titles: ['A'], year: 2020 });
    expect(queryOf(undefined, {})).toBeUndefined();
    expect(queryOf(seriesCardOf(1, 'A'))).toEqual({ kind: 'series', tmdb: 1, titles: ['A'], year: 2020 });
  });
  it('shows a provider name without year and tags, with its accents', () => {
    expect(displayName('Café Noir (2021) [4K]')).toEqual({ title: 'Café Noir', year: 2021 });
    expect(displayName('[4K]').title).toBe('[4K]');
  });
  it('both locales have the same non-empty keys', () => {
    expect(Object.keys(strings.it).sort()).toEqual(Object.keys(strings.en).sort());
    for (const v of [...Object.values(strings.it), ...Object.values(strings.en)]) expect(v.length).toBeGreaterThan(0);
  });
});
