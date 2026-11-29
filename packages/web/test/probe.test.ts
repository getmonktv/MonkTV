// sniff(): an already cancelled call opens no request.
import { afterEach, expect, it, vi } from 'vitest';
import { sniff } from '../src/probe';

const URL_A = 'http://localhost/a.ts';
afterEach(() => { vi.unstubAllGlobals(); });

it('sniff() with an already aborted signal makes no request and returns the empty result', async () => {
  const fetch = vi.fn(async () => new Response(new Uint8Array(4)));
  vi.stubGlobal('fetch', fetch);
  const ac = new AbortController();
  ac.abort();
  const result = await sniff(URL_A, { signal: ac.signal });
  expect(fetch).toHaveBeenCalledTimes(0);
  expect(result).toEqual({ status: 0, finalUrl: URL_A, signature: {} });
});

it('sniff() aborted during the request returns the same empty result', async () => {
  vi.stubGlobal('fetch', (_url: string, init: RequestInit) => new Promise((_r, reject) => {
    init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  }));
  const ac = new AbortController();
  const result = sniff(URL_A, { signal: ac.signal });
  ac.abort();
  expect(await result).toEqual({ status: 0, finalUrl: URL_A, signature: {} });
});
