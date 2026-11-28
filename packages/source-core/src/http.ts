// HttpRouter (DESIGN §2.4): one HttpClient per host with a foreground and a background lane (maxInFlight 1 each,
// 250 ms spacing between starts), auth cooldown and Retry-After clamp (ARVIO IptvGuideRequestBudget.kt:11-52),
// optional per-account AccountMeter for the combined streams + API ceiling. Simple GETs only: no Content-Type and,
// where CORS applies, no headers at all, so no preflight. Timeouts use AbortController + setTimeout.
import { concatBytes, decodeUtf8, hostClearTimeout, hostSetTimeout, newAbortController } from './env';
import type { ClearTimeoutLike, SetTimeoutLike } from './env';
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

export interface RouterPolicy { perLane: number; minSpacingMs: number; cooldownAuthMs: number; retryAfterClampMs: readonly [number, number]; retryAfterDefaultMs: number }
export const DEFAULT_POLICY: RouterPolicy = { perLane: 1, minSpacingMs: 250, cooldownAuthMs: 300_000, retryAfterClampMs: [30_000, 900_000], retryAfterDefaultMs: 60_000 };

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
interface Lane { busy: boolean; queue: Task[]; nextStart: number; timer: unknown; pausePoll: boolean; inFlight: number }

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
  const clients = new Map<string, HttpClient & { pump(l: ApiLane, wake?: boolean): void }>();

  function createClient(hostKey: string): HttpClient & { pump(l: ApiLane, wake?: boolean): void } {
    const lanes: Record<ApiLane, Lane> = {
      foreground: { busy: false, queue: [], nextStart: 0, timer: undefined, pausePoll: false, inFlight: 0 },
      background: { busy: false, queue: [], nextStart: 0, timer: undefined, pausePoll: false, inFlight: 0 },
    };
    let blockedUntil = 0;

    function cooldownError(): HttpError {
      return new HttpError('cooldown', `host cooling down until ${new Date(blockedUntil).toISOString()}`, { retryAt: blockedUntil });
    }
    function block(ms: number): void { blockedUntil = Math.max(blockedUntil, now() + ms); }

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
        if (task.done) { releaseSlot(); L.busy = false; pump(name); return; }
        L.nextStart = now() + policy.minSpacingMs;
        L.inFlight++;
        let released = false;
        const release = (): void => {
          if (released) return;
          released = true;
          L.inFlight--;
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
      const onAbort = (): void => { callerAborted = true; if (ac) ac.abort(); };
      if (o.signal) o.signal.addEventListener('abort', onAbort, { once: true });
      const detachSignal = (): void => { if (o.signal) o.signal.removeEventListener('abort', onAbort); };
      const timeoutMs = o.timeoutMs ?? opts.timeoutMs ?? 30_000;
      let timer: unknown = setT(() => { timedOut = true; if (ac) ac.abort(); }, timeoutMs);
      const clearTimer = (): void => { if (timer !== undefined) { clearT(timer); timer = undefined; } };
      const fail = (kind: HttpErrorKind, msg: string, extra?: { status?: number }): HttpError => new HttpError(kind, msg, extra);
      const abortKind = (): HttpError | undefined =>
        callerAborted ? fail('aborted', 'request aborted') : timedOut ? fail('timeout', `request timed out after ${timeoutMs} ms`) : undefined;

      const init: Parameters<Transport['fetch']>[1] = { method: 'GET', credentials: 'omit' };
      if (ac) init.signal = ac.signal;
      if (o.headers && !transport.corsApplies) {
        const h: Record<string, string> = {};
        for (const k of Object.keys(o.headers)) if (k.toLowerCase() !== 'content-type') h[k] = o.headers[k] as string;
        if (Object.keys(h).length) init.headers = h;
      }
      let res: ResponseLike;
      try {
        if (o.signal && o.signal.aborted) throw fail('aborted', 'request aborted');
        // A transport that ignores the signal must still lose the race against abort/timeout.
        res = await raceAbort(transport.fetch(url, init), () => abortKind(), ac ? ac.signal : undefined);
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
      if (status === 401 || status === 403) block(policy.cooldownAuthMs);
      else if (status === 429 || status === 503 || status === 513) block(retryAfterMs(res.headers.get('retry-after'), now(), policy));
      const cl = res.headers.get('content-length');
      const contentLength = cl !== null && /^\d+$/.test(cl.trim()) ? Number(cl) : undefined;
      const result: HttpResult = { status, finalUrl, redirected: !!res.redirected, headers: (n) => res.headers.get(n) };
      if (contentLength !== undefined) result.contentLength = contentLength;
      if (status < 200 || status >= 300) { clearTimer(); detachSignal(); cancelBody(res); return result; }
      const maxBytes = o.maxBytes ?? Infinity;
      if (contentLength !== undefined && contentLength > maxBytes) {
        clearTimer(); detachSignal(); cancelBody(res); if (ac) ac.abort();
        throw fail('too-large', `content-length ${contentLength} exceeds maxBytes ${maxBytes}`);
      }
      const as = o.as ?? 'json';
      if (as === 'bytes') {
        // The timeout covers the response head; the body is bounded by maxBytes and the caller's signal.
        clearTimer();
        result.body = countedReader(res, maxBytes, () => { detachSignal(); releaseLane(); }, () => abortKind(), ac);
        return result;
      }
      try {
        const bytes = await readAll(res, maxBytes, () => abortKind(), ac);
        const text = decodeUtf8(bytes);
        if (as === 'text') result.text = text;
        else {
          try { result.json = JSON.parse(text); } catch (_e) { throw fail('parse', 'response is not JSON', { status }); }
        }
        return result;
      } finally { clearTimer(); detachSignal(); }
    }

    const client: HttpClient & { pump(l: ApiLane, wake?: boolean): void } = {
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

  function clientFor(url: string): HttpClient & { pump(l: ApiLane, wake?: boolean): void } {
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

function raceAbort<T>(p: Promise<T>, why: () => HttpError | undefined, signal: AbortSignalLike | undefined): Promise<T> {
  if (!signal) return p;
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(why() ?? new HttpError('aborted', 'request aborted'));
    if (signal.aborted) { onAbort(); return; }
    signal.addEventListener('abort', onAbort, { once: true });
    p.then((v) => { signal.removeEventListener('abort', onAbort); resolve(v); }, (e) => { signal.removeEventListener('abort', onAbort); reject(e); });
  });
}

async function readAll(res: ResponseLike, maxBytes: number, why: () => HttpError | undefined, ac: { signal: AbortSignalLike; abort(): void } | undefined): Promise<Uint8Array> {
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new HttpError('too-large', `body exceeds maxBytes ${maxBytes}`);
    return buf;
  }
  const reader = countedReader(res, maxBytes, () => undefined, why, ac);
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const r = await reader.read();
    if (r.done) break;
    if (r.value) { chunks.push(r.value); total += r.value.length; }
  }
  return concatBytes(chunks, total);
}

/** A reader that counts bytes, enforces maxBytes, honours abort, and calls `onEnd` once (done, error or cancel). */
function countedReader(res: ResponseLike, maxBytes: number, onEnd: () => void, why: () => HttpError | undefined,
  ac: { signal: AbortSignalLike; abort(): void } | undefined): ByteReaderLike {
  let inner: ByteReaderLike | undefined;
  let fallback: Uint8Array | undefined;
  let bytesRead = 0, ended = false;
  const end = (): void => { if (!ended) { ended = true; onEnd(); } };
  // An abort while nobody reads still frees the lane.
  if (ac) ac.signal.addEventListener('abort', () => { if (!ended) { end(); if (inner) inner.cancel().then(undefined, () => undefined); } }, { once: true });
  const getInner = async (): Promise<ByteReaderLike | undefined> => {
    if (inner || fallback) return inner;
    if (res.body) inner = res.body.getReader();
    else fallback = new Uint8Array(await res.arrayBuffer());
    return inner;
  };
  return {
    get bytesRead() { return bytesRead; },
    async read(): Promise<ByteChunk> {
      if (ended) return { done: true, value: undefined };
      const err = why();
      if (err) { end(); throw err; }
      let r: ByteChunk;
      try {
        const rd = await getInner();
        if (rd) r = await raceAbort(rd.read(), why, ac ? ac.signal : undefined);
        else { const v = fallback as Uint8Array; fallback = new Uint8Array(0); r = v.length ? { done: false, value: v } : { done: true, value: undefined }; }
      } catch (e) {
        end();
        if (inner) inner.cancel().then(undefined, () => undefined);
        throw why() ?? (isHttpError(e) ? e : new HttpError('network', 'body read failed'));
      }
      if (r.done) { end(); return r; }
      bytesRead += r.value ? r.value.length : 0;
      if (bytesRead > maxBytes) {
        end();
        if (inner) inner.cancel().then(undefined, () => undefined);
        if (ac) ac.abort();
        throw new HttpError('too-large', `body exceeds maxBytes ${maxBytes}`);
      }
      return r;
    },
    async cancel(reason?: unknown): Promise<void> {
      end();
      if (inner) { try { await inner.cancel(reason); } catch (_e) { /* ignore */ } }
      if (ac) ac.abort();
    },
  };
}
