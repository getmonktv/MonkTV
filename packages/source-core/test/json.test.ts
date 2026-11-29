import { describe, expect, it } from 'vitest';
import { INGEST_LIMITS, ingestLimitsFor, JsonBoundedError, readJsonBounded } from '../src/index';
import type { ReadJsonBoundedOptions } from '../src/index';
import { enc, readerOf } from './helpers';

const loadStream = () => import('../src/json-stream');

/** Synthetic VOD list in the shape of the perf judge's bench (31k rows, ≈ 12 MB). */
function bigList(): Uint8Array {
  const rows = [];
  for (let i = 0; i < 31_000; i++) {
    rows.push({ num: i, name: `Film titolo numero ${i} (20${i % 25}) FHD àèé`, stream_type: 'movie', stream_id: 100000 + i,
      stream_icon: `https://image.example.test/t/p/w600_and_h900_bestv2/abcdefghij${i}.jpg`, rating: '7.3', rating_5based: 3.6,
      tmdb: String(5000 + i), trailer: '', added: '1700000000', is_adult: 0, category_id: String(i % 300), category_ids: [i % 300],
      container_extension: 'mkv', custom_sid: '', direct_source: '' });
  }
  return enc(JSON.stringify(rows));
}
const chunked = (u8: Uint8Array, size = 65_536): Uint8Array[] => {
  const out: Uint8Array[] = [];
  for (let o = 0; o < u8.length; o += size) out.push(u8.subarray(o, o + size));
  return out;
};
const run = async (u8: Uint8Array, o: Partial<ReadJsonBoundedOptions>, size?: number) => {
  const items: unknown[] = [];
  const res = await readJsonBounded(readerOf(chunked(u8, size)), { maxParseBytes: 1 << 30, hardMaxBytes: 2 ** 31, onItem: (v) => { items.push(v); }, loadStream, ...o });
  return { res, items };
};

describe('readJsonBounded', () => {
  it('12 MB / 31k rows: parse and stream modes give identical items (time report)', async () => {
    const u8 = bigList();
    expect(u8.length).toBeGreaterThan(11.5e6);
    let t = performance.now();
    const a = await run(u8, {});
    const parseMs = performance.now() - t;
    t = performance.now();
    const b = await run(u8, { maxParseBytes: 1_000_000 });
    const streamMs = performance.now() - t;
    t = performance.now();
    const c = await run(u8, { contentLength: u8.length, maxParseBytes: 1_000_000 });
    const clMs = performance.now() - t;
    expect(a.res).toMatchObject({ mode: 'parse', items: 31_000, bytes: u8.length, truncated: false });
    expect(b.res).toMatchObject({ mode: 'stream', items: 31_000, bytes: u8.length, truncated: false });
    expect(c.res.mode).toBe('stream');
    expect(b.items).toEqual(a.items);
    expect(c.items).toEqual(a.items);
    console.log(`[perf] readJsonBounded ${(u8.length / 1e6).toFixed(1)} MB / 31k rows: parse ${parseMs.toFixed(0)} ms, stream ${streamMs.toFixed(0)} ms (running count), stream ${clMs.toFixed(0)} ms (Content-Length)`);
  }, 60_000);

  it('truncated JSON: items before the cut are delivered and truncated=true (both modes)', async () => {
    const full = JSON.stringify([{ a: 1 }, { a: 2 }, { a: 3 }]);
    const cut = enc(full.slice(0, full.length - 6));
    const a = await run(cut, {}, 7);
    expect(a.res).toMatchObject({ mode: 'stream', truncated: true });
    expect(a.items).toEqual([{ a: 1 }, { a: 2 }]);
    const b = await run(cut, { maxParseBytes: 4 }, 3);
    expect(b.res.truncated).toBe(true);
    expect(b.items).toEqual([{ a: 1 }, { a: 2 }]);
    expect((await run(enc(''), {})).res.truncated).toBe(true);
  });

  it('a truncated body of several pieces under the parse cap: its items, bytes and truncated flag', async () => {
    const full = JSON.stringify([{ n: 'àè' }, { n: 'é€' }, { n: 'c' }]);
    const cut = enc(full.slice(0, full.length - 3));
    for (const size of [1, 5, 1000]) {
      const { res, items } = await run(cut, {}, size);
      expect(res).toEqual({ mode: 'stream', items: 2, bytes: cut.length, truncated: true });
      expect(items).toEqual([{ n: 'àè' }, { n: 'é€' }]);
    }
  });

  it('object values keep the order of Object.keys in parse mode; null and scalars have no items', async () => {
    const { res, items } = await run(enc('{"b":1,"10":2,"a":[3],"2":null,"b":4}'), {}, 6);
    expect(res).toEqual({ mode: 'parse', items: 4, bytes: 37, truncated: false });
    expect(items).toEqual([null, 2, 4, [3]]);
    for (const text of ['null', '7', '"text"']) expect((await run(enc(text), {})).res).toMatchObject({ mode: 'parse', items: 0 });
  });

  it('streaming: an onItem abort still delivers the rest of its batch; only the check before the next read rejects', async () => {
    const abortAt4 = async (chunks: Uint8Array[], maxParseBytes: number) => {
      const ac = new AbortController();
      const seen: unknown[] = [];
      const res = await readJsonBounded(readerOf(chunks), { maxParseBytes, hardMaxBytes: 1e6, loadStream, signal: ac.signal,
        onItem: (v) => { seen.push(v); if (v === 4) ac.abort(); } }).catch((e: unknown) => e);
      return { res, seen };
    };
    const open = await abortAt4([enc('[1,2,'), enc('3,4,5]')], 0);
    expect(open.seen).toEqual([1, 2, 3, 4, 5]);
    expect(open.res).toMatchObject({ kind: 'aborted' });
    // A truncated body under the parse cap has already ended: there is no next read.
    const ended = await abortAt4([enc('[1,2,3,4,5,')], 1e6);
    expect(ended.seen).toEqual([1, 2, 3, 4, 5]);
    expect(ended.res).toEqual({ mode: 'stream', items: 5, bytes: 11, truncated: true });
  });

  it('a body that fails JSON.parse is streamed in the pieces it arrived in: same abort checks, same error messages', async () => {
    const ac = new AbortController();
    const reader = readerOf([enc('[1,'), enc('2,'), enc('{"a":')]);
    const seen: unknown[] = [];
    await expect(readJsonBounded(reader, { maxParseBytes: 1e6, hardMaxBytes: 1e6, loadStream, signal: ac.signal,
      onItem: (v) => { seen.push(v); ac.abort(); } })).rejects.toMatchObject({ kind: 'aborted' });
    expect(seen).toEqual([1]);
    expect(reader.cancelled).toBe(true);
    await expect(run(enc('[1,2]x'), {}, 5)).rejects.toMatchObject({ kind: 'invalid', message: 'data after the end of the JSON value' });
  });

  it('invalid JSON rejects with kind invalid; without loadStream the stream path rejects', async () => {
    await expect(run(enc('<html>error</html>'), {})).rejects.toMatchObject({ kind: 'invalid' });
    await expect(run(enc('[1,2]x'), {})).rejects.toBeInstanceOf(JsonBoundedError);
    await expect(readJsonBounded(readerOf([enc('[1,2,3]')]), { maxParseBytes: 2, hardMaxBytes: 100, onItem: () => {} }))
      .rejects.toMatchObject({ kind: 'no-stream-parser' });
  });

  it('objects: values are the items ($.*); hard stop cancels the body', async () => {
    const o = await run(enc('{"1":{"x":1},"2":{"x":2}}'), {});
    expect(o.items).toEqual([{ x: 1 }, { x: 2 }]);
    const big = enc(JSON.stringify(Array.from({ length: 1000 }, (_, i) => ({ i }))));
    const reader = readerOf(chunked(big, 100));
    const items: unknown[] = [];
    const res = await readJsonBounded(reader, { maxParseBytes: 200, hardMaxBytes: 1000, onItem: (v) => { items.push(v); }, loadStream });
    expect(res).toMatchObject({ mode: 'stream', truncated: true, hardStop: true });
    expect(reader.cancelled).toBe(true);
    expect(items.length).toBeGreaterThan(50);
    expect(items.length).toBeLessThan(200);
  });

  it('whitespace around the value, split across chunks: only whitespace is truncated, data after the value is invalid', async () => {
    const stream = { maxParseBytes: 0, hardMaxBytes: 1e6, loadStream };
    const read = async (...chunks: string[]) => {
      const items: unknown[] = [];
      const res = await readJsonBounded(readerOf(chunks.map(enc)), { ...stream, onItem: (v) => { items.push(v); } }).catch((e: unknown) => e);
      return { res, items };
    };
    expect(await read(' \n', '\r\t', ' ')).toEqual({ res: { mode: 'stream', items: 0, bytes: 5, truncated: true }, items: [] });
    expect(await read(' \n', '\r\t[1', ',2]', ' \t', '\r\n')).toEqual({ res: { mode: 'stream', items: 2, bytes: 13, truncated: false }, items: [1, 2] });
    for (const tail of ['x', ' \n x', '\v', ']']) {
      const { res, items } = await read('[1,2]', ' \r\n\t', tail);
      expect(res).toMatchObject({ kind: 'invalid', message: 'data after the end of the JSON value' });
      expect(items).toEqual([1, 2]);
    }
  });

  it('awaits onItem (backpressure), yields every N items, honours abort', async () => {
    const u8 = enc(JSON.stringify(Array.from({ length: 50 }, (_, i) => i)));
    let yields = 0;
    const seen: number[] = [];
    await readJsonBounded(readerOf([u8]), { maxParseBytes: 10, hardMaxBytes: 1e6, loadStream, yieldEvery: 10, yieldFn: async () => { yields++; },
      onItem: async (v) => { await Promise.resolve(); seen.push(v as number); } });
    expect(seen).toHaveLength(50);
    expect(yields).toBe(5);
    const ac = new AbortController();
    const p = readJsonBounded(readerOf([u8]), { maxParseBytes: 1e6, hardMaxBytes: 1e7, signal: ac.signal, onItem: (v) => { if (v === 3) ac.abort(); } });
    await expect(p).rejects.toMatchObject({ kind: 'aborted' });
  });
});

describe('readJsonBounded closes the response when it fails', () => {
  const more = [enc('[1,2,'), enc('3,4,'), enc('5]')];
  const stream = { maxParseBytes: 0, hardMaxBytes: 1e6, onItem: () => {}, loadStream };
  const boom = new Error('boom');
  const cases: Array<[string, Uint8Array[], ReadJsonBoundedOptions, object]> = [
    ['invalid JSON', [enc('[1,2'), enc('<html>'), enc('more')], stream, { kind: 'invalid' }],
    ['a failed loadStream()', more, { ...stream, loadStream: () => Promise.reject(boom) }, boom],
    ['an onItem error', more, { ...stream, onItem: () => { throw boom; } }, boom],
    ['a rejected onItem', more, { ...stream, onItem: () => Promise.reject(boom) }, boom],
    ['an abort', more, { ...stream, signal: { aborted: true, addEventListener() {}, removeEventListener() {} } }, { kind: 'aborted' }],
    ['no stream parser', more, { maxParseBytes: 0, hardMaxBytes: 1e6, onItem: () => {} }, { kind: 'no-stream-parser' }],
  ];
  for (const [name, chunks, o, error] of cases) {
    it(`${name}: cancelled once, without waiting, and the same error is thrown`, async () => {
      for (const cancel of [() => Promise.reject(new Error('cancel failed')), () => new Promise<void>(() => {}), () => { throw new Error('cancel failed'); }]) {
        const reader = readerOf(chunks);
        let cancels = 0;
        reader.cancel = () => { cancels++; return cancel(); };
        const e = await Promise.race([readJsonBounded(reader, o).catch((x: unknown) => x), new Promise((r) => setTimeout(() => r('stuck'), 500))]);
        if (error === boom) expect(e).toBe(boom); else expect(e).toMatchObject(error);
        expect(cancels).toBe(1);
      }
    });
  }

  it('a complete read is not cancelled', async () => {
    const reader = readerOf(more);
    await readJsonBounded(reader, stream);
    expect(reader.cancelled).toBe(false);
  });
});

describe('INGEST_LIMITS (§2.8)', () => {
  it('per DeviceClass', () => {
    const MiB = 1024 * 1024;
    expect(INGEST_LIMITS['tv-low']).toMatchObject({ jsonParseMaxBytes: 24 * MiB, hardMaxBytes: 96 * MiB, maxRows: { live: 60_000, movie: 80_000, series: 20_000 }, batchRows: 1000 });
    expect(INGEST_LIMITS.tv).toMatchObject({ jsonParseMaxBytes: 48 * MiB, hardMaxBytes: 192 * MiB, maxRows: { live: 150_000, movie: 150_000, series: 40_000 } });
    expect(INGEST_LIMITS.phone).toMatchObject({ jsonParseMaxBytes: 48 * MiB, maxRows: { live: 400_000 }, maxTotalRows: 500_000 });
    expect(INGEST_LIMITS.tablet.jsonParseMaxBytes).toBe(48 * MiB);
    expect(INGEST_LIMITS.desktop).toMatchObject({ jsonParseMaxBytes: 96 * MiB, hardMaxBytes: 384 * MiB, maxTotalRows: 500_000 });
    expect(ingestLimitsFor({ id: 'android-tv', deviceClass: 'tv' })).toMatchObject({ deviceClass: 'tv', jsonParseMaxBytes: 96 * MiB, maxRows: { live: 400_000 } });
    expect(ingestLimitsFor({ id: 'tizen', deviceClass: 'tv' })).toBe(INGEST_LIMITS.tv);
    expect(ingestLimitsFor({ id: 'android-tv', deviceClass: 'tv-low' })).toBe(INGEST_LIMITS['tv-low']);
  });
});
