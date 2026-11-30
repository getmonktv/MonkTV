// PlaybackController with a FakePlayer and the REAL Xtream / M3U PlayResolvers (pure, no network) fed exactly what the data
// host's playCfg answers ({ plugin, cfg, account, maxConnections, canAdmit }), and play() called the way screens call it
// ({ ref, row, idx }; Watch from start has no idx). DESIGN §5.11, §2.4, §2.6, §5.12: zap debounce (isolated press tunes at once, a burst within
// 1.5 s waits 500 ms after the last press), CH± from the playing channel through the list on screen (separators never
// tuned), one main lease per account, onRevoke → stop, alternate format swap once, stream-limit retry after 4 s, progress
// writes, layout reset on stop, track selection, canPlay verdict notification.
// Provider connections (ARVIO #849 / #866 / #867, DESIGN §2.4): the 'connections' block below covers close-before-open on
// rapid channel and version changes at limits 1 and 2, duplicate-account playlists and redirects (one identity), the
// account check (full account, no delay on zaps, bounded, cancellable, Play anyway), HLS at limit 1, live drops (bounded
// recovery that releases before it reacquires, offline wait, eviction check), refusals, and browsing that opens nothing.
// Round 2 ('zap bursts and released streams'): `panelModel` counts like the real panel (other viewers, release lag), so the
// tests check the panel's count at every open: a burst costs one open, released streams and other viewers count against
// the allowance (allowance 1 waits for the panel, X-A, version switch near full), Auto as ARVIO #866, Play anyway, the
// limit retry asking first (R4) and the 10 s no-check window (R3, X-C).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyTracks, makeError, type PlayerError, type PlayerEvents, type PlayerSource, type PlayerState } from '@tuo/player-core';
import {
  RowFlag, createAccountMeter, createConnectionGuard, createLessonStore, createMemoryKv, type PlayResolver, type RowView,
} from '@tuo/source-core';
import { xtreamResolver } from '@tuo/source-xtream/resolver';
// Tests are never bundled: the real M3U parser makes the template tables of two list versions.
// eslint-disable-next-line no-restricted-imports
import { m3uSource } from '@tuo/source-m3u';
import { m3uResolver } from '@tuo/source-m3u/resolver';
import { migrateUser } from '@tuo/catalog-store';
import { accountIdentity } from '@tuo/source-core';
import { createPlaybackController, effectiveLimit, type ControllerDeps, type PlayerLike } from '../player/controller';
import type { SectionView } from '../contracts';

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
  async stop(): Promise<void> { this.stops++; if (this.open && this.onClose) this.onClose(); this.open = false; this.state = Object.assign({}, this.state, { status: 'idle' }); this.emit('statusChange', { status: 'idle', previous: 'playing' }); }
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
    ...(o.settings ? { sourceSettings: () => o.settings } : o.settingsOf ? { sourceSettings: o.settingsOf } : {}),
    ...(o.languages ? { languages: () => o.languages! } : {}),
  });
  return { c, player, guard, meter, progress, marks, awake, activity, panel, history };
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-28T20:00:00Z')); });
afterEach(() => { vi.useRealTimers(); });

const rid = (s: PlayerSource) => s.url.replace(/^.*\/(\d+)\.\w+$/, '$1');
const play = async (c: ReturnType<typeof setup>['c'], i: number) => { await c.play({ ref: rowOf(i).ref, row: rowOf(i), idx: i }); await vi.advanceTimersByTimeAsync(0); };

describe('PlaybackController', () => {
  it('passes the source cfg (not the playCfg wrapper) to the real Xtream resolver', async () => {
    const { c, player } = setup({ maxConnections: 3 });
    await play(c, 5);
    expect(c.state().status).toBe('playing');
    expect(c.state().error).toBeNull();
    // Scheme, port and sub-path as typed; credentials path-encoded; m3u8 from the detection hint.
    expect(player.loads.map((s) => s.url)).toEqual(['https://h.example:8443/sub/live/u1/p%40ss%2F1/105.m3u8']);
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
    expect(player.loads.map((s) => s.url.split('.').pop())).toEqual(['m3u8', 'ts']);
    expect(c.state().status).toBe('playing');
    expect(c.state().error).toBeNull();
    expect(player.stops).toBe(1);                     // the failed attempt is stopped before the alternate opens
  });

  it('the format-swap lesson is stored only when the alternate played (§2.6)', async () => {
    const { c, player } = setup({ maxConnections: 3 });
    player.failNext = [makeError('UNSUPPORTED_CONTAINER'), makeError('UNSUPPORTED_CODEC')];
    await play(c, 6);                                 // m3u8 fails, ts fails too: no lesson
    await vi.advanceTimersByTimeAsync(0);
    expect(player.loads.map((s) => s.url.split('.').pop())).toEqual(['m3u8', 'ts']);
    expect(c.state().status).toBe('error');
    await vi.advanceTimersByTimeAsync(11_000);        // past the release window (released streams steer ts)
    await play(c, 6);                                 // next play starts from m3u8 again
    expect(player.loads[player.loads.length - 1]!.url.endsWith('/106.m3u8')).toBe(true);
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
  it('effective limit (ARVIO #866 as merged): Auto = 2 when the last answer showed 2+ free, else 1; 1/2/3 capped at the allowance; No limit', () => {
    expect(effectiveLimit(undefined, undefined)).toBe(1);
    expect(effectiveLimit('auto', 3)).toBe(1);        // the allowance alone says nothing about who is watching now
    expect(effectiveLimit('auto', 3, { active: 1, max: 3 })).toBe(2);
    expect(effectiveLimit('auto', 3, { active: 0, max: 3 })).toBe(2); // never more than 2 under Auto
    expect(effectiveLimit('auto', 3, { active: 2, max: 3 })).toBe(1);
    expect(effectiveLimit('auto', 1, { active: 0, max: 1 })).toBe(1);
    expect(effectiveLimit('auto', undefined, { active: 0, max: 5 })).toBe(1); // allowance unknown
    expect(effectiveLimit('auto', 0)).toBe(1);        // max_connections 0 / missing = unreliable
    expect(effectiveLimit('2', 3)).toBe(2);
    expect(effectiveLimit('3', 1)).toBe(1);
    expect(effectiveLimit('2', undefined)).toBe(2);
    expect(effectiveLimit('unlimited', 1)).toBe(Infinity);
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

  it('duplicate playlists and a redirected copy of one account share one identity: one stream, the strictest limit', async () => {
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
      sourceSettings: (src) => (src === 'src_b' ? { connectionLimit: '1' } : { connectionLimit: '3' }),
      lessons: createLessonStore(createMemoryKv()), marks: () => undefined, keepAwake: { on() {}, off() {} }, guard,
    });
    const rb = (i: number): RowView => ({ ref: { source: 'src_b', kind: 'live', rid: 200 + i }, name: `B${i}`, ext: 1 });
    // No panel to ask here and the strictest limit is 1: each play waits out the stream released before it (≤ 3 s).
    for (const r of [rowOf(1), rb(1), rowOf(2)]) { void c.play({ ref: r.ref, row: r }); await vi.advanceTimersByTimeAsync(3_000); }
    expect(player.atLoad.every((x) => x.leases === 1 && !x.stillOpen)).toBe(true);
    expect(guard.leases(id).length).toBe(1);
    // src_a allows 3, src_b chose 1 on the shared account: the strictest choice wins for both, so live picks ts (HLS outlives stop).
    expect(player.loads.map((s) => s.url.split('.').pop())).toEqual(['m3u8', 'ts', 'ts']);
  });

  it('HLS at limit 1: an m3u8 detection hint still plays ts (a panel keeps an HLS session for seconds after stop)', async () => {
    const { c, player } = setup({ maxConnections: 1 });
    await play(c, 2 + 1);
    expect(player.loads[0]!.url.endsWith('/103.ts')).toBe(true);
    const explicit = setup({ maxConnections: 1, settings: { formatPreference: 'm3u8' } });
    await play(explicit.c, 3);
    expect(explicit.player.loads[0]!.url.endsWith('/103.m3u8')).toBe(true); // the user's explicit choice wins
  });

  it('HLS at limit 3: streams the panel still counts after a zap push the next tunes to ts, never past the allowance', async () => {
    const { c, player, panel } = setup({ maxConnections: 3, settings: { connectionLimit: '3' } });
    for (const i of [1, 3, 4, 5, 6]) { await play(c, i); await vi.advanceTimersByTimeAsync(700); }
    // m3u8, m3u8 (1 released), then ts while 2 released streams may still be counted: ≤ 3 on the panel at any time.
    expect(player.loads.map((s) => s.url.split('.').pop())).toEqual(['m3u8', 'm3u8', 'ts', 'ts', 'ts']);
    // Every open asks the panel (F3: the other viewers are fresh exactly when an open may add a second connection).
    expect(panel.asks.length).toBe(5);
    await vi.advanceTimersByTimeAsync(11_000);
    await play(c, 7);                                   // the released streams dropped out: HLS again
    expect(player.loads[player.loads.length - 1]!.url.endsWith('/107.m3u8')).toBe(true);
  });

  describe('account check (active_cons), Xtream only', () => {
    it('full account on a cold tune: no stream opened, account-full error; Retry asks again; Play anyway skips the check', async () => {
      let answer = { active: 1, max: 1 };
      const asked: string[] = [];
      const { c, player, guard } = setup({ canAdmit: true, admit: async (s) => { asked.push(s); return answer; } });
      await play(c, 1);
      expect(player.loads.length).toBe(0);
      expect(guard.leases(ACC).length).toBe(0);
      expect(c.state()).toMatchObject({ status: 'error', error: { code: 'NETWORK_RATE_LIMITED', category: 'rate-limit', params: { reason: 'account-full', active: 1, max: 1 } } });
      await c.retry(); await vi.advanceTimersByTimeAsync(0);
      expect(asked.length).toBe(2);
      expect(player.loads.length).toBe(0);
      await c.retry({ force: true }); await vi.advanceTimersByTimeAsync(0);
      expect(asked.length).toBe(2);
      expect(player.loads.length).toBe(1);
      expect(c.state().status).toBe('playing');
      answer = { active: 0, max: 1 };
    });

    it('free account: every open asks the panel once (cold tune, zap, play inside the release window) and waits for nothing', async () => {
      const asked: number[] = [];
      const { c, player } = setup({ maxConnections: 3, canAdmit: true, admit: async () => { asked.push(Date.now()); return { active: 0, max: 3 }; } });
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(5_000);
      c.zap(1); await vi.advanceTimersByTimeAsync(0);
      await play(c, 6);
      expect(asked.length).toBe(3);                     // F3: one user_info per open, `others` fresh when it matters
      expect(player.loads.length).toBe(3);              // the panel says 0: no delay
      await c.stop();
      await vi.advanceTimersByTimeAsync(9_000);
      await play(c, 7);
      expect(asked.length).toBe(4);
      expect(player.loads.length).toBe(4);
    });

    it('X-C: another device takes the slot 20 s after Back → the next play asks, shows account full, opens nothing', async () => {
      const { c, player, panel } = setup({ maxConnections: 1 });
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(3_000);
      await c.stop();                                   // Back to the list
      await vi.advanceTimersByTimeAsync(20_000);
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

    it('No limit and M3U never ask the panel', async () => {
      const asked: string[] = [];
      const admit = async (s: string) => { asked.push(s); return { active: 9, max: 1 }; };
      const un = setup({ canAdmit: true, admit, settings: { connectionLimit: 'unlimited' } });
      await play(un.c, 1);
      expect(un.player.loads.length).toBe(1);
      const m = setup({ plugin: 'm3u', admit });
      const row: RowView = { ref: { source: 'src_a', kind: 'live', rid: 7 }, name: 'M', ext: 1, loc: { k: 'url', url: 'https://cdn.example/a/7.ts' } };
      await m.c.play({ ref: row.ref, row });
      expect(m.player.loads.length).toBe(1);
      expect(asked).toEqual([]);
    });
  });

  describe('zap bursts and released streams (A-real-after R1/R2, A-mock-after R1-R4)', () => {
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

    it('allowance 1: a zap opens only once the panel dropped the previous stream (it lags 1.5 s); the count never passes 1', async () => {
      const { c, player, panel } = setup({ maxConnections: 1 });
      panel.lag = 1500;
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(10_000);
      const asks0 = panel.asks.length;
      c.zap(1);
      await vi.advanceTimersByTimeAsync(0);
      expect(player.loads.length).toBe(1);              // the panel still counts the stream we just closed
      await vi.advanceTimersByTimeAsync(1_000);
      expect(player.loads.length).toBe(1);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(player.loads.length).toBe(2);              // asked again after 1 s, then 2 s: room
      expect(panel.asks.length - asks0).toBe(3);
      expect(panel.atOpen).toEqual([0, 0]);
      expect(c.state().status).toBe('playing');
    });

    it('X-A: allowance 3 with another viewer, zaps at 700 ms and 2 s while the panel lags 3 s: never past 3, no refusal', async () => {
      const { c, player, panel } = setup({ maxConnections: 3 });
      panel.others = 1;
      panel.lag = 3000;
      await play(c, 1);
      expect(c.state().status).toBe('playing');
      for (const gap of [700, 2000]) {
        for (let k = 0; k < 6; k++) { c.zap(k === 3 ? -1 : 1); await vi.advanceTimersByTimeAsync(gap); }
        await vi.advanceTimersByTimeAsync(12_000);
        expect(c.state().status).toBe('playing');
      }
      expect(panel.atOpen.every((n) => n + 1 <= panel.max)).toBe(true);
      expect(player.loads.length).toBeGreaterThan(3);
    });

    it('others from the last answer count: allowance 3, 2 other viewers → a zap waits for nothing once the panel dropped ours', async () => {
      const busy = setup({ maxConnections: 3 });
      busy.panel.others = 2;
      await play(busy.c, 1);
      const a0 = busy.panel.asks.length;
      await vi.advanceTimersByTimeAsync(5_000);
      busy.c.zap(1); await vi.advanceTimersByTimeAsync(0);
      expect(busy.panel.asks.length).toBe(a0 + 1);      // 3 − 2 others − 1 released = 0 slots: the panel decides
      expect(busy.player.loads.length).toBe(2);         // it already dropped ours (lag 0): room
      const free = setup({ maxConnections: 3 });
      await play(free.c, 1);
      const b0 = free.panel.asks.length;
      await vi.advanceTimersByTimeAsync(5_000);
      free.c.zap(1); await vi.advanceTimersByTimeAsync(0);
      expect(free.panel.asks.length).toBe(b0 + 1);      // F3: asked too, the answer says room, no delay
      expect(free.player.loads.length).toBe(2);
    });

    it('version switch near full (allowance 3, 2 others): v2 waits until the panel dropped v1, never 4 on the panel', async () => {
      const { c, player, panel } = setup({ maxConnections: 3 });
      panel.others = 2;
      panel.lag = 4000;
      const mv = (r: number): RowView => ({ ref: { source: 'src_a', kind: 'movie', rid: r }, name: 'M', ext: 3, containerExt: 3 });
      await c.play({ ref: mv(1).ref, row: mv(1) });
      await vi.advanceTimersByTimeAsync(3_000);
      void c.play({ ref: mv(2).ref, row: mv(2) });
      await vi.advanceTimersByTimeAsync(3_900);
      expect(player.loads.length).toBe(1);
      await vi.advanceTimersByTimeAsync(1_200);
      expect(player.loads.length).toBe(2);
      expect(panel.atOpen).toEqual([2, 2]);
    });

    it('the panel keeps counting a released stream past 20 s: "freeing" for 20 s, then account full, no stream request', async () => {
      const { c, player, panel } = setup({ maxConnections: 1 });
      panel.lag = 60_000;
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(5_000);
      void c.play({ ref: rowOf(4).ref, row: rowOf(4) });
      await vi.advanceTimersByTimeAsync(12_000);
      expect(c.state()).toMatchObject({ status: 'loading', waiting: 'previous-stream', error: null });
      await vi.advanceTimersByTimeAsync(9_000);
      expect(player.loads.length).toBe(1);
      expect(c.state().error?.params).toMatchObject({ reason: 'account-full' });
      expect(c.state().waiting).toBeUndefined();
      expect(panel.asks.length).toBeLessThanOrEqual(23); // bounded: about one per second for 20 s
    });

    it('N1: a plain M3U (no panel to ask) at limit 1 waits out the stream it released (3 s), no panel request', async () => {
      const { c, player, panel } = setup({ plugin: 'm3u' });
      panel.lag = 2_500;
      const r = (i: number): RowView => ({ ref: { source: 'src_a', kind: 'live', rid: i }, name: 'M', ext: 1, loc: { k: 'url', url: `https://cdn.example/a/${i}.ts` } });
      await c.play({ ref: r(1).ref, row: r(1) });
      await vi.advanceTimersByTimeAsync(5_000);
      void c.play({ ref: r(2).ref, row: r(2) });
      await vi.advanceTimersByTimeAsync(2_900);
      expect(player.loads.length).toBe(1);
      expect(c.state().waiting).toBe('previous-stream');
      await vi.advanceTimersByTimeAsync(200);
      expect(player.loads.length).toBe(2);
      expect(panel.mineAtOpen).toEqual([1, 1]);
      expect(panel.asks).toEqual([]);
      const un = setup({ plugin: 'm3u', settings: { connectionLimit: 'unlimited' } });
      for (const i of [1, 2, 3]) await un.c.play({ ref: r(i).ref, row: r(i) });
      expect(un.player.loads.length).toBe(3);         // No limit: no wait
    });

    it('N1: an M3U of Xtream entries asks the panel like an Xtream source: never past the allowance on zaps or Back → play', async () => {
      const tplCfg = { plugin: 'm3u', cfg: { url: 'https://m.example/list.m3u' }, account: ACC, canAdmit: true };
      const r = (i: number): RowView => ({ ref: { source: 'src_a', kind: 'live', rid: 100 + i }, name: `Ch ${i}`, ext: 1, loc: { k: 'url', url: `https://h.example/live/u1/p1/${100 + i}.ts` } });
      const { c, player, panel } = setup({ plugin: 'm3u', canAdmit: true, playCfg: async () => tplCfg, row: r });
      panel.lag = 1_500;
      await c.play({ ref: r(1).ref, row: r(1), idx: 1 });
      for (let k = 0; k < 6; k++) { c.zap(1); await vi.advanceTimersByTimeAsync(700); }
      await vi.advanceTimersByTimeAsync(5_000);
      await c.stop();
      void c.play({ ref: r(5).ref, row: r(5) });
      await vi.advanceTimersByTimeAsync(3_000);
      expect(c.state().status).toBe('playing');
      expect(panel.atOpen.every((n) => n + 1 <= panel.max)).toBe(true);
      expect(player.loads.length).toBeGreaterThanOrEqual(3);       // the zaps played (each after the panel dropped ours)
      expect(panel.mineAtOpen.every((n) => n === 1)).toBe(true);
      expect(panel.asks.length).toBeGreaterThanOrEqual(player.loads.length);
    });

    it('Auto follows the panel answer (ARVIO #866): 2+ free → 2 (HLS allowed), 1 free → 1 (ts)', async () => {
      const roomy = setup({ maxConnections: 3 });
      await play(roomy.c, 1);
      expect(roomy.player.loads[0]!.url.endsWith('.m3u8')).toBe(true);
      const tight = setup({ maxConnections: 3 });
      tight.panel.others = 2;
      await play(tight.c, 1);
      expect(tight.player.loads[0]!.url.endsWith('.ts')).toBe(true);
    });

    it('R2: Play anyway is one attempt with no automatic retry; a 458 ends it at once; Retry checks again', async () => {
      const { c, player, panel } = setup({ maxConnections: 1 });
      panel.others = 1;
      await play(c, 1);
      expect(player.loads.length).toBe(0);
      expect(c.state().error?.params).toMatchObject({ reason: 'account-full' });
      player.failNext = [makeError('NETWORK_HTTP_STATUS', { params: { httpStatus: 458 } })];
      await c.retry({ force: true }); await vi.advanceTimersByTimeAsync(0);
      expect(player.loads.length).toBe(1);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(player.loads.length).toBe(1);              // no chained 4 s limit retry
      expect(c.state().error?.params).toMatchObject({ reason: 'stream-limit' });
      const a0 = panel.asks.length;
      await vi.advanceTimersByTimeAsync(11_000);
      await c.retry(); await vi.advanceTimersByTimeAsync(0);
      expect(panel.asks.length).toBe(a0 + 1);           // a plain Retry asks the panel again
      expect(player.loads.length).toBe(1);
    });

    it('R2: a stream started with Play anyway that drops reconnects only through the checks', async () => {
      const { c, player, panel } = setup({ maxConnections: 1 });
      panel.others = 1;
      await play(c, 1);
      await c.retry({ force: true }); await vi.advanceTimersByTimeAsync(0);
      expect(c.state().status).toBe('playing');
      player.emit('error', drop('STALL_TIMEOUT'));
      await vi.advanceTimersByTimeAsync(15_000);
      expect(player.loads.length).toBe(1);              // the other viewer still holds the slot: no reconnect into it
      expect(c.state().error?.params).toMatchObject({ reason: 'account-full' });
    });

    it('R4: the limit retry asks the panel first; still full → account full with no second stream request', async () => {
      const { c, player, panel } = setup({ maxConnections: 1 });
      player.failNext = [makeError('NETWORK_HTTP_STATUS', { params: { httpStatus: 458 } })];
      player.beforeOpen = () => { panel.others = 1; };  // another device took the slot just as we opened
      await play(c, 1);
      expect(player.loads.length).toBe(1);
      await vi.advanceTimersByTimeAsync(4_100);
      expect(player.loads.length).toBe(1);
      expect(c.state().error?.params).toMatchObject({ reason: 'account-full', active: 1, max: 1 });
    });
  });

  describe('round 3: the device limit on the panel, a lag past 10 s, stale others (A-mock-round2 N1/N2, A-real-round2 F1-F3)', () => {
    const zaps = async (c: ReturnType<typeof setup>['c'], n: number, gap: number) => {
      for (let k = 0; k < n; k++) { c.zap(k === 3 ? -1 : 1); await vi.advanceTimersByTimeAsync(gap); }
    };

    it('N2 / X-I: max 1, nobody else, the panel lags 12 s: one CH+ shows "freeing", then plays; never account full', async () => {
      const { c, player, panel } = setup({ maxConnections: 1 });
      panel.lag = 12_000;
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(10_000);
      c.zap(1); await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(10_500);
      expect(c.state()).toMatchObject({ status: 'loading', waiting: 'previous-stream', error: null }); // past the old 10 s cut-off
      expect(player.loads.length).toBe(1);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(player.loads.length).toBe(2);
      expect(c.state()).toMatchObject({ status: 'playing', error: null });
      expect(c.state().waiting).toBeUndefined();
      expect(panel.atOpen).toEqual([0, 0]);
    });

    it('N2 / X-J: max 3, one other viewer, lag 12 s, zaps at 700 ms and 2 s: never past 3, ends playing, no false account full', async () => {
      const { c, player, panel } = setup({ maxConnections: 3 });
      panel.others = 1;
      panel.lag = 12_000;
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(3_000);
      for (const gap of [2000, 700]) {
        await zaps(c, 6, gap);
        await vi.advanceTimersByTimeAsync(25_000);
        expect(c.state()).toMatchObject({ status: 'playing', error: null });
      }
      expect(panel.atOpen.every((n) => n + 1 <= panel.max)).toBe(true);
      expect(panel.mineAtOpen.every((n) => n <= 2)).toBe(true); // Auto = 2 (2 free at the cold tune)
      expect(player.loads.length).toBeGreaterThanOrEqual(3);
    });

    it('F1: max 3, lag 8 s, Auto = 2: zaps 2 s apart keep this device at 2 on the panel (was 3); limit 1 keeps it at 1', async () => {
      for (const [settings, cap] of [[undefined, 2], [{ connectionLimit: '1' }, 1]] as const) {
        const { c, panel } = setup({ maxConnections: 3, ...(settings ? { settings } : {}) });
        panel.lag = 8_000;
        await play(c, 1);
        await vi.advanceTimersByTimeAsync(10_000);
        for (let k = 0; k < 3; k++) { c.zap(1); await vi.advanceTimersByTimeAsync(2_500); }
        await vi.advanceTimersByTimeAsync(12_000);
        expect(c.state().status).toBe('playing');
        expect(Math.max(...panel.mineAtOpen)).toBe(cap);
        expect(panel.atOpen.every((n) => n + 1 <= panel.max)).toBe(true);
      }
    });

    it('F2: a 6 x 150 ms burst 12 s after the last open: this device never passes its limit on the panel', async () => {
      const { c, panel } = setup({ maxConnections: 3 });
      panel.lag = 8_000;
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(10_000);
      for (let k = 0; k < 3; k++) { c.zap(1); await vi.advanceTimersByTimeAsync(300); }
      await vi.advanceTimersByTimeAsync(12_000);
      for (let k = 0; k < 6; k++) { c.zap(1); await vi.advanceTimersByTimeAsync(150); }
      await vi.advanceTimersByTimeAsync(15_000);
      expect(c.state().status).toBe('playing');
      expect(Math.max(...panel.mineAtOpen)).toBeLessThanOrEqual(2);
    });

    it('F3: two viewers join while this device plays (others 0 at the cold tune): the next zap asks and waits, never 4 on max 3', async () => {
      const { c, player, panel } = setup({ maxConnections: 3 });
      panel.lag = 3_000;
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(5_000);
      panel.others = 2;                                  // they start watching; this device has not asked since
      const a0 = panel.asks.length;
      c.zap(1); await vi.advanceTimersByTimeAsync(0);
      expect(panel.asks.length).toBe(a0 + 1);
      expect(player.loads.length).toBe(1);              // 2 others + our released stream = 3/3: wait, not evict
      await vi.advanceTimersByTimeAsync(4_000);
      expect(player.loads.length).toBe(2);
      expect(c.state()).toMatchObject({ status: 'playing', error: null });
      expect(panel.atOpen.every((n) => n + 1 <= panel.max)).toBe(true);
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
      const { c, player } = setup({ maxConnections: 3, settings: { connectionLimit: '3' } });
      await play(c, 1);
      player.emit('error', drop('MANIFEST_PARSE'));
      await vi.advanceTimersByTimeAsync(2_001);
      expect(player.loads.map((s) => s.url.split('.').pop())).toEqual(['m3u8', 'm3u8']);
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
const wait = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); });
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
      const { c, player, guard } = setup({ maxConnections: 3, settings: { connectionLimit: 'unlimited' }, writeProgress: () => wait(300) });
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

    /** As the real player: the first stop() waits for the engine's destroy, a second one returns at once. */
    const slowFirstStop = (player: FakePlayer, ms: number) => {
      const stop = player.stop.bind(player);
      let n = 0;
      player.stop = async () => { const first = n++ === 0; await stop(); if (first) await wait(ms); };
    };

    it('a slow stop and a newer play: that play keeps its status, layout and lease', async () => {
      const { c, player, guard } = setup({ maxConnections: 3, settings: { connectionLimit: 'unlimited' } });
      await play(c, 1);
      c.layout('full');
      slowFirstStop(player, 50);
      void c.stop();
      await vi.advanceTimersByTimeAsync(1);
      void c.play({ ref: rowOf(5).ref, row: rowOf(5) });
      c.layout('full');
      await vi.advanceTimersByTimeAsync(5_000);
      expect(c.state()).toMatchObject({ status: 'playing', layout: 'full', ref: rowOf(5).ref });
      expect(player.loads.map(rid)).toEqual(['101', '105']);
      expect(player.open).toBe(true);
      expect(guard.inUse).toBe(1);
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
      slowFirstStop(player, 50);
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
    const slowStop = (player: FakePlayer, ms: number) => {
      const stop = player.stop.bind(player);
      player.stop = async () => { await stop(); await wait(ms); };
    };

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

  describe('a reconnect after an eviction goes through the open gate (C2)', () => {
    it('limit 1, max 3, lag 8 s: it waits until the panel dropped our stream; this device stays at 1', async () => {
      const { c, player, panel } = setup({ maxConnections: 3, settings: { connectionLimit: '1' } });
      panel.lag = 8_000;
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(15_000);
      player.emit('error', drop());
      await vi.advanceTimersByTimeAsync(20_000);
      expect(panel.mineAtOpen).toEqual([1, 1]);
      expect(panel.atOpen.every((n) => n + 1 <= panel.max)).toBe(true);
      expect(c.state()).toMatchObject({ status: 'playing', error: null });
    });

    it('an answer without max_connections cannot skip the checks: the local 10 s rule decides', async () => {
      const { c, player } = setup({ maxConnections: 1, admit: async () => ({ active: 1 }) });
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(15_000);
      const t0 = Date.now();
      const opens: number[] = [];
      player.beforeOpen = () => { opens.push(Date.now() - t0); };
      player.emit('error', drop());
      await vi.advanceTimersByTimeAsync(20_000);
      expect(opens).toEqual([10_000]);
      expect(c.state().status).toBe('playing');
    });

    it('with local room the eviction check is the only question', async () => {
      const { c, player, panel } = setup({ maxConnections: 3 });  // Auto = 2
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
      await c.setHidden(false);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(panel.asks.length).toBe(1);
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
      const stop = player.stop.bind(player);
      player.stop = async () => { await stop(); await wait(80); };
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
      const stop = player.stop.bind(player);
      player.stop = async () => { await stop(); await wait(80); };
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
      const { c, player } = setup({ plugin: 'm3u', settings: { connectionLimit: 'unlimited' }, ...src.opts });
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
      const stop = player.stop.bind(player);
      player.stop = async () => { await stop(); await wait(50); };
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
  /** Every limit answer as the engines report it, and whether its stream may still be counted by the panel. */
  const refusals: [number, PlayerError, boolean][] = [
    [403, http(403, 'NETWORK_FORBIDDEN'), true], [429, http(429, 'NETWORK_RATE_LIMITED'), true], [458, http(458), false], [509, http(509), false],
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

    it('a revoke with a slow stop: the stream counts as released from the moment it is closed', async () => {
      const { c, player, guard } = setup({ maxConnections: 1, canAdmit: false });
      await play(c, 1);
      const stop = player.stop.bind(player);
      let ms = 500;
      player.stop = async () => { await wait(ms); ms = 0; await stop(); };
      void guard.acquire(ACC, 'main').then((l) => l.release());
      await vi.advanceTimersByTimeAsync(500);
      expect(player.open).toBe(false);
      void c.play(req(3));
      await vi.advanceTimersByTimeAsync(2_999);
      expect([player.loads.length, c.state().waiting]).toEqual([1, 'previous-stream']);
      await vi.advanceTimersByTimeAsync(1);
      expect(player.loads.map(rid)).toEqual(['101', '103']);
    });
  });

  describe('limit answers: 403, 429, 458, 509', () => {
    it.each(refusals)('%d at startup: one retry after 4 s that asks first, then stream-limit', async (_s, e) => {
      const { c, player, panel, guard } = setup({ maxConnections: 1 });
      player.failNext = [e, e];
      await play(c, 1);
      expect(c.state()).toMatchObject({ status: 'error', error: { code: e.code } });
      expect(c.state().error?.params).not.toMatchObject({ reason: 'stream-limit' });
      expect([player.loads.length, panel.asks.length, guard.inUse]).toEqual([1, 1, 0]);
      await vi.advanceTimersByTimeAsync(3_999);
      expect(player.loads.length).toBe(1);
      await vi.advanceTimersByTimeAsync(60_000);
      expect([player.loads.length, panel.asks.length, guard.inUse]).toEqual([2, 2, 0]);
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

    // Limit 1 and no panel to ask: the next open waits 3 s for a refused stream that may be counted, else not at all.
    it.each(refusals)('%d: at startup and on a reconnect, the next open counts it as released: %3$s', async (_s, e, counted) => {
      const opened = async (x: ReturnType<typeof setup>): Promise<number> => {
        const n = x.player.loads.length, t = Date.now();
        void x.c.play(req(5));
        for (let k = 0; k < 4 && x.player.loads.length === n; k++) await vi.advanceTimersByTimeAsync(k ? 1_000 : 0);
        return Date.now() - t;
      };
      const first = setup({ maxConnections: 1, canAdmit: false });
      first.player.failNext = [e, e];
      await play(first.c, 1);
      await vi.advanceTimersByTimeAsync(4_000);
      expect(first.player.loads.length).toBe(2);
      expect(await opened(first)).toBe(counted ? 3_000 : 0);
      const later = setup({ maxConnections: 1, canAdmit: false });
      await play(later.c, 1);
      later.player.failNext = [e];
      later.player.emit('error', drop('STALL_TIMEOUT'));
      await vi.advanceTimersByTimeAsync(3_000);
      expect([later.player.loads.length, later.c.state().status]).toEqual([2, 'error']);
      expect(await opened(later)).toBe(counted ? 3_000 : 0);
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
      player.failNext = [e];
      await c.retry({ force: true });
      await vi.advanceTimersByTimeAsync(60_000);
      expect([player.loads.length, panel.asks.length]).toEqual([1, 1]);
      expect(c.state()).toMatchObject({ status: 'error', error: { params: { reason: 'stream-limit' } } });
    });
  });

  describe('which attempt follows which error', () => {
    it.each([[0, 2], [1, 1]])('Play anyway, then an unsupported format, %d other viewers: the alternate format asks the panel (%d loads)', async (others, loads) => {
      const { c, player, panel } = setup({ maxConnections: 1 });
      panel.others = 1;
      await play(c, 1);
      panel.others = others;
      player.failNext = [makeError('UNSUPPORTED_CONTAINER')];
      await c.retry({ force: true });
      await vi.advanceTimersByTimeAsync(30_000);
      expect([player.loads.length, panel.asks.length]).toEqual([loads, 2]);
      if (others) expect(c.state().error?.params).toMatchObject({ reason: 'account-full' });
      else expect(c.state()).toMatchObject({ status: 'playing', error: null });
    });

    it('an alternate format that meets a 458: one retry after 4 s, in the normal format', async () => {
      const { c, player } = setup({ maxConnections: 3, settings: { connectionLimit: '3' } });
      player.failNext = [makeError('UNSUPPORTED_CONTAINER'), http(458)];
      await play(c, 1);
      expect(fmts(player)).toEqual(['m3u8', 'ts']);
      await vi.advanceTimersByTimeAsync(3_999);
      expect(player.loads.length).toBe(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(fmts(player)).toEqual(['m3u8', 'ts', 'm3u8']);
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
    const points = ['playCfg', 'resolver import', 'player.stop', 'admit', 'guard.acquire', 'resolve', 'createPlayer'] as const;
    const newer: [string, (c: C, next: () => Promise<void>) => Promise<void>, boolean][] = [
      ['a play', (_c, next) => next(), true], ['stop', (c) => c.stop(), false], ['hide', (c) => c.setHidden(true), false],
    ];
    it.each(points.flatMap((p) => newer.map(([n, act, opens]) => [p, n, act, opens] as const)))('paused in %s, then %s', async (point, _n, act, opens) => {
      let open!: () => void;
      const gate = new Promise<void>((r) => { open = r; });
      let at: string | undefined;
      /** Holds the first call of `point` once armed. */
      const hold = async (p: string): Promise<void> => { if (at !== p) return; at = undefined; await gate; };
      const resolver = Object.assign({}, xtreamResolver, {
        resolve: async (q: never, x: never) => { const r = (xtreamResolver as unknown as PlayResolver).resolve(q, x); await hold('resolve'); return r; },
      }) as unknown as PlayResolver;
      const { c, player, guard, panel } = setup({
        maxConnections: 3, settings: { connectionLimit: '3' },
        // Two sources on two accounts, so a playCfg that hangs belongs to the old play only.
        playCfg: async (src) => { await hold('playCfg'); return { ...xtreamPlayCfg(3), account: `acc_${src}`, canAdmit: true }; },
        resolvers: { xtream: async () => { await hold('resolver import'); return resolver; } },
        admit: async () => { const a = await panel.admit(); await hold('admit'); return a; },
        createPlayer: async (p) => { await hold('createPlayer'); return p; },
      });
      const stop = player.stop.bind(player);
      player.stop = async () => { await stop(); await hold('player.stop'); };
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
      const done = point === 'createPlayer' && opens ? 0 : 1; // the newer play needs the player too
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
      expect(guard.inUse).toBe(opens ? 1 : 0);
      expect(c.state()).toMatchObject(opens ? { status: 'playing', ref: rowOf(5).ref, error: null } : { status: 'idle', error: null });
      expect(c.state().waiting).toBeUndefined();
      // A replaced start that has not asked for a lease yet never does: its acquire could revoke the newer one.
      const asked = points.indexOf(point) >= points.indexOf('guard.acquire') ? 1 : 0;
      expect(acquires).toBe(first + asked + (opens ? 1 : 0));
      await c.stop();
      expect([player.open, guard.inUse]).toEqual([false, 0]);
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

    it('a stop while the gate asks, or waits, leaves no timer and no change of its own', async () => {
      for (const admit of [() => new Promise<undefined>(() => { /* never */ }), noAnswer]) {
        let up = true;
        const { c, player } = setup({ maxConnections: 1, admit: () => (up ? Promise.resolve({ active: 0, max: 1 }) : admit()) });
        await play(c, 1);
        up = false;
        void c.play(req(3));
        await vi.advanceTimersByTimeAsync(10);
        const before = c.state().waiting;
        expect(before).toBe(admit === noAnswer ? 'previous-stream' : undefined);
        const stop = player.stop.bind(player);
        player.stop = async () => { await stop(); await wait(50); };
        const seen: unknown[] = [];
        c.on((s) => { seen.push([s.status, s.waiting]); });
        void c.stop();
        await vi.advanceTimersByTimeAsync(49);
        expect(seen).toEqual([['loading', before]]);    // the ref and the layout, at once
        expect(vi.getTimerCount()).toBe(1);             // the slow stop itself
        await vi.advanceTimersByTimeAsync(1);
        expect(seen).toEqual([['loading', before], ['idle', undefined]]);
        expect(vi.getTimerCount()).toBe(0);
      }
    });

    it('a revoke of the lease of an older stream, still closing, does not stop the newer play', async () => {
      const { c, player, guard } = setup({ maxConnections: 3, settings: { connectionLimit: '3' } });
      const revoke: (() => void)[] = [];
      const acquire = guard.acquire.bind(guard);
      guard.acquire = async (a, p) => { const l = await acquire(a, p); return { release: () => l.release(), onRevoke: (cb) => { revoke.push(() => { cb(); l.release(); }); } }; };
      await play(c, 1);
      const stop = player.stop.bind(player);
      player.stop = async () => { await stop(); await wait(100); };
      void c.play(req(3));
      await vi.advanceTimersByTimeAsync(10);
      revoke[0]!();
      await vi.advanceTimersByTimeAsync(5_000);
      expect([player.loads.map(rid), c.state().status, guard.inUse]).toEqual([['101', '103'], 'playing', 1]);
    });

    // As an engine whose second stop() returns before the first one ends.
    it.each([[100, 50], [50, 100]])('stop (%d ms), play B, stop (%d ms): the lease of B and the idle status wait for the stop of B', async (a, b) => {
      const { c, player, guard, activity } = setup({ maxConnections: 3 });
      await play(c, 1);
      const stop = player.stop.bind(player);
      const ms = [a, 0, b];
      player.stop = async () => { const w = ms.shift() ?? 0; await stop(); if (w) await wait(w); };
      void c.stop();
      await vi.advanceTimersByTimeAsync(10);
      void c.play(req(5));
      await vi.advanceTimersByTimeAsync(10);
      expect(player.loads.map(rid)).toEqual(['101', '105']);
      void c.stop();                                    // 20 ms after the first one
      const end = 20 + b;
      for (let t = 20; t < end; t += 5) {
        expect([t, guard.inUse, c.state().status, activity]).toEqual([t, 1, 'playing', [true]]);
        await vi.advanceTimersByTimeAsync(5);
      }
      expect([guard.inUse, c.state().status, activity]).toEqual([0, 'idle', [true, false]]);
      await vi.advanceTimersByTimeAsync(1_000);
      expect([guard.inUse, c.state().status, c.state().layout, player.loads.length]).toEqual([0, 'idle', 'hidden', 2]);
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

    it.each([2, undefined])('two accounts with the own guard, limit %s or none: the newest play wins, stop closes it, the next play works', async (limit) => {
      for (const delays of [[0, 0, 0], [30, 0, 10], [0, 30, 0], [5, 5, 5]]) {
        let n = 0;
        const { c, player } = setup({
          maxConnections: 5, ownGuard: true, settings: { connectionLimit: limit ? String(limit) : 'unlimited' },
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
    // r streams released just now, an earlier answer with `prev` other viewers (or none), then a panel count of `active`.
    const table = [['1', 1], ['1', 3], ['2', 3], ['3', 3], ['3', 5]] as const;
    it.each(table)('device limit %s, allowance %d: opens, waits or is full as the counts say, with one question', async (connectionLimit, max) => {
      for (let active = 0; active <= 5; active++) for (let r = 0; r <= 5; r++) for (const prev of [undefined, 0, 1, 2, 3, 4, 5]) {
        let answer: { active: number; max: number } | undefined;
        const { c, player, panel } = setup({ maxConnections: max, settings: { connectionLimit }, admit: async () => { panel.asks.push(0); return answer; } });
        if (prev !== undefined) { answer = { active: prev, max: r ? 9 : prev || 1 }; if (!prev && !r) continue; } // a first play that opens releases one
        if (r || prev !== undefined) {
          await play(c, 1);                             // opens (r > 0) or is full (r = 0)
          expect(player.loads.length).toBe(r ? 1 : 0);
          for (let k = 1; k < r; k++) { await c.retry({ force: true }); await vi.advanceTimersByTimeAsync(0); }
        }
        answer = { active, max };
        const before = { loads: player.loads.length, asks: panel.asks.length };
        void c.play(req(5));
        await vi.advanceTimersByTimeAsync(0);
        const limit = Math.min(Number(connectionLimit), max);
        const others = Math.min(active, Math.max(active - r, prev ?? 0));
        const ours = active - others;
        const want = active + 1 <= max && ours + 1 <= limit ? 'open' : ours < 1 ? 'full' : 'wait';
        const st = c.state();
        const got = player.loads.length > before.loads ? 'open' : st.error?.params?.reason === 'account-full' ? 'full' : st.waiting === 'previous-stream' ? 'wait' : 'none';
        const at = { active, r, prev };
        expect({ ...at, got, asks: panel.asks.length - before.asks }).toEqual({ ...at, got: want, asks: 1 });
        if (got === 'full') expect(st.error?.params).toMatchObject({ active, max });
        if (got === 'open') expect({ ...at, fmt: fmts(player).pop() }).toEqual({ ...at, fmt: Math.min(limit, max - others) - r <= 1 ? 'ts' : 'm3u8' });
        await c.stop();
      }
    });

    const answers: [string, () => Promise<{ active?: number; max?: number } | undefined>, number, number][] = [
      ['none', noAnswer, 10_000, 2],
      ['only active', async () => ({ active: 0 }), 10_000, 2],
      ['only max', async () => ({ max: 3 }), 10_000, 2],
      ['max 0', async () => ({ active: 0, max: 0 }), 10_000, 2],
      ['a failure', async () => { throw new Error('rpc'); }, 10_000, 2],
      ['a throw', () => { throw new Error('rpc'); }, 10_000, 2],
      ['a hanging request', () => new Promise(() => { /* never */ }), 12_500, 2],
    ];
    it.each(answers)('without a complete answer (%s) the local 10 s rule decides', async (_n, admit, opensAt, asks) => {
      let n = 0;
      let down = false;
      const { c, player } = setup({ maxConnections: 1, admit: async () => { n++; return down ? admit() : { active: 0, max: 1 }; } });
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(15_000);
      down = true;
      const t0 = Date.now(), n0 = n;
      const opens: number[] = [];
      player.beforeOpen = () => { opens.push(Date.now() - t0); };
      void c.play(req(3));
      await vi.advanceTimersByTimeAsync(9_999);
      expect(opens).toEqual([]);
      expect(c.state()).toMatchObject({ status: 'loading', waiting: 'previous-stream', error: null });
      await vi.advanceTimersByTimeAsync(10_000);
      expect([opens, n - n0]).toEqual([[opensAt], asks]);
      expect(c.state().waiting).toBeUndefined();
    });

    it.each([
      ['no panel to ask: 3 s', { canAdmit: false }, 3_000],
      ['a panel that does not answer: 10 s', { admit: noAnswer }, 10_000],
    ] as const)('%s after the release, to the millisecond', async (_n, o, ms) => {
      const { c, player } = setup({ maxConnections: 1, ...o });
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(5_000);
      void c.play(req(3));
      await vi.advanceTimersByTimeAsync(ms - 1);
      expect([player.loads.length, c.state().waiting]).toEqual([1, 'previous-stream']);
      await vi.advanceTimersByTimeAsync(1);
      expect([player.loads.length, c.state().waiting]).toEqual([2, undefined]);
    });

    it('a count that may be ours is polled every second until 20 s after the release, then the account is full', async () => {
      const { c, player, panel } = setup({ maxConnections: 1 });
      panel.lag = 60_000;
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(5_000);
      const t0 = Date.now(), a0 = panel.asks.length;
      void c.play(req(3));
      await vi.advanceTimersByTimeAsync(19_999);
      expect([c.state().status, c.state().waiting]).toEqual(['loading', 'previous-stream']);
      await vi.advanceTimersByTimeAsync(1);
      expect(c.state()).toMatchObject({ status: 'error', error: { params: { reason: 'account-full', active: 1, max: 1 } } });
      expect(c.state().waiting).toBeUndefined();
      expect(panel.asks.slice(a0).map((t) => t - t0)).toEqual(Array.from({ length: 21 }, (_, k) => k * 1000));
      expect(player.loads.length).toBe(1);
    });

    it('other viewers who join or leave during the wait are followed', async () => {
      const { c, player, panel } = setup({ maxConnections: 3, settings: { connectionLimit: '3' } });
      panel.others = 2;
      panel.lag = 8_000;
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(5_000);
      void c.play(req(3));                              // 2 + ours = 3 of 3
      await vi.advanceTimersByTimeAsync(1_500);
      expect([player.loads.length, c.state().waiting]).toEqual([1, 'previous-stream']);
      panel.others = 1;
      await vi.advanceTimersByTimeAsync(500);
      expect([player.loads.length, c.state().waiting]).toEqual([2, undefined]);
      await vi.advanceTimersByTimeAsync(20_000);
      panel.others = 3;
      panel.lag = 0;
      void c.play(req(4));
      await vi.advanceTimersByTimeAsync(30_000);
      expect(player.loads.length).toBe(2);
      expect(c.state().error?.params).toMatchObject({ reason: 'account-full', active: 3, max: 3 });
    });

    it.each([['1', 1], ['2', 0]])('a recovery (no eviction check) at device limit %s asks %d times: only without local room', async (connectionLimit, asks) => {
      const { c, player, panel } = setup({ maxConnections: 3, settings: { connectionLimit } });
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(15_000);
      const a0 = panel.asks.length;
      player.emit('error', drop('STALL_TIMEOUT'));
      await vi.advanceTimersByTimeAsync(2_000);
      expect([player.loads.length, panel.asks.length - a0, c.state().status]).toEqual([2, asks, 'playing']);
    });

    it('an answer that is 60 s old no longer lets Auto use 2, but its other viewers still count', async () => {
      for (const [ms, fmt] of [[59_999, 'm3u8'], [60_000, 'ts']] as const) {
        let up = true;
        const { c, player } = setup({ maxConnections: 3, admit: async () => (up ? { active: 0, max: 3 } : undefined) });
        await play(c, 1);
        up = false;
        await c.stop();
        await vi.advanceTimersByTimeAsync(ms);
        await play(c, 3);
        expect(fmts(player)).toEqual(['m3u8', fmt]);
      }
      for (const [active, fmt] of [[0, 'm3u8'], [2, 'ts']] as const) {
        let up = true;
        const { c, player } = setup({ maxConnections: 3, settings: { connectionLimit: '3' }, admit: async () => (up ? { active, max: 3 } : undefined) });
        await play(c, 1);
        up = false;
        await c.stop();
        await vi.advanceTimersByTimeAsync(61_000);
        await play(c, 3);
        expect(fmts(player).pop()).toBe(fmt);
      }
    });

    it('two sources on one account share its answer, its released streams and its strictest limit', async () => {
      const b = (i: number) => { const row: RowView = { ref: { source: 'src_b', kind: 'live', rid: 200 + i }, name: 'B', ext: 1 }; return { ref: row.ref, row }; };
      for (const [active, opensAt] of [[0, 0], [2, 10_000]] as const) { // 3 allowed − others − 1 released
        let up = true;
        const { c, player } = setup({ maxConnections: 3, settings: { connectionLimit: '3' }, admit: async () => (up ? { active, max: 3 } : undefined) });
        await play(c, 1);
        up = false;
        const t0 = Date.now();
        player.beforeOpen = () => { expect(Date.now() - t0).toBe(opensAt); };
        void c.play(b(1));
        await vi.advanceTimersByTimeAsync(10_000);
        expect(player.loads.map(rid)).toEqual(['101', '201']);
      }
      const { c, player } = setup({ maxConnections: 3, settingsOf: (s) => ({ connectionLimit: s === 'src_b' ? '1' : '3' }) });
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(20_000);
      await c.play(b(1));
      await vi.advanceTimersByTimeAsync(20_000);
      await play(c, 3);
      expect(fmts(player)).toEqual(['m3u8', 'ts', 'ts']);
    });

    it('a replaced wait does not clear the "freeing" message of the newer play', async () => {
      const { c, player, panel } = setup({ maxConnections: 1 });
      panel.lag = 8_000;
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(5_000);
      void c.play(req(3));
      await vi.advanceTimersByTimeAsync(500);
      expect(c.state().waiting).toBe('previous-stream');
      void c.play(req(4));
      expect(c.state().waiting).toBeUndefined();        // its own gate has not asked yet
      await vi.advanceTimersByTimeAsync(1);
      expect(c.state().waiting).toBe('previous-stream');
      await vi.advanceTimersByTimeAsync(5_000);
      expect(c.state().waiting).toBe('previous-stream');
      await vi.advanceTimersByTimeAsync(5_000);
      expect([player.loads.map(rid), c.state().waiting]).toEqual([['101', '104'], undefined]);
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

  it.each<[string, Record<string, unknown> | undefined, number]>([
    ['Auto: no wait', undefined, 0], ['a limit of 1 set by the user still waits for the released stream', { connectionLimit: 1 }, 2000],
  ])('a source without a provider limit closes before it opens, one stream at a time (%s)', async (_n, settings, atLeast) => {
    const asked = vi.fn(async () => ({ active: 9, max: 1 }));
    const { c, player } = setup({
      admit: asked, ...(settings ? { settings } : {}), playCfg: async () => ({ ...xtreamPlayCfg(1), maxConnections: undefined, unlimited: true } as never),
    });
    await c.play({ ref: movie(1).ref, row: movie(1) });
    await vi.advanceTimersByTimeAsync(100);
    const t0 = Date.now();
    let at = 0;
    player.beforeOpen = () => { at = Date.now(); };
    const second = c.play({ ref: movie(2).ref, row: movie(2) });
    await vi.advanceTimersByTimeAsync(20_000);
    await second;
    expect(player.loads).toHaveLength(2);
    expect(player.atLoad.every((x) => x.streams <= 1 && x.leases <= 1 && !x.stillOpen)).toBe(true);
    const waited = at - t0;
    expect(atLeast ? waited >= atLeast : waited < 100).toBe(true);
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
      ['an account that was full', async (x) => { x.panel.others = 3; await play(x.c, 1); x.panel.others = 0; }, 0],
      ['after Play anyway failed', async (x) => {
        x.panel.others = 3;
        await play(x.c, 1);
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
      for (const at of ['admit', 'load'] as const) {
        let asks = 0;
        const x = setup({ maxConnections: 3, admit: async () => { if (at === 'admit' && asks++) await wait(500); return { active: 0, max: 3 }; } });
        x.player.failNext = [unsupported()];
        if (at === 'load') {
          const load = x.player.load.bind(x.player);
          x.player.load = async (src, o) => {
            if (x.player.loads.length) { x.player.loads.push(src); x.player.open = true; await new Promise(() => undefined); }
            await load(src, o);
          };
        }
        void play(x.c, 1);
        await vi.advanceTimersByTimeAsync(100);
        const loads = x.player.loads.length;
        expect([loads, x.c.state().status]).toEqual([at === 'load' ? 2 : 1, 'error']);
        await x.c.setHidden(true);
        expect([x.player.open, x.guard.inUse]).toEqual([false, 0]);
        await vi.advanceTimersByTimeAsync(10_000);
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
      await x.c.setHidden(true);
      await act(x.c);
      await vi.advanceTimersByTimeAsync(5_000);
      expect([x.player.loads, x.panel.asks.length]).toEqual([[], 1]);
      if (!name.startsWith('Play anyway')) x.panel.others = 0;
      await x.c.setHidden(false);
      await vi.advanceTimersByTimeAsync(5_000);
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
    // Back on the IPTV account: its checks are the usual ones.
    await play(c, 2);
    expect(panel.asks.length).toBeGreaterThan(0);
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
    await open(x.c, url);
    expect(x.asked).toEqual(['src_a']);
    expect([x.panel.asks.length, x.player.loads.length]).toEqual([1, 0]);
    expect(x.c.state().error?.params).toMatchObject({ reason: 'account-full', active: 1, max: 1 });
    expect(x.guard.inUse).toBe(0);
    await x.c.retry(); await vi.advanceTimersByTimeAsync(0);
    expect([x.panel.asks.length, x.player.loads.length]).toEqual([2, 0]);
    await x.c.retry({ force: true }); await vi.advanceTimersByTimeAsync(0);
    expect([x.panel.asks.length, x.player.loads.map((s) => s.url)]).toEqual([2, [url]]);
    expect(x.guard.leases(ID)).toHaveLength(1);
  });

  it('the matching source is the one asked, and its released stream counts', async () => {
    const admitted: string[] = [];
    const x = ours({ admit: async (s) => { admitted.push(s); return x.panel.admit(); } });
    x.panel.lag = 5_000;
    await play(x.c, 1);
    admitted.length = 0;
    void x.c.play(target(OURS));
    await vi.advanceTimersByTimeAsync(0);
    expect(x.c.state().waiting).toBe('previous-stream');
    expect(x.player.loads).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(x.player.loads).toHaveLength(2);
    expect(new Set(admitted)).toEqual(new Set(['src_a']));
    expect(x.panel.atOpen.every((n) => n < x.panel.max)).toBe(true);
    expect(x.player.atLoad[1]).toMatchObject({ leases: 1, stillOpen: false });
  });

  it('duplicate sources: the strictest device limit, playCfg of one only, the one whose own account it is first', async () => {
    const x = ours({
      max: 3, ids: [{ source: 'src_m', ids: ['xtream:h2:1', ID] }, { source: 'src_a', ids: [ID] }, { source: 'src_b', ids: [ID] }],
      settingsOf: (s: string) => ({ connectionLimit: s === 'src_b' ? '1' : '3' }),
    });
    x.panel.lag = 4_000;
    await open(x.c, OURS);
    expect(x.asked).toEqual(['src_a']);
    void x.c.play(target(`${OURS}?again`));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(x.player.loads).toHaveLength(1);              // the panel has room (3), the device limit of src_b has not
    await vi.advanceTimersByTimeAsync(5_000);
    expect(x.player.loads).toHaveLength(2);
    expect(Math.max(...x.panel.mineAtOpen)).toBe(1);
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
    const leave = new AbortController();
    const p = x.c.play(target(OURS), leave.signal);
    await vi.advanceTimersByTimeAsync(0);
    leave.abort();
    answer([]);
    await vi.advanceTimersByTimeAsync(10);
    expect(await p).toBe(false);
    expect([x.player.loads.length, x.guard.inUse]).toEqual([0, 0]);
  });

  it('hide closes it; show matches and checks again', async () => {
    const x = ours();
    await open(x.c, OURS);
    await x.c.setHidden(true);
    expect([x.player.open, x.guard.inUse]).toEqual([false, 0]);
    x.panel.others = 1;
    void x.c.setHidden(false);
    await vi.advanceTimersByTimeAsync(30_000);           // its own released stream may still be counted for a while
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
