// @tuo/catalog-store/memory: in-memory Backend (tests, the no-IDB fallback) with fault injection hooks.
import type { SourceId } from '@tuo/source-core';
import type { Backend, Manifest } from './types';

export type FaultOp = 'putGeneration' | 'getChunks' | 'kvSet' | 'deleteOrphans' | 'manifests';
export interface MemoryBackend extends Backend {
  readonly chunks: Map<string, ArrayBuffer>;
  readonly manifestMap: Map<SourceId, Manifest>;
  readonly kvMap: Map<string, unknown>;
  readonly secretMap: Map<string, string>;
  /** Counters per operation (e.g. putGeneration commits). */
  readonly stats: Record<FaultOp | 'deleteSource', number>;
  /** The next `times` calls of `op` reject with `err` (a function builds a fresh error per call). */
  inject(op: FaultOp, err: Error | (() => Error), times?: number): void;
  /** Writes a chunk no manifest references (simulates a crash mid-commit of a non-atomic backend). */
  plantOrphan(key: string, buf: ArrayBuffer): void;
  /** Writes a manifest as is (tests: stale formats). */
  plantManifest(m: Manifest): void;
}

export function manifestChunkKeys(m: Manifest): string[] {
  const out: string[] = [];
  for (const s of Object.values(m.sections)) if (s) for (const keys of Object.values(s.chunks)) out.push(...keys);
  return out;
}

export function createMemoryBackend(): MemoryBackend {
  const chunks = new Map<string, ArrayBuffer>();
  const manifestMap = new Map<SourceId, Manifest>();
  const kvMap = new Map<string, unknown>();
  const secretMap = new Map<string, string>();
  const stats = { putGeneration: 0, getChunks: 0, kvSet: 0, deleteOrphans: 0, manifests: 0, deleteSource: 0 };
  const faults = new Map<FaultOp, { err: Error | (() => Error); times: number }>();
  const fault = (op: FaultOp): void => {
    stats[op]++;
    const f = faults.get(op);
    if (!f || f.times <= 0) return;
    f.times--;
    if (!f.times) faults.delete(op);
    throw typeof f.err === 'function' ? f.err() : f.err;
  };
  const copy = (m: Manifest): Manifest => JSON.parse(JSON.stringify(m)) as Manifest;
  return {
    kind: 'memory', chunks, manifestMap, kvMap, secretMap, stats,
    inject(op, err, times = 1) { faults.set(op, { err, times }); },
    plantOrphan(key, buf) { chunks.set(key, buf); },
    plantManifest(m) { manifestMap.set(m.source, m); },
    async getChunks(keys) { fault('getChunks'); return keys.map((k) => chunks.get(k)); },
    async putGeneration(source, manifest, add) {
      fault('putGeneration');
      const old = manifestMap.get(source);
      add.forEach((buf, k) => chunks.set(k, buf));
      manifestMap.set(source, copy(manifest));
      if (old) {
        const keep = new Set(manifestChunkKeys(manifest));
        for (const k of manifestChunkKeys(old)) if (!keep.has(k)) chunks.delete(k);
      }
    },
    async deleteOrphans() {
      fault('deleteOrphans');
      const keep = new Set<string>();
      manifestMap.forEach((m) => { for (const k of manifestChunkKeys(m)) keep.add(k); });
      let n = 0;
      for (const k of Array.from(chunks.keys())) if (!keep.has(k)) { chunks.delete(k); n++; }
      return n;
    },
    async manifests() { fault('manifests'); return Array.from(manifestMap.values()).map(copy); },
    async deleteSource(source) {
      stats.deleteSource++;
      manifestMap.delete(source);
      for (const k of Array.from(chunks.keys())) if (k.startsWith(`${source}:`)) chunks.delete(k);
    },
    kv: {
      async get(k) { return kvMap.get(k); },
      async set(k, v) { fault('kvSet'); kvMap.set(k, v); },
      async del(k) { kvMap.delete(k); },
    },
    secrets: {
      async get(k) { return secretMap.get(k); },
      async set(k, v) { secretMap.set(k, v); },
      async del(k) { secretMap.delete(k); },
    },
  };
}
