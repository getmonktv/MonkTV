// @monktv/epg-xmltv/gunzip: streaming gunzip adapters (DESIGN §1.4, §2.5). fflate@0.8.3 is loaded lazily with import()
// on the first read, so a build that only uses the native path never fetches it; the root entry never references it.
// Both adapters pull: one compressed chunk is read only when the decompressed side runs dry (bounded memory).
import type { ByteChunk } from '@monktv/source-core';
import type { GunzipLike } from './types';

type Fflate = typeof import('fflate');
let fflate: Promise<Fflate> | undefined;

/** fflate streaming `Gunzip` (TV, RN, Safari < 16.4). Multi-member streams are supported by fflate. */
export function fflateGunzip(): GunzipLike {
  return (src) => {
    const q: Uint8Array[] = [];
    let g: InstanceType<Fflate['Gunzip']> | undefined;
    let srcDone = false;
    return {
      async read(): Promise<ByteChunk> {
        if (!g) {
          const { Gunzip } = await (fflate || (fflate = import('fflate')));
          g = new Gunzip((chunk) => { if (chunk.length) q.push(chunk); });
        }
        while (!q.length) {
          if (srcDone) return { done: true, value: undefined };
          const r = await src.read();
          if (r.done) { srcDone = true; g.push(new Uint8Array(0), true); }
          else if (r.value && r.value.length) g.push(r.value);
        }
        return { done: false, value: q.shift() };
      },
      cancel: (reason?: unknown) => src.cancel(reason),
    };
  };
}

interface DecompressionStreamLike {
  readonly readable: { getReader(): { read(): Promise<ByteChunk>; cancel(reason?: unknown): Promise<void> } };
  readonly writable: { getWriter(): { write(c: Uint8Array): Promise<void>; close(): Promise<void>; abort(reason?: unknown): Promise<void> } };
}
type DecompressionStreamCtor = new (format: 'gzip') => DecompressionStreamLike;

/** The host's `DecompressionStream`, when it exists and accepts 'gzip' (Chromium 80+, Safari 16.4+, Firefox 113+). */
function nativeCtor(): DecompressionStreamCtor | undefined {
  const C = (typeof DecompressionStream === 'function' ? DecompressionStream : undefined) as DecompressionStreamCtor | undefined;
  if (!C) return undefined;
  try { new C('gzip'); return C; } catch { return undefined; }
}

/** Native `DecompressionStream('gzip')`, feature-detected; undefined where it is missing (Chromium < 80, old TVs). */
export function nativeGunzip(): GunzipLike | undefined {
  const C = nativeCtor();
  if (!C) return undefined;
  return (src) => {
    const ds = new C('gzip');
    const w = ds.writable.getWriter();
    const out = ds.readable.getReader();
    let started = false;
    const pump = async (): Promise<void> => {
      try {
        for (;;) {
          const r = await src.read();
          if (r.done) { await w.close(); return; }
          if (r.value && r.value.length) await w.write(r.value);
        }
      } catch (e) {
        w.abort(e).then(undefined, () => undefined);
      }
    };
    return {
      read(): Promise<ByteChunk> {
        if (!started) { started = true; void pump(); }
        return out.read();
      },
      async cancel(reason?: unknown): Promise<void> {
        await Promise.all([src.cancel(reason).then(undefined, () => undefined), out.cancel(reason).then(undefined, () => undefined)]);
      },
    };
  };
}

/** Prefers native when present, else fflate (loaded lazily on first read). */
export function pickGunzip(): Promise<GunzipLike> {
  return Promise.resolve(nativeGunzip() ?? fflateGunzip());
}
