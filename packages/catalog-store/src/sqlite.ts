// @monktv/catalog-store/sqlite: Backend for React Native (DESIGN §2.2, §5.7) over expo-sqlite, with the semantics of ./idb.
// The app opens the database and passes it in, so nothing here imports expo-* and the entry also loads in plain Node.
// It needs a database file that nothing else opens: expo-sqlite gives every opener of a file the same connection.
import type { SourceId } from '@monktv/source-core';
import { ownBuf } from './bytes';
import { manifestChunkKeys } from './manifest';
import { decodeValue, encodeValue } from './sqlite-value';
import { StoreError, type Backend, type Manifest } from './types';

export { createSecureStoreSecrets } from './sqlite-secrets';
export type { SecureStoreLike } from './sqlite-secrets';

/** What the backend binds (a subset of expo-sqlite's SQLiteBindValue). */
export type SqliteParam = string | Uint8Array | null;
/** The parts of expo-sqlite's SQLiteStatement, SQLiteDatabase and transaction object that the backend uses. */
export interface SqliteStatementLike { executeAsync(params: SqliteParam[]): Promise<unknown>; finalizeAsync(): Promise<void> }
export interface SqliteConnectionLike {
  execAsync(source: string): Promise<void>;
  prepareAsync(source: string): Promise<SqliteStatementLike>;
  runAsync(source: string, params: SqliteParam[]): Promise<{ changes: number }>;
  getFirstAsync<T>(source: string, params: SqliteParam[]): Promise<T | null>;
  getAllAsync<T>(source: string, params: SqliteParam[]): Promise<T[]>;
}
export interface SqliteDatabaseLike extends SqliteConnectionLike {
  withExclusiveTransactionAsync(task: (txn: SqliteConnectionLike) => Promise<void>): Promise<void>;
  closeAsync(): Promise<void>;
}

export interface SqliteBackendOptions {
  /** Where secrets live: the OS keystore (createSecureStoreSecrets). Required: they never go into the database. */
  secrets: Backend['secrets'];
}

export interface SqliteBackend extends Backend {
  /** Waits for the work in progress, then closes the database. */
  close(): Promise<void>;
}

const SCHEMA_VERSION = 1;
// An empty chunk is NULL: a zero-length blob has no address, and the native binding may bind that as NULL anyway.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS chunks (k TEXT PRIMARY KEY NOT NULL, v BLOB);
  CREATE TABLE IF NOT EXISTS manifests (source TEXT PRIMARY KEY NOT NULL, v TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY NOT NULL, v TEXT NOT NULL, bin BLOB);
  PRAGMA user_version = ${SCHEMA_VERSION};`;
/** A setting of each connection: wait for the lock of another one (a reloaded app still closing), instead of failing. */
const BUSY = 'PRAGMA busy_timeout = 5000';

/** expo-sqlite reports errors only as text: "Error code 13: <message>" from a statement, the bare message from execAsync
 *  (COMMIT). Both are SQLite's own, and the SQL here is fixed, so no stored value can be part of them. */
const FULL_RE = /\bError code 13:|\bdatabase or disk is full\b/;
const mapErr = (e: unknown): unknown => (FULL_RE.test(String((e as { message?: unknown } | null)?.message))
  ? new StoreError('STORAGE_QUOTA', 'storage quota exceeded', e) : e);

// A NUL ends the text in the iOS binding and a lone surrogate has no UTF-8 form: two such keys could become one.
const BAD_KEY_RE = /\0|[\ud800-\udbff](?![\udc00-\udfff])|(?:^|[^\ud800-\udbff])[\udc00-\udfff]/;
function checked(key: string): string {
  if (BAD_KEY_RE.test(key)) throw new StoreError('STORAGE_FAILED', 'the key has a NUL or a lone surrogate');
  return key;
}

const nothing = (): undefined => undefined;

export async function createSqliteBackend(db: SqliteDatabaseLike, { secrets }: SqliteBackendOptions): Promise<SqliteBackend> {
  // Order of the work, as in IndexedDB: a write waits for every call before it, a read only for the writes before it.
  // Without it a write fails while another connection writes, and a read can miss the last commit: SQLite gives all the
  // overlapping reads of a connection the snapshot of the first one.
  let writes: Promise<unknown> = Promise.resolve();
  let all = writes;
  function read<T>(run: () => Promise<T>): Promise<T> {
    const p = writes.then(run);
    all = Promise.all([all, p.then(nothing, nothing)]).then(nothing); // never holds the rows
    return p;
  }
  function write<T>(run: () => Promise<T>): Promise<T> {
    const p = all.then(run).catch((e: unknown) => { throw mapErr(e); });
    writes = all = p.then(nothing, nothing);
    return p;
  }
  /** `work` must start with a write: BEGIN takes no lock, and a transaction that has already read cannot wait for one.
   *  Exclusive = its own connection: no other query on `db` can join the transaction or be undone with it. */
  const transaction = (work: (txn: SqliteConnectionLike) => Promise<void>): Promise<void> =>
    write(() => db.withExclusiveTransactionAsync(async (txn) => { await txn.execAsync(BUSY); await work(txn); }));

  await write(() => db.execAsync(BUSY));
  const mode = await write(() => db.getFirstAsync<{ journal_mode: string }>('PRAGMA journal_mode = WAL', []));
  // Also refuses ':memory:', where the connection of an exclusive transaction would be another, empty database.
  if (mode?.journal_mode !== 'wal') throw new StoreError('STORAGE_FAILED', 'the database has no WAL mode');
  const version = (await read(() => db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', [])))?.user_version;
  if (version === 0) await transaction((txn) => txn.execAsync(SCHEMA));
  else if (version !== SCHEMA_VERSION) throw new StoreError('STORAGE_FAILED', `unknown database version ${version}`);

  return {
    kind: 'sqlite',
    async close() { await write(() => db.closeAsync()); },
    async getChunks(keys) {
      const list = JSON.stringify(keys.map(checked));
      // One statement = one snapshot of the database for every key.
      const rows = await read(() => db.getAllAsync<{ k: string; v: Uint8Array | null }>(
        'SELECT k, v FROM chunks WHERE k IN (SELECT value FROM json_each(?))', [list]));
      const found = new Map(rows.map((r) => [r.k, r.v ? ownBuf(r.v) : new ArrayBuffer(0)]));
      return keys.map((k) => found.get(k));
    },
    async putGeneration(source, manifest, chunks) {
      const json = JSON.stringify(manifest), keep = new Set(manifestChunkKeys(manifest));
      const puts = Array.from(chunks, ([k, buf]): SqliteParam[] => [checked(k), buf.byteLength ? new Uint8Array(buf) : null]);
      checked(source);
      await transaction(async (txn) => {
        const old = await txn.getAllAsync<{ v: string }>('DELETE FROM manifests WHERE source = ? RETURNING v', [source]);
        const put = await txn.prepareAsync('INSERT OR REPLACE INTO chunks (k, v) VALUES (?, ?)');
        try { for (const p of puts) await put.executeAsync(p); } finally { await put.finalizeAsync(); }
        for (const { v } of old) {
          const gone = manifestChunkKeys(JSON.parse(v) as Manifest).filter((k) => !keep.has(k));
          await txn.runAsync('DELETE FROM chunks WHERE k IN (SELECT value FROM json_each(?))', [JSON.stringify(gone)]);
        }
        await txn.runAsync('INSERT INTO manifests (source, v) VALUES (?, ?)', [source, json]);
      });
    },
    async deleteOrphans() {
      // manifestChunkKeys in SQL: one statement is atomic, and waits for the lock before it reads the manifests.
      const { changes } = await write(() => db.runAsync(`DELETE FROM chunks WHERE k NOT IN (SELECT c.value FROM manifests m,
        json_each(m.v, '$.sections') s, json_each(s.value, '$.chunks') l, json_each(l.value) c)`, []));
      return changes;
    },
    async manifests() {
      const rows = await read(() => db.getAllAsync<{ v: string }>('SELECT v FROM manifests ORDER BY source', []));
      return rows.map((r) => JSON.parse(r.v) as Manifest);
    },
    async deleteSource(source: SourceId) {
      checked(source);
      await transaction(async (txn) => {
        await txn.runAsync('DELETE FROM manifests WHERE source = ?', [source]);
        // Exactly the keys that start with `<source>:` (';' comes right after ':'). LIKE would take '_' as a wildcard.
        await txn.runAsync('DELETE FROM chunks WHERE k >= ? AND k < ?', [`${source}:`, `${source};`]);
      });
    },
    kv: {
      async get(k) {
        checked(k);
        const row = await read(() => db.getFirstAsync<{ v: string; bin: Uint8Array | null }>('SELECT v, bin FROM kv WHERE k = ?', [k]));
        return row ? decodeValue(row.v, row.bin) : undefined;
      },
      async set(k, v) {
        checked(k);
        const { json, bin } = encodeValue(v); // the value as it is now, not when its turn comes
        await write(() => db.runAsync('INSERT OR REPLACE INTO kv (k, v, bin) VALUES (?, ?, ?)', [k, json, bin]));
      },
      async del(k) {
        checked(k);
        await write(() => db.runAsync('DELETE FROM kv WHERE k = ?', [k]));
      },
    },
    secrets,
  };
}
