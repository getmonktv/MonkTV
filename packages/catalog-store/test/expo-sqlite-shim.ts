// Test only: node:sqlite with the shape of expo-sqlite 58.0.17 (build/SQLiteDatabase.js, SQLiteStatement.js). It is real
// SQLite, so locks, WAL snapshots, rollback and SQLITE_FULL are real. The JS side is copied by hand, so it does not prove
// how expo-sqlite itself behaves (threads, bindings, error texts): that needs a device. What it copies:
//  - every native call runs on a later turn, so concurrent calls interleave;
//  - withExclusiveTransactionAsync = BEGIN on a new connection, withTransactionAsync = BEGIN on the shared one;
//  - errors are only text: "Error code N: message" from a statement, the bare message from execAsync;
//  - the hazards of the native bindings: text ends at a NUL (iOS), an empty blob has no address.
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';

export interface Call { conn: 'main' | 'txn'; sql: string }
export interface ShimOptions {
  /** Runs before every native call: it can wait, or throw to make the call fail. */
  before?(c: Call): void | Promise<void>;
  /** PRAGMA max_page_count of each connection: the real SQLITE_FULL, without a full disk. */
  maxPages?(): number | undefined;
}
type Param = string | Uint8Array | null;

function bind(params: Param[]): SQLInputValue[] {
  if (!Array.isArray(params)) throw new Error('shim: pass an array');
  return params.map((p) => {
    if (p instanceof Uint8Array) {
      if (!p.byteLength) throw new Error('shim: empty blob');
      return p;
    }
    if (typeof p === 'string') return p.split('\0')[0]!;
    if (p === null) return p;
    throw new Error(`shim: unexpected ${typeof p}`);
  });
}

export class ShimConnection {
  protected readonly db: DatabaseSync;
  constructor(protected readonly file: string, protected readonly o: ShimOptions, private readonly conn: Call['conn']) {
    this.db = new DatabaseSync(file);
    const pages = o.maxPages?.();
    if (pages) this.db.exec(`PRAGMA max_page_count = ${pages}`);
  }
  private async native<T>(sql: string, text: (e: { errcode?: number; message: string }) => string, run: () => T): Promise<T> {
    await new Promise((r) => { setImmediate(r); });
    await this.o.before?.({ conn: this.conn, sql });
    try { return run(); } catch (e) {
      const x = e as { errcode?: number; message: string };
      throw Object.assign(new Error(`Calling the native function has failed\n→ Caused by: ${text(x)}`), { code: 'ERR_INTERNAL_SQLITE_ERROR' });
    }
  }
  private statement<T>(sql: string, run: () => T): Promise<T> {
    return this.native(sql, (e) => (e.errcode === undefined ? e.message : `Error code ${e.errcode & 0xff}: ${e.message}`), run);
  }
  execAsync(sql: string): Promise<void> { return this.native(sql, (e) => e.message, () => { this.db.exec(sql); }); }
  async prepareAsync(sql: string): Promise<{ executeAsync(p: Param[]): Promise<{ changes: number }>; finalizeAsync(): Promise<void>; st: StatementSync }> {
    const st = await this.statement(`prepare ${sql}`, () => this.db.prepare(sql));
    return {
      st,
      executeAsync: (p) => this.statement(sql, () => ({ changes: Number(st.run(...bind(p)).changes) })),
      finalizeAsync: () => new Promise((r) => { setImmediate(r); }),
    };
  }
  async runAsync(sql: string, p: Param[]): Promise<{ changes: number }> { return (await this.prepareAsync(sql)).executeAsync(p); }
  async getAllAsync<T>(sql: string, p: Param[]): Promise<T[]> {
    const { st } = await this.prepareAsync(sql);
    return this.statement(sql, () => st.all(...bind(p)) as T[]);
  }
  async getFirstAsync<T>(sql: string, p: Param[]): Promise<T | null> { return (await this.getAllAsync<T>(sql, p))[0] ?? null; }
  async closeAsync(): Promise<void> { await this.native('close', (e) => e.message, () => { this.db.close(); }); }
}

export class ShimDatabase extends ShimConnection {
  constructor(file: string, o: ShimOptions = {}) { super(file, o, 'main'); }
  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    try { await this.execAsync('BEGIN'); await task(); await this.execAsync('COMMIT'); } catch (e) {
      try { await this.execAsync('ROLLBACK'); } catch { /* as expo-sqlite */ }
      throw e;
    }
  }
  async withExclusiveTransactionAsync(task: (txn: ShimConnection) => Promise<void>): Promise<void> {
    const txn = new ShimConnection(this.file, this.o, 'txn');
    let error: unknown;
    try { await txn.execAsync('BEGIN'); await task(txn); await txn.execAsync('COMMIT'); } catch (e) {
      try { await txn.execAsync('ROLLBACK'); } catch { /* as expo-sqlite */ }
      error = e;
    } finally { await txn.closeAsync(); }
    if (error) throw error;
  }
}
