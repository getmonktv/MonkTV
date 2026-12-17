// The sync worker's platform loads where there is no window, and shares the page's storage.
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, expect, it, vi } from 'vitest';
import { browserStorage } from '../src/dom/storage';

const g = globalThis as { indexedDB?: unknown };
afterEach(() => {
  delete g.indexedDB;
  vi.resetModules();
});

it('loads without a window and reads and writes what the page does', async () => {
  expect(typeof (globalThis as { window?: unknown }).window).toBe('undefined');
  g.indexedDB = new IDBFactory();
  const { platform, lru } = await import('../src/worker');
  expect(platform.webSecurity).toBe(true);
  expect(lru(2).size).toBe(0);
  await platform.kv.set('src:a:keys', ['live']);
  await platform.secrets.set('source:a', 'a secret');
  const page = browserStorage();
  expect(await page.kv.get('src:a:keys')).toEqual(['live']);
  expect(await page.secrets.get('source:a')).toBe('a secret');
  await page.kv.set('probe', 'x');
  expect(await platform.kv.get('probe')).toBe('x');
});
