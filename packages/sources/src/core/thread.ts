// A source's sync in a web worker, so its downloads, parsing and storing never hold the page (web and TV builds; only
// apps/web imports this subpath, so native builds carry none of it). Both ends of the protocol: the page starts a fresh
// worker for each sync (setSyncWorker) and terminates it at the sync's end, which is when memory comes back on a TV;
// the worker (serveSync) runs the sync as the page would, on the same storage. The page keeps what both must share:
// one request per server, its spacing and the refusals (it lends lane turns), the key manifest (it records the names,
// so removeSource wipes all), and its memory (it drops what each step replaced). What crosses holds no credential: the
// entry, an origin with no login, a status, a stored name, a step, progress, a SourceError's fixed text.
import { platform } from '@monktv/platform';
import { openSource } from '../index';
import { SourceError } from '../types';
import type { SourceEntry, SourceErrorReason, SyncProgress } from '../types';
import { localLane, useLane } from './http';
import { fellBack, relaySteps, synced, trials, useRemote } from './library';
import type { SyncStep } from './library';
import { forget, record, recordVia } from './store';
import { abortError, isAbort } from './util';

/** Time for a started worker to say it is ready, ms: past it, it is taken as one that cannot start. */
const READY_MS = 15_000;
/** Time for an aborted sync's worker to stop, ms: then it is terminated, and Play waits no longer. */
export const STOP_MS = 1_000;
/** A random value the page stores once and the worker reads back before it syncs: proof that both use the same
 *  storage. Once, so a full store (a TV's few MB) refuses no write before the sync, whose own writes free room. */
const PROBE = 'sources:sync';

/** A Worker, the worker's own scope, or a MessagePort in tests. */
export interface SyncWorker {
  postMessage(m: unknown): void;
  onmessage: ((e: MessageEvent) => void) | null;
  onmessageerror?: ((e: MessageEvent) => void) | null;
  onerror?: ((e: ErrorEvent) => void) | null;
  terminate?(): void;
}

/** How a sync or a write failed, as it crosses. */
type Failure = { abort: true } | { reason: SourceErrorReason; message: string } | { quota: true } | { other: true };
/** `answered`: a server answered one of the worker's requests before it failed. */
type End = { t: 'end'; answered?: boolean } & ({ ok: true } | Failure);
type ToWorker =
  | { t: 'start'; entry: SourceEntry; probe: string }
  | { t: 'abort' }
  | { t: 'go'; n: number }
  | { t: 'no'; n: number; reason: SourceErrorReason; message: string }
  | { t: 'recorded'; n: number; failed?: Failure };
type FromWorker =
  | { t: 'ready'; shared: boolean }
  | { t: 'take'; n: number; scope: string; origin: string; force: boolean }
  | { t: 'free'; n: number }
  | { t: 'note'; scope: string; origin: string; status: number; retryAfter: string | null }
  | { t: 'record'; n: number; name: string }
  | { t: 'step'; step: SyncStep }
  | { t: 'progress'; p: SyncProgress }
  | End;

const isQuota = (e: unknown): boolean => (e as { name?: unknown } | null)?.name === 'QuotaExceededError';
const failure = (e: unknown): Failure =>
  isAbort(e)
    ? { abort: true }
    : e instanceof SourceError
      ? { reason: e.reason, message: e.message }
      : isQuota(e)
        ? { quota: true }
        : { other: true };
/** The error a Failure stands for. An `other` is not rebuilt: the page falls back instead (see `ended`). */
function rebuild(f: Failure): Error {
  if ('reason' in f) return new SourceError(f.reason, f.message);
  if ('quota' in f) return Object.assign(new Error('The storage is full.'), { name: 'QuotaExceededError' });
  return 'abort' in f ? abortError() : new Error('The sync failed in its worker.');
}

/** Where a failed request of the worker may not be the server's: a page that is not http(s) (desktop, webOS, Tizen:
 *  file://) may reach other origins where its worker may not, and a browser says the same of that and of a server
 *  that is down (`blocked-here`). */
const pageNotHttp = (): boolean => !/^https?:$/.test((globalThis as { location?: Location }).location?.protocol ?? '');

/** Syncs run in a worker from `start` from now on (until one fails here, see fellBack). */
export function setSyncWorker(start: () => SyncWorker): void {
  useRemote((entry, signal, progress, here) => remoteSync(start, entry, signal, progress, here));
}

async function remoteSync(
  start: () => SyncWorker,
  entry: SourceEntry,
  signal: AbortSignal,
  progress: (p: SyncProgress) => void,
  here: () => Promise<void>,
): Promise<void> {
  const id = entry.id;
  // This sync is the source's trial (its worker reached no server last time): the app runs it only while nothing
  // plays, so the page may run it here at once if the worker reaches nothing again.
  const trial = trials.has(id);
  let probe = await platform.kv.get<string>(PROBE).catch(() => undefined);
  if (!probe) {
    probe = Math.random().toString(36).slice(2);
    try {
      await platform.kv.set(PROBE, probe);
    } catch (_e) {
      // Storage too full for it: this run syncs in the page, where a full store frees the previous list (kvSetRows).
      fellBack();
      throw abortError();
    }
  }
  if (signal.aborted) throw abortError();
  let w: SyncWorker;
  try {
    w = start();
  } catch (_e) {
    // A worker refused here (a SecurityError on file://): this run syncs in the page.
    fellBack();
    throw abortError();
  }
  return new Promise<void>((resolve, reject) => {
    /** Lane turns lent to the worker by number: waiting for the server, or held (`free`). */
    const lent = new Map<number, { ac: AbortController; free?: () => void }>();
    let over = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const post = (m: ToWorker): void => {
      if (!over) w.postMessage(m);
    };
    const ended = (m: End): void => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      for (const t of lent.values()) {
        t.ac.abort();
        t.free?.();
      }
      lent.clear();
      w.terminate?.();
      if ('ok' in m) {
        trials.delete(id);
        return resolve();
      }
      // A step may have been lost to the terminate after its list switched in storage.
      synced(id, 'live');
      synced(id, 'lists');
      if (signal.aborted || 'abort' in m) return reject(abortError());
      // No server answered the worker: one is down, or the worker may not reach it. Only the page, trying the same
      // server right after, tells which; it may not run beside a video, so this source's next sync is a trial
      // (syncPlace(id) says 'page', and the app runs it only while nothing plays), and the AbortError tells the app it
      // moved. In the trial the worker tries first: one that reaches a server now stays.
      if ('reason' in m && m.reason === 'blocked-here' && !m.answered && pageNotHttp()) {
        if (trial) return resolve(inPage(id, here));
        trials.add(id);
        return reject(abortError());
      }
      trials.delete(id);
      if ('quota' in m || 'reason' in m) return reject(rebuild(m));
      // The worker failed for a reason that is not the server's: the app syncs again, in the page.
      fellBack();
      reject(abortError());
    };
    const onAbort = (): void => {
      post({ t: 'abort' });
      for (const [n, t] of lent)
        if (!t.free) {
          lent.delete(n);
          t.ac.abort();
        }
      clearTimeout(timer);
      timer = setTimeout(() => ended({ t: 'end', abort: true }), STOP_MS);
    };
    const broke = (): void => ended({ t: 'end', other: true });
    w.onmessage = (e) => {
      if (over) return;
      const m = e.data as FromWorker;
      switch (m.t) {
        case 'ready':
          if (!m.shared) broke();
          else if (!signal.aborted) clearTimeout(timer);
          return;
        case 'take': {
          if (signal.aborted) return;
          const t: { ac: AbortController; free?: () => void } = { ac: new AbortController() };
          lent.set(m.n, t);
          localLane.enter(m.scope, m.origin, m.force, t.ac.signal).then(
            (free) => {
              if (over || lent.get(m.n) !== t) return free();
              t.free = free;
              post({ t: 'go', n: m.n });
            },
            (err: unknown) => {
              if (lent.get(m.n) !== t) return;
              lent.delete(m.n);
              if (err instanceof SourceError) post({ t: 'no', n: m.n, reason: err.reason, message: err.message });
            },
          );
          return;
        }
        case 'free': {
          const t = lent.get(m.n);
          if (!t) return;
          lent.delete(m.n);
          t.ac.abort();
          t.free?.();
          return;
        }
        case 'note':
          return localLane.note(m.scope, m.origin, m.status, m.retryAfter);
        case 'record':
          record(id, m.name).then(
            () => post({ t: 'recorded', n: m.n }),
            (err: unknown) => post({ t: 'recorded', n: m.n, failed: failure(err) }),
          );
          return;
        case 'step':
          // The worker's seal table (M3U) grew before this list was stored; the page's copy is another one.
          if (m.step !== 'lists' && m.step !== 'guide') forget(id, 'vals');
          return synced(id, m.step);
        case 'progress':
          return progress(m.p);
        case 'end':
          return ended(m);
      }
    };
    // What a worker's error says is never read: it may quote a request.
    w.onerror = (e) => {
      e.preventDefault();
      broke();
    };
    w.onmessageerror = broke;
    signal.addEventListener('abort', onAbort);
    timer = setTimeout(broke, READY_MS);
    post({ t: 'start', entry, probe });
  });
}

/** A trial's page run, right after its worker reached no server: a page that gets further (a list, or a failure that
 *  is not an outage) can reach what its worker cannot, and syncs move to the page; one that fails as an outage gives
 *  the server's failure, and the worker stays. An abort says nothing: the next sync is the trial again. */
async function inPage(id: string, here: () => Promise<void>): Promise<void> {
  try {
    await here();
  } catch (e) {
    if (isAbort(e)) throw e;
    trials.delete(id);
    if (!(e instanceof SourceError && (e.reason === 'blocked-here' || e.reason === 'unreachable'))) fellBack();
    throw e;
  }
  trials.delete(id);
  fellBack();
}

/** The worker's side: syncs the source the page names, lending its requests and names to the page. */
export function serveSync(port: SyncWorker): void {
  const post = (m: FromWorker): void => port.postMessage(m);
  const ac = new AbortController();
  let last = 0;
  let answered = false;
  /** What the page is asked by number (a lane turn, a name), waiting for its answer. */
  const asked = new Map<number, (a: Extract<ToWorker, { n: number }>) => void>();
  useLane({
    enter: (scope, origin, force, signal) =>
      new Promise((resolve, reject) => {
        if (signal.aborted) return reject(abortError());
        const n = ++last;
        const onAbort = (): void => {
          asked.delete(n);
          post({ t: 'free', n });
          reject(abortError());
        };
        signal.addEventListener('abort', onAbort);
        asked.set(n, (a) => {
          signal.removeEventListener('abort', onAbort);
          if (a.t === 'no') return reject(new SourceError(a.reason, a.message));
          let held = true;
          resolve(() => {
            if (held) post({ t: 'free', n });
            held = false;
          });
        });
        post({ t: 'take', n, scope, origin, force });
      }),
    // Only the answers that keep a scope away (http noteRefusal).
    note(scope, origin, status, retryAfter) {
      answered = true;
      if (status === 401 || status === 403 || status === 429 || status === 503)
        post({ t: 'note', scope, origin, status, retryAfter });
    },
  });
  recordVia(
    (_id, name) =>
      new Promise((resolve, reject) => {
        const n = ++last;
        asked.set(n, (a) => (a.t === 'recorded' && a.failed ? reject(rebuild(a.failed)) : resolve()));
        post({ t: 'record', n, name });
      }),
  );
  relaySteps((step) => post({ t: 'step', step }));

  async function run(entry: SourceEntry, probe: string): Promise<void> {
    let end: End;
    try {
      const shared = (await platform.kv.get<string>(PROBE)) === probe;
      post({ t: 'ready', shared });
      if (!shared) return;
      await (await openSource(entry)).sync?.(ac.signal, (p) => post({ t: 'progress', p }));
      end = { t: 'end', ok: true };
    } catch (e) {
      end = { t: 'end', answered, ...failure(e) };
    }
    // Last: every turn the sync took was freed before its promise settled, so the page has every `free` before it.
    post(end);
  }

  port.onmessage = (e) => {
    const m = e.data as ToWorker;
    if (m.t === 'start') void run(m.entry, m.probe);
    else if (m.t === 'abort') ac.abort();
    else {
      const answer = asked.get(m.n);
      asked.delete(m.n);
      if (answer) answer(m);
      // A turn given just as this request stopped waiting for it: handed back.
      else if (m.t === 'go') post({ t: 'free', n: m.n });
    }
  };
}
