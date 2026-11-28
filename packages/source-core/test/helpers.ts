// Test helpers: a scriptable fake transport (no network) and small byte utilities.
import type { ByteChunk, ByteReaderLike, FetchLike, ResponseLike } from '../src/index';

export const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

export interface FakeResponseInit {
  status?: number;
  url?: string;
  redirected?: boolean;
  type?: string;
  headers?: Record<string, string>;
  chunks?: Uint8Array[];
  body?: string;
}

export function readerOf(chunks: Uint8Array[]): ByteReaderLike & { cancelled: boolean } {
  let i = 0;
  const r = {
    cancelled: false,
    read(): Promise<ByteChunk> {
      if (r.cancelled || i >= chunks.length) return Promise.resolve({ done: true, value: undefined });
      return Promise.resolve({ done: false, value: chunks[i++] });
    },
    cancel(): Promise<void> { r.cancelled = true; return Promise.resolve(); },
  };
  return r;
}

export function fakeResponse(o: FakeResponseInit = {}, reqUrl = ''): ResponseLike {
  const chunks = o.chunks ?? (o.body !== undefined ? [enc(o.body)] : []);
  const h: Record<string, string> = {};
  for (const k of Object.keys(o.headers ?? {})) h[k.toLowerCase()] = (o.headers as Record<string, string>)[k] as string;
  const status = o.status ?? 200;
  const res: ResponseLike = {
    status,
    ok: status >= 200 && status < 300,
    url: o.url ?? reqUrl,
    redirected: !!o.redirected,
    type: o.type ?? 'basic',
    headers: { get: (n: string) => h[n.toLowerCase()] ?? null },
    body: { getReader: () => readerOf(chunks) },
    text: async () => new TextDecoder().decode(concat(chunks)),
    json: async () => JSON.parse(new TextDecoder().decode(concat(chunks))),
    arrayBuffer: async () => concat(chunks).buffer as ArrayBuffer,
  };
  return res;
}

export function concat(chunks: Uint8Array[]): Uint8Array {
  const n = chunks.reduce((a, c) => a + c.length, 0);
  const out = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

export interface Call { url: string; init: Parameters<FetchLike>[1]; at: number; resolve(r: FakeResponseInit): void; reject(e: unknown): void; done: boolean }

/** Every fetch is held until the test resolves it (or `auto` answers it). */
export function scriptedFetch(now: () => number, auto?: (url: string) => FakeResponseInit | undefined): FetchLike & { calls: Call[] } {
  const calls: Call[] = [];
  const f = ((url: string, init?: Parameters<FetchLike>[1]) => new Promise<ResponseLike>((resolve, reject) => {
    const call: Call = {
      url, init, at: now(), done: false,
      resolve: (r) => { call.done = true; resolve(fakeResponse(r, url)); },
      reject: (e) => { call.done = true; reject(e); },
    };
    calls.push(call);
    if (init?.signal) init.signal.addEventListener('abort', () => { if (!call.done) call.reject(new Error('aborted')); }, { once: true });
    const a = auto?.(url);
    if (a) call.resolve(a);
  })) as FetchLike & { calls: Call[] };
  f.calls = calls;
  return f;
}
