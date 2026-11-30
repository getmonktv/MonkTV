// ./sqlite over node:sqlite (expo-sqlite-shim.ts): what the contract suite does not cover.
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { afterAll, describe, expect, it } from 'vitest';
import { createCatalogStore, SNAPSHOT_FORMAT, type Manifest } from '../src/index';
import { createSecureStoreSecrets, createSqliteBackend } from '../src/sqlite';
import { ShimDatabase, type ShimOptions } from './expo-sqlite-shim';
import { feed, FIXTURE_PAIR } from './fixture-rows';
import { FakeSecureStore } from './secure-store-fake';

const dir = mkdtempSync(join(tmpdir(), 'catalog-sqlite-'));
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });
let files = 0;
const newFile = (): string => join(dir, `${files++}.db`);

const noSecrets = { get: async () => undefined, set: async () => undefined, del: async () => undefined };
async function open(o: ShimOptions = {}, file = newFile()) {
  const db = new ShimDatabase(file, o);
  return { file, db, b: await createSqliteBackend(db, { secrets: noSecrets }) };
}
/** Reads the file through another connection. */
function raw<T>(file: string, sql: string): T[] {
  const d = new DatabaseSync(file);
  try { return d.prepare(sql).all() as T[]; } finally { d.close(); }
}

const buf = (...n: number[]): ArrayBuffer => new Uint8Array(n).buffer;
const bytes = (b: ArrayBuffer | undefined): number[] | undefined => b && Array.from(new Uint8Array(b));
const key = (source: string, gen: number, n = 0): string => `${source}:${gen}.0:live:name.b:${n}`;
function gen(source: string, n: number, keys: string[] = [key(source, n)]): Manifest {
  return { format: SNAPSHOT_FORMAT, source, gen: n, rev: 0, builtAt: 1, sections: { live: { count: 1, widths: {}, chunks: { 'name.b': keys } } } };
}
const later = (): { wait: Promise<void>; go(): void } => {
  let go = (): void => undefined;
  const wait = new Promise<void>((r) => { go = r; });
  return { wait, go };
};

describe('./sqlite: putGeneration is atomic', () => {
  it('a failure at any step, COMMIT included, leaves the old generation as it was, and the next commit works', async () => {
    let calls = 0, failAt = 0;
    const { file, b } = await open({ before: (c) => { if (c.conn === 'txn' && c.sql !== 'ROLLBACK' && c.sql !== 'close' && ++calls === failAt) throw new Error(`step ${failAt}`); } });
    const kept = key('src_a', 1), dropped = key('src_a', 1, 1), added = key('src_a', 2);
    await b.putGeneration('src_a', gen('src_a', 1, [kept, dropped]), new Map([[kept, buf(1)], [dropped, buf(2)]]));
    const next = gen('src_a', 2, [kept, added]);
    const put = (): Promise<void> => b.putGeneration('src_a', next, new Map([[kept, buf(9)], [added, buf(3)]]));
    const seen: string[] = [];
    for (failAt = 1; ; failAt++) {
      calls = 0;
      const e = await put().then(() => undefined, (x: Error) => x);
      if (!e) break;
      seen.push(e.message);
      expect((await b.manifests()).map((m) => m.gen)).toEqual([1]);
      expect((await b.getChunks([kept, dropped, added])).map(bytes)).toEqual([[1], [2], undefined]);
    }
    expect(seen.length).toBeGreaterThanOrEqual(8); // BEGIN, busy_timeout, 4 statements (prepare + run), COMMIT
    expect(seen.every((m, i) => m === `step ${i + 1}`)).toBe(true);
    expect((await b.manifests()).map((m) => m.gen)).toEqual([2]);
    expect((await b.getChunks([kept, dropped, added])).map(bytes)).toEqual([[9], undefined, [3]]);
    expect(raw(file, 'SELECT k FROM chunks')).toHaveLength(2);
    await b.close();
  });

  it('a process that dies before COMMIT leaves the old generation', async () => {
    const file = newFile(), copy = newFile();
    let armed = false;
    const { b } = await open({ before: (c) => {
      if (!armed || c.sql !== 'COMMIT') return;
      for (const x of ['', '-wal']) copyFileSync(file + x, copy + x); // what a crash leaves on the disk
    } }, file);
    await b.putGeneration('src_a', gen('src_a', 1), new Map([[key('src_a', 1), buf(1)]]));
    armed = true;
    // Larger than the page cache: the uncommitted pages are already in the WAL.
    const big = new Uint8Array(6 << 20).fill(7).buffer;
    await b.putGeneration('src_a', gen('src_a', 2), new Map([[key('src_a', 2), big]]));
    await b.close();
    expect(readFileSync(`${copy}-wal`).length).toBeGreaterThan(2 << 20);
    const after = await open({}, copy);
    expect((await after.b.manifests()).map((m) => m.gen)).toEqual([1]);
    expect((await after.b.getChunks([key('src_a', 1), key('src_a', 2)])).map(bytes)).toEqual([[1], undefined]);
    await after.b.close();
  });

  it('a failed deleteSource removes nothing', async () => {
    let fail = false;
    const { b } = await open({ before: (c) => { if (fail && c.sql === 'COMMIT') throw new Error('no commit'); } });
    await b.putGeneration('src_a', gen('src_a', 1), new Map([[key('src_a', 1), buf(1)]]));
    fail = true;
    await expect(b.deleteSource('src_a')).rejects.toThrow('no commit');
    expect((await b.manifests()).length).toBe(1);
    expect(bytes((await b.getChunks([key('src_a', 1)]))[0])).toEqual([1]);
    await b.close();
  });
});

describe('./sqlite: work at the same time', () => {
  it('another query on the same connection neither joins a commit nor sees half of it', async () => {
    const inside = later(), hold = later();
    let armed = false;
    const { db, b } = await open({ before: async (c) => { if (armed && c.sql === 'COMMIT') { inside.go(); await hold.wait; throw new Error('no commit'); } } });
    await b.putGeneration('src_a', gen('src_a', 1), new Map([[key('src_a', 1), buf(1)]]));
    armed = true;
    const put = b.putGeneration('src_a', gen('src_a', 2), new Map([[key('src_a', 2), buf(2)]]));
    put.catch(() => undefined);
    await inside.wait;
    // Not through the backend: the app's own use of the database.
    expect(await db.getAllAsync('SELECT k FROM chunks', [])).toEqual([{ k: key('src_a', 1) }]);
    hold.go();
    await expect(put).rejects.toThrow('no commit');
    await b.close();
  });

  it('kv writes made during a commit are kept when it fails, and never hit its lock', async () => {
    let fail = false;
    const { b } = await open({ before: (c) => { if (fail && c.sql === 'COMMIT') throw new Error('no commit'); } });
    await b.putGeneration('src_a', gen('src_a', 1), new Map([[key('src_a', 1), buf(1)]]));
    fail = true;
    const put = b.putGeneration('src_a', gen('src_a', 2), new Map([[key('src_a', 2), buf(2)]]));
    const sets = Promise.all([b.kv.set('a', 1), b.kv.set('b', 2), b.kv.del('a')]);
    await expect(put).rejects.toThrow('no commit');
    await sets;
    expect([await b.kv.get('a'), await b.kv.get('b')]).toEqual([undefined, 2]);
    fail = false;
    const both = await Promise.all([
      b.putGeneration('src_a', gen('src_a', 3), new Map([[key('src_a', 3), buf(3)]])),
      b.putGeneration('src_b', gen('src_b', 1), new Map([[key('src_b', 1), buf(4)]])),
      b.kv.set('c', 3), b.deleteOrphans(), b.manifests(),
    ]);
    expect(both[4].map((m) => [m.source, m.gen])).toEqual([['src_a', 3], ['src_b', 1]]);
    await b.close();
  });

  it('a read sees every write called before it and none called after it, as in IndexedDB', async () => {
    const hold = later(), log: string[] = [];
    let armed = false;
    const { b } = await open({ before: async (c) => {
      log.push(`${c.conn} ${c.sql}`);
      if (armed && c.conn === 'main' && c.sql.startsWith('SELECT k, v FROM chunks')) { armed = false; await hold.wait; }
    } });
    const k1 = key('src_a', 1), k2 = key('src_a', 2);
    const first = b.putGeneration('src_a', gen('src_a', 1), new Map([[k1, buf(1)]]));
    armed = true;
    const before = b.getChunks([k1, k2]);             // after generation 1, before 2
    const set = b.kv.set('k', 'new'), got = b.kv.get('k');
    const second = b.putGeneration('src_a', gen('src_a', 2), new Map([[k2, buf(2)]]));
    const after = b.getChunks([k1, k2]);
    await first;
    log.length = 0;
    for (let i = 0; i < 20; i++) await new Promise((r) => { setImmediate(r); });
    expect(log.filter((l) => l.includes('BEGIN') || l.includes('INSERT'))).toEqual([]); // the read is still running
    hold.go();
    expect((await before).map(bytes)).toEqual([[1], undefined]);
    await set;
    expect(await got).toBe('new');
    await second;
    expect((await after).map(bytes)).toEqual([undefined, [2]]);
    await b.close();
  });

  it('waits for the lock of another connection, in a transaction and outside one', async () => {
    const { file, b } = await open();
    const lockFor = async (ms: number): Promise<Worker> => {
      const w = new Worker(`
        const { parentPort, workerData: [file, ms] } = require('node:worker_threads');
        const db = new (require('node:sqlite').DatabaseSync)(file);
        db.exec('BEGIN IMMEDIATE'); parentPort.postMessage('locked');
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
        db.exec('COMMIT'); db.close();`, { eval: true, workerData: [file, ms] });
      await new Promise((r) => { w.once('message', r); });
      return w;
    };
    for (const work of [
      () => b.kv.set('k', 1), () => b.deleteOrphans(), () => b.deleteSource('src_x'),
      () => b.putGeneration('src_a', gen('src_a', 1), new Map([[key('src_a', 1), buf(1)]])),
    ]) {
      const w = await lockFor(150);
      const ended = new Promise((r) => { w.once('exit', r); });
      await work();
      await ended;
    }
    expect(await b.kv.get('k')).toBe(1);
    await b.close();
  });
});

describe('./sqlite: kv values', () => {
  const VALUES: Record<string, unknown> = {
    null: null, true: true, false: false, text: 'caffè \u0000 \ud83d\ude00 \ud800', 'empty text': '', zero: 0, number: -1.5e300,
    'NaN, infinities and -0': [NaN, Infinity, -Infinity, -0, 0],
    undefined: undefined,
    'empty list and object': [[], {}],
    'undefined in a list and in an object': { a: [undefined, 1, undefined], b: undefined, c: { d: undefined } },
    'app:sources with no active source': { list: [{ id: 'src_a', cfg: { url: 'http://h.example.invalid' } }], active: undefined },
    'cache index': [['src_a|movie|1', 1_800_000_000_000]],
    'an object that looks like the encoding': { $: 'u32', at: 0, n: 1, e: [{ $: undefined }, { $: 'undefined' }, { $: 'obj', e: ['a', 1] }] },
    'Uint32Array': new Uint32Array([0, 1, 0xffffffff]),
    'empty Uint32Array': new Uint32Array(0),
    'a view of a larger buffer': new Uint32Array(new Uint32Array([1, 2, 3, 4]).buffer, 4, 2),
    'EPG record': { v: 1, ids: ['rai1.it'], off: new Uint32Array([0, 2]), start: new Uint32Array([5, 6]), stop: new Uint32Array([6, 7]),
      title: new Uint32Array([0, 1]), titles: ['A', 'B'], horizon: 7 },
    'EPG texts': { v: 1, desc: ['x', null, ''] },
  };

  it('every stored type comes back the same, also after a reopen', async () => {
    const { file, b } = await open();
    for (const k of Object.keys(VALUES)) await b.kv.set(k, VALUES[k]);
    for (const k of Object.keys(VALUES)) expect(await b.kv.get(k), k).toStrictEqual(VALUES[k]);
    const zeros = (await b.kv.get('NaN, infinities and -0')) as number[];
    expect([Object.is(zeros[3], -0), Object.is(zeros[4], 0)]).toEqual([true, true]);
    await b.close();
    const again = await open({}, file);
    for (const k of Object.keys(VALUES)) expect(await again.b.kv.get(k), k).toStrictEqual(VALUES[k]);
    expect(await again.b.kv.get('missing')).toBeUndefined();
    await again.b.close();
  });

  it('an own __proto__ key stays a key, with or without special values next to it', async () => {
    const { b } = await open();
    for (const text of ['{"__proto__":{"x":1}}', '{"__proto__":{"x":null},"u":0}']) {
      const v = JSON.parse(text) as Record<string, unknown>;
      if ('u' in v) v.u = undefined;
      await b.kv.set('k', v);
      const got = (await b.kv.get('k')) as object;
      expect(Object.getPrototypeOf(got)).toBe(Object.prototype);
      expect(Object.getOwnPropertyDescriptor(got, '__proto__')?.value).toStrictEqual(Object.getOwnPropertyDescriptor(v, '__proto__')!.value);
      expect(Object.keys(got)).toEqual(Object.keys(v));
    }
    await b.close();
  });

  it('numbers of a Uint32Array are stored as bytes, not as text', async () => {
    const { file, b } = await open();
    const v = new Uint32Array(100_000).map((_x, i) => i * 7919);
    await b.kv.set('epg:src_a', { a: v, b: v.subarray(10, 20) });
    expect(await b.kv.get('epg:src_a')).toStrictEqual({ a: v, b: v.slice(10, 20) });
    expect(raw(file, 'SELECT length(v) < 100 AS small, typeof(bin) AS t, length(bin) AS n FROM kv')).toEqual([{ small: 1, t: 'blob', n: 400_040 }]);
    await b.close();
  });

  it('saves the value as it is when set() is called', async () => {
    const { b } = await open();
    const v = { n: 1, list: [1], u: new Uint32Array([1]) };
    const set = b.kv.set('k', v);
    v.n = 2; v.list.push(2); v.u[0] = 2;
    await set;
    expect(await b.kv.get('k')).toStrictEqual({ n: 1, list: [1], u: new Uint32Array([1]) });
    await b.close();
  });

  it('refuses what it cannot store, deep inside too, and keeps the old value', async () => {
    const { b } = await open();
    const cycle: Record<string, unknown> = {};
    cycle.a = [cycle];
    const holes = [1, 2, 3];
    delete holes[1];
    class Row { x = 1; }
    const bad: unknown[] = [new Map([[1, 2]]), new Set([1]), new Date(0), new Error('x'), /x/, new ArrayBuffer(4), new Uint8Array(1), new Uint16Array(1),
      new Int32Array(1), new Float64Array(1), new DataView(new ArrayBuffer(4)), new Row(), () => 1, Symbol('x'), BigInt(1), cycle, holes,
      Object.assign([1], { x: 1 }), Promise.resolve(), { toJSON: () => 1 }];
    await b.kv.set('k', 'old');
    for (const v of bad) {
      await expect(b.kv.set('k', v), String(typeof v)).rejects.toMatchObject({ name: 'StoreError', code: 'STORAGE_FAILED' });
      await expect(b.kv.set('k', { a: [v] })).rejects.toMatchObject({ code: 'STORAGE_FAILED' });
    }
    expect(await b.kv.get('k')).toBe('old');
    await b.close();
  });

  it('refuses keys that two different strings could share, and tells similar ones apart', async () => {
    const { b } = await open();
    await b.kv.set('a', 1);
    for (const k of ['a\0b', '\0', 'a\ud800', '\udc00a', '\ud800\ud800\udc00']) {
      await expect(b.kv.set(k, 2)).rejects.toMatchObject({ code: 'STORAGE_FAILED' });
      await expect(b.kv.get(k)).rejects.toMatchObject({ code: 'STORAGE_FAILED' });
      await expect(b.kv.del(k)).rejects.toMatchObject({ code: 'STORAGE_FAILED' });
      await expect(b.getChunks([k])).rejects.toMatchObject({ code: 'STORAGE_FAILED' });
      await expect(b.putGeneration('s', gen('s', 1), new Map([[k, buf(1)]]))).rejects.toMatchObject({ code: 'STORAGE_FAILED' });
    }
    const keys = ['A', 'a ', "a'b", 'a"b', 'a%', 'a_', '', '\ud83d\ude00', 'é', 'e\u0301'];
    for (const [i, k] of keys.entries()) await b.kv.set(k, i);
    for (const [i, k] of keys.entries()) expect(await b.kv.get(k)).toBe(i);
    expect(await b.kv.get('a')).toBe(1);
    await b.close();
  });
});

describe('./sqlite: chunks, sources, opening', () => {
  it('chunks: own buffers, the order and repeats of the request, empty is not missing, more keys than SQL parameters', async () => {
    const { b } = await open();
    const keys = ['s:1', 's:empty'];
    await b.putGeneration('s', gen('s', 1, keys), new Map([['s:1', buf(1, 2, 3)], ['s:empty', new ArrayBuffer(0)]]));
    const got = await b.getChunks(['s:empty', 'no', 's:1', 's:1']);
    expect(got.map(bytes)).toEqual([[], undefined, [1, 2, 3], [1, 2, 3]]);
    expect(got[2]).toBeInstanceOf(ArrayBuffer);
    expect(await b.getChunks([])).toEqual([]);
    const many = Array.from({ length: 40_000 }, (_x, i) => `n:${i}`);
    expect(bytes((await b.getChunks([...many, 's:1']))[40_000])).toEqual([1, 2, 3]);
    await b.close();
  });

  it('deleteOrphans keeps every referenced chunk of every source', async () => {
    const { b } = await open();
    expect(await b.deleteOrphans()).toBe(0);
    const two = gen('src_a', 1, ['src_a:x', 'src_a:y']);
    two.sections.movie = { count: 1, widths: {}, chunks: { 'rid.i': ['src_a:m'], empty: [] } };
    await b.putGeneration('src_a', two, new Map([['src_a:x', buf(1)], ['src_a:y', buf(2)], ['src_a:m', buf(3)], ['src_a:lost', buf(4)]]));
    await b.putGeneration('src_b', gen('src_b', 1, ['src_b:x']), new Map([['src_b:x', buf(5)], ['other', buf(6)]]));
    expect(await b.deleteOrphans()).toBe(2);
    expect((await b.getChunks(['src_a:x', 'src_a:y', 'src_a:m', 'src_b:x', 'src_a:lost', 'other'])).map(bytes))
      .toEqual([[1], [2], [3], [5], undefined, undefined]);
    expect(await b.deleteOrphans()).toBe(0);
    await b.close();
  });

  it('deleteSource removes exactly the keys that start with `<source>:`', async () => {
    const { b } = await open();
    const mine = ['src_a:', 'src_a:1.0:live:x:0', 'src_a:\uffff', 'src_a:\ud83d\ude00'];
    const others = ['src_a', 'src_a;1', 'src_a9:1', 'src_ab:1', 'srcXa:1', 'SRC_A:1', 'src_:1', ' src_a:1', 'src_b:1'];
    const all = mine.concat(others);
    await b.putGeneration('src_a', gen('src_a', 1, mine), new Map(all.map((k) => [k, buf(1)])));
    for (const s of ['src_ab', 'srcXa', 'SRC_A']) await b.putGeneration(s, gen(s, 1, []), new Map());
    await b.deleteSource('src_a');
    expect((await b.manifests()).map((m) => m.source)).toEqual(['SRC_A', 'srcXa', 'src_ab']);
    expect((await b.getChunks(all)).map((x) => !!x)).toEqual(all.map((k) => !mine.includes(k)));
    await b.deleteSource('%');
    await b.deleteSource("' OR 1=1 --");
    expect((await b.manifests()).length).toBe(3);
    await b.close();
  });

  it('keeps everything after a reopen, in WAL mode, and waits for the work in progress to close', async () => {
    const { file, b } = await open();
    const put = b.putGeneration('src_a', gen('src_a', 1), new Map([[key('src_a', 1), buf(1)]]));
    const set = b.kv.set('k', { a: 1 });
    await b.close();
    await Promise.all([put, set]);
    const again = await open({}, file);
    expect(await again.b.manifests()).toEqual([gen('src_a', 1)]);
    expect(bytes((await again.b.getChunks([key('src_a', 1)]))[0])).toEqual([1]);
    expect(await again.b.kv.get('k')).toEqual({ a: 1 });
    expect(raw(file, 'PRAGMA journal_mode')).toEqual([{ journal_mode: 'wal' }]);
    await again.b.close();
  });

  it('refuses an in-memory database and one of another version, and leaves that one as it is', async () => {
    await expect(createSqliteBackend(new ShimDatabase(':memory:'), { secrets: noSecrets })).rejects.toMatchObject({ code: 'STORAGE_FAILED' });
    const file = newFile();
    const d = new DatabaseSync(file);
    d.exec('PRAGMA user_version = 2');
    d.close();
    await expect(open({}, file)).rejects.toMatchObject({ code: 'STORAGE_FAILED' });
    expect(raw(file, 'SELECT name FROM sqlite_master')).toEqual([]);
  });
});

describe('./sqlite: a full disk', () => {
  it('the real SQLITE_FULL becomes STORAGE_QUOTA in kv.set and putGeneration, and nothing is lost', async () => {
    let pages: number | undefined;
    const file = newFile();
    const first = await open({}, file);
    await first.b.putGeneration('src_a', gen('src_a', 1), new Map([[key('src_a', 1), buf(1)]]));
    await first.b.kv.set('k', 'old');
    await first.b.close();
    pages = 20;
    const { b } = await open({ maxPages: () => pages }, file);
    const quota = { name: 'StoreError', code: 'STORAGE_QUOTA', cause: { message: expect.stringContaining('Error code 13: ') as string } };
    await expect(b.kv.set('k', 'x'.repeat(1 << 20))).rejects.toMatchObject(quota);
    await expect(b.putGeneration('src_a', gen('src_a', 2), new Map([[key('src_a', 2), new ArrayBuffer(1 << 20)]]))).rejects.toMatchObject(quota);
    expect(await b.kv.get('k')).toBe('old');
    expect((await b.manifests()).map((m) => m.gen)).toEqual([1]);
    expect(bytes((await b.getChunks([key('src_a', 1)]))[0])).toEqual([1]);
    pages = undefined;
    await b.kv.set('small', 1);
    await b.close();
  });

  it('also from COMMIT, which has no code in its text, and from deletes; every other error stays as it is', async () => {
    let fail: { at: string; e: Error } | undefined;
    const { b } = await open({ before: (c) => { if (fail && c.sql.startsWith(fail.at)) throw fail.e; } });
    await b.kv.set('k', 1);
    const put = (): Promise<void> => b.putGeneration('src_a', gen('src_a', 1), new Map([[key('src_a', 1), buf(1)]]));
    const full = new Error('Calling the native function has failed\n→ Caused by: database or disk is full');
    const mapped = { name: 'StoreError', code: 'STORAGE_QUOTA', cause: full };
    fail = { at: 'COMMIT', e: full };
    await expect(put()).rejects.toMatchObject(mapped);
    await expect(b.deleteSource('src_a')).rejects.toMatchObject(mapped);
    fail = { at: 'DELETE', e: full };
    await expect(b.deleteOrphans()).rejects.toMatchObject(mapped);
    await expect(b.kv.del('k')).rejects.toMatchObject(mapped);
    for (const text of ['Error code 10: disk I/O error', 'Error code 5: database is locked', 'Error code 113: x', 'Error code 1: no such table: kv', 'Access to closed resource']) {
      const e = new Error(text);
      fail = { at: 'COMMIT', e };
      await expect(put()).rejects.toBe(e);
      fail = { at: 'INSERT OR REPLACE INTO kv', e };
      await expect(b.kv.set('k', 2)).rejects.toBe(e);
    }
    fail = undefined;
    expect(await b.kv.get('k')).toBe(1);
    await b.close();
  });
});

describe('./sqlite: secrets', () => {
  it('a whole catalogue with a login leaves no secret in the database files', async () => {
    const file = newFile();
    const keystore = new FakeSecureStore();
    const b = await createSqliteBackend(new ShimDatabase(file), { secrets: createSecureStoreSecrets(keystore) });
    const store = createCatalogStore(b, { deviceClass: 'desktop', now: () => 1_800_000_000_000 });
    await store.open();
    const enc = encodeURIComponent(FIXTURE_PAIR.p);
    const url = `http://h.example.invalid/live/${FIXTURE_PAIR.u}/${enc}/1.ts`;
    const w = store.writer('src_a', ['live'], { pairs: [FIXTURE_PAIR] });
    await feed(w, { live: [{ rid: 1, name: 'One', cats: [0], ext: 1, loc: { k: 'url', url } }], movie: [], series: [],
      cats: { live: [{ rid: '1', name: 'All', order: 0 }], movie: [], series: [] } }, ['live']);
    await w.commit();
    await b.secrets.set('source:src_a', JSON.stringify(FIXTURE_PAIR));
    expect((await store.row('src_a', 'live', 0)).loc).toEqual({ k: 'url', url });
    expect([...keystore.entries.values()].some((v) => v.includes(enc))).toBe(true);
    for (const f of [file, `${file}-wal`]) {
      const text = existsSync(f) ? readFileSync(f).toString('latin1') : '';
      expect([FIXTURE_PAIR.p, enc, `/${FIXTURE_PAIR.u}/`].filter((x) => text.includes(x))).toEqual([]);
    }
    expect(existsSync(`${file}-wal`)).toBe(true);
    await store.removeSource('src_a');
    await b.secrets.del('source:src_a');
    expect(keystore.entries.size).toBe(0);
    await b.close();
  });
});
