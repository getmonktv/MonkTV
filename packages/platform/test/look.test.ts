// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native-safe-area-context', () => ({ SafeAreaProvider: (p: { children: unknown }) => p.children }));

const PLAIN = { idiom: 'plain', material: 'solid', edgeSwipe: false, systemTabs: false };

afterEach(() => {
  vi.resetModules();
  vi.unstubAllGlobals();
});

describe('look', () => {
  it('is plain on the web, Tizen, webOS, VIDAA and in Node, and each entry has a Surface', async () => {
    for (const load of [
      () => import('../src/memory'),
      () => import('../src/web'),
      () => import('../src/tizen'),
      () => import('../src/webos'),
      () => import('../src/vidaa'),
    ]) {
      const m = await load();
      expect(m.platform.look).toEqual(PLAIN);
      expect(typeof m.Surface).toBe('function');
      // No system tab bar: only the tab shown is drawn.
      const tabs = { tabs: [], selected: 'b', hidden: false, scheme: 'dark', tint: '#6CBDE9' } as const;
      expect(m.Tabs({ ...tabs, onSelect: () => undefined, render: (id: string) => id })).toBe('b');
      expect(typeof m.animation.useTo).toBe('function');
    }
  });

  it('reads ?look= only under the dev server', async () => {
    history.replaceState(null, '', '/?look=apple-glass');
    expect((await import('../src/web')).platform.look).toEqual(PLAIN);
    vi.resetModules();
    vi.stubGlobal('__MONKTV_DEV_LOOK__', true);
    expect((await import('../src/web')).platform.look).toEqual({
      idiom: 'apple',
      material: 'glass',
      edgeSwipe: true,
      systemTabs: false,
    });
    history.replaceState(null, '', '/');
  });

  it('parses the dev looks', async () => {
    const { lookFromQuery } = await import('../src/dom');
    // A browser cannot draw the system's tab bar: the app draws its own there.
    const bar = { systemTabs: false };
    expect(lookFromQuery('material')).toEqual({ idiom: 'material', material: 'solid', edgeSwipe: false, ...bar });
    expect(lookFromQuery('apple')).toEqual({ idiom: 'apple', material: 'solid', edgeSwipe: true, ...bar });
    expect(lookFromQuery('apple-glass')).toEqual({ idiom: 'apple', material: 'glass', edgeSwipe: true, ...bar });
    expect(lookFromQuery('junk')).toEqual(PLAIN);
    expect(lookFromQuery(null)).toEqual(PLAIN);
  });
});

describe('appearance and the launch screen', () => {
  it('sets the theme colour and the page; #splash wakes, fades and goes, once', async () => {
    document.head.innerHTML = '<meta name="theme-color" content="#0A1326">';
    document.body.innerHTML = '<div id="splash"></div>';
    const { platform } = await import('../src/vidaa'); // no matchMedia: Chromium 68 is lowEnd anyway
    platform.setAppearance({ dark: false, background: '#FFFFFF' });
    expect(document.querySelector('meta[name=theme-color]')!.getAttribute('content')).toBe('#FFFFFF');
    expect(document.documentElement.style.background).toBe('rgb(255, 255, 255)');
    expect(document.documentElement.style.colorScheme).toBe('light');
    platform.ready();
    // An old TV: a cut to Awake, then the 200 ms fade (no animation runs here: its timer removes it).
    expect(document.getElementById('splash')!.className).toBe('awake');
    await new Promise((r) => setTimeout(r, 350));
    expect(document.getElementById('splash')).toBeNull();
    expect(document.body.children.length).toBe(0);
    platform.ready();
  });

  it("a page whose player draws under it stays see-through (Samsung's AVPlay, the desktop's mpv)", async () => {
    const { platform } = await import('../src/tizen');
    platform.setAppearance({ dark: true, background: '#0F0D0B' });
    expect(document.documentElement.style.background).toBe('transparent');
    expect(document.querySelector('meta[name=theme-color]')!.getAttribute('content')).toBe('#0F0D0B');
  });
});
