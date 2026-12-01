// Storage of one source: kv values under `src:<id>:<name>`, secrets under `source:<id>[:<name>]`. Neither store can list
// keys, so every name written is recorded in `src:<id>:keys` and removeSource can wipe them all. Also the in-memory
// state shared by every Source object of the same id (caches, the running sync).
import { platform } from '@monktv/platform';
import type { PlaybackState } from '@monktv/player/types';
import { unblock } from './http';
import { abortError } from './util';

const MANIFEST = 'keys';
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

async function record(id: string, name: string): Promise<void> {
  if (state(id).gone) throw abortError();
  const set = await names(id);
  if (set.has(name)) return;
  set.add(name);
  await platform.kv.set(kvKey(id, MANIFEST), Array.from(set));
}

export function kvGet<T>(id: string, name: string): Promise<T | undefined> {
  return platform.kv.get<T>(kvKey(id, name));
}

export async function kvSet(id: string, name: string, value: unknown): Promise<void> {
  await record(id, name);
  await platform.kv.set(kvKey(id, name), value);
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
    else await platform.kv.del(kvKey(id, n));
  }
  await platform.secrets.del(secretKey(id, ''));
  await platform.kv.del(kvKey(id, MANIFEST));
  unblock(id);
  states.delete(id);
  if (reuse) removed.delete(id);
}

/** Loads once per source and key; `forget` drops it after a sync wrote new data. */
export function memo<T>(id: string, key: string, load: () => Promise<T>): Promise<T> {
  const c = state(id).cache;
  let p = c.get(key) as Promise<T> | undefined;
  if (!p) {
    c.set(key, (p = load()));
    p.then(undefined, () => c.delete(key));
  }
  return p;
}

export function forget(id: string, key?: string): void {
  const c = state(id).cache;
  if (key === undefined) c.clear();
  else c.delete(key);
}

// The last stream built by any source, and when the player stopped using it (from the player's own state). A panel keeps
// counting a closed stream for several seconds, so the source that built it must allow for it right after.
let last: { id: string; used: boolean; endedAt?: number; counted: boolean } | undefined;
let watching: Promise<boolean> | undefined;

function onState(s: PlaybackState): void {
  const l = last;
  if (!l || l.endedAt !== undefined) return;
  if (s.status === 'playing' || s.status === 'paused' || s.status === 'buffering') l.used = true;
  else if (s.status !== 'opening' || l.used) {
    l.endedAt = Date.now();
    // Failed before it played: the server never counted it (a refusal, nothing answered).
    if (s.status === 'failed' && !l.used) l.counted = false;
  }
}

/** The last step of every stream(): from here the player owns that stream until its state says it stopped. */
export async function noteStreamBuilt(id: string): Promise<void> {
  if (!watching) {
    watching = import('@monktv/player').then((p) => { p.playback.subscribe(onState); }).then(() => true, () => false);
  }
  last = (await watching) ? { id, used: false, counted: true } : undefined;
}

/** Whether the server may still count the previous stream, built by this source: in use until now or stopped less than
 *  `ms` ago. */
export function mayStillCount(id: string, ms: number): boolean {
  return !!last && last.id === id && last.counted && (last.endedAt === undefined || Date.now() - last.endedAt < ms);
}
