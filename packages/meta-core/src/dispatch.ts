// Priority dispatcher for metadata requests (DESIGN §4.4, after ARVIO TmdbPriorityDispatcher): independent lanes with
// their own concurrency (a busy background lane never takes an immediate slot, spare slots are not lent out), an
// optional global ceiling, and a shared pause when the service answers 429 (or the HttpRouter reports a host cooldown).
// The router blocks the host after a 429, so its `retryAt` is the wait; Retry-After is only read from results without
// one. A rate-limited task is retried after the pause, at most `retries` times. Host timers are read at call time (no
// DOM lib), so fake timers work in tests.
import type { AbortSignalLike } from '@monktv/player-core';
import type { DispatchLane } from './types';

declare const setTimeout: (fn: () => void, ms: number) => unknown;
declare const clearTimeout: (h: unknown) => void;

export interface DispatcherOptions {
  lanes: Readonly<Record<DispatchLane, number>>;
  /** Global ceiling across lanes (Cinemeta: 2). Default: the sum of the lanes. */
  max?: number;
  /** Retries of a rate-limited task (default 1). */
  retries?: number;
  /** For 429 results without the router's `retryAt` only: the wait without a Retry-After (default 10 s) and the clamp
   *  of its value (default [1 s, 60 s]). */
  retryAfterDefaultMs?: number;
  retryAfterClampMs?: readonly [number, number];
  /** A pause longer than this is not waited for: the 429 result is returned (or the error rethrown). Default 60 s. */
  maxWaitMs?: number;
  now?: () => number;
}

export interface PriorityDispatcher {
  run<T>(lane: DispatchLane, task: () => Promise<T>, o?: { signal?: AbortSignalLike }): Promise<T>;
  /** Epoch ms until which no task starts (0 when not paused). */
  readonly pausedUntil: number;
  inFlight(lane?: DispatchLane): number;
}

interface Job { task: () => Promise<unknown>; resolve(v: unknown): void; reject(e: unknown): void; tries: number; done: boolean; lane: DispatchLane; signal?: AbortSignalLike }

/** ms to wait when `r` (a result or an error) says the service is rate limiting, else undefined. */
function rateLimitWait(r: unknown, isError: boolean, now: number, o: { def: number; clamp: readonly [number, number] }): number | undefined {
  if (!r || typeof r !== 'object') return undefined;
  const x = r as { status?: unknown; headers?: unknown; name?: unknown; kind?: unknown; retryAt?: unknown };
  if (isError) {
    // source-core HttpError 'cooldown' (duck-typed: meta-core imports only `names` from source-core at runtime).
    return x.name === 'HttpError' && x.kind === 'cooldown' && typeof x.retryAt === 'number' ? Math.max(0, x.retryAt - now) : undefined;
  }
  if (x.status !== 429) return undefined;
  if (typeof x.retryAt === 'number') return Math.max(0, x.retryAt - now);
  const h = typeof x.headers === 'function' ? (x.headers as (n: string) => string | null)('retry-after') : null;
  let ms = o.def;
  if (h) {
    const t = h.trim();
    if (/^\d+$/.test(t)) ms = Number(t) * 1000;
    else { const d = Date.parse(t); if (!isNaN(d)) ms = d - now; }
  }
  return Math.min(o.clamp[1], Math.max(o.clamp[0], ms));
}

export function createPriorityDispatcher(o: DispatcherOptions): PriorityDispatcher {
  const now = o.now || (() => Date.now());
  const caps = o.lanes;
  const max = o.max || caps.immediate + caps.deferred + caps.background;
  const retries = o.retries == null ? 1 : o.retries;
  const rl = { def: o.retryAfterDefaultMs || 10_000, clamp: o.retryAfterClampMs || [1000, 60_000] as const };
  const maxWait = o.maxWaitMs || 60_000;
  const order: readonly DispatchLane[] = ['immediate', 'deferred', 'background'];
  const queues: Record<DispatchLane, Job[]> = { immediate: [], deferred: [], background: [] };
  const busy: Record<DispatchLane, number> = { immediate: 0, deferred: 0, background: 0 };
  let total = 0, pausedUntil = 0, timer: unknown;

  function pump(): void {
    const t = now();
    if (t < pausedUntil) {
      if (timer === undefined) timer = setTimeout(() => { timer = undefined; pump(); }, pausedUntil - t);
      return;
    }
    for (const lane of order) {
      const q = queues[lane];
      while (q.length && busy[lane] < caps[lane] && total < max) {
        const job = q.shift() as Job;
        if (job.done) continue;
        start(job);
      }
    }
  }

  function finish(job: Job): void { busy[job.lane]--; total--; pump(); }

  function start(job: Job): void {
    busy[job.lane]++; total++;
    let p: Promise<unknown>;
    try { p = job.task(); } catch (e) { p = Promise.reject(e); }
    const after = (v: unknown, isError: boolean): void => {
      const wait = job.done ? undefined : rateLimitWait(v, isError, now(), rl);
      if (wait !== undefined && job.tries < retries && wait <= maxWait && !(job.signal && job.signal.aborted)) {
        job.tries++;
        pausedUntil = Math.max(pausedUntil, now() + wait);
        if (timer !== undefined && pausedUntil > now()) { clearTimeout(timer); timer = undefined; }
        queues[job.lane].unshift(job);
      } else if (!job.done) {
        job.done = true;
        if (isError) job.reject(v); else job.resolve(v);
      }
      finish(job);
    };
    p.then((v) => after(v, false), (e) => after(e, true));
  }

  return {
    run<T>(lane: DispatchLane, task: () => Promise<T>, ro: { signal?: AbortSignalLike } = {}): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        const sig = ro.signal;
        const abortErr = (): Error => Object.assign(new Error('request aborted'), { name: 'AbortError' });
        if (sig && sig.aborted) { reject(abortErr()); return; }
        const job: Job = { task, resolve: resolve as (v: unknown) => void, reject, tries: 0, done: false, lane };
        if (sig) job.signal = sig;
        if (sig) {
          sig.addEventListener('abort', () => {
            if (job.done) return;
            // Queued: leave now. In flight: the task's own signal handling settles it; we stop retrying.
            const q = queues[lane], i = q.indexOf(job);
            if (i >= 0) { q.splice(i, 1); job.done = true; reject(abortErr()); }
          }, { once: true });
        }
        queues[lane].push(job);
        pump();
      });
    },
    get pausedUntil() { return pausedUntil > now() ? pausedUntil : 0; },
    inFlight: (lane) => (lane ? busy[lane] : total),
  };
}
