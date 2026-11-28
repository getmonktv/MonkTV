// PlaybackController with a FakePlayer (DESIGN §5.11, §2.4, §2.6): zap debounce (isolated press tunes at once, a burst
// within 1.5 s waits 500 ms after the last press), one main lease per account (previous stream stopped and released
// before the next load), onRevoke → stop, alternate format swap once, stream-limit retry after 4 s, progress writes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyTracks, makeError, type PlayerError, type PlayerEvents, type PlayerSource, type PlayerState } from '@tuo/player-core';
import { createAccountMeter, createConnectionGuard, createLessonStore, createMemoryKv, type PlayRequest, type RowView } from '@tuo/source-core';
import { migrateUser } from '@tuo/catalog-store';
import { createPlaybackController, type PlayerLike } from '../player/controller';
import type { SectionView } from '../contracts';

class FakePlayer implements PlayerLike {
  loads: PlayerSource[] = [];
  stops = 0;
  failNext: PlayerError[] = [];
  state = { status: 'idle', currentTime: 0, duration: NaN } as unknown as PlayerState;
  private ls = new Map<string, Set<(p: unknown) => void>>();
  attach(): void { /* no media element */ }
  on<E extends keyof PlayerEvents>(e: E, cb: (p: PlayerEvents[E]) => void) {
    const s = this.ls.get(e) ?? new Set(); s.add(cb as (p: unknown) => void); this.ls.set(e, s);
    return () => { s.delete(cb as (p: unknown) => void); };
  }
  emit<E extends keyof PlayerEvents>(e: E, p: PlayerEvents[E]): void { this.ls.get(e)?.forEach((cb) => cb(p)); }
  getState(): PlayerState { return this.state; }
  async load(src: PlayerSource): Promise<void> {
    this.loads.push(src);
    const f = this.failNext.shift();
    if (f) { this.emit('error', f); return; }
    this.state = Object.assign({}, this.state, { status: 'playing' });
    this.emit('statusChange', { status: 'playing', previous: 'loading' });
  }
  async stop(): Promise<void> { this.stops++; this.state = Object.assign({}, this.state, { status: 'idle' }); this.emit('statusChange', { status: 'idle', previous: 'playing' }); }
  async play(): Promise<void> { /* autoplay */ }
  async canPlay() { return { verdict: 'yes' } as never; }
}

const N = 10;
const section: SectionView = {
  kind: 'live', count: N, categories: [], rev: 0, name: (i) => `Ch ${i}`, icon: () => undefined,
  flags: new Uint8Array(N), ext: new Uint8Array(N).fill(1), members: () => new Uint32Array(0), reps: () => new Uint32Array(0),
  order: () => Uint32Array.from({ length: N }, (_, i) => i),
};
const rowOf = (i: number): RowView => ({ ref: { source: 'src_a', kind: 'live', rid: 100 + i }, name: `Ch ${i}`, ext: 1 });

function setup(o: { maxConnections?: number } = {}) {
  const player = new FakePlayer();
  const meter = createAccountMeter(o.maxConnections ?? 1);
  const guard = createConnectionGuard(meter);
  const resolved: PlayRequest[] = [];
  const progress: { k: string; pos: number }[] = [];
  const marks: string[] = [];
  const awake: string[] = [];
  const user = {
    rec: migrateUser({}),
    progress: () => undefined, isWatched: () => false,
    setProgress: async (k: string, p: { pos: number }) => { progress.push({ k, pos: p.pos }); },
    pushHistory: async () => undefined,
  };
  const c = createPlaybackController({
    createPlayer: async () => player,
    resolvers: {
      xtream: async () => ({ plugin: 'xtream', resolve: async (req: PlayRequest) => { resolved.push(req); return { url: `http://h/live/u/p/${String(req.ref.rid)}.${req.alternate ? 'm3u8' : 'ts'}`, live: req.ref.kind === 'live' }; } }),
    },
    target: { id: 'web', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'desktop' },
    data: {
      section: () => section,
      row: async (_s, _k, i) => rowOf(i),
      playCfg: async () => ({ plugin: 'xtream', cfg: { base: 'http://h', user: 'u', pass: 'p' }, account: 'http://h', maxConnections: o.maxConnections ?? 1 }),
      user: user as never,
      setActivity: () => undefined,
    },
    lessons: createLessonStore(createMemoryKv()),
    marks: (m) => marks.push(m),
    keepAwake: { on: () => awake.push('on'), off: () => awake.push('off') },
    guard,
    now: () => Date.now(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as never),
  });
  return { c, player, guard, meter, resolved, progress, marks, awake };
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-28T20:00:00Z')); });
afterEach(() => { vi.useRealTimers(); });

const rid = (s: PlayerSource) => s.url.replace(/^.*\/(\d+)\.\w+$/, '$1');

describe('PlaybackController', () => {
  it('an isolated CH± tunes at once; a burst within 1.5 s loads only the last channel, 500 ms after the last press', async () => {
    const { c, player, marks } = setup();
    await c.play({ ref: rowOf(0).ref, row: rowOf(0), idx: 0 } as never);
    expect(player.loads.map(rid)).toEqual(['100']);
    await vi.advanceTimersByTimeAsync(5_000);
    c.zap(1);                                         // isolated: at once
    await vi.advanceTimersByTimeAsync(0);
    expect(player.loads.map(rid)).toEqual(['100', '101']);
    for (let i = 0; i < 4; i++) { await vi.advanceTimersByTimeAsync(200); c.zap(1); } // 4 presses 200 ms apart
    await vi.advanceTimersByTimeAsync(499);
    expect(player.loads.length).toBe(2);              // still waiting
    await vi.advanceTimersByTimeAsync(2);
    expect(player.loads.map(rid)).toEqual(['100', '101', '105']);
    expect(marks.filter((m) => m === 'zap:load-called').length).toBe(3);
    c.zap(-1);
    await vi.advanceTimersByTimeAsync(600);
    expect(player.loads.map(rid).slice(-1)).toEqual(['104']);
  });

  it('wraps around the channel order', async () => {
    const { c, player } = setup();
    await c.play({ ref: rowOf(0).ref, row: rowOf(0), idx: 0 } as never);
    c.zap(-1);
    await vi.advanceTimersByTimeAsync(0);
    expect(rid(player.loads[player.loads.length - 1]!)).toBe('109');
  });

  it('one main lease per account: the previous stream is stopped and released before the next load', async () => {
    const { c, player, guard, meter } = setup();
    await c.play({ ref: rowOf(0).ref, row: rowOf(0), idx: 0 } as never);
    expect(guard.leases('http://h')).toEqual([{ purpose: 'main' }]);
    expect(meter.streams).toBe(1);
    await c.play({ ref: rowOf(3).ref, row: rowOf(3), idx: 3 } as never);
    expect(player.stops).toBe(1);
    expect(guard.leases('http://h').length).toBe(1);
    expect(meter.streams).toBe(1);
    await c.stop();
    expect(guard.leases('http://h').length).toBe(0);
    expect(meter.streams).toBe(0);
  });

  it('onRevoke → stop: another main acquire on the account revokes the controller lease', async () => {
    const { c, player, guard } = setup();
    await c.play({ ref: rowOf(0).ref, row: rowOf(0), idx: 0 } as never);
    const other = await guard.acquire('http://h', 'main');
    await vi.advanceTimersByTimeAsync(0);
    expect(c.state().status).toBe('idle');
    expect(player.stops).toBeGreaterThanOrEqual(1);
    other.release();
  });

  it('UNSUPPORTED_* / MANIFEST_PARSE / NETWORK_GONE → one alternate-format attempt', async () => {
    const { c, player, resolved } = setup();
    player.failNext = [makeError('UNSUPPORTED_CONTAINER')];
    await c.play({ ref: rowOf(2).ref, row: rowOf(2), idx: 2 } as never);
    await vi.advanceTimersByTimeAsync(0);
    expect(resolved.map((r) => !!r.alternate)).toEqual([false, true]);
    expect(player.loads.map((s) => s.url.split('.').pop())).toEqual(['ts', 'm3u8']);
    expect(c.state().status).toBe('playing');
  });

  it('stream limit (NETWORK_FORBIDDEN / 458): release, retry once after 4 s, then surface stream-limit', async () => {
    const { c, player, meter } = setup();
    const limit = makeError('NETWORK_HTTP_STATUS', { params: { status: 458 } });
    player.failNext = [limit, limit];
    await c.play({ ref: rowOf(1).ref, row: rowOf(1), idx: 1 } as never);
    expect(meter.streams).toBe(0);
    await vi.advanceTimersByTimeAsync(3_999);
    expect(player.loads.length).toBe(1);
    await vi.advanceTimersByTimeAsync(2);
    expect(player.loads.length).toBe(2);
    expect(c.state().error?.params).toMatchObject({ reason: 'stream-limit' });
    expect(meter.streams).toBe(0);
  });

  it('progress is written every 10 s for VOD and on stop; keep-awake follows playback', async () => {
    const { c, player, progress, awake } = setup();
    const row: RowView = { ref: { source: 'src_a', kind: 'movie', rid: 7 }, name: 'M', ext: 3 };
    await c.play({ ref: row.ref, row });
    player.state = Object.assign({}, player.state, { currentTime: 30, duration: 3600 });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(progress).toEqual([{ k: 'src_a|movie|7', pos: 30 }]);
    player.state = Object.assign({}, player.state, { currentTime: 45 });
    await c.stop();
    expect(progress[progress.length - 1]).toEqual({ k: 'src_a|movie|7', pos: 45 });
    expect(awake).toEqual(['on', 'off', 'off']);
  });

  it('setHidden(true) stops and releases; setHidden(false) re-resolves and plays again', async () => {
    const { c, player, guard, resolved } = setup();
    await c.play({ ref: rowOf(4).ref, row: rowOf(4), idx: 4 } as never);
    await c.setHidden(true);
    expect(guard.leases('http://h').length).toBe(0);
    await c.setHidden(false);
    expect(resolved.length).toBe(2);
    expect(rid(player.loads[player.loads.length - 1]!)).toBe('104');
  });

  it('tracks emptyTracks shape stays valid', () => {
    const { c } = setup();
    expect(c.state().tracks).toEqual(emptyTracks());
  });
});
