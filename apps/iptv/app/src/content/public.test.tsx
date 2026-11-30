// @vitest-environment jsdom
// The public catalogue's requests end when it becomes locked, whatever screen is open then.
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { AppServices, ContentService } from '../contracts';
import { lockNow, unlock } from '../data/access';
import { PREF } from '../screens/settings/prefs';
import { harness } from '../screens/settings/testkit';
import { usePublicAccess } from './public';

afterEach(() => { cleanup(); lockNow(); });

it('closes the session each time public content becomes locked, also when no public screen is open any more', async () => {
  const h = harness();
  const close = vi.fn();
  const content = { provider: () => 'tmdb', on: () => () => undefined, close } as unknown as ContentService;
  const services = { ...h.services, content } as AppServices;
  await h.data.user.pin.set('1234');
  unlock();
  const a = renderHook(() => usePublicAccess(services)), b = renderHook(() => usePublicAccess(services));
  expect([a.result.current.content, b.result.current.locked]).toEqual([content, false]);
  expect(close).toHaveBeenCalledTimes(0);
  act(() => { lockNow(); });
  expect(a.result.current).toEqual({ content: undefined, locked: true });
  expect(close).toHaveBeenCalledTimes(1);
  act(() => { unlock(); });
  expect(a.result.current.content).toBe(content);
  a.unmount();
  b.unmount();
  lockNow();
  expect(close).toHaveBeenCalledTimes(2);
  // Not while it stays locked, nor when it needs no PIN.
  await h.data.user.pushHistory('s|live|1');
  expect(close).toHaveBeenCalledTimes(2);
  unlock();
  await h.backend.set(PREF.publicNeedsPin, false);
  lockNow();
  expect(close).toHaveBeenCalledTimes(2);
});
