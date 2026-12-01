// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent } from '@testing-library/react';
import type { ContentCard, ContentListId, TitleMatch, TitleQuery } from '../../contracts';
import { lockNow, unlock } from '../../data/access';
import { getCurrentFocusKey, setFocus } from '../../focus';
import { FAKE_SOURCE_ID } from '../../testing/fake-data';
import { motion } from '../../ui/theme';
import { harness, renderScreen, settle } from '../movies/testkit';
import { cardOf, deferred, seriesCardOf, withContent, type Deferred } from '../title/testkit';
import { createSettingsBackend } from '../../settings/backend';
import { PREF } from '../../settings/prefs';
import { Screen } from './index';
import { LIST_WAIT_MS } from './public';
import { strings } from './strings';

afterEach(() => { cleanup(); lockNow(); vi.useRealTimers(); });
const s = strings.en;
const cards = (from: number, n = 5): ContentCard[] => Array.from({ length: n }, (_, k) => cardOf(from + k));
const order = (root: HTMLElement) => Array.from(root.querySelectorAll('[data-row]'), (e) => e.getAttribute('data-row'));
/** Cards with an even id are surely in the library (row = id); the others only maybe. */
const evenIsSure = (qs: readonly { tmdb?: number }[]): Promise<TitleMatch[][]> =>
  Promise.resolve(qs.map((q) => [{ source: FAKE_SOURCE_ID, idx: q.tmdb! % 20, sure: q.tmdb! % 2 === 0 }]));

function withLists() {
  const h = harness();
  const content = withContent(h);
  const lists = new Map<ContentListId, Deferred<ContentCard[]>>();
  content.listOf = (id) => { const d = deferred<ContentCard[]>(); lists.set(id, d); return d.promise; };
  const match = vi.fn(evenIsSure);
  h.data.matchTitles = match;
  const answer = async (id: ContentListId, c: ContentCard[]) => { await act(async () => { lists.get(id)!.resolve(c); }); await settle(); };
  return { h, content, lists, match, answer };
}

describe('Home: public lists', () => {
  it('local rows are there before any list answers; lists fill reserved rows in order and are matched once', async () => {
    const { h, match, answer, lists } = withLists();
    await h.data.user.setFavorite(`${FAKE_SOURCE_ID}|live|1001`, true);
    const { container, getByTestId, queryByTestId } = renderScreen(Screen, h);
    await settle();
    const reserved = ['favorites', 'library', 'trending', 'now', 'popular', 'top', 'movie', 'series'];
    expect(order(container)).toEqual(reserved);
    expect(getByTestId('fav-1')).toBeTruthy();
    expect(getByTestId('home-hero-title').textContent!.length).toBeGreaterThan(0);
    const height = getByTestId('home-list-trending').style.height;
    await answer('trending', cards(100));
    await answer('popular', cards(200, 8));
    expect(match).not.toHaveBeenCalled();
    await answer('top', cards(300));
    await act(async () => { lists.get('now')!.reject(new Error('offline')); });
    await settle();
    expect(match).toHaveBeenCalledTimes(1);
    expect(match.mock.calls[0]).toHaveLength(1); // not deep
    expect(match.mock.calls[0]![0]).toHaveLength(18);
    expect(order(container)).toEqual(reserved.filter((x) => x !== 'now'));
    expect(getByTestId('home-list-trending').style.height).toBe(height);
    expect(queryByTestId('home-discover')).toBeNull();
    // only sure matches, none from the top rated list
    const ids = (id: string) => Array.from(getByTestId(id).querySelectorAll('[data-pos]'), (e) => e.getAttribute('aria-label'));
    expect(ids('home-popular-library')).toEqual([200, 202, 204, 206, 100, 102, 104].map((n) => `Public movie ${n}`));
    await act(async () => { h.data.emitSync({ phase: 'idle' }); });
    expect(match).toHaveBeenCalledTimes(1);
  });

  it('marks only sure matches, opens the title page and plays nothing', async () => {
    const { h, content, answer } = withLists();
    content.ids = ['popular'];
    const { getByTestId, queryByTestId } = renderScreen(Screen, h);
    await answer('popular', cards(10, 4)); // two sure: too few for their own row
    expect(queryByTestId('home-popular-library')).toBeNull();
    const list = getByTestId('home-list-popular');
    expect(Array.from(list.querySelectorAll('[data-pos]'), (e) => e.textContent!.includes(s.inLibrary))).toEqual([true, false, true, false]);
    fireEvent.click(list.querySelector('[data-pos="1"]')!);
    expect(h.pushes).toEqual([{ screen: 'title', params: { id: 'tmdb:movie:11' } }]);
    await settle(motion.backdropSettleMs + 50);
    expect(h.playback.callsOf('play')).toEqual([]);
  });

  it('rows that arrive late leave the focus where it is', async () => {
    const { h, answer } = withLists();
    const { getByTestId } = renderScreen(Screen, h);
    await settle();
    // While every public row still loads, the remote already reaches the library below them.
    await act(async () => { await setFocus('home-movie-2'); });
    const card = getByTestId('home-recent-movie').querySelector('[data-pos="2"]')!;
    expect(card.getAttribute('data-focus')).toBe('1');
    for (const id of ['trending', 'now', 'popular', 'top'] as const) await answer(id, id === 'top' ? [] : cards(id.length * 100));
    expect(getCurrentFocusKey()).toBe('home-movie-2');
    expect(getByTestId('home-recent-movie').querySelector('[data-pos="2"]')).toBe(card);
    expect(card.getAttribute('data-focus')).toBe('1');
  });

  it('the hero waits for 420 ms of rest; Watch is there only for a sure match and plays it on its press', async () => {
    const { h, content, answer } = withLists();
    content.ids = ['popular'];
    const { getByTestId, queryByTestId } = renderScreen(Screen, h);
    await answer('popular', [10, 11, 12, 13].map((n) => cardOf(n, `Public movie ${n}`, { backdrop: { host: 'tmdb', path: `/b${n}.jpg` } })));
    await act(async () => { await setFocus('home-popular-1'); });
    await settle(100);
    await act(async () => { await setFocus('home-popular-3'); });
    await settle(motion.backdropSettleMs - 150);
    expect(getByTestId('home-backdrop').getAttribute('data-uri')).toContain('/b10.jpg'); // still the first title
    await settle(250);
    expect(getByTestId('home-backdrop').getAttribute('data-uri')).toContain('/b13.jpg');
    expect(getByTestId('home-hero-title').textContent).toBe('Public movie 13');
    expect(queryByTestId('home-watch')).toBeNull();                                       // only a possible match
    await act(async () => { await setFocus('home-popular-2'); });
    await act(async () => { await setFocus('home-details'); });                            // the button shows its title at once
    expect(getByTestId('home-hero-title').textContent).toBe('Public movie 12');
    expect(h.playback.callsOf('play')).toEqual([]);
    fireEvent.click(getByTestId('home-watch'));
    await settle();
    expect(h.playback.callsOf('play').map((c) => c.args[0].ref.rid)).toEqual([50_012]);
    expect(h.pushes).toEqual([{ screen: 'player' }]);
  });

  it('Watch with no supported version opens the title page instead', async () => {
    const { h, content, answer } = withLists();
    content.ids = ['popular'];
    const { getByTestId } = renderScreen(Screen, h);
    await answer('popular', cards(10, 1));
    h.playback.setVerdicts(() => 'no');
    fireEvent.click(getByTestId('home-watch'));
    await settle();
    expect(h.playback.callsOf('play')).toEqual([]);
    expect(h.pushes).toEqual([{ screen: 'title', params: { id: 'tmdb:movie:10' } }]);
  });

  it('Back returns the focus to the card that was opened', async () => {
    const { h, content, answer } = withLists();
    content.ids = ['popular'];
    const a = renderScreen(Screen, h);
    await answer('popular', cards(10));
    await act(async () => { await setFocus('home-popular-2'); });
    fireEvent.click(a.getByTestId('home-list-popular').querySelector('[data-pos="2"]')!);
    a.unmount();
    const b = renderScreen(Screen, h);
    await settle();
    expect(getCurrentFocusKey()).not.toBe('home-movie-0');
    await answer('popular', cards(10));
    expect(getCurrentFocusKey()).toBe('home-popular-2');
    expect(b.getByTestId('home-hero-title').textContent).toBe('Public movie 12');
  });
});

describe('Home: the remote', () => {
  it('goes from the hero down to the rows and back up, past rows that still load', async () => {
    // jsdom has no layout: norigin reads offsetTop/offsetHeight (no offsetParent here), so these are window positions.
    const place: Record<string, [top: number, height: number]> = {
      'home-page': [85, 635], 'home-hero': [85, 333], 'home-watch': [345, 48], 'home-details': [345, 48], 'home-rows': [418, 2400],
      library: [418, 300], trending: [718, 300], movie: [2000, 300], series: [2300, 300],
    };
    const card: [number, number] = [450, 200]; // the cards of a row are side by side: never above or below each other
    const at = (el: HTMLElement, i: 0 | 1): number => (el.dataset.pos ? card : place[el.dataset.row ?? el.dataset.testid ?? ''])?.[i] ?? 0;
    const saved = ['offsetTop', 'offsetHeight'].map((p) => [p, Object.getOwnPropertyDescriptor(HTMLElement.prototype, p)!] as const);
    Object.defineProperty(HTMLElement.prototype, 'offsetTop', { configurable: true, get() { return at(this as HTMLElement, 0); } });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get() { return at(this as HTMLElement, 1); } });
    const press = async (key: string, keyCode: number) => {
      for (const type of ['keydown', 'keyup']) {
        const e = new KeyboardEvent(type, { key, bubbles: true });
        Object.defineProperty(e, 'keyCode', { value: keyCode });
        await act(async () => { window.dispatchEvent(e); });
      }
      await settle();
    };
    try {
      const { h } = withLists(); // no list answers
      renderScreen(Screen, h);
      await settle();
      await act(async () => { await setFocus('home-details'); });
      await press('ArrowDown', 40);
      expect(getCurrentFocusKey()).toBe('home-movie-0');
      await press('ArrowDown', 40);
      expect(getCurrentFocusKey()).toBe('home-series-0');
      await press('ArrowUp', 38);
      await press('ArrowUp', 38);
      expect(getCurrentFocusKey()).toMatch(/^home-(watch|details)$/);
    } finally {
      for (const [p, d] of saved) Object.defineProperty(HTMLElement.prototype, p, d);
    }
  });
});

describe('Home: discovery off', () => {
  it('is complete from the library and offers one card that opens Settings and can be dismissed', async () => {
    const h = harness();
    const content = withContent(h);
    content.on_ = false;
    const { container, getByTestId, queryByTestId, unmount } = renderScreen(Screen, h);
    await settle();
    expect(order(container)).toEqual(['movie', 'series']);
    expect(container.querySelectorAll('[data-testid="home-discover"]')).toHaveLength(1);
    fireEvent.click(getByTestId('home-discover-open'));
    expect(h.pushes).toEqual([{ screen: 'settings', params: { section: 'meta' } }]);
    fireEvent.click(getByTestId('home-discover-dismiss'));
    expect(queryByTestId('home-discover')).toBeNull();
    unmount();
    expect(renderScreen(Screen, h).queryByTestId('home-discover')).toBeNull();
  });

  it('turning discovery on replaces the card with the lists', async () => {
    const { h, content, answer } = withLists();
    content.on_ = false;
    content.ids = ['trending'];
    const { container, queryByTestId } = renderScreen(Screen, h);
    await settle();
    expect(queryByTestId('home-discover')).toBeTruthy();
    content.on_ = true;
    act(() => content.change());
    await answer('trending', cards(11, 1));
    expect(queryByTestId('home-discover')).toBeNull();
    expect(order(container)).toEqual(['trending', 'movie', 'series']);
  });

  it('without a content service there is nothing to offer', async () => {
    const { container, queryByTestId } = renderScreen(Screen, harness());
    await settle();
    expect(order(container)).toEqual(['movie', 'series']);
    expect(queryByTestId('home-discover')).toBeNull();
  });
});

describe('Home: ready-made lists', () => {
  it('ARVIO\'s nine rows come first and in its order, then the others; every name is different', async () => {
    const { h, content } = withLists();
    content.ids = ['trending', 'today', 'now', 'popular', 'top', 'digital', 'upcoming', 'imdb', 'watched'];
    content.seriesIds = ['trending', 'today', 'now', 'popular', 'top', 'anime', 'kdrama', 'imdb'];
    content.seriesListOf = () => new Promise(() => undefined);
    const { container } = renderScreen(Screen, h);
    await settle();
    expect(order(container)).toEqual(['library', 'series-library',
      'trending', 'series-trending', 'series-anime', 'imdb', 'series-imdb', 'digital', 'watched', 'series-kdrama', 'upcoming',
      'today', 'series-today', 'now', 'series-now', 'popular', 'series-popular', 'top', 'movie', 'series']);
    const heads = Array.from(container.querySelectorAll('[data-row] [role="heading"]'), (e) => e.textContent);
    expect(new Set(heads).size).toBe(heads.length);
  });
});

describe('Home: public series', () => {
  function withSeries() {
    const x = withLists();
    const series = new Map<ContentListId, Deferred<ContentCard[]>>();
    x.content.ids = ['popular'];
    x.content.seriesIds = ['trending', 'popular', 'now', 'top'];
    x.content.seriesListOf = (id) => { const d = deferred<ContentCard[]>(); series.set(id, d); return d.promise; };
    const answerSeries = async (id: ContentListId, c: ContentCard[]) => { await act(async () => { series.get(id)!.resolve(c); }); await settle(); };
    const kinds = () => x.match.mock.calls.map((c) => (c[0] as readonly TitleQuery[]).map((q) => q.kind ?? 'movie'));
    return { ...x, series, answerSeries, kinds };
  }
  const tv = (from: number, n = 5): ContentCard[] => Array.from({ length: n }, (_, k) => seriesCardOf(from + k));

  it('are mixed with the movie rows in ARVIO\'s order, with their own names; the movies never wait for them', async () => {
    const { h, series, answer, answerSeries, kinds, content } = withSeries();
    const { container, getByTestId } = renderScreen(Screen, h);
    await settle();
    expect(order(container)).toEqual(['library', 'series-library', 'series-trending', 'series-now', 'popular', 'series-popular', 'movie', 'series']);
    expect(content.requests.filter((r) => r.startsWith('list series'))).toEqual(['list series trending', 'list series now', 'list series popular']);
    await answer('popular', cards(100, 8));
    expect(kinds()).toEqual([Array(8).fill('movie')]);                 // matched while every series list still loads
    expect(getByTestId('home-popular-library').textContent).toContain('Public movie 100');
    await act(async () => { series.get('popular')!.reject(new Error('offline')); });
    await answerSeries('trending', tv(200, 9));
    expect(kinds()).toHaveLength(1);
    await answerSeries('now', tv(300, 2));
    expect(kinds()).toEqual([Array(8).fill('movie'), Array(11).fill('series')]);
    expect(order(container)).toEqual(['library', 'series-library', 'series-trending', 'series-now', 'popular', 'movie', 'series']);
    const heads = Array.from(container.querySelectorAll('[data-row] [role="heading"]'), (e) => e.textContent);
    expect(heads).toEqual([s.popularInLibrary, s.seriesPopularInLibrary, s.seriesTrending, s.seriesNow, s.popular, s.recentMovies, s.recentSeries]);
    expect(new Set(heads).size).toBe(heads.length);
    await act(async () => { await setFocus('home-popular-0'); });       // the rows near it get their cards
    expect(Array.from(getByTestId('home-series-popular-library').querySelectorAll('[data-pos]'), (e) => e.getAttribute('aria-label')))
      .toEqual([200, 202, 204, 206, 208, 300].map((n) => `Public series ${n}`));
  });

  it('a list that never answers holds up only itself, and only for a while', async () => {
    const { h, answer, answerSeries, kinds, content } = withSeries();
    content.ids = ['popular', 'top'];                                  // 'top' never answers
    const { queryByTestId, getByTestId } = renderScreen(Screen, h);
    await answer('popular', cards(100, 8));
    await answerSeries('trending', tv(200, 8));
    await answerSeries('popular', []);                                 // series 'now' never answers
    expect(kinds()).toEqual([]);
    await settle(LIST_WAIT_MS + 50);
    expect(kinds().map((k) => [k[0], k.length]).sort()).toEqual([['movie', 8], ['series', 8]]);
    expect(getByTestId('home-popular-library').textContent).toContain('Public movie 100');
    await act(async () => { await setFocus('home-popular-0'); });       // the rows near it get their cards
    expect(getByTestId('home-list-popular').textContent).toContain(s.inLibrary);
    expect(queryByTestId('home-series-popular-library')).toBeTruthy();
    expect(queryByTestId('home-list-top-skeleton')).toBeTruthy();
    await answer('top', cards(400, 1));                                // late: only its movie is asked for, and the others stay
    expect(kinds().slice(2).map((k) => [k[0], k.length])).toEqual([['movie', 1]]);
    expect(getByTestId('home-list-popular').textContent).toContain(s.inLibrary);
  }, 15_000);

  it('lists that arrive while titles are looked up: one more call for all of them, no title twice, every result shown', async () => {
    const { h, answer, match, kinds, content } = withSeries();
    content.ids = ['popular', 'trending', 'today', 'top'];
    content.seriesIds = [];
    const { getByTestId } = renderScreen(Screen, h);
    await answer('popular', cards(100, 8));
    const first = deferred<TitleMatch[][]>();
    match.mockImplementationOnce(() => first.promise);
    await settle(LIST_WAIT_MS + 50);                                   // the others are late: the 8 are asked for
    await answer('trending', cards(104, 8));                           // 4 of them are being looked up
    await answer('today', cards(200, 2));
    await answer('top', cards(100, 8));
    expect(kinds()).toHaveLength(1);
    const qs = match.mock.calls[0]![0] as readonly TitleQuery[];
    await act(async () => { first.resolve(await evenIsSure(qs.map((q) => ({ tmdb: q.tmdb! })))); });
    await settle();
    expect(match.mock.calls.map((c) => (c[0] as readonly TitleQuery[]).map((q) => q.tmdb))).toEqual([
      [100, 101, 102, 103, 104, 105, 106, 107], [108, 109, 110, 111, 200, 201]]);
    const inLibrary = getByTestId('home-popular-library').textContent!;
    for (const n of [100, 104, 108, 200]) expect(inLibrary).toContain(`Public movie ${n}`);
  }, 15_000);

  it('a series opens its title page as a series; there is nothing to play, and no provider request', async () => {
    const { h, answerSeries, content } = withSeries();
    content.ids = [];
    const { getByTestId, queryByTestId } = renderScreen(Screen, h);
    await answerSeries('trending', tv(200, 4));
    await act(async () => { await setFocus('home-series-trending-0'); });
    await settle(motion.backdropSettleMs + 50);
    expect([getByTestId('home-hero-title').textContent, queryByTestId('home-watch')]).toEqual(['Public series 200', null]);
    fireEvent.click(getByTestId('home-list-series-trending').querySelector('[data-pos="0"]')!);
    expect(h.pushes).toEqual([{ screen: 'title', params: { id: 'tmdb:tv:200', kind: 'series' } }]);
    expect([h.playback.callsOf('play'), h.data.calls.filter((c) => c.method === 'detail')]).toEqual([[], []]);
  });
});

describe('Home: public content behind the PIN', () => {
  const PIN_CARD = 'home-public-locked';

  it('one card and no request while locked; the PIN shows the rows; locking again removes them, the hero and late answers at once', async () => {
    const { h, content, answer, lists, match } = withLists();
    content.ids = ['popular', 'trending'];
    await h.data.user.pin.set('1234');
    const { container, getByTestId, queryByTestId, getAllByTestId } = renderScreen(Screen, h);
    await settle();
    expect(order(container)).toEqual(['movie', 'series']);
    expect([getAllByTestId(PIN_CARD).length, content.requests.length, match.mock.calls.length]).toEqual([1, 0, 0]);
    expect(getByTestId(PIN_CARD).textContent).toContain(s.publicLocked);
    fireEvent.click(getByTestId('home-public-pin'));
    await settle();
    expect(getByTestId('home-pin')).toBeTruthy();
    for (const d of '1234') fireEvent.click(getByTestId(`home-pin-${d}`));
    await settle();
    expect([queryByTestId('home-pin'), queryByTestId(PIN_CARD)]).toEqual([null, null]);
    await answer('popular', cards(10));
    expect(content.requests).toEqual(['list movie trending', 'list movie popular']);
    await act(async () => { await setFocus('home-popular-1'); });
    await settle(motion.backdropSettleMs + 50);
    expect(getByTestId('home-hero-title').textContent).toBe('Public movie 11');
    act(() => lockNow());
    expect(container.textContent).not.toContain('Public movie');
    await act(async () => { lists.get('trending')!.resolve(cards(50)); });
    await settle(motion.backdropSettleMs + 50);
    expect(container.textContent).not.toContain('Public movie');
    expect([order(container), match.mock.calls.length, content.requests.length, !!getByTestId(PIN_CARD)]).toEqual([['movie', 'series'], 0, 2, true]);
  });

  it('cancel returns to the button', async () => {
    const { h } = withLists();
    await h.data.user.pin.set('1234');
    const { getByTestId, queryByTestId } = renderScreen(Screen, h);
    await settle();
    fireEvent.click(getByTestId('home-public-pin'));
    await settle();
    fireEvent.click(getByTestId('home-pin-cancel'));
    await settle();
    expect([queryByTestId('home-pin'), getCurrentFocusKey()]).toEqual([null, 'home-public-pin']);
  });

  it('a title that waits for the hero does not appear after a relock; unlocking does not move the focus', async () => {
    const { h, content, answer } = withLists();
    content.ids = ['popular'];
    await h.data.user.pin.set('1234');
    unlock();
    const { container, getByTestId } = renderScreen(Screen, h);
    await answer('popular', cards(10));
    await act(async () => { await setFocus('home-popular-1'); });
    act(() => lockNow());
    await settle(motion.backdropSettleMs + 100);
    expect(container.textContent).not.toContain('Public movie');
    await act(async () => { await setFocus('home-movie-1'); });
    act(() => unlock());
    await answer('popular', cards(10));
    expect(getCurrentFocusKey()).toBe('home-movie-1');
    expect(getByTestId('home-list-popular').textContent).toContain('Public movie 10');
  });

  it('follows the setting and the PIN; there is no card without a provider', async () => {
    const { h, content } = withLists();
    const settings = createSettingsBackend({ get: () => undefined, set: () => undefined }, { read: async () => ({}), write: async () => undefined });
    Object.assign(h.services, { settings });
    await h.data.user.pin.set('1234');
    const { queryByTestId } = renderScreen(Screen, h);
    await settle();
    const shown = () => [!!queryByTestId(PIN_CARD), !!queryByTestId('home-list-popular')];
    expect(shown()).toEqual([true, false]);
    await act(async () => { await settings.set(PREF.publicNeedsPin, false); });
    expect(shown()).toEqual([false, true]);
    await act(async () => { await settings.set(PREF.publicNeedsPin, true); });
    expect(shown()).toEqual([true, false]);
    await act(async () => { await h.data.user.pin.clear(); });
    expect(shown()).toEqual([false, true]);
    await act(async () => { await h.data.user.pin.set('1234'); });
    content.on_ = false;
    act(() => content.change());
    expect(shown()).toEqual([false, false]);
  });

  it('with the setting off, marks found with the PIN go at once on a relock', async () => {
    const { h, content, answer } = withLists();
    content.ids = ['popular'];
    const settings = createSettingsBackend({ get: () => undefined, set: () => undefined }, { read: async () => ({}), write: async () => undefined });
    Object.assign(h.services, { settings });
    await settings.set(PREF.publicNeedsPin, false);
    await h.data.user.pin.set('1234');
    const late = deferred<TitleMatch[][]>();
    h.data.matchTitles = (qs, o) => (o?.unlocked ? evenIsSure(qs) : late.promise);
    unlock();
    const { getByTestId, queryByTestId } = renderScreen(Screen, h);
    await answer('popular', cards(10, 8));
    expect(getByTestId('home-popular-library').textContent).toContain('Public movie 10');
    act(() => lockNow());
    expect(getByTestId('home-list-popular').textContent).not.toContain(s.inLibrary);
    expect(queryByTestId('home-watch')).toBeNull();
    await act(async () => { late.resolve([]); });
    await settle();
    expect(queryByTestId('home-popular-library')).toBeNull();
  });
});
