// Bounded JSON ingest (DESIGN §2.8). Below the per-DeviceClass cap the counted chunks are concatenated and
// JSON.parse'd; above it (Content-Length or running count) the buffered and the remaining chunks are fed to the
// streaming parser from `@tuo/source-core/json-stream`, which the caller injects lazily (`loadStream`), so the root
// entry never references @streamparser/json. Items are the elements of a top-level array (or values of an object).
import { concatBytes, decodeUtf8 } from './env';
import type { AbortSignalLike, BuildTarget, ByteReaderLike, DeviceClass, IngestLimits } from './types';

const MiB = 1024 * 1024;
const NATIVE_ROWS = { live: 400_000, movie: 500_000, series: 500_000 } as const;

function limits(deviceClass: DeviceClass, parseMiB: number, maxRows: IngestLimits['maxRows'], maxTotalRows?: number): IngestLimits {
  const l: { -readonly [K in keyof IngestLimits]: IngestLimits[K] } = {
    deviceClass, jsonParseMaxBytes: parseMiB * MiB, hardMaxBytes: 4 * parseMiB * MiB, maxRows, batchRows: 1000,
  };
  if (maxTotalRows !== undefined) l.maxTotalRows = maxTotalRows;
  return l;
}

/** §2.8 exactly: parse caps tv-low 24 MB, tv 48 MB, phone/tablet 48 MB, desktop 96 MB; hard stop 4×; admission caps. */
export const INGEST_LIMITS: Readonly<Record<DeviceClass, IngestLimits>> = {
  'tv-low': limits('tv-low', 24, { live: 60_000, movie: 80_000, series: 20_000 }),
  'tv': limits('tv', 48, { live: 150_000, movie: 150_000, series: 40_000 }),
  'phone': limits('phone', 48, NATIVE_ROWS, 500_000),
  'tablet': limits('tablet', 48, NATIVE_ROWS, 500_000),
  'desktop': limits('desktop', 96, NATIVE_ROWS, 500_000),
};

/** Limits for a build: native TV builds (android-tv, tvos) above tv-low get the desktop/native-TV parse cap and caps. */
export function ingestLimitsFor(target: Pick<BuildTarget, 'id' | 'deviceClass'>): IngestLimits {
  if ((target.id === 'android-tv' || target.id === 'tvos') && target.deviceClass === 'tv') {
    return Object.assign({}, INGEST_LIMITS.desktop, { deviceClass: 'tv' as const });
  }
  return INGEST_LIMITS[target.deviceClass];
}

/** The shape of `@tuo/source-core/json-stream` that readJsonBounded needs. */
export interface JsonStreamModule {
  createJsonItemStream(onItem: (value: unknown) => void): { write(chunk: Uint8Array): void; end(): { truncated: boolean } };
}

export interface ReadJsonBoundedOptions {
  /** Content-Length of the response, when known. */
  contentLength?: number;
  /** Bodies up to this many bytes are JSON.parse'd (IngestLimits.jsonParseMaxBytes). */
  maxParseBytes: number;
  /** Reading stops (and the body is cancelled) beyond this many bytes (IngestLimits.hardMaxBytes). */
  hardMaxBytes: number;
  /** Called per item; a returned promise is awaited (backpressure). */
  onItem(value: unknown): void | Promise<void>;
  /** Loads the streaming parser, e.g. `() => import('@tuo/source-core/json-stream')`. Needed only above the cap
   *  or to salvage a truncated body; when absent such bodies reject with JsonBoundedError('no-stream-parser'). */
  loadStream?: () => Promise<JsonStreamModule>;
  signal?: AbortSignalLike;
  /** Yield to `yieldFn` after this many items (default 2000). */
  yieldEvery?: number;
  /** E.g. an 8 ms slice scheduler on a UI thread. Omitted: no yielding. */
  yieldFn?: () => Promise<void>;
  /** Streaming mode feeds the parser in slices of this size (default 64 KiB). */
  sliceBytes?: number;
}

export interface ReadJsonBoundedResult {
  mode: 'parse' | 'stream';
  /** Number of items delivered to onItem. */
  items: number;
  bytes: number;
  /** The input stopped inside the top-level value (parse error at EOF), or the hard stop was reached. */
  truncated: boolean;
  /** True when hardMaxBytes stopped the read. */
  hardStop?: boolean;
}

export type JsonBoundedErrorKind = 'invalid' | 'aborted' | 'no-stream-parser';
export class JsonBoundedError extends Error {
  readonly kind: JsonBoundedErrorKind;
  constructor(kind: JsonBoundedErrorKind, message: string) { super(message); this.name = 'JsonBoundedError'; this.kind = kind; }
}

/** On any error the body is cancelled (not waited for), so the router frees its lane and API slot at once. */
export async function readJsonBounded(body: ByteReaderLike, o: ReadJsonBoundedOptions): Promise<ReadJsonBoundedResult> {
  try {
    return await readItems(body, o);
  } catch (e) {
    try { body.cancel().then(undefined, () => undefined); } catch (_e) { /* ignore */ }
    throw e;
  }
}

async function readItems(body: ByteReaderLike, o: ReadJsonBoundedOptions): Promise<ReadJsonBoundedResult> {
  const yieldEvery = o.yieldEvery ?? 2000;
  const slice = o.sliceBytes ?? 65_536;
  let items = 0, sinceYield = 0, bytes = 0;
  const checkAbort = (): void => { if (o.signal && o.signal.aborted) throw new JsonBoundedError('aborted', 'aborted'); };
  const deliver = async (list: readonly unknown[], check: boolean): Promise<void> => {
    for (const v of list) {
      if (check) checkAbort();
      const r = o.onItem(v);
      if (r && typeof (r as Promise<void>).then === 'function') await r;
      items++;
      if (o.yieldFn && ++sinceYield >= yieldEvery) { sinceYield = 0; await o.yieldFn(); checkAbort(); }
    }
  };

  const chunks: Uint8Array[] = [];
  let streaming = o.contentLength !== undefined && o.contentLength > o.maxParseBytes;
  let done = false;
  // Phase 1: buffer while under the parse cap.
  while (!streaming) {
    checkAbort();
    const r = await body.read();
    if (r.done) { done = true; break; }
    if (!r.value || !r.value.length) continue;
    chunks.push(r.value);
    bytes += r.value.length;
    if (bytes > o.maxParseBytes) streaming = true;
  }
  if (!streaming) {
    // Only the joined copy of the body is kept while it is parsed.
    chunks.splice(0, chunks.length, concatBytes(chunks, bytes));
    let value: unknown;
    let ok = true;
    try { value = JSON.parse(decodeUtf8(chunks[0] as Uint8Array)); } catch (_e) { ok = false; }
    if (ok) {
      chunks.length = 0;
      await deliver(Array.isArray(value) ? value : value && typeof value === 'object' ? Object.values(value) : [], true);
      return { mode: 'parse', items, bytes, truncated: false };
    }
    // Not valid as a whole: let the streaming parser salvage the items before the break and tell truncation
    // (EOF inside the value) from invalid input.
  }

  if (!o.loadStream) throw new JsonBoundedError('no-stream-parser', 'body needs the streaming parser but no loadStream was given');
  const mod = await o.loadStream();
  const pending: unknown[] = [];
  const stream = mod.createJsonItemStream((v) => { pending.push(v); });
  const feed = async (u8: Uint8Array): Promise<void> => {
    for (let off = 0; off < u8.length; off += slice) {
      checkAbort();
      try { stream.write(off === 0 && u8.length <= slice ? u8 : u8.subarray(off, off + slice)); } catch (e) {
        // Items parsed before the error are still delivered by the caller's partial logic.
        await flush();
        throw new JsonBoundedError('invalid', e instanceof Error ? e.message : String(e));
      }
      await flush();
    }
  };
  const flush = async (): Promise<void> => {
    if (pending.length) await deliver(pending.splice(0), false);
  };
  for (const c of chunks) await feed(c);
  chunks.length = 0;
  let hardStop = false;
  while (!done) {
    checkAbort();
    const r = await body.read();
    if (r.done) break;
    if (!r.value || !r.value.length) continue;
    bytes += r.value.length;
    if (bytes > o.hardMaxBytes) {
      hardStop = true;
      try { await body.cancel(); } catch (_e) { /* ignore */ }
      break;
    }
    await feed(r.value);
  }
  const { truncated } = stream.end();
  await flush();
  const out: ReadJsonBoundedResult = { mode: 'stream', items, bytes, truncated: truncated || hardStop };
  if (hardStop) out.hardStop = true;
  return out;
}
