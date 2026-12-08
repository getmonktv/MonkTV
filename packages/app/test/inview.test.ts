// @vitest-environment jsdom
// The cards in view warm their title page only once the view rests (ui/Poster.tsx showInView, state's warmCards).
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Title } from '@monktv/catalog';

const warmed = vi.hoisted(() => [] as string[][]);
vi.mock('../src/state', () => ({
  warmCards: (ts: readonly Title[]) => void warmed.push(ts.map((t) => t.id)),
  warmTitle: () => undefined,
  coolTitle: () => undefined,
}));
vi.mock('../src/state/available', () => ({}));
vi.mock('../src/ui/Icon', () => ({ Icon: () => null }));
const { noteScroll, showInView } = await import('../src/ui/Poster');
const { keyRest } = await import('../src/ui/keyRest');

const title = (id: string): Title => ({ id, type: 'movie', name: id }) as Title;
/** The warm-ups that asked for something (an empty one gives up the last). */
const asked = (): string[][] => warmed.filter((x) => x.length);

afterEach(() => {
  showInView('row', undefined);
  showInView('grid', undefined);
  vi.runAllTimers();
  warmed.length = 0;
  vi.useRealTimers();
  keyRest.setState({ resting: true });
});

describe('cards in view', () => {
  it('warm once nothing scrolled for 250 ms, every list together; the next scroll gives them up', () => {
    vi.useFakeTimers();
    showInView('row', [title('a'), undefined, title('b')]);
    showInView('grid', [title('c')]);
    vi.advanceTimersByTime(249);
    expect(asked()).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(asked()).toEqual([['a', 'b', 'c']]);
    noteScroll();
    expect(warmed[warmed.length - 1]).toEqual([]);
  });

  it('nothing while a list scrolls, however long', () => {
    vi.useFakeTimers();
    showInView('row', [title('a')]);
    for (let i = 0; i < 20; i++) {
      vi.advanceTimersByTime(100);
      noteScroll();
    }
    expect(asked()).toEqual([]);
    vi.advanceTimersByTime(250);
    expect(asked()).toEqual([['a']]);
  });

  it('a held key: only at the keys’ rest', () => {
    vi.useFakeTimers();
    keyRest.setState({ resting: false });
    showInView('row', [title('a')]);
    vi.advanceTimersByTime(1000);
    expect(asked()).toEqual([]);
    keyRest.setState({ resting: true });
    expect(asked()).toEqual([['a']]);
  });

  it('the same titles again change nothing; a list that leaves takes its titles away', () => {
    vi.useFakeTimers();
    showInView('row', [title('a')]);
    showInView('grid', [title('b')]);
    vi.advanceTimersByTime(250);
    showInView('row', [title('a')]);
    vi.advanceTimersByTime(1000);
    expect(asked()).toEqual([['a', 'b']]);
    showInView('row', undefined);
    expect(warmed[warmed.length - 1]).toEqual([]);
    vi.advanceTimersByTime(250);
    expect(asked()).toEqual([['a', 'b'], ['b']]);
  });
});
