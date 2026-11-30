// The stream lock of the tabs (streamLock.ts) on a lock manager that frees a lock late, as browsers do. Two whole tabs are
// in data/playback.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStreamLock, LOCK_WAIT_MS } from './streamLock';
import { createStreamLock as nativeLock } from './streamLock.native';
import { fakeLocks } from './streamLock.testkit';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const tab = (m: ReturnType<typeof fakeLocks>) => createStreamLock(m as never)!;
/** What a request was answered: undefined = not yet, else whether it got the lock. */
const ask = (lock: ReturnType<typeof tab>) => {
  const a: { got?: boolean; release(): void } = { release: () => undefined };
  void lock().then((r) => { a.got = !!r; if (r) a.release = r; });
  return a;
};
const go = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe('the stream lock', () => {
  it.each([0, 5, 200])('freed %d ms after its release: our own next request waits for that and gets it, and another tab that only waits LOCK_WAIT_MS is refused', async (freeMs) => {
    const m = fakeLocks(freeMs), mine = tab(m), other = tab(m);
    const a = ask(mine);
    await go(1);
    expect(a.got).toBe(true);
    const b = ask(other);
    await go(LOCK_WAIT_MS - 1);
    expect(b.got).toBeUndefined();
    await go(2);
    expect([a.got, b.got, m.grants]).toEqual([true, false, 1]);
    a.release();
    const c = ask(mine);
    await go(freeMs + 1);
    expect([c.got, m.grants]).toEqual([true, 2]);
    c.release();
    await go(freeMs + 1);
    expect(m.held).toBe(false);
    const d = ask(other);
    await go(1);
    expect(d.got).toBe(true);
  });

  it('requests that pile up are answered in order, each after the release before it', async () => {
    const m = fakeLocks(20), mine = tab(m);
    const asked = [1, 2, 3].map(() => ask(mine));
    for (const [k, a] of asked.entries()) {
      await go(25);
      expect(asked.map((x) => x.got)).toEqual(asked.map((_, i) => (i <= k ? true : undefined)));
      a.release();
      a.release();                                      // twice is once
    }
    await go(25);
    expect([m.held, m.grants]).toEqual([false, 3]);
  });

  it('a lock freed by another tab is taken at once, not after the limit', async () => {
    const m = fakeLocks(5), mine = tab(m), other = tab(m);
    const a = ask(other);
    await go(1);
    const b = ask(mine);
    await go(300);
    expect(b.got).toBeUndefined();
    a.release();
    await go(6);
    expect(b.got).toBe(true);
    await go(2 * LOCK_WAIT_MS);                         // a granted lock is never taken away by the limit
    expect(m.held).toBe(true);
  });

  it('a refusal holds nothing: the next request asks again', async () => {
    const m = fakeLocks(0), mine = tab(m), other = tab(m);
    const a = ask(other), b = ask(mine);
    await go(LOCK_WAIT_MS + 1);
    expect([a.got, b.got]).toEqual([true, false]);
    a.release();
    await go(1);
    const c = ask(mine);
    await go(1);
    expect(c.got).toBe(true);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['rejects', () => Promise.reject(new Error('SecurityError'))], ['throws', () => { throw new Error('SecurityError'); }],
  ])('a browser that %s locks plays as if they were missing, every time', async (_n, request) => {
    const lock = createStreamLock({ request } as never)!;
    for (let k = 0; k < 2; k++) { const a = ask(lock); await go(0); expect(a.got).toBe(true); a.release(); }
  });

  it('is undefined where Web Locks are missing (a page over plain http), and on Android', () => {
    vi.stubGlobal('navigator', {});
    expect(createStreamLock()).toBeUndefined();
    vi.unstubAllGlobals();
    expect(nativeLock()).toBeUndefined();
  });
});
