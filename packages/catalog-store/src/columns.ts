// Column catalog, chunking and typed views (DESIGN §2.2). Every column is one logical ArrayBuffer, stored as chunks:
// numeric columns hold ≤ 64k elements per chunk (row-aligned columns therefore ≤ 64k rows), byte blobs and JSON
// side tables ≤ 1 MiB per chunk. Chunk key: `<source>:<gen>.<rev>:<kind>:<column>:<n>`.
import type { MediaKind, SourceId } from '@monktv/source-core';
import { concat, ownBuf } from './bytes';
import type { Manifest, ManifestSection } from './types';

export type ColType = 'u8' | 'u16' | 'u32' | 'i32' | 'f64' | 'blob' | 'json' | 'w';
export type Tier = 'hot' | 'warm' | 'cold' | 'lazy';
/** 'w' = width chosen at pack time (u16 or u32), recorded in manifest widths under the column name. */
export const COLS: Readonly<Record<string, readonly [ColType, Tier]>> = {
  'name.b': ['blob', 'hot'], 'name.o': ['u32', 'hot'],
  'icon.p': ['w', 'hot'], 'icon.b': ['blob', 'hot'], 'icon.o': ['u32', 'hot'], 'pfx': ['json', 'hot'],
  'flags': ['u8', 'hot'], 'ext': ['u8', 'hot'], 'num': ['u32', 'hot'],
  'cat.j': ['json', 'hot'], 'cat.o': ['u32', 'hot'], 'cat.m': ['u32', 'hot'],
  'ord.added': ['u32', 'hot'], 'ord.rating': ['u32', 'hot'], 'ord.name': ['u32', 'hot'],
  'reps.o': ['u32', 'hot'], 'reps.m': ['u32', 'hot'],
  'year': ['u16', 'warm'], 'rating10': ['u8', 'warm'], 'tmdb': ['u32', 'warm'], 'added': ['u32', 'warm'],
  'archiveDays': ['u8', 'warm'], 'epgIdx': ['w', 'warm'], 'epg.j': ['json', 'warm'], 'group': ['u32', 'warm'],
  'rid.i': ['i32', 'cold'], 'rid.f': ['f64', 'cold'], 'rid.b': ['blob', 'cold'], 'rid.o': ['u32', 'cold'], 'rid.k': ['u8', 'cold'],
  'hash': ['u32', 'lazy'],
  'loc.k': ['u8', 'lazy'], 'loc.t': ['w', 'lazy'], 'loc.i': ['f64', 'lazy'], 'loc.x': ['u8', 'lazy'],
  'loc.b': ['blob', 'lazy'], 'loc.o': ['u32', 'lazy'], 'xtr.j': ['json', 'lazy'],
  'ep.idx': ['json', 'lazy'], 'ep.d': ['json', 'lazy'],
};
export const DERIVED_COLS = ['group', 'reps.o', 'reps.m', 'ord.name'] as const;
export const CHUNK_ELEMS = 65536;
export const CHUNK_BYTES = 1 << 20;

export type ColValue = Uint8Array | Uint16Array | Uint32Array | Int32Array | Float64Array | ArrayBuffer;

export function colType(name: string, widths: ManifestSection['widths']): Exclude<ColType, 'w'> {
  const c = COLS[name];
  if (!c) throw new Error(`unknown column ${name}`);
  if (c[0] !== 'w') return c[0];
  return widths[name] === 'u32' ? 'u32' : 'u16';
}
export function tierOf(name: string): Tier { return COLS[name]?.[1] ?? 'lazy'; }

const BPE: Record<string, number> = { u8: 1, u16: 2, u32: 4, i32: 4, f64: 8, blob: 1, json: 1 };

/** Splits a column buffer into chunk buffers (each an own ArrayBuffer). `ep.d` is pre-chunked by the writer. */
export function splitColumn(type: Exclude<ColType, 'w'>, buf: ArrayBuffer): ArrayBuffer[] {
  const step = type === 'blob' || type === 'json' ? CHUNK_BYTES : CHUNK_ELEMS * BPE[type]!;
  if (buf.byteLength <= step) return [buf];
  const out: ArrayBuffer[] = [];
  for (let o = 0; o < buf.byteLength; o += step) out.push(buf.slice(o, Math.min(buf.byteLength, o + step)));
  return out;
}

function chunkKey(source: SourceId, gen: number, rev: number, kind: MediaKind, col: string, n: number): string {
  return `${source}:${gen}.${rev}:${kind}:${col}:${n}`;
}

/** Adds the chunks of one column of generation `m` to `out` and records their keys in `sec`. */
export function putChunks(out: Map<string, ArrayBuffer>, m: Manifest, kind: MediaKind, sec: ManifestSection, name: string,
  parts: readonly ArrayBuffer[]): void {
  sec.chunks[name] = parts.map((part, n) => {
    const key = chunkKey(m.source, m.gen, m.rev, kind, name, n);
    out.set(key, part);
    return key;
  });
}

export function view(type: Exclude<ColType, 'w'>, buf: ArrayBuffer): ColValue {
  switch (type) {
    case 'u8': case 'blob': return new Uint8Array(buf);
    case 'u16': return new Uint16Array(buf);
    case 'u32': return new Uint32Array(buf);
    case 'i32': return new Int32Array(buf);
    case 'f64': return new Float64Array(buf);
    default: return buf;
  }
}

export function toBuf(v: ColValue): ArrayBuffer {
  return v instanceof ArrayBuffer ? v : ownBuf(v);
}

/** Loads columns of one section. Missing columns are skipped; `ep.d` is never concatenated (loaded per chunk). */
export type ChunkReader = (keys: readonly string[]) => Promise<(ArrayBuffer | undefined)[]>;
export async function loadColumns(read: ChunkReader, sec: ManifestSection, names: readonly string[]): Promise<Map<string, ColValue>> {
  const want = names.filter((n) => n !== 'ep.d' && sec.chunks[n]);
  const keys: string[] = [];
  for (const n of want) keys.push(...sec.chunks[n]!);
  const bufs = keys.length ? await read(keys) : [];
  const out = new Map<string, ColValue>();
  let k = 0;
  for (const n of want) {
    const parts: ArrayBuffer[] = [];
    for (let i = 0; i < sec.chunks[n]!.length; i++) {
      const b = bufs[k++];
      if (!b) throw new Error(`missing chunk ${sec.chunks[n]![i]}`);
      parts.push(b);
    }
    out.set(n, view(colType(n, sec.widths), concat(parts)));
  }
  return out;
}

/** Loads the columns of `sec` that `cols` does not have yet. Module-level on purpose: a closure created inside commit or
 *  derive would keep the writer, its chunks and the previous generation alive. */
export const columnLoader = (read: ChunkReader, sec: ManifestSection, cols: Map<string, ColValue>) =>
  (names: readonly string[]): Promise<Map<string, ColValue>> => loadColumns(read, sec, names.filter((n) => !cols.has(n)));

export function colsOfTier(sec: ManifestSection, tiers: readonly Tier[]): string[] {
  return Object.keys(sec.chunks).filter((n) => tiers.indexOf(tierOf(n)) >= 0);
}
