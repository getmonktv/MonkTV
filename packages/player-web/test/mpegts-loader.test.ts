// The mpegts.js customLoader (src/engines/mpegts-loader.ts): abort() closes the provider connection at once, also while
// data is flowing (the library's FetchStreamLoader waits for the next chunk on Chrome), so close-before-open holds on a
// zap (ARVIO #849). The BaseLoader / LoaderStatus / LoaderErrors below are the shapes mpegts.js 1.8 exports.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { abortingFetchLoader, type MpegtsLoaderNs } from '../src/engines/mpegts-loader';

class BaseLoader {
  _status = 0; _needStash = false;
  onContentLengthKnown: ((n: number) => void) | null = null;
  onURLRedirect: ((u: string) => void) | null = null;
  onDataArrival: ((c: ArrayBuffer, s: number, n: number) => void) | null = null;
  onError: ((t: string, i: { code: number; msg: string }) => void) | null = null;
  onComplete: ((a: number, b: number) => void) | null = null;
  constructor(public type: string) {}
  destroy() { this._status = 0; this.onDataArrival = null; this.onError = null; this.onComplete = null; }
  isWorking() { return this._status === 1 || this._status === 2; }
}
const lib = {
  BaseLoader, LoaderStatus: { kIdle: 0, kConnecting: 1, kBuffering: 2, kError: 3, kComplete: 4 },
  LoaderErrors: { EXCEPTION: 'Exception', HTTP_STATUS_CODE_INVALID: 'HttpStatusCodeInvalid', EARLY_EOF: 'EarlyEof' },
} as unknown as MpegtsLoaderNs;
const seek = { getConfig: (url: string) => ({ url, headers: { 'X-Seek': '1' } }), removeURLParameters: (u: string) => u };
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const tick = () => new Promise((r) => setTimeout(r, 5));

/** An endless live body: one chunk now, then nothing (a stalled provider) until cancelled. */
function liveFetch(log: { signal?: AbortSignal; cancelled: boolean; headers?: Headers }) {
  globalThis.fetch = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
    log.signal = init!.signal!;
    log.headers = init!.headers as Headers;
    // As a real fetch does, an abort errors the body stream (a pending read() rejects with AbortError).
    let ctl!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(c) { ctl = c; c.enqueue(new Uint8Array(188)); },
      cancel() { log.cancelled = true; },
    });
    init!.signal!.addEventListener('abort', () => { log.cancelled = true; ctl.error(new DOMException('aborted', 'AbortError')); });
    return new Response(body, { status: 200 });
  }) as typeof fetch;
}

describe('aborting mpegts.js fetch loader', () => {
  it('abort() while buffering aborts the fetch immediately (no wait for the next chunk)', async () => {
    const log: { signal?: AbortSignal; cancelled: boolean; headers?: Headers } = { cancelled: false };
    liveFetch(log);
    const L = abortingFetchLoader(lib);
    const l = new L(seek, { headers: { 'User-Agent': 'x' } }) as unknown as BaseLoader & { open(d: object, r: object): void; abort(): void };
    const chunks: number[] = [];
    l.onDataArrival = (c) => chunks.push(c.byteLength);
    l.open({ url: 'http://p.example.test/live/u/p/1.ts' }, { from: 0, to: -1 });
    await tick();
    expect(chunks).toEqual([188]);
    expect(l._status).toBe(2);                         // kBuffering: the branch mpegts.js skips on Chrome
    expect(log.headers!.get('X-Seek')).toBe('1');
    l.abort();
    expect(log.signal!.aborted).toBe(true);            // synchronous: the socket closes before the next load
    await tick();
    expect(log.cancelled).toBe(true);
    expect(l._status).toBe(4);
  });

  it('destroy() while working aborts too; HTTP errors, redirects, completion and early EOF are reported as mpegts.js does', async () => {
    const log: { signal?: AbortSignal; cancelled: boolean } = { cancelled: false };
    liveFetch(log);
    const L = abortingFetchLoader(lib);
    const a = new L(seek, {}) as unknown as BaseLoader & { open(d: object, r: object): void };
    a.open({ url: 'http://p.example.test/1.ts' }, { from: 0, to: -1 });
    await tick();
    a.destroy();
    expect(log.signal!.aborted).toBe(true);

    globalThis.fetch = vi.fn(async () => new Response('no', { status: 458, statusText: 'Max' })) as typeof fetch;
    const b = new L(seek, {}) as unknown as BaseLoader & { open(d: object, r: object): void };
    const errs: string[] = [];
    b.onError = (t, i) => errs.push(`${t}:${i.code}`);
    b.open({ url: 'http://p.example.test/2.ts' }, { from: 0, to: -1 });
    await tick();
    expect(errs).toEqual(['HttpStatusCodeInvalid:458']);

    globalThis.fetch = vi.fn(async () => {
      const r = new Response(new Uint8Array(10), { status: 200, headers: { 'Content-Length': '10' } });
      Object.defineProperty(r, 'url', { value: 'http://edge.example.test/2.ts' });
      return r;
    }) as typeof fetch;
    const c = new L(seek, {}) as unknown as BaseLoader & { open(d: object, r: object): void };
    const seen: string[] = [];
    c.onURLRedirect = (u) => seen.push(`redirect ${u}`);
    c.onContentLengthKnown = (n) => seen.push(`len ${n}`);
    c.onComplete = (x, y) => seen.push(`complete ${x}-${y}`);
    c.open({ url: 'http://p.example.test/2.ts' }, { from: 0, to: -1 });
    await tick();
    expect(seen).toEqual(['redirect http://edge.example.test/2.ts', 'len 10', 'complete 0-9']);

    globalThis.fetch = vi.fn(async () => new Response(new Uint8Array(4), { status: 200, headers: { 'Content-Length': '10' } })) as typeof fetch;
    const d = new L(seek, {}) as unknown as BaseLoader & { open(d: object, r: object): void };
    const e2: string[] = [];
    d.onError = (t) => e2.push(t);
    d.open({ url: 'http://p.example.test/3.ts' }, { from: 0, to: -1 });
    await tick();
    expect(e2).toEqual(['EarlyEof']);
  });
});
