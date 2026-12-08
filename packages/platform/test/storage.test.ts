// @vitest-environment jsdom
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browserStorage } from '../src/dom/storage';
import { chunkedSecrets, ENTRY_MAX, type SecureStoreLike } from '../src/native/secrets';
import type { Kv, SecretStore } from '../src/types';

const g = globalThis as { indexedDB?: unknown };
const realIdb = g.indexedDB;
afterEach(() => {
  g.indexedDB = realIdb;
  localStorage.clear();
});

async function behavesAsKv(kv: Kv): Promise<void> {
  expect(await kv.get('missing')).toBeUndefined();
  await kv.set('obj', { a: [1, 'x'], b: null });
  expect(await kv.get('obj')).toEqual({ a: [1, 'x'], b: null });
  await kv.set('str', 'text');
  expect(await kv.get('str')).toBe('text');
  // A view stores only its own bytes, and changing the source later changes nothing stored.
  const buf = new Uint8Array([9, 1, 2, 3, 9]);
  await kv.set('bytes', buf.subarray(1, 4));
  buf[1] = 7;
  const back = await kv.get<Uint8Array>('bytes');
  // fake-indexeddb clones in Node's realm, not jsdom's: compare by tag.
  expect(Object.prototype.toString.call(back)).toBe('[object Uint8Array]');
  expect(Array.from(back!)).toEqual([1, 2, 3]);
  expect(back!.byteLength).toBe(3);
  await kv.set('obj', 2);
  expect(await kv.get('obj')).toBe(2);
  await kv.del('obj');
  expect(await kv.get('obj')).toBeUndefined();
  await expect(kv.set('bad', undefined)).rejects.toThrow();
}

async function behavesAsSecrets(s: SecretStore): Promise<void> {
  const big = 'é'.repeat(5000);
  expect(await s.get('source:1')).toBeUndefined();
  await s.set('source:1', big);
  expect(await s.get('source:1')).toBe(big);
  await s.set('source:1', 'short');
  expect(await s.get('source:1')).toBe('short');
  await s.del('source:1');
  expect(await s.get('source:1')).toBeUndefined();
}

describe('browser storage', () => {
  it('IndexedDB: kv and secrets in separate stores', async () => {
    g.indexedDB = new IDBFactory();
    const st = browserStorage('t1');
    await behavesAsKv(st.kv);
    await behavesAsSecrets(st.secrets);
    await st.kv.set('same', 'kv');
    await st.secrets.set('same', 'secret');
    expect(await st.kv.get('same')).toBe('kv');
    expect(await st.secrets.get('same')).toBe('secret');
    expect(localStorage.length).toBe(0);
    // Saved data survives a new instance.
    expect(await browserStorage('t1').kv.get('same')).toBe('kv');
  });

  it('falls back to localStorage when IndexedDB is missing or fails to open', async () => {
    g.indexedDB = {
      open: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
    };
    const st = browserStorage('t2');
    await behavesAsKv(st.kv);
    await behavesAsSecrets(st.secrets);
    await st.kv.set('k', [1]);
    expect(localStorage.getItem('t2.kv.k')).toBe('j[1]');
    g.indexedDB = undefined;
    expect(await browserStorage('t2').kv.get('k')).toEqual([1]);
  });

  // A source's list page: rows that repeat their shape and much of their text.
  const page = Array.from({ length: 800 }, (_, i) => ({
    id: `c${i}`,
    name: `IT: Canale ${i} HD`,
    group: 'IT| Generali',
  }));
  const bytes = new Uint8Array(20000).map((_, i) => i % 7);

  it('stores big values gzipped, in IndexedDB and in localStorage, and reads them back as they were', async () => {
    g.indexedDB = new IDBFactory();
    const st = browserStorage('t4');
    await st.kv.set('page', page);
    await st.kv.set('bytes', bytes);
    await st.kv.set('small', { a: 1 });
    expect(await st.kv.get('page')).toEqual(page);
    expect(Array.from((await st.kv.get<Uint8Array>('bytes'))!)).toEqual(Array.from(bytes));
    expect(await st.kv.get('small')).toEqual({ a: 1 });
    // What IndexedDB holds: the page gzipped, a small value as it is.
    const raw = await new Promise<Record<string, unknown>>((ok) => {
      const r = (g.indexedDB as IDBFactory).open('t4');
      r.onsuccess = () => {
        const out: Record<string, unknown> = {};
        const store = r.result.transaction('kv').objectStore('kv');
        for (const k of ['page', 'small']) store.get(k).onsuccess = (e) => (out[k] = (e.target as IDBRequest).result);
        store.transaction.oncomplete = () => ok(out);
      };
    });
    const packed = raw.page as { gz: Uint8Array; text: boolean };
    expect(packed.text).toBe(true);
    expect(packed.gz.byteLength).toBeLessThan(JSON.stringify(page).length / 5);
    expect(raw.small).toBe('{"a":1}');

    g.indexedDB = undefined;
    const ls = browserStorage('t5');
    await ls.kv.set('page', page);
    await ls.kv.set('bytes', bytes);
    expect(localStorage.getItem('t5.kv.page')!.charAt(0)).toBe('z');
    expect(localStorage.getItem('t5.kv.bytes')!.charAt(0)).toBe('y');
    expect(await browserStorage('t5').kv.get('page')).toEqual(page);
    expect(Array.from((await browserStorage('t5').kv.get<Uint8Array>('bytes'))!)).toEqual(Array.from(bytes));
  });

  it('gzips with fflate where the engine has no CompressionStream (webOS 3–5, Chromium 68), and both read each other', async () => {
    g.indexedDB = new IDBFactory();
    await browserStorage('t6').kv.set('native', page);
    vi.stubGlobal('CompressionStream', undefined);
    vi.stubGlobal('DecompressionStream', undefined);
    vi.resetModules();
    try {
      const old = (await import('../src/dom/storage')).browserStorage('t6');
      await old.kv.set('page', page);
      expect(await old.kv.get('page')).toEqual(page);
      expect(await old.kv.get('native')).toEqual(page);
      const raw = await new Promise<{ gz: Uint8Array }>((ok) => {
        const r = (g.indexedDB as IDBFactory).open('t6');
        r.onsuccess = () =>
          (r.result.transaction('kv').objectStore('kv').get('page').onsuccess = (e) =>
            ok((e.target as IDBRequest).result));
      });
      expect(raw.gz.byteLength).toBeLessThan(JSON.stringify(page).length / 5);
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
    expect(await browserStorage('t6').kv.get('page')).toEqual(page);
  });

  describe('when localStorage is blocked too', () => {
    const real = Object.getOwnPropertyDescriptor(window, 'localStorage')!;
    beforeEach(() => {
      g.indexedDB = undefined;
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        get: () => {
          throw new DOMException('denied', 'SecurityError');
        },
      });
    });
    afterEach(() => {
      Object.defineProperty(window, 'localStorage', real);
    });
    it('keeps values in memory', async () => {
      expect(() => localStorage).toThrow();
      const st = browserStorage('t3');
      await behavesAsKv(st.kv);
      await behavesAsSecrets(st.secrets);
    });
  });
});

/** A SecureStore that refuses entries above 2048 bytes, like some iOS releases, and can fail on demand. */
function fakeSecureStore() {
  const m = new Map<string, string>();
  const ctl = { failAfter: Infinity, writes: 0 };
  const store: SecureStoreLike = {
    getItemAsync: async (k) => m.get(k) ?? null,
    setItemAsync: async (k, v) => {
      if (++ctl.writes > ctl.failAfter) throw new Error('device failure');
      if (!/^[A-Za-z0-9._-]+$/.test(k)) throw new Error('invalid key');
      if (v.length > 2048) throw new Error('too large');
      m.set(k, v);
    },
    deleteItemAsync: async (k) => {
      m.delete(k);
    },
  };
  return { m, ctl, store };
}

describe('chunked secrets', () => {
  it('stores values of any size and charset, and cleans up parts it no longer uses', async () => {
    const { m, store } = fakeSecureStore();
    const s = chunkedSecrets(store);
    await behavesAsSecrets(s);
    expect(m.size).toBe(0);
    const big = `${'x'.repeat(ENTRY_MAX * 3)}\u{1F600}`;
    await s.set('a/b c', big);
    expect(await s.get('a/b c')).toBe(big);
    expect(m.size).toBe(5); // head + 4 parts
    await s.set('a/b c', 'small');
    expect(m.size).toBe(1);
    expect(await s.get('a/b c')).toBe('small');
  });

  it('a write that fails midway leaves the old value whole', async () => {
    const { ctl, store } = fakeSecureStore();
    const s = chunkedSecrets(store);
    const old = 'o'.repeat(ENTRY_MAX * 2);
    await s.set('k', old);
    ctl.writes = 0;
    ctl.failAfter = 2;
    await expect(s.set('k', 'n'.repeat(ENTRY_MAX * 3))).rejects.toThrow('device failure');
    ctl.failAfter = Infinity;
    expect(await s.get('k')).toBe(old);
    await s.set('k', 'new');
    expect(await s.get('k')).toBe('new');
  });

  it('a damaged value is an error that holds no part of it', async () => {
    const { m, store } = fakeSecureStore();
    const s = chunkedSecrets(store);
    await s.set('k', `secret-${'z'.repeat(ENTRY_MAX * 2)}`);
    const part = Array.from(m.keys()).find((k) => k !== 'monktv.h.k')!;
    m.set(part, m.get(part)!.replace(/z/g, 'y'));
    const err = await s.get('k').catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).not.toMatch(/secret-|zzz|yyy/);
  });
});
