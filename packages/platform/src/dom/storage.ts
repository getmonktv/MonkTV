// Browser storage: IndexedDB, else localStorage, else memory. file:// origins, private windows and some TV firmwares
// block or break one of them, so every access is guarded and the first one that works is kept.
// Secrets live in their own store. A browser cannot protect them better than the rest of the site's data: anyone with
// access to the device profile can read them. Big kv values are stored gzipped (a source's lists: TV engines give a
// site only a few MB, ~9 MB on a VIDAA U6, ~20 MB on a webOS 3 set).
import { decode, encode, fromBase64, toBase64 } from '../common';
import type { Kv, SecretStore } from '../types';

interface Raw {
  /** Values are kept as given, never gzipped. */
  plain?: boolean;
  get(k: string): Promise<unknown>;
  set(k: string, v: unknown): Promise<void>;
  del(k: string): Promise<void>;
}
type StoreName = 'kv' | 'secrets';

/** A kv value stored gzipped; `text` when it was JSON. */
interface Packed {
  gz: Uint8Array;
  text: boolean;
}
/** Values from this size on are gzipped: a source's lists are stored in pages of ~100–200 KB. */
const PACK_FROM = 8 * 1024;
/** CompressionStream: Chromium 80+, Safari 16.4+, Firefox 113+. Older TV engines (webOS 3–5, Tizen and VIDAA on
 *  Chromium 68) gzip with fflate, loaded only there: stored plain, a big source's lists overfill webOS 3's ~20 MB. */
const nativeGzip =
  typeof CompressionStream === 'function' &&
  typeof DecompressionStream === 'function' &&
  typeof Response === 'function';

async function through(data: Uint8Array, t: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  return new Uint8Array(
    await new Response(new Response(data as Uint8Array<ArrayBuffer>).body!.pipeThrough(t)).arrayBuffer(),
  );
}

async function gzip(data: Uint8Array): Promise<Uint8Array> {
  return nativeGzip ? through(data, new CompressionStream('gzip')) : (await import('fflate')).gzipSync(data);
}

async function gunzip(data: Uint8Array): Promise<Uint8Array> {
  return nativeGzip ? through(data, new DecompressionStream('gzip')) : (await import('fflate')).gunzipSync(data);
}

async function pack(v: string | Uint8Array): Promise<string | Uint8Array | Packed> {
  const text = typeof v === 'string';
  if ((text ? v.length : v.byteLength) < PACK_FROM) return v;
  try {
    return { gz: await gzip(text ? new TextEncoder().encode(v) : v), text };
  } catch (_e) {
    return v;
  }
}

async function unpack(v: unknown): Promise<unknown> {
  if (!v || typeof v !== 'object' || ArrayBuffer.isView(v) || !('gz' in v)) return v;
  const p = v as Packed;
  const raw = await gunzip(p.gz);
  return p.text ? new TextDecoder().decode(raw) : raw;
}

function openIdb(name: string): Promise<IDBDatabase | undefined> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => {
        for (const s of ['kv', 'secrets'])
          if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
      };
      req.onsuccess = () => {
        const db = req.result;
        // Another tab upgrading must not wait for this one forever.
        db.onversionchange = () => db.close();
        resolve(db);
      };
      req.onerror = () => resolve(undefined);
    } catch (_e) {
      resolve(undefined);
    }
  });
}

function idbStore(db: IDBDatabase, store: StoreName): Raw {
  const run = <T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = op(tx.objectStore(store));
      // Resolve when the write is committed, not when it is queued.
      tx.oncomplete = () => resolve(req.result as T);
      tx.onerror = tx.onabort = () => reject(tx.error ?? req.error ?? new Error('storage failed'));
    });
  return {
    get: (k) => run('readonly', (s) => s.get(k)),
    set: (k, v) => run('readwrite', (s) => s.put(v, k)),
    del: (k) => run('readwrite', (s) => s.delete(k)),
  };
}

function usableLocalStorage(): Storage | undefined {
  try {
    const ls = localStorage;
    ls.setItem('monktv.probe', '1');
    ls.removeItem('monktv.probe');
    return ls;
  } catch (_e) {
    return undefined;
  }
}

/** localStorage holds text: bytes go as base64 behind 'b', JSON behind 'j', gzipped JSON or bytes behind 'z' or 'y'. */
function localStore(ls: Storage, prefix: string): Raw {
  return {
    get: async (k) => {
      const t = ls.getItem(prefix + k);
      if (t === null) return undefined;
      const tag = t.charAt(0);
      if (tag === 'z' || tag === 'y') return { gz: fromBase64(t.slice(1)), text: tag === 'z' } satisfies Packed;
      return tag === 'b' ? fromBase64(t.slice(1)) : t.slice(1);
    },
    set: async (k, v) => {
      const p = v as Packed;
      ls.setItem(
        prefix + k,
        v instanceof Uint8Array
          ? `b${toBase64(v)}`
          : p && typeof p === 'object' && 'gz' in p
            ? `${p.text ? 'z' : 'y'}${toBase64(p.gz)}`
            : `j${String(v)}`,
      );
    },
    del: async (k) => {
      ls.removeItem(prefix + k);
    },
  };
}

/** In memory only, when every storage is blocked. Bytes come back as a copy, as from a real store. Nothing is
 *  gzipped: in memory it would only cost each page read a gunzip. */
function memoryStore(): Raw {
  const m = new Map<string, unknown>();
  return {
    plain: true,
    get: async (k) => {
      const v = m.get(k);
      return v instanceof Uint8Array ? new Uint8Array(v) : v;
    },
    set: async (k, v) => {
      m.set(k, v);
    },
    del: async (k) => {
      m.delete(k);
    },
  };
}

/** The kv and secret stores of one database name, opened on first use. */
export function browserStorage(name = 'monktv'): { kv: Kv; secrets: SecretStore } {
  let opened: Promise<{ kv: Raw; secrets: Raw }> | undefined;
  const open = () =>
    (opened =
      opened ||
      (async () => {
        const db = typeof indexedDB !== 'undefined' ? await openIdb(name) : undefined;
        if (db) return { kv: idbStore(db, 'kv'), secrets: idbStore(db, 'secrets') };
        const ls = usableLocalStorage();
        if (ls) return { kv: localStore(ls, `${name}.kv.`), secrets: localStore(ls, `${name}.secret.`) };
        return { kv: memoryStore(), secrets: memoryStore() };
      })());
  return {
    kv: {
      get: async <T>(k: string) => decode<T>(await unpack(await (await open()).kv.get(k))),
      set: async (k, v) => {
        const s = (await open()).kv;
        return s.set(k, s.plain ? encode(v) : await pack(encode(v)));
      },
      del: async (k) => (await open()).kv.del(k),
    },
    secrets: {
      get: async (k) => {
        const v = await (await open()).secrets.get(k);
        return typeof v === 'string' ? v : undefined;
      },
      set: async (k, v) => (await open()).secrets.set(k, v),
      del: async (k) => (await open()).secrets.del(k),
    },
  };
}
