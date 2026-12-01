import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import type { ByteChunk, ByteReaderLike, EpgProgram } from '@monktv/source-core';
import type { ChannelNameMatch, EpgSink } from '../src/index';

export const enc = new TextEncoder();
export const corpus = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(new URL(`../../../fixtures/iptv/corpus/xmltv/${name}`, import.meta.url)));

/** Reader over fixed chunks; records whether it was cancelled. */
export function reader(chunks: readonly Uint8Array[]): ByteReaderLike & { cancelled: boolean } {
  let i = 0;
  const r = {
    cancelled: false,
    read: (): Promise<ByteChunk> => Promise.resolve(i < chunks.length ? { done: false, value: chunks[i++] } : { done: true, value: undefined }),
    cancel: (): Promise<void> => { r.cancelled = true; i = chunks.length; return Promise.resolve(); },
  };
  return r;
}

export function split(bytes: Uint8Array, every: number): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let o = 0; o < bytes.length; o += every) out.push(bytes.subarray(o, o + every));
  return out;
}

export const gz = (bytes: Uint8Array): Uint8Array => new Uint8Array(gzipSync(bytes));

export interface Collector extends EpgSink {
  chans: { id: string; names: readonly string[]; icon?: string; match?: ChannelNameMatch }[];
  rows: EpgProgram[];
  batches: number[];
}
export function collector(): Collector {
  const c: Collector = {
    chans: [], rows: [], batches: [],
    channel(id, names, icon, match) {
      const row: Collector['chans'][number] = { id, names: [...names] };
      if (icon !== undefined) row.icon = icon;
      if (match !== undefined) row.match = match;
      c.chans.push(row);
    },
    async programmes(batch) { c.batches.push(batch.length); for (const p of batch) c.rows.push(p); await Promise.resolve(); },
  };
  return c;
}
