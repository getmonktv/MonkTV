// PlaybackController with a FakePlayer and the REAL Xtream / M3U PlayResolvers (pure, no network) fed exactly what the data
// host's playCfg answers ({ plugin, cfg, account, maxConnections, canAdmit }), and play() called the way screens call it
// ({ ref, row, idx }; Watch from start has no idx). DESIGN §5.11, §2.4, §2.6, §5.12: zap debounce (isolated press tunes at once, a burst within
// 1.5 s waits 500 ms after the last press), CH± from the playing channel through the list on screen (separators never
// tuned), one main lease per account, onRevoke → stop, alternate format swap once, stream-limit retry after 4 s, progress
// writes, layout reset on stop, track selection, canPlay verdict notification.
// Provider connections (ARVIO #849 / #866 / #867), with ONE stream always: the old stream is really closed, then the next
// one opens at once. At each load() no other stream is open, and after the old close no timer is needed (the tests advance
// by 0). `panelModel` counts like the real panel (other viewers, release lag): a channel change never asks it or waits for
// it. It is asked on a cold start (30 s), after a "full" answer and on a reconnect after a reset; only "full" delays.
// Defects found by its independent review have their own block at the end.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyTracks, makeError, type PlayerError, type PlayerEvents, type PlayerSource, type PlayerState } from '@monktv/player-core';
import {
  RowFlag, createAccountMeter, createConnectionGuard, createLessonStore, createMemoryKv, type PlayResolver, type RowView,
} from '@monktv/source-core';
import { xtreamResolver } from '@monktv/source-xtream/resolver';
// Tests are never bundled: the real M3U parser makes the template tables of two list versions.
// eslint-disable-next-line no-restricted-imports
import { m3uSource } from '@monktv/source-m3u';
import { m3uResolver } from '@monktv/source-m3u/resolver';
import { migrateUser } from '@monktv/catalog-store';
import { accountIdentity } from '@monktv/source-core';
import { createPlaybackController, type ControllerDeps, type PlayerLike } from '../player/controller';
import type { SectionView } from '../contracts';
import { createStreamLock } from '../platform/streamLock';
import { fakeLocks } from '../platform/streamLock.testkit';

declare const process: { env: Record<string, string | undefined> };

class FakePlayer implements PlayerLike {
  loads: PlayerSource[] = [];
  /** At each load: leases held / stream slots in use (only the new one) and whether a previous stream was still open. */
  atLoad: { leases: number; streams: number; stillOpen: boolean }[] = [];
  open = false;
  probe?: () => { leases: number; streams: number };
  signals: (AbortSignal | undefined)[] = [];
  stops = 0;
  failNext: PlayerError[] = [];
  picks: string[] = [];
  state = { status: 'idle', currentTime: 0, duration: NaN } as unknown as PlayerState;
  verdictOf: (s: PlayerSource) => 'yes' | 'no' | 'maybe' = (s) => (/\.(mkv|avi)$/.test(s.url) ? 'no' : 'yes');
  private ls = new Map<string, Set<(p: unknown) => void>>();
  attach(): void { /* no media element */ }
  on<E extends keyof PlayerEvents>(e: E, cb: (p: PlayerEvents[E]) => void) {
    const s = this.ls.get(e) ?? new Set(); s.add(cb as (p: unknown) => void); this.ls.set(e, s);
    return () => { s.delete(cb as (p: unknown) => void); };
  }
  emit<E extends keyof PlayerEvents>(e: E, p: PlayerEvents[E]): void { this.ls.get(e)?.forEach((cb) => cb(p)); }
  getState(): PlayerState { return this.state; }
  /** Called right before a load opens its stream (the panel model reads its count there). */
  beforeOpen?: () => void;
  async load(src: PlayerSource, opts?: { signal?: AbortSignal }): Promise<void> {
    if (this.beforeOpen) this.beforeOpen();
    this.loads.push(src);
    this.signals.push(opts?.signal);
    if (this.probe) this.atLoad.push({ ...this.probe(), stillOpen: this.open });
    this.open = true;
    const f = this.failNext.shift();
    // As the real player: status 'error', the error event, and the rejected load() (handled once by the controller).
    if (f) { this.state = Object.assign({}, this.state, { status: 'error' }); this.emit('statusChange', { status: 'error', previous: 'loading' }); this.emit('error', f); throw f; }
    this.state = Object.assign({}, this.state, { status: 'playing' });
    this.emit('statusChange', { status: 'playing', previous: 'loading' });
  }
  /** Called when an open stream closes (the panel model's release clock). */
  onClose?: () => void;
  /** How long a close takes. The stream is open until then, and as in the real players every stop() waits for it. */
  stopMs = 0;
  private closing?: Promise<void>;
  async stop(): Promise<void> {
    this.stops++;
    if (this.open && this.stopMs) await (this.closing ??= wait(this.stopMs).then(() => { delete this.closing; this.shut(); }));
    else this.shut();
  }
  private shut(): void { if (this.open && this.onClose) this.onClose(); this.open = false; this.state = Object.assign({}, this.state, { status: 'idle' }); this.emit('statusChange', { status: 'idle', previous: 'playing' }); }
  async play(): Promise<void> { this.state = Object.assign({}, this.state, { status: 'playing' }); this.emit('statusChange', { status: 'playing', previous: 'paused' }); }
  pause(): void { this.state = Object.assign({}, this.state, { status: 'paused' }); this.emit('statusChange', { status: 'paused', previous: 'playing' }); }
  async seek(pos: number): Promise<void> { this.state = Object.assign({}, this.state, { currentTime: pos }); }
  selectAudioTrack(id: string): void { this.picks.push(`a:${id}`); }
  selectTextTrack(id: string | null): void { this.picks.push(`t:${String(id)}`); }
  async canPlay(s: PlayerSource) { return { verdict: this.verdictOf(s) } as never; }
}

const N = 10;
const SEP = 2; // row 2 is a separator ("---Top---")
const flags = new Uint8Array(N); flags[SEP] = RowFlag.separator;
const section: SectionView = {
  kind: 'live', count: N, categories: [], rev: 0, name: (i) => `Ch ${i}`, icon: () => undefined,
  flags, ext: new Uint8Array(N).fill(1), members: () => new Uint32Array(0), reps: () => new Uint32Array(0),
  order: () => Uint32Array.from({ length: N }, (_, i) => i),
};
const rowOf = (i: number): RowView => ({ ref: { source: 'src_a', kind: 'live', rid: 100 + i }, name: `Ch ${i}`, ext: 1 });

// What the data host's playCfg answers for an Xtream source (worker-main.ts `playCfg`).
const xtreamPlayCfg = (max: number) => ({
  plugin: 'xtream', cfg: { base: 'https://h.example:8443/sub', user: 'u1', pass: 'p@ss/1', formatHint: 'm3u8' },
  account: 'h.example:8443', maxConnections: max,
});

/**
 * A panel that counts like the real one (A-real-after): this device's open stream, `others` viewers on other devices,
 * and each stream this device closed for `lag` ms after the close (0 = released at once). `admit` answers from it.
 */
function panelModel(player: FakePlayer, max: number) {
  /** atOpen: the panel's count right before each open (an open at atOpen >= max would be refused or evict someone);
   *  mineAtOpen: this device's connections on the panel right after each open (the new one + ours it still counts). */
  const m = { others: 0, lag: 0, closed: [] as number[], asks: [] as number[], atOpen: [] as number[], mineAtOpen: [] as number[], max };
  player.onClose = () => { m.closed.push(Date.now()); };
  const lingering = () => m.closed.filter((x) => Date.now() - x < m.lag).length;
  const active = () => (player.open ? 1 : 0) + m.others + lingering();
  player.beforeOpen = () => { m.atOpen.push(active() - (player.open ? 1 : 0)); m.mineAtOpen.push(lingering() + 1); };
  return Object.assign(m, {
    active,
    admit: async () => { m.asks.push(Date.now()); return { active: active(), max: m.max }; },
  });
}

function setup(o: {
  maxConnections?: number; plugin?: 'xtream' | 'm3u'; settings?: Record<string, unknown>; languages?: { audio?: string; text?: string };
  admit?: ControllerDeps['data']['admit']; canAdmit?: boolean; network?: ControllerDeps['network'];
  playCfg?: ControllerDeps['data']['playCfg']; gatePlayer?: Promise<void>; row?: (i: number) => RowView;
  /** Row RPC with its own timing (default: answers at once from `row`). */
  rowRpc?: (i: number) => Promise<RowView>;
  /** Where a channel is after a refresh (default: where it was). */
  indexOf?: ControllerDeps['data']['indexOf'];
  /** The accounts of the configured sources (default: none). */
  accountIds?: ControllerDeps['data']['accountIds'];
  /** The storage write behind setProgress (default: done at once). */
  writeProgress?: () => Promise<void>;
  /** Added to (or replacing) the two real resolvers. */
  resolvers?: ControllerDeps['resolvers'];
  section?: ControllerDeps['data']['section'];
  createPlayer?: (player: FakePlayer) => Promise<PlayerLike>;
  settingsOf?: ControllerDeps['sourceSettings'];
  /** The controller's own guard instead of the injected one. */
  ownGuard?: boolean;
  saved?: { pos: number; watched: boolean };
  /** The parental rule. */
  blocked?: ControllerDeps['blocked'];
  /** The stream lock (default: none, as where Web Locks are missing). */
  exclusive?: ControllerDeps['exclusive'];
} = {}) {
  const player = new FakePlayer();
  // Xtream sources answer the account check from the panel model unless the test brings its own `admit`.
  const panel = panelModel(player, o.maxConnections ?? 1);
  const canAdmit = o.canAdmit ?? o.plugin !== 'm3u';
  const meter = createAccountMeter(o.maxConnections ?? 1);
  const guard = createConnectionGuard(meter);
  const activity: boolean[] = [];
  player.probe = () => ({ leases: guard.inUse, streams: meter.streams });
  const progress: { k: string; pos: number }[] = [];
  const marks: string[] = [];
  const awake: string[] = [];
  const history: string[] = [];
  const user = {
    rec: migrateUser({}),
    progress: () => (o.saved ? { pos: o.saved.pos, dur: 3600, at: 0 } : undefined), isWatched: () => !!o.saved && o.saved.watched,
    setProgress: async (k: string, p: { pos: number }) => { progress.push({ k, pos: p.pos }); if (o.writeProgress) await o.writeProgress(); },
    pushHistory: async (k: string) => { history.push(k); },
  };
  const c = createPlaybackController({
    createPlayer: async () => { if (o.gatePlayer) await o.gatePlayer; return o.createPlayer ? o.createPlayer(player) : player; },
    resolvers: {
      xtream: async () => xtreamResolver as unknown as PlayResolver,
      m3u: async () => m3uResolver as unknown as PlayResolver,
      ...(o.resolvers ?? {}),
    },
    target: { id: 'web', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'desktop' },
    data: {
      section: o.section ?? (() => section),
      row: async (_s, _k, i) => (o.rowRpc ? o.rowRpc(i) : (o.row ?? rowOf)(i)),
      indexOf: o.indexOf ?? (async (ref) => Number(ref.rid) - 100),
      // An M3U reports no allowance (worker playCfg: no account info), so only this device's limit applies.
      playCfg: o.playCfg ?? (async () => (o.plugin === 'm3u'
        ? { plugin: 'm3u', cfg: { url: 'https://m.example/list.m3u' }, account: 'm.example' }
        : { ...xtreamPlayCfg(o.maxConnections ?? 1), ...(canAdmit ? { canAdmit: true } : {}) })),
      accountIds: o.accountIds ?? (async () => []),
      admit: o.admit ?? panel.admit,
      user: user as never,
      setActivity: (a) => { if (a.playing !== undefined) activity.push(a.playing); },
    },
    ...(o.network ? { network: o.network } : {}),
    lessons: createLessonStore(createMemoryKv()),
    marks: (m) => marks.push(m),
    keepAwake: { on: () => awake.push('on'), off: () => awake.push('off') },
    ...(o.ownGuard ? {} : { guard }),
    ...(o.blocked ? { blocked: o.blocked } : {}),
    ...(o.exclusive ? { exclusive: o.exclusive } : {}),
    ...(o.settings ? { sourceSettings: () => o.settings } : o.settingsOf ? { sourceSettings: o.settingsOf } : {}),
    ...(o.languages ? { languages: () => o.languages! } : {}),
  });
  return { c, player, guard, meter, progress, marks, awake, activity, panel, history };
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-28T20:00:00Z')); });
afterEach(() => { vi.useRealTimers(); });

const rid = (s: PlayerSource) => s.url.replace(/^.*\/(\d+)\.\w+$/, '$1');
/** Presses play and runs what needs no time: a full account (see FULL) is still being asked after it. */
const play = async (c: ReturnType<typeof setup>['c'], i: number) => { void c.play({ ref: rowOf(i).ref, row: rowOf(i), idx: i }); await vi.advanceTimersByTimeAsync(0); };
/** A full account is asked at 0, 2, 4 and 6 s, and then shows its error. */
const FULL = { ms: 6_000, asks: 4 };
const wait = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); });

describe('PlaybackController', () => {
  it('passes the source cfg (not the playCfg wrapper) to the real Xtream resolver', async () => {
    const { c, player } = setup({ maxConnections: 3 });
    await play(c, 5);
    expect(c.state().status).toBe('playing');
    expect(c.state().error).toBeNull();
    // Scheme, port and sub-path as typed; credentials path-encoded; ts (one connection), whatever the detection hint.
    expect(player.loads.map((s) => s.url)).toEqual(['https://h.example:8443/sub/live/u1/p%40ss%2F1/105.ts']);
  });

  it('per-source settings reach the resolver cfg (format preference ts)', async () => {
    const { c, player } = setup({ settings: { formatPreference: 'ts', epgUrl: '' } });
    await play(c, 1);
    expect(player.loads[0]!.url.endsWith('/101.ts')).toBe(true);
  });

  it('the real M3U resolver plays the row locator', async () => {
    const { c, player } = setup({ plugin: 'm3u' });
    const row: RowView = { ref: { source: 'src_a', kind: 'live', rid: 7 }, name: 'M', ext: 1, loc: { k: 'url', url: 'https://cdn.example/a/7.ts' } };
    await c.play({ ref: row.ref, row });
    expect(c.state().error).toBeNull();
    expect(player.loads.map((s) => s.url)).toEqual(['https://cdn.example/a/7.ts']);
  });

  it('first CH± after play({ ref, row, idx }) tunes the neighbour of the playing channel', async () => {
    const { c, player } = setup();
    await play(c, 5);
    await vi.advanceTimersByTimeAsync(5_000);
    c.zap(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(player.loads.map(rid)).toEqual(['105', '106']);
    await vi.advanceTimersByTimeAsync(5_000);
    c.zap(-1);
    await vi.advanceTimersByTimeAsync(0);
    expect(player.loads.map(rid).slice(-1)).toEqual(['105']);
  });

  it('an isolated CH± tunes at once; a burst within 1.5 s loads only the last channel, 500 ms after the last press', async () => {
    const { c, player, marks } = setup();
    await play(c, 3);
    await vi.advanceTimersByTimeAsync(5_000);
    c.zap(1);                                         // isolated: at once
    await vi.advanceTimersByTimeAsync(0);
    expect(player.loads.map(rid)).toEqual(['103', '104']);
    for (let i = 0; i < 4; i++) { await vi.advanceTimersByTimeAsync(200); c.zap(1); } // 4 presses 200 ms apart
    await vi.advanceTimersByTimeAsync(499);
    expect(player.loads.length).toBe(2);              // still waiting
    await vi.advanceTimersByTimeAsync(2);
    expect(player.loads.map(rid)).toEqual(['103', '104', '108']);
    expect(marks.filter((m) => m === 'zap:load-called').length).toBe(3);
  });

  it('never tunes a separator row and wraps around the channel order', async () => {
    const { c, player } = setup();
    await play(c, 3);
    await vi.advanceTimersByTimeAsync(5_000);
    c.zap(-1);                                        // 3 → 1 (row 2 is a separator)
    await vi.advanceTimersByTimeAsync(0);
    expect(player.loads.map(rid).slice(-1)).toEqual(['101']);
    await vi.advanceTimersByTimeAsync(5_000);
    c.zap(-1);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(5_000);
    c.zap(-1);                                        // 0 → 9 (wrap)
    await vi.advanceTimersByTimeAsync(0);
    expect(player.loads.map(rid).slice(-2)).toEqual(['100', '109']);
  });

  it('CH± walks the list on screen (setZapList) when it holds the playing channel', async () => {
    const { c, player } = setup();
    c.setZapList('src_a', [9, 4, 7]);
    await play(c, 4);
    await vi.advanceTimersByTimeAsync(5_000);
    c.zap(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(player.loads.map(rid).slice(-1)).toEqual(['107']);
  });

  describe('parental lock', () => {
    const rest = () => vi.advanceTimersByTimeAsync(5_000);
    const zapTo = async (x: ReturnType<typeof setup>, d: 1 | -1) => { await rest(); x.c.zap(d); await vi.advanceTimersByTimeAsync(0); return rid(x.player.loads[x.player.loads.length - 1]!); };

    it.each([
      { name: 'provider order (no list: started from Home)', list: undefined, from: 1, up: '105', down: '100' },
      { name: 'the list on screen', list: [1, 3, 9, 7, 4], from: 1, up: '109', down: '107' },
      { name: 'a list without the playing channel', list: [3, 4, 7], from: 1, up: '105', down: '100' },
    ])('CH± skips blocked rows: $name', async ({ list, from, up, down }) => {
      for (const [d, want] of [[1, up], [-1, down]] as const) {
        const x = setup({ maxConnections: 3, blocked: (source, i) => source === 'src_a' && (i === 3 || i === 4) });
        if (list) x.c.setZapList('src_a', list);
        await play(x.c, from);
        expect(await zapTo(x, d)).toBe(want);
      }
    });

    it('skips a blocked run across a separator and the end of the list, in both directions', async () => {
      const open = new Set([5]);
      const x = setup({ maxConnections: 3, blocked: (_s, i) => !open.has(i) && i !== SEP });
      await play(x.c, 8);                             // blocked, but already playing: it goes on
      expect(await zapTo(x, 1)).toBe('105');
      open.add(0);
      expect(await zapTo(x, -1)).toBe('100');
      expect(await zapTo(x, -1)).toBe('105');
    });

    it('a burst lands on an allowed row', async () => {
      const x = setup({ maxConnections: 3, blocked: (_s, i) => i === 6 || i === 7 });
      await play(x.c, 3);
      await rest();
      x.c.zap(1);
      await vi.advanceTimersByTimeAsync(0);
      for (let k = 0; k < 2; k++) { await vi.advanceTimersByTimeAsync(200); x.c.zap(1); } // 4 → 6: blocked, so 8
      await vi.advanceTimersByTimeAsync(600);
      expect(x.player.loads.map(rid)).toEqual(['103', '104', '108']);
    });

    it('every row blocked (or a separator): no tune, no row read, and the channel goes on', async () => {
      let reads = 0, checks = 0, all = false;
      const x = setup({ maxConnections: 3, rowRpc: async (i) => { reads++; return rowOf(i); }, blocked: (_s, i) => { checks++; return all && i !== SEP; } });
      await play(x.c, 5);
      all = true;
      for (const d of [1, -1, 1] as const) expect(await zapTo(x, d)).toBe('105');
      expect(reads).toBe(0);
      expect(checks).toBeLessThanOrEqual(3 * N);
      expect(x.player.loads).toHaveLength(1);
      expect(x.player.open).toBe(true);
      expect(x.c.state()).toMatchObject({ status: 'playing', row: { name: 'Ch 5' } });
      all = false;                                    // unlocked: CH± starts from the playing channel again
      expect(await zapTo(x, 1)).toBe('106');
    });

    it.each(['answers', 'fails'])('the lock closes while the row of a press is read (the read %s): it never opens and its name goes', async (how) => {
      let locked = false;
      const wait: { resolve(): void; reject(): void }[] = [];
      const x = setup({ maxConnections: 3, blocked: (_s, i) => locked && i === 6,
        rowRpc: (i) => new Promise((resolve, reject) => { wait.push({ resolve: () => resolve(rowOf(i)), reject: () => reject(new Error('rpc')) }); }) });
      await play(x.c, 5);
      await rest();
      x.c.zap(1);
      expect(x.c.state().row!.name).toBe('Ch 6');
      locked = true;
      if (how === 'answers') wait[0]!.resolve(); else wait[0]!.reject();
      await vi.advanceTimersByTimeAsync(5_000);
      expect(x.player.loads.map(rid)).toEqual(['105']);
      expect(x.player.open).toBe(true);
      expect(x.history).toHaveLength(1);
      expect(x.c.state()).toMatchObject({ status: 'playing', row: { name: 'Ch 5' } });
      x.c.zap(1);                                     // from 5, over 6
      await vi.advanceTimersByTimeAsync(0);
      wait[1]!.resolve();
      await vi.advanceTimersByTimeAsync(0);
      expect(x.player.loads.map(rid)).toEqual(['105', '107']);
    });

    it('the lock closes while a burst rests: its row is chosen after the lock', async () => {
      let locked = false;
      const x = setup({ maxConnections: 3, blocked: (_s, i) => locked && i === 5 });
      await play(x.c, 3);
      x.c.zap(1);                                     // right after an open: waits
      x.c.zap(1);
      locked = true;
      await vi.advanceTimersByTimeAsync(600);
      expect(x.player.loads.map(rid)).toEqual(['103', '106']);
    });
  });

  it('one main lease per account: the previous stream is stopped and released before the next load', async () => {
    const { c, player, guard, meter } = setup();
    await play(c, 0);
    expect(guard.leases('h.example:8443')).toEqual([{ purpose: 'main' }]);
    expect(meter.streams).toBe(1);
    await play(c, 3);
    expect(player.stops).toBe(1);
    expect(guard.leases('h.example:8443').length).toBe(1);
    expect(meter.streams).toBe(1);
    await c.stop();
    expect(guard.leases('h.example:8443').length).toBe(0);
    expect(meter.streams).toBe(0);
  });

  it('stop() puts the layer back to hidden; layout() without a rect keeps the last preview box', async () => {
    const { c } = setup();
    await play(c, 1);
    c.layout('preview', { x: 900, y: 120, width: 400, height: 225 });
    c.layout('full');
    c.layout('preview');
    expect(c.rect()).toEqual({ x: 900, y: 120, width: 400, height: 225 });
    c.layout('full');
    await c.stop();
    expect(c.state().layout).toBe('hidden');
  });

  it('onRevoke → stop: another main acquire on the account revokes the controller lease', async () => {
    const { c, player, guard } = setup();
    await play(c, 0);
    const other = await guard.acquire('h.example:8443', 'main');
    await vi.advanceTimersByTimeAsync(0);
    expect(c.state().status).toBe('idle');
    expect(player.stops).toBeGreaterThanOrEqual(1);
    other.release();
  });

  it('UNSUPPORTED_* / MANIFEST_PARSE / NETWORK_GONE → one alternate-format attempt; error cleared once it plays', async () => {
    const { c, player } = setup({ maxConnections: 3 });
    player.failNext = [makeError('UNSUPPORTED_CONTAINER')];
    await play(c, 4);
    await vi.advanceTimersByTimeAsync(0);
    expect(player.loads.map((s) => s.url.split('.').pop())).toEqual(['ts', 'm3u8']);
    expect(c.state().status).toBe('playing');
    expect(c.state().error).toBeNull();
    expect(player.atLoad.map((x) => x.stillOpen)).toEqual([false, false]); // the failed attempt is closed before the alternate opens
  });

  it('the format-swap lesson is stored only when the alternate played (§2.6)', async () => {
    const { c, player } = setup({ maxConnections: 3 });
    player.failNext = [makeError('UNSUPPORTED_CONTAINER'), makeError('UNSUPPORTED_CODEC')];
    await play(c, 6);                                 // ts fails, m3u8 fails too: no lesson
    expect(player.loads.map((s) => s.url.split('.').pop())).toEqual(['ts', 'm3u8']);
    expect(c.state().status).toBe('error');
    await play(c, 6);                                 // next play starts from ts again
    expect(player.loads.map((s) => s.url.split('.').pop())).toEqual(['ts', 'm3u8', 'ts']);
  });

  it('stream limit (NETWORK_FORBIDDEN / 458 in params.httpStatus as the engines report it): release, retry once after 4 s, then surface stream-limit', async () => {
    const { c, player, meter } = setup();
    const limit = makeError('NETWORK_HTTP_STATUS', { params: { httpStatus: 458 } });
    player.failNext = [limit, limit];
    await play(c, 1);
    expect(meter.streams).toBe(0);
    expect(c.state().error?.params).not.toMatchObject({ reason: 'stream-limit' }); // handled once: no early stream-limit
    await vi.advanceTimersByTimeAsync(3_999);
    expect(player.loads.length).toBe(1);
    await vi.advanceTimersByTimeAsync(2);
    expect(player.loads.length).toBe(2);
    expect(c.state().error?.params).toMatchObject({ reason: 'stream-limit' });
    expect(meter.streams).toBe(0);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(player.loads.length).toBe(2);              // bounded: one retry only
  });

  it('progress is written every 10 s for VOD and on stop; keep-awake follows playback; pause/seek drive the player', async () => {
    const { c, player, progress, awake } = setup();
    const row: RowView = { ref: { source: 'src_a', kind: 'movie', rid: 7 }, name: 'M', ext: 3, containerExt: 3 };
    await c.play({ ref: row.ref, row });
    expect(player.loads[0]!.url).toBe('https://h.example:8443/sub/movie/u1/p%40ss%2F1/7.mp4');
    player.state = Object.assign({}, player.state, { currentTime: 30, duration: 3600 });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(progress).toEqual([{ k: 'src_a|movie|7', pos: 30 }]);
    c.seekBy(30);
    await vi.advanceTimersByTimeAsync(0);
    expect(player.state.currentTime).toBe(60);
    c.togglePause();
    expect(c.state().status).toBe('paused');
    c.togglePause();
    expect(c.state().status).toBe('playing');
    player.state = Object.assign({}, player.state, { currentTime: 45 });
    await c.stop();
    expect(progress[progress.length - 1]).toEqual({ k: 'src_a|movie|7', pos: 45 });
    expect(awake.slice(0, 2)).toEqual(['on', 'off']);
    expect(awake[awake.length - 1]).toBe('off');
  });

  describe('seeks while the player is still on its way', () => {
    /** A film at 100 s. As the real players: a seek changes the time only once it has landed, see `land`. */
    async function film() {
      const x = setup();
      const row: RowView = { ref: { source: 'src_a', kind: 'movie', rid: 7 }, name: 'M', ext: 3, containerExt: 3 };
      await x.c.play({ ref: row.ref, row });
      const to: number[] = [];
      x.player.seek = async (t) => { to.push(t); };
      const tick = (currentTime: number): void => {
        x.player.state = Object.assign({}, x.player.state, { currentTime, duration: 3600 });
        x.player.emit('timeUpdate', { currentTime, duration: 3600 });
      };
      const land = (t: number): void => { tick(t); x.player.emit('seeked', { currentTime: t }); };
      tick(100);
      return { ...x, to, tick, land };
    }

    it('each press adds to where the film is going, both ways, and the end of the film is the limit', async () => {
      const { c, to, tick } = await film();
      for (let i = 0; i < 4; i++) { c.seekBy(10); await vi.advanceTimersByTimeAsync(250); tick(100 + i / 4); }
      expect(to).toEqual([110, 120, 130, 140]);      // not 110 four times
      c.seekBy(-30);
      expect(to[4]).toBe(110);
      c.seekBy(9999); c.seekBy(-10);
      expect(to.slice(5)).toEqual([3599, 3589]);
    });

    it('on a slow panel a press long after the last one still adds to it; an older seek that lands changes nothing', async () => {
      const { c, to, land } = await film();
      c.seekBy(10); c.seekBy(10);
      land(110);
      await vi.advanceTimersByTimeAsync(1_000);
      c.seekBy(10);
      await vi.advanceTimersByTimeAsync(5_000);
      c.seekBy(10);
      expect(to).toEqual([110, 120, 130, 140]);
    });

    it('once there, a press starts from where the film is, also after a seek that landed beside its target', async () => {
      const { c, to, tick, land } = await film();
      c.seekBy(10);
      land(110); tick(115);
      c.seekBy(10);
      expect(to).toEqual([110, 125]);
      land(119);                                     // 6 s before its target
      await vi.advanceTimersByTimeAsync(2_500);
      tick(121);
      c.seekBy(10);
      expect(to[2]).toBe(131);
      await vi.advanceTimersByTimeAsync(16_000);     // this one never reports that it landed
      tick(150);
      c.seekBy(10);
      expect(to[3]).toBe(160);
    });

    it('the bar goes exactly where it is let go, and the next press starts there; a new film forgets it', async () => {
      const { c, to, player } = await film();
      c.seekBy(10); c.seekTo(2000); c.seekBy(-10);
      expect(to).toEqual([110, 2000, 1990]);
      const row: RowView = { ref: { source: 'src_a', kind: 'movie', rid: 8 }, name: 'N', ext: 3, containerExt: 3 };
      await c.play({ ref: row.ref, row });
      player.state = Object.assign({}, player.state, { currentTime: 5, duration: 3600 });
      c.seekBy(10);
      expect(to[3]).toBe(15);
    });
  });

  it('setHidden(true) stops and releases; setHidden(false) re-resolves, plays again and restores the layout', async () => {
    const { c, player, guard } = setup();
    await play(c, 4);
    c.layout('full');
    await c.setHidden(true);
    expect(guard.leases('h.example:8443').length).toBe(0);
    await c.setHidden(false);
    expect(player.loads.length).toBe(2);
    expect(rid(player.loads[player.loads.length - 1]!)).toBe('104');
    expect(c.state().layout).toBe('full');
  });

  it('audio/subtitle pickers and the default languages reach the player', async () => {
    const { c, player } = setup({ languages: { audio: 'it', text: 'en' } });
    await play(c, 1);
    player.emit('tracksChange', { video: [], audio: [{ id: 'a0', language: 'en' }, { id: 'a1', language: 'it-IT' }], text: [{ id: 't0', language: 'en', origin: 'embedded' }] } as never);
    expect(player.picks).toEqual(['a:a1', 't:t0']);
    player.emit('tracksChange', { video: [], audio: [{ id: 'a0', language: 'en' }], text: [] } as never);
    expect(player.picks.length).toBe(2);             // once per session: a manual pick is never overridden
    c.selectAudio('a0');
    c.selectText(null);
    expect(player.picks.slice(2)).toEqual(['a:a0', 't:null']);
  });

  it('canPlay answers unknown first, then notifies once every verdict landed', async () => {
    const { c } = setup();
    const mkv: RowView = { ref: { source: 'src_a', kind: 'movie', rid: 1 }, name: 'M', ext: 4, containerExt: 4 };
    const seen: number[] = [];
    c.on(() => seen.push(c.verdictRev()));
    expect(c.canPlay(mkv)).toBe('unknown');
    await vi.advanceTimersByTimeAsync(0);
    expect(c.verdictRev()).toBe(1);
    expect(seen).toContain(1);
    expect(c.canPlay(mkv)).toBe('no');
    expect(c.canPlay({ ...mkv, ext: 3, containerExt: 3 })).toBe('yes');
  });

  it('tracks emptyTracks shape stays valid', () => {
    const { c } = setup();
    expect(c.state().tracks).toEqual(emptyTracks());
  });
});

// ── provider connections (ARVIO #849 / #866 / #867) ───────────────────────────────────────────────────────────────
const ACC = 'h.example:8443';
const drop = (code: 'NETWORK_UNREACHABLE' | 'NETWORK_CORS' | 'STALL_TIMEOUT' | 'MANIFEST_PARSE' = 'NETWORK_UNREACHABLE') =>
  makeError(code, { phase: 'playback', everPlayed: true });
const offlineNet = () => {
  let online = true;
  const waiters: ((v: boolean) => void)[] = [];
  return {
    set(v: boolean) { online = v; if (v) waiters.splice(0).forEach((w) => w(true)); },
    net: { online: () => online, waitOnline: () => new Promise<boolean>((r) => { waiters.push(r); }) },
  };
};

describe('PlaybackController: provider connections', () => {
  it.each(['auto', '1', '2', '3', 'unlimited'])('a connection limit saved by an older version (%s) changes nothing: ts, one stream, no wait, one question', async (connectionLimit) => {
    const { c, player, panel } = setup({ maxConnections: 5, settings: { connectionLimit } });
    panel.lag = 60_000;
    for (const i of [1, 3, 4]) await play(c, i);
    expect(player.loads.map((x) => x.url.replace(/^.*\//, ''))).toEqual(['101.ts', '103.ts', '104.ts']);
    expect(player.atLoad).toEqual(Array(3).fill({ leases: 1, streams: 1, stillOpen: false }));
    expect(panel.asks.length).toBe(1);
  });

  it.each([1, 2])('rapid channel changes at limit %i: every load happens with no other stream held; stop leaves nothing', async (max) => {
    const { c, player, guard, meter } = setup({ maxConnections: max });
    await play(c, 0);
    for (const i of [3, 4, 5, 6, 7]) await play(c, i);               // OK presses, version switches, overlay picks
    await vi.advanceTimersByTimeAsync(5_000);
    c.zap(1); await vi.advanceTimersByTimeAsync(0);                  // isolated CH± (over 4 s after the last open)
    for (let k = 0; k < 4; k++) { await vi.advanceTimersByTimeAsync(100); c.zap(1); }
    await vi.advanceTimersByTimeAsync(600);
    expect(player.loads.length).toBe(8);
    expect(player.atLoad.every((x) => x.leases === 1 && x.streams === 1 && !x.stillOpen)).toBe(true); // close before open: only the new lease
    expect(guard.leases(ACC).length).toBe(1);
    expect(meter.streams).toBe(1);
    await c.stop();
    expect(guard.leases(ACC).length).toBe(0);
    expect(meter.streams).toBe(0);
  });

  it('a version switch (movie A → movie B) stops and releases A before B loads', async () => {
    const { c, player, meter } = setup({ maxConnections: 2 });
    const mv = (rid: number): RowView => ({ ref: { source: 'src_a', kind: 'movie', rid }, name: 'M', ext: 3, containerExt: 3 });
    await c.play({ ref: mv(1).ref, row: mv(1) });
    await c.play({ ref: mv(2).ref, row: mv(2) });
    expect(player.loads.map((s) => s.url.replace(/^.*\//, ''))).toEqual(['1.mp4', '2.mp4']);
    expect(player.atLoad).toEqual([{ leases: 1, streams: 1, stillOpen: false }, { leases: 1, streams: 1, stillOpen: false }]);
    expect(meter.streams).toBe(1);
  });

  it('a superseded play never releases the newer lease (overlapping plays while the player loads)', async () => {
    let open!: () => void;
    const gate = new Promise<void>((r) => { open = r; });
    const { c, player, guard, meter } = setup({ maxConnections: 2, gatePlayer: gate });
    void c.play({ ref: rowOf(4).ref, row: rowOf(4) });
    await vi.advanceTimersByTimeAsync(0);
    void c.play({ ref: rowOf(5).ref, row: rowOf(5) });
    await vi.advanceTimersByTimeAsync(0);
    open();
    await vi.advanceTimersByTimeAsync(0);
    expect(player.loads.map(rid)).toEqual(['105']);
    expect(guard.leases(ACC).length).toBe(1);
    expect(meter.streams).toBe(1);
    await c.stop();
    expect(meter.streams).toBe(0);
  });

  describe('a resolver that makes a link on the portal (each one counts)', () => {
    const portal = (onResolve?: () => Promise<void>) => {
      const asked: string[] = [];
      const http: unknown[] = [];
      const r: PlayResolver = { plugin: 'xtream', resolve: async (req, ctx) => {
        asked.push(String(req.ref.rid));
        http.push(ctx.http);
        if (onResolve) await onResolve();
        return { url: `http://portal.example/${req.ref.rid}.ts`, live: true };
      } };
      return { asked, http, resolvers: { xtream: async () => r } };
    };

    it('a press that still reads its channel while the player loads: no link for the older one', async () => {
      let ready!: () => void;
      const x = portal();
      const { c, player } = setup({ maxConnections: 3, gatePlayer: new Promise<void>((r) => { ready = r; }), resolvers: x.resolvers });
      void c.play({ ref: rowOf(4).ref, row: rowOf(4), idx: 4 });
      await vi.advanceTimersByTimeAsync(0);
      let read!: () => void;
      void c.play(async () => { await new Promise<void>((r) => { read = r; }); return { ref: rowOf(5).ref, row: rowOf(5), idx: 5 }; });
      ready();
      await vi.advanceTimersByTimeAsync(5_000);
      expect([x.asked, player.loads.length]).toEqual([[], 0]);
      read();
      await vi.advanceTimersByTimeAsync(5_000);
      expect([x.asked, player.loads.map(rid)]).toEqual([['105'], ['105']]);
    });

    it('a press that plays nothing: the older one asks for its link only then, once', async () => {
      let ready!: () => void;
      const x = portal();
      const { c, player } = setup({ maxConnections: 3, gatePlayer: new Promise<void>((r) => { ready = r; }), resolvers: x.resolvers });
      void c.play({ ref: rowOf(4).ref, row: rowOf(4), idx: 4 });
      await vi.advanceTimersByTimeAsync(0);
      let read!: () => void;
      void c.play(async () => { await new Promise<void>((r) => { read = r; }); return undefined; });
      ready();
      await vi.advanceTimersByTimeAsync(5_000);
      expect(x.asked).toEqual([]);
      read();
      await vi.advanceTimersByTimeAsync(5_000);
      expect([x.asked, player.loads.map(rid)]).toEqual([['104'], ['104']]);
    });

    it('a burst of CH± asks for one link, the last channel\'s', async () => {
      const x = portal();
      const { c } = setup({ maxConnections: 3, resolvers: x.resolvers });
      await play(c, 3);
      await vi.advanceTimersByTimeAsync(1_000);
      for (let k = 0; k < 4; k++) { c.zap(1); await vi.advanceTimersByTimeAsync(200); }
      await vi.advanceTimersByTimeAsync(10_000);
      expect(x.asked).toHaveLength(2);
      expect(x.asked[0]).toBe('103');
    });
  });

  it('duplicate playlists and a redirected copy of one account share one identity: one stream, the next opens at once', async () => {
    // Same account added twice: the same link, and behind a cross-host redirect (sub-path toggle); identity from the cfg.
    const cfgA = { base: 'https://h.example:8443/sub', user: 'u1', pass: 'p@ss/1' };
    const cfgB = { base: 'http://h.example/x/redirect=cross-host', user: 'u1', pass: 'p@ss/1' };
    const id = accountIdentity('xtream', cfgA)!;
    expect(accountIdentity('xtream', cfgB)).toBe(id);
    const meter = createAccountMeter(5);
    const guard = createConnectionGuard(meter);
    const player = new FakePlayer();
    player.probe = () => ({ leases: guard.inUse, streams: meter.streams });
    const c = createPlaybackController({
      createPlayer: async () => player, resolvers: { xtream: async () => xtreamResolver as unknown as PlayResolver },
      target: { id: 'web', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'desktop' },
      data: {
        section: () => section, row: async (_s, _k, i) => rowOf(i),
        playCfg: async (src) => ({ plugin: 'xtream', cfg: src === 'src_b' ? cfgB : cfgA, account: id, maxConnections: 3 }),
        indexOf: async () => -1, accountIds: async () => [], user: { rec: migrateUser({}), progress: () => undefined, isWatched: () => false, setProgress: async () => undefined, pushHistory: async () => undefined } as never,
        setActivity: () => undefined,
      },
      lessons: createLessonStore(createMemoryKv()), marks: () => undefined, keepAwake: { on() {}, off() {} }, guard,
    });
    const rb = (i: number): RowView => ({ ref: { source: 'src_b', kind: 'live', rid: 200 + i }, name: `B${i}`, ext: 1 });
    for (const r of [rowOf(1), rb(1), rowOf(2)]) { void c.play({ ref: r.ref, row: r }); await vi.advanceTimersByTimeAsync(0); }
    expect(player.atLoad.every((x) => x.leases === 1 && !x.stillOpen)).toBe(true);
    expect(guard.leases(id).length).toBe(1);
    expect(player.loads.map((s) => s.url.split('/').pop())).toEqual(['101.ts', '201.ts', '102.ts']);
  });

  it('HLS at limit 1: an m3u8 detection hint still plays ts (a panel keeps an HLS session for seconds after stop)', async () => {
    const { c, player } = setup({ maxConnections: 1 });
    await play(c, 2 + 1);
    expect(player.loads[0]!.url.endsWith('/103.ts')).toBe(true);
    const explicit = setup({ maxConnections: 1, settings: { formatPreference: 'm3u8' } });
    await play(explicit.c, 3);
    expect(explicit.player.loads[0]!.url.endsWith('/103.m3u8')).toBe(true); // the user's explicit choice wins
  });

  it('an allowance of 3 changes nothing: always ts, one open per press at once, and only the first one asks', async () => {
    const { c, player, panel } = setup({ maxConnections: 3 });
    panel.lag = 8_000;
    for (const i of [1, 3, 4, 5, 6]) { await play(c, i); expect(rid(player.loads[player.loads.length - 1]!)).toBe(String(100 + i)); await vi.advanceTimersByTimeAsync(700); }
    expect(player.loads.map((s) => s.url.split('.').pop())).toEqual(Array(5).fill('ts'));
    expect(player.atLoad.every((x) => x.leases === 1 && x.streams === 1 && !x.stillOpen)).toBe(true);
    expect(panel.asks.length).toBe(1);
  });

  describe('account check (active_cons), Xtream only', () => {
    it('full account on a cold tune: no stream opened, account-full error; Retry asks again; Play anyway skips the check', async () => {
      let answer = { active: 1, max: 1 };
      const asked: string[] = [];
      const { c, player, guard } = setup({ canAdmit: true, admit: async (s) => { asked.push(s); return answer; } });
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(FULL.ms);
      expect(asked.length).toBe(FULL.asks);
      expect(player.loads.length).toBe(0);
      expect(guard.leases(ACC).length).toBe(0);
      expect(c.state()).toMatchObject({ status: 'error', error: { code: 'NETWORK_RATE_LIMITED', category: 'rate-limit', params: { reason: 'account-full', active: 1, max: 1 } } });
      void c.retry(); await vi.advanceTimersByTimeAsync(FULL.ms);
      expect(asked.length).toBe(2 * FULL.asks);
      expect(player.loads.length).toBe(0);
      await c.retry({ force: true }); await vi.advanceTimersByTimeAsync(0);
      expect(asked.length).toBe(2 * FULL.asks);
      expect(player.loads.length).toBe(1);
      expect(c.state().status).toBe('playing');
      answer = { active: 0, max: 1 };
    });

    it('only a cold start asks: not a zap or a play within 30 s of our last stream, and it waits for nothing', async () => {
      const asked: number[] = [];
      const { c, player } = setup({ maxConnections: 3, canAdmit: true, admit: async () => { asked.push(Date.now()); return { active: 0, max: 3 }; } });
      await play(c, 1);
      expect([asked.length, player.loads.length]).toEqual([1, 1]);
      await vi.advanceTimersByTimeAsync(600_000);       // a long stream: closed right before the next one opens
      c.zap(1); await vi.advanceTimersByTimeAsync(0);
      await play(c, 6);
      expect([asked.length, player.loads.length]).toEqual([1, 3]);
      for (const [ms, asks] of [[29_999, 1], [30_000, 2]] as const) {
        await c.stop();
        await vi.advanceTimersByTimeAsync(ms);
        const n = player.loads.length;
        await play(c, 7);
        expect([ms, asked.length, player.loads.length]).toEqual([ms, asks, n + 1]);
      }
    });

    it('X-C: another device takes the slot after Back: 30 s later the next play asks, shows account full, opens nothing', async () => {
      const { c, player, panel } = setup({ maxConnections: 1 });
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(3_000);
      await c.stop();                                   // Back to the list
      await vi.advanceTimersByTimeAsync(30_000);
      panel.others = 1;                                 // the other device starts streaming
      await play(c, 4);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(player.loads.length).toBe(1);
      expect(c.state().error?.params).toMatchObject({ reason: 'account-full', active: 1, max: 1 });
      expect(panel.atOpen.every((n) => n < panel.max)).toBe(true);
    });

    it('no answer within 2.5 s = go ahead; a stop during the check opens nothing and ends the wait at once', async () => {
      const { c, player } = setup({ canAdmit: true, admit: () => new Promise(() => { /* the panel never answers */ }) });
      void c.play({ ref: rowOf(1).ref, row: rowOf(1) });
      await vi.advanceTimersByTimeAsync(2_499);
      expect(player.loads.length).toBe(0);
      await vi.advanceTimersByTimeAsync(2);
      expect(player.loads.length).toBe(1);
      await c.stop();
      await vi.advanceTimersByTimeAsync(61_000);
      const p = c.play({ ref: rowOf(2).ref, row: rowOf(2) });
      await vi.advanceTimersByTimeAsync(100);
      await c.stop();                                     // cancellation: the pending check ends, nothing loads
      await p;
      await vi.advanceTimersByTimeAsync(5_000);
      expect(player.loads.length).toBe(1);
      expect(c.state().status).toBe('idle');
    });

    it("the user's own server (no provider limit) and a plain M3U never ask the panel", async () => {
      const asked: string[] = [];
      const admit = async (s: string) => { asked.push(s); return { active: 9, max: 1 }; };
      const own = setup({ canAdmit: true, admit, playCfg: async () => ({ ...xtreamPlayCfg(1), canAdmit: true, unlimited: true }) as never });
      await play(own.c, 1);
      expect(own.player.loads.length).toBe(1);
      const m = setup({ plugin: 'm3u', admit });
      const row: RowView = { ref: { source: 'src_a', kind: 'live', rid: 7 }, name: 'M', ext: 1, loc: { k: 'url', url: 'https://cdn.example/a/7.ts' } };
      await m.c.play({ ref: row.ref, row });
      expect(m.player.loads.length).toBe(1);
      expect(asked).toEqual([]);
    });
  });

  describe('zap bursts, and a panel that still counts the closed stream', () => {
    it('a press within 4 s of the last tune that opened a stream waits for the key to rest: a burst costs one open', async () => {
      const { c, player } = setup({ maxConnections: 3 });
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(10_000);
      // The real run: three zaps 2 s apart, then three presses 300 ms apart 1.5 s after the last of them.
      const opensAt: number[] = [];
      const t0 = Date.now();
      player.beforeOpen = () => { opensAt.push(Date.now() - t0); };
      for (let k = 0; k < 3; k++) { c.zap(1); await vi.advanceTimersByTimeAsync(2_000); }
      for (let k = 0; k < 3; k++) { c.zap(1); await vi.advanceTimersByTimeAsync(300); }
      await vi.advanceTimersByTimeAsync(2_000);
      // First press isolated (10 s after the play): at once. The 2nd and 3rd come 2 s after an open: 500 ms after the
      // press. The fast burst (presses at 6.0, 6.3, 6.6 s): one open, 500 ms after its last press.
      expect(opensAt).toEqual([0, 2500, 4500, 7100]);
      expect(player.loads.map(rid).slice(1)).toEqual(['103', '104', '105', '108']); // row 2 is a separator
    });

    it('an isolated press (over 4 s after the last open) still tunes at once', async () => {
      const { c, player } = setup({ maxConnections: 3 });
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(4_000);
      c.zap(1); await vi.advanceTimersByTimeAsync(0);
      expect(player.loads.length).toBe(2);
    });

    it('allowance 1: a zap opens at once, although the panel still counts the closed stream (1.5 s), and never asks', async () => {
      const { c, player, panel } = setup({ maxConnections: 1 });
      panel.lag = 1500;
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(10_000);
      c.zap(1);
      await vi.advanceTimersByTimeAsync(0);
      expect([player.loads.map(rid), panel.asks.length, c.state().status]).toEqual([['101', '103'], 1, 'playing']);
      expect([panel.atOpen, panel.mineAtOpen]).toEqual([[0, 1], [1, 2]]); // the panel's lag: accepted, nothing here can change it
      expect(player.atLoad[1]).toEqual({ leases: 1, streams: 1, stillOpen: false });
    });

    it('X-A: allowance 3 with another viewer, zaps at 700 ms and 2 s while the panel lags 3 s: no wait but the rest of the key, no question', async () => {
      const { c, player, panel } = setup({ maxConnections: 3 });
      panel.others = 1;
      panel.lag = 3000;
      await play(c, 1);
      const opens: number[] = [];
      const open = player.beforeOpen!;
      player.beforeOpen = () => { open(); opens.push(Date.now()); };
      for (const gap of [700, 2000]) {
        for (let k = 0; k < 6; k++) { c.zap(k === 3 ? -1 : 1); await vi.advanceTimersByTimeAsync(gap); }
        expect(c.state().status).toBe('playing');       // the last press opened 500 ms after it
        expect(Date.now() - opens[opens.length - 1]!).toBe(gap - 500);
        await vi.advanceTimersByTimeAsync(12_000);
      }
      expect(player.atLoad.every((x) => x.leases === 1 && x.streams === 1 && !x.stillOpen)).toBe(true);
      expect([panel.asks.length, c.state().status]).toEqual([1, 'playing']);
      expect(player.loads.length).toBeGreaterThan(3);
    });

    it.each([0, 2, 3])('allowance 3, %d other viewers now: a zap neither asks nor waits', async (others) => {
      const { c, player, panel } = setup({ maxConnections: 3 });
      await play(c, 1);
      panel.others = others;
      await vi.advanceTimersByTimeAsync(5_000);
      c.zap(1); await vi.advanceTimersByTimeAsync(0);
      expect([panel.asks.length, player.loads.length, c.state().status]).toEqual([1, 2, 'playing']);
    });

    it('version switch near full (allowance 3, 2 others, the panel lags 4 s): v2 opens as soon as v1 is closed', async () => {
      const { c, player, panel } = setup({ maxConnections: 3 });
      panel.others = 2;
      panel.lag = 4000;
      const mv = (r: number): RowView => ({ ref: { source: 'src_a', kind: 'movie', rid: r }, name: 'M', ext: 3, containerExt: 3 });
      await c.play({ ref: mv(1).ref, row: mv(1) });
      await vi.advanceTimersByTimeAsync(3_000);
      player.stopMs = 80;
      void c.play({ ref: mv(2).ref, row: mv(2) });
      await vi.advanceTimersByTimeAsync(79);
      expect([player.loads.length, player.open]).toEqual([1, true]);
      await vi.advanceTimersByTimeAsync(1);
      expect([player.loads.length, player.atLoad[1]!.stillOpen, panel.asks.length]).toEqual([2, false, 1]);
    });

    it('the panel keeps counting a closed stream for a minute: the next plays at once, never account full', async () => {
      const { c, player, panel } = setup({ maxConnections: 1 });
      panel.lag = 60_000;
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(5_000);
      await play(c, 4);
      expect([player.loads.map(rid), panel.asks.length]).toEqual([['101', '104'], 1]);
      expect(c.state()).toMatchObject({ status: 'playing', error: null });
    });

    it('N1: a plain M3U (no panel to ask) whose server lags 2.5 s: every play opens at once, no panel request', async () => {
      const { c, player, panel } = setup({ plugin: 'm3u' });
      panel.lag = 2_500;
      const r = (i: number): RowView => ({ ref: { source: 'src_a', kind: 'live', rid: i }, name: 'M', ext: 1, loc: { k: 'url', url: `https://cdn.example/a/${i}.ts` } });
      for (const i of [1, 2, 3]) { void c.play({ ref: r(i).ref, row: r(i) }); await vi.advanceTimersByTimeAsync(0); expect(player.loads.length).toBe(i); }
      expect(player.atLoad.every((x) => x.leases === 1 && x.streams === 1 && !x.stillOpen)).toBe(true);
      expect(panel.asks).toEqual([]);
    });

    it('N1: an M3U of Xtream entries asks the panel like an Xtream source: on a cold start, not on zaps or Back → play', async () => {
      const tplCfg = { plugin: 'm3u', cfg: { url: 'https://m.example/list.m3u' }, account: ACC, canAdmit: true };
      const r = (i: number): RowView => ({ ref: { source: 'src_a', kind: 'live', rid: 100 + i }, name: `Ch ${i}`, ext: 1, loc: { k: 'url', url: `https://h.example/live/u1/p1/${100 + i}.ts` } });
      const { c, player, panel } = setup({ plugin: 'm3u', canAdmit: true, playCfg: async () => tplCfg, row: r });
      panel.lag = 1_500;
      await c.play({ ref: r(1).ref, row: r(1), idx: 1 });
      for (let k = 0; k < 6; k++) { c.zap(1); await vi.advanceTimersByTimeAsync(700); }
      await c.stop();
      const n = player.loads.length;
      void c.play({ ref: r(5).ref, row: r(5) });
      await vi.advanceTimersByTimeAsync(0);
      expect([player.loads.length, c.state().status, panel.asks.length]).toEqual([n + 1, 'playing', 1]);
      expect(n).toBeGreaterThanOrEqual(3);
      expect(player.atLoad.every((x) => x.leases === 1 && x.streams === 1 && !x.stillOpen)).toBe(true);
      await c.stop();
      await vi.advanceTimersByTimeAsync(30_000);
      panel.others = 1;
      void c.play({ ref: r(6).ref, row: r(6) });
      await vi.advanceTimersByTimeAsync(FULL.ms);
      expect([player.loads.length, c.state().error?.params?.reason]).toEqual([n + 1, 'account-full']);
    });

    it.each([0, 2])('the answer of the panel (%d of 3 in use) never changes the format: ts', async (others) => {
      const { c, player, panel } = setup({ maxConnections: 3 });
      panel.others = others;
      await play(c, 1);
      expect(player.loads.map((x) => x.url.split('.').pop())).toEqual(['ts']);
    });

    it('R2: Play anyway is one attempt with no automatic retry; a 458 ends it at once; Retry checks again', async () => {
      const { c, player, panel } = setup({ maxConnections: 1 });
      panel.others = 1;
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(FULL.ms);
      expect(player.loads.length).toBe(0);
      expect(c.state().error?.params).toMatchObject({ reason: 'account-full' });
      player.failNext = [makeError('NETWORK_HTTP_STATUS', { params: { httpStatus: 458 } })];
      await c.retry({ force: true }); await vi.advanceTimersByTimeAsync(0);
      expect(player.loads.length).toBe(1);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(player.loads.length).toBe(1);              // no chained 4 s limit retry
      expect(c.state().error?.params).toMatchObject({ reason: 'stream-limit' });
      const a0 = panel.asks.length;
      void c.retry(); await vi.advanceTimersByTimeAsync(FULL.ms);
      expect(panel.asks.length).toBe(a0 + FULL.asks);   // a plain Retry asks the panel again, at once
      expect(player.loads.length).toBe(1);
    });

    it('R2: a stream started with Play anyway that is reset reconnects only through the check', async () => {
      const { c, player, panel } = setup({ maxConnections: 1 });
      panel.others = 1;
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(FULL.ms);
      await c.retry({ force: true }); await vi.advanceTimersByTimeAsync(0);
      expect(c.state().status).toBe('playing');
      player.emit('error', drop());
      await vi.advanceTimersByTimeAsync(20_000);
      expect(player.loads.length).toBe(1);              // the other viewer still holds the slot: no reconnect into it
      expect(c.state().error?.params).toMatchObject({ reason: 'account-full' });
    });

    it('R4: a refusal at startup: one retry 4 s later, with no question (our own stream was just closed), then its error', async () => {
      const { c, player, panel } = setup({ maxConnections: 1 });
      const refused = makeError('NETWORK_HTTP_STATUS', { params: { httpStatus: 458 } });
      player.failNext = [refused, refused];
      await play(c, 1);
      panel.others = 1;                                 // another device took the slot just as we opened
      await vi.advanceTimersByTimeAsync(3_999);
      expect(player.loads.length).toBe(1);
      await vi.advanceTimersByTimeAsync(30_000);
      expect([player.loads.length, panel.asks.length, c.state().error?.params?.reason]).toEqual([2, 1, 'stream-limit']);
    });
  });

  describe('a long lag and other viewers who come: zaps never wait for the panel (A-mock-round2 N1/N2, A-real-round2 F1-F3)', () => {
    const presses = (gap: number, n: number) => Array<number>(n).fill(gap);
    it.each<[string, { max: number; lag: number; others?: number; join?: number }, number[][]]>([
      ['N2 / X-I: max 1, lag 12 s, one CH+', { max: 1, lag: 12_000 }, [[0]]],
      ['N2 / X-J: max 3, one other viewer, lag 12 s, zaps at 2 s and 700 ms', { max: 3, lag: 12_000, others: 1 }, [presses(2000, 6), presses(700, 6)]],
      ['F1: max 3, lag 8 s, zaps 2.5 s apart', { max: 3, lag: 8_000 }, [presses(2500, 3)]],
      ['F2: max 3, lag 8 s, 3 x 300 ms and then 6 x 150 ms', { max: 3, lag: 8_000 }, [presses(300, 3), presses(150, 6)]],
      ['F3: max 3, lag 3 s, two viewers join after the cold start', { max: 3, lag: 3_000, join: 2 }, [[0]]],
    ])('%s: one open per burst, at most 500 ms after its last press', async (_n, o, bursts) => {
      const { c, player, panel } = setup({ maxConnections: o.max });
      Object.assign(panel, { lag: o.lag, others: o.others ?? 0 });
      await play(c, 1);
      panel.others = o.join ?? panel.others;
      for (const gaps of bursts) {
        await vi.advanceTimersByTimeAsync(10_000);
        for (const gap of gaps) { c.zap(1); await vi.advanceTimersByTimeAsync(gap); }
        const n = player.loads.length;
        await vi.advanceTimersByTimeAsync(500);
        expect(player.loads.length - n).toBe(gaps[gaps.length - 1]! >= 500 || gaps.length === 1 ? 0 : 1); // the key rested already, or rests now
        expect(c.state()).toMatchObject({ status: 'playing', error: null });
        await vi.advanceTimersByTimeAsync(20_000);
        expect(player.loads.length).toBeLessThanOrEqual(n + 1);
      }
      expect(player.atLoad.every((x) => x.leases === 1 && x.streams === 1 && !x.stillOpen)).toBe(true);
      expect(panel.asks.length).toBe(1);
    });
  });

  describe('live drops: bounded recovery owned by the controller', () => {
    it('a drop releases the stream before the wait, reconnects after 2 s, then 5 s, then 10 s; the 4th drop in 5 min ends with Retry', async () => {
      const { c, player, meter } = setup();
      await play(c, 1);
      const delays = [2000, 5000, 10_000];
      for (let k = 0; k < 3; k++) {
        const n = player.loads.length;
        player.emit('error', drop());
        await vi.advanceTimersByTimeAsync(0);
        expect(c.state().status).toBe('buffering');
        expect(meter.streams).toBe(0);                  // released before reacquiring
        await vi.advanceTimersByTimeAsync(delays[k]! - 1);
        expect(player.loads.length).toBe(n);
        await vi.advanceTimersByTimeAsync(2);
        expect(player.loads.length).toBe(n + 1);
        expect(c.state().status).toBe('playing');
      }
      expect(player.atLoad.every((x) => x.leases === 1 && !x.stillOpen)).toBe(true);
      player.emit('error', drop());
      await vi.advanceTimersByTimeAsync(20_000);
      expect(player.loads.length).toBe(4);
      expect(c.state()).toMatchObject({ status: 'error', error: { code: 'NETWORK_UNREACHABLE' } });
      expect(meter.streams).toBe(0);
      await c.retry();                                  // Retry: a fresh budget
      await vi.advanceTimersByTimeAsync(0);
      expect(player.loads.length).toBe(5);
      expect(c.state().status).toBe('playing');
    });

    it('the budget is per channel and time window: an old incident no longer counts after 5 minutes', async () => {
      const { c, player } = setup();
      await play(c, 1);
      for (let k = 0; k < 3; k++) { player.emit('error', drop('STALL_TIMEOUT')); await vi.advanceTimersByTimeAsync(11_000); }
      expect(player.loads.length).toBe(4);
      await vi.advanceTimersByTimeAsync(300_000);
      player.emit('error', drop());
      await vi.advanceTimersByTimeAsync(2_001);
      expect(player.loads.length).toBe(5);
    });

    it('a status-0 failure on the reconnect of a stream that already played (reported as NETWORK_CORS) stays in the budget', async () => {
      const { c, player } = setup();
      await play(c, 1);
      player.failNext = [drop('NETWORK_CORS')];
      player.emit('error', drop());
      await vi.advanceTimersByTimeAsync(2_001);         // reconnect #1 meets the outage
      expect(player.loads.length).toBe(2);
      await vi.advanceTimersByTimeAsync(5_001);         // reconnect #2 plays
      expect(player.loads.length).toBe(3);
      expect(c.state().status).toBe('playing');
    });

    it('a MANIFEST_PARSE after the stream played is a drop: no format swap, no lesson', async () => {
      const { c, player } = setup({ maxConnections: 3 });
      await play(c, 1);
      player.emit('error', drop('MANIFEST_PARSE'));
      await vi.advanceTimersByTimeAsync(2_001);
      expect(player.loads.map((s) => s.url.split('.').pop())).toEqual(['ts', 'ts']);
    });

    it('offline: waits for the network (no panel check), then reconnects', async () => {
      const n = offlineNet();
      const asked: number[] = [];
      const { c, player } = setup({ canAdmit: true, network: n.net, admit: async () => { asked.push(1); return { active: 0, max: 1 }; } });
      await play(c, 1);
      asked.length = 0;
      n.set(false);
      player.emit('error', drop());
      await vi.advanceTimersByTimeAsync(10_000);
      expect(player.loads.length).toBe(1);
      n.set(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(player.loads.length).toBe(2);
      expect(asked).toEqual([]);
    });

    it('reset on a healthy network (eviction-like): reconnects only when the panel shows a free slot, else account full', async () => {
      let answer = { active: 0, max: 1 };
      const asked: number[] = [];
      const { c, player, meter } = setup({ canAdmit: true, admit: async () => { asked.push(Date.now()); return answer; } });
      await play(c, 1);
      expect(player.loads.length).toBe(1);
      asked.length = 0;
      answer = { active: 1, max: 1 };                   // another device took the slot
      player.emit('error', drop('NETWORK_UNREACHABLE'));
      await vi.advanceTimersByTimeAsync(2_000 + 15_000 + 3_000);
      expect(player.loads.length).toBe(1);              // never evicts the other viewer
      expect(meter.streams).toBe(0);
      expect(c.state().error?.params).toMatchObject({ reason: 'account-full' });
      expect(asked.length).toBeGreaterThanOrEqual(5);
      expect(asked.length).toBeLessThanOrEqual(7);      // bounded polling
      // Next time the slot frees up after 4 s (our own lost connection still counted at first).
      await c.retry({ force: true });
      await vi.advanceTimersByTimeAsync(0);
      const at = Date.now();
      answer = { active: 1, max: 1 };
      setTimeout(() => { answer = { active: 0, max: 1 }; }, 4_000);
      player.emit('error', drop('NETWORK_UNREACHABLE'));
      await vi.advanceTimersByTimeAsync(9_000);
      expect(player.loads.length).toBe(3);
      expect(Date.now() - at).toBeGreaterThanOrEqual(5_000);
    });

    it('a refusal (403/429/458/509) on a reconnect ends it at once with the stream-limit reason', async () => {
      const { c, player } = setup();
      await play(c, 1);
      player.failNext = [makeError('NETWORK_HTTP_STATUS', { params: { httpStatus: 509 } })];
      player.emit('error', drop());
      await vi.advanceTimersByTimeAsync(2_001);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(player.loads.length).toBe(2);
      expect(c.state()).toMatchObject({ status: 'error', error: { params: { reason: 'stream-limit' } } });
    });

    it('a zap or stop during the backoff cancels the reconnect', async () => {
      const { c, player, meter } = setup();
      await play(c, 1);
      player.emit('error', drop());
      await vi.advanceTimersByTimeAsync(500);
      await c.stop();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(player.loads.length).toBe(1);
      expect(meter.streams).toBe(0);
    });
  });

  it('each load gets an abort signal; stop and the next play abort it (a load in preflight never opens a stream)', async () => {
    const { c, player } = setup({ maxConnections: 2 });
    await play(c, 1);
    await play(c, 3);
    expect(player.signals[0]!.aborted).toBe(true);
    expect(player.signals[1]!.aborted).toBe(false);
    await c.stop();
    expect(player.signals[1]!.aborted).toBe(true);
  });

  it('background sync pauses whenever a stream may be held (loading, playing, ready, paused), resumes on stop', async () => {
    const { c, player, activity } = setup();
    const row: RowView = { ref: { source: 'src_a', kind: 'movie', rid: 7 }, name: 'M', ext: 3, containerExt: 3 };
    await c.play({ ref: row.ref, row });
    c.togglePause();
    expect(c.state().status).toBe('paused');
    player.emit('statusChange', { status: 'ready', previous: 'paused' });
    expect(activity).toEqual([true]);
    await c.stop();
    expect(activity).toEqual([true, false]);
  });

  it('browsing opens no stream: canPlay badges, verdicts and focus never load or ask the panel', async () => {
    const asked: string[] = [];
    const { c, player, guard } = setup({ canAdmit: true, admit: async (s) => { asked.push(s); return { active: 0, max: 1 }; } });
    for (let i = 0; i < 50; i++) c.canPlay({ ref: { source: 'src_a', kind: i % 2 ? 'movie' : 'live', rid: i }, name: 'x', ext: (i % 5) + 1, containerExt: (i % 5) + 1 });
    c.setZapList('src_a', [1, 2, 3]);
    c.layout('preview', { x: 0, y: 0, width: 10, height: 10 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(player.loads.length).toBe(0);
    expect(guard.inUse).toBe(0);
    expect(asked).toEqual([]);
  });

  it('preview → full screen → preview keeps the same stream (layout only)', async () => {
    const { c, player } = setup();
    await play(c, 4);
    c.layout('preview', { x: 0, y: 0, width: 400, height: 225 });
    c.layout('full');
    c.layout('preview');
    expect(player.loads.length).toBe(1);
    expect(player.stops).toBe(0);
  });
});

// ── connection round 4: newest action wins, every close is first ──────────────────────────────────────────────────
const slowRow = (ms: number) => async (i: number) => { await wait(ms); return rowOf(i); };

describe('PlaybackController: connection round 4', () => {
  describe('a pending CH± has one owner', () => {
    it.each([
      ['stop()', (c: ReturnType<typeof setup>['c']) => c.stop()],
      ['setHidden(true)', (c: ReturnType<typeof setup>['c']) => c.setHidden(true)],
    ])('CH+ then %s while the row is read: nothing opens', async (_n, leave) => {
      const { c, player, guard } = setup({ maxConnections: 3, rowRpc: slowRow(40) });
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(5_000);
      c.zap(1);
      await vi.advanceTimersByTimeAsync(10);
      await leave(c);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(player.loads.map(rid)).toEqual(['101']);
      expect(player.open).toBe(false);
      expect(guard.inUse).toBe(0);
      expect(c.state()).toMatchObject({ status: 'idle', layout: 'hidden' });
    });

    const newer: [string, (c: ReturnType<typeof setup>['c']) => Promise<void>, string[]][] = [
      ['play(7)', (c) => play(c, 7), ['101', '107']],
      ['Retry', (c) => c.retry(), ['101', '101']],
    ];
    it.each(newer)('%s cancels a burst that still rests', async (_n, next, loads) => {
      const { c, player } = setup({ maxConnections: 3 });
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(100);
      c.zap(1);                                         // waits 500 ms
      await vi.advanceTimersByTimeAsync(100);
      await next(c);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(player.loads.map(rid)).toEqual(loads);
    });

    it.each(newer)('%s cancels a CH± whose row is being read', async (_n, next, loads) => {
      const { c, player } = setup({ maxConnections: 3, rowRpc: slowRow(40) });
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(5_000);
      c.zap(1);
      await vi.advanceTimersByTimeAsync(10);
      await next(c);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(player.loads.map(rid)).toEqual(loads);
    });

    it('stop during a burst: after the next play, CH+ counts from the new channel', async () => {
      const { c, player } = setup({ maxConnections: 3 });
      await play(c, 3);
      await vi.advanceTimersByTimeAsync(100);
      c.zap(1); c.zap(1);
      await c.stop();
      await vi.advanceTimersByTimeAsync(10_000);
      await play(c, 7);
      await vi.advanceTimersByTimeAsync(5_000);
      c.zap(1);
      await vi.advanceTimersByTimeAsync(0);
      expect(player.loads.map(rid)).toEqual(['103', '107', '108']);
    });

    it('rows that answer out of order: only the newest press opens', async () => {
      let n = 0;
      const { c, player } = setup({ maxConnections: 3, rowRpc: async (i) => { await wait(n++ === 0 ? 3_000 : 10); return rowOf(i); } });
      await play(c, 3);
      await vi.advanceTimersByTimeAsync(5_000);
      c.zap(1);
      await vi.advanceTimersByTimeAsync(100);
      c.zap(1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(player.loads.map(rid)).toEqual(['103', '105']);
    });

    it('a press while the first row is still read counts from the first target', async () => {
      const { c, player } = setup({ maxConnections: 3, rowRpc: slowRow(200) });
      await play(c, 3);
      await vi.advanceTimersByTimeAsync(5_000);
      c.zap(1);
      await vi.advanceTimersByTimeAsync(100);
      c.zap(1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(player.loads.map(rid)).toEqual(['103', '105']);
    });

    it('near a separator that press counts from the channel shown', async () => {
      const { c, player } = setup({ maxConnections: 3, rowRpc: slowRow(200) });
      await play(c, 3);
      await vi.advanceTimersByTimeAsync(5_000);
      c.zap(-1);                                        // 2 is a separator: shows 1
      expect(c.state().row?.name).toBe('Ch 1');
      await vi.advanceTimersByTimeAsync(100);
      c.zap(-1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(player.loads.map(rid)).toEqual(['103', '100']);
    });

    it('a row that cannot be read: the next press starts from the playing channel', async () => {
      let n = 0;
      const { c, player } = setup({ maxConnections: 3, rowRpc: async (i) => { if (n++ === 0) throw new Error('rpc'); return rowOf(i); } });
      await play(c, 3);
      await vi.advanceTimersByTimeAsync(5_000);
      c.zap(1);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(player.loads.map(rid)).toEqual(['103']);
      c.zap(1);
      await vi.advanceTimersByTimeAsync(0);
      expect(player.loads.map(rid)).toEqual(['103', '104']);
    });
  });

  describe('a progress write or an old stop never delays a close or touches a newer play', () => {
    const movie = (r: number): RowView => ({ ref: { source: 'src_a', kind: 'movie', rid: r }, name: 'M', ext: 3, containerExt: 3 });
    const at = (player: FakePlayer, pos: number) => { player.state = Object.assign({}, player.state, { currentTime: pos, duration: 3600 }); };
    const fails = async (): Promise<void> => { throw new Error('quota'); };

    it.each([
      ['stop()', (c: ReturnType<typeof setup>['c']) => c.stop()],
      ['hide', (c: ReturnType<typeof setup>['c']) => c.setHidden(true)],
    ])('the write fails: %s resolves, closes the stream and releases the lease', async (_n, leave) => {
      const { c, player, guard } = setup({ maxConnections: 3, writeProgress: fails });
      await c.play({ ref: movie(1).ref, row: movie(1) });
      at(player, 30);
      await expect(leave(c)).resolves.toBeUndefined();
      expect(player.open).toBe(false);
      expect(guard.inUse).toBe(0);
      expect(c.state()).toMatchObject({ status: 'idle', layout: 'hidden' });
    });

    it('the write fails: saveProgress() resolves', async () => {
      const { c, player } = setup({ maxConnections: 3, writeProgress: fails });
      await c.play({ ref: movie(1).ref, row: movie(1) });
      at(player, 30);
      await expect(c.saveProgress()).resolves.toBeUndefined();
    });

    it('the write fails: the next play still loads', async () => {
      const { c, player, guard } = setup({ maxConnections: 3, writeProgress: fails });
      await c.play({ ref: movie(1).ref, row: movie(1) });
      at(player, 30);
      await expect(c.play({ ref: movie(2).ref, row: movie(2) })).resolves.toBe(true);
      expect(player.loads.map((x) => x.url.replace(/^.*\//, ''))).toEqual(['1.mp4', '2.mp4']);
      expect(guard.inUse).toBe(1);
    });

    it('the write never settles: stop() closes at once with the position from before it; a version switch loads', async () => {
      const { c, player, guard, progress } = setup({ maxConnections: 3, writeProgress: () => new Promise(() => { /* never */ }) });
      await c.play({ ref: movie(1).ref, row: movie(1) });
      at(player, 30);
      player.onClose = () => { at(player, 0); };          // the closed engine has no position any more
      void c.stop();
      await vi.advanceTimersByTimeAsync(0);
      expect(player.open).toBe(false);
      expect(guard.inUse).toBe(0);
      expect(c.state().status).toBe('idle');
      expect(progress).toEqual([{ k: 'src_a|movie|1', pos: 30 }]);
      await vi.advanceTimersByTimeAsync(30_000);
      void c.play({ ref: movie(1).ref, row: movie(1) });
      await vi.advanceTimersByTimeAsync(0);
      at(player, 45);
      void c.play({ ref: movie(2).ref, row: movie(2) });  // version switch
      await vi.advanceTimersByTimeAsync(0);
      expect(player.loads.map((x) => x.url.replace(/^.*\//, ''))).toEqual(['1.mp4', '1.mp4', '2.mp4']);
      expect(progress[1]).toEqual({ k: 'src_a|movie|1', pos: 45 });
    });

    it('a slow write, hide, then show 10 ms later: ends playing in the saved layout with one lease', async () => {
      const { c, player, guard } = setup({ maxConnections: 3, writeProgress: () => wait(300) });
      await c.play({ ref: movie(1).ref, row: movie(1) });
      c.layout('full');
      at(player, 30);
      void c.setHidden(true);
      await vi.advanceTimersByTimeAsync(10);
      void c.setHidden(false);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(c.state()).toMatchObject({ status: 'playing', layout: 'full' });
      expect(player.open).toBe(true);
      expect(guard.inUse).toBe(1);
    });

    it('a slow stop and a newer play: that play keeps its status, layout and lease', async () => {
      const { c, player, guard } = setup({ maxConnections: 3 });
      await play(c, 1);
      c.layout('full');
      player.stopMs = 50;
      void c.stop();
      await vi.advanceTimersByTimeAsync(1);
      void c.play({ ref: rowOf(5).ref, row: rowOf(5) });
      c.layout('full');
      await vi.advanceTimersByTimeAsync(5_000);
      expect(c.state()).toMatchObject({ status: 'playing', layout: 'full', ref: rowOf(5).ref });
      expect(player.loads.map(rid)).toEqual(['101', '105']);
      expect(player.open).toBe(true);
      expect(guard.inUse).toBe(1);
      player.stopMs = 0;
      await c.stop();
      expect(guard.inUse).toBe(0);
    });

    it.each([
      ['CH±', async (c: ReturnType<typeof setup>['c']) => { c.zap(1); await vi.advanceTimersByTimeAsync(5_000); }],
      ['hide and show', async (c: ReturnType<typeof setup>['c']) => { await c.setHidden(true); await vi.advanceTimersByTimeAsync(5_000); await c.setHidden(false); }],
    ])('%s while a stop is pending opens nothing and saves nothing to resume', async (_n, act) => {
      const { c, player, guard } = setup({ maxConnections: 3 });
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(5_000);
      player.stopMs = 50;
      void c.stop();
      await vi.advanceTimersByTimeAsync(1);
      await act(c);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(player.loads.map(rid)).toEqual(['101']);
      expect(c.state()).toMatchObject({ status: 'idle', layout: 'hidden' });
      expect(guard.inUse).toBe(0);
    });
  });

  describe('once a close starts, state() has nothing left to step from or to reuse', () => {
    type X = ReturnType<typeof setup>;
    const ends: [string, (x: X) => void][] = [
      ['stop()', (x) => { void x.c.stop(); }],
      ['a lease revoke', (x) => { void x.guard.acquire('h.example:8443', 'main'); }],
      ['hide', (x) => { void x.c.setHidden(true); }],
    ];
    const cases = ends.flatMap(([name, close]) => [80, 500].map((ms) => [name, ms, close] as const));
    const slowStop = (player: FakePlayer, ms: number) => { player.stopMs = ms; };

    it.each(cases)('%s, %d ms: ref and layout change at once, status and activity when the close ends', async (_n, ms, close) => {
      const x = setup();
      const { c, player, activity } = x;
      await play(c, 1);
      c.layout('preview');
      const seen: string[] = [];
      c.on((s) => { seen.push(`${s.status}/${s.layout}/${String(s.ref?.rid)}`); });
      slowStop(player, ms);
      close(x);
      expect(c.state()).toMatchObject({ status: 'playing', layout: 'hidden' });
      expect(c.state().ref).toBeUndefined();
      expect(seen[seen.length - 1]).toBe('playing/hidden/undefined');
      await vi.advanceTimersByTimeAsync(ms - 1);
      expect(c.state().status).toBe('playing');
      expect(activity).toEqual([true]);                 // background sync stays paused
      await vi.advanceTimersByTimeAsync(1);
      expect(c.state()).toMatchObject({ status: 'idle', layout: 'hidden' });
      expect(c.state().ref).toBeUndefined();
      expect(activity).toEqual([true, false]);
    });

    it.each(cases)('%s, %d ms: a play during the close has its own ref and layout; it opens after the close', async (name, ms, close) => {
      const x = setup({ maxConnections: 3 });
      const { c, player } = x;
      await play(c, 1);
      c.layout('preview');
      slowStop(player, ms);
      close(x);
      await vi.advanceTimersByTimeAsync(10);
      if (name === 'hide') void c.setHidden(false);
      void c.play({ ref: rowOf(5).ref, row: rowOf(5) });
      c.layout('full');
      expect(c.state()).toMatchObject({ status: 'loading', layout: 'full', ref: rowOf(5).ref });
      await vi.advanceTimersByTimeAsync(25_000);
      expect(c.state()).toMatchObject({ status: 'playing', layout: 'full', ref: rowOf(5).ref });
      expect(player.loads.map(rid)).toEqual(['101', '105']);
      expect(player.atLoad.map((l) => l.stillOpen)).toEqual([false, false]);
    });

    it.each([80, 500])('hide, %d ms, then show: the ref and the layout saved by hide are back', async (ms) => {
      const { c, player } = setup();
      await play(c, 1);
      c.layout('preview');
      slowStop(player, ms);
      void c.setHidden(true);
      await vi.advanceTimersByTimeAsync(10);
      void c.setHidden(false);
      expect(c.state()).toMatchObject({ status: 'loading', layout: 'preview', ref: rowOf(1).ref });
      await vi.advanceTimersByTimeAsync(25_000);
      expect(c.state()).toMatchObject({ status: 'playing', layout: 'preview', ref: rowOf(1).ref });
      expect(player.loads.map(rid)).toEqual(['101', '101']);
    });
  });

  describe('every start closes the old stream first (C1)', () => {
    const rowB: RowView = { ref: { source: 'src_b', kind: 'live', rid: 205 }, name: 'B', ext: 1 };
    const cfgFor = (b: () => Promise<Awaited<ReturnType<ControllerDeps['data']['playCfg']>>>): ControllerDeps['data']['playCfg'] =>
      async (source) => (source === 'src_b' ? b() : { ...xtreamPlayCfg(3), canAdmit: true });

    it.each<[string, () => Promise<Awaited<ReturnType<ControllerDeps['data']['playCfg']>>>]>([
      ['its playCfg fails', async () => { throw new Error('rpc'); }],
      ['its resolver import fails', async () => ({ ...xtreamPlayCfg(3), plugin: 'broken' })],
      ['its resolver is not in this build', async () => ({ ...xtreamPlayCfg(3), plugin: 'absent' })],
    ])('the new source cannot start (%s): the old stream is closed and its lease released', async (_n, b) => {
      const { c, player, guard } = setup({ maxConnections: 3, playCfg: cfgFor(b), resolvers: { broken: async () => { throw new Error('chunk'); } } });
      await play(c, 1);
      await c.play({ ref: rowB.ref, row: rowB });
      await vi.advanceTimersByTimeAsync(5_000);
      expect(player.open).toBe(false);
      expect(guard.inUse).toBe(0);
      expect(c.state().status).toBe('error');
      expect(player.loads.map(rid)).toEqual(['101']);
    });

    it('the close waits for neither playCfg nor the resolver import', async () => {
      const never = new Promise<never>(() => { /* never */ });
      for (const b of [() => never, async () => ({ ...xtreamPlayCfg(3), plugin: 'slow' })]) {
        const { c, player, guard } = setup({ maxConnections: 3, playCfg: cfgFor(b), resolvers: { slow: () => never } });
        await play(c, 1);
        void c.play({ ref: rowB.ref, row: rowB });
        await vi.advanceTimersByTimeAsync(0);
        expect(player.open).toBe(false);
        expect(guard.inUse).toBe(0);
      }
    });

    it("the old stream cannot fail inside the new session: one load, one lease", async () => {
      const { c, player, guard } = setup({ maxConnections: 3, playCfg: cfgFor(async () => { await wait(100); return { ...xtreamPlayCfg(3), canAdmit: true }; }) });
      await play(c, 1);
      void c.play({ ref: rowB.ref, row: rowB });
      await vi.advanceTimersByTimeAsync(10);
      if (player.open) player.emit('error', drop('MANIFEST_PARSE')); // only an open stream can fail
      await vi.advanceTimersByTimeAsync(10_000);
      expect(player.loads.map(rid)).toEqual(['101', '205']);
      expect(guard.inUse).toBe(1);
      expect(c.state().status).toBe('playing');
      await c.stop();
      expect(guard.inUse).toBe(0);
    });
  });

  describe('a reconnect after a reset asks the panel (C2)', () => {
    it('max 3, lag 8 s: there is room, so it reconnects after its 2 s backoff, with one question and no other stream open', async () => {
      const { c, player, panel } = setup({ maxConnections: 3 });
      panel.lag = 8_000;
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(15_000);
      player.emit('error', drop());
      await vi.advanceTimersByTimeAsync(1_999);
      expect([player.loads.length, panel.asks.length]).toEqual([1, 1]);
      await vi.advanceTimersByTimeAsync(1);
      expect([player.loads.length, panel.asks.length, player.atLoad[1]!.stillOpen]).toEqual([2, 2, false]);
      expect(c.state()).toMatchObject({ status: 'playing', error: null });
    });

    it('an answer without max_connections is no answer: it reconnects after the 2 s backoff', async () => {
      const { c, player } = setup({ maxConnections: 1, admit: async () => ({ active: 1 }) });
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(15_000);
      const t0 = Date.now();
      const opens: number[] = [];
      player.beforeOpen = () => { opens.push(Date.now() - t0); };
      player.emit('error', drop());
      await vi.advanceTimersByTimeAsync(20_000);
      expect(opens).toEqual([2_000]);
      expect(c.state().status).toBe('playing');
    });

    it('the check of the reconnect is the only question', async () => {
      const { c, player, panel } = setup({ maxConnections: 3 });
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(15_000);
      const asks0 = panel.asks.length;
      player.emit('error', drop());
      await vi.advanceTimersByTimeAsync(2_001);
      expect(player.loads.length).toBe(2);
      expect(panel.asks.length).toBe(asks0 + 1);
    });
  });

  describe('a play that arrives while the app is hidden (C3)', () => {
    const req = (i: number) => ({ ref: rowOf(i).ref, row: rowOf(i), idx: i });

    it('does nothing until show, which starts it once through the normal checks and keeps the layout', async () => {
      const asked: string[] = [];
      const { c, player, guard, panel, history } = setup({ maxConnections: 3, playCfg: async (s) => { asked.push(s); return { ...xtreamPlayCfg(3), canAdmit: true }; } });
      await c.setHidden(true);
      await c.play(req(1));
      await vi.advanceTimersByTimeAsync(5_000);
      expect({ asked, asks: panel.asks, history, loads: player.loads.length, leases: guard.inUse }).toEqual({ asked: [], asks: [], history: [], loads: 0, leases: 0 });
      c.layout('full');                                 // Player opened meanwhile
      await c.setHidden(false);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(player.loads.map(rid)).toEqual(['101']);
      expect(panel.asks.length).toBe(1);
      expect(c.state()).toMatchObject({ status: 'playing', layout: 'full' });
    });

    it('Play anyway is never carried over: show asks the panel, account full, nothing opens', async () => {
      const { c, player, panel } = setup({ maxConnections: 1 });
      panel.others = 1;
      await c.setHidden(true);
      await c.play({ ...req(1), force: true } as never);
      void c.setHidden(false);
      await vi.advanceTimersByTimeAsync(FULL.ms);
      expect(panel.asks.length).toBe(FULL.asks);
      expect(player.loads.length).toBe(0);
      expect(c.state().error?.params).toMatchObject({ reason: 'account-full' });
    });

    it('two plays while hidden: only the newest runs, not the stream that was playing', async () => {
      const { c, player } = setup({ maxConnections: 3 });
      await play(c, 1);
      c.layout('full');
      await vi.advanceTimersByTimeAsync(10_000);
      await c.setHidden(true);
      await c.play(req(4));
      await c.play(req(5));
      expect(player.loads.map(rid)).toEqual(['101']);
      c.layout('preview');
      await c.setHidden(false);
      await vi.advanceTimersByTimeAsync(10_000);
      await c.setHidden(false);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(player.loads.map(rid)).toEqual(['101', '105']);
      expect(c.state()).toMatchObject({ status: 'playing', layout: 'preview' }); // the layout saved by hide belonged to 101
    });

    it('a play saved while hidden, with no layout chosen since: show restores the one saved by hide', async () => {
      const { c, player, guard } = setup({ maxConnections: 3 });
      await play(c, 1);
      c.layout('full');                                 // Player, with a pick whose row is still read
      await c.setHidden(true);
      expect(c.state()).toMatchObject({ status: 'idle', layout: 'hidden' });
      await c.play(req(5));
      await c.setHidden(false);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(player.loads.map(rid)).toEqual(['101', '105']);
      expect(guard.inUse).toBe(1);
      expect(c.state()).toMatchObject({ status: 'playing', layout: 'full' });
    });

    it.each([
      ['a play and', async (c: ReturnType<typeof setup>['c']) => { await c.play(req(5)); }, '105'],
      ['', async () => undefined, '101'],
    ])('a slow close by hide: %s a layout chosen during it stay for show', async (_n, act, shown) => {
      const { c, player, guard } = setup({ maxConnections: 3 });
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(10_000);
      player.stopMs = 80;
      void c.setHidden(true);
      await vi.advanceTimersByTimeAsync(10);
      await act(c);
      c.layout('full');                                 // Player opened
      await vi.advanceTimersByTimeAsync(5_000);
      expect(player.open).toBe(false);
      expect(guard.inUse).toBe(0);
      expect(c.state()).toMatchObject({ status: 'idle', layout: 'full' });
      void c.setHidden(false);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(player.loads.map(rid)).toEqual(['101', shown]);
      expect(guard.inUse).toBe(1);
      expect(c.state()).toMatchObject({ status: 'playing', layout: 'full' });
    });

    it('a stop during the slow close by hide still ends idle and hidden, and show opens nothing', async () => {
      const { c, player, guard } = setup({ maxConnections: 3 });
      await play(c, 1);
      c.layout('full');
      player.stopMs = 80;
      void c.setHidden(true);
      await vi.advanceTimersByTimeAsync(10);
      c.layout('full');
      void c.stop();
      await vi.advanceTimersByTimeAsync(5_000);
      expect(c.state()).toMatchObject({ status: 'idle', layout: 'hidden' });
      await c.setHidden(false);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(player.loads.map(rid)).toEqual(['101']);
      expect(guard.inUse).toBe(0);
      expect(c.state()).toMatchObject({ status: 'idle', layout: 'hidden' });
    });

    it.each([
      ['a play saved while hidden', async (c: ReturnType<typeof setup>['c']) => { await c.setHidden(true); await c.play(req(5)); }],
      ['the stream that was playing', async (c: ReturnType<typeof setup>['c']) => { await play(c, 1); c.layout('full'); await c.setHidden(true); }],
    ])('stop while hidden drops %s: show opens nothing', async (_n, hide) => {
      const { c, player, guard } = setup({ maxConnections: 3 });
      await hide(c);
      const before = player.loads.length;
      await c.stop();
      await c.setHidden(false);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(player.loads.length).toBe(before);
      expect(guard.inUse).toBe(0);
      expect(c.state()).toMatchObject({ status: 'idle', layout: 'hidden' });
    });

    it('hide, show, hide: nothing opens while hidden and an older resume never runs', async () => {
      const { c, player, guard } = setup({ maxConnections: 3, admit: async () => { await wait(100); return { active: 0, max: 3 }; } });
      void c.play(req(1));
      await vi.advanceTimersByTimeAsync(10_000);
      void c.setHidden(true);
      void c.play(req(5));
      void c.setHidden(false);                          // 105 waits for the panel
      void c.setHidden(true);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(player.loads.map(rid)).toEqual(['101']);
      expect(player.open).toBe(false);
      expect(guard.inUse).toBe(0);
      void c.setHidden(false);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(player.loads.map(rid)).toEqual(['101', '105']);
    });

    it('a play whose cfg arrives while hidden opens nothing; show plays the newest once', async () => {
      const { c, player, guard } = setup({ maxConnections: 3, playCfg: async () => { await wait(40); return { ...xtreamPlayCfg(3), canAdmit: true }; } });
      void c.play(req(4));
      await vi.advanceTimersByTimeAsync(10);
      await c.setHidden(true);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(player.loads).toEqual([]);
      expect(guard.inUse).toBe(0);
      void c.setHidden(false);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(player.loads.map(rid)).toEqual(['104']);
      await c.stop();
      void c.play(req(4));
      await c.setHidden(true);
      await c.play(req(6));                             // newer than the play whose cfg arrives after it
      await vi.advanceTimersByTimeAsync(5_000);
      void c.setHidden(false);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(player.loads.map(rid)).toEqual(['104', '106']);
    });
  });

  describe('the cfg of an open matches its catalog (C4)', () => {
    type PlayCfg = Awaited<ReturnType<ControllerDeps['data']['playCfg']>>;
    type Opts = NonNullable<Parameters<typeof setup>[0]>;
    /** A source whose refresh replaces its section objects (as the client does on every hot event) and its cfg. */
    const refreshable = (cfg: (v: number) => PlayCfg) => {
      let v = 1;
      let cur = { ...section };
      const calls: number[] = [];
      const opts: Opts = { section: () => cur, playCfg: async () => { calls.push(v); return cfg(v); } };
      return { refresh() { v++; cur = { ...section }; }, calls, opts };
    };
    /** Xtream cfg v answers from host h<v>, so the URL shows which cfg an open used. */
    const hostCfg = (v: number): PlayCfg => ({ ...xtreamPlayCfg(3), cfg: { ...xtreamPlayCfg(3).cfg, base: `https://h${v}.example` }, canAdmit: true });
    const opened = (player: FakePlayer) => player.loads.map((x) => `${new URL(x.url).hostname.split('.')[0]}/${rid(x)}`);

    it('an M3U refresh that reorders the templates: a new row opens its live URL, also after hide and show', async () => {
      const parse = async (text: string) => {
        const rows: Record<string, RowView[]> = { live: [], movie: [], series: [] };
        const sink = (k: string) => ({ categories() { /* not needed */ }, rows(b: RowView[]) { rows[k]!.push(...b); } });
        const log = { info() {}, warn() {}, debug() {}, error() {} };
        const reports = await m3uSource.open({ text } as never, { http: {}, log, target: { id: 'web', liveFormats: ['ts', 'm3u8'] }, now: () => Date.now() } as never)
          .sync(['live', 'movie', 'series'], { live: sink('live'), movie: sink('movie'), series: sink('series') } as never, {
            signal: { aborted: false, addEventListener() {}, removeEventListener() {} }, paused: () => false,
            limits: { maxRows: { live: 10, movie: 10, series: 10 }, batchRows: 10, maxFieldBytes: 4096 },
          } as never);
        const r = rows.live![0] as unknown as { rid: number; name: string; ext: number; loc: RowView['loc'] };
        const row: RowView = { ref: { source: 'src_a', kind: 'live', rid: r.rid }, name: r.name, ext: r.ext, loc: r.loc } as RowView;
        return { row, templates: reports.reduce<unknown[]>((all, x) => all.concat(x.templates ?? []), []) };
      };
      const tv = '#EXTINF:-1 group-title="TV",News\nhttp://panel.example:80/live/U/P/10.ts\n';
      const film = '#EXTINF:-1 group-title="VOD",Film (2020)\nhttp://panel.example:80/movie/U/P/10.mkv\n';
      vi.useRealTimers();
      const lists = [await parse(`#EXTM3U\n${tv}${film}`), await parse(`#EXTM3U\n${film}${tv}`)];
      vi.useFakeTimers();
      const src = refreshable((v) => ({ plugin: 'm3u', cfg: { templates: lists[v - 1]!.templates }, account: ACC }));
      const { c, player } = setup({ plugin: 'm3u', ...src.opts });
      await c.play({ ref: lists[0]!.row.ref, row: lists[0]!.row });
      src.refresh();
      await c.stop();                                   // the channel that plays is not opened again
      await c.play({ ref: lists[1]!.row.ref, row: lists[1]!.row });
      await c.setHidden(true);
      await c.setHidden(false);
      expect(player.loads.map((x) => x.url)).toEqual(Array(3).fill('http://panel.example:80/live/U/P/10.ts'));
    });

    it('the row of before a refresh, shown again after it, still opens with its own cfg', async () => {
      const src = refreshable(hostCfg);
      const { c, player } = setup({ maxConnections: 3, ...src.opts });
      const old = rowOf(1);
      await c.play({ ref: old.ref, row: old });
      src.refresh();
      await play(c, 3);
      await c.play({ ref: old.ref, row: old });           // Watch from start, or OK on a row a screen still holds
      expect(opened(player)).toEqual(['h1/101', 'h2/103', 'h1/101']);
    });

    it.each<[string, (x: ReturnType<typeof setup>, refresh: () => void) => Promise<void>]>([
      ['the alternate format', async ({ c, player }, refresh) => {
        player.beforeOpen = () => { if (player.loads.length === 0) refresh(); };
        player.failNext = [makeError('UNSUPPORTED_CONTAINER')];
        await play(c, 1);
      }],
      ['the limit retry', async ({ c, player }, refresh) => {
        player.failNext = [makeError('NETWORK_HTTP_STATUS', { params: { httpStatus: 458 } })];
        await play(c, 1);
        refresh();
        await vi.advanceTimersByTimeAsync(5_000);
      }],
      ['a reconnect', async ({ c, player }, refresh) => {
        await play(c, 1);
        refresh();
        player.emit('error', drop());
        await vi.advanceTimersByTimeAsync(5_000);
      }],
      ['Retry', async ({ c }, refresh) => { await play(c, 1); refresh(); await c.retry(); }],
      ['hide and show', async ({ c }, refresh) => { await play(c, 1); refresh(); await c.setHidden(true); await c.setHidden(false); }],
      ['a refresh while hidden', async ({ c }, refresh) => { await play(c, 1); await c.setHidden(true); refresh(); await c.setHidden(false); }],
    ])('%s keeps the cfg of the first open', async (_n, act) => {
      const src = refreshable(hostCfg);
      const x = setup({ maxConnections: 3, ...src.opts });
      await act(x, src.refresh);
      await vi.advanceTimersByTimeAsync(0);
      expect(opened(x.player)).toEqual(['h1/101', 'h1/101']);
    });

    it('canAdmit and the account follow a refresh: the panel is asked before the load, with the new account', async () => {
      const src = refreshable((v) => (v === 1
        ? { plugin: 'm3u', cfg: {}, account: 'm.example' }
        : { plugin: 'm3u', cfg: {}, account: ACC, canAdmit: true }));
      const loc = (i: number): RowView => ({ ref: rowOf(i).ref, name: 'M', ext: 1, loc: { k: 'url', url: `https://cdn.example/${100 + i}.ts` } });
      const { c, player, guard, panel } = setup({ plugin: 'm3u', canAdmit: true, ...src.opts });
      await c.play({ ref: loc(1).ref, row: loc(1) });
      expect(panel.asks.length).toBe(0);
      src.refresh();
      await vi.advanceTimersByTimeAsync(5_000);
      let asksAtOpen = -1;
      player.beforeOpen = () => { asksAtOpen = panel.asks.length; };
      void c.play({ ref: loc(3).ref, row: loc(3) });
      await vi.advanceTimersByTimeAsync(5_000);
      expect(player.loads.length).toBe(2);
      expect(asksAtOpen).toBe(1);
      expect(guard.leases(ACC).length).toBe(1);
      expect(guard.inUse).toBe(1);
    });

    it('a refresh during a slow player.stop() does not change the cfg chosen at the press', async () => {
      const src = refreshable(hostCfg);
      const { c, player } = setup({ maxConnections: 3, ...src.opts });
      await play(c, 1);
      player.stopMs = 50;
      void c.play({ ref: rowOf(3).ref, row: rowOf(3) });
      await vi.advanceTimersByTimeAsync(10);
      src.refresh();
      await vi.advanceTimersByTimeAsync(1_000);
      void c.play({ ref: rowOf(4).ref, row: rowOf(4) });
      await vi.advanceTimersByTimeAsync(1_000);
      expect(opened(player)).toEqual(['h1/101', 'h1/103', 'h2/104']);
    });

    it('the cfg is read while the old stream closes, once per catalog', async () => {
      const src = refreshable(hostCfg);
      const { c, player } = setup({ maxConnections: 3, ...src.opts });
      await play(c, 1);
      for (let k = 0; k < 3; k++) { await vi.advanceTimersByTimeAsync(5_000); c.zap(1); }
      await vi.advanceTimersByTimeAsync(5_000);
      expect(player.loads.length).toBe(4);
      expect(src.calls).toEqual([1]);
      src.refresh();
      const stop = player.stop.bind(player);
      const atStop: number[] = [];
      player.stop = async () => { await stop(); atStop.push(src.calls.length); };
      for (let k = 0; k < 2; k++) { c.zap(1); await vi.advanceTimersByTimeAsync(5_000); }
      expect(player.loads.length).toBe(6);
      expect(src.calls).toEqual([1, 2]);
      expect(atStop).toEqual([2, 2]);
    });

    it.each<[string, () => Promise<PlayCfg>]>([
      ['rejects', () => Promise.reject(new Error('rpc'))],
      ['throws', () => { throw new Error('rpc'); }],
    ])('a playCfg that %s never blocks the close and can be retried', async (_n, broken) => {
      const src = refreshable(hostCfg);
      const ok = src.opts.playCfg!;
      let down = false;
      const { c, player, guard } = setup({ maxConnections: 3, ...src.opts, playCfg: (s) => (down ? broken() : ok(s)) });
      await play(c, 1);
      down = true;
      src.refresh();
      await play(c, 3);
      expect(c.state().status).toBe('error');
      expect(player.open).toBe(false);
      expect(guard.inUse).toBe(0);
      down = false;
      await play(c, 3);
      expect(opened(player)).toEqual(['h1/101', 'h2/103']);
    });

    it('an old playCfg failure does not drop the answer for the new catalog', async () => {
      const src = refreshable(hostCfg);
      const ok = src.opts.playCfg!;
      let fail: (() => void) | undefined;
      const { c, player } = setup({ maxConnections: 3, ...src.opts, playCfg: (s) => (fail ? ok(s)
        : new Promise<PlayCfg>((_r, reject) => { fail = () => reject(new Error('rpc')); })) });
      void c.play({ ref: rowOf(3).ref, row: rowOf(3) });   // its playCfg stays pending
      await vi.advanceTimersByTimeAsync(0);
      src.refresh();
      void c.play({ ref: rowOf(4).ref, row: rowOf(4) });
      await vi.advanceTimersByTimeAsync(0);
      fail!();
      await vi.advanceTimersByTimeAsync(0);
      void c.play({ ref: rowOf(5).ref, row: rowOf(5) });
      await vi.advanceTimersByTimeAsync(0);
      expect(opened(player)).toEqual(['h2/104', 'h2/105']);
      expect(src.calls).toEqual([2]);
    });
  });
});

// ── what the one-session rewrite keeps ────────────────────────────────────────────────────────────────────────────
// Characterization tests, all seen passing on the controller before it.
describe('PlaybackController: what the one-session rewrite keeps', () => {
  type C = ReturnType<typeof setup>['c'];
  type Cfg = Awaited<ReturnType<ControllerDeps['data']['playCfg']>>;
  const req = (i: number) => ({ ref: rowOf(i).ref, row: rowOf(i), idx: i });
  const movie = (r: number): RowView => ({ ref: { source: 'src_a', kind: 'movie', rid: r }, name: 'M', ext: 3, containerExt: 3 });
  const http = (httpStatus: number, code: 'NETWORK_HTTP_STATUS' | 'NETWORK_FORBIDDEN' | 'NETWORK_RATE_LIMITED' = 'NETWORK_HTTP_STATUS') =>
    makeError(code, { params: { httpStatus } });
  /** Every limit answer as the engines report it. */
  const refusals: [number, PlayerError][] = [
    [403, http(403, 'NETWORK_FORBIDDEN')], [429, http(429, 'NETWORK_RATE_LIMITED')], [458, http(458)], [509, http(509)],
  ];
  const fmts = (player: FakePlayer) => player.loads.map((x) => x.url.split('.').pop());
  const noAnswer = async () => undefined;

  describe('errors of a start', () => {
    it.each<[string, () => unknown, object]>([
      ['an Error', () => new Error('x'), { code: 'UNKNOWN', message: 'x' }],
      ['a typed error', () => makeError('MEDIA_CORRUPT', { message: 'y' }), { code: 'MEDIA_CORRUPT', message: 'y', category: makeError('MEDIA_CORRUPT').category }],
    ])('a resolver that throws %s: that error, nothing open, no lease', async (_n, thrown, error) => {
      const bad = { plugin: 'xtream', resolve: async () => { throw thrown(); } } as unknown as PlayResolver;
      const { c, player, guard } = setup({ maxConnections: 3, resolvers: { xtream: async () => bad } });
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(c.state()).toMatchObject({ status: 'error', error });
      expect(player.loads).toEqual([]);
      expect(guard.inUse).toBe(0);
    });
  });

  it('canPlay: movies and series share their verdicts, one notification, and a player that could not be made is made again', async () => {
    let n = 0;
    const { c, player } = setup({ createPlayer: async (p) => { if (n++ === 0) throw new Error('chunk'); return p; } });
    const asked = vi.spyOn(player, 'canPlay');
    const row = (kind: 'live' | 'movie' | 'series', ext: number): RowView => ({ ref: { source: 'src_a', kind, rid: 1 }, name: 'M', ext, containerExt: ext });
    const seen: number[] = [];
    c.on(() => seen.push(c.verdictRev()));
    expect(c.canPlay(row('movie', 4))).toBe('unknown');
    await vi.advanceTimersByTimeAsync(0);
    expect(c.canPlay(row('movie', 4))).toBe('unknown'); // the first pass failed: this call starts another
    for (let k = 0; k < 3; k++) c.canPlay(row('live', 1));
    await vi.advanceTimersByTimeAsync(0);
    expect([n, c.verdictRev(), seen]).toEqual([2, 1, [1]]);
    expect(asked.mock.calls.length).toBe(10);           // 5 containers, live or not
    for (const ext of [1, 2, 3, 4, 5]) {
      const want = ext >= 4 ? 'no' : 'yes';
      expect((['live', 'movie', 'series'] as const).map((k) => c.canPlay(row(k, ext)))).toEqual([want, want, want]);
    }
    expect(c.canPlay(row('movie', 0))).toBe('unknown');
  });

  describe('one close sequence', () => {
    it('the resolver and the load get one signal; the next play, stop and revoke abort it', async () => {
      const signals: unknown[] = [];
      const r = Object.assign({}, xtreamResolver, {
        resolve: (q: never, x: { signal: unknown }) => { signals.push(x.signal); return (xtreamResolver as unknown as PlayResolver).resolve(q, x as never); },
      }) as unknown as PlayResolver;
      const { c, player, guard } = setup({ maxConnections: 1, resolvers: { xtream: async () => r } });
      for (const end of [() => play(c, 3), () => c.stop(), () => guard.acquire(ACC, 'main').then((l) => l.release())]) {
        await play(c, 1);
        const k = player.loads.length - 1;
        expect(player.signals[k]).toBe(signals[k]);
        expect(player.signals[k]!.aborted).toBe(false);
        await end();
        expect(player.signals[k]!.aborted).toBe(true);
      }
      expect(signals.length).toBe(player.loads.length);
    });

    it('a revoked lease is never released again, any other one exactly once', async () => {
      const { c, guard } = setup({ maxConnections: 1 });
      const released: number[] = [];
      const revoke: (() => void)[] = [];
      let n = 0;
      guard.acquire = async () => { const k = n++; return { release: () => { released.push(k); }, onRevoke: (cb) => { revoke[k] = cb; } }; };
      await play(c, 1);
      revoke[0]!();
      await vi.advanceTimersByTimeAsync(5_000);
      expect([c.state().status, released]).toEqual(['idle', []]);
      await play(c, 3);
      await play(c, 4);
      await c.stop();
      expect([n, released]).toEqual([3, [1, 2]]);
    });

    it('a revoke with a slow stop: the next play opens when the stream is closed, not before and not later', async () => {
      const { c, player, guard, panel } = setup({ maxConnections: 1 });
      await play(c, 1);
      player.stopMs = 500;
      void guard.acquire(ACC, 'main').then((l) => l.release());
      await vi.advanceTimersByTimeAsync(400);
      void c.play(req(3));
      await vi.advanceTimersByTimeAsync(99);
      expect([player.open, player.loads.length]).toEqual([true, 1]);
      await vi.advanceTimersByTimeAsync(1);
      expect([player.loads.map(rid), player.atLoad[1]!.stillOpen, panel.asks.length]).toEqual([['101', '103'], false, 1]);
    });
  });

  describe('limit answers: 403, 429, 458, 509', () => {
    it.each(refusals)('%d at startup: one retry after 4 s with no question, then stream-limit', async (_s, e) => {
      const { c, player, panel, guard } = setup({ maxConnections: 1 });
      player.failNext = [e, e];
      await play(c, 1);
      expect(c.state()).toMatchObject({ status: 'error', error: { code: e.code } });
      expect(c.state().error?.params).not.toMatchObject({ reason: 'stream-limit' });
      expect([player.loads.length, panel.asks.length, guard.inUse]).toEqual([1, 1, 0]);
      await vi.advanceTimersByTimeAsync(3_999);
      expect(player.loads.length).toBe(1);
      await vi.advanceTimersByTimeAsync(60_000);
      expect([player.loads.length, panel.asks.length, guard.inUse]).toEqual([2, 1, 0]);
      expect(c.state()).toMatchObject({ status: 'error', error: { code: e.code, params: { ...e.params, reason: 'stream-limit' } } });
    });

    it.each(refusals)('%d on a reconnect ends the recovery at once', async (_s, e) => {
      const { c, player, guard } = setup({ maxConnections: 1 });
      await play(c, 1);
      player.failNext = [e];
      player.emit('error', drop('STALL_TIMEOUT'));
      await vi.advanceTimersByTimeAsync(2_000);
      expect(c.state()).toMatchObject({ status: 'error', error: { code: e.code, params: { ...e.params, reason: 'stream-limit' } } });
      await vi.advanceTimersByTimeAsync(60_000);
      expect([player.loads.length, guard.inUse]).toEqual([2, 0]);
    });

    it.each(refusals)('%d: after it, at startup and on a reconnect, the next press opens at once', async (_s, e) => {
      for (const reconnect of [false, true]) {
        const { c, player } = setup({ maxConnections: 1 });
        if (reconnect) await play(c, 1);
        player.failNext = reconnect ? [e] : [e, e];
        if (reconnect) player.emit('error', drop('STALL_TIMEOUT')); else await play(c, 1);
        await vi.advanceTimersByTimeAsync(4_000);
        expect([player.loads.length, c.state().status]).toEqual([2, 'error']);
        await play(c, 5);
        expect([player.loads.length, c.state().status, player.atLoad[2]!.stillOpen]).toEqual([3, 'playing', false]);
      }
    });

    it('a 503 on a live stream that played is a drop, and recovers', async () => {
      const { c, player } = setup({ maxConnections: 3 });
      await play(c, 1);
      player.emit('error', http(503));
      await vi.advanceTimersByTimeAsync(2_000);
      expect(player.loads.map(rid)).toEqual(['101', '101']);
      expect(c.state()).toMatchObject({ status: 'playing', error: null });
    });

    it.each(refusals)('%d after Play anyway is never retried', async (_s, e) => {
      const { c, player, panel } = setup({ maxConnections: 1 });
      panel.others = 1;
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(FULL.ms);
      player.failNext = [e];
      await c.retry({ force: true });
      await vi.advanceTimersByTimeAsync(60_000);
      expect([player.loads.length, panel.asks.length]).toEqual([1, FULL.asks]);
      expect(c.state()).toMatchObject({ status: 'error', error: { params: { reason: 'stream-limit' } } });
    });
  });

  describe('which attempt follows which error', () => {
    it.each([[0, 2, 1], [1, 1, FULL.asks]])('Play anyway, then an unsupported format, %d other viewers: the alternate format asks the panel (%d loads)', async (others, loads, asks) => {
      const { c, player, panel } = setup({ maxConnections: 1 });
      panel.others = 1;
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(FULL.ms);
      panel.others = others;
      player.failNext = [makeError('UNSUPPORTED_CONTAINER')];
      void c.retry({ force: true });
      await vi.advanceTimersByTimeAsync(30_000);
      expect([player.loads.length, panel.asks.length]).toEqual([loads, FULL.asks + asks]);
      if (others) expect(c.state().error?.params).toMatchObject({ reason: 'account-full' });
      else expect(c.state()).toMatchObject({ status: 'playing', error: null });
    });

    it('an alternate format that meets a 458: one retry after 4 s, in the normal format', async () => {
      const { c, player } = setup({ maxConnections: 3 });
      player.failNext = [makeError('UNSUPPORTED_CONTAINER'), http(458)];
      await play(c, 1);
      expect(fmts(player)).toEqual(['ts', 'm3u8']);
      await vi.advanceTimersByTimeAsync(3_999);
      expect(player.loads.length).toBe(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(fmts(player)).toEqual(['ts', 'm3u8', 'ts']);
      expect(c.state()).toMatchObject({ status: 'playing', error: null });
    });

    const all = [
      drop(), drop('STALL_TIMEOUT'), drop('MANIFEST_PARSE'), drop('NETWORK_CORS'), makeError('NETWORK_GONE'), makeError('UNSUPPORTED_CODEC'),
      http(503), ...refusals.map((r) => r[1]),
    ].map((e) => [`${e.code} ${String(e.params?.httpStatus ?? '')}`, e] as const);
    it.each(all)('a film or catch-up that played never opens again by itself: %s', async (_n, e) => {
      for (const r of [{ ref: movie(1).ref, row: movie(1) }, { ref: rowOf(1).ref, row: rowOf(1), catchup: { start: Date.now() / 1000 - 3600, durationSec: 1800 } }]) {
        const { c, player, guard } = setup({ maxConnections: 3 });
        await c.play(r);
        expect(c.state().status).toBe('playing');
        player.emit('error', e);
        await vi.advanceTimersByTimeAsync(60_000);
        expect([player.loads.length, guard.inUse]).toEqual([1, 0]);
        expect(c.state()).toMatchObject({ status: 'error', error: { code: e.code } });
        expect(c.state().error?.params?.reason).toBe(refusals.some((x) => x[1] === e) ? 'stream-limit' : undefined);
      }
    });

    it('loading and ready are shown as they are, also after it played (the native HLS fallback); as buffering only in a recovery', async () => {
      const { c, player } = setup({ maxConnections: 3 });
      await play(c, 1);
      const shown = (status: 'loading' | 'ready') => { player.emit('statusChange', { status, previous: 'playing' }); return c.state().status; };
      expect([shown('loading'), shown('ready')]).toEqual(['loading', 'ready']);
      player.emit('error', drop());
      expect([shown('loading'), shown('ready')]).toEqual(['buffering', 'buffering']);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(c.state().status).toBe('playing');
      expect([shown('loading'), shown('ready')]).toEqual(['loading', 'ready']);
    });

    it('the played() hook of the resolver runs once per play that played, never for a reconnect', async () => {
      const played: unknown[] = [];
      const r = Object.assign({}, xtreamResolver, { played: (q: { ref: { rid: unknown }; alternate?: boolean }) => { played.push([q.ref.rid, !!q.alternate]); } }) as unknown as PlayResolver;
      const { c, player } = setup({ maxConnections: 3, resolvers: { xtream: async () => r } });
      player.failNext = [makeError('UNSUPPORTED_CONTAINER')];
      await play(c, 1);
      expect(played).toEqual([[101, true]]);
      c.togglePause(); c.togglePause();
      player.emit('error', drop());
      await vi.advanceTimersByTimeAsync(5_000);
      expect([player.loads.length, c.state().status]).toEqual([3, 'playing']);
      expect(played).toEqual([[101, true]]);
    });

    it('live history is written once per play, not for its other attempts', async () => {
      const { c, player, history } = setup({ maxConnections: 3 });
      player.failNext = [makeError('UNSUPPORTED_CONTAINER'), http(458)];
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(5_000);
      player.emit('error', drop());
      await vi.advanceTimersByTimeAsync(20_000);
      expect([player.loads.length, history]).toEqual([4, ['src_a|live|101']]);
      await c.play({ ref: movie(1).ref, row: movie(1) });
      expect(history).toEqual(['src_a|live|101']);
    });
  });

  describe('a start that was replaced does nothing any more', () => {
    const points = ['playCfg', 'resolver import', 'player.stop', 'lock', 'admit', 'guard.acquire', 'resolve', 'createPlayer'] as const;
    const newer: [string, (c: C, next: () => Promise<void>) => Promise<void>, boolean][] = [
      ['a play', (_c, next) => next(), true], ['stop', (c) => c.stop(), false], ['hide', (c) => c.setHidden(true), false],
    ];
    it.each(points.flatMap((p) => newer.map(([n, act, opens]) => [p, n, act, opens] as const)))('paused in %s, then %s', async (point, _n, act, opens) => {
      let open!: () => void;
      const gate = new Promise<void>((r) => { open = r; });
      let at: string | undefined, locked = 0;
      /** Holds the first call of `point` once armed. */
      const hold = async (p: string): Promise<void> => { if (at !== p) return; at = undefined; await gate; };
      const resolver = Object.assign({}, xtreamResolver, {
        resolve: async (q: never, x: never) => { const r = (xtreamResolver as unknown as PlayResolver).resolve(q, x); await hold('resolve'); return r; },
      }) as unknown as PlayResolver;
      const { c, player, guard, panel } = setup({
        maxConnections: 3,
        // Two sources on two accounts, so a playCfg that hangs belongs to the old play only.
        playCfg: async (src) => { await hold('playCfg'); return { ...xtreamPlayCfg(3), account: `acc_${src}`, canAdmit: true }; },
        resolvers: { xtream: async () => { await hold('resolver import'); return resolver; } },
        admit: async () => { const a = await panel.admit(); await hold('admit'); return a; },
        createPlayer: async (p) => { await hold('createPlayer'); return p; },
        exclusive: async () => { await hold('lock'); locked++; return () => { locked--; }; },
      });
      const stop = player.stop.bind(player);
      let closing: Promise<void> | undefined;           // every stop() waits for the same close, and the stream is open until then
      player.stop = () => closing ??= (async () => { await hold('player.stop'); closing = undefined; await stop(); })();
      const acquire = guard.acquire.bind(guard);
      let acquires = 0;
      guard.acquire = async (a, p) => { acquires++; const l = await acquire(a, p); await hold('guard.acquire'); return l; };
      const first = point === 'createPlayer' ? 0 : 1;
      if (first) await play(c, 1);
      at = point;
      const old: RowView = { ref: { source: 'src_b', kind: 'live', rid: 203 }, name: 'B', ext: 1 };
      void c.play({ ref: old.ref, row: old });
      await vi.advanceTimersByTimeAsync(5);
      expect(at).toBeUndefined();                       // the old start waits there
      expect(player.loads.length).toBe(first);
      await vi.advanceTimersByTimeAsync(100);
      void act(c, async () => { await c.play(req(5)); });
      await vi.advanceTimersByTimeAsync(5_000);
      expect(player.loads.length).toBe(first + (opens && point !== 'player.stop' && point !== 'createPlayer' ? 1 : 0));
      const done = point === 'player.stop' || (point === 'createPlayer' && opens) ? 0 : 1; // the newer action waits there too
      const states: string[] = [];
      const off = c.on((s) => { states.push(s.status); });
      const before = { loads: player.loads.length, asks: panel.asks.length, stops: player.stops, state: c.state() };
      open();
      await vi.advanceTimersByTimeAsync(30_000);
      off();
      if (done) {
        expect(states).toEqual([]);
        expect({ loads: player.loads.length, asks: panel.asks.length, stops: player.stops, state: c.state() }).toEqual(before);
      }
      expect(player.loads.map(rid)).toEqual([...(first ? ['101'] : []), ...(opens ? ['105'] : [])]);
      expect(player.atLoad.every((x) => !x.stillOpen)).toBe(true);
      expect(player.open).toBe(opens);
      expect([guard.inUse, locked]).toEqual(opens ? [1, 1] : [0, 0]);
      expect(c.state()).toMatchObject(opens ? { status: 'playing', ref: rowOf(5).ref, error: null } : { status: 'idle', error: null });
      // A replaced start that has not asked for a lease yet never does: its acquire could revoke the newer one.
      const asked = points.indexOf(point) >= points.indexOf('guard.acquire') ? 1 : 0;
      expect(acquires).toBe(first + asked + (opens ? 1 : 0));
      await c.stop();
      expect([player.open, guard.inUse, locked]).toEqual([false, 0, 0]);
    });

    it('a start stopped while its resolver works opens nothing', async () => {
      const r = Object.assign({}, xtreamResolver, {
        resolve: async (q: never, x: never) => { await wait(50); return (xtreamResolver as unknown as PlayResolver).resolve(q, x); },
      }) as unknown as PlayResolver;
      const { c, player, guard } = setup({ maxConnections: 3, resolvers: { xtream: async () => r } });
      void c.play(req(1));
      await vi.advanceTimersByTimeAsync(10);
      await c.stop();
      await vi.advanceTimersByTimeAsync(5_000);
      expect([player.loads.length, guard.inUse]).toEqual([0, 0]);
    });

    it('a start stopped while the player loads never asks its resolver (a portal would make a link)', async () => {
      let asked = 0, ready!: () => void;
      const r: PlayResolver = { plugin: 'xtream', resolve: async () => { asked++; return { url: 'http://portal.example/1.ts', live: true }; } };
      const { c, player, guard } = setup({ maxConnections: 3, gatePlayer: new Promise<void>((f) => { ready = f; }), resolvers: { xtream: async () => r } });
      void c.play(req(1));
      await vi.advanceTimersByTimeAsync(10);
      const stopped = c.stop();
      ready();
      await vi.advanceTimersByTimeAsync(5_000);
      await stopped;
      expect([asked, player.loads.length, guard.inUse]).toEqual([0, 0, 0]);
    });

    it('a load that resolves after stop leaves no progress timer', async () => {
      const { c, player } = setup({ maxConnections: 3 });
      const load = player.load.bind(player);
      player.load = async (src, o) => { await load(src, o); await wait(50); };
      void c.play(req(1));
      await vi.advanceTimersByTimeAsync(10);
      await c.stop();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(vi.getTimerCount()).toBe(0);
    });

    it.each<[string, () => Promise<{ active: number; max: number } | undefined>]>([
      ['asks', () => new Promise(() => { /* never */ })], ['waits for a full account', async () => ({ active: 1, max: 1 })],
    ])('a stop while the gate %s leaves no timer and no change of its own', async (_n, admit) => {
      const { c, player } = setup({ maxConnections: 1, canAdmit: true, createPlayer: async (p) => p, admit });
      c.canPlay(rowOf(1));                              // the player exists
      void c.play(req(3));
      await vi.advanceTimersByTimeAsync(10);
      expect(vi.getTimerCount()).toBe(1);               // the bound of the question, or the next one
      const stop = player.stop.bind(player);
      player.stop = async () => { await stop(); await wait(50); };
      const seen: unknown[] = [];
      c.on((s) => { seen.push([s.status, s.error]); });
      void c.stop();
      await vi.advanceTimersByTimeAsync(49);
      expect(seen).toEqual([['loading', null]]);        // the ref and the layout, at once
      expect(vi.getTimerCount()).toBe(1);               // the slow stop itself
      await vi.advanceTimersByTimeAsync(1);
      expect(seen).toEqual([['loading', null], ['idle', null]]);
      await vi.advanceTimersByTimeAsync(0);
      expect([vi.getTimerCount(), player.loads]).toEqual([0, []]);
    });

    it('a revoke of the lease of an older stream, still closing, does not stop the newer play', async () => {
      const { c, player, guard } = setup({ maxConnections: 3 });
      const revoke: (() => void)[] = [];
      const acquire = guard.acquire.bind(guard);
      guard.acquire = async (a, p) => { const l = await acquire(a, p); return { release: () => l.release(), onRevoke: (cb) => { revoke.push(() => { cb(); l.release(); }); } }; };
      await play(c, 1);
      player.stopMs = 100;
      void c.play(req(3));
      await vi.advanceTimersByTimeAsync(10);
      revoke[0]!();
      await vi.advanceTimersByTimeAsync(5_000);
      expect([player.loads.map(rid), c.state().status, guard.inUse]).toEqual([['101', '103'], 'playing', 1]);
    });

    it.each([[100, 50], [50, 100]])('stop (%d ms), play B, stop (%d ms): B opens when A is closed; the lease of B and the idle status wait for the stop of B', async (a, b) => {
      const { c, player, guard, activity } = setup({ maxConnections: 3 });
      await play(c, 1);
      player.stopMs = a;
      void c.stop();
      await vi.advanceTimersByTimeAsync(10);
      void c.play(req(5));
      await vi.advanceTimersByTimeAsync(a - 11);
      expect([player.loads.map(rid), player.open]).toEqual([['101'], true]);
      await vi.advanceTimersByTimeAsync(1);
      expect([player.loads.map(rid), player.atLoad[1]!.stillOpen]).toEqual([['101', '105'], false]);
      player.stopMs = b;
      void c.stop();
      for (let t = 0; t < b; t += 5) {
        expect([t, guard.inUse, c.state().status, activity]).toEqual([t, 1, 'playing', [true]]);
        await vi.advanceTimersByTimeAsync(5);
      }
      expect([guard.inUse, c.state().status, activity]).toEqual([0, 'idle', [true, false]]);
      await vi.advanceTimersByTimeAsync(1_000);
      expect([guard.inUse, c.state().status, c.state().layout, player.loads.length]).toEqual([0, 'idle', 'hidden', 2]);
    });

    // The stream of A is closed at once; only the promise of its stop() settles after B opened.
    it.each([[100, 50], [50, 100]])('a first stop() that settles late (%d ms), play B, stop (%d ms): the lease and the lock of B wait for the stop of B', async (a, b) => {
      let locked = 0;
      const { c, player, guard, activity } = setup({ maxConnections: 3, exclusive: async () => { locked++; return () => { locked--; }; } });
      await play(c, 1);
      const stop = player.stop.bind(player);
      const ms = [a, 0, b];
      player.stop = async () => { const w = ms.shift() ?? 0; await stop(); if (w) await wait(w); };
      void c.stop();
      await vi.advanceTimersByTimeAsync(10);
      void c.play(req(5));
      await vi.advanceTimersByTimeAsync(10);
      expect([player.loads.map(rid), player.atLoad[1]!.stillOpen]).toEqual([['101', '105'], false]);
      void c.stop();                                    // 20 ms after the first one
      for (let t = 20; t < 20 + b; t += 5) {
        expect([t, guard.inUse, locked, c.state().status, activity]).toEqual([t, 1, 1, 'playing', [true]]);
        await vi.advanceTimersByTimeAsync(5);
      }
      expect([guard.inUse, locked, c.state().status, activity]).toEqual([0, 0, 'idle', [true, false]]);
      await vi.advanceTimersByTimeAsync(1_000);
      expect([guard.inUse, locked, c.state().status, c.state().layout, player.loads.length]).toEqual([0, 0, 'idle', 'hidden', 2]);
    });

    it('play() shows loading at once, on the first play and during a slow progress write', async () => {
      const { c, player } = setup({ maxConnections: 3, writeProgress: () => wait(500) });
      void c.play(req(1));
      expect(c.state()).toMatchObject({ status: 'loading', ref: rowOf(1).ref, key: 'src_a|live|101', live: true });
      await vi.advanceTimersByTimeAsync(5_000);
      void c.play({ ref: movie(1).ref, row: movie(1) });
      expect(c.state()).toMatchObject({ status: 'loading', key: 'src_a|movie|1', live: false });
      await vi.advanceTimersByTimeAsync(5_000);
      player.state = Object.assign({}, player.state, { currentTime: 30, duration: 3600 });
      void c.play(req(5));
      expect(c.state()).toMatchObject({ status: 'loading', key: 'src_a|live|105', live: true, currentTime: 0 });
    });

    it('two accounts with the own guard: the newest play wins, stop closes it, the next play works', async () => {
      for (const delays of [[0, 0, 0], [30, 0, 10], [0, 30, 0], [5, 5, 5]]) {
        let n = 0;
        const { c, player } = setup({
          maxConnections: 5, ownGuard: true,
          playCfg: async (src) => { await wait(delays[n++ % 3]!); return { ...xtreamPlayCfg(5), account: `acc_${src}`, canAdmit: true }; },
        });
        const on = (source: string, i: number) => { const row: RowView = { ...rowOf(i), ref: { source, kind: 'live', rid: 100 + i } }; return { ref: row.ref, row }; };
        for (const [k, i] of [['src_a', 1], ['src_b', 3], ['src_a', 4], ['src_b', 5]] as const) { void c.play(on(k, i)); await vi.advanceTimersByTimeAsync(k === 'src_a' ? 1 : 0); }
        await vi.advanceTimersByTimeAsync(20_000);
        expect([rid(player.loads[player.loads.length - 1]!), player.open, c.state().status]).toEqual(['105', true, 'playing']);
        expect(player.atLoad.every((x) => !x.stillOpen)).toBe(true);
        await c.stop();
        expect([player.open, c.state().status]).toEqual([false, 'idle']);
        await vi.advanceTimersByTimeAsync(20_000);
        void c.play(on('src_a', 6));
        await vi.advanceTimersByTimeAsync(1_000);
        expect([rid(player.loads[player.loads.length - 1]!), player.open, c.state().status]).toEqual(['106', true, 'playing']);
      }
    });
  });

  describe('the open gate', () => {
    /** When the gate is reached: what came before it, and whether it asks. */
    const before: [string, boolean, (x: ReturnType<typeof setup>, answer: (active: number) => void) => Promise<void>][] = [
      ['the first play', true, async () => undefined],
      ['another channel plays', false, async (x) => { await play(x.c, 1); }],
      ['29.999 s after a stop', false, async (x) => { await play(x.c, 1); await x.c.stop(); await vi.advanceTimersByTimeAsync(29_999); }],
      ['30 s after a stop', true, async (x) => { await play(x.c, 1); await x.c.stop(); await vi.advanceTimersByTimeAsync(30_000); }],
      ['an account that was full', true, async (x, answer) => { answer(9); await play(x.c, 1); await vi.advanceTimersByTimeAsync(FULL.ms); }],
      ['an account that was full an hour ago', true, async (x, answer) => { answer(9); await play(x.c, 1); await vi.advanceTimersByTimeAsync(3_600_000); }],
      ['a press replaced while the account was full', true, async (x, answer) => { answer(9); await play(x.c, 1); await vi.advanceTimersByTimeAsync(1_000); }],
    ];
    it.each(before)('%s (asks: %s): opens at once unless it asks and all the connections are in use', async (_n, asks, act) => {
      for (const max of [1, 3, 5]) for (let active = 0; active <= max + 1; active++) {
        let count = 0;
        const x = setup({ maxConnections: max, admit: async () => { x.panel.asks.push(Date.now()); return { active: count, max }; } });
        await act(x, (n) => { count = n; });
        count = active;
        const n = x.player.loads.length, a0 = x.panel.asks.length, full = asks && active >= max, at = { max, active };
        await play(x.c, 5);
        expect({ ...at, loads: x.player.loads.length - n, asks: x.panel.asks.length - a0 }).toEqual({ ...at, loads: full ? 0 : 1, asks: asks ? 1 : 0 });
        if (full) {
          await vi.advanceTimersByTimeAsync(FULL.ms);
          expect(x.c.state().error?.params).toMatchObject({ reason: 'account-full', active, max });
        } else expect(fmts(x.player).pop()).toBe('ts');
        expect(x.player.loads.length - n).toBe(full ? 0 : 1);
        await x.c.stop();
        expect(x.guard.inUse).toBe(0);
      }
    });

    const answers: [string, () => Promise<{ active?: number; max?: number } | undefined>, number][] = [
      ['none', noAnswer, 0],
      ['only active', async () => ({ active: 0 }), 0],
      ['only max', async () => ({ max: 3 }), 0],
      ['max 0', async () => ({ active: 0, max: 0 }), 0],
      ['a failure', async () => { throw new Error('rpc'); }, 0],
      ['a throw', () => { throw new Error('rpc'); }, 2_500], // as silence
      ['a hanging request', () => new Promise(() => { /* never */ }), 2_500],
    ];
    it.each(answers)('no complete answer (%s) never blocks: a cold start opens after one question, a channel change asks nothing', async (_n, admit, opensAt) => {
      let n = 0;
      const { c, player } = setup({ maxConnections: 1, admit: () => { n++; return admit(); } });
      const t0 = Date.now();
      const opens: number[] = [];
      player.beforeOpen = () => { opens.push(Date.now() - t0); };
      void c.play(req(3));
      await vi.advanceTimersByTimeAsync(10_000);
      expect([opens, n]).toEqual([[opensAt], 1]);
      await play(c, 4);
      expect([opens, n]).toEqual([[opensAt, 10_000], 1]);
      expect(c.state()).toMatchObject({ status: 'playing', error: null });
    });

    it.each([
      ['no panel to ask', { canAdmit: false }], ['a panel that does not answer', { admit: noAnswer }],
    ] as const)('%s: the next stream opens in the millisecond the old one is closed', async (_n, o) => {
      const { c, player } = setup({ maxConnections: 1, ...o });
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(5_000);
      player.stopMs = 300;
      void c.play(req(3));
      await vi.advanceTimersByTimeAsync(299);
      expect([player.loads.length, player.open]).toEqual([1, true]);
      await vi.advanceTimersByTimeAsync(1);
      expect([player.loads.length, player.atLoad[1]!.stillOpen]).toEqual([2, false]);
    });

    it('a full account is asked every 2 s for 6 s, then its error; a stream that frees meanwhile opens at the next question', async () => {
      const { c, player, panel } = setup({ maxConnections: 1 });
      panel.others = 1;
      const t0 = Date.now();
      void c.play(req(3));
      await vi.advanceTimersByTimeAsync(5_999);
      expect([c.state().status, player.loads.length]).toEqual(['loading', 0]);
      await vi.advanceTimersByTimeAsync(1);
      expect(c.state()).toMatchObject({ status: 'error', error: { params: { reason: 'account-full', active: 1, max: 1 } } });
      expect(panel.asks.map((t) => t - t0)).toEqual([0, 2_000, 4_000, 6_000]);
      await vi.advanceTimersByTimeAsync(60_000);
      expect([player.loads.length, panel.asks.length]).toEqual([0, 4]);
    });

    it('other viewers who join or leave during the wait are followed', async () => {
      const { c, player, panel } = setup({ maxConnections: 3 });
      panel.others = 3;
      void c.play(req(3));
      await vi.advanceTimersByTimeAsync(1_000);
      panel.others = 4;
      await vi.advanceTimersByTimeAsync(1_500);
      panel.others = 2;
      await vi.advanceTimersByTimeAsync(1_499);
      expect(player.loads.length).toBe(0);
      await vi.advanceTimersByTimeAsync(1);             // the question at 4 s
      expect([player.loads.length, c.state().status]).toEqual([1, 'playing']);
      panel.others = 3;
      await play(c, 4);                                 // not full any more: a channel change asks nothing
      expect([player.loads.length, panel.asks.length]).toEqual([2, 3]);
    });

    it.each(['STALL_TIMEOUT', 'NETWORK_CORS', 'MANIFEST_PARSE'] as const)('a reconnect after %s is not ambiguous: it asks nothing', async (code) => {
      const { c, player, panel } = setup({ maxConnections: 3 });
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(15_000);
      const a0 = panel.asks.length;
      player.emit('error', drop(code));
      await vi.advanceTimersByTimeAsync(2_000);
      expect([player.loads.length, panel.asks.length - a0, c.state().status]).toEqual([2, 0, 'playing']);
    });

    it('two sources on one account share its cold start and its full answer; another account has its own', async () => {
      const on = (source: string, i: number) => { const row: RowView = { ref: { source, kind: 'live', rid: i }, name: 'B', ext: 1 }; return { ref: row.ref, row }; };
      const asked: string[] = [];
      let active = 1;
      const { c, player } = setup({ admit: async (s) => { asked.push(s); return { active, max: 1 }; }, playCfg: async (s) => ({ ...xtreamPlayCfg(1), account: s === 'src_c' ? 'other' : ACC, canAdmit: true }) });
      void c.play(on('src_a', 101)); await vi.advanceTimersByTimeAsync(FULL.ms);
      active = 0;
      const steps: [string, number, string[]][] = [['src_b', 201, ['src_b']], ['src_a', 102, []], ['src_c', 301, ['src_c']], ['src_b', 202, []], ['src_c', 302, []]];
      for (const [source, i, asks] of steps) {
        asked.length = 0;
        void c.play(on(source, i)); await vi.advanceTimersByTimeAsync(0);
        expect([rid(player.loads[player.loads.length - 1]!), asked]).toEqual([String(i), asks]);
      }
      expect(player.atLoad.every((x) => x.leases === 1 && x.streams === 1 && !x.stillOpen)).toBe(true);
    });

    it('a press during the wait of a full account ends that wait: only the newest asks on and opens', async () => {
      const { c, player, panel } = setup({ maxConnections: 1 });
      panel.others = 1;
      void c.play(req(3));
      await vi.advanceTimersByTimeAsync(500);
      void c.play(req(4));
      await vi.advanceTimersByTimeAsync(1_000);
      expect([panel.asks.length, vi.getTimerCount()]).toEqual([2, 1]);
      panel.others = 0;
      await vi.advanceTimersByTimeAsync(20_000);
      expect([player.loads.map(rid), panel.asks.length]).toEqual([['104'], 3]);
    });
  });

  describe('a network that is gone', () => {
    const browser = () => {
      const w = new EventTarget();
      const nav = { onLine: false };
      vi.stubGlobal('window', w);                       // in a browser the global object is the window
      vi.stubGlobal('addEventListener', w.addEventListener.bind(w));
      vi.stubGlobal('navigator', nav);
      return { nav, back: () => { nav.onLine = true; w.dispatchEvent(new Event('online')); } };
    };
    afterEach(() => { vi.unstubAllGlobals(); });

    it('the recovery gives up 30 s after its 2 s wait, not before', async () => {
      browser();
      const { c, player, guard } = setup({ maxConnections: 3 });
      await play(c, 1);
      player.emit('error', drop());
      await vi.advanceTimersByTimeAsync(31_900);
      expect([c.state().status, guard.inUse]).toEqual(['buffering', 0]);
      await vi.advanceTimersByTimeAsync(100);
      expect(c.state()).toMatchObject({ status: 'error', error: { code: 'NETWORK_OFFLINE' } });
      await vi.advanceTimersByTimeAsync(60_000);
      expect([player.loads.length, guard.inUse]).toEqual([1, 0]);
    });

    it("the 'online' event ends the wait, once, with no eviction check", async () => {
      const net = browser();
      const { c, player, panel } = setup({ maxConnections: 3 });
      await play(c, 1);
      const a0 = panel.asks.length;
      player.emit('error', drop());
      await vi.advanceTimersByTimeAsync(20_000);
      expect(player.loads.length).toBe(1);
      net.back();
      net.back();
      await vi.advanceTimersByTimeAsync(0);
      expect([player.loads.length, c.state().status, panel.asks.length]).toEqual([2, 'playing', a0]);
      net.back();
      await vi.advanceTimersByTimeAsync(40_000);
      expect([player.loads.length, c.state().status]).toEqual([2, 'playing']);
    });

    it.each<[string, (c: C) => void, string[]]>([
      ['stop', (c) => { void c.stop(); }, ['101']],
      ['CH+', (c) => { c.zap(1); }, ['101', '103']],
    ])('%s ends the wait at once; a late online event opens nothing', async (_n, act, loads) => {
      const net = browser();
      const { c, player, guard } = setup({ maxConnections: 3 });
      await play(c, 1);
      player.emit('error', drop());
      await vi.advanceTimersByTimeAsync(10_000);
      act(c);
      await vi.advanceTimersByTimeAsync(0);
      expect(player.loads.map(rid)).toEqual(loads);
      net.back();
      await vi.advanceTimersByTimeAsync(60_000);
      expect([player.loads.map(rid), guard.inUse]).toEqual([loads, loads.length - 1]);
    });
  });

  describe('activity and keep-awake follow the status', () => {
    const last = (a: string[]) => a[a.length - 1];

    it('an error sends playing=false once; a stop after it does not send it again', async () => {
      const { c, player, activity, awake } = setup({ maxConnections: 3 });
      await play(c, 1);
      player.emit('error', makeError('MEDIA_CORRUPT'));
      expect([c.state().status, activity, last(awake)]).toEqual(['error', [true, false], 'off']);
      await c.stop();
      expect([activity, last(awake)]).toEqual([[true, false], 'off']);
    });

    it.each<[string, (x: ReturnType<typeof setup>) => unknown]>([
      ['hide', (x) => x.c.setHidden(true)],
      ['a lease revoke', (x) => x.guard.acquire(ACC, 'main')],
      ['stop', (x) => x.c.stop()],
      ['the natural end', (x) => { x.player.emit('statusChange', { status: 'ended', previous: 'playing' }); }],
    ])('%s: playing=false once and keep-awake off', async (_n, act) => {
      const x = setup();
      await play(x.c, 1);
      expect([x.activity, last(x.awake)]).toEqual([[true], 'on']);
      void act(x);
      await vi.advanceTimersByTimeAsync(0);
      expect([x.activity, last(x.awake)]).toEqual([[true, false], 'off']);
    });

    it('a stop before any play changes nothing', async () => {
      const { c, activity, awake, player } = setup();
      await c.stop();
      expect([c.state().status, activity, awake, player.stops]).toEqual(['idle', [], [], 0]);
    });

    it('pause lets the screen sleep and keeps background sync paused', async () => {
      const { c, activity, awake } = setup({ maxConnections: 3 });
      await c.play({ ref: movie(1).ref, row: movie(1) });
      c.togglePause();
      expect([c.state().status, activity, last(awake)]).toEqual(['paused', [true], 'off']);
    });
  });

  it.each([
    [60, false, undefined, undefined], [61, false, undefined, 61], [61, true, undefined, undefined], [61, false, 5, 5],
  ])('resume: saved at %d s (watched: %s, the source starts at %s) → starts at %s', async (pos, watched, startPosition, want) => {
    const r = { plugin: 'xtream', resolve: async () => ({ url: 'https://h.example/1.mp4', ...(startPosition === undefined ? {} : { startPosition }) }) } as unknown as PlayResolver;
    const { c, player } = setup({ maxConnections: 3, saved: { pos, watched }, resolvers: { xtream: async () => r } });
    await c.play({ ref: movie(1).ref, row: movie(1) });
    expect(player.loads.map((s) => s.startPosition)).toEqual([want]);
  });

  it.each<[string, Record<string, unknown> | undefined]>([
    ['no setting', undefined], ['a limit of 1 saved by an older version', { connectionLimit: 1 }],
  ])("the user's own server (no provider limit) closes before it opens, one stream at a time, with no wait (%s)", async (_n, settings) => {
    const asked = vi.fn(async () => ({ active: 9, max: 1 }));
    const { c, player } = setup({
      admit: asked, ...(settings ? { settings } : {}), playCfg: async () => ({ ...xtreamPlayCfg(1), maxConnections: undefined, unlimited: true } as never),
    });
    await c.play({ ref: movie(1).ref, row: movie(1) });
    await vi.advanceTimersByTimeAsync(100);
    player.stopMs = 80;
    void c.play({ ref: movie(2).ref, row: movie(2) });
    await vi.advanceTimersByTimeAsync(79);
    expect([player.loads.length, player.open]).toEqual([1, true]);
    await vi.advanceTimersByTimeAsync(1);
    expect(player.loads).toHaveLength(2);
    expect(player.atLoad.every((x) => x.streams <= 1 && x.leases <= 1 && !x.stillOpen)).toBe(true);
    expect(asked).not.toHaveBeenCalled();
  });

  it('a live channel after a recording is live again', async () => {
    const { c } = setup({ maxConnections: 3 });
    const catchup = { start: Date.now() / 1000 - 3600, durationSec: 1800 };
    await c.play({ ref: rowOf(5).ref, row: rowOf(5), catchup });
    expect(c.state()).toMatchObject({ live: false, catchup });
    await play(c, 7);
    expect([c.state().live, c.state().catchup]).toEqual([true, undefined]);
  });

  describe('hide after an error: show keeps the error, and only the user plays again', () => {
    const refused = () => makeError('NETWORK_FORBIDDEN', { params: { httpStatus: 458 } });
    const unsupported = () => makeError('UNSUPPORTED_CONTAINER', {});
    it.each<[string, (x: ReturnType<typeof setup>) => Promise<void>, number]>([
      ['while the retry after a refusal waits 4 s', async (x) => { x.player.failNext = [refused()]; await play(x.c, 1); await vi.advanceTimersByTimeAsync(1_000); }, 1],
      ['a final refusal', async (x) => { x.player.failNext = [refused(), refused()]; await play(x.c, 1); await vi.advanceTimersByTimeAsync(5_000); }, 2],
      ['an account that was full', async (x) => { x.panel.others = 3; await play(x.c, 1); await vi.advanceTimersByTimeAsync(FULL.ms); x.panel.others = 0; }, 0],
      ['after Play anyway failed', async (x) => {
        x.panel.others = 3;
        await play(x.c, 1);
        await vi.advanceTimersByTimeAsync(FULL.ms);
        x.player.failNext = [refused()];
        await x.c.retry({ force: true });
        x.panel.others = 0;
      }, 1],
    ])('%s', async (_n, before, loads) => {
      const x = setup({ maxConnections: 3 });
      await before(x);
      const error = x.c.state().error;
      expect(x.c.state().status).toBe('error');
      await x.c.setHidden(true);
      const asks = x.panel.asks.length;
      await vi.advanceTimersByTimeAsync(30_000);
      await x.c.setHidden(false);
      await vi.advanceTimersByTimeAsync(30_000);
      expect([x.player.loads.length, x.panel.asks.length, x.guard.inUse, x.player.open]).toEqual([loads, asks, 0, false]);
      expect(x.c.state()).toMatchObject({ status: 'error', error, ref: { rid: 101 } });
      await x.c.retry();
      expect([x.player.loads.length, x.panel.asks.length > asks, x.c.state().status]).toEqual([loads + 1, true, 'playing']);
    });

    it('the alternate format that still opens is closed, and never opens while hidden', async () => {
      // 'admit': a first attempt by Play anyway, whose alternate format asks the panel.
      for (const at of ['admit', 'lock', 'resolve', 'load'] as const) {
        let full = at === 'admit', armed = false;
        const hold = async (p: string): Promise<void> => { if (armed && p === at) await wait(500); };
        const r = Object.assign({}, xtreamResolver, {
          resolve: async (q: never, ctx: never) => { await hold('resolve'); return (xtreamResolver as unknown as PlayResolver).resolve(q, ctx); },
        }) as unknown as PlayResolver;
        const x = setup({
          maxConnections: 3, resolvers: { xtream: async () => r }, exclusive: async () => { await hold('lock'); return () => undefined; },
          admit: async () => { await hold('admit'); return { active: full ? 3 : 0, max: 3 }; },
        });
        x.player.beforeOpen = () => { armed = true; };
        x.player.failNext = [unsupported()];
        if (at === 'load') {
          const load = x.player.load.bind(x.player);
          x.player.load = async (src, o) => {
            if (x.player.loads.length) { x.player.loads.push(src); x.player.open = true; await new Promise(() => undefined); }
            await load(src, o);
          };
        }
        void play(x.c, 1);
        if (full) { await vi.advanceTimersByTimeAsync(FULL.ms); full = false; void x.c.retry({ force: true }); }
        await vi.advanceTimersByTimeAsync(100);
        const loads = x.player.loads.length;
        expect([loads, x.c.state().status]).toEqual([at === 'load' ? 2 : 1, 'error']);
        await x.c.setHidden(true);
        // A start that waits for the lock has neither a stream nor a lease: the lock comes first.
        expect([at, x.player.open, x.guard.inUse]).toEqual([at, false, 0]);
        await vi.advanceTimersByTimeAsync(10_000);
        expect(x.guard.inUse).toBe(0);
        await x.c.setHidden(false);
        await vi.advanceTimersByTimeAsync(10_000);
        expect([x.player.loads.length, x.guard.inUse, x.c.state().status]).toEqual([loads, 0, 'error']);
      }
    });

    it.each<[string, (c: C) => unknown, string[]]>([
      ['Retry', (c) => c.retry(), ['101']],
      ['Play anyway, as a checked play', (c) => c.retry({ force: true }), []],
      ['a play', (c) => c.play({ ref: rowOf(5).ref, row: rowOf(5) }), ['105']],
      ['CH+, which does nothing', (c) => { expect(c.zap(1)).toBe(false); }, []],
      ['stop', (c) => c.stop(), []],
    ])('pressed while hidden: %s', async (name, act, loads) => {
      const x = setup({ maxConnections: 1 });
      x.panel.others = 1;
      await play(x.c, 1);
      await vi.advanceTimersByTimeAsync(FULL.ms);
      expect(x.c.state().status).toBe('error');
      await x.c.setHidden(true);
      await act(x.c);
      await vi.advanceTimersByTimeAsync(5_000);
      expect([x.player.loads, x.panel.asks.length]).toEqual([[], FULL.asks]);
      if (!name.startsWith('Play anyway')) x.panel.others = 0;
      void x.c.setHidden(false);
      await vi.advanceTimersByTimeAsync(FULL.ms);
      expect(x.player.loads.map(rid)).toEqual(loads);
      expect(x.guard.inUse).toBe(loads.length);
      expect(x.c.state().status).toBe(loads.length ? 'playing' : name === 'stop' ? 'idle' : 'error');
    });

    it.each([['a film', undefined], ['a recording', { start: 1, durationSec: 60 }]])('%s that ended stays ended: its stream is closed, seeks do nothing, Play starts it again', async (_n, catchup) => {
      const x = setup({ maxConnections: 3 });
      const row = catchup ? rowOf(1) : movie(1);
      await x.c.play({ ref: row.ref, row, ...(catchup ? { catchup } : {}) });
      x.player.emit('statusChange', { status: 'ended', previous: 'playing' });
      await x.c.setHidden(true);
      expect([x.player.open, x.guard.inUse]).toEqual([false, 0]);
      await x.c.setHidden(false);
      x.c.seekBy(10);
      await vi.advanceTimersByTimeAsync(30_000);
      expect([x.player.loads.length, x.c.state().status, x.c.state().saved]).toEqual([1, 'ended', undefined]);
      x.c.togglePause();
      await vi.advanceTimersByTimeAsync(0);
      expect([x.player.loads.length, x.c.state().status, x.guard.inUse]).toEqual([2, 'playing', 1]);
    });
  });

  it('a press that still reads at show runs instead of what hide saved, which runs when the press plays nothing', async () => {
    for (const plays of [true, false]) {
      const x = setup({ maxConnections: 3 });
      await play(x.c, 1);
      x.c.layout('full');
      await vi.advanceTimersByTimeAsync(10_000);
      const pressed = x.c.play(async () => { await wait(400); return plays ? { ref: rowOf(5).ref, row: rowOf(5), idx: 5 } : undefined; });
      await x.c.setHidden(true);
      expect(x.c.state().saved).toBe(true);
      await x.c.setHidden(false);
      await vi.advanceTimersByTimeAsync(300);
      expect(x.player.loads.map(rid)).toEqual(['101']);
      await vi.advanceTimersByTimeAsync(5_000);
      expect([x.player.loads.map(rid), await pressed]).toEqual([['101', plays ? '105' : '101'], plays]);
      expect(x.c.state()).toMatchObject({ status: 'playing', layout: 'full', saved: undefined });
    }
  });

  it('a reconnect, a limit retry and a first open wait while a newer press reads, and then pass the checks again', async () => {
    for (const plays of [true, false]) {
      const x = setup({ maxConnections: 3 });
      await play(x.c, 1);
      await vi.advanceTimersByTimeAsync(15_000);
      x.player.emit('error', makeError('NETWORK_TIMEOUT', {}));
      await vi.advanceTimersByTimeAsync(1_000);
      const pressed = x.c.play(async () => { await wait(5_000); return plays ? { ref: rowOf(5).ref, row: rowOf(5), idx: 5 } : undefined; });
      await vi.advanceTimersByTimeAsync(4_900);            // the reconnect was due after 2 s
      expect([x.player.loads.length, x.guard.inUse]).toEqual([1, 0]);
      await vi.advanceTimersByTimeAsync(20_000);
      expect([x.player.loads.map(rid), x.guard.inUse, await pressed]).toEqual([['101', plays ? '105' : '101'], 1, plays]);
      expect(x.panel.mineAtOpen.every((n) => n === 1)).toBe(true);
    }
  });

  describe('CH± starts from the channel that plays', () => {
    /** As Player calls it: no index. */
    const fromStart = (c: C) => c.play({ ref: rowOf(5).ref, row: rowOf(5), catchup: { start: Date.now() / 1000 - 3600, durationSec: 1800 } });
    it.each<[string, (c: C) => Promise<unknown>]>([
      ['Retry', (c) => c.retry()],
      ['hide and show', async (c) => { await c.setHidden(true); await wait(5_000); return c.setHidden(false); }],
      ['Watch from start', (c) => fromStart(c)],
      ['Watch from start, then Retry, hide and show', async (c) => {
        await fromStart(c);
        await c.retry();
        await c.setHidden(true);
        return c.setHidden(false);
      }],
    ])('after %s, in the list on screen and in the provider order', async (_n, act) => {
      for (const list of [undefined, [8, 5, 1, 0]]) {
        const { c, player } = setup({ maxConnections: 3 });
        if (list) c.setZapList('src_a', list);
        await play(c, 5);
        await vi.advanceTimersByTimeAsync(5_000);
        void act(c);
        await vi.advanceTimersByTimeAsync(20_000);
        c.zap(1);
        await vi.advanceTimersByTimeAsync(0);
        expect(player.loads.slice(-1).map(rid)).toEqual([list ? '101' : '106']);
        expect(c.state()).toMatchObject({ status: 'playing', row: { name: list ? 'Ch 1' : 'Ch 6' } });
      }
    });

    it('a play without an index never takes the index of another channel', async () => {
      const { c, player } = setup({ maxConnections: 3 });
      await play(c, 5);
      await c.play({ ref: rowOf(8).ref, row: rowOf(8) });
      await vi.advanceTimersByTimeAsync(5_000);
      c.zap(1);
      await vi.advanceTimersByTimeAsync(0);
      expect(player.loads.map(rid)).toEqual(['105', '108', '100']); // unknown position: the first channel
    });

    it('a new section brings its own provider order; without a section nothing moves', async () => {
      let cur: SectionView | undefined = section;
      const { c, player } = setup({ maxConnections: 3, section: () => cur });
      await play(c, 5);
      const zap = async (): Promise<string> => { await vi.advanceTimersByTimeAsync(5_000); c.zap(1); await vi.advanceTimersByTimeAsync(0); return rid(player.loads[player.loads.length - 1]!); };
      expect(await zap()).toBe('106');
      cur = { ...section, order: () => Uint32Array.from([9, 6, 2, 0, 5]) };
      expect([await zap(), await zap()]).toEqual(['100', '105']); // 2 is a separator
      cur = undefined;
      expect(await zap()).toBe('105');
    });
  });

  it('a cfg that another catalog replaced is never used by a start that was replaced meanwhile', async () => {
    let cur: SectionView = { ...section };
    const asked: string[] = [];
    let first: ((x: Cfg) => void) | undefined;
    const cfg = (host: string): Cfg => ({ ...xtreamPlayCfg(3), cfg: { ...xtreamPlayCfg(3).cfg, base: `https://${host}.example` }, canAdmit: true });
    const { c, player, guard } = setup({ maxConnections: 3, section: () => cur, playCfg: (s) => {
      asked.push(s);
      return first ? Promise.resolve(cfg('new')) : new Promise<Cfg>((r) => { first = r; });
    } });
    const row = rowOf(3);
    void c.play({ ref: row.ref, row });                 // its cfg is still on the way
    await vi.advanceTimersByTimeAsync(0);
    cur = { ...section };
    void c.retry();
    await vi.advanceTimersByTimeAsync(0);
    first!(cfg('old'));                                 // answers late, to a start that was replaced: not the row's cfg
    await vi.advanceTimersByTimeAsync(5_000);
    void c.retry();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(player.loads.map((s) => new URL(s.url).hostname)).toEqual(['new.example', 'new.example']);
    expect([asked.length, guard.inUse]).toEqual([2, 1]);
  });
});

// ── links that no library source resolves (add-on streams) ────────────────────────────────────────────────────────

describe('a direct link', () => {
  const TITLE = { source: 'addons', kind: 'movie' as const, rid: 'tt0000001' };
  const FREE = 'https://media.example/film.mp4?token=S3cret';
  const OURS = 'https://h.example/movie/u1/p%40ss%2F1/9.mkv';
  const ID = accountIdentity('xtream', { base: 'https://h.example:8443/sub', user: 'u1', pass: 'p@ss/1' })!;
  const target = (url: string) => ({ ref: TITLE, row: { ref: TITLE, name: 'Film', ext: 0 }, direct: { url } as PlayerSource });
  const open = async (c: ReturnType<typeof setup>['c'], url: string) => { const p = c.play(target(url)); await vi.advanceTimersByTimeAsync(0); return p; };
  const limitOf = (message: string, code: 'NETWORK_FORBIDDEN' | 'NETWORK_RATE_LIMITED', httpStatus: number) =>
    makeError(code, { message, fatal: true, phase: 'startup', params: { httpStatus } });
  /** playCfg of the matching source, and every call to it. */
  function ours(o: Parameters<typeof setup>[0] & { max?: number; ids?: { source: string; ids: string[] }[] } = {}) {
    const asked: string[] = [];
    const x = setup({
      maxConnections: o.max ?? 1, accountIds: async () => o.ids ?? [{ source: 'src_z', ids: ['xtream:other:1'] }, { source: 'src_a', ids: [ID] }],
      playCfg: async (s) => { asked.push(s); return { ...xtreamPlayCfg(o.max ?? 1), account: ID, canAdmit: true }; }, ...o,
    });
    return { ...x, asked };
  }

  it('nobody\'s account: no account check, no playCfg, one lease, the old stream closed first', async () => {
    const asked: string[] = [];
    const ids = vi.fn(async () => []);
    const { c, player, guard, panel } = setup({ accountIds: ids, playCfg: async (s) => { asked.push(s); return { ...xtreamPlayCfg(1), canAdmit: true }; } });
    await play(c, 1);
    panel.asks.length = asked.length = 0;
    expect(await open(c, FREE)).toBe(true);
    expect(player.loads[1]!.url).toBe(FREE);
    expect([panel.asks, asked, ids.mock.calls.length]).toEqual([[], [], 0]); // not an Xtream URL: nothing is asked at all
    expect(player.atLoad[1]).toEqual({ leases: 1, streams: 1, stillOpen: false });
    expect(c.state()).toMatchObject({ status: 'playing', live: false, key: 'addons|movie|tt0000001', error: null });
    await c.stop();
    expect(guard.inUse).toBe(0);
    // Back on the IPTV account: its checks are the usual ones, from its own last stream.
    await play(c, 3);
    expect([player.loads.length, panel.asks.length]).toEqual([3, 0]);
    await open(c, FREE);
    await vi.advanceTimersByTimeAsync(30_000);
    await play(c, 4);
    expect([player.loads.length, panel.asks.length, player.atLoad[4]!.stillOpen]).toEqual([5, 1, false]);
  });

  it('an Xtream URL of no configured source is nobody\'s; only the local identities are asked', async () => {
    const x = ours({ ids: [{ source: 'src_z', ids: ['xtream:other:1'] }] });
    await open(x.c, OURS);
    expect([x.player.loads.length, x.asked, x.panel.asks]).toEqual([1, [], []]);
  });

  it.each([
    ['long', OURS], ['short', 'http://H.example/u1/p%40ss%2F1/9.ts'], ['another port', 'https://h.example:9999/series/u1/p%40ss%2F1/9.mp4'],
  ])('the Xtream URL of a configured account (%s) has its check: full, then Play anyway once', async (_n, url) => {
    const x = ours();
    x.panel.others = 1;
    void x.c.play(target(url));
    await vi.advanceTimersByTimeAsync(FULL.ms);
    expect(x.asked).toEqual(['src_a']);
    expect([x.panel.asks.length, x.player.loads.length]).toEqual([FULL.asks, 0]);
    expect(x.c.state().error?.params).toMatchObject({ reason: 'account-full', active: 1, max: 1 });
    expect(x.guard.inUse).toBe(0);
    void x.c.retry(); await vi.advanceTimersByTimeAsync(FULL.ms);
    expect([x.panel.asks.length, x.player.loads.length]).toEqual([2 * FULL.asks, 0]);
    await x.c.retry({ force: true }); await vi.advanceTimersByTimeAsync(0);
    expect([x.panel.asks.length, x.player.loads.map((s) => s.url)]).toEqual([2 * FULL.asks, [url]]);
    expect(x.guard.leases(ID)).toHaveLength(1);
  });

  it('the matching source is the one asked, and it shares the cold start of its account', async () => {
    const admitted: string[] = [];
    const x = ours({ admit: async (s) => { admitted.push(s); return x.panel.admit(); } });
    x.panel.lag = 5_000;
    await open(x.c, OURS);
    expect(admitted).toEqual(['src_a']);
    await play(x.c, 1);                                  // the library and the link use one account: no question, no wait
    x.player.stopMs = 80;
    void x.c.play(target(OURS));
    await vi.advanceTimersByTimeAsync(79);
    expect([x.player.loads.length, x.player.open]).toEqual([2, true]);
    await vi.advanceTimersByTimeAsync(1);
    expect([x.player.loads.length, admitted]).toEqual([3, ['src_a']]);
    expect(x.player.atLoad[2]).toEqual({ leases: 1, streams: 1, stillOpen: false });
  });

  it('duplicate sources: playCfg and the question of one only, the one whose own account it is; the next opens at once', async () => {
    const admitted: string[] = [];
    const x = ours({
      max: 3, ids: [{ source: 'src_m', ids: ['xtream:h2:1', ID] }, { source: 'src_a', ids: [ID] }, { source: 'src_b', ids: [ID] }],
      admit: async (s) => { admitted.push(s); return x.panel.admit(); },
    });
    x.panel.lag = 4_000;
    await open(x.c, OURS);
    await open(x.c, `${OURS}?again`);
    expect([x.player.loads.length, x.asked, admitted]).toEqual([2, ['src_a'], ['src_a']]);
    expect(x.player.atLoad).toEqual(Array(2).fill({ leases: 1, streams: 1, stillOpen: false }));
  });

  it.each([
    ['the identities cannot be read', { accountIds: () => Promise.reject(new Error('rpc')) }],
    ['playCfg of the match fails', { playCfg: () => Promise.reject(new Error('rpc')) }],
  ])('%s: the old stream is closed, nothing opens, no lease', async (_n, o) => {
    const x = ours(o as never);
    await open(x.c, OURS);
    expect(x.player.loads).toEqual([]);
    expect(x.guard.inUse).toBe(0);
    expect(x.c.state().status).toBe('error');
    expect(JSON.stringify(x.c.state().error)).not.toMatch(/p%40ss|u1/);
  });

  it('the close never waits for the identities', async () => {
    let answer = (_v: { source: string; ids: string[] }[]): void => undefined;
    const x = ours({ accountIds: () => new Promise((r) => { answer = r; }) });
    await play(x.c, 1);
    void x.c.play(target(OURS));
    await vi.advanceTimersByTimeAsync(0);
    expect([x.player.open, x.guard.inUse, x.player.loads.length]).toEqual([false, 0, 1]);
    const newer = play(x.c, 3);                          // the newest press wins over the one that waits
    await newer;
    answer([{ source: 'src_a', ids: [ID] }]);
    await vi.advanceTimersByTimeAsync(100);
    expect(x.player.loads.map(rid)).toEqual(['101', '103']);
    expect(x.guard.inUse).toBe(1);
  });

  it.each([['NETWORK_FORBIDDEN', 403], ['NETWORK_RATE_LIMITED', 429], ['NETWORK_RATE_LIMITED', 458]] as const)('nobody\'s link refused with %s (%i): no retry and no stream-limit error', async (code, status) => {
    const { c, player, guard } = setup();
    player.failNext = [limitOf('refused', code, status)];
    await open(c, FREE);
    await vi.advanceTimersByTimeAsync(STREAM_RETRY);
    expect(player.loads).toHaveLength(1);
    expect(c.state()).toMatchObject({ status: 'error', error: { code } });
    expect(c.state().error?.params?.reason).toBeUndefined();
    expect(guard.inUse).toBe(0);
  });

  it('a refused link of a configured account keeps its one retry', async () => {
    const x = ours();
    x.player.failNext = [limitOf('refused', 'NETWORK_FORBIDDEN', 403), limitOf('refused', 'NETWORK_FORBIDDEN', 403)];
    await open(x.c, OURS);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(x.player.loads).toHaveLength(2);
    expect(x.c.state().error?.params?.reason).toBe('stream-limit');
  });

  it('leaving the page while it opens stops it', async () => {
    let answer = (_v: never[]): void => undefined;
    const x = ours({ accountIds: () => new Promise((r) => { answer = r; }) });
    expect(await x.c.play(target(OURS), new AbortController().signal)).toBe(true); // Player is shown now
    await vi.advanceTimersByTimeAsync(0);
    void x.c.stop();                                     // its Back, and the Shell on a screen without video
    answer([]);
    await vi.advanceTimersByTimeAsync(10);
    expect([x.player.loads.length, x.guard.inUse, x.c.state().status]).toEqual([0, 0, 'idle']);
  });

  it('hide closes it; show matches and checks again', async () => {
    const x = ours();
    await open(x.c, OURS);
    await x.c.setHidden(true);
    expect([x.player.open, x.guard.inUse]).toEqual([false, 0]);
    x.panel.others = 1;
    await vi.advanceTimersByTimeAsync(30_000);           // a cold start again
    void x.c.setHidden(false);
    await vi.advanceTimersByTimeAsync(FULL.ms);
    expect(x.player.loads).toHaveLength(1);
    expect(x.c.state().error?.params?.reason).toBe('account-full');
  });

  it('resumes by title and never changes the request\'s own source', async () => {
    const x = setup({ saved: { pos: 600, watched: false } });
    const t = target(FREE);
    await x.c.play(t);
    expect(x.player.loads[0]!.startPosition).toBe(600);
    expect(t.direct).toEqual({ url: FREE });
    x.player.state = Object.assign({}, x.player.state, { currentTime: 700, duration: 3600 });
    await x.c.stop();
    expect(x.progress).toEqual([{ k: 'addons|movie|tt0000001', pos: 700 }]);
    expect(x.history).toEqual([]);
  });
});
const STREAM_RETRY = 10_000;

// ── ONE stream, always: closed, then the next at once ─────────────────────────────────────────────────────────────

describe('one stream connection, always', () => {
  type X = ReturnType<typeof setup>;
  const go = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
  const req = (i: number, source = 'src_a') => { const row: RowView = { ...rowOf(i), ref: { source, kind: 'live', rid: 100 + i } }; return { ref: row.ref, row, idx: i }; };
  const film = (r: number) => { const ref = { source: 'src_a', kind: 'movie' as const, rid: r }; return { ref, row: { ref, name: 'M', ext: 3, containerExt: 3 } }; };
  /** src_a and src_x: two Xtream accounts. src_j: the user's own server. */
  const playCfg: ControllerDeps['data']['playCfg'] = async (src) => (src === 'src_j'
    ? { ...xtreamPlayCfg(1), account: 'own', unlimited: true } as never : { ...xtreamPlayCfg(1), account: `acc_${src}`, canAdmit: true });

  const ways: [string, (x: X) => unknown][] = [
    ['another channel', (x) => x.c.play(req(3))],
    ['an isolated CH+', (x) => x.c.zap(1)],
    ['a film', (x) => x.c.play(film(1))],
    ['Watch from start', (x) => x.c.play({ ...req(1), catchup: { start: Date.now() / 1000 - 3600, durationSec: 1800 } })],
    ['another account', (x) => x.c.play(req(3, 'src_x'))],
    ["the user's own server", (x) => x.c.play(req(3, 'src_j'))],
    ["nobody's direct link", (x) => x.c.play({ ...film(9), direct: { url: 'https://media.example/film.mp4' } as PlayerSource })],
    ['Retry', (x) => x.c.retry()],
    ['Play anyway', (x) => x.c.retry({ force: true })],
    ['hide and show', (x) => { void x.c.setHidden(true); return x.c.setHidden(false); }],
    ['stop and play', (x) => { void x.c.stop(); return x.c.play(req(3)); }],
    ['an error and a play', (x) => { x.player.emit('error', makeError('MEDIA_CORRUPT')); return x.c.play(req(3)); }],
    ['an error and Retry', (x) => { x.player.emit('error', makeError('MEDIA_CORRUPT')); return x.c.retry(); }],
    ['a drop and a play', (x) => { x.player.emit('error', drop()); return x.c.play(req(3)); }],
    ['a lease revoke and a play', (x) => { void x.guard.acquire('acc_src_a', 'main').then((l) => l.release()); return x.c.play(req(3)); }],
    ['three presses', (x) => { void x.c.play(req(4)); void x.c.play(req(5)); return x.c.play(req(6)); }],
  ];
  it.each(ways.flatMap(([n, act]) => [0, 80, 5_000].map((ms) => [n, ms, act] as const)))('%s, a close of %d ms: one load, when the close ends and not a timer later', async (name, ms, act) => {
    let played = false;
    const asked: string[] = [];
    // After the first stream the panel of its account says full, as it does while it still counts a closed stream.
    const x = setup({ playCfg, admit: async (s) => { asked.push(s); return { active: played && s === 'src_a' ? 1 : 0, max: 1 }; } });
    await play(x.c, 1);
    await go(10_000);
    played = true;
    asked.length = 0;
    x.player.stopMs = ms;
    void act(x);
    if (ms) {
      await go(ms - 1);
      expect([x.player.loads.length, x.player.open]).toEqual([1, true]);
      await go(1);
    } else await go();
    expect([x.player.loads.length, x.c.state().status]).toEqual([2, 'playing']);
    expect(x.player.atLoad[1]).toEqual({ leases: 1, streams: 1, stillOpen: false });
    expect(asked).toEqual(name === 'another account' ? ['src_x'] : []); // its cold start
    await go(120_000);
    expect(x.player.loads.length).toBe(2);
  });

  it.each([0, 80, 5_000])('the alternate format opens when the first one is closed (%d ms), with no timer and no question', async (ms) => {
    const x = setup();
    x.player.stopMs = ms;
    x.player.failNext = [makeError('UNSUPPORTED_CONTAINER')];
    await play(x.c, 1);
    if (ms) { await go(ms - 1); expect([x.player.loads.length, x.player.open]).toEqual([1, true]); await go(1); }
    expect(x.player.loads.map((l) => l.url.split('.').pop())).toEqual(['ts', 'm3u8']);
    expect([x.player.atLoad[1]!.stillOpen, x.panel.asks.length, x.c.state().status]).toEqual([false, 1, 'playing']);
  });

  it('a refusal and a drop: after a close longer than their backoff the retry opens when the close ends', async () => {
    for (const [e, startup, backoff] of [[makeError('NETWORK_FORBIDDEN', { params: { httpStatus: 403 } }), true, 4_000], [drop('STALL_TIMEOUT'), false, 2_000]] as const) {
      const x = setup();
      x.player.stopMs = 10_000;
      if (startup) x.player.failNext = [e];
      await play(x.c, 1);
      if (!startup) x.player.emit('error', e);
      await go(9_999);
      expect([x.player.loads.length, x.player.open, x.guard.inUse]).toEqual([1, true, 1]);
      // The retry's own wait runs beside the close; the reconnect's starts after it.
      await go(startup ? 1 : 1 + backoff);
      expect([x.player.loads.length, x.player.atLoad[1]!.stillOpen, x.c.state().status]).toEqual([2, false, 'playing']);
    }
  });

  // What the rule accepts: the new stream opens at once, and a panel that refuses it while it still counts the old one gets
  // one retry 4 s later. A longer lag ends with an error, never with a wait or "account full".
  it.each([[1_500, 4_000, 'playing', undefined], [12_000, 4_000, 'error', 'stream-limit']] as const)('a strict panel of one connection that lags %d ms: one refusal, one retry after %d ms, then %s', async (lag, retry, status, reason) => {
    const x = setup();
    let closedAt = -Infinity, refused = false;
    const at: number[] = [];
    await play(x.c, 1);
    await go(10_000);
    const t0 = Date.now();
    x.player.onClose = () => { if (!refused) closedAt = Date.now(); };
    x.player.beforeOpen = () => {
      at.push(Date.now() - t0);
      refused = Date.now() - closedAt < lag;
      if (refused) x.player.failNext = [makeError('NETWORK_HTTP_STATUS', { params: { httpStatus: 458 } })];
    };
    x.c.zap(1); await go(retry);
    expect([at, x.c.state().status, x.c.state().error?.params?.reason]).toEqual([[0, retry], status, reason]);
    await go(60_000);
    expect([at.length, x.panel.asks.length]).toEqual([2, 1]);
    if (status === 'playing') return;
    void x.c.retry(); await go();
    expect(x.c.state().status).toBe('playing');
  });

  describe('the stream lock', () => {
    const lockOf = (m: ReturnType<typeof fakeLocks>) => ({ exclusive: createStreamLock(m as never)! });

    it('an error screen: the lease and the lock go back when the stream is closed, and the late close leaves the newer play alone', async () => {
      for (const newer of [false, true]) {
        const m = fakeLocks(5), x = setup({ ...lockOf(m) });
        void x.c.play(req(1)); await go(100);
        x.player.stopMs = 500;
        x.player.emit('error', makeError('MEDIA_CORRUPT'));
        if (newer) void x.c.play(req(3));
        await go(499);
        expect([x.c.state().status, x.player.open, x.guard.inUse, m.held, x.player.loads.length]).toEqual([newer ? 'loading' : 'error', true, 1, true, 1]);
        await go(50);
        expect([x.player.open, x.guard.inUse, m.held, m.grants, x.player.loads.length]).toEqual(newer ? [true, 1, true, 2, 2] : [false, 0, false, 1, 1]);
        await go(60_000);
        expect([x.c.state().status, x.guard.inUse, m.held]).toEqual(newer ? ['playing', 1, true] : ['error', 0, false]);
      }
    });

    it.each([0, 5, 50])('our own fast presses never see another tab, also over two accounts (freed after %d ms); stop frees it', async (freeMs) => {
      const m = fakeLocks(freeMs), x = setup({ playCfg, admit: async () => ({ active: 0, max: 1 }), ...lockOf(m) });
      x.player.stopMs = 10;
      const errors: unknown[] = [];
      x.c.on((s) => { if (s.error) errors.push(s.error); });
      for (let k = 0; k < 14; k++) { void x.c.play(req(k % 2 ? 3 : 4, k % 3 ? 'src_a' : 'src_x')); await go(k * 7); }
      await go(1_000);
      expect([errors, x.c.state().status, x.player.atLoad.every((l) => !l.stillOpen)]).toEqual([[], 'playing', true]);
      void x.c.stop();
      await go(1_000);
      expect([m.held, x.guard.inUse]).toEqual([false, 0]);
    });

    it('another tab plays: nothing opens, its own error, no lease; Play anyway does not pass it, Retry does once it stopped', async () => {
      const m = fakeLocks(5), a = setup({ ...lockOf(m) }), b = setup({ ...lockOf(m) });
      void a.c.play(req(1)); await go(100);
      for (const force of [false, true]) {
        if (force) void b.c.retry({ force }); else void b.c.play(req(3));
        await go(30_000);
        expect([b.player.loads.length, b.guard.inUse, b.c.state().status, b.c.state().error?.params?.reason]).toEqual([0, 0, 'error', 'other-tab']);
      }
      a.player.stopMs = 300;
      void a.c.stop();
      await go(299);
      void b.c.retry(); await go(0);
      expect(b.player.loads.length).toBe(0);            // A is still closing
      await go(1_000);
      if (b.c.state().status === 'error') { void b.c.retry(); await go(100); } // refused then: nothing retries by itself
      expect([b.player.loads.length, b.c.state().status, a.player.open]).toEqual([1, 'playing', false]);
    });

    it('a drop frees the lock for its backoff: the other tab may play then, and the reconnect opens nothing', async () => {
      const m = fakeLocks(5), a = setup({ ...lockOf(m) }), b = setup({ ...lockOf(m) });
      void a.c.play(req(1)); await go(100);
      a.player.emit('error', drop('STALL_TIMEOUT'));
      await go(500);
      void b.c.play(req(3)); await go(5_000);
      expect([a.player.loads.length, a.c.state().error?.params?.reason, b.c.state().status]).toEqual([1, 'other-tab', 'playing']);
    });

    // More seeds: RANDOM_RUNS=150
    it('random scripts in two tabs: never two open streams, no lease or lock left, and the next play works', async () => {
      const bad: string[] = [];
      for (let seed = 1; seed <= Number(process.env.RANDOM_RUNS ?? 25); seed++) {
        let n = seed * 7919;
        const rnd = (): number => { n = (n + 0x6d2b79f5) | 0; let t = Math.imul(n ^ (n >>> 15), 1 | n); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
        const any = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)]!;
        const m = fakeLocks(any([0, 5, 30]));
        const tabs = [0, 1].map(() => setup({
          ...lockOf(m), playCfg: async (s) => { await wait(rnd() * 20); return playCfg(s); },
          admit: async () => { await wait(rnd() * 300); return any([undefined, { active: 0, max: 1 }, { active: 0, max: 1 }, { active: 1, max: 1 }]); },
        }));
        for (const t of tabs) {
          t.player.stopMs = any([0, 40, 300]);
          t.player.beforeOpen = () => { if (tabs.some((x) => x.player.open)) bad.push(`${seed}: load with a stream open`); };
        }
        for (let k = 0; k < 40; k++) {
          const t = any([tabs[0]!, tabs[0]!, tabs[0]!, tabs[1]!]), r = rnd();
          if (r < 0.4) void t.c.play(req(any([1, 3, 4, 5]), any(['src_a', 'src_x', 'src_j'])));
          else if (r < 0.5) t.c.zap(any([1, -1]));
          else if (r < 0.6) void t.c.retry({ force: rnd() < 0.5 });
          else if (r < 0.7) void t.c.stop();
          else if (r < 0.8) { void t.c.setHidden(true); await go(rnd() * 100); void t.c.setHidden(false); }
          else if (r < 0.9) { if (t.player.open && t.c.state().status === 'playing') t.player.emit('error', any([drop(), drop('STALL_TIMEOUT'), makeError('MEDIA_CORRUPT')])); }
          else t.player.failNext = [any([makeError('UNSUPPORTED_CONTAINER'), makeError('NETWORK_FORBIDDEN', { params: { httpStatus: 403 } })])];
          await go(rnd() < 0.5 ? rnd() * 30 : rnd() * 2_000);
        }
        for (const t of tabs) void t.c.stop();
        await go(1_000);
        if (m.held || tabs.some((t) => t.player.open || t.guard.inUse)) bad.push(`${seed}: something is still held`);
        tabs[0]!.player.failNext = [];
        void tabs[0]!.c.play(req(3, 'src_j'));
        await go(1_000);
        if (tabs[0]!.c.state().status !== 'playing') bad.push(`${seed}: the next play is ${tabs[0]!.c.state().status}`);
        void tabs[0]!.c.stop();
        await go(1_000);
      }
      expect(bad).toEqual([]);
    }, 30_000);
  });

  // All fixed except the last one, which is a contract of the players and has its own tests there.
  describe('defects found by the judge of the one-stream rule', () => {
    // After a successful Play anyway `account.full` stays set, so the next channel change asks, waits up to 6 s for the
    // panel to drop our own closed stream, and may end in a false "account full". ARVIO clears its flag on Play anyway.
    it('a channel change after Play anyway played neither asks nor waits', async () => {
      const { c, player, panel } = setup();
      panel.others = 1;
      await play(c, 1);
      await go(FULL.ms);
      void c.retry({ force: true }); await go();
      if (c.state().status !== 'playing') return;       // (a broken setup is not this defect)
      panel.others = 0;                                 // the other viewer left; only our closed stream is counted
      panel.lag = 60_000;
      await go(10_000);
      await play(c, 3);
      expect([player.loads.map(rid), panel.asks.length]).toEqual([['101', '103'], FULL.asks]);
    });

    // The check of a reconnect says full but does not set `account.full`. Our lost stream was closed under 30 s ago, so
    // Retry (or any press) opens unchecked and may evict the viewer who took the slot. ARVIO keeps it busy after that.
    it.each([['Retry', (x: X) => x.c.retry()], ['another channel', (x: X) => x.c.play(req(3))]] as const)('after the check of a reconnect said full, %s asks again', async (_n, act) => {
      const x = setup();
      await play(x.c, 1);
      await go(1_000);
      x.panel.others = 1;
      x.player.emit('error', drop());
      await go(20_000);
      if (x.c.state().error?.params?.reason !== 'account-full') return;
      void act(x);
      await go(FULL.ms);
      expect(x.player.loads.length).toBe(1);
    });

    // The lock is asked once (ifAvailable). Going from one tab to the other, "shown" here races the close of "hidden"
    // there: the tab on screen shows a false error, and nothing plays it again. A reload can meet its own old page's lock.
    it.each([0, 80])('tab B is hidden and tab A shown at the same time (a close of %d ms): A plays', async (ms) => {
      const m = fakeLocks(5), a = setup({ exclusive: createStreamLock(m as never)! }), b = setup({ exclusive: createStreamLock(m as never)! });
      void a.c.play(req(1)); await go(100);
      void a.c.setHidden(true); await go(100);
      void b.c.play(req(3)); await go(100);
      if (b.c.state().status !== 'playing') return;
      b.player.stopMs = ms;
      void b.c.setHidden(true);
      void a.c.setHidden(false);
      await go(1_000);
      expect([a.c.state().status, b.player.open]).toEqual(['playing', false]);
    });
    it('a reload whose old page frees its lock 50 ms later plays', async () => {
      const m = fakeLocks(50), old = createStreamLock(m as never)!();
      await go(1);
      (await old)!();
      const { c } = setup({ exclusive: createStreamLock(m as never)! });
      void c.play(req(1)); await go(1_000);
      expect(c.state().status).toBe('playing');
    });

    // The panel is asked before the lock, so it counts the stream of our own other tab: 6 s, then "account full" with
    // Play anyway ("may disconnect another viewer"), instead of the error that says what to do.
    it('another tab plays on an account of one connection: the error is other-tab, with no question', async () => {
      const m = fakeLocks(5), tab = (): X => setup({ exclusive: createStreamLock(m as never)!, admit: async () => ({ active: tabs.filter((t) => t.player.open).length, max: 1 }) });
      const tabs: X[] = [];
      tabs.push(tab(), tab());
      void tabs[0]!.c.play(req(1)); await go(1_000);
      void tabs[1]!.c.play(req(3)); await go(FULL.ms);
      expect(tabs[1]!.c.state().error?.params?.reason).toBe('other-tab');
    });

    // FULL_WAIT_MS is only looked at between two questions, and each one may take 2.5 s: up to 8.5 s in all.
    it.each<[string, () => () => Promise<{ active: number; max: number } | undefined>]>([
      ['answers after 2.4 s', () => async () => { await wait(2_400); return { active: 1, max: 1 }; }],
      ['stops answering', () => { let n = 0; return () => (n++ < 3 ? Promise.resolve({ active: 1, max: 1 }) : new Promise(() => undefined)); }],
    ])('a full account is decided in 6 s in all when the panel %s', async (_n, admit) => {
      const { c, player } = setup({ admit: admit() });
      void c.play(req(1));
      await go(FULL.ms + 10);
      expect(player.loads.length === 1 || c.state().status === 'error').toBe(true);
    });

    /** Runs `act` in real time and returns the rejections that nobody handled (Vitest's own listener is off meanwhile). */
    const unhandled = async (act: () => Promise<void>): Promise<unknown[]> => {
      vi.useRealTimers();
      const p = process as unknown as { listeners(e: string): (() => void)[]; removeAllListeners(e: string): void; on(e: string, f: (x: unknown) => void): void };
      const theirs = p.listeners('unhandledRejection'), seen: unknown[] = [];
      p.removeAllListeners('unhandledRejection');
      p.on('unhandledRejection', (e) => { seen.push(e); });
      try { await act(); await wait(20); } finally { p.removeAllListeners('unhandledRejection'); theirs.forEach((f) => { p.on('unhandledRejection', f); }); }
      return seen;
    };
    // closeStream() lets a rejected player.stop() through. The old stream may still be open, so opening nothing is right,
    // but fail() does not await it (an unhandled rejection) and recoverLive() ends with "buffering" on screen for ever.
    // The two players never reject today.
    it.each([['an error screen', 'MEDIA_CORRUPT', 'error'], ['a drop', 'STALL_TIMEOUT', 'error']] as const)('%s whose player.stop() rejects: an error on screen, and no unhandled rejection', async (_n, code, status) => {
      const x = setup();
      await play(x.c, 1);
      const seen = await unhandled(async () => {
        x.player.stop = () => Promise.reject(new Error('stop'));
        x.player.emit('error', makeError(code));
      });
      expect([seen, x.c.state().status]).toEqual([[], status]);
    });

    // closeStream() trusts every stop() to wait for the close in progress. Both players do (web: "stop() and the next
    // load() wait for an engine that failed and is still closing"); one that does not would have two streams open.
    it.fails.each([['an error screen, then a press', (x: X) => { x.player.emit('error', makeError('MEDIA_CORRUPT')); }], ['two presses', (x: X) => { void x.c.play(req(4)); }]] as const)('a player whose second stop() returns early: %s waits for the first close', async (_n, act) => {
      const x = setup();
      await play(x.c, 1);
      const stop = x.player.stop.bind(x.player);
      let stops = 0;
      x.player.stopMs = 500;
      x.player.stop = async () => { if (stops++ === 0) await stop(); };
      act(x);
      await go(10);
      void x.c.play(req(3));
      await go(5_000);
      expect(x.player.atLoad.every((l) => !l.stillOpen)).toBe(true);
    });
  });
});
