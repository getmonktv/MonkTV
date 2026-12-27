// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Platform } from '../src/types';

// Vitest loads this dependency outside Vite, where 'react-native' is not aliased to react-native-web.
vi.mock('react-native-safe-area-context', () => ({ SafeAreaProvider: (p: { children: unknown }) => p.children }));

const press = (
  keyCode: number,
  key: string,
  type: 'keydown' | 'keyup' = 'keydown',
  target: EventTarget = document.body,
) =>
  target.dispatchEvent(new KeyboardEvent(type, { keyCode, key, bubbles: true, cancelable: true } as KeyboardEventInit));

afterEach(() => {
  vi.resetModules();
  delete (globalThis as { tizen?: unknown }).tizen;
  delete (globalThis as { Hisense_Exit?: unknown }).Hisense_Exit;
  vi.unstubAllGlobals();
});

describe('web', () => {
  it("maps the browser's Back to the app's Back, and leaves only while the app would", async () => {
    const { platform } = await import('../src/web');
    const log: string[] = [];
    const off = platform.onKey((e) => {
      log.push(`${e.key} ${e.type}`);
      return e.key === 'back';
    });
    const depth = history.length;
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(log).toEqual(['back down', 'back up']);
    expect(history.length).toBe(depth + 1); // armed again
    const back = vi.spyOn(history, 'back');
    platform.setBackLeaves(true);
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(log.length).toBe(2);
    expect(back).toHaveBeenCalledTimes(1);
    back.mockRestore();
    off();
  });

  it('runs onKey handlers before a window listener (the focus system) and hides consumed keys from it', async () => {
    const { platform } = await import('../src/web');
    const log: string[] = [];
    const focus = (e: KeyboardEvent): void => {
      log.push(`focus ${e.type} ${e.key}`);
    };
    window.addEventListener('keydown', focus);
    window.addEventListener('keyup', focus);
    platform.onKey((e) => {
      log.push(`old ${e.key} ${e.type}`);
    });
    const off = platform.onKey((e) => {
      log.push(`new ${e.key} ${e.type}`);
      return e.key === 'ok';
    });

    expect(press(13, 'Enter')).toBe(false); // default prevented
    press(13, 'Enter', 'keyup');
    expect(log.splice(0)).toEqual(['new ok down', 'new ok up']);

    expect(press(40, 'ArrowDown')).toBe(true);
    expect(log.splice(0)).toEqual(['new down down', 'old down down', 'focus keydown ArrowDown']);

    off();
    press(13, 'Enter');
    expect(log.splice(0)).toEqual(['old ok down', 'focus keydown Enter']);

    // Keys with no meaning pass untouched.
    press(0, 'Shift');
    expect(log.splice(0)).toEqual(['focus keydown Shift']);
    window.removeEventListener('keydown', focus);
    window.removeEventListener('keyup', focus);
  });

  it('leaves Backspace and characters to a text field', async () => {
    const { platform } = await import('../src/web');
    const keys: string[] = [];
    const off = platform.onKey((e) => {
      keys.push(e.key);
      return true;
    });
    const input = document.createElement('input');
    document.body.appendChild(input);
    press(8, 'Backspace', 'keydown', input);
    press(53, '5', 'keydown', input);
    press(27, 'Escape', 'keydown', input);
    press(8, 'Backspace');
    expect(keys).toEqual(['back', 'back']);
    off();
    input.remove();
  });

  // Only webOS reads its relaunch event: a page that went hidden and comes back through it alone is shown again there.
  it.each([
    ['web', [false, true, false]],
    ['webos', [false, true, false, true]],
  ] as const)(
    '%s reports visibility once per change across visibilitychange, pagehide, pageshow and relaunch',
    async (target, expected) => {
      const { platform } = (await import(`../src/${target}.ts`)) as { platform: Platform };
      const seen: boolean[] = [];
      platform.onVisibility((v) => seen.push(v));
      let state = 'visible';
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => state === 'hidden' });
      state = 'hidden';
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pagehide'));
      state = 'visible';
      window.dispatchEvent(new Event('pageshow'));
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pagehide'));
      document.dispatchEvent(new Event('webOSRelaunch'));
      expect(seen).toEqual(expected);
      delete (document as { visibilityState?: unknown }).visibilityState;
      delete (document as { hidden?: unknown }).hidden;
    },
  );

  it('reports network changes', async () => {
    const { platform } = await import('../src/web');
    const seen: boolean[] = [];
    platform.onNetwork((v) => seen.push(v));
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('offline'));
    expect(platform.online).toBe(false);
    window.dispatchEvent(new Event('online'));
    expect(seen).toEqual([false, true]);
  });
});

describe('webos', () => {
  const tv = (chrome: number, runtime: 'webOSSystem' | 'PalmSystem' | 'none' = 'webOSSystem') => {
    const platformBack = vi.fn();
    const close = vi.fn();
    vi.stubGlobal('webOSSystem', runtime === 'webOSSystem' ? { platformBack } : undefined);
    vi.stubGlobal('PalmSystem', runtime === 'PalmSystem' ? { platformBack } : undefined);
    vi.stubGlobal('close', close);
    vi.stubGlobal('navigator', {
      ...navigator,
      userAgent: `Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome}.0.0.0 Safari/537.36 WebAppManager`,
    });
    return { platformBack, close };
  };
  // Each import's key listeners stay on the window: disarm the last one so it never leaves in a later test.
  let armed: Platform | undefined;
  afterEach(() => armed?.setBackLeaves(false));
  const leaveFromRoot = async () => {
    const { platform } = (await import('../src/webos')) as { platform: Platform };
    armed = platform;
    platform.setBackLeaves(true);
    press(461, 'GoBack');
    return platform;
  };

  // LG's self-checklist: from webOS 23 (Chromium 94) Back on the entry page shows Home.
  it.each([94, 108, 120, 132])('leaves to Home through the system Back on Chromium %i', async (chrome) => {
    const { platformBack, close } = tv(chrome);
    const platform = await leaveFromRoot();
    expect(platform.rootBack).toBe('leave');
    expect(platformBack).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
  });

  it('takes the older runtime object (PalmSystem) when webOSSystem is missing', async () => {
    const { platformBack, close } = tv(94, 'PalmSystem');
    await leaveFromRoot();
    expect(platformBack).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
  });

  it('closes the window when the runtime has no platformBack', async () => {
    const { close } = tv(94, 'none');
    await leaveFromRoot();
    expect(close).toHaveBeenCalledTimes(1);
  });

  // The dialog itself is the app's (shell/App.tsx): here, the platform asks for it and its Exit closes the window.
  it.each([38, 53, 68, 79, 87])('asks first, and leaves by closing the window, on Chromium %i', async (chrome) => {
    const { platformBack, close } = tv(chrome);
    const platform = await leaveFromRoot();
    expect(platform.rootBack).toBe('ask');
    expect(close).toHaveBeenCalledTimes(1);
    expect(platformBack).not.toHaveBeenCalled();
  });
});

describe('tizen', () => {
  const fakeTizen = (version: string) => {
    const registered: string[] = [];
    const exit = vi.fn();
    (globalThis as { tizen?: unknown }).tizen = {
      tvinputdevice: {
        registerKey: (k: string) => {
          if (k === 'Guide') throw new Error('unsupported');
          registered.push(k);
        },
      },
      application: { getCurrentApplication: () => ({ exit }) },
      systeminfo: { getCapability: () => version },
    };
    return { registered, exit };
  };

  it('registers remote keys, reads the version, and leaves on an unconsumed Back only when allowed', async () => {
    const { registered, exit } = fakeTizen('6.0');
    const { platform } = (await import('../src/tizen')) as { platform: Platform };
    expect(platform.lowEnd).toBe(true);
    expect(platform.isTV).toBe(true);
    const off = platform.onKey((e) => e.key === 'back');
    expect(registered).toContain('ChannelUp');
    expect(registered).not.toContain('Guide');
    press(427, 'ChannelUp');
    platform.setBackLeaves(true);
    press(10009, 'XF86Back');
    expect(exit).not.toHaveBeenCalled(); // consumed
    off();
    platform.setBackLeaves(false);
    press(10009, 'XF86Back');
    expect(exit).not.toHaveBeenCalled();
    platform.setBackLeaves(true);
    press(10009, 'XF86Back');
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it('is not low-end from 6.5', async () => {
    fakeTizen('6.5');
    const { platform } = await import('../src/tizen');
    expect(platform.lowEnd).toBe(false);
  });
});

describe('vidaa', () => {
  it('takes Backspace as Back and leaves through Hisense_Exit on an unconsumed Back when allowed', async () => {
    const exit = vi.fn();
    (globalThis as { Hisense_Exit?: unknown }).Hisense_Exit = exit;
    vi.stubGlobal('navigator', { ...navigator, userAgent: 'Mozilla/5.0 (Linux) Chrome/88.0.4324.187 VIDAA/6.0' });
    const { platform } = (await import('../src/vidaa')) as { platform: Platform };
    expect(platform.lowEnd).toBe(true);
    expect(platform.isTV).toBe(true);
    const log: string[] = [];
    const off = platform.onKey((e) => (log.push(e.key), e.key === 'back'));
    platform.setBackLeaves(true);
    press(8, 'Backspace');
    press(428, 'Unidentified');
    expect(log).toEqual(['back', 'chdown']);
    expect(exit).not.toHaveBeenCalled(); // consumed
    off();
    press(8, 'Backspace');
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it('is not low-end on VIDAA 9 (Chromium 111)', async () => {
    vi.stubGlobal('navigator', { ...navigator, userAgent: 'Mozilla/5.0 (Linux) Chrome/111.0.5563.146 VIDAA/9.0' });
    const { platform } = await import('../src/vidaa');
    expect(platform.lowEnd).toBe(false);
  });
});

describe('Picture and prefetchImages', () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  type Props = import('../src/types').PictureProps;
  async function mount() {
    const { createElement } = await import('react');
    const { act } = await import('react');
    const { createRoot } = await import('react-dom/client');
    const { Picture, platform } = await import('../src/web');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const show = (p: Props) =>
      act(() => {
        root.render(createElement(Picture, p));
      });
    const img = (): HTMLImageElement => {
      const all = host.querySelectorAll('img');
      expect(all.length).toBe(1);
      return all[0]!;
    };
    return { show, img, platform, done: () => act(() => root.unmount()) };
  }
  const props = (uri: string, more: Partial<Props> = {}): Props => ({
    uri,
    width: 120,
    height: 180,
    fit: 'cover',
    fade: true,
    ...more,
  });

  it('one <img> with async decode, its size and fit; fades in a new URL once it loads; a loaded URL shows at once', async () => {
    const { show, img, done } = await mount();
    const onLoad = vi.fn();
    await show(props('https://image.tmdb.org/a.jpg', { onLoad, priority: 'high', position: 'bottom left' }));
    const a = img();
    expect(a.getAttribute('decoding')).toBe('async');
    expect(a.getAttribute('fetchpriority')).toBe('high');
    expect(a.getAttribute('alt')).toBe('');
    expect([a.getAttribute('width'), a.getAttribute('height')]).toEqual(['120', '180']);
    expect(a.style.objectFit).toBe('cover');
    expect(a.style.objectPosition).toBe('left bottom');
    expect(a.style.opacity).toBe('0');
    a.dispatchEvent(new Event('load'));
    expect(a.style.opacity).toBe('1');
    expect(onLoad).toHaveBeenCalledTimes(1);
    // A new URL is a new element.
    await show(props('https://image.tmdb.org/b.jpg'));
    expect(img()).not.toBe(a);
    expect(img().getAttribute('fetchpriority')).toBe('auto');
    // Back to the loaded one: no fade.
    await show(props('https://image.tmdb.org/a.jpg'));
    expect(img().style.opacity).toBe('');
    // No fade asked: none.
    await show(props('https://image.tmdb.org/c.jpg', { fade: false }));
    expect(img().style.opacity).toBe('');
    await done();
  });

  it('prefetchImages: one Image per new URL; a prefetched URL then shows without a fade', async () => {
    const { show, img, platform, done } = await mount();
    const made: HTMLImageElement[] = [];
    const Real = window.Image;
    const spy = vi.spyOn(window, 'Image').mockImplementation(function (this: unknown) {
      const i = new Real();
      made.push(i);
      return i;
    } as never);
    platform.prefetchImages(['https://image.tmdb.org/p1.jpg', 'https://image.tmdb.org/p2.jpg', '']);
    platform.prefetchImages(['https://image.tmdb.org/p1.jpg']);
    expect(made.map((i) => i.src)).toEqual(['https://image.tmdb.org/p1.jpg', 'https://image.tmdb.org/p2.jpg']);
    expect(made[0]!.getAttribute('fetchpriority')).toBe('low');
    made[0]!.dispatchEvent(new Event('load'));
    // Loaded: never asked again, and drawn without a fade.
    platform.prefetchImages(['https://image.tmdb.org/p1.jpg']);
    expect(made.length).toBe(2);
    await show(props('https://image.tmdb.org/p1.jpg'));
    expect(img().style.opacity).toBe('');
    await show(props('https://image.tmdb.org/p2.jpg'));
    expect(img().style.opacity).toBe('0');
    spy.mockRestore();
    await done();
  });
});

it('memory platform: in-memory stores, no keys, always visible and online', async () => {
  const { platform } = await import('../src/memory');
  await platform.kv.set('a', { x: 1 });
  expect(await platform.kv.get('a')).toEqual({ x: 1 });
  await platform.secrets.set('s', 'v');
  expect(await platform.secrets.get('s')).toBe('v');
  expect(platform.online).toBe(true);
  expect(platform.onKey(() => true)).toBeTypeOf('function');
});

describe('cors', () => {
  it("applies to a site's page (web, VIDAA); the desktop, Samsung and LG read any server, as native does", async () => {
    for (const load of [() => import('../src/web'), () => import('../src/vidaa')])
      expect((await load()).platform.cors).toBe(true);
    for (const load of [
      () => import('../src/desktop'),
      () => import('../src/tizen'),
      () => import('../src/webos'),
      () => import('../src/memory'),
    ])
      expect((await load()).platform.cors).toBe(false);
  });
});
