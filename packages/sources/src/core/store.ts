// Storage of one source: kv values under `src:<id>:<name>`, secrets under `source:<id>[:<name>]`. Neither store can list
// keys, so every name written is recorded in `src:<id>:keys` (`#<name>` a secret, `*<name>` a paged list) and
// removeSource can wipe them all. Also the in-memory state shared by every Source object of the same id (caches, the
// running sync).
import { lru, platform } from '@monktv/platform';
import type { Lru } from '@monktv/platform/types';
import { SourceError } from '../types';
import type { SourceErrorReason } from '../types';
import { unblock } from './http';
import { abortError, pacer, shared } from './util';

const MANIFEST = 'keys';
/** The user's guide shift of a source (minutes), stored under it: a new link for the source keeps it. */
export const GUIDE_SHIFT = 'guideShift';
const kvKey = (id: string, name: string): string => `src:${id}:${name}`;
const secretKey = (id: string, name: string): string => (name ? `source:${id}:${name}` : `source:${id}`);

export interface State {
  names?: Promise<Set<string>>;
  /** Removed: every later write is refused. */
  gone: boolean;
  sync?: Promise<void>;
  /** Aborts the running sync. */
  stop?: AbortController;
  cache: Map<string, Promise<unknown>>;
  /** The keys memoRecent keeps, the oldest forgotten. */
  recent?: Lru<string, true>;
}
const states = new Map<string, State>();
/** Removed ids: a find or a stream still running must not write them back. */
const removed = new Set<string>();

export function state(id: string): State {
  let s = states.get(id);
  if (!s) states.set(id, (s = { gone: removed.has(id), cache: new Map() }));
  return s;
}

function names(id: string): Promise<Set<string>> {
  const s = state(id);
  return s.names || (s.names = platform.kv.get<string[]>(kvKey(id, MANIFEST)).then((l) => new Set(l ?? [])));
}

/** Where names go instead of the manifest: a sync worker's go to the page, the manifest's only writer (core/thread). */
let recorder: ((id: string, name: string) => Promise<void>) | undefined;
export function recordVia(f: typeof recorder): void {
  recorder = f;
}

/** Adds a name to the manifest before its value is written, so a wipe finds it. */
export async function record(id: string, name: string): Promise<void> {
  if (state(id).gone) throw abortError();
  const set = await names(id);
  if (set.has(name)) return;
  set.add(name);
  await (recorder ? recorder(id, name) : platform.kv.set(kvKey(id, MANIFEST), Array.from(set)));
}

export function kvGet<T>(id: string, name: string): Promise<T | undefined> {
  return platform.kv.get<T>(kvKey(id, name));
}

export async function kvSet(id: string, name: string, value: unknown): Promise<void> {
  await record(id, name);
  await platform.kv.set(kvKey(id, name), value);
}

/** Weight of a stored page: about 1000 rows of a list (a row weighs 1 by default, so a page never holds more). Every kv value is one JSON text,
 *  made and read in one task: a list of hundreds of thousands of rows was one task of over a second at 6x CPU
 *  throttle (seconds on an old TV); a page takes a few milliseconds. */
export const PAGE = 1000;
/** Where a list is (under `<name>#`): generation `g` keeps its `n` pages in slot g % 2 (`<name>#<slot>.<i>`); `n` is
 *  absent before the first complete write. The other slot may still hold `o` pages of a write that did not finish. */
interface Pages {
  g: number;
  n?: number;
  o: number;
}
const pagesKey = (id: string, name: string): string => kvKey(id, `${name}#`);
const pageKey = (id: string, name: string, g: number, i: number): string => kvKey(id, `${name}#${g % 2}.${i}`);

/** The rows of page `i` alone of a list stored by kvSetRows (a weight of Infinity stores each row as its own page);
 *  undefined when there is none. */
export async function kvCurrentPage<T>(id: string, name: string, i: number): Promise<T[] | undefined> {
  const p = await platform.kv.get<Pages>(pagesKey(id, name));
  if (!p || p.n === undefined || i >= p.n) return undefined;
  return platform.kv.get<T[]>(pageKey(id, name, p.g, i));
}

/** Generation of a list stored whole before lists were paged: read in pages of PAGE rows. */
const WHOLE = -1;

/** Reads a stored list page by page with yields between, keeping none: `each` gets every page (at most PAGE rows)
 *  and its number; a sync that ends meanwhile starts it over at page 0 with the new list. Gives the list's generation
 *  for kvGetPage, undefined when none was stored completely. */
export async function kvEachPage<T>(
  id: string,
  name: string,
  each: (rows: T[], page: number) => void,
): Promise<number | undefined> {
  const tick = pacer(new AbortController().signal);
  for (;;) {
    const p = await platform.kv.get<Pages>(pagesKey(id, name));
    if (!p || p.n === undefined) {
      const whole = await kvGet<T[]>(id, name);
      const now = await platform.kv.get<Pages>(pagesKey(id, name));
      if (now && now.n !== undefined) continue;
      if (!Array.isArray(whole)) return undefined;
      for (let i = 0; i * PAGE < whole.length; i++) each(whole.slice(i * PAGE, (i + 1) * PAGE), i);
      return WHOLE;
    }
    let ok = true;
    for (let i = 0; ok && i < p.n; i++) {
      await tick();
      const page = await platform.kv.get<T[]>(pageKey(id, name, p.g, i));
      if (page) each(page, i);
      else ok = false;
    }
    const now = await platform.kv.get<Pages>(pagesKey(id, name));
    if (!now) return undefined;
    if (now.g === p.g) return ok ? p.g : undefined;
  }
}

/** Page `i` of generation `g` (see kvEachPage); undefined once a sync has replaced the list. */
export async function kvGetPage<T>(id: string, name: string, g: number, i: number): Promise<T[] | undefined> {
  if (g === WHOLE) {
    const whole = await kvGet<T[]>(id, name);
    return Array.isArray(whole) ? whole.slice(i * PAGE, (i + 1) * PAGE) : undefined;
  }
  const page = await platform.kv.get<T[]>(pageKey(id, name, g, i));
  const now = await platform.kv.get<Pages>(pagesKey(id, name));
  return page && now && now.g === g ? page : undefined;
}

/** Where each page of `rows` ends (kvSetRows' cut): a page closes once its rows weigh PAGE. */
export function pageEnds<T>(rows: readonly T[], weight: (row: T) => number = () => 1): number[] {
  const ends: number[] = [];
  for (let i = 0, w = 0; i < rows.length; i++) {
    w += weight(rows[i]!);
    if (w >= PAGE || i === rows.length - 1) {
      ends.push(i + 1);
      w = 0;
    }
  }
  return ends;
}

/** Stores a list page by page with yields between; `weight` sizes a row that is bigger than most (one with many
 *  programmes or episodes). The new pages go to the slot not in use and the list switches to them only once all are
 *  written, so a write that is aborted or fails keeps the previous list whole; the list is stored twice until then.
 *  Where storage is full (a TV engine gives a site a few MB: ~9 on a VIDAA U6) the previous list goes at the first
 *  refused write, which is then made again: the list is stored once, and none is until this one is complete.
 *  One write of a list at a time: a source has one sync per app. Two tabs syncing the same source at the same moment
 *  are not guarded and could mix their pages. `each` sees every page as it is written. Gives the new generation. */
export async function kvSetRows<T>(
  id: string,
  name: string,
  rows: T[],
  signal: AbortSignal,
  weight: (row: T) => number = () => 1,
  each?: (rows: T[], page: number) => void,
): Promise<number> {
  await record(id, `*${name}`);
  const tick = pacer(signal);
  const ends = pageEnds(rows, weight);
  const key = pagesKey(id, name);
  const p = (await platform.kv.get<Pages>(key)) ?? { g: 0, o: 0 };
  const g = p.g + 1,
    n = ends.length;
  let old = p.n ?? 0;
  let freed = false;
  /** A write storage refused for room: the previous list goes, once (any other failure ends the write). */
  const free = async (e: unknown): Promise<void> => {
    if (freed || (e as { name?: unknown } | null)?.name !== 'QuotaExceededError') throw e;
    freed = true;
    for (let i = 0; i < old; i++) await platform.kv.del(pageKey(id, name, p.g, i));
    old = 0;
    // No complete list until this one is; its pages stay counted.
    await platform.kv.set(key, { g: p.g, o: Math.max(n, p.o) });
  };
  // Pages are counted before they exist, so a wipe finds every one even if this write stops halfway.
  if (n > p.o) await platform.kv.set(key, { ...p, o: n }).catch(free);
  for (let i = 0; i < n; i++) {
    await tick();
    const page = rows.slice(i ? ends[i - 1] : 0, ends[i]);
    each?.(page, i);
    const at = pageKey(id, name, g, i);
    await platform.kv.set(at, page).catch(async (e: unknown) => {
      await free(e);
      await platform.kv.set(at, page);
    });
  }
  for (let i = n; i < p.o; i++) await platform.kv.del(pageKey(id, name, g, i));
  await platform.kv.set(key, { g, n, o: old });
  for (let i = 0; i < old; i++) await platform.kv.del(pageKey(id, name, p.g, i));
  await platform.kv.set(key, { g, n, o: 0 });
  await platform.kv.del(kvKey(id, name));
  return g;
}

/** The generation of a list stored by kvSetRows (WHOLE for one stored whole before lists were paged: kvGetPage reads
 *  it in pages), undefined when none is stored. */
export async function kvRowsGen(id: string, name: string): Promise<number | undefined> {
  const p = await platform.kv.get<Pages>(pagesKey(id, name));
  if (p && p.n !== undefined) return p.g;
  return Array.isArray(await kvGet<unknown>(id, name)) ? WHOLE : undefined;
}

async function delRows(id: string, name: string): Promise<void> {
  const p = await platform.kv.get<Pages>(pagesKey(id, name));
  if (!p) return;
  for (let i = 0; i < (p.n ?? 0); i++) await platform.kv.del(pageKey(id, name, p.g, i));
  for (let i = 0; i < p.o; i++) await platform.kv.del(pageKey(id, name, p.g + 1, i));
  await platform.kv.del(pagesKey(id, name));
}

/** Secrets are JSON. `name` '' is the source's main secret. */
export async function secretGet<T>(id: string, name = ''): Promise<T | undefined> {
  const raw = await platform.secrets.get(secretKey(id, name));
  if (raw === undefined) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch (_e) {
    return undefined;
  }
}

export async function secretSet(id: string, value: unknown, name = ''): Promise<void> {
  await record(id, `#${name}`);
  await platform.secrets.set(secretKey(id, name), JSON.stringify(value));
}

/** Credentials taken out of stored links (`core/url` seal): value → reference, its index. Loaded once per source and
 *  only ever appended to, so references in rows stored before stay valid. */
export function sealTable(id: string): Promise<Map<string, number>> {
  return memo(id, 'vals', async () => {
    const t = new Map<string, number>();
    ((await secretGet<string[]>(id, 'vals')) ?? []).forEach((v, i) => t.set(v, i));
    return t;
  });
}

/** Stores the table; the rows that refer to it are saved after it. */
export function saveSealTable(id: string, t: Map<string, number>): Promise<void> {
  return secretSet(id, Array.from(t.keys()), 'vals');
}

/** The source's main secret (its login or link), read once; a SourceError (`reason`, `missing`) when none is stored. */
export async function saved<T>(id: string, reason: SourceErrorReason, missing: string): Promise<T> {
  const v = await memo(id, 'saved', () => secretGet<T>(id));
  if (!v) throw new SourceError(reason, missing);
  return v;
}

/** Stores the user's guide link in the source's main secret (`url` '' removes it): the next sync reads it. */
export async function setEpg(id: string, s: { epg?: string }, url: string): Promise<void> {
  const next = { ...s };
  if (url) next.epg = url;
  else delete next.epg;
  await secretSet(id, next);
  forget(id, 'saved');
}

/** Stops the running sync, then deletes every stored value of a source and forgets its in-memory state. With `reuse`
 *  the id may be saved again (the source is being replaced). */
export async function wipe(id: string, reuse = false): Promise<void> {
  removed.add(id);
  const s = state(id);
  s.gone = true;
  if (s.stop) s.stop.abort();
  if (s.sync) await s.sync.then(undefined, () => undefined);
  const set = await names(id);
  for (const n of Array.from(set)) {
    if (n.charAt(0) === '#') await platform.secrets.del(secretKey(id, n.slice(1)));
    else if (n.charAt(0) === '*') await delRows(id, n.slice(1));
    else await platform.kv.del(kvKey(id, n));
  }
  await platform.secrets.del(secretKey(id, ''));
  await platform.kv.del(kvKey(id, MANIFEST));
  unblock(id);
  forget(id);
  states.delete(id);
  if (reuse) removed.delete(id);
}

/** Loads once per source and key; `forget` drops it after a sync wrote new data. A `load` that ends with its caller's
 *  signal needs that `signal`: the others waiting for it then load again instead of failing with it. */
export function memo<T>(id: string, key: string, load: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const s = state(id),
    c = s.cache;
  const kept = c.get(key) as Promise<T> | undefined;
  if (kept) return signal ? shared(kept, signal, () => memo(id, key, load, signal)) : kept;
  const p = load();
  c.set(key, p);
  p.then(undefined, () => c.delete(key));
  return p;
}

/** Titles whose answers a source keeps (a series' episodes, an add-on's streams and subtitles): Back to a title or
 *  the player's list shows them at once. */
const RECENT = 10;

/** `memo` of a title's answer: past RECENT titles of the source, the oldest one's is forgotten. */
export function memoRecent<T>(id: string, key: string, load: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const s = state(id);
  (s.recent || (s.recent = lru(RECENT, { drop: (k) => forget(id, k) }))).set(key, true);
  return memo(id, key, load, signal);
}

/** Drops one cached value (only while it is still `only`, when given), or all of a source. */
export function forget(id: string, key?: string, only?: Promise<unknown>): void {
  const s = state(id);
  if (key !== undefined && only && s.cache.get(key) !== only) return;
  if (key === undefined) s.cache.clear();
  else s.cache.delete(key);
}
