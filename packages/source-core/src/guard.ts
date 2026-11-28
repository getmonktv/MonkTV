// Per-account connection accounting (DESIGN §2.4): an AccountMeter can be shared by the HTTP router (API slots) and the
// ConnectionGuard (stream leases), so streams + API requests in flight never exceed max_connections when it is ≥ 2.
// In the IPTV app the two live on different threads (router in the data worker, guard in the UI's PlaybackController),
// so the worker meter sees no streams: there the background lane is held back by `paused()` (playing or hidden).
// With max_connections = 1 the two API lanes merge into one slot and the foreground lane may run beside the single
// stream (panels count stream sockets, not API calls; checked by the live smoke).
import type { AbortSignalLike, ConnectionGuard, StreamLease } from './types';

export type ApiLane = 'foreground' | 'background';

export interface AccountMeter {
  readonly maxConnections: number;
  /** Updates the ceiling (AccountInfo.maxConnections arrives after the probe); waiting acquirers are re-checked. */
  setMaxConnections(n: number | undefined): void;
  readonly streams: number;
  readonly api: number;
  /**
   * Resolves with a release function once the lane may start a request under the combined ceiling. An abort of
   * `signal` while waiting drops the waiter and rejects with MeterAbortError.
   */
  acquireApi(lane: ApiLane, signal?: AbortSignalLike): Promise<() => void>;
  /** Resolves with a release function once a stream fits (streams first, then foreground, then background); abortable like acquireApi. */
  acquireStream(signal?: AbortSignalLike): Promise<() => void>;
  /** A stream slot now, or null when none is spare (previews). */
  tryStream(): (() => void) | null;
}

type Want = 'stream' | ApiLane;
interface Waiter { want: Want; resolve: (release: () => void) => void }

/** A meter wait ended by its signal (no slot was taken). */
export class MeterAbortError extends Error {
  readonly code!: 'aborted';
  constructor() { super('meter wait aborted'); this.name = 'MeterAbortError'; (this as { code: string }).code = 'aborted'; }
}

/** Default 1 when unknown (DESIGN §2.4). */
export function createAccountMeter(maxConnections?: number): AccountMeter {
  let max = norm(maxConnections);
  let streams = 0, api = 0;
  const waiters: Waiter[] = [];

  function fits(want: Want): boolean {
    if (max <= 1) {
      if (want === 'stream') return streams < 1;
      if (want === 'foreground') return api < 1;
      return api < 1 && streams === 0;
    }
    if (want === 'background') return streams + api + 2 <= max; // keeps one slot for the foreground lane
    return streams + api + 1 <= max;
  }
  function take(want: Want): () => void {
    if (want === 'stream') streams++; else api++;
    let done = false;
    return () => {
      if (done) return;
      done = true;
      if (want === 'stream') streams--; else api--;
      drain();
    };
  }
  const RANK: Record<Want, number> = { stream: 0, foreground: 1, background: 2 };
  function drain(): void {
    let progressed = true;
    while (progressed && waiters.length) {
      progressed = false;
      // Highest priority first; FIFO inside a class.
      let best = -1;
      for (let i = 0; i < waiters.length; i++) {
        const w = waiters[i] as Waiter;
        if (!fits(w.want)) continue;
        if (best < 0 || RANK[w.want] < RANK[(waiters[best] as Waiter).want]) best = i;
      }
      if (best >= 0) {
        const w = waiters.splice(best, 1)[0] as Waiter;
        w.resolve(take(w.want));
        progressed = true;
      }
    }
  }
  function acquire(want: Want, signal?: AbortSignalLike): Promise<() => void> {
    if (signal && signal.aborted) return Promise.reject(new MeterAbortError());
    // A waiter of higher or equal rank already queued keeps its turn.
    const blocked = waiters.some((w) => RANK[w.want] <= RANK[want]);
    if (!blocked && fits(want)) return Promise.resolve(take(want));
    return new Promise((resolve, reject) => {
      const onAbort = (): void => {
        const i = waiters.indexOf(w);
        if (i < 0) return; // already granted
        waiters.splice(i, 1);
        reject(new MeterAbortError());
        drain(); // a lower-rank waiter may fit now
      };
      const w: Waiter = {
        want,
        resolve: (release) => { if (signal) signal.removeEventListener('abort', onAbort); resolve(release); },
      };
      waiters.push(w);
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
  }
  return {
    get maxConnections() { return max; },
    setMaxConnections(n) { max = norm(n); drain(); },
    get streams() { return streams; },
    get api() { return api; },
    acquireApi: (lane, signal) => acquire(lane, signal),
    acquireStream: (signal) => acquire('stream', signal),
    tryStream: () => (fits('stream') && !waiters.some((w) => w.want === 'stream') ? take('stream') : null),
  };
}

/** Default 1 when unknown; Infinity = no limit (the per-source "No limit" setting). */
function norm(n: number | undefined): number {
  if (n === Infinity) return Infinity;
  return typeof n === 'number' && n >= 1 && isFinite(n) ? Math.floor(n) : 1;
}

export type LeasePurpose = 'main' | 'preview' | 'probe';

export class NoSpareSlotError extends Error {
  readonly code!: 'no-spare-slot';
  constructor() { super('no spare stream slot for a preview'); this.name = 'NoSpareSlotError'; (this as { code: string }).code = 'no-spare-slot'; }
}

/** A `main`/`probe` acquire that a newer one on the same account revoked before it was granted (overlapping zaps). */
export class LeaseSupersededError extends Error {
  readonly code!: 'superseded';
  constructor() { super('stream lease superseded before it was granted'); this.name = 'LeaseSupersededError'; (this as { code: string }).code = 'superseded'; }
}

interface Lease extends StreamLease { purpose: LeasePurpose; revoke(): void; active: boolean; pending: boolean }
interface PendingLease extends Lease { readonly waitSignal: AbortSignalLike; grant(slot: () => void): void; superseded(): boolean }

/** Minimal AbortSignalLike for cancelling a pending meter wait (no host AbortController needed). */
function cancelHandle(): { signal: AbortSignalLike; cancel(): void } {
  const listeners: (() => void)[] = [];
  const signal = {
    aborted: false,
    addEventListener(_t: 'abort', l: () => void) { listeners.push(l); },
    removeEventListener(_t: 'abort', l: () => void) { const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i, 1); },
  };
  return { signal, cancel() { if (signal.aborted) return; signal.aborted = true; for (const l of listeners.splice(0)) l(); } };
}

/**
 * ARVIO's session table (`IptvPlaybackConnections.kt:203-260`). `main` (and `probe`, a catch-up URL-shape attempt)
 * makes room by revoking this device's previews, then its oldest main leases; `preview` is granted only with a spare
 * slot and never closes another stream (rejects with NoSpareSlotError).
 * A `main`/`probe` lease is registered as pending synchronously, before the meter grants it, so overlapping acquires
 * (fast zaps, StrictMode double effects) see each other: the older pending one is revoked, its meter wait cancelled,
 * and its promise rejects with LeaseSupersededError.
 */
export function createConnectionGuard(meter: AccountMeter | ((account: string) => AccountMeter)): ConnectionGuard & {
  leases(account: string): readonly { purpose: LeasePurpose }[];
} {
  const meterFor = typeof meter === 'function' ? meter : () => meter;
  const open = new Map<string, Lease[]>();
  let inUse = 0;

  /** Registers a lease; without `slot` it is pending until `grant(slot)`. */
  function makeLease(account: string, purpose: LeasePurpose, slot?: () => void): PendingLease {
    const cbs: (() => void)[] = [];
    let revoked = false;
    let release: (() => void) | undefined = slot;
    const wait = cancelHandle();
    const unlist = (): void => {
      const list = open.get(account);
      if (list) { const i = list.indexOf(lease); if (i >= 0) list.splice(i, 1); if (!list.length) open.delete(account); }
    };
    const lease: PendingLease = {
      purpose,
      waitSignal: wait.signal,
      active: true,
      pending: !slot,
      grant(s) { release = s; lease.pending = false; inUse++; },
      superseded: () => revoked,
      release() {
        if (!lease.active) return;
        lease.active = false;
        unlist();
        if (lease.pending) { wait.cancel(); return; } // never granted: drop the meter wait
        inUse--;
        if (release) release();
      },
      onRevoke(cb) { if (revoked) cb(); else cbs.push(cb); },
      revoke() {
        if (!lease.active) return;
        revoked = true;
        for (const cb of cbs.splice(0)) { try { cb(); } catch (_e) { /* a subscriber's failure never blocks the slot */ } }
        lease.release();
      },
    };
    if (slot) inUse++;
    const list = open.get(account) ?? [];
    list.push(lease);
    open.set(account, list);
    return lease;
  }

  return {
    get inUse() { return inUse; },
    leases: (account) => (open.get(account) ?? []).filter((l) => !l.pending).map((l) => ({ purpose: l.purpose })),
    async acquire(account, purpose) {
      const m = meterFor(account);
      if (purpose === 'preview') {
        const slot = m.tryStream();
        if (!slot) throw new NoSpareSlotError();
        return makeLease(account, purpose, slot);
      }
      const mine = (open.get(account) ?? []).slice();
      const limit = m.maxConnections;
      // Make room: previews first, then the oldest main/probe leases (granted or still pending), until one more fits.
      const victims = mine.filter((l) => l.purpose === 'preview').concat(mine.filter((l) => l.purpose !== 'preview'));
      let count = mine.length;
      for (const v of victims) {
        if (count + 1 <= limit) break;
        v.revoke();
        count--;
      }
      const lease = makeLease(account, purpose);
      let slot: () => void;
      try {
        slot = await m.acquireStream(lease.waitSignal);
      } catch (e) {
        if (lease.superseded()) throw new LeaseSupersededError();
        lease.release();
        throw e;
      }
      // Revoked or released between the meter's grant and this continuation: give the slot back.
      if (!lease.active) { slot(); throw new LeaseSupersededError(); }
      lease.grant(slot);
      return lease;
    },
  };
}
