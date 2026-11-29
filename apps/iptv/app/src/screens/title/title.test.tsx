// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent } from '@testing-library/react';
import type { MetaRecord, TitleMatch } from '../../contracts';
import { itemKeyOf } from '../../data/item-key';
import { getCurrentFocusKey, setFocus } from '../../focus';
import { FAKE_SOURCE_ID } from '../../testing/fake-data';
import { harness, renderScreen, settle, type Harness } from '../movies/testkit';
import { displayName, queryOf } from './library';
import { Screen } from './index';
import { strings } from './strings';
import { cardOf, deferred, withContent } from './testkit';

afterEach(cleanup);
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

  it('in another source it needs a second, separate press', async () => {
    const { h, getByTestId, queryByTestId } = await mount([maybe(6, 'other')], {}, secondSource);
    const press = async () => { fireEvent.click(getByTestId('title-possible-other-6')); await settle(); };
    await press();
    await press(); // the same press again confirms nothing
    expect(h.playback.callsOf('play')).toEqual([]);
    fireEvent.click(getByTestId('title-possible-cancel'));
    await settle();
    expect(queryByTestId('title-possible-prompt')).toBeNull();
    await press();
    fireEvent.click(getByTestId('title-possible-confirm'));
    await settle();
    expect(h.playback.callsOf('play').map((c) => c.args[0].ref)).toEqual([ref(6, 'other')]);
  });

  it('a held OK does not also confirm: only its first press counts', async () => {
    const { h, getByTestId } = await mount([maybe(6, 'other')], {}, secondSource);
    fireEvent.click(getByTestId('title-possible-other-6'));
    await settle();
    expect(getByTestId('title-possible-confirm').getAttribute('data-focused')).toBe('true');
    const enter = (type: 'keydown' | 'keyup') => act(async () => {
      const e = new KeyboardEvent(type, { key: 'Enter', bubbles: true });
      Object.defineProperty(e, 'keyCode', { value: 13 });
      window.dispatchEvent(e);
    });
    await act(async () => { await setFocus('title-search-none'); });
    await enter('keydown');                                         // the press that asked
    await act(async () => { await setFocus('title-possible-confirm'); });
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

describe('helpers', () => {
  it('asks with the known titles, else the card titles once each', () => {
    expect(queryOf(cardOf(1, 'A', { originalTitle: 'A' }))).toEqual({ tmdb: 1, titles: ['A'], year: 2020 });
    expect(queryOf(undefined, {})).toBeUndefined();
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
