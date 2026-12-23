// Small shared helpers: abort, yielding to the UI, search folding, JSON objects, ids, hashes and the server's clock.

export type J = Record<string, unknown>;
/** `v` when it is a plain object, else an empty one. */
export const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : {});

/** `prefix` and `n` random base-36 characters. */
export function randomId(prefix: string, n: number): string {
  let s = prefix;
  while (s.length < prefix.length + n) s += Math.floor(Math.random() * 36).toString(36);
  return s;
}

/** A string's 32-bit FNV-1a over UTF-16 units. Stored in the library indexes and the live ids index: changing it needs
 *  a new INDEX_V (library.ts) and a new live list generation. */
export function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** The first index in [0, n) where `before(i)` is false (it holds for a prefix of the range). */
export function bisect(n: number, before: (i: number) => boolean): number {
  let lo = 0,
    hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (before(mid)) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function abortError(): Error {
  const e = new Error('Aborted');
  e.name = 'AbortError';
  return e;
}

export const isAbort = (e: unknown): boolean => !!e && (e as { name?: unknown }).name === 'AbortError';

/** Rejects when `signal` aborts first. */
export function raceAbort<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(abortError());
    signal.addEventListener('abort', onAbort);
    p.then(
      (v) => {
        signal.removeEventListener('abort', onAbort);
        resolve(v);
      },
      (e) => {
        signal.removeEventListener('abort', onAbort);
        reject(e);
      },
    );
  });
}

/** One load per key for all who wait for it, kept once it answered; a failure is asked again next time. It runs under its
 *  first caller's `signal` (undefined: under none): when that caller gives up, those still waiting load it again. */
export function kept<K, V>(
  cache: { get(k: K): Promise<V> | undefined; set(k: K, v: Promise<V>): unknown; delete(k: K): unknown },
  key: K,
  signal: AbortSignal | undefined,
  load: () => Promise<V>,
): Promise<V> {
  const asked = cache.get(key);
  if (asked && !signal) return asked; // the very promise kept: store.forget compares it
  if (asked)
    return asked.catch((e: unknown) => {
      if (signal!.aborted || !isAbort(e)) throw e;
      return kept(cache, key, signal, load);
    });
  const p = load();
  cache.set(key, p);
  p.then(undefined, () => cache.delete(key));
  return p;
}

/** A controller that aborts with `parent` (AbortSignal.any is missing on Chromium 68). `done()` detaches it. */
export function childController(parent: AbortSignal): { controller: AbortController; done: () => void } {
  const controller = new AbortController();
  const onAbort = (): void => controller.abort();
  if (parent.aborted) controller.abort();
  else parent.addEventListener('abort', onAbort);
  return { controller, done: () => parent.removeEventListener('abort', onAbort) };
}

/** A copy of `s` that keeps nothing else alive. Engines share a substring's characters with the text it was cut from,
 *  so a value a parser keeps from a 16 KB piece of a body would hold that whole piece, and a list of them the body. */
export const own = (s: string): string => ` ${s}`.slice(1);

const MARKS_RE = /[\u0300-\u036f]/g;
const PUNCT_RE =
  /[\s|:;,.!?'"`()[\]{}<>/\\_\-+*#@&=~^\u00a1\u00ab\u00b7\u00bb\u00bf\u2010-\u2015\u2018-\u201f\u2022\u2026]+/g;

/** Text as search compares it: lower case, no accents, punctuation as spaces, trimmed; every script is kept
 *  ('IT| Telé-Giornale' → 'it tele giornale'). The query and what it is compared with must both go through it. */
export function foldText(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(MARKS_RE, '').replace(PUNCT_RE, ' ').trim();
}

const SLICE_MS = 12;

/**
 * Returns `tick()`: call it often inside heavy loops. After ~12 ms of work it yields one macrotask, so a slow TV keeps
 * handling keys and frames while a sync parses tens of megabytes. Throws on abort.
 */
export function pacer(signal: AbortSignal): () => Promise<void> {
  let since = Date.now();
  return async () => {
    if (signal.aborted) throw abortError();
    if (Date.now() - since < SLICE_MS) return;
    await new Promise<void>((r) => {
      setTimeout(r, 0);
    });
    since = Date.now();
    if (signal.aborted) throw abortError();
  };
}

/** The server's clock, from player_api server_info: IANA zone, fixed offset and the device clock skew. */
export interface ServerClock {
  tz?: string;
  offsetMin: number;
  /** Server epoch − device clock, ms. */
  skewMs: number;
}

export function serverClock(timeNow: unknown, timestampNow: unknown, tz: unknown, deviceNowMs: number): ServerClock {
  const ts = Number(timestampNow);
  const clock: ServerClock = { offsetMin: 0, skewMs: ts > 0 ? ts * 1000 - deviceNowMs : 0 };
  if (typeof tz === 'string' && tz.trim()) clock.tz = tz.trim();
  const m =
    typeof timeNow === 'string'
      ? /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(timeNow.trim())
      : null;
  if (m && ts > 0) {
    const localAsUtc = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +(m[6] ?? 0)) / 1000;
    clock.offsetMin = Math.round((localAsUtc - ts) / 900) * 15;
  }
  return clock;
}

const formatters = new Map<string, Intl.DateTimeFormat | null>();

function formatterFor(tz: string): Intl.DateTimeFormat | null {
  let f = formatters.get(tz);
  if (f !== undefined) return f;
  try {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    if (typeof f.formatToParts !== 'function') f = null;
  } catch (_e) {
    f = null;
  }
  formatters.set(tz, f);
  return f;
}

export const pad = (n: number): string => (n < 10 ? `0${n}` : String(n));

/** `YYYY-MM-DD:HH-MM` in the server's local time (its IANA zone when the runtime knows it, else the fixed offset). */
export function timeshiftStart(epochSec: number, clock: ServerClock): string {
  const f = clock.tz ? formatterFor(clock.tz) : null;
  let y: number, mo: number, d: number, h: number, mi: number;
  if (f) {
    const p: Record<string, number> = {};
    for (const part of f.formatToParts(new Date(epochSec * 1000)))
      if (part.type !== 'literal') p[part.type] = Number(part.value);
    y = p.year ?? 0;
    mo = p.month ?? 0;
    d = p.day ?? 0;
    mi = p.minute ?? 0;
    // Engines without hourCycle render midnight as 24.
    h = p.hour === 24 ? 0 : (p.hour ?? 0);
  } else {
    const t = new Date((epochSec + clock.offsetMin * 60) * 1000);
    y = t.getUTCFullYear();
    mo = t.getUTCMonth() + 1;
    d = t.getUTCDate();
    h = t.getUTCHours();
    mi = t.getUTCMinutes();
  }
  return `${y}-${pad(mo)}-${pad(d)}:${pad(h)}-${pad(mi)}`;
}
