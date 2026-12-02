// Every catalog request: a GET through platform.fetch, cached in memory, shared while in flight, a few at a time.
import { platform } from '@monktv/platform';

export type Get = <T>(path: string, signal: AbortSignal) => Promise<T>;
export type CatalogError = Error & { status?: number };

const TTL_MS = 30 * 60_000;
const CACHE_MAX = 100;
const TIMEOUT_MS = 20_000;
const RETRY_AFTER_MAX_MS = 15_000;

export function fail(message: string, status?: number): CatalogError {
  const e: CatalogError = new Error(message);
  e.name = 'CatalogError';
  if (status) e.status = status;
  return e;
}

// DOMException is missing on React Native.
function abortError(): Error {
  const e = new Error('Aborted');
  e.name = 'AbortError';
  return e;
}

/** `Row.cached` of a provider's row: only the store wrapper (index.ts) keeps pages. */
export const notKept = (): undefined => undefined;

/** [a1, b1, a2, b2, …] */
export function interleave<T>(a: T[], b: T[]): T[] {
  const out: T[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (i < a.length) out.push(a[i] as T);
    if (i < b.length) out.push(b[i] as T);
  }
  return out;
}

function retryAfterMs(v: string | null): number {
  const n = Number(v);
  if (v && n >= 0) return n * 1000;
  const d = v ? Date.parse(v) : NaN;
  return d >= 0 ? Math.max(0, d - Date.now()) : 1000;
}

interface Flight {
  promise: Promise<unknown>;
  ctl: AbortController;
  waiting: number;
}
interface Waiter {
  signal: AbortSignal;
  go: () => void;
  stop: (e: unknown) => void;
}

/**
 * `secret` is appended to every URL (TMDB's api_key). Errors name the provider, the path and the status only, so
 * neither the secret nor what the user typed ever reaches a message. At most `concurrency` requests run, and a 429
 * pauses everything for its Retry-After, then the request is tried once more.
 */
export function createGet(name: string, base: string, secret = '', concurrency = 6): Get {
  const cache = new Map<string, { until: number; json: unknown }>();
  const flights = new Map<string, Flight>();
  const queue: Waiter[] = [];
  let active = 0;
  let pausedUntil = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function pump(): void {
    while (queue.length && active < concurrency) {
      const w = queue[0] as Waiter;
      if (w.signal.aborted) {
        queue.shift();
        w.stop(abortError());
        continue;
      }
      const wait = pausedUntil - Date.now();
      if (wait > 0) {
        if (!timer)
          timer = setTimeout(() => {
            timer = undefined;
            pump();
          }, wait);
        return;
      }
      queue.shift();
      active++;
      w.go();
    }
  }

  async function request(path: string, ctl: AbortController): Promise<unknown> {
    // Query strings and Stremio extras ('…/top/search=<text>.json') can hold what the user typed.
    const where = `${name} ${(path.split('?')[0] as string).replace(/\/[^/]*=.*$/, '')}`;
    const url = base + path + (secret ? (path.indexOf('?') < 0 ? '?' : '&') + secret : '');
    for (let attempt = 0; ; attempt++) {
      await new Promise<void>((go, stop) => {
        queue.push({ signal: ctl.signal, go, stop });
        pump();
      });
      let timedOut = false;
      const timeout = setTimeout(() => {
        timedOut = true;
        ctl.abort();
      }, TIMEOUT_MS);
      const failed = (what: string): Error =>
        timedOut ? fail(`${where}: timeout`) : ctl.signal.aborted ? abortError() : fail(`${where}: ${what}`);
      try {
        let res: Response;
        try {
          res = await platform.fetch(url, { signal: ctl.signal });
        } catch (_e) {
          throw failed('network error');
        }
        if (!res.ok && res.body) res.body.cancel().catch(() => undefined);
        if (res.status === 429 && attempt === 0) {
          const ms = retryAfterMs(res.headers.get('retry-after'));
          if (ms <= RETRY_AFTER_MAX_MS) {
            pausedUntil = Math.max(pausedUntil, Date.now() + ms);
            continue;
          }
        }
        if (!res.ok) throw fail(`${where}: HTTP ${res.status}`, res.status);
        try {
          return await res.json();
        } catch (_e) {
          throw failed('invalid response');
        }
      } finally {
        clearTimeout(timeout);
        active--;
        pump();
      }
    }
  }

  return function get<T>(path: string, signal: AbortSignal): Promise<T> {
    if (signal.aborted) return Promise.reject(abortError());
    const hit = cache.get(path);
    if (hit && hit.until > Date.now()) return Promise.resolve(hit.json as T);
    if (hit) cache.delete(path);
    let f = flights.get(path);
    if (!f) {
      const ctl = new AbortController();
      const flight: Flight = { ctl, waiting: 0, promise: request(path, ctl) };
      const done = (): void => {
        if (flights.get(path) === flight) flights.delete(path);
      };
      flight.promise.then((json) => {
        cache.set(path, { until: Date.now() + TTL_MS, json });
        if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
        done();
      }, done);
      flights.set(path, flight);
      f = flight;
    }
    const flight = f;
    flight.waiting++;
    // Each caller can give up alone; the request is cancelled only when nobody waits for it any more.
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const finish = (ok: boolean, v: unknown): void => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        flight.waiting--;
        if (ok) resolve(v as T);
        else reject(v);
      };
      const onAbort = (): void => {
        finish(false, abortError());
        if (flight.waiting > 0) return;
        if (flights.get(path) === flight) flights.delete(path);
        flight.ctl.abort();
        pump();
      };
      signal.addEventListener('abort', onAbort);
      flight.promise.then(
        (v) => finish(true, v),
        (e) => finish(false, e),
      );
    });
  };
}
