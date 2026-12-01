// Browser storage: IndexedDB, else localStorage, else memory. file:// origins, private windows and some TV firmwares
// block or break one of them, so every access is guarded and the first one that works is kept.
// Secrets live in their own store. A browser cannot protect them better than the rest of the site's data: anyone with
// access to the device profile can read them.
import { decode, encode, memoryKv, memorySecrets } from '../common';
import type { Kv, SecretStore } from '../types';

interface Raw {
  get(k: string): Promise<unknown>;
  set(k: string, v: unknown): Promise<void>;
  del(k: string): Promise<void>;
}
type StoreName = 'kv' | 'secrets';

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

// localStorage holds text: bytes go as base64 behind 'b', JSON behind 'j'.
function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000)
    s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000) as unknown as number[]);
  return btoa(s);
}
function fromBase64(t: string): Uint8Array {
  const s = atob(t);
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
}

function localStore(ls: Storage, prefix: string): Raw {
  return {
    get: async (k) => {
      const t = ls.getItem(prefix + k);
      if (t === null) return undefined;
      return t.charAt(0) === 'b' ? fromBase64(t.slice(1)) : t.slice(1);
    },
    set: async (k, v) => {
      ls.setItem(prefix + k, v instanceof Uint8Array ? `b${toBase64(v)}` : `j${String(v)}`);
    },
    del: async (k) => {
      ls.removeItem(prefix + k);
    },
  };
}

/** The kv and secret stores of one database name, opened on first use. */
export function browserStorage(name = 'monktv'): { kv: Kv; secrets: SecretStore } {
  let opened: Promise<{ kv: Raw; secrets: Raw } | undefined> | undefined;
  const open = () =>
    (opened =
      opened ||
      (async () => {
        const db = typeof indexedDB !== 'undefined' ? await openIdb(name) : undefined;
        if (db) return { kv: idbStore(db, 'kv'), secrets: idbStore(db, 'secrets') };
        const ls = usableLocalStorage();
        if (ls) return { kv: localStore(ls, `${name}.kv.`), secrets: localStore(ls, `${name}.secret.`) };
        return undefined;
      })());
  const memKv = memoryKv(),
    memSecrets = memorySecrets();
  return {
    kv: {
      get: async <T>(k: string) => {
        const s = await open();
        return s ? decode<T>(await s.kv.get(k)) : memKv.get<T>(k);
      },
      set: async (k, v) => {
        const s = await open();
        return s ? s.kv.set(k, encode(v)) : memKv.set(k, v);
      },
      del: async (k) => {
        const s = await open();
        return s ? s.kv.del(k) : memKv.del(k);
      },
    },
    secrets: {
      get: async (k) => {
        const s = await open();
        if (!s) return memSecrets.get(k);
        const v = await s.secrets.get(k);
        return typeof v === 'string' ? v : undefined;
      },
      set: async (k, v) => {
        const s = await open();
        return s ? s.secrets.set(k, v) : memSecrets.set(k, v);
      },
      del: async (k) => {
        const s = await open();
        return s ? s.secrets.del(k) : memSecrets.del(k);
      },
    },
  };
}
