// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent } from '@testing-library/react';
import type { ContentCard, TitleMatch } from '../../contracts';
import { getCurrentFocusKey, setFocus } from '../../focus';
import { FAKE_SOURCE_ID } from '../../testing/fake-data';
import { harness, renderScreen, settle } from '../movies/testkit';
import { cardOf, deferred, withContent, type Deferred } from '../title/testkit';
import { PUBLIC_DEBOUNCE_MS } from './public';
import { Screen } from './index';
import { strings } from './strings';

afterEach(cleanup);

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
