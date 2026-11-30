// HttpRouter (DESIGN §2.4): one HttpClient per host with a foreground and a background lane (maxInFlight 1 each,
// 250 ms spacing between starts), auth cooldown and Retry-After clamp (ARVIO IptvGuideRequestBudget.kt:11-52),
// optional per-account AccountMeter for the combined streams + API ceiling. Simple GETs only: no Content-Type and,
// where CORS applies, no headers at all, so no preflight. Timeouts use AbortController + setTimeout.
import { concatBytes, decodeUtf8, hostClearTimeout, hostSetTimeout, newAbortController } from './env';
import type { AbortControllerLike, ClearTimeoutLike, SetTimeoutLike } from './env';
import type { AccountMeter, ApiLane } from './guard';
import { parseUrl } from './input';
import type { AbortSignalLike, ByteChunk, ByteReaderLike, HttpClient, HttpResult, HttpRouter, ResponseLike, Transport } from './types';

export type HttpErrorKind = 'cors' | 'network' | 'timeout' | 'aborted' | 'too-large' | 'parse' | 'cooldown' | 'mixed-content';

export class HttpError extends Error {
  readonly kind: HttpErrorKind;
  readonly status?: number;
  /** For 'cooldown': epoch ms when the host accepts requests again. */
  readonly retryAt?: number;
  constructor(kind: HttpErrorKind, message: string, extra: { status?: number; retryAt?: number } = {}) {
    super(message);
    this.name = 'HttpError';
    this.kind = kind;
    if (extra.status !== undefined) this.status = extra.status;
    if (extra.retryAt !== undefined) this.retryAt = extra.retryAt;
  }
}

/** Duck-typed check (works across duplicated module copies). */
export function isHttpError(e: unknown): e is HttpError {
  return !!e && typeof e === 'object' && (e as { name?: unknown }).name === 'HttpError' && typeof (e as { kind?: unknown }).kind === 'string';
}

export interface RouterPolicy {
  perLane: number; minSpacingMs: number; cooldownAuthMs: number; retryAfterClampMs: readonly [number, number]; retryAfterDefaultMs: number;
  /** Longest wait for one body read (default 30 s, 0: no limit). A body that sends nothing for this long is cancelled
   *  ('timeout'), so it frees its lane and slot. Each chunk starts it again; a body that nobody reads is never cancelled. */
  bodyIdleMs?: number;
}
export const DEFAULT_POLICY: RouterPolicy = { perLane: 1, minSpacingMs: 250, cooldownAuthMs: 300_000, retryAfterClampMs: [30_000, 900_000],
  retryAfterDefaultMs: 60_000, bodyIdleMs: 30_000 };

export interface HttpRouterOptions {
  policy?: Partial<RouterPolicy>;
  now?: () => number;
  setTimeout?: SetTimeoutLike;
  clearTimeout?: ClearTimeoutLike;
  /** The background lane waits while this returns true (playing or hidden). */
  paused?: () => boolean;
  /** How often a paused background lane re-checks `paused()` (default 500 ms). */
  pausePollMs?: number;
  /** Account meter for a host (shared with the ConnectionGuard). Omitted: lanes only. */
  meterFor?: (hostKey: string) => AccountMeter | undefined;
  /** Protocol of the page ('https:' on an https web build): an http: final URL is classified 'mixed-content'. */
  pageProtocol?: string;
  /** Default timeout per request (ms). Default 30 s. */
  timeoutMs?: number;
}

/** 'mixed-content' when an https page ends up on an http: URL (after redirects), else 'ok' (DESIGN §2.4). */
export function classifyFinalUrl(pageProtocol: string | undefined, finalUrl: string): 'mixed-content' | 'ok' {
  if (!pageProtocol || pageProtocol.replace(/:$/, '').toLowerCase() !== 'https') return 'ok';
  return /^http:/i.test(finalUrl) ? 'mixed-content' : 'ok';
}

/** Host key: scheme://host[:port], lowercased. */
export function hostKeyOf(url: string): string {
  const u = parseUrl(url);
  return u ? u.origin : url;
}

type GetOptions = NonNullable<Parameters<HttpClient['get']>[1]>;
interface Task { url: string; o: GetOptions; resolve(r: HttpResult): void; reject(e: unknown): void; done: boolean; detach?: () => void }
type Client = HttpClient & { pump(l: ApiLane, wake?: boolean): void };
interface Lane { busy: boolean; queue: Task[]; nextStart: number; timer: unknown; pausePoll: boolean }

export interface HttpRouterExt extends HttpRouter {
  /** Wakes a paused background lane immediately (call when `paused()` turns false). */
  resume(): void;
  /** Hosts with a client (for diagnostics/tests). */
  hosts(): readonly string[];
}

export function createHttpRouter(transport: Transport, opts: HttpRouterOptions = {}): HttpRouterExt {
  const policy: RouterPolicy = Object.assign({}, DEFAULT_POLICY, opts.policy);
  const now = opts.now ?? (() => Date.now());
  const setT = opts.setTimeout ?? hostSetTimeout;
  const clearT = opts.clearTimeout ?? hostClearTimeout;
  const paused = opts.paused ?? (() => false);
  const pollMs = opts.pausePollMs ?? 500;
  const clients = new Map<string, Client>();

  function createClient(hostKey: string): Client {
    const lanes: Record<ApiLane, Lane> = {
      foreground: { busy: false, queue: [], nextStart: 0, timer: undefined, pausePoll: false },
      background: { busy: false, queue: [], nextStart: 0, timer: undefined, pausePoll: false },
    };
    let blockedUntil = 0;

    function cooldownError(): HttpError {
      return new HttpError('cooldown', `host cooling down until ${new Date(blockedUntil).toISOString()}`, { retryAt: blockedUntil });
    }
    function block(ms: number): number { return (blockedUntil = Math.max(blockedUntil, now() + ms)); }

    function schedule(name: ApiLane, ms: number, pausePoll = false): void {
      const L = lanes[name];
      L.pausePoll = pausePoll;
      L.timer = setT(() => { L.timer = undefined; L.pausePoll = false; pump(name); }, ms);
    }

    function pump(name: ApiLane, wake = false): void {
      const L = lanes[name];
      if (wake && L.pausePoll && L.timer !== undefined) { clearT(L.timer); L.timer = undefined; L.pausePoll = false; }
      if (L.busy || L.timer !== undefined) return;
      // Drop tasks that were aborted while queued.
      while (L.queue.length && (L.queue[0] as Task).done) L.queue.shift();
      if (!L.queue.length) return;
      const t = now();
      if (t < blockedUntil) {
        for (const task of L.queue.splice(0)) settle(task, undefined, cooldownError());
        return;
      }
      if (name === 'background' && paused()) { schedule(name, pollMs, true); return; }
      const wait = L.nextStart - t;
      if (wait > 0) { schedule(name, wait); return; }
      const task = L.queue.shift() as Task;
      L.busy = true;
      const meter = opts.meterFor ? opts.meterFor(hostKey) : undefined;
      const start = (releaseSlot: () => void): void => {
        // A wait for the slot can outlast the checks in pump(): an abort drops the task; after a pause or a cooldown
        // that began meanwhile, it goes back to the head of its lane without the slot, and pump() checks it again.
        const held = !task.done && (now() < blockedUntil || (name === 'background' && paused()));
        if (task.done || held) {
          if (held) L.queue.unshift(task);
          releaseSlot(); L.busy = false; pump(name);
          return;
        }
        L.nextStart = now() + policy.minSpacingMs;
        let released = false;
        const release = (): void => {
          if (released) return;
          released = true;
          releaseSlot();
          L.busy = false;
          pump(name);
        };
        run(task, release).then(
          (r) => { settle(task, r); if (!r.body) release(); },
          (e) => { settle(task, undefined, e); release(); },
        );
      };
      if (!meter) { start(() => undefined); return; }
      // The meter wait stays abortable: the caller's abort drops the waiter, settles the task and frees the lane.
      meter.acquireApi(name, task.o.signal).then(start, () => {
        settle(task, undefined, new HttpError('aborted', 'request aborted'));
        L.busy = false;
        pump(name);
      });
    }

    function settle(task: Task, r?: HttpResult, e?: unknown): void {
      if (task.done) return;
      task.done = true;
      if (task.detach) task.detach();
      if (r) task.resolve(r); else task.reject(e);
    }

    async function run(task: Task, releaseLane: () => void): Promise<HttpResult> {
      const { url, o } = task;
      const ac = newAbortController();
      let timedOut = false, callerAborted = false;
      const onAbort = (): void => { callerAborted = true; ac.abort(); };
      if (o.signal) o.signal.addEventListener('abort', onAbort, { once: true });
      const detachSignal = (): void => { if (o.signal) o.signal.removeEventListener('abort', onAbort); };
      const timeoutMs = o.timeoutMs ?? opts.timeoutMs ?? 30_000;
      let timer: unknown = setT(() => { timedOut = true; ac.abort(); }, timeoutMs);
      const clearTimer = (): void => { if (timer !== undefined) { clearT(timer); timer = undefined; } };
      const fail = (kind: HttpErrorKind, msg: string, extra?: { status?: number }): HttpError => new HttpError(kind, msg, extra);
      const idleMs = policy.bodyIdleMs || 0;
      /** The limit of one body read: `onIdle` gets the error. Returns what ends the wait. */
      const waitData = (onIdle: (e: HttpError) => void): (() => void) => {
        if (!(idleMs > 0 && idleMs < Infinity)) return () => undefined;
        const h = setT(() => onIdle(fail('timeout', `no data for ${idleMs} ms`)), idleMs);
        return () => clearT(h);
      };
      const abortKind = (): HttpError | undefined =>
        callerAborted ? fail('aborted', 'request aborted') : timedOut ? fail('timeout', `request timed out after ${timeoutMs} ms`) : undefined;

      const init: NonNullable<Parameters<Transport['fetch']>[1]> = { method: 'GET', credentials: 'omit', signal: ac.signal };
      if (o.redirect) init.redirect = o.redirect;
      // A GET stays a simple request where CORS applies (no headers, no preflight). A POST has a preflight anyway.
      const h: Record<string, string> = {};
      if (o.headers && (!transport.corsApplies || o.post !== undefined)) {
        for (const k of Object.keys(o.headers)) if (k.toLowerCase() !== 'content-type') h[k] = o.headers[k] as string;
      }
      if (o.post !== undefined) { init.method = 'POST'; init.body = o.post; h['Content-Type'] = 'application/json'; }
      if (Object.keys(h).length) init.headers = h;
      let res: ResponseLike;
      try {
        if (o.signal && o.signal.aborted) throw fail('aborted', 'request aborted');
        // A transport that ignores the signal must still lose the race against abort/timeout.
        res = await raceAbort(transport.fetch(url, init), () => abortKind(), ac.signal);
      } catch (e) {
        clearTimer(); detachSignal();
        const ak = abortKind();
        if (ak) throw ak;
        if (isHttpError(e)) throw e;
        if (classifyFinalUrl(opts.pageProtocol, url) === 'mixed-content') throw fail('mixed-content', 'http: request from an https page');
        throw fail(transport.corsApplies ? 'cors' : 'network', transport.corsApplies ? 'request failed (CORS or network)' : 'network request failed');
      }
      const status = res.status;
      if (status === 0 || res.type === 'opaque' || res.type === 'opaqueredirect' || res.type === 'error') {
        clearTimer(); detachSignal();
        throw fail('cors', 'opaque response (CORS)', { status });
      }
      const finalUrl = res.url || url;
      if (classifyFinalUrl(opts.pageProtocol, finalUrl) === 'mixed-content') {
        clearTimer(); detachSignal(); cancelBody(res);
        throw fail('mixed-content', 'redirected to an http: URL from an https page');
      }
      let retryAt: number | undefined;
      // A refused sign-in (POST) is a mistyped password, not credentials to stop using: it can be tried again at once.
      if ((status === 401 || status === 403) && o.post === undefined) retryAt = block(policy.cooldownAuthMs);
      else if (status === 429 || status === 503 || status === 513) retryAt = block(retryAfterMs(res.headers.get('retry-after'), now(), policy));
      const cl = res.headers.get('content-length');
      const contentLength = cl !== null && /^\d+$/.test(cl.trim()) ? Number(cl) : undefined;
      const result: HttpResult = { status, finalUrl, redirected: !!res.redirected, headers: (n) => res.headers.get(n) };
      if (contentLength !== undefined) result.contentLength = contentLength;
      if (retryAt !== undefined) result.retryAt = retryAt;
      if (status < 200 || status >= 300) { clearTimer(); detachSignal(); cancelBody(res); return result; }
      const maxBytes = o.maxBytes ?? Infinity;
      if (contentLength !== undefined && contentLength > maxBytes) {
        clearTimer(); detachSignal(); cancelBody(res); ac.abort();
        throw fail('too-large', `content-length ${contentLength} exceeds maxBytes ${maxBytes}`);
      }
      const as = o.as ?? 'json';
      if (as === 'bytes') {
        // The timeout covers the response head; the body is bounded by maxBytes, bodyIdleMs and the caller's signal.
        clearTimer();
        result.body = countedReader(res, maxBytes, () => { detachSignal(); releaseLane(); }, () => abortKind(), ac, waitData);
        return result;
      }
      try {
        const bytes = await readAll(countedReader(res, maxBytes, () => undefined, () => abortKind(), ac, waitData));
        const text = decodeUtf8(bytes);
        if (as === 'text') result.text = text;
        else {
          try { result.json = JSON.parse(text); } catch (_e) { throw fail('parse', 'response is not JSON', { status }); }
        }
        return result;
      } finally { clearTimer(); detachSignal(); }
    }

    const client: Client = {
      pump,
      get(url, o = {}) {
        return new Promise<HttpResult>((resolve, reject) => {
          if (now() < blockedUntil) { reject(cooldownError()); return; }
          if (o.signal && o.signal.aborted) { reject(new HttpError('aborted', 'request aborted')); return; }
          const lane: ApiLane = o.lane ?? 'background';
          const task: Task = { url, o, resolve, reject, done: false };
          if (o.signal) {
            const sig = o.signal;
            const onAbort = (): void => {
              // Queued (not started): leave the queue now. Waiting for an AccountMeter slot: the meter rejects the
              // wait and pump() settles the task. In flight: run() handles it.
              const L = lanes[lane];
              const i = L.queue.indexOf(task);
              if (i >= 0) { L.queue.splice(i, 1); settle(task, undefined, new HttpError('aborted', 'request aborted')); }
            };
            sig.addEventListener('abort', onAbort, { once: true });
            task.detach = () => sig.removeEventListener('abort', onAbort);
          }
          lanes[lane].queue.push(task);
          pump(lane);
        });
      },
    };
    return client;
  }

  function clientFor(url: string): Client {
    const key = hostKeyOf(url);
    let c = clients.get(key);
    if (!c) { c = createClient(key); clients.set(key, c); }
    return c;
  }

  return {
    for: (url) => clientFor(url),
    resume: () => { clients.forEach((c) => c.pump('background', true)); },
    hosts: () => { const out: string[] = []; clients.forEach((_c, k) => out.push(k)); return out; },
  };
}

function retryAfterMs(h: string | null, nowMs: number, p: RouterPolicy): number {
  let ms = p.retryAfterDefaultMs;
  if (h) {
    const t = h.trim();
    if (/^\d+$/.test(t)) ms = Number(t) * 1000;
    else { const d = Date.parse(t); if (!isNaN(d)) ms = d - nowMs; }
  }
  const [lo, hi] = p.retryAfterClampMs;
  return Math.min(hi, Math.max(lo, ms));
}

function cancelBody(res: ResponseLike): void {
  try {
    const b = res.body;
    if (b) { const r = b.getReader(); r.cancel().then(undefined, () => undefined); }
  } catch (_e) { /* already consumed or locked */ }
}

function raceAbort<T>(p: Promise<T>, why: () => HttpError | undefined, signal: AbortSignalLike): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(why() ?? new HttpError('aborted', 'request aborted'));
    if (signal.aborted) { onAbort(); return; }
    signal.addEventListener('abort', onAbort, { once: true });
    p.then((v) => { signal.removeEventListener('abort', onAbort); resolve(v); }, (e) => { signal.removeEventListener('abort', onAbort); reject(e); });
  });
}

async function readAll(reader: ByteReaderLike): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const r = await reader.read();
    if (r.done) break;
    if (r.value) { chunks.push(r.value); total += r.value.length; }
  }
  return concatBytes(chunks, total);
}

/**
 * A reader that counts bytes, enforces maxBytes, honours abort and the idle limit (`waitData`), and calls `onEnd` once
 * (done, error or cancel). A response without a body stream is one chunk, under the same abort and limits.
 */
function countedReader(res: ResponseLike, maxBytes: number, onEnd: () => void, why: () => HttpError | undefined,
  ac: AbortControllerLike, waitData: (onIdle: (e: HttpError) => void) => () => void): ByteReaderLike {
  let inner: ByteReaderLike | undefined;
  let bytesRead = 0, ended = false, whole = false;
  let idle: HttpError | undefined;
  const reason = (): HttpError | undefined => idle ?? why();
  const end = (): void => { if (!ended) { ended = true; onEnd(); } };
  // An abort while nobody reads still frees the lane.
  ac.signal.addEventListener('abort', () => { if (!ended) { end(); if (inner) inner.cancel().then(undefined, () => undefined); } }, { once: true });
  const next = async (): Promise<ByteChunk> => {
    if (res.body) return (inner || (inner = res.body.getReader())).read();
    if (whole) return { done: true, value: undefined };
    whole = true;
    const value = new Uint8Array(await res.arrayBuffer());
    return value.length ? { done: false, value } : { done: true, value: undefined };
  };
  return {
    get bytesRead() { return bytesRead; },
    async read(): Promise<ByteChunk> {
      if (ended) return { done: true, value: undefined };
      const err = reason();
      if (err) { end(); throw err; }
      let r: ByteChunk;
      const gotData = waitData((e) => { idle = e; ac.abort(); });
      try {
        r = await raceAbort(next(), reason, ac.signal);
      } catch (e) {
        end();
        if (inner) inner.cancel().then(undefined, () => undefined);
        throw reason() ?? (isHttpError(e) ? e : new HttpError('network', 'body read failed'));
      } finally { gotData(); }
      if (r.done) { end(); return r; }
      bytesRead += r.value ? r.value.length : 0;
      if (bytesRead > maxBytes) {
        end();
        if (inner) inner.cancel().then(undefined, () => undefined);
        ac.abort();
        throw new HttpError('too-large', `body exceeds maxBytes ${maxBytes}`);
      }
      return r;
    },
    async cancel(cause?: unknown): Promise<void> {
      end();
      if (inner) { try { await inner.cancel(cause); } catch (_e) { /* ignore */ } }
      ac.abort();
    },
  };
}
