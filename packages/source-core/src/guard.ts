// Per-account connection accounting (DESIGN §2.4): one AccountMeter is shared by the HTTP router (API slots) and the
// ConnectionGuard (stream leases), so streams + API requests in flight never exceed max_connections when it is ≥ 2.
// With max_connections = 1 the two API lanes merge into one slot and the foreground lane may run beside the single
// stream (panels count stream sockets, not API calls; checked by the live smoke).
import type { ConnectionGuard, StreamLease } from './types';

export type ApiLane = 'foreground' | 'background';

export interface AccountMeter {
  readonly maxConnections: number;
  /** Updates the ceiling (AccountInfo.maxConnections arrives after the probe); waiting acquirers are re-checked. */
  setMaxConnections(n: number | undefined): void;
  readonly streams: number;
  readonly api: number;
  /** Resolves with a release function once the lane may start a request under the combined ceiling. */
  acquireApi(lane: ApiLane): Promise<() => void>;
  /** Resolves with a release function once a stream fits (streams first, then foreground, then background). */
  acquireStream(): Promise<() => void>;
  /** A stream slot now, or null when none is spare (previews). */
  tryStream(): (() => void) | null;
}

type Want = 'stream' | ApiLane;
interface Waiter { want: Want; resolve: (release: () => void) => void }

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
  function acquire(want: Want): Promise<() => void> {
    // A waiter of higher or equal rank already queued keeps its turn.
    const blocked = waiters.some((w) => RANK[w.want] <= RANK[want]);
    if (!blocked && fits(want)) return Promise.resolve(take(want));
    return new Promise((resolve) => { waiters.push({ want, resolve }); });
  }
  return {
    get maxConnections() { return max; },
    setMaxConnections(n) { max = norm(n); drain(); },
    get streams() { return streams; },
    get api() { return api; },
    acquireApi: (lane) => acquire(lane),
    acquireStream: () => acquire('stream'),
    tryStream: () => (fits('stream') && !waiters.some((w) => w.want === 'stream') ? take('stream') : null),
  };
}

function norm(n: number | undefined): number {
  return typeof n === 'number' && n >= 1 && isFinite(n) ? Math.floor(n) : 1;
}

export type LeasePurpose = 'main' | 'preview' | 'probe';

export class NoSpareSlotError extends Error {
  readonly code!: 'no-spare-slot';
  constructor() { super('no spare stream slot for a preview'); this.name = 'NoSpareSlotError'; (this as { code: string }).code = 'no-spare-slot'; }
}

interface Lease extends StreamLease { purpose: LeasePurpose; revoke(): void; active: boolean }

/**
 * ARVIO's session table (`IptvPlaybackConnections.kt:203-260`). `main` (and `probe`, a catch-up URL-shape attempt)
 * makes room by revoking this device's previews, then its oldest main leases; `preview` is granted only with a spare
 * slot and never closes another stream (rejects with NoSpareSlotError).
 */
export function createConnectionGuard(meter: AccountMeter | ((account: string) => AccountMeter)): ConnectionGuard & {
  leases(account: string): readonly { purpose: LeasePurpose }[];
} {
  const meterFor = typeof meter === 'function' ? meter : () => meter;
  const open = new Map<string, Lease[]>();
  let inUse = 0;

  function makeLease(account: string, purpose: LeasePurpose, slot: () => void): Lease {
    const cbs: (() => void)[] = [];
    let revoked = false;
    const lease: Lease = {
      purpose,
      active: true,
      release() {
        if (!lease.active) return;
        lease.active = false;
        inUse--;
        const list = open.get(account);
        if (list) { const i = list.indexOf(lease); if (i >= 0) list.splice(i, 1); if (!list.length) open.delete(account); }
        slot();
      },
      onRevoke(cb) { if (revoked) cb(); else cbs.push(cb); },
      revoke() {
        if (!lease.active) return;
        revoked = true;
        for (const cb of cbs.splice(0)) { try { cb(); } catch (_e) { /* a subscriber's failure never blocks the slot */ } }
        lease.release();
      },
    };
    inUse++;
    const list = open.get(account) ?? [];
    list.push(lease);
    open.set(account, list);
    return lease;
  }

  return {
    get inUse() { return inUse; },
    leases: (account) => (open.get(account) ?? []).map((l) => ({ purpose: l.purpose })),
    async acquire(account, purpose) {
      const m = meterFor(account);
      if (purpose === 'preview') {
        const slot = m.tryStream();
        if (!slot) throw new NoSpareSlotError();
        return makeLease(account, purpose, slot);
      }
      const mine = open.get(account) ?? [];
      const limit = m.maxConnections;
      // Make room: previews first, then the oldest main/probe leases, until one more stream fits the stream ceiling.
      const victims = mine.filter((l) => l.purpose === 'preview').concat(mine.filter((l) => l.purpose !== 'preview'));
      let count = mine.length;
      for (const v of victims) {
        if (count + 1 <= limit) break;
        v.revoke();
        count--;
      }
      const slot = await m.acquireStream();
      return makeLease(account, purpose, slot);
    },
  };
}
