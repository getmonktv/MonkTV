// Sync scheduler with fake timers (DESIGN §2.7, §5.6): pipeline order, pause while playing/hidden, 24 h list refresh,
// EPG horizon rule and the 30 min timer, no auto refresh in the fallback mode; an EPG request during a run of the same
// source joins it (one XMLTV download in flight per source); short-EPG throttle.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EPG_TIMER_MS, LIST_TTL_MS, ShortEpgThrottle, SyncScheduler, type SyncSteps } from './scheduler';

function steps(o: { horizon?: () => number; last?: { lists?: number; epg?: number } } = {}) {
  const calls: string[] = [];
  let last = o.last ?? {};
  const s: SyncSteps & { calls: string[]; setLast(l: typeof last): void } = {
    calls,
    setLast(l) { last = l; },
    account: async (id) => { calls.push(`account:${id}`); return 'ok'; },
    live: async (id) => { calls.push(`live:${id}`); return 'ok'; },
    derive: async (id) => { calls.push(`derive:${id}`); },
    vod: async (id) => { calls.push(`vod:${id}`); },
    epg: async (id) => { calls.push(`epg:${id}`); last = { ...last, epg: Date.now() }; },
    horizon: () => (o.horizon ? o.horizon() : 0),
    lastSync: () => last,
    phase: (id, p) => { if (p === 'paused') calls.push(`paused:${id}`); },
  };
  return s;
}
const opts = (autoRefresh = true) => ({ now: () => Date.now(), autoRefresh });

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-28T12:00:00Z')); });
afterEach(() => { vi.useRealTimers(); });

describe('SyncScheduler', () => {
  it('runs account → live → derive → vod → derive → epg in order', async () => {
    const st = steps();
    const s = new SyncScheduler(st, opts());
    await s.enqueue('src_a', 'full');
    expect(st.calls).toEqual(['account:src_a', 'live:src_a', 'derive:src_a', 'vod:src_a', 'derive:src_a', 'epg:src_a']);
  });

  it('an EPG run asked for during a run of the same source joins it: one XMLTV ingest, not two back to back (R6)', async () => {
    const st = steps();
    const s = new SyncScheduler(st, opts());
    // The startup stale check (or a settings push) asks for the EPG while the onboarding sync is still listing.
    st.live = async (id) => { st.calls.push(`live:${id}`); void s.enqueue(id, 'epg'); return 'ok'; };
    await s.enqueue('src_a', 'full');
    await vi.advanceTimersByTimeAsync(0);
    expect(st.calls.filter((c) => c.startsWith('epg:'))).toEqual(['epg:src_a']);
    // Joined even when the run itself would not have ingested (EPG fresh): a settings change still re-ingests once.
    const fresh = steps({ horizon: () => Date.now() / 1000 + 3 * 86400, last: { lists: Date.now(), epg: Date.now() } });
    const s2 = new SyncScheduler(fresh, opts());
    fresh.live = async (id) => { fresh.calls.push(`live:${id}`); void s2.enqueue(id, 'epg'); return 'ok'; };
    await s2.enqueue('src_a', 'full');
    await vi.advanceTimersByTimeAsync(0);
    expect(fresh.calls.filter((c) => c.startsWith('epg:'))).toEqual(['epg:src_a']);
  });

  it('the stale check skips a source whose run is in progress (onboarding: the EPG step is already under way)', async () => {
    const st = steps();
    const s = new SyncScheduler(st, opts());
    s.start(() => ['src_a']);
    // The onboarding sync is in its EPG step (lists already committed) when the startup stale check fires.
    let release!: () => void;
    st.epg = async (id) => { st.calls.push(`epg:${id}`); st.setLast({ lists: Date.now() }); await new Promise<void>((r) => { release = r; }); st.setLast({ lists: Date.now(), epg: Date.now() }); };
    const run = s.enqueue('src_a', 'full');
    await vi.advanceTimersByTimeAsync(2_000);         // idle stale check (1.5 s) during the EPG step
    release();
    await run;
    await vi.advanceTimersByTimeAsync(0);
    expect(st.calls.filter((c) => c.startsWith('epg:'))).toEqual(['epg:src_a']);
  });

  it('an EPG run asked for once the EPG step started is queued (the new settings need their own ingest)', async () => {
    const st = steps();
    const s = new SyncScheduler(st, opts());
    let asked = false;
    st.epg = async (id) => { st.calls.push(`epg:${id}`); if (!asked) { asked = true; void s.enqueue(id, 'epg'); } };
    await s.enqueue('src_a', 'full');
    await vi.advanceTimersByTimeAsync(0);
    expect(st.calls.filter((c) => c.startsWith('epg:'))).toEqual(['epg:src_a', 'epg:src_a']);
  });

  it('an EPG request made while the EPG step waits for playback to stop joins it', async () => {
    const st = steps();
    const s = new SyncScheduler(st, opts());
    let derived = 0;
    st.derive = async (id) => { st.calls.push(`derive:${id}`); if (++derived === 2) s.setActivity({ playing: true }); };
    const run = s.enqueue('src_a', 'full');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(st.calls.slice(-2)).toEqual(['derive:src_a', 'paused:src_a']);
    const joined = s.enqueue('src_a', 'epg');
    s.setActivity({ playing: false });
    await Promise.all([run, joined]);
    await vi.advanceTimersByTimeAsync(0);
    expect(st.calls.filter((c) => c.startsWith('epg:'))).toEqual(['epg:src_a']);
  });

  it('the stale check runs once after 1.5 s, then every 30 min', async () => {
    const at: number[] = [];
    const st = steps({ last: { lists: Date.now() - LIST_TTL_MS } });
    const t0 = Date.now();
    st.account = async () => { at.push(Date.now() - t0); return 'stop'; };   // never refreshed: due at every check
    new SyncScheduler(st, opts()).start(() => ['src_a']);
    await vi.advanceTimersByTimeAsync(1_499);
    expect(at).toEqual([]);
    await vi.advanceTimersByTimeAsync(2 * EPG_TIMER_MS);
    expect(at).toEqual([1_500, EPG_TIMER_MS, 2 * EPG_TIMER_MS]);
  });

  it('a step error ends the run in the error phase, and the next queued run still starts', async () => {
    const st = steps({ last: { lists: Date.now(), epg: Date.now() }, horizon: () => Date.now() / 1000 + 86400 });
    const phases: string[] = [];
    st.phase = (id, p, e) => { phases.push(`${p}:${id}${e ? `:${(e as Error).message}` : ''}`); };
    st.vod = async (id) => { if (id === 'src_a') throw new Error('vod'); };
    const s = new SyncScheduler(st, opts());
    await Promise.all([s.enqueue('src_a', 'full'), s.enqueue('src_b', 'full')]);
    await vi.advanceTimersByTimeAsync(0);
    const ok = ['account', 'live', 'derive', 'vod'];
    expect(phases).toEqual([...ok.map((p) => `${p}:src_a`), 'error:src_a:vod', ...[...ok, 'derive', 'idle'].map((p) => `${p}:src_b`)]);
  });

  it('a promise ends with the last queued work of its source, not when its run starts', async () => {
    const st = steps({ last: { lists: Date.now(), epg: Date.now() }, horizon: () => Date.now() / 1000 + 86400 });
    const log: string[] = [];
    st.phase = (id, p) => { if (p === 'idle') log.push(`end ${id}`); };
    st.live = async () => { await new Promise((r) => { setTimeout(r, 100); }); return 'ok'; };
    const s = new SyncScheduler(st, opts());
    const done = (id: string) => () => { log.push(`done ${id}`); };
    const all = [s.enqueue('src_a', 'full').then(done('src_a')), s.enqueue('src_b', 'full').then(done('src_b'))];
    await vi.advanceTimersByTimeAsync(300);
    await Promise.all(all);
    expect(log).toEqual(['end src_a', 'done src_a', 'end src_b', 'done src_b']);
    // A request made just after the queue emptied still runs.
    const next = s.enqueue('src_c', 'full').then(() => s.enqueue('src_d', 'full'));
    await vi.advanceTimersByTimeAsync(300);
    await next;
    expect(log.slice(4)).toEqual(['end src_c', 'end src_d']);
  });

  it('a run queued by a step of the same source belongs to the same request', async () => {
    const st = steps();
    const s = new SyncScheduler(st, opts());
    let first = true;
    st.live = async (id) => { st.calls.push(`live:${id}`); if (!first) return 'ok'; first = false; void s.enqueue(id, 'full'); return 'stop'; };
    await s.enqueue('src_a', 'full');
    expect(st.calls).toEqual(['account:src_a', 'live:src_a', 'account:src_a', 'live:src_a', 'derive:src_a', 'vod:src_a', 'derive:src_a', 'epg:src_a']);
  });

  it('an automatic list refresh that waits and the user\'s refresh are one run', async () => {
    const st = steps({ last: { lists: Date.now() - LIST_TTL_MS, epg: Date.now() }, horizon: () => Date.now() / 1000 + 86400 });
    const s = new SyncScheduler(st, opts());
    s.start(() => ['src_b']);
    s.setActivity({ playing: true });
    const a = s.enqueue('src_a', 'full');
    await vi.advanceTimersByTimeAsync(2_000);          // the stale check queues src_b behind src_a
    const b = s.enqueue('src_b', 'full');
    s.setActivity({ playing: false });
    await Promise.all([a, b]);
    await vi.advanceTimersByTimeAsync(0);
    expect(st.calls.filter((c) => c === 'live:src_b').length).toBe(1);
  });

  it('cancel drops what waits and ends the run before its next step, also while paused; its promises settle', async () => {
    const st = steps();
    const s = new SyncScheduler(st, opts());
    let release!: () => void;
    st.account = async (id) => { st.calls.push(`account:${id}`); await new Promise<void>((r) => { release = r; }); return 'ok'; };
    const a = s.enqueue('src_a', 'full'), b = s.enqueue('src_b', 'full');
    await vi.advanceTimersByTimeAsync(0);
    s.cancel('src_a');
    s.cancel('src_b');
    await b;
    release();
    await a;
    expect(st.calls).toEqual(['account:src_a']);
    s.setActivity({ playing: true });
    const c = s.enqueue('src_c', 'full');
    await vi.advanceTimersByTimeAsync(0);
    s.cancel('src_c');
    await c;
    expect(st.calls).toEqual(['account:src_a', 'paused:src_c']);
  });

  it('an inactive account stops the run before any list step', async () => {
    const st = steps();
    st.account = async (id) => { st.calls.push(`account:${id}`); return 'stop'; };
    await new SyncScheduler(st, opts()).enqueue('src_a', 'full');
    expect(st.calls).toEqual(['account:src_a']);
  });

  it('pauses between steps while playing and resumes when playback stops', async () => {
    const st = steps();
    const s = new SyncScheduler(st, opts());
    st.live = async (id) => { st.calls.push(`live:${id}`); s.setActivity({ playing: true }); return 'ok'; };
    const run = s.enqueue('src_a', 'full');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(st.calls).toEqual(['account:src_a', 'live:src_a', 'paused:src_a']);
    expect(s.paused()).toBe(true);
    s.setActivity({ playing: false });
    await run;
    expect(st.calls.slice(3)).toEqual(['derive:src_a', 'vod:src_a', 'derive:src_a', 'epg:src_a']);
  });

  it('hidden pauses too', async () => {
    const st = steps();
    const s = new SyncScheduler(st, opts());
    s.setActivity({ hidden: true });
    const run = s.enqueue('src_a', 'full');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(st.calls).toEqual(['paused:src_a']);
    s.setActivity({ hidden: false });
    await run;
    expect(st.calls[1]).toBe('account:src_a');
  });

  it('refreshes lists older than 24 h after start + idle, never earlier', async () => {
    const st = steps({ last: { lists: Date.now() - LIST_TTL_MS + 60_000, epg: Date.now() }, horizon: () => Date.now() / 1000 + 86400 });
    const s = new SyncScheduler(st, opts());
    s.start(() => ['src_a']);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(st.calls).toEqual([]);
    st.setLast({ lists: Date.now() - LIST_TTL_MS - 1, epg: Date.now() });
    await vi.advanceTimersByTimeAsync(EPG_TIMER_MS);
    expect(st.calls[0]).toBe('account:src_a');
  });

  it('EPG horizon rule: refresh when horizon < now + 12 h, checked by the 30 min timer', async () => {
    let horizon = Date.now() / 1000 + 20 * 3600;
    const st = steps({ last: { lists: Date.now(), epg: Date.now() }, horizon: () => horizon });
    const s = new SyncScheduler(st, opts());
    s.start(() => ['src_a']);
    await vi.advanceTimersByTimeAsync(EPG_TIMER_MS + 2_000);
    expect(st.calls).toEqual([]);
    horizon = Date.now() / 1000 + 11 * 3600;
    await vi.advanceTimersByTimeAsync(EPG_TIMER_MS);
    expect(st.calls).toEqual(['epg:src_a']);
  });

  it('EPG older than 12 h is refreshed even with a far horizon', async () => {
    const st = steps({ last: { lists: Date.now(), epg: Date.now() - 13 * 3600_000 }, horizon: () => Date.now() / 1000 + 5 * 86400 });
    const s = new SyncScheduler(st, opts());
    s.start(() => ['src_a']);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(st.calls).toEqual(['epg:src_a']);
  });

  it('fallback mode (autoRefresh false): no timers, offers "Update now" after 72 h', async () => {
    const st = steps({ last: { lists: Date.now() - 73 * 3600_000 } });
    const s = new SyncScheduler(st, opts(false));
    s.start(() => ['src_a']);
    await vi.advanceTimersByTimeAsync(3 * EPG_TIMER_MS);
    expect(st.calls).toEqual([]);
    expect(s.staleOffer('src_a')).toBe(true);
  });
});

describe('ShortEpgThrottle', () => {
  it('≤ 6 requests per minute, negative cache 8 h', () => {
    let t = 0;
    const th = new ShortEpgThrottle(() => t);
    const ok = Array.from({ length: 10 }, (_, i) => th.take(`k${i}`)).filter(Boolean).length;
    expect(ok).toBe(6);
    t += 60_001;
    expect(th.take('k7')).toBe(true);
    th.empty('k8');
    t += 120_000;
    expect(th.take('k8')).toBe(false);
    t += 8 * 3600_000;
    expect(th.take('k8')).toBe(true);
  });
});
