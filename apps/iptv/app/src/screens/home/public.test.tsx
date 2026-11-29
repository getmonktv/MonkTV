// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent } from '@testing-library/react';
import type { ContentCard, ContentListId, TitleMatch } from '../../contracts';
import { getCurrentFocusKey, setFocus } from '../../focus';
import { FAKE_SOURCE_ID } from '../../testing/fake-data';
import { motion } from '../../ui/theme';
import { harness, renderScreen, settle } from '../movies/testkit';
import { cardOf, deferred, withContent, type Deferred } from '../title/testkit';
import { Screen } from './index';
import { strings } from './strings';

afterEach(cleanup);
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
