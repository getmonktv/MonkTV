// PlaybackController with a FakePlayer and the REAL Xtream / M3U PlayResolvers (pure, no network) fed exactly what the data
// host's playCfg answers ({ plugin, cfg, account, maxConnections, secrets }), and play() called the way screens call it
// ({ ref, row }: no index). DESIGN §5.11, §2.4, §2.6, §5.12: zap debounce (isolated press tunes at once, a burst within
// 1.5 s waits 500 ms after the last press), CH± from the playing channel through the list on screen (separators never
// tuned), one main lease per account, onRevoke → stop, alternate format swap once, stream-limit retry after 4 s, progress
// writes, layout reset on stop, track selection, canPlay verdict notification.
// Provider connections (ARVIO #849 / #866 / #867, DESIGN §2.4): the 'connections' block below covers close-before-open on
// rapid channel and version changes at limits 1 and 2, duplicate-account playlists and redirects (one identity), the
// account check (full account, no delay on zaps, bounded, cancellable, Play anyway), HLS at limit 1, live drops (bounded
// recovery that releases before it reacquires, offline wait, eviction check), refusals, and browsing that opens nothing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyTracks, makeError, type PlayerError, type PlayerEvents, type PlayerSource, type PlayerState } from '@tuo/player-core';
import {
  RowFlag, createAccountMeter, createConnectionGuard, createLessonStore, createMemoryKv, type PlayResolver, type RowView,
} from '@tuo/source-core';
import { xtreamResolver } from '@tuo/source-xtream/resolver';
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
  async load(src: PlayerSource, opts?: { signal?: AbortSignal }): Promise<void> {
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
  async stop(): Promise<void> { this.stops++; this.open = false; this.state = Object.assign({}, this.state, { status: 'idle' }); this.emit('statusChange', { status: 'idle', previous: 'playing' }); }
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
  account: 'h.example:8443', maxConnections: max, secrets: ['u1', 'p@ss/1'],
});

function setup(o: {
  maxConnections?: number; plugin?: 'xtream' | 'm3u'; settings?: Record<string, unknown>; languages?: { audio?: string; text?: string };
  admit?: ControllerDeps['data']['admit']; canAdmit?: boolean; network?: ControllerDeps['network'];
  playCfg?: ControllerDeps['data']['playCfg']; gatePlayer?: Promise<void>;
} = {}) {
  const player = new FakePlayer();
  const meter = createAccountMeter(o.maxConnections ?? 1);
  const guard = createConnectionGuard(meter);
  const activity: boolean[] = [];
  player.probe = () => ({ leases: guard.inUse, streams: meter.streams });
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
    createPlayer: async () => { if (o.gatePlayer) await o.gatePlayer; return player; },
    resolvers: {
      xtream: async () => xtreamResolver as unknown as PlayResolver,
      m3u: async () => m3uResolver as unknown as PlayResolver,
    },
    target: { id: 'web', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'desktop' },
    data: {
      section: () => section,
      row: async (_s, _k, i) => rowOf(i),
      // The worker's rid lookup (screens never pass an index).
      indexOf: async (ref) => Number(ref.rid) - 100,
      playCfg: o.playCfg ?? (async () => (o.plugin === 'm3u'
        ? { plugin: 'm3u', cfg: { url: 'https://m.example/list.m3u' }, account: 'm.example', maxConnections: 1, secrets: [] }
        : { ...xtreamPlayCfg(o.maxConnections ?? 1), ...(o.canAdmit ? { canAdmit: true } : {}) })),
      ...(o.admit ? { admit: o.admit } : {}),
      user: user as never,
      setActivity: (a) => { if (a.playing !== undefined) activity.push(a.playing); },
    },
    ...(o.network ? { network: o.network } : {}),
    lessons: createLessonStore(createMemoryKv()),
    marks: (m) => marks.push(m),
    keepAwake: { on: () => awake.push('on'), off: () => awake.push('off') },
    guard,
    ...(o.settings ? { sourceSettings: () => o.settings } : {}),
    ...(o.languages ? { languages: () => o.languages! } : {}),
    now: () => Date.now(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as never),
  });
  return { c, player, guard, meter, progress, marks, awake, activity };
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-28T20:00:00Z')); });
afterEach(() => { vi.useRealTimers(); });

const rid = (s: PlayerSource) => s.url.replace(/^.*\/(\d+)\.\w+$/, '$1');
const play = async (c: ReturnType<typeof setup>['c'], i: number) => { await c.play({ ref: rowOf(i).ref, row: rowOf(i) }); await vi.advanceTimersByTimeAsync(0); };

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

  it('first CH± after play({ ref, row }) tunes the neighbour of the playing channel', async () => {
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
  it('effective limit: Auto = provider allowance when reported, else 1; 1/2/3 capped at the allowance; No limit', () => {
    expect(effectiveLimit(undefined, undefined)).toBe(1);
    expect(effectiveLimit('auto', 3)).toBe(3);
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
    c.zap(1); await vi.advanceTimersByTimeAsync(0);                  // isolated CH±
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
        playCfg: async (src) => ({ plugin: 'xtream', cfg: src === 'src_b' ? cfgB : cfgA, account: id, maxConnections: 3, secrets: [] }),
        user: { rec: migrateUser({}), progress: () => undefined, isWatched: () => false, setProgress: async () => undefined, pushHistory: async () => undefined } as never,
        setActivity: () => undefined,
      },
      sourceSettings: (src) => (src === 'src_b' ? { connectionLimit: '1' } : undefined),
      lessons: createLessonStore(createMemoryKv()), marks: () => undefined, keepAwake: { on() {}, off() {} }, guard,
    });
    const rb = (i: number): RowView => ({ ref: { source: 'src_b', kind: 'live', rid: 200 + i }, name: `B${i}`, ext: 1 });
    await c.play({ ref: rowOf(1).ref, row: rowOf(1) });
    await c.play({ ref: rb(1).ref, row: rb(1) });
    await c.play({ ref: rowOf(2).ref, row: rowOf(2) });
    expect(player.atLoad.every((x) => x.leases === 1 && !x.stillOpen)).toBe(true);
    expect(guard.leases(id).length).toBe(1);
    // src_b chose 1 on the shared account: the strictest choice wins for both, so live picks ts (HLS outlives stop).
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

  it('HLS at limit 3: sessions the panel still counts after a zap push the next tunes to ts, never past the allowance', async () => {
    const { c, player } = setup({ maxConnections: 3 });
    for (const i of [1, 3, 4, 5, 6]) { await play(c, i); await vi.advanceTimersByTimeAsync(700); }
    // m3u8, m3u8 (1 lingering), then ts while 2 HLS sessions may still be counted: ≤ 3 on the panel at any time.
    expect(player.loads.map((s) => s.url.split('.').pop())).toEqual(['m3u8', 'm3u8', 'ts', 'ts', 'ts']);
    await vi.advanceTimersByTimeAsync(11_000);
    await play(c, 7);                                   // the lingering sessions expired: HLS again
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

    it('free account: one check on the cold tune, none on zaps or within 60 s of holding a stream on the account', async () => {
      const asked: number[] = [];
      const { c, player } = setup({ canAdmit: true, admit: async () => { asked.push(Date.now()); return { active: 0, max: 1 }; } });
      await play(c, 1);
      await vi.advanceTimersByTimeAsync(5_000);
      c.zap(1); await vi.advanceTimersByTimeAsync(0);
      await play(c, 6);
      expect(asked.length).toBe(1);
      expect(player.loads.length).toBe(3);
      await c.stop();
      await vi.advanceTimersByTimeAsync(30_000);
      await play(c, 7);                                 // 30 s after the last stream: no check, no delay
      expect(asked.length).toBe(1);
      await c.stop();
      await vi.advanceTimersByTimeAsync(61_000);
      await play(c, 8);                                 // over 60 s: a cold tune again
      expect(asked.length).toBe(2);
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
