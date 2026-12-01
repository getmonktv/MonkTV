// User state (DESIGN §2.1 "Watch progress", §5.6 EPG matches, §5.7): one kv record `user`, held in memory after open,
// written through a serial queue. USER_FORMAT migrations run on load. Writes made before the stored record is loaded wait
// for it (in order), and are rejected when it cannot be read: a default record never replaces the stored one.
//
// PIN: salted SHA-256 (PinCrypto: the host's own, else Web Crypto). Without it (e.g. an insecure file:// origin on an old TV) a
// documented WEAK fallback is used: 1,000 rounds of FNV-1a over salt + pin. The parental PIN is a UI lock against
// children, not a security boundary: anyone with access to the device storage can clear it.
import type { EpisodeKey, ItemKey, RemoteId, SourceId } from '@monktv/source-core';
import { FNV0, hStr, utf8Bytes } from './bytes';
import type { Backend, GroupPrefs, ProgressEntry, UserState } from './types';

export const USER_FORMAT = 3;
const HISTORY_MAX = 200;

export interface UserRecord {
  format: number;
  favorites: string[];
  history: string[];
  progress: Record<string, ProgressEntry>;
  watched: Record<string, 1 | 0>;      // explicit marks: 1 watched, 0 explicitly unwatched
  groups: Record<string, GroupPrefs>;
  /** source → String(live rid) → XMLTV channel id. */
  epg: Record<string, Record<string, string>>;
  pin?: { algo: 'sha256' | 'fnv-weak'; salt: string; hash: string };
}

/** Migrations: index n migrates format n → n + 1. Format 0 = the unversioned record (progress as [pos, dur, at] tuples). */
export const USER_MIGRATIONS: ReadonlyArray<(r: Record<string, unknown>) => Record<string, unknown>> = [
  (r) => {
    const prog = (r.progress ?? {}) as Record<string, unknown>;
    const out: Record<string, ProgressEntry> = {};
    for (const k of Object.keys(prog)) {
      const v = prog[k];
      if (Array.isArray(v)) out[k] = { pos: Number(v[0]) || 0, dur: Number(v[1]) || 0, at: Number(v[2]) || 0 };
      else if (v && typeof v === 'object') out[k] = v as ProgressEntry;
    }
    return { ...r, progress: out, format: 1 };
  },
  (r) => ({ ...r, watched: r.watched ?? {}, epg: r.epg ?? {}, format: 2 }),
  // Format 2 keyed EPG matches by live row index, which shifts whenever the provider inserts or removes a channel. The
  // index cannot be mapped back to a rid without the generation it was taken from, so those matches are dropped; exact
  // id matches come back from the rows' epg ids and name matches from the next EPG ingest.
  (r) => ({ ...r, epg: {}, format: 3 }),
];

export function migrateUser(raw: unknown): UserRecord {
  let r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  let f = typeof r.format === 'number' ? r.format : 0;
  while (f < USER_FORMAT) { r = USER_MIGRATIONS[f]!(r); f = r.format as number; }
  return {
    format: USER_FORMAT,
    favorites: (r.favorites as string[]) ?? [], history: (r.history as string[]) ?? [],
    progress: (r.progress as UserRecord['progress']) ?? {}, watched: (r.watched as UserRecord['watched']) ?? {},
    groups: (r.groups as UserRecord['groups']) ?? {}, epg: (r.epg as UserRecord['epg']) ?? {},
    ...(r.pin ? { pin: r.pin as UserRecord['pin'] } : {}),
  };
}

/** Watched rule: pos ≥ 0.9 × dur or less than 120 s left. */
export function isWatchedProgress(p: ProgressEntry | undefined): boolean {
  if (!p || !(p.dur > 0)) return false;
  return p.pos >= 0.9 * p.dur || p.dur - p.pos < 120;
}

/** What the PIN needs; a host without Web Crypto passes its own (React Native: expo-crypto). */
export interface PinCrypto { sha256(data: Uint8Array): Promise<ArrayBuffer>; randomBytes(n: number): Uint8Array }

interface WebCrypto { subtle?: { digest(algo: string, data: Uint8Array): Promise<ArrayBuffer> }; getRandomValues?(a: Uint8Array): Uint8Array }
/** Web Crypto, when it is complete (secure contexts). */
function webCrypto(): PinCrypto | undefined {
  const c = (typeof self !== 'undefined' ? (self as unknown as { crypto?: WebCrypto }).crypto
    : typeof crypto !== 'undefined' ? (crypto as unknown as WebCrypto) : undefined);
  if (!c || !c.subtle || !c.getRandomValues) return undefined;
  const { subtle } = c;
  return { sha256: (d) => subtle.digest('SHA-256', d), randomBytes: (n) => c.getRandomValues!(new Uint8Array(n)) };
}
const hex = (b: ArrayBuffer | Uint8Array): string =>
  Array.prototype.map.call(new Uint8Array(b as ArrayBuffer), (x: number) => (x < 16 ? '0' : '') + x.toString(16)).join('');

export async function hashPin(pin: string, salt: string, algo: 'sha256' | 'fnv-weak', c: PinCrypto | undefined = webCrypto()): Promise<string> {
  if (algo === 'sha256') {
    if (!c) throw new Error('no SHA-256 here');
    return hex(await c.sha256(utf8Bytes(`${salt}:${pin}`)));
  }
  let h = FNV0;
  for (let i = 0; i < 1000; i++) h = hStr(h, `${salt}:${pin}:${i}`);
  return (h >>> 0).toString(16);
}

function newSalt(c: PinCrypto | undefined): string {
  if (c) return hex(c.randomBytes(16));
  const w = (typeof crypto !== 'undefined' ? crypto : undefined) as WebCrypto | undefined;
  const a = new Uint8Array(16);
  if (w?.getRandomValues) w.getRandomValues(a); else for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256);
  return hex(a);
}

export class KvUserState implements UserState {
  rec: UserRecord = migrateUser({});
  private fav = new Set<string>();
  private q: Promise<void> = Promise.resolve();
  private readonly subs = new Set<() => void>();
  private state: 'loading' | 'loaded' | 'failed' = 'loading';
  private loadError: unknown;
  /** Writes made while loading, in order. */
  private early: { run(): void; reject(e: unknown): void }[] = [];

  constructor(private readonly kv: Backend['kv'], private readonly crypto?: PinCrypto) {}

  async load(): Promise<void> {
    if (this.state === 'failed') this.state = 'loading';
    let raw: unknown;
    try {
      raw = await this.kv.get('user');
      this.rec = migrateUser(raw);
      this.fav = new Set(this.rec.favorites);
    } catch (e) {
      this.state = 'failed';
      this.loadError = e;
      this.early.splice(0).forEach((w) => w.reject(e));
      throw e;
    }
    this.state = 'loaded';
    const migrated = raw !== undefined && (raw as { format?: number } | null)?.format !== USER_FORMAT ? this.save() : undefined;
    this.early.splice(0).forEach((w) => w.run());
    await migrated;
  }

  /** Runs `change` (which edits `rec` and saves it) now, or once the stored record is loaded. */
  private write(change: () => Promise<void>): Promise<void> {
    if (this.state === 'loaded') return change();
    if (this.state === 'failed') return Promise.reject(this.loadError);
    return new Promise((resolve, reject) => { this.early.push({ run: () => { change().then(resolve, reject); }, reject }); });
  }

  /** A copy. */
  record(): UserRecord { return JSON.parse(JSON.stringify(this.rec)) as UserRecord; }

  private save(): Promise<void> {
    const snap = this.record();
    this.q = this.q.catch(() => undefined).then(() => this.kv.set('user', snap));
    this.subs.forEach((cb) => { try { cb(); } catch { /* listener errors are not ours */ } });
    return this.q;
  }

  favorites(): readonly ItemKey[] { return this.rec.favorites as ItemKey[]; }
  isFavorite(k: ItemKey): boolean { return this.fav.has(k); }
  setFavorite(k: ItemKey, on: boolean): Promise<void> {
    return this.write(() => {
      if (on === this.fav.has(k)) return Promise.resolve();
      if (on) { this.fav.add(k); this.rec.favorites.push(k); } else { this.fav.delete(k); this.rec.favorites = this.rec.favorites.filter((x) => x !== k); }
      return this.save();
    });
  }
  history(): readonly ItemKey[] { return this.rec.history as ItemKey[]; }
  pushHistory(k: ItemKey): Promise<void> {
    return this.write(() => {
      this.rec.history = [k, ...this.rec.history.filter((x) => x !== k)].slice(0, HISTORY_MAX);
      return this.save();
    });
  }
  progress(k: ItemKey | EpisodeKey): ProgressEntry | undefined { return this.rec.progress[k]; }
  setProgress(k: ItemKey | EpisodeKey, p: ProgressEntry): Promise<void> {
    const copy = { pos: p.pos, dur: p.dur, at: p.at };
    return this.write(() => { this.rec.progress[k] = copy; return this.save(); });
  }
  isWatched(k: ItemKey | EpisodeKey): boolean {
    const m = this.rec.watched[k];
    if (m !== undefined) return m === 1;
    return isWatchedProgress(this.rec.progress[k]);
  }
  setWatched(keys: readonly (ItemKey | EpisodeKey)[], watched: boolean): Promise<void> {
    const copy = keys.slice();
    return this.write(() => {
      for (const k of copy) this.rec.watched[k] = watched ? 1 : 0;
      return this.save();
    });
  }
  groups(source: SourceId): GroupPrefs { return this.rec.groups[source] ?? { hidden: [], renamed: {}, locked: [] }; }
  setGroups(source: SourceId, prefs: GroupPrefs): Promise<void> {
    const copy = { hidden: prefs.hidden.slice(), renamed: { ...prefs.renamed }, locked: prefs.locked.slice(),
      ...(prefs.order ? { order: prefs.order.slice() } : {}) };
    return this.write(() => { this.rec.groups[source] = copy; return this.save(); });
  }
  epgMatch(source: SourceId, rid: RemoteId): string | undefined { return this.rec.epg[source]?.[String(rid)]; }
  setEpgMatch(source: SourceId, rid: RemoteId, epgId: string | undefined): Promise<void> {
    return this.write(() => {
      const m = this.rec.epg[source] ?? (this.rec.epg[source] = {});
      if (epgId === undefined) delete m[String(rid)]; else m[String(rid)] = epgId;
      return this.save();
    });
  }
  readonly pin = {
    isSet: (): boolean => !!this.rec.pin,
    set: async (pin: string): Promise<void> => {
      const c = this.crypto ?? webCrypto();
      const algo = c ? 'sha256' as const : 'fnv-weak' as const;
      const salt = newSalt(c);
      const hash = await hashPin(pin, salt, algo, c);
      return this.write(() => { this.rec.pin = { algo, salt, hash }; return this.save(); });
    },
    verify: async (pin: string): Promise<boolean> => {
      await this.write(() => Promise.resolve()); // before the stored record is loaded there is no PIN, and any PIN would pass
      const p = this.rec.pin;
      if (!p) return true;
      const c = this.crypto ?? webCrypto();
      if (p.algo === 'sha256' && !c) return false;
      return (await hashPin(pin, p.salt, p.algo, c)) === p.hash;
    },
    clear: (): Promise<void> => this.write(() => { delete this.rec.pin; return this.save(); }),
  };
  on(cb: () => void): () => void { this.subs.add(cb); return () => { this.subs.delete(cb); }; }
}
