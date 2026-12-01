// Sync scheduler (DESIGN §2.7, §5.6): account check → live gen 1 → derive → movie/series → derive → EPG; lists refresh
// after 24 h when idle; never while playing or hidden; EPG refresh when the horizon is < now + 12 h or 12 h passed,
// re-checked by a 30 min in-app timer (web TVs have no background tasks). Pure orchestration over injected steps and
// the global timers, so it runs the same in the worker, in the in-thread fallback and under fake timers in tests.
import type { SourceId } from '@monktv/source-core';
import type { SyncStatus } from '../contracts';

export const LIST_TTL_MS = 24 * 3600_000;
export const EPG_MAX_AGE_MS = 12 * 3600_000;
export const EPG_HORIZON_MIN_MS = 12 * 3600_000;
export const EPG_TIMER_MS = 30 * 60_000;
export const STALE_OFFER_MS = 72 * 3600_000;
const IDLE_DELAY_MS = 1500;

export type StepResult = 'ok' | 'stop';
/** One pipeline step per phase. `account` returning 'stop' (expired/banned/disabled) ends the run with no list request. */
export interface SyncSteps {
  account(source: SourceId): Promise<StepResult>;
  /** First generation of the live list (M3U: every kind in one pass, then 'vod' is a no-op). */
  live(source: SourceId): Promise<StepResult>;
  derive(source: SourceId): Promise<void>;
  vod(source: SourceId): Promise<void>;
  epg(source: SourceId): Promise<void>;
  /** max(stop) over owned channels, epoch seconds (0 = no EPG). */
  horizon(source: SourceId): number;
  /** Epoch ms of the last completed list / EPG commit. */
  lastSync(source: SourceId): { lists?: number; epg?: number };
  phase(source: SourceId, phase: SyncStatus['phase'], err?: unknown): void;
}

export interface SchedulerOptions {
  now(): number;
  /** false in the no-worker fallback: no automatic refresh, the user is offered "Update now" (§2.7). */
  autoRefresh: boolean;
}

export type RunKind = 'full' | 'epg';

export class SyncScheduler {
  private playing = false;
  private hidden = false;
  private queue: { source: SourceId; kind: RunKind }[] = [];
  private draining = false;
  /** The run in progress: its source, whether its EPG step started, whether it must run that step (a joined 'epg'), and
   *  whether its source was removed. */
  private current: { source: SourceId; epgStarted: boolean; epg: boolean; cancelled: boolean } | undefined;
  /** One promise per source with work: it resolves when none of it is queued or running any more. */
  private ends = new Map<SourceId, { p: Promise<void>; done(): void }>();
  private waiters: (() => void)[] = [];
  private sources: () => readonly SourceId[] = () => [];

  constructor(private readonly steps: SyncSteps, private readonly o: SchedulerOptions) {}

  paused(): boolean { return this.playing || this.hidden; }

  setActivity(a: { playing?: boolean; hidden?: boolean }): void {
    if (a.playing !== undefined) this.playing = a.playing;
    if (a.hidden !== undefined) this.hidden = a.hidden;
    if (!this.paused()) {
      for (const w of this.waiters.splice(0)) w();
      // On show: run the stale checks again (§5.12).
      if (a.hidden === false) this.checkStale();
    }
  }

  /** Queues a run (deduped per source and kind); resolves when the source has no more work. An 'epg' run asked for while a run of
   *  the same source is in progress and has not reached its EPG step yet joins that run (which then ingests the guide
   *  with the settings of that moment): one XMLTV download in flight per source, not two back to back (R6). */
  enqueue(source: SourceId, kind: RunKind): Promise<void> {
    const cur = this.current;
    if (kind === 'epg' && cur && cur.source === source && !cur.epgStarted) cur.epg = true;
    else if (!this.queue.some((q) => q.source === source && (q.kind === kind || q.kind === 'full'))) this.queue.push({ source, kind });
    let end = this.ends.get(source);
    if (!end) {
      let done!: () => void;
      const p = new Promise<void>((r) => { done = r; });
      this.ends.set(source, end = { p, done });
    }
    void this.drain();
    return end.p;
  }

  /** The source was removed: its queued runs are dropped, and a run in progress ends before its next step. */
  cancel(source: SourceId): void {
    this.queue = this.queue.filter((q) => q.source !== source);
    if (this.current?.source === source) {
      this.current.cancelled = true;
      for (const w of this.waiters.splice(0)) w(); // only the run in progress waits in gate()
    }
    this.settle(source);
  }

  /** Starts the timers: stale check after first paint + idle, then the 30 min EPG timer. */
  start(sources: () => readonly SourceId[]): void {
    this.sources = sources;
    if (!this.o.autoRefresh) return;
    setTimeout(() => this.checkStale(), IDLE_DELAY_MS);
    setInterval(() => this.checkStale(), EPG_TIMER_MS);
  }

  /** Lists older than 24 h, or an EPG whose horizon/age rule fires (§5.6). Auto refresh only. */
  checkStale(): void {
    if (!this.o.autoRefresh) return;
    const now = this.o.now();
    for (const s of this.sources()) {
      const last = this.steps.lastSync(s);
      if (last.lists === undefined) continue; // never synced: the first run is started by addSource / open
      // A run of this source is in progress: it refreshes what is due itself (no second XMLTV download behind it).
      if (this.current && this.current.source === s) continue;
      if (now - last.lists >= LIST_TTL_MS) { void this.enqueue(s, 'full'); continue; }
      if (this.epgDue(s, now)) void this.enqueue(s, 'epg');
    }
  }

  epgDue(source: SourceId, now = this.o.now()): boolean {
    const last = this.steps.lastSync(source).epg;
    if (last === undefined || now - last >= EPG_MAX_AGE_MS) return true;
    return this.steps.horizon(source) * 1000 < now + EPG_HORIZON_MIN_MS;
  }

  /** "Update now" offer of the fallback mode (lists older than 72 h). */
  staleOffer(source: SourceId): boolean {
    const l = this.steps.lastSync(source).lists;
    return l !== undefined && this.o.now() - l > STALE_OFFER_MS;
  }

  /** The one loop that empties the queue. `draining` is reset in the step that finds it empty, so a later request always
   *  starts it again. */
  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    for (let next = this.queue.shift(); next; next = this.queue.shift()) {
      try { await this.run(next.source, next.kind); } catch (_e) { /* a phase() listener failed: the next run still starts */ }
      this.settle(next.source);
    }
    this.draining = false;
  }

  private settle(source: SourceId): void {
    const end = this.ends.get(source);
    if (!end || this.current?.source === source || this.queue.some((q) => q.source === source)) return;
    this.ends.delete(source);
    end.done();
  }

  private async gate(source: SourceId): Promise<void> {
    if (!this.paused()) return;
    this.steps.phase(source, 'paused');
    await new Promise<void>((r) => { this.waiters.push(r); });
  }

  private async run(source: SourceId, kind: RunKind): Promise<void> {
    const cur = { source, epgStarted: false, epg: kind === 'epg', cancelled: false };
    this.current = cur;
    const step = async (p: 'account' | 'live' | 'derive' | 'vod' | 'epg'): Promise<StepResult | void> => {
      if (!cur.cancelled) await this.gate(source);
      if (cur.cancelled) throw new Error('cancelled');
      if (p === 'epg') cur.epgStarted = true; // after the gate: an EPG request made during the wait still joins
      this.steps.phase(source, p);
      return this.steps[p](source);
    };
    try {
      if (kind !== 'epg') {
        if (await step('account') === 'stop' || await step('live') === 'stop') { if (!cur.cancelled) this.steps.phase(source, 'idle'); return; }
        await step('derive');
        await step('vod');
        await step('derive');
      }
      if (cur.epg || (!cur.cancelled && this.epgDue(source))) await step('epg');
      if (!cur.cancelled) this.steps.phase(source, 'idle');
    } catch (e) {
      if (!cur.cancelled) this.steps.phase(source, 'error', e);
    } finally {
      this.current = undefined;
    }
  }
}

/**
 * Short-EPG etiquette (§5.6): ≤ 6 requests per minute (sliding window), negative cache 8 h per stream, ≤ 24 channels per
 * screen (the caller passes at most 24 candidates).
 */
export class ShortEpgThrottle {
  static readonly PER_MIN = 6;
  static readonly NEGATIVE_MS = 8 * 3600_000;
  static readonly PER_SCREEN = 24;
  private starts: number[] = [];
  private negative = new Map<string, number>();
  constructor(private readonly now: () => number) {}

  /** True when a request for `key` may start now (and records it). */
  take(key: string): boolean {
    const t = this.now();
    const neg = this.negative.get(key);
    if (neg !== undefined) { if (t < neg) return false; this.negative.delete(key); }
    this.starts = this.starts.filter((s) => t - s < 60_000);
    if (this.starts.length >= ShortEpgThrottle.PER_MIN) return false;
    this.starts.push(t);
    return true;
  }
  /** An empty answer: no retry for 8 h. */
  empty(key: string): void { this.negative.set(key, this.now() + ShortEpgThrottle.NEGATIVE_MS); }
}
