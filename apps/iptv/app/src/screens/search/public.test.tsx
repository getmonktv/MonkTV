// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent } from '@testing-library/react';
import type { ContentCard, TitleMatch } from '../../contracts';
import { lockNow, unlock } from '../../data/access';
import { getCurrentFocusKey, setFocus } from '../../focus';
import { FAKE_SOURCE_ID } from '../../testing/fake-data';
import { harness, renderScreen, settle } from '../movies/testkit';
import { cardOf, deferred, seriesCardOf, withContent, type Deferred } from '../title/testkit';
import { PUBLIC_DEBOUNCE_MS } from './public';
import { Screen } from './index';
import { strings } from './strings';

afterEach(() => { cleanup(); lockNow(); });

function mount(params?: Record<string, string>) {
  const h = harness();
  const content = withContent(h);
  const asked = new Map<string, Deferred<ContentCard[]>>();
  content.searchOf = (q) => { const d = deferred<ContentCard[]>(); asked.set(q, d); return d.promise; };
  h.data.matchTitles = vi.fn((qs: readonly { tmdb?: number }[]) =>
    Promise.resolve(qs.map((q): TitleMatch[] => (q.tmdb! >= 500 ? [] : [{ source: FAKE_SOURCE_ID, idx: q.tmdb!, sure: true }]))));
  const r = renderScreen(Screen, h, params);
  const type = (value: string) => act(() => { fireEvent.change(r.getByTestId('search-input'), { target: { value } }); });
  const answer = async (q: string, c: ContentCard[]) => { await act(async () => { asked.get(q)!.resolve(c); }); await settle(50); };
  return { h, content, type, answer, ...r };
}

describe('Search: public movies', () => {
  it('asks only after 600 ms of pause and from 2 characters, and drops stale answers', async () => {
    const { content, type, answer, queryByTestId, getByTestId } = mount();
    type('Z'); // no local result: the public group is at the top of the (virtualized) list
    await settle(PUBLIC_DEBOUNCE_MS + 50);
    expect(content.searches).toEqual([]);
    for (const q of ['Zq', 'Zqx']) { type(q); await settle(PUBLIC_DEBOUNCE_MS / 3); }
    expect(content.searches).toEqual([]);
    await settle(PUBLIC_DEBOUNCE_MS);
    expect(content.searches).toEqual(['Zqx']);
    type('Zqxw');
    await answer('Zqx', [cardOf(600, 'Stale')]);
    expect(queryByTestId('results-public')).toBeNull();
    await settle(PUBLIC_DEBOUNCE_MS + 50);
    await answer('Zqxw', [cardOf(601, 'Fresh')]);
    expect(getByTestId('public-tmdb:movie:601').textContent).toContain('Fresh');
    expect(queryByTestId('public-tmdb:movie:600')).toBeNull();
  });

  it('come after the local results without moving the focus, mark sure matches, hide shown ones and open the title page', async () => {
    const { h, content, type, answer, container, getByTestId, queryByTestId } = mount();
    const name = h.data.section(FAKE_SOURCE_ID, 'movie')!.name(0);
    type(name);
    await settle(200);
    expect(getByTestId('hit-movie-0')).toBeTruthy();
    await act(async () => { await setFocus('search-input'); });
    await settle(PUBLIC_DEBOUNCE_MS);
    const shown = new Set(Array.from(container.querySelectorAll('[data-testid^="hit-movie-"]'), (e) => Number(e.getAttribute('data-testid')!.slice(10))));
    const owned = Array.from({ length: 400 }, (_, i) => i).find((i) => !shown.has(i))!;
    const hit = getByTestId('hit-movie-0');
    await answer(content.searches[0]!, [cardOf(0, 'Already there'), cardOf(owned, 'Owned'), cardOf(700, 'Elsewhere')]);
    expect(getByTestId('hit-movie-0')).toBe(hit);
    expect(getCurrentFocusKey()).toBe('search-input');
    expect(queryByTestId('public-tmdb:movie:0')).toBeNull();
    expect(getByTestId(`public-tmdb:movie:${owned}`).textContent).toContain(strings.en.inLibrary);
    expect(getByTestId('public-tmdb:movie:700').textContent).not.toContain(strings.en.inLibrary);
    fireEvent.click(getByTestId('public-tmdb:movie:700'));
    expect(h.pushes).toEqual([{ screen: 'title', params: { id: 'tmdb:movie:700' } }]);
    expect(h.playback.callsOf('play')).toEqual([]);
  });

  it('starts with the title a page sent, and asks nobody while discovery is off', async () => {
    const { content, getByTestId, h } = mount({ q: 'Mare' });
    content.on_ = false;
    const search = vi.spyOn(h.data, 'search');
    expect((getByTestId('search-input') as HTMLInputElement).value).toBe('Mare');
    await settle(PUBLIC_DEBOUNCE_MS + 100);
    expect(search.mock.calls.map((c) => c[0])).toEqual(['Mare']);
    expect(content.searches).toEqual([]);
  });
});

describe('Search: public series', () => {
  function mountBoth(prepare?: (h: ReturnType<typeof harness>) => void) {
    const h = harness();
    prepare?.(h);
    const content = withContent(h);
    const movies = new Map<string, Deferred<ContentCard[]>>(), series = new Map<string, Deferred<ContentCard[]>>();
    content.searchOf = (q) => { const d = deferred<ContentCard[]>(); movies.set(q, d); return d.promise; };
    content.seriesSearchOf = (q) => { const d = deferred<ContentCard[]>(); series.set(q, d); return d.promise; };
    const match = vi.fn((qs: readonly { tmdb?: number; kind?: string }[], _o?: object) =>
      Promise.resolve(qs.map((q): TitleMatch[] => (q.tmdb! >= 500 ? [] : [{ source: FAKE_SOURCE_ID, idx: q.tmdb!, sure: true }]))));
    h.data.matchTitles = match;
    const r = renderScreen(Screen, h);
    const type = (value: string) => act(() => { fireEvent.change(r.getByTestId('search-input'), { target: { value } }); });
    return { h, content, movies, series, match, type, ...r };
  }
  const heads = (root: HTMLElement) => Array.from(root.querySelectorAll('[data-testid^="results-public"]'), (e) => e.textContent);

  it('both are asked once per settled text; the series group is after the movies, even when it answers first', async () => {
    const { content, movies, series, match, type, container, getByTestId } = mountBoth();
    for (const q of ['Zq', 'Zqx']) { type(q); await settle(PUBLIC_DEBOUNCE_MS / 3); }
    await settle(PUBLIC_DEBOUNCE_MS + 50);
    expect(content.requests).toEqual(['search movie Zqx', 'search series Zqx']);
    await act(async () => { series.get('Zqx')!.resolve([seriesCardOf(600, 'A series'), seriesCardOf(600, 'A series'), seriesCardOf(3, 'Owned series')]); });
    await settle(50);
    expect(heads(container)).toEqual([]);
    await act(async () => { movies.get('Zqx')!.resolve([cardOf(600, 'A film')]); });
    await settle(50);
    expect(heads(container)).toEqual([strings.en.publicMovies, strings.en.publicSeries]);
    expect(container.querySelectorAll('[data-testid="public-tmdb:tv:600"]')).toHaveLength(1);
    expect(getByTestId('public-tmdb:tv:3').textContent).toContain(strings.en.inLibrary);
    expect(getByTestId('public-tmdb:tv:600').textContent).not.toContain(strings.en.inLibrary);
    expect(match.mock.calls.map((c) => c[0].map((q) => q.kind ?? 'movie')).sort()).toEqual([['movie'], ['series', 'series']]);
  });

  it('a failed movie search does not hide the series; a series opens as a series; stale ones are dropped', async () => {
    const { h, movies, series, type, container, getByTestId, queryByTestId } = mountBoth();
    type('Zqx');
    await settle(PUBLIC_DEBOUNCE_MS + 50);
    type('Zqxw');
    await act(async () => { movies.get('Zqx')!.resolve([]); series.get('Zqx')!.resolve([seriesCardOf(601, 'Stale')]); });
    await settle(PUBLIC_DEBOUNCE_MS + 50);
    expect(queryByTestId('public-tmdb:tv:601')).toBeNull();
    await act(async () => { movies.get('Zqxw')!.reject(new Error('offline')); series.get('Zqxw')!.resolve([seriesCardOf(602, 'Fresh')]); });
    await settle(50);
    expect(heads(container)).toEqual([strings.en.publicSeries]);
    fireEvent.click(getByTestId('public-tmdb:tv:602'));
    expect(h.pushes).toEqual([{ screen: 'title', params: { id: 'tmdb:tv:602', kind: 'series' } }]);
  });

  it('a library series hides only its own public entry, not a movie with the same row number', async () => {
    const { h, movies, series, type, getByTestId, queryByTestId } = mountBoth();
    const name = h.data.section(FAKE_SOURCE_ID, 'series')!.name(7);
    type(name);
    await settle(PUBLIC_DEBOUNCE_MS + 100);
    expect(getByTestId('hit-series-7')).toBeTruthy();
    expect(queryByTestId('hit-movie-7')).toBeNull();
    await act(async () => { movies.get(name)!.resolve([cardOf(7, 'Film seven')]); series.get(name)!.resolve([seriesCardOf(7, 'Series seven'), seriesCardOf(700, 'Other')]); });
    await settle(50);
    expect([!!getByTestId('public-tmdb:movie:7'), queryByTestId('public-tmdb:tv:7'), !!getByTestId('public-tmdb:tv:700')]).toEqual([true, null, true]);
  });

  it('locked: nothing public is asked or shown; unlocked it is; a relock removes it, and what is late', async () => {
    const { h, content, movies, series, match, type, container, getByTestId, queryByTestId } = mountBoth((x) => { void x.data.user.pin.set('1234'); });
    type('Zqx');
    await settle(PUBLIC_DEBOUNCE_MS + 50);
    expect(content.requests).toEqual([]);
    act(() => unlock());
    await settle(PUBLIC_DEBOUNCE_MS + 50);
    expect(content.requests).toEqual(['search movie Zqx', 'search series Zqx']);
    await act(async () => { movies.get('Zqx')!.resolve([cardOf(600, 'A film')]); });
    await settle(50);
    expect(getByTestId('public-tmdb:movie:600')).toBeTruthy();
    expect(match.mock.calls[0]![1]).toEqual({ unlocked: true });
    act(() => lockNow());
    expect(heads(container)).toEqual([]);
    await act(async () => { series.get('Zqx')!.resolve([seriesCardOf(600, 'Late')]); });
    await settle(PUBLIC_DEBOUNCE_MS + 50);
    expect([queryByTestId('public-tmdb:tv:600'), content.requests.length, match.mock.calls.length]).toEqual([null, 2, 1]);
    expect(h.playback.callsOf('play')).toEqual([]);
  });
});
