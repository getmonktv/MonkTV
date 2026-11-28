// Persistent TTL cache with an LRU cap over Backend.kv (DESIGN §4.4). Entries live under `c:<ns>:<key>`; the LRU
// index (key → expiry, in recency order) under `c:<ns>:#`. Error responses are never cached by contract: Error
// instances (and undefined) are refused by set().
import type { Backend, TtlCache } from './types';

export const DAY = 86_400_000;

export class KvTtlCache<K extends string, V> implements TtlCache<K, V> {
  private readonly idx = new Map<string, number>();
  private loaded?: Promise<void>;
  private persistQ: Promise<void> = Promise.resolve();

  constructor(private readonly kv: Backend['kv'], private readonly ns: string, readonly cap: number,
    private readonly ttlMs: number, private readonly now: () => number) {}

  get size(): number { return this.idx.size; }

  load(): Promise<void> {
    if (!this.loaded) {
      this.loaded = this.kv.get(`c:${this.ns}:#`).then((v) => {
        if (Array.isArray(v)) for (const e of v as [string, number][]) this.idx.set(e[0], e[1]);
      }, () => undefined);
    }
    return this.loaded;
  }

  async get(k: K): Promise<V | undefined> {
    await this.load();
    const exp = this.idx.get(k);
    if (exp === undefined) return undefined;
    if (exp <= this.now()) { await this.del(k); return undefined; }
    const v = await this.kv.get(`c:${this.ns}:${k}`);
    if (v === undefined) { this.idx.delete(k); return undefined; }
    this.idx.delete(k); this.idx.set(k, exp);   // touch (persisted with the next write)
    return v as V;
  }

  async set(k: K, v: V, ttlMs = this.ttlMs): Promise<void> {
    if (v === undefined || v instanceof Error) return;
    await this.load();
    await this.kv.set(`c:${this.ns}:${k}`, v);
    this.idx.delete(k);
    this.idx.set(k, this.now() + ttlMs);
    const drop: string[] = [];
    while (this.idx.size > this.cap) {
      const oldest = this.idx.keys().next().value as string;
      this.idx.delete(oldest); drop.push(oldest);
    }
    for (const d of drop) await this.kv.del(`c:${this.ns}:${d}`);
    await this.persist();
  }

  async del(k: K): Promise<void> {
    await this.load();
    this.idx.delete(k);
    await this.kv.del(`c:${this.ns}:${k}`);
    await this.persist();
  }

  async clear(): Promise<void> {
    await this.load();
    const keys = Array.from(this.idx.keys());
    this.idx.clear();
    for (const k of keys) await this.kv.del(`c:${this.ns}:${k}`);
    await this.persist();
  }

  /** Drops the least recently used `fraction` of entries (quota recovery). Returns how many. */
  async evict(fraction = 0.5): Promise<number> {
    await this.load();
    const n = Math.ceil(this.idx.size * fraction);
    const keys = Array.from(this.idx.keys()).slice(0, n);
    for (const k of keys) { this.idx.delete(k); await this.kv.del(`c:${this.ns}:${k}`).catch(() => undefined); }
    await this.persist().catch(() => undefined);
    return keys.length;
  }

  private persist(): Promise<void> {
    const snap = Array.from(this.idx.entries());
    this.persistQ = this.persistQ.catch(() => undefined).then(() => this.kv.set(`c:${this.ns}:#`, snap));
    return this.persistQ;
  }
}
