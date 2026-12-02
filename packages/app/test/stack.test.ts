import { describe, expect, it } from 'vitest';
import type { Look } from '@monktv/platform/types';
import { createNav } from '../src/nav/store';
import { stackLayers, swipeEnd } from '../src/shell/Stack';

const APPLE: Look = { idiom: 'apple', material: 'glass', edgeSwipe: true };
const PLAIN: Look = { idiom: 'plain', material: 'solid', edgeSwipe: false };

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
    expect(stackLayers(nav.getState().stack, APPLE).map((e) => e.screen)).toEqual(['home']);
    nav.push('title', { id: 'x' });
    const [below, top] = stackLayers(nav.getState().stack, APPLE);
    expect([below!.screen, top!.screen]).toEqual(['home', 'title']);
    expect(below!.key).toBe(nav.getState().stack[0]!.key);
    expect(stackLayers(nav.getState().stack, PLAIN).map((e) => e.screen)).toEqual(['title']);
    // Video routes and pages without the menu (forms) are never swiped away.
    for (const [screen, params] of [
      ['player', {}],
      ['live', {}],
      ['guide', {}],
      ['settings', { page: 'add' }],
      ['settings', { page: 'row' }],
    ] as const) {
      nav.push(screen, params);
      expect(stackLayers(nav.getState().stack, APPLE).map((e) => e.screen)).toEqual([screen]);
      nav.back();
    }
  });
});
