// @vitest-environment jsdom
// One-time tips (ui/Toast.tsx): one at a time in the order asked, seen only once closed, a key closes it on a TV; asked
// for only by the page on top (shell/hints.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import type { KeyEvent } from '@monktv/platform/types';
import { keyHub } from '../../platform/src/common';
import type { TipItem } from '../src/ui/Toast';

vi.mock('../src/ui/Icon', () => ({ Icon: () => null }));
vi.mock('../src/ui/Mark', () => ({ Mark: () => null }));
vi.mock('../src/ui/Layer', () => ({ useLayerOpen: () => false }));
vi.mock('../src/ui/press', () => ({ Pressable: () => null }));
// A profile that has not seen the hint yet.
vi.mock('../src/state', () => ({ useHint: () => [true, () => undefined] }));
const { TIP_KEY_MS, closeOnKey, closeTip, tipShown, tips, wantTip } = await import('../src/ui/Toast');
const { useHintToast } = await import('../src/shell/hints');
const { TopContext } = await import('../src/nav');
// react-native is react-native-web here: its render() is react-dom's createRoot.
const { render } = (await import('react-native')) as unknown as {
  render(el: unknown, host: Element): { render(el: unknown): void; unmount(): void };
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const seen: string[] = [];
const item = (id: string, text = id): TipItem => ({
  id,
  text,
  label: 'Tip',
  close: 'Close',
  seen: () => void seen.push(id),
});
const shown = (held = false): string | undefined => tipShown(tips.getState(), held)?.text;
const down = (key: KeyEvent['key'], repeat = false): KeyEvent => ({ key, type: 'down', repeat });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  tips.setState({ wanted: [], leaving: undefined });
  seen.length = 0;
});

describe('one-time tips', () => {
  it('shows one at a time, in the order asked; the next once the first has left', () => {
    wantTip(item('home-hold'));
    wantTip(item('pull-search'));
    expect(shown()).toBe('home-hold');
    closeTip('home-hold');
    // It leaves (still taking the touch, even with Animations off), then the next one comes, held or not.
    expect(shown(true)).toBe('home-hold');
    vi.advanceTimersByTime(199);
    expect(shown()).toBe('home-hold');
    vi.advanceTimersByTime(1);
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

  it('on a TV the first key press closes it once it has shown a moment; held repeats do not', () => {
    const keys = keyHub(() => undefined);
    let now = 0;
    wantTip(item('live-keys'));
    const off = closeOnKey('live-keys', keys.watchKeys, () => now);
    // A press already on its way as it appeared: the key does its job, the tip stays.
    now = TIP_KEY_MS - 1;
    keys.dispatch(down('down'));
    expect(shown()).toBe('live-keys');
    now = TIP_KEY_MS + 500;
    keys.dispatch(down('down', true));
    expect(shown()).toBe('live-keys');
    expect(seen).toEqual([]);
    // Back too: it closes the tip and still does its own job (a watcher never takes a key).
    let back = 0;
    keys.onKey((e) => {
      if (e.key === 'back') back++;
      return true;
    });
    keys.dispatch(down('back'));
    expect(back).toBe(1);
    expect(seen).toEqual(['live-keys']);
    vi.runAllTimers();
    expect(shown()).toBeUndefined();
    off();
  });

  it('only the page on top asks: one kept below for an edge swipe, shown by its peek, asks for nothing', async () => {
    vi.useRealTimers();
    const Page = () => (useHintToast('order-hold', 'Hold to reorder', true), null);
    const page = (top: boolean) => createElement(TopContext.Provider, { value: top }, createElement(Page));
    const host = document.body.appendChild(document.createElement('div'));
    let root: { render(el: unknown): void; unmount(): void } | undefined;
    const show = (top: boolean) =>
      act(() => {
        if (root) root.render(page(top));
        else root = render(page(top), host);
      });
    await show(false);
    expect(shown()).toBeUndefined();
    // On top again (the swipe cancelled, the page above popped): it asks.
    await show(true);
    expect(shown()).toBe('Hold to reorder');
    // Covered by a page pushed over it, or fading out: it takes its tip away, not seen.
    await show(false);
    expect(shown()).toBeUndefined();
    expect(seen).toEqual([]);
    await act(() => root!.unmount());
  });
});
