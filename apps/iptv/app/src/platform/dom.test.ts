// @vitest-environment jsdom
// Classic scripts of the no-worker fallback: the loader, and data-worker.js loaded with it (the test answers the script tags).
import { afterEach, expect, it, vi } from 'vitest';
import { loadClassicScript } from './dom';
import { startInThreadHost } from './worker';

const g = globalThis as { MonkTVDataWorker?: unknown };
const tags = () => Array.from(document.head.querySelectorAll('script'));
const answer = (event: 'load' | 'error') => { const t = tags(); t[t.length - 1]!.dispatchEvent(new Event(event)); };
afterEach(() => { vi.unstubAllGlobals(); for (const t of tags()) t.remove(); delete g.MonkTVDataWorker; });

it('loadClassicScript adds a script tag; it resolves on load and rejects on error', async () => {
  const ok = loadClassicScript('./a.js');
  expect(tags().map((t) => t.getAttribute('src'))).toEqual(['./a.js']);
  answer('load');
  await ok;
  const bad = loadClassicScript('./b.js');
  answer('error');
  await expect(bad).rejects.toThrow('failed to load ./b.js');
  vi.stubGlobal('document', undefined);
  await expect(loadClassicScript('./c.js')).rejects.toThrow('no document');
});

it('startInThreadHost loads data-worker.js, tries again after a failed load and then uses its global', async () => {
  const failed = startInThreadHost();
  answer('error');
  await expect(failed).rejects.toThrow('failed to load ./data-worker.js');
  const empty = startInThreadHost();
  answer('load');
  await expect(empty).rejects.toThrow('data-worker.js did not define MonkTVDataWorker');
  const port = {};
  const ok = startInThreadHost();
  g.MonkTVDataWorker = { startInThread: () => port };
  answer('load');
  expect(await ok).toBe(port);
  expect(await startInThreadHost()).toBe(port);
  expect(tags().map((t) => t.getAttribute('src'))).toEqual(['./data-worker.js', './data-worker.js', './data-worker.js']);
});
