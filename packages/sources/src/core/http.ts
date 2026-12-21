// The only way this package talks to servers. IPTV panels ban clients that send bursts, so each server (its origin)
// serves one request at a time, and background requests start a little apart. When a server refuses a login or asks
// for a pause, the source that asked leaves it alone for a while; a request the user is waiting for always goes through.
// GETs stay simple requests (no headers where browser rules apply), so CORS needs no preflight unless a kind asks.
import { platform } from '@monktv/platform';
import { SourceError } from '../types';
import type { SourceErrorReason } from '../types';
import { byteMeter } from './progress';
import { parseUrl } from './url';
import { abortError, pacer, raceAbort } from './util';

/** The least time between two request starts on one server, ms. Read on every request, so tests can shorten it. */
export const spacing = { ms: 200 };
const HEAD_TIMEOUT_MS = 20_000;
const BODY_IDLE_MS = 30_000;
const CHUNK_MAX = 16 * 1024;
/** The largest body readAll reads. */
const BODY_MAX = 32 * 1024 * 1024;
/** How long a refused login keeps the source away from that server. */
const LOGIN_REFUSED_MS = 5 * 60_000;
/** How long a "slow down" (429/503) keeps the source away: its Retry-After, kept between the bounds. */
const PAUSE_SHORTEST_MS = 30_000;
const PAUSE_LONGEST_MS = 15 * 60_000;
const PAUSE_UNSAID_MS = 60_000;

export interface GetOptions {
  signal: AbortSignal;
  /** The source asking (its id). A server's refusal keeps away only this scope; none is the empty scope. */
  scope?: string;
  /** The user is waiting (adding a source, Play): an earlier refusal does not stop it and it is not spaced. It still
   *  waits for the request in progress on that server. */
  force?: boolean;
  /** Time allowed for the response head, ms. */
  timeout?: number;
  /** Sent only where the platform allows request headers, unless `preflight`. */
  headers?: Record<string, string>;
  /** Send `headers` on web too: the server must allow them in a CORS preflight. */
  preflight?: boolean;
  /** POSTs this JSON text instead of a GET. */
  body?: string;
  /** Do not follow redirects: the 3xx is the result (for requests whose identity must not reach another origin). */
  redirect?: 'manual';
  /** Hears the body's bytes as they arrive, and its length when it can be trusted (core/progress byteMeter). */
  onBytes?: (received: number, size?: number) => void;
}

export interface Body {
  /** Next chunk (at most 16 KB, see `bounded`), or undefined at the end. Fails as 'unreachable' when nothing arrives
   *  for 30 s. */
  read(): Promise<Uint8Array | undefined>;
  cancel(): void;
}

export interface Res {
  status: number;
  ok: boolean;
  /** Final URL after redirects. */
  url: string;
  header(name: string): string | null;
  body: Body;
}

/** One server's line: whether a request holds it, who waits for it in arrival order, and when the last one started. */
interface Server {
  busy: boolean;
  waiting: (() => void)[];
  startedAt: number;
}
const servers = new Map<string, Server>();

/** What a server said no to, by scope then origin. Kept in memory only: a reload forgets it. */
interface Refusal {
  until: number;
  reason: SourceErrorReason;
}
const refusals = new Map<string, Map<string, Refusal>>();

/** Fails at once when this scope's last answer from the server told it to stay away and that time has not passed. */
function honourRefusal(scope: string, origin: string): void {
  const byServer = refusals.get(scope);
  const r = byServer?.get(origin);
  if (!byServer || !r) return;
  const left = r.until - Date.now();
  if (left <= 0) {
    byServer.delete(origin);
    if (!byServer.size) refusals.delete(scope);
    return;
  }
  if (r.reason === 'auth') throw new SourceError('auth', 'The server refused the login recently.');
  throw new SourceError(r.reason, `The server asked to wait. Try again in ${Math.ceil(left / 1000)} s.`);
}

/** Remembers a refused login (401/403) or a request to slow down (429/503); a newer answer replaces an older one. */
function noteRefusal(scope: string, origin: string, status: number, retryAfter: string | null): void {
  let r: Refusal;
  if (status === 401 || status === 403) r = { until: Date.now() + LOGIN_REFUSED_MS, reason: 'auth' };
  else if (status === 429 || status === 503) r = { until: Date.now() + pauseFor(retryAfter), reason: 'unreachable' };
  else return;
  let byServer = refusals.get(scope);
  if (!byServer) refusals.set(scope, (byServer = new Map()));
  byServer.set(origin, r);
}

/** Retry-After in ms: whole seconds or an HTTP date. Kept within bounds so a typo cannot lock a source out for days,
 *  nor let it come back in a second. */
function pauseFor(header: string | null): number {
  const text = (header ?? '').trim();
  const asked = /^\d+$/.test(text)
    ? Number(text) * 1000
    : /[a-z]/i.test(text)
      ? Date.parse(text) - Date.now()
      : Number.NaN;
  if (Number.isNaN(asked)) return PAUSE_UNSAID_MS;
  return asked < PAUSE_SHORTEST_MS ? PAUSE_SHORTEST_MS : asked > PAUSE_LONGEST_MS ? PAUSE_LONGEST_MS : asked;
}

/** Gives the server to the first request waiting for it, or marks it free. */
function passOn(server: Server): void {
  const next = server.waiting.shift();
  if (next) next();
  else server.busy = false;
}

/**
 * Waits for this request's turn on the server, then for the spacing, and returns the function that frees the server
 * for the next one in line (safe to call more than once). An abort while waiting rejects and leaves the line, so
 * whoever is behind still waits only for those ahead of it.
 */
async function takeTurn(origin: string, signal: AbortSignal, force: boolean): Promise<() => void> {
  if (signal.aborted) throw abortError();
  let server = servers.get(origin);
  if (!server) servers.set(origin, (server = { busy: false, waiting: [], startedAt: -Infinity }));
  const line = server;
  if (!line.busy) line.busy = true;
  else {
    let given = false;
    let wake!: () => void;
    const turn = new Promise<void>((resolve) => {
      wake = () => {
        given = true;
        resolve();
      };
    });
    line.waiting.push(wake);
    try {
      await raceAbort(turn, signal);
    } catch (e) {
      // Given the server just as the abort came: hand it on. Still in line: step out of it.
      if (given) passOn(line);
      else line.waiting.splice(line.waiting.indexOf(wake), 1);
      throw e;
    }
  }
  let holding = true;
  const free = (): void => {
    if (!holding) return;
    holding = false;
    passOn(line);
  };
  // Never more than one spacing: a device clock set back must not stall the server.
  const gap = force ? 0 : Math.min(spacing.ms, line.startedAt + spacing.ms - Date.now());
  if (gap > 0) {
    try {
      await raceAbort(new Promise<void>((r) => setTimeout(r, gap)), signal);
    } catch (e) {
      free();
      throw e;
    }
  }
  // A forced request counts as a start too: the background request after it is spaced from it.
  line.startedAt = Date.now();
  return free;
}

/** One request per server and the refusals, for every request of this package. A sync worker borrows the page's
 *  (core/thread), so the rules hold across both. */
export interface Lane {
  /** The refusal check (unless forced), then the server's turn; gives the function that frees it. A refused request
   *  is not queued and does not count as a start: nothing reaches the server. */
  enter(scope: string, origin: string, force: boolean, signal: AbortSignal): Promise<() => void>;
  /** Hears every answer's status, forced or not: 401/403/429/503 keep the scope away from the server. */
  note(scope: string, origin: string, status: number, retryAfter: string | null): void;
}

export const localLane: Lane = {
  async enter(scope, origin, force, signal) {
    if (!force) honourRefusal(scope, origin);
    return takeTurn(origin, signal, force);
  },
  note: noteRefusal,
};
let lane = localLane;
export function useLane(l: Lane): void {
  lane = l;
}

const pageIsHttps = (): boolean => {
  const loc = (globalThis as { location?: { protocol?: string } }).location;
  return !!loc && loc.protocol === 'https:';
};

/** The SourceError for an HTTP status that is not 2xx. */
export function statusError(status: number): SourceError {
  if (status === 401 || status === 403)
    return new SourceError('auth', `The server refused the login (HTTP ${status}).`);
  if (status === 404 || status === 410)
    return new SourceError('not-a-source', `Nothing was found at this address (HTTP ${status}).`);
  return new SourceError('unreachable', `The server answered HTTP ${status}.`);
}

/** Errors of a server that did not answer in time (isTimeout). */
const timeouts = new WeakSet<Error>();
function timeoutError(detail: string): SourceError {
  const e = new SourceError('unreachable', detail);
  timeouts.add(e);
  return e;
}
/** The server did not answer, or stopped sending, in time. */
export const isTimeout = (e: unknown): boolean => e instanceof Error && timeouts.has(e);

export async function get(url: string, o: GetOptions): Promise<Res> {
  const u = parseUrl(url);
  if (!u || (u.scheme !== 'http' && u.scheme !== 'https'))
    throw new SourceError('not-a-source', 'This is not an http or https address.');
  const web = platform.webSecurity;
  if (web && u.scheme === 'http' && pageIsHttps())
    throw new SourceError('blocked-here', 'An https page cannot reach an http:// server. Open the app over http://.');
  const scope = o.scope ?? '';
  let free = (): void => undefined;

  const ac = new AbortController();
  // After the head, an abort also cancels the body: a caller that stops reading must not hold the lane.
  let stop = (): void => ac.abort();
  const onAbort = (): void => stop();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let res: Response;
  try {
    free = await lane.enter(scope, u.origin, !!o.force, o.signal);
    o.signal.addEventListener('abort', onAbort);
    timer = setTimeout(() => {
      timedOut = true;
      ac.abort();
    }, o.timeout ?? HEAD_TIMEOUT_MS);
    const init: RequestInit = { method: o.body === undefined ? 'GET' : 'POST', credentials: 'omit', signal: ac.signal };
    if (o.headers && (!web || o.preflight)) init.headers = o.headers;
    if (o.body !== undefined) {
      init.body = o.body;
      init.headers = Object.assign({ 'Content-Type': 'application/json' }, init.headers);
    }
    // Every URL may carry a login (player_api, get.php, xmltv.php, an add-on's link, ApiKey on web): none is kept in
    // the HTTP cache or sent as a Referer. (whatwg-fetch, webOS 3's fetch, adds `_=<time>` to the query for it.)
    init.cache = 'no-store';
    init.referrerPolicy = 'no-referrer';
    if (o.redirect) init.redirect = o.redirect;
    res = await platform.fetch(url, init);
  } catch (e) {
    free();
    o.signal.removeEventListener('abort', onAbort);
    if (o.signal.aborted) throw abortError();
    if (timedOut) throw timeoutError('The server did not answer in time.');
    if (e instanceof SourceError) throw e;
    // Browsers report CORS refusals and unreachable servers alike.
    throw platform.cors
      ? new SourceError('blocked-here', 'The server could not be reached, or it does not allow this app (CORS).')
      : new SourceError('unreachable', 'The server could not be reached.');
  } finally {
    clearTimeout(timer);
  }

  const status = res.status;
  // Forced or not, the answer is remembered: the background requests of this scope then leave the server alone.
  lane.note(scope, u.origin, status, res.headers.get('retry-after'));
  const end = (): void => {
    free();
    o.signal.removeEventListener('abort', onAbort);
  };
  const raw = res.body ? res.body.getReader() : undefined;
  let gotWhole = false;
  let ended = false;
  const cancel = (): void => {
    if (ended) return;
    ended = true;
    end();
    if (raw) raw.cancel().then(undefined, () => undefined);
    ac.abort();
  };
  stop = cancel;
  const finalUrl = res.url || url;
  if (web && /^http:/i.test(finalUrl) && pageIsHttps()) {
    cancel();
    throw new SourceError('blocked-here', 'The server redirects to http://, which an https page cannot reach.');
  }
  const ok = status >= 200 && status < 300;
  const count =
    ok &&
    o.onBytes &&
    byteMeter(
      res.headers.get('content-length'),
      res.headers.get('content-encoding'),
      res.type !== 'cors' && res.type !== 'opaque',
      o.onBytes,
    );
  const body: Body = {
    async read() {
      if (ended) return undefined;
      let idle: ReturnType<typeof setTimeout> | undefined;
      try {
        const next = raw
          ? raw.read().then((r) => (r.done ? undefined : r.value))
          : gotWhole
            ? Promise.resolve(undefined)
            : ((gotWhole = true), res.arrayBuffer().then((b) => (b.byteLength ? new Uint8Array(b) : undefined)));
        const stalled = new Promise<never>((_r, reject) => {
          idle = setTimeout(() => reject(timeoutError('The server stopped sending data.')), BODY_IDLE_MS);
        });
        const chunk = await raceAbort(Promise.race([next, stalled]), o.signal);
        if (chunk === undefined) {
          ended = true;
          end();
        } else if (count) count(chunk);
        return chunk;
      } catch (e) {
        cancel();
        if (o.signal.aborted) throw abortError();
        throw e instanceof SourceError ? e : new SourceError('unreachable', 'The connection broke while reading.');
      } finally {
        clearTimeout(idle);
      }
    },
    cancel,
  };
  if (!ok) cancel();
  return {
    status,
    ok,
    url: finalUrl,
    header: (n) => res.headers.get(n),
    body: bounded(body),
  };
}

/**
 * The same bytes in chunks of at most 16 KB (views, no copies). A reader slower than the network gets chunks of
 * megabytes from the browser; a parser works through a whole chunk before it yields, which held a slow TV for
 * seconds per chunk. Small chunks keep each piece of work short.
 */
export function bounded(body: Body): Body {
  let rest: Uint8Array | undefined;
  return {
    async read() {
      const c = rest ?? (await body.read());
      if (!c || c.length <= CHUNK_MAX) {
        rest = undefined;
        return c;
      }
      rest = c.subarray(CHUNK_MAX);
      return c.subarray(0, CHUNK_MAX);
    },
    cancel() {
      rest = undefined;
      body.cancel();
    },
  };
}

/** Forgets every refusal remembered for exactly this scope, on all servers: its source was replaced or removed, so a
 *  new login deserves a fresh try. */
export function unblock(scope: string): void {
  refusals.delete(scope);
}

/** Reads `body` as text piece by piece, yielding between chunks (pacer); `onText` returning false stops there and
 *  cancels the body. The decoder's tail is given at the end. Any throw cancels the body before it is rethrown. */
export async function eachText(
  body: Body,
  signal: AbortSignal,
  onText: (text: string) => boolean | void,
  dec = new TextDecoder('utf-8'),
): Promise<void> {
  const tick = pacer(signal);
  try {
    for (let c = await body.read(); c; c = await body.read()) {
      const go = onText(dec.decode(c, { stream: true }));
      await tick();
      if (go === false) return body.cancel();
    }
    const tail = dec.decode();
    if (tail) onText(tail);
  } catch (e) {
    body.cancel();
    throw e;
  }
}

/** Reads a whole body; past 32 MB (BODY_MAX) it cancels and fails. */
export async function readAll(body: Body): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let n = 0;
  for (let c = await body.read(); c; c = await body.read()) {
    parts.push(c);
    n += c.length;
    if (n > BODY_MAX) {
      body.cancel();
      throw new SourceError('not-a-source', 'The answer is far larger than expected.');
    }
  }
  return concat(parts, n);
}

/** `parts` in one array of `n` bytes. */
export function concat(parts: readonly Uint8Array[], n: number): Uint8Array {
  const out = new Uint8Array(n);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

/** GET → JSON. Non-2xx and non-JSON answers become SourceErrors. */
export async function getJson(url: string, o: GetOptions): Promise<unknown> {
  const res = await get(url, o);
  if (!res.ok) throw statusError(res.status);
  const text = new TextDecoder('utf-8').decode(await readAll(res.body));
  try {
    return JSON.parse(text);
  } catch (_e) {
    throw new SourceError('not-a-source', 'The server did not answer with JSON.');
  }
}

/**
 * GET of a top-level JSON array or object, streamed item by item (lists can be tens of MB). Yields between chunks.
 * Returns false when the body broke off or is not valid JSON (the items seen so far were delivered).
 */
export async function getJsonItems(url: string, o: GetOptions, onItem: (item: unknown) => void): Promise<boolean> {
  const res = await get(url, o);
  if (!res.ok) throw statusError(res.status);
  const items = jsonItems(onItem);
  try {
    await eachText(res.body, o.signal, (t) => items.write(t));
    return items.end();
  } catch (e) {
    if (e instanceof SourceError || o.signal.aborted) throw o.signal.aborted ? abortError() : e;
    return false;
  }
}

// Where jsonItems is in the text.
const START = 0; // before the top-level value
const SCALAR = 1; // the top-level value is not a container (a panel's `null`): kept, checked at the end, no items
/** A top-level value that is not a list is short; a longer one is not an answer of a list (an HTML page, say). */
const SCALAR_MAX = 1024;
const FIRST = 2; // after '[' or '{': an item, a key or the close
const KEY = 3; // after ',' in an object
const COLON = 4; // after a key
const VALUE = 5; // after ',' in an array or ':' in an object
const TOKEN = 6; // inside an item or a key
const NEXT = 7; // after an item: ',' or the close
const DONE = 8; // after the close: whitespace only

/**
 * Splits JSON text, given in pieces, into the values of its top-level array or object; each value goes to the
 * native JSON.parse, with its key ('' in an array) and depth (1 at the top). `open(key, depth)` says which object
 * values to split too, when they are arrays or objects (a list wrapped in `{"js":{"data":[…]}}`). Only the structure
 * between items is scanned here (strings are skipped with indexOf), and every piece is scanned once: an item longer
 * than a piece is kept as parts until it ends. `write` throws on invalid JSON; `end` says whether the text was complete.
 */
export function jsonItems(
  onItem: (item: unknown, key: string, depth: number) => void,
  open?: (key: string, depth: number) => boolean,
): { write(s: string): void; end(): boolean } {
  let state = START;
  let scalar = 0; // characters of a top-level value that is not a container
  const stack: boolean[] = []; // the containers open around the item: true for an object
  let object = false; // the innermost one is an object
  let name = ''; // the item's key
  let key = false; // the token is a key
  let depth = 0; // open brackets inside the token
  let inString = false;
  let escaped = false; // the last piece ended on a backslash inside a string
  let parts: string[] = []; // the token's text from earlier pieces (or the whole top-level scalar)
  const bad = (): never => {
    throw new SyntaxError('Invalid JSON');
  };
  const push = (o: boolean): void => {
    stack.push((object = o));
    name = '';
    state = FIRST;
  };
  const done = (text: string): void => {
    parts = [];
    if (key) {
      name = JSON.parse(text) as string;
      state = COLON;
    } else {
      onItem(JSON.parse(text), name, stack.length);
      state = NEXT;
    }
  };
  // Scans the token from s[i]; returns where it ends, or -1 when it goes on past this piece.
  const scan = (s: string, i: number): number => {
    const n = s.length;
    for (;;) {
      if (inString) {
        // The next quote not escaped by an odd run of backslashes (counted back to where the string's text starts
        // in this piece: a backslash that ended the last piece escaped this piece's first character).
        const lo = escaped ? i + 1 : i;
        escaped = false;
        let q = lo - 1;
        for (;;) {
          q = s.indexOf('"', q + 1);
          const e = q < 0 ? n : q;
          let b = e;
          while (b > lo && s.charCodeAt(b - 1) === 92) b--;
          if ((e - b) % 2 === 0) break;
          if (q < 0) {
            escaped = true;
            break;
          }
        }
        if (q < 0) return -1;
        inString = false;
        i = q + 1;
        if (depth === 0) return i;
      } else if (depth > 0) {
        for (; i < n; i++) {
          const c = s.charCodeAt(i);
          if (c === 34) break; // "
          if (c === 91 || c === 123) depth++; // [ {
          else if ((c === 93 || c === 125) && --depth === 0) return i + 1; // ] }
        }
        if (i >= n) return -1;
        inString = true;
        i++;
      } else {
        // A number, true, false or null: up to the next delimiter.
        for (; i < n; i++) {
          const c = s.charCodeAt(i);
          if (c === 44 || c === 93 || c === 125 || c === 32 || c === 10 || c === 13 || c === 9) return i;
        }
        return -1;
      }
    }
  };
  const write = (s: string): void => {
    const n = s.length;
    if (state === SCALAR) {
      if ((scalar += s.length) > SCALAR_MAX) bad();
      parts.push(s);
      return;
    }
    let from = 0; // where the token's text starts in this piece
    for (let i = 0; i < n;) {
      if (state === TOKEN) {
        const e = scan(s, i);
        if (e < 0) break;
        done(parts.length ? parts.join('') + s.slice(from, e) : s.slice(from, e));
        i = e;
        continue;
      }
      const c = s.charCodeAt(i);
      if (c === 32 || c === 10 || c === 13 || c === 9) {
        i++;
        continue;
      }
      if (state === START) {
        if (c !== 91 && c !== 123) {
          // Only what can start a JSON value: anything else fails at its first byte and the body is cancelled.
          if (c !== 34 && c !== 45 && !(c >= 48 && c <= 57) && c !== 116 && c !== 102 && c !== 110) bad();
          state = SCALAR;
          write(s.slice(i));
          return;
        }
        push(c === 123);
        i++;
      } else if ((state === FIRST || state === NEXT) && c === (object ? 125 : 93)) {
        stack.pop();
        object = !!stack[stack.length - 1];
        state = stack.length ? NEXT : DONE;
        i++;
      } else if (state === NEXT) {
        if (c !== 44) bad();
        state = object ? KEY : VALUE;
        if (!object) name = '';
        i++;
      } else if (state === COLON) {
        if (c !== 58) bad();
        state = VALUE;
        i++;
      } else {
        // A token starts here: a key (a string) or an item (a value), unless the item is a container to split too.
        key = object && state !== VALUE;
        if (state === DONE || (key && c !== 34) || c === 93 || c === 125 || c === 44 || c === 58) bad();
        if (!key && object && (c === 91 || c === 123) && open && open(name, stack.length)) {
          push(c === 123);
          i++;
          continue;
        }
        inString = c === 34;
        depth = c === 91 || c === 123 ? 1 : 0;
        state = TOKEN;
        from = i;
        if (inString || depth) i++;
      }
    }
    if (state === TOKEN) parts.push(from ? s.slice(from) : s);
  };
  return {
    write,
    end() {
      if (state === SCALAR) {
        JSON.parse(parts.join(''));
        return true;
      }
      return state === DONE;
    },
  };
}
