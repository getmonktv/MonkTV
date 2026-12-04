import { describe, expect, it, vi } from 'vitest';
import type { Look } from '@monktv/platform/types';
import { createNav, shownStack } from '../src/nav/store';
import { stackLayers, swipeEnd } from '../src/shell/Stack';

// The Stack reads the safe area (its frame); Node has no native module behind it.
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const APPLE: Look = { idiom: 'apple', material: 'glass', edgeSwipe: true, systemTabs: true };
const PLAIN: Look = { idiom: 'plain', material: 'solid', edgeSwipe: false, systemTabs: false };

describe('edge swipe', () => {
  it('swipeEnd: past 40 % or a flick goes back; a short drag, a flick back or no drag stays', () => {
    expect(swipeEnd(200, 0.1, 390)).toBe('pop');
    expect(swipeEnd(120, 0.1, 390)).toBe('stay');
    expect(swipeEnd(40, 0.4, 390)).toBe('pop');
    expect(swipeEnd(250, -0.5, 390)).toBe('stay');
    expect(swipeEnd(0, 1, 390)).toBe('stay');
    expect(swipeEnd(-30, 0, 390)).toBe('stay');
  });

  it('stackLayers keeps the page below only where a swipe can reveal it', () => {
    const nav = createNav('home');
    expect(stackLayers(shownStack(nav.getState()), APPLE).map((e) => e.screen)).toEqual(['home']);
    nav.push('title', { id: 'x' });
    const [below, top] = stackLayers(shownStack(nav.getState()), APPLE);
    expect([below!.screen, top!.screen]).toEqual(['home', 'title']);
    expect(below!.key).toBe(shownStack(nav.getState())[0]!.key);
    expect(stackLayers(shownStack(nav.getState()), PLAIN).map((e) => e.screen)).toEqual(['title']);
    // Video routes and pages without the menu (forms) are never swiped away.
    for (const [screen, params] of [
      ['player', {}],
      ['live', {}],
      ['guide', {}],
      ['settings', { page: 'add' }],
      ['settings', { page: 'row' }],
    ] as const) {
      nav.push(screen, params);
      expect(stackLayers(shownStack(nav.getState()), APPLE).map((e) => e.screen)).toEqual([screen]);
      nav.back();
    }
  });
});
