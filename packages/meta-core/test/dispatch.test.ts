import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHttpRouter } from '@monktv/source-core';
import type { FetchLike, ResponseLike, RouterPolicy } from '@monktv/source-core';
import { createPriorityDispatcher } from '../src/index';
import type { DispatchLane } from '../src/index';

interface Deferred<T> { p: Promise<T>; resolve(v: T): void; reject(e: unknown): void }
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void, reject!: (e: unknown) => void;
  const p = new Promise<T>((a, b) => { resolve = a; reject = b; });
  return { p, resolve, reject };
}
const res = (status: number, h: Record<string, string> = {}) => ({ status, headers: (n: string) => h[n.toLowerCase()] ?? null });
const flush = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_700_000_000_000); });
afterEach(() => { vi.useRealTimers(); });

describe('createPriorityDispatcher lanes', () => {
  it('runs immediate 2 / deferred 1 / background 1 independently', async () => {
    const d = createPriorityDispatcher({ lanes: { immediate: 2, deferred: 1, background: 1 } });
    const started: string[] = [];
    const gates: Deferred<number>[] = [];
    const add = (lane: DispatchLane, tag: string) => d.run(lane, () => { started.push(tag); const g = deferred<number>(); gates.push(g); return g.p; });
    const all = [add('background', 'b1'), add('background', 'b2'), add('immediate', 'i1'), add('immediate', 'i2'), add('immediate', 'i3'), add('deferred', 'd1'), add('deferred', 'd2')];
    await flush();
    expect(started.sort()).toEqual(['b1', 'd1', 'i1', 'i2']);
    expect(d.inFlight()).toBe(4);
    expect(d.inFlight('immediate')).toBe(2);
    // A busy background lane never takes an immediate slot, and spare slots are not lent.
    gates[0]!.resolve(1); // b1 done → b2 starts, not i3
    await flush();
    expect(started).toContain('b2');
    expect(started).not.toContain('i3');
    gates[1]!.resolve(1); // i1 done → i3
    await flush();
    expect(started).toContain('i3');
    for (const g of gates) g.resolve(1);
    await flush();
    for (const g of gates) g.resolve(1);
    await Promise.all(all);
    expect(d.inFlight()).toBe(0);
  });

  it('honours a global ceiling (Cinemeta: 2)', async () => {
    const d = createPriorityDispatcher({ lanes: { immediate: 2, deferred: 1, background: 1 }, max: 2 });
    let running = 0, peak = 0;
    const gates: Deferred<void>[] = [];
    const task = () => { running++; peak = Math.max(peak, running); const g = deferred<void>(); gates.push(g); return g.p.then(() => { running--; }); };
    const all = [d.run('immediate', task), d.run('deferred', task), d.run('background', task), d.run('immediate', task)];
    await flush();
    expect(running).toBe(2);
    while (gates.length) { gates.shift()!.resolve(); await flush(); }
    await Promise.all(all);
    expect(peak).toBe(2);
  });

  it('a queued task leaves on abort; errors propagate', async () => {
    const d = createPriorityDispatcher({ lanes: { immediate: 1, deferred: 1, background: 1 } });
    const g = deferred<number>();
    const first = d.run('immediate', () => g.p);
    const listeners: (() => void)[] = [];
    const sig = { aborted: false, addEventListener: (_t: 'abort', l: () => void) => { listeners.push(l); }, removeEventListener: () => undefined };
    const ran = vi.fn(() => Promise.resolve(2));
    const second = d.run('immediate', ran, { signal: sig });
    sig.aborted = true; listeners.forEach((l) => l());
    await expect(second).rejects.toThrow(/aborted/);
    g.resolve(1);
    await expect(first).resolves.toBe(1);
    expect(ran).not.toHaveBeenCalled();
    await expect(d.run('deferred', () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
  });
});

describe('createPriorityDispatcher 429', () => {
  it('pauses every lane for Retry-After and retries the rate-limited task once', async () => {
    const d = createPriorityDispatcher({ lanes: { immediate: 2, deferred: 1, background: 1 } });
    let calls = 0;
    const limited = d.run('immediate', async () => (++calls === 1 ? res(429, { 'retry-after': '5' }) : res(200)));
    await flush();
    expect(calls).toBe(1);
    expect(d.pausedUntil).toBe(Date.now() + 5000);
    const other = vi.fn(async () => res(200));
    const p2 = d.run('background', other);
    await flush();
    expect(other).not.toHaveBeenCalled(); // paused for everyone
    await vi.advanceTimersByTimeAsync(4999);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect((await limited).status).toBe(200);
    expect(calls).toBe(2);
    await p2;
    expect(other).toHaveBeenCalledTimes(1);
  });

  it('gives up after `retries` and returns the 429 result', async () => {
    const d = createPriorityDispatcher({ lanes: { immediate: 2, deferred: 1, background: 1 }, retries: 1 });
    let calls = 0;
    const p = d.run('immediate', async () => { calls++; return res(429, { 'retry-after': '2' }); });
    await vi.advanceTimersByTimeAsync(2000);
    const r = await p;
    expect(r.status).toBe(429);
    expect(calls).toBe(2);
  });

  it('parses HTTP-date Retry-After, clamps it, and does not wait beyond maxWaitMs', async () => {
    const d = createPriorityDispatcher({ lanes: { immediate: 1, deferred: 1, background: 1 }, retryAfterClampMs: [1000, 30_000], maxWaitMs: 20_000 });
    let calls = 0;
    const date = new Date(Date.now() + 3000).toUTCString();
    const p = d.run('immediate', async () => (++calls === 1 ? res(429, { 'retry-after': date }) : res(200)));
    await vi.advanceTimersByTimeAsync(3000);
    expect((await p).status).toBe(200);
    // 120 s clamps to 30 s, which is more than maxWaitMs: returned at once, no retry.
    let c2 = 0;
    const q = await d.run('immediate', async () => { c2++; return res(429, { 'retry-after': '120' }); });
    expect(q.status).toBe(429);
    expect(c2).toBe(1);
  });

  it('a host cooldown error from the HttpRouter is waited out like a 429', async () => {
    const d = createPriorityDispatcher({ lanes: { immediate: 1, deferred: 1, background: 1 } });
    let calls = 0;
    const p = d.run('deferred', async () => {
      if (++calls === 1) throw Object.assign(new Error('cooling'), { name: 'HttpError', kind: 'cooldown', retryAt: Date.now() + 4000 });
      return res(200);
    });
    await vi.advanceTimersByTimeAsync(3999);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect((await p).status).toBe(200);
  });

  it('a missing Retry-After uses the default pause', async () => {
    const d = createPriorityDispatcher({ lanes: { immediate: 1, deferred: 1, background: 1 }, retryAfterDefaultMs: 7000 });
    let calls = 0;
    const p = d.run('immediate', async () => (++calls === 1 ? res(429) : res(200)));
    await vi.advanceTimersByTimeAsync(6999);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect((await p).status).toBe(200);
  });
});

// The router blocks the host after a 429, so it decides the wait: a shorter one of the dispatcher would end in a retry
// that the router refuses.
describe('createPriorityDispatcher behind the HttpRouter', () => {
  const URL_A = 'https://meta.example.test/a';
  /** First answer 429 with this Retry-After, then 200. `at`: when each request reached the server, in ms. */
  function run(retryAfter: string | undefined, policy: Partial<RouterPolicy> = {}) {
    const t0 = Date.now();
    const at: number[] = [];
    const fetch: FetchLike = (url) => {
      at.push(Date.now() - t0);
      const status = at.length === 1 ? 429 : 200;
      const r: ResponseLike = {
        status, ok: status === 200, url, redirected: false, type: 'basic',
        headers: { get: (n) => (n.toLowerCase() === 'retry-after' ? retryAfter ?? null : null) }, body: null,
        text: async () => '{}', json: async () => ({}), arrayBuffer: async () => new TextEncoder().encode('{}').buffer as ArrayBuffer,
      };
      return Promise.resolve(r);
    };
    const http = createHttpRouter({ fetch, canSetForbiddenHeaders: false, corsApplies: true }, { policy });
    const d = createPriorityDispatcher({ lanes: { immediate: 2, deferred: 1, background: 1 } });
    return { at, d, result: d.run('immediate', () => http.for(URL_A).get(URL_A, { lane: 'foreground' })) };
  }

  it.each([['5', 30_000], [undefined, 60_000], ['45', 45_000], ['0', 30_000]])('default router, Retry-After %s: one retry, at %i ms, reaches the server', async (ra, ms) => {
    const { at, d, result } = run(ra);
    await vi.advanceTimersByTimeAsync(ms - 1);
    expect(at).toEqual([0]);
    expect(d.pausedUntil).toBe(Date.now() + 1);
    await vi.advanceTimersByTimeAsync(1);
    expect((await result).status).toBe(200);
    expect(at).toEqual([0, ms]);
  });

  it('a block longer than maxWaitMs: the 429 comes back at once, no retry', async () => {
    const { at, d, result } = run('120');
    expect(await Promise.race([result.then((r) => r.status), flush().then(flush).then(flush).then(flush).then(() => 'pending')])).toBe(429);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(at).toEqual([0]);
    expect(d.pausedUntil).toBe(0);
  });

  it('a router with other limits: its wait is used', async () => {
    const { at, result } = run('2', { retryAfterClampMs: [0, 900_000] });
    await vi.advanceTimersByTimeAsync(2000);
    expect((await result).status).toBe(200);
    expect(at).toEqual([0, 2000]);
  });
});
