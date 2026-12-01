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

it('memory platform: in-memory stores, no keys, always visible and online', async () => {
  const { platform } = await import('../src/memory');
  await platform.kv.set('a', { x: 1 });
  expect(await platform.kv.get('a')).toEqual({ x: 1 });
  await platform.secrets.set('s', 'v');
  expect(await platform.secrets.get('s')).toBe('v');
  expect(platform.online).toBe(true);
  expect(platform.onKey(() => true)).toBeTypeOf('function');
});
