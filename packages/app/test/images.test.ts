// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, useEffect } from 'react';
import type { PictureProps } from '@monktv/platform/types';

// A device whose images all fail: each Picture reports its error once mounted.
const drawn = vi.hoisted(() => [] as string[]);
vi.mock('../src/platform', async () => ({
  // The platforms' one memory of failed images.
  platform: {
    lowEnd: false,
    look: (await import('../../platform/src/common')).PLAIN,
    watchKeys: () => () => undefined,
    imageCached: () => false,
    imageFailed: (await import('../../platform/src/common')).imageFailed,
    noteImageFailed: (await import('../../platform/src/common')).noteImageFailed,
  },
  animation: { on: false },
  Picture: (p: PictureProps) => {
    useEffect(() => {
      drawn.push(String(p.uri));
      p.onError?.();
    }, [p.uri]);
    return null;
  },
}));
const { Img } = await import('../src/ui/Image');
const { platform } = await import('../src/platform');
// react-native is react-native-web here: its render() is react-dom's createRoot.
const { render } = (await import('react-native')) as unknown as {
  render(el: unknown, host: Element): { render(el: unknown): void; unmount(): void };
};

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  vi.useRealTimers();
});

describe('images', () => {
  it('a URL that failed is not asked again for 10 minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const logo = 'https://image.tmdb.org/t/p/w500/logo.png';
    const host = document.body.appendChild(document.createElement('div'));
    let root: { render(el: unknown): void; unmount(): void } | undefined;
    const show = (key: string) =>
      act(() => {
        const el = createElement(Img, { key, uri: logo, width: 100, height: 40 });
        if (root) root.render(el);
        else root = render(el, host);
      });
    expect(platform.imageFailed(logo)).toBe(false);
    await show('a');
    expect(drawn).toEqual([logo]);
    expect(platform.imageFailed(logo)).toBe(true);
    // Another mount (Back, then the same title again): no new request.
    await show('b');
    expect(drawn).toEqual([logo]);
    vi.advanceTimersByTime(10 * 60_000 - 1);
    expect(platform.imageFailed(logo)).toBe(true);
    vi.advanceTimersByTime(1);
    expect(platform.imageFailed(logo)).toBe(false);
    await show('c');
    expect(drawn).toEqual([logo, logo]);
    await act(() => root!.unmount());
  });
});
