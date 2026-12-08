// One-time tips (ui/Toast.tsx): one at a time in the order asked, seen only once closed.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TipItem } from '../src/ui/Toast';

vi.mock('../src/ui/Icon', () => ({ Icon: () => null }));
vi.mock('../src/ui/Mark', () => ({ Mark: () => null }));
vi.mock('../src/ui/Layer', () => ({ useLayerOpen: () => false }));
vi.mock('../src/ui/press', () => ({ Pressable: () => null }));
const { closeTip, tipShown, tips, wantTip } = await import('../src/ui/Toast');

const seen: string[] = [];
const item = (id: string, text = id): TipItem => ({
  id,
  text,
  label: 'Tip',
  close: 'Close',
  seen: () => void seen.push(id),
});
const shown = (held = false): string | undefined => tipShown(tips.getState(), held)?.text;

afterEach(() => {
  tips.setState({ wanted: [], leaving: undefined });
  seen.length = 0;
});

describe('one-time tips', () => {
  it('shows one at a time, in the order asked; the next once the first is closed', () => {
    wantTip(item('home-hold'));
    wantTip(item('pull-search'));
    expect(shown()).toBe('home-hold');
    closeTip('home-hold');
    expect(shown()).toBe('pull-search');
  });

  it('is seen only when closed: shown, held or withdrawn, it is not', () => {
    const off = wantTip(item('order-hold'));
    expect(shown()).toBe('order-hold');
    expect(seen).toEqual([]);
    // The screen that asked is left before it was closed: gone, not seen, it shows the next time.
    off();
    expect(shown()).toBeUndefined();
    expect(seen).toEqual([]);
    wantTip(item('order-hold'));
    closeTip('order-hold');
    expect(seen).toEqual(['order-hold']);
    // Closed twice (a release and its click): seen once.
    closeTip('order-hold');
    expect(seen).toEqual(['order-hold']);
  });

  it('waits while an overlay or the launch screen covers the app', () => {
    wantTip(item('tv-hold'));
    expect(shown(true)).toBeUndefined();
    expect(shown(false)).toBe('tv-hold');
  });

  it('keeps its place when asked again with a new text; a stale withdrawal leaves the new one', () => {
    const off = wantTip(item('a'));
    wantTip(item('b'));
    wantTip(item('a', 'a, by remote'));
    expect(shown()).toBe('a, by remote');
    off();
    expect(shown()).toBe('a, by remote');
  });
});
